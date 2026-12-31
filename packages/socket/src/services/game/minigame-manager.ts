import type {
  MinigameAward,
  MinigameKind,
  MinigameManifest,
  MinigamePlayer,
  MinigameRoundResult,
  MinigameSelectionMode,
  MinigameSettingsValues,
  SessionAward,
} from "@razzia/common/types/game"
import {
  assignTeams,
  type MinigameAction,
  type MinigameServerContext,
  type MinigameServerPlugin,
  type PracticeAnswerEvent,
  resolveMinigameSettings,
} from "@razzia/minigames/sdk"
import {
  getPartyMixMinigameIds,
  getServerMinigame,
  isPartyMixEligible,
} from "@razzia/minigames/server-registry"

export interface MinigameEventPacket {
  minigameId: string
  event: string
  payload: unknown
}

export interface MinigameStartResult {
  minigameId: string
  name: string
  icon: string
  description: string
  roundNumber: number
  players: MinigamePlayer[]
}

export interface MinigameRoundCompleteInfo {
  minigameId: string
  name: string
  kind: MinigameKind
  roundNumber: number
  result: MinigameRoundResult
}

export interface MinigameFinalizedSession {
  awards: SessionAward[]
  playerStats: Record<string, Record<string, string | number>>
}

export interface MinigameManagerOptions {
  emitPacketToAll: (_packet: MinigameEventPacket) => void
  emitPacketToHost: (_packet: MinigameEventPacket) => void
  emitPacketToPlayer: (_playerId: string, _packet: MinigameEventPacket) => void
  getPlayers: () => MinigamePlayer[]
  getPlayerByClientId?: (_clientId: string) => MinigamePlayer | undefined
  onRoundComplete?: (_info: MinigameRoundCompleteInfo) => void
  onError?: (_message: string) => void
  includeDevOnly?: boolean
  resolvePlugin?: (_id: string) => MinigameServerPlugin<unknown> | undefined
  getVersusIds?: (_includeDevOnly: boolean) => string[]
  getPartyMixIds?: (_includeDevOnly: boolean, _playerCount?: number) => string[]
}

type ActiveMode = "idle" | "versus" | "practice"

const FORBIDDEN_STAT_KEYS = new Set(["__proto__", "constructor", "prototype"])

const createNullProtoStatsMap = (): Record<
  string,
  Record<string, string | number>
> => Object.create(null) as Record<string, Record<string, string | number>>

const mergePlayerStats = (
  target: Record<string, Record<string, string | number>>,
  incoming?: Record<string, Record<string, string | number>>,
): void => {
  if (!incoming) {
    return
  }

  for (const [clientId, stats] of Object.entries(incoming)) {
    if (FORBIDDEN_STAT_KEYS.has(clientId)) {
      continue
    }

    const existing = Object.hasOwn(target, clientId) ? target[clientId] : null
    const merged = Object.create(null) as Record<string, string | number>

    if (existing) {
      for (const [key, value] of Object.entries(existing)) {
        if (!FORBIDDEN_STAT_KEYS.has(key)) {
          merged[key] = value
        }
      }
    }

    for (const [key, value] of Object.entries(stats)) {
      if (!FORBIDDEN_STAT_KEYS.has(key)) {
        merged[key] = value
      }
    }

    target[clientId] = merged
  }
}

const toSessionAward = (
  manifest: MinigameManifest,
  award: MinigameAward,
): SessionAward => ({
  id: `${manifest.id}:${award.id}`,
  source: "minigame",
  gameName: manifest.name,
  title: award.title,
  subtitle: award.subtitle,
  icon: award.icon,
  winners: award.winners,
})

export class MinigameManager {
  private readonly opts: MinigameManagerOptions
  private readonly sessionStates = new Map<string, unknown>()
  private readonly usedPlugins = new Map<
    string,
    MinigameServerPlugin<unknown>
  >()
  private readonly teamAssignments = new Map<string, string>()
  private readonly seenPlayers = new Map<string, MinigamePlayer>()
  private readonly usedRandomIds = new Set<string>()
  private readonly awardsByKey = new Map<string, SessionAward>()
  private readonly gameSettingsByGameId = new Map<
    string,
    MinigameSettingsValues
  >()
  private readonly activeIntervals = new Set<ReturnType<typeof setInterval>>()
  private readonly activeTimeouts = new Set<ReturnType<typeof setTimeout>>()

  private accumulatedPlayerStats: Record<
    string,
    Record<string, string | number>
  > = createNullProtoStatsMap()
  private activePlugin: MinigameServerPlugin<unknown> | null = null
  private activeContext: MinigameServerContext<unknown> | null = null
  private activeMode: ActiveMode = "idle"
  private roundNumber = 0
  private practiceRoundNumber = 0
  private roundEnded = false
  private runSeq = 0

  constructor(opts: MinigameManagerOptions) {
    this.opts = opts
  }

  isActive(): boolean {
    return this.activeMode !== "idle" && this.activePlugin !== null
  }

  getMode(): ActiveMode {
    return this.activeMode
  }

  getRoundNumber(): number {
    return this.roundNumber
  }

  getNextRoundNumber(): number {
    return this.roundNumber + 1
  }

  hasPlayedAny(): boolean {
    return this.roundNumber > 0 || this.usedPlugins.size > 0
  }

  getActiveInfo(): {
    minigameId: string
    name: string
    roundNumber: number
    players: MinigamePlayer[]
    isPractice: boolean
  } | null {
    if (!this.activePlugin || this.activeMode === "idle") {
      return null
    }

    const isPractice = this.activeMode === "practice"

    return {
      minigameId: this.activePlugin.manifest.id,
      name: this.activePlugin.manifest.name,
      roundNumber: isPractice ? this.practiceRoundNumber : this.roundNumber,
      players: this.getCurrentPlayers(),
      isPractice,
    }
  }

  resolvePlugin(id: string): MinigameServerPlugin<unknown> | undefined {
    const resolver = this.opts.resolvePlugin ?? getServerMinigame

    return resolver(id)
  }

  setGameSettings(minigameId: string, values?: MinigameSettingsValues): void {
    if (values) {
      this.gameSettingsByGameId.set(minigameId, { ...values })
    } else {
      this.gameSettingsByGameId.delete(minigameId)
    }
  }

  pickNextMinigameId(selection: MinigameSelectionMode): string | null {
    if (selection === "none") {
      return null
    }

    const includeDevOnly = this.opts.includeDevOnly ?? false

    if (selection === "random") {
      const allPlayers = this.opts.getPlayers()
      const connectedCount = allPlayers.filter((p) => p.connected).length
      const playerCount =
        connectedCount > 0 ? connectedCount : allPlayers.length
      let pool: string[] = []

      if (this.opts.getPartyMixIds) {
        pool = this.opts.getPartyMixIds(includeDevOnly, playerCount)
      } else if (this.opts.getVersusIds) {
        pool = this.opts.getVersusIds(includeDevOnly).filter((id) => {
          const plugin = this.resolvePlugin(id)

          return plugin
            ? isPartyMixEligible(plugin.manifest, playerCount)
            : true
        })
      } else {
        pool = getPartyMixMinigameIds(includeDevOnly, playerCount)
      }

      if (pool.length === 0) {
        this.opts.onError?.("No versus mini-games available for Party Mix")

        return null
      }

      let remaining = pool.filter((id) => !this.usedRandomIds.has(id))

      if (remaining.length === 0) {
        this.usedRandomIds.clear()
        remaining = pool
      }

      const pickIndex = Math.floor(Math.random() * remaining.length)
      const chosenId = remaining[pickIndex]

      if (!chosenId) {
        return null
      }

      this.usedRandomIds.add(chosenId)

      return chosenId
    }

    const plugin = this.resolvePlugin(selection)

    if (!plugin) {
      this.opts.onError?.(`Mini-game "${selection}" not found`)

      return null
    }

    if (plugin.manifest.devOnly && !includeDevOnly) {
      this.opts.onError?.(`Mini-game "${selection}" is not available`)

      return null
    }

    if (!plugin.manifest.supportsVersus) {
      this.opts.onError?.(`Mini-game "${selection}" does not support versus`)

      return null
    }

    return plugin.manifest.id
  }

  peekCurrentPlayers(): MinigamePlayer[] {
    return this.opts
      .getPlayers()
      .map((player) => this.enrichPlayerWithTeam(player))
  }

  getCurrentPlayers(): MinigamePlayer[] {
    return this.opts.getPlayers().map((player) => {
      const enriched = this.enrichPlayerWithTeam(player)
      this.seenPlayers.set(enriched.clientId, enriched)

      return enriched
    })
  }

  startRound(
    minigameId: string,
    explicitRoundNumber?: number,
    onBeforeStart?: (_info: MinigameStartResult) => void,
  ): MinigameStartResult | null {
    if (this.activeMode !== "idle") {
      this.stopActive()
    }

    const plugin = this.resolvePlugin(minigameId)

    if (!plugin) {
      this.opts.onError?.(`Mini-game "${minigameId}" not found`)

      return null
    }

    if (plugin.manifest.devOnly && !(this.opts.includeDevOnly ?? false)) {
      this.opts.onError?.(`Mini-game "${minigameId}" is not available`)

      return null
    }

    if (!plugin.manifest.supportsVersus) {
      this.opts.onError?.(`Mini-game "${minigameId}" does not support versus`)

      return null
    }

    let sessionState: unknown = undefined

    try {
      sessionState = this.ensureSessionState(plugin)
    } catch (error) {
      console.error(
        `Mini-game "${plugin.manifest.id}" createSessionState failed:`,
        error,
      )
      this.opts.onError?.(`Mini-game "${plugin.manifest.name}" failed to start`)

      return null
    }

    this.usedPlugins.set(plugin.manifest.id, plugin)
    this.roundNumber = explicitRoundNumber ?? this.roundNumber + 1
    this.activeMode = "versus"
    this.roundEnded = false
    this.runSeq += 1

    const runId = this.runSeq
    const ctx = this.createContext({
      plugin,
      sessionState,
      roundNumber: this.roundNumber,
      runId,
    })

    this.activePlugin = plugin
    this.activeContext = ctx

    const players = this.getCurrentPlayers()
    const startResult: MinigameStartResult = {
      minigameId: plugin.manifest.id,
      name: plugin.manifest.name,
      icon: plugin.manifest.icon,
      description: plugin.manifest.description,
      roundNumber: this.roundNumber,
      players,
    }

    onBeforeStart?.(startResult)

    try {
      plugin.onRoundStart(ctx)
    } catch (error) {
      console.error(
        `Mini-game "${plugin.manifest.id}" onRoundStart failed:`,
        error,
      )
      this.opts.onError?.(`Mini-game "${plugin.manifest.name}" failed to start`)
      this.stopActive()

      return null
    }

    return startResult
  }

  skipRound(): void {
    if (this.activeMode !== "versus") {
      return
    }

    this.stopActive()
  }

  startPractice(
    minigameId: string,
    onBeforeStart?: (_info: MinigameStartResult) => void,
  ): MinigameStartResult | null {
    if (this.activeMode !== "idle") {
      this.stopActive()
    }

    const plugin = this.resolvePlugin(minigameId)

    if (!plugin) {
      this.opts.onError?.(`Mini-game "${minigameId}" not found`)

      return null
    }

    if (plugin.manifest.devOnly && !(this.opts.includeDevOnly ?? false)) {
      this.opts.onError?.(`Mini-game "${minigameId}" is not available`)

      return null
    }

    if (!plugin.manifest.supportsPractice && !plugin.onPracticeStart) {
      this.opts.onError?.(`Mini-game "${minigameId}" does not support practice`)

      return null
    }

    let sessionState: unknown = undefined

    try {
      sessionState = this.ensureSessionState(plugin)
    } catch (error) {
      console.error(
        `Mini-game "${plugin.manifest.id}" createSessionState failed:`,
        error,
      )
      this.opts.onError?.(`Mini-game "${plugin.manifest.name}" failed to start`)

      return null
    }

    this.usedPlugins.set(plugin.manifest.id, plugin)
    this.practiceRoundNumber = 1
    this.activeMode = "practice"
    this.roundEnded = false
    this.runSeq += 1

    const runId = this.runSeq
    const ctx = this.createContext({
      plugin,
      sessionState,
      roundNumber: this.practiceRoundNumber,
      runId,
    })

    this.activePlugin = plugin
    this.activeContext = ctx

    const players = this.getCurrentPlayers()
    const startResult: MinigameStartResult = {
      minigameId: plugin.manifest.id,
      name: plugin.manifest.name,
      icon: plugin.manifest.icon,
      description: plugin.manifest.description,
      roundNumber: this.practiceRoundNumber,
      players,
    }

    onBeforeStart?.(startResult)

    try {
      plugin.onPracticeStart?.(ctx)
    } catch (error) {
      console.error(
        `Mini-game "${plugin.manifest.id}" onPracticeStart failed:`,
        error,
      )
      this.opts.onError?.(`Mini-game "${plugin.manifest.name}" failed to start`)
      this.stopActive()

      return null
    }

    return startResult
  }

  handlePracticeAnswer(event: PracticeAnswerEvent): void {
    if (
      this.activeMode !== "practice" ||
      !this.activePlugin ||
      !this.activeContext
    ) {
      return
    }

    const enrichedPlayer = this.enrichPlayerWithTeam(event.player)
    this.seenPlayers.set(enrichedPlayer.clientId, enrichedPlayer)

    try {
      this.activePlugin.onPracticeAnswer?.(this.activeContext, {
        ...event,
        player: enrichedPlayer,
      })
    } catch (error) {
      console.error(
        `Mini-game "${this.activePlugin.manifest.id}" onPracticeAnswer failed:`,
        error,
      )
    }
  }

  stopPractice(): void {
    if (this.activeMode !== "practice") {
      return
    }

    this.stopActive()
  }

  handlePlayerAction(clientId: string, action: MinigameAction): void {
    if (!this.isActive() || !this.activePlugin || !this.activeContext) {
      return
    }

    const directPlayer = this.opts.getPlayerByClientId?.(clientId)
    let player: MinigamePlayer | undefined = undefined

    if (directPlayer) {
      player = this.enrichPlayerWithTeam(directPlayer)
      this.seenPlayers.set(player.clientId, player)
    } else {
      player = this.getCurrentPlayers().find(
        (entry) => entry.clientId === clientId,
      )
    }

    if (!player) {
      return
    }

    try {
      this.activePlugin.onPlayerAction?.(this.activeContext, player, action)
    } catch (error) {
      console.error(
        `Mini-game "${this.activePlugin.manifest.id}" onPlayerAction failed:`,
        error,
      )
    }
  }

  handleHostAction(action: MinigameAction): void {
    if (!this.isActive() || !this.activePlugin || !this.activeContext) {
      return
    }

    try {
      this.activePlugin.onHostAction?.(this.activeContext, action)
    } catch (error) {
      console.error(
        `Mini-game "${this.activePlugin.manifest.id}" onHostAction failed:`,
        error,
      )
    }
  }

  handlePlayerJoin(player: MinigamePlayer): void {
    const enrichedPlayer = this.enrichPlayerWithTeam(player)
    this.seenPlayers.set(enrichedPlayer.clientId, enrichedPlayer)

    if (!this.isActive() || !this.activePlugin || !this.activeContext) {
      return
    }

    try {
      this.activePlugin.onPlayerJoin?.(this.activeContext, enrichedPlayer)
    } catch (error) {
      console.error(
        `Mini-game "${this.activePlugin.manifest.id}" onPlayerJoin failed:`,
        error,
      )
    }
  }

  handlePlayerLeave(player: MinigamePlayer): void {
    const enrichedPlayer = this.enrichPlayerWithTeam(player)

    if (!this.isActive() || !this.activePlugin || !this.activeContext) {
      return
    }

    try {
      this.activePlugin.onPlayerLeave?.(this.activeContext, enrichedPlayer)
    } catch (error) {
      console.error(
        `Mini-game "${this.activePlugin.manifest.id}" onPlayerLeave failed:`,
        error,
      )
    }
  }

  handlePlayerReconnect(player: MinigamePlayer): void {
    const enrichedPlayer = this.enrichPlayerWithTeam(player)
    this.seenPlayers.set(enrichedPlayer.clientId, enrichedPlayer)

    if (!this.isActive() || !this.activePlugin || !this.activeContext) {
      return
    }

    try {
      this.activePlugin.onPlayerReconnect?.(this.activeContext, enrichedPlayer)
    } catch (error) {
      console.error(
        `Mini-game "${this.activePlugin.manifest.id}" onPlayerReconnect failed:`,
        error,
      )
    }
  }

  handleHostReconnect(): void {
    if (!this.isActive() || !this.activePlugin || !this.activeContext) {
      return
    }

    try {
      this.activePlugin.onHostReconnect?.(this.activeContext)
    } catch (error) {
      console.error(
        `Mini-game "${this.activePlugin.manifest.id}" onHostReconnect failed:`,
        error,
      )
    }
  }

  getSessionAwardsSnapshot(): SessionAward[] {
    const merged = new Map(this.awardsByKey)
    const players = this.getAllKnownPlayers()

    for (const [minigameId, plugin] of this.usedPlugins.entries()) {
      if (!plugin.getSessionAwards) {
        continue
      }

      const sessionState = this.sessionStates.get(minigameId)
      let pluginAwards: MinigameAward[] = []

      try {
        pluginAwards = this.hydrateAwardWinners(
          plugin.getSessionAwards(sessionState, players),
        )
      } catch (error) {
        console.error(
          `Mini-game "${plugin.manifest.id}" getSessionAwards failed:`,
          error,
        )

        continue
      }

      for (const award of pluginAwards) {
        if (award.winners.length === 0) {
          continue
        }

        const sessionAward = toSessionAward(plugin.manifest, award)
        merged.set(sessionAward.id, sessionAward)
      }
    }

    return Array.from(merged.values())
  }

  finalizeSession(): MinigameFinalizedSession {
    const awards = this.getSessionAwardsSnapshot()

    for (const award of awards) {
      this.awardsByKey.set(award.id, award)
    }

    return {
      awards,
      playerStats: Object.fromEntries(
        Object.entries(this.accumulatedPlayerStats).map(([clientId, stats]) => [
          clientId,
          { ...stats },
        ]),
      ),
    }
  }

  resetSession(): void {
    this.stopActive()
    this.sessionStates.clear()
    this.usedPlugins.clear()
    this.teamAssignments.clear()
    this.seenPlayers.clear()
    this.usedRandomIds.clear()
    this.awardsByKey.clear()
    this.gameSettingsByGameId.clear()
    this.accumulatedPlayerStats = createNullProtoStatsMap()
    this.roundNumber = 0
    this.practiceRoundNumber = 0
    this.roundEnded = false
    this.activeMode = "idle"
  }

  destroy(): void {
    this.resetSession()
  }

  private ensureSessionState(plugin: MinigameServerPlugin<unknown>): unknown {
    const existing = this.sessionStates.get(plugin.manifest.id)

    if (existing !== undefined) {
      return existing
    }

    const created = plugin.createSessionState()
    this.sessionStates.set(plugin.manifest.id, created)

    return created
  }

  private enrichPlayerWithTeam(player: MinigamePlayer): MinigamePlayer {
    const persistedTeam = this.teamAssignments.get(player.clientId)

    if (persistedTeam !== undefined) {
      return { ...player, teamId: persistedTeam }
    }

    return { ...player }
  }

  private getAllKnownPlayers(): MinigamePlayer[] {
    const byClient = new Map<string, MinigamePlayer>()

    for (const [clientId, seen] of this.seenPlayers.entries()) {
      byClient.set(
        clientId,
        this.enrichPlayerWithTeam({
          ...seen,
          connected: false,
        }),
      )
    }

    for (const live of this.getCurrentPlayers()) {
      byClient.set(live.clientId, live)
    }

    return Array.from(byClient.values())
  }

  private clearTimers(): void {
    for (const interval of this.activeIntervals) {
      clearInterval(interval)
    }

    this.activeIntervals.clear()

    for (const timeout of this.activeTimeouts) {
      clearTimeout(timeout)
    }

    this.activeTimeouts.clear()
  }

  private stopActive(): void {
    const plugin = this.activePlugin
    const ctx = this.activeContext

    this.clearTimers()
    this.activePlugin = null
    this.activeContext = null
    this.activeMode = "idle"
    this.roundEnded = true

    if (plugin && ctx) {
      try {
        plugin.onRoundEnd?.(ctx)
      } catch (error) {
        console.error(
          `Mini-game "${plugin.manifest.id}" onRoundEnd failed:`,
          error,
        )
      } finally {
        this.clearTimers()
      }
    }

    this.runSeq += 1
  }

  private hydrateAwardWinners(
    awards: readonly MinigameAward[],
  ): MinigameAward[] {
    const playersByClient = new Map<string, MinigamePlayer>()

    for (const player of this.getAllKnownPlayers()) {
      playersByClient.set(player.clientId, player)
    }

    return awards.map((award) => ({
      ...award,
      winners: award.winners.map((winner) => {
        const player = playersByClient.get(winner.clientId)

        if (!player) {
          return winner
        }

        return {
          ...winner,
          ...(winner.avatar || !player.avatar ? {} : { avatar: player.avatar }),
          ...(winner.accessory || !player.accessory
            ? {}
            : { accessory: player.accessory }),
        }
      }),
    }))
  }

  private recordAwards(
    manifest: MinigameManifest,
    awards: readonly MinigameAward[],
  ): void {
    const hydratedAwards = this.hydrateAwardWinners(awards)

    for (const award of hydratedAwards) {
      if (award.winners.length === 0) {
        continue
      }

      const sessionAward = toSessionAward(manifest, award)
      this.awardsByKey.set(sessionAward.id, sessionAward)
    }
  }

  private createContext(params: {
    plugin: MinigameServerPlugin<unknown>
    sessionState: unknown
    roundNumber: number
    runId: number
  }): MinigameServerContext<unknown> {
    const { plugin, sessionState, roundNumber, runId } = params
    const minigameId = plugin.manifest.id
    const isRunActive = () => runId === this.runSeq && !this.roundEnded
    const getRoundNumber = () => roundNumber
    const getPlayers = () => this.getCurrentPlayers()
    const getSessionState = () =>
      this.sessionStates.get(minigameId) ?? sessionState
    const setSessionState = (nextValue: unknown) => {
      this.sessionStates.set(minigameId, nextValue)
    }
    const emitToAll = (event: string, payload: unknown) => {
      if (!isRunActive()) {
        return
      }

      this.opts.emitPacketToAll({ minigameId, event, payload })
    }
    const emitToHost = (event: string, payload: unknown) => {
      if (!isRunActive()) {
        return
      }

      this.opts.emitPacketToHost({ minigameId, event, payload })
    }
    const emitToPlayer = (
      playerId: string,
      event: string,
      payload: unknown,
    ) => {
      if (!isRunActive()) {
        return
      }

      this.opts.emitPacketToPlayer(playerId, {
        minigameId,
        event,
        payload,
      })
    }
    const startLoop = (hz: number, onTick: (_dtSec: number) => void) => {
      if (!isRunActive()) {
        return () => undefined
      }

      const safeHz = Number.isFinite(hz) && hz > 0 ? hz : 1
      const intervalMs = Math.max(10, Math.round(1000 / safeHz))
      let lastTs = Date.now()
      let stopped = false

      const interval = setInterval(() => {
        if (stopped || !isRunActive()) {
          clearInterval(interval)
          this.activeIntervals.delete(interval)

          return
        }

        const now = Date.now()
        const dtSec = Math.max(0, (now - lastTs) / 1000)
        lastTs = now

        try {
          onTick(dtSec)
        } catch (error) {
          console.error(`Mini-game "${minigameId}" loop tick failed:`, error)
          stopped = true
          clearInterval(interval)
          this.activeIntervals.delete(interval)
        }
      }, intervalMs)

      this.activeIntervals.add(interval)

      return () => {
        stopped = true
        clearInterval(interval)
        this.activeIntervals.delete(interval)
      }
    }
    const setTrackedTimeout = (ms: number, fn: () => void) => {
      if (!isRunActive()) {
        return () => undefined
      }

      const safeMs = Number.isFinite(ms) ? Math.max(0, ms) : 0
      let stopped = false

      const timeout = setTimeout(() => {
        this.activeTimeouts.delete(timeout)

        if (stopped || !isRunActive()) {
          return
        }

        try {
          fn()
        } catch (error) {
          console.error(
            `Mini-game "${minigameId}" timeout callback failed:`,
            error,
          )
        }
      }, safeMs)

      this.activeTimeouts.add(timeout)

      return () => {
        stopped = true
        clearTimeout(timeout)
        this.activeTimeouts.delete(timeout)
      }
    }
    const setTimer = (
      seconds: number,
      onComplete: () => void,
      onTick?: (_remainingSec: number) => void,
    ) => {
      if (!isRunActive()) {
        return () => undefined
      }

      const safeSeconds = Number.isFinite(seconds) ? seconds : 0
      let remaining = Math.max(0, Math.ceil(safeSeconds))
      let stopped = false

      if (remaining <= 0) {
        return setTrackedTimeout(0, () => {
          try {
            onTick?.(0)
            onComplete()
          } catch (error) {
            console.error(
              `Mini-game "${minigameId}" timer completion failed:`,
              error,
            )
          }
        })
      }

      const interval = setInterval(() => {
        if (stopped || !isRunActive()) {
          clearInterval(interval)
          this.activeIntervals.delete(interval)

          return
        }

        remaining -= 1

        if (remaining <= 0) {
          stopped = true
          clearInterval(interval)
          this.activeIntervals.delete(interval)

          try {
            onTick?.(0)
            onComplete()
          } catch (error) {
            console.error(
              `Mini-game "${minigameId}" timer completion failed:`,
              error,
            )
          }

          return
        }

        try {
          onTick?.(remaining)
        } catch (error) {
          console.error(`Mini-game "${minigameId}" timer tick failed:`, error)
          stopped = true
          clearInterval(interval)
          this.activeIntervals.delete(interval)
        }
      }, 1000)

      this.activeIntervals.add(interval)

      return () => {
        stopped = true
        clearInterval(interval)
        this.activeIntervals.delete(interval)
      }
    }
    const assignSessionTeams = (
      teamCount: number,
      names?: readonly string[],
    ) => {
      const currentPlayers = this.getCurrentPlayers()
      const teams = assignTeams(currentPlayers, teamCount, names)

      for (const [teamId, members] of Object.entries(teams)) {
        for (const member of members) {
          this.teamAssignments.set(member.clientId, teamId)
        }
      }

      return teams
    }

    const resolvedSettings = Object.freeze(
      resolveMinigameSettings(
        plugin.manifest,
        this.gameSettingsByGameId.get(plugin.manifest.id),
      ),
    )

    const ctx: MinigameServerContext<unknown> = {
      get roundNumber() {
        return getRoundNumber()
      },
      get players() {
        return getPlayers()
      },
      get settings() {
        return resolvedSettings
      },
      get sessionState() {
        return getSessionState()
      },
      set sessionState(nextValue: unknown) {
        setSessionState(nextValue)
      },
      emitToAll,
      emitToHost,
      emitToPlayer,
      startLoop,
      setTimer,
      setTimeout: setTrackedTimeout,
      assignTeams: assignSessionTeams,
      endRound: (result) => {
        if (!isRunActive() || this.activeMode !== "versus") {
          return
        }

        this.roundEnded = true
        this.clearTimers()

        try {
          plugin.onRoundEnd?.(ctx)
        } catch (error) {
          console.error(
            `Mini-game "${plugin.manifest.id}" onRoundEnd failed:`,
            error,
          )
        } finally {
          this.clearTimers()
        }

        this.runSeq += 1

        this.recordAwards(plugin.manifest, result.awards)
        mergePlayerStats(this.accumulatedPlayerStats, result.playerStats)

        this.activeMode = "idle"
        this.activePlugin = null
        this.activeContext = null

        this.opts.onRoundComplete?.({
          minigameId: plugin.manifest.id,
          name: plugin.manifest.name,
          kind: plugin.manifest.kind,
          roundNumber,
          result,
        })
      },
    }

    return ctx
  }
}

import {
  DEFAULT_ACCESSORY_ID,
  isValidAccessoryId,
  isValidAvatarId,
  pickRandomAccessoryId,
  pickRandomAvatarId,
} from "@razzia/common/avatars"
import { EVENTS } from "@razzia/common/constants"
import type {
  MinigamePlayer,
  MinigameRoundResult,
  MinigameSettingsValues,
  SessionAward,
} from "@razzia/common/types/game"
import type {
  SandboxEventLogEntry,
  SandboxState,
  Server,
  Socket,
} from "@razzia/common/types/game/socket"
import {
  STATUS,
  type Status,
  type StatusDataMap,
} from "@razzia/common/types/game/status"
import { usernameValidator } from "@razzia/common/validators/auth"
import {
  type MinigameAction,
  resolveMinigameSettings,
} from "@razzia/minigames/sdk"
import { listMinigameManifests } from "@razzia/minigames/server-registry"
import {
  MinigameManager,
  type MinigameEventPacket,
  type MinigameStartResult,
} from "@razzia/socket/services/game/minigame-manager"
import {
  allocateInviteCode,
  registerInviteCodeChecker,
} from "@razzia/socket/services/invite-codes"
import { getServerJoinUrlInfo } from "@razzia/socket/utils/join-url"
import { throttle, type ThrottledFn } from "@razzia/socket/utils/throttle"
import { nanoid } from "nanoid"
import { v7 as uuid } from "uuid"

const MAX_EVENT_LOG_ENTRIES = 50
const DISCONNECT_GRACE_MS = 60_000
const MAX_BOT_COUNT = 20
const SANDBOX_PRACTICE_QUESTIONS_PER_ROUND = 8

interface SandboxBotOptions {
  username?: string
  avatar?: string
  accessory?: string
  teamId?: string
}

interface SandboxCreateOptions {
  minigameId: string
  mode?: "versus" | "practice"
  botCount?: number
  gameSettings?: MinigameSettingsValues
}

interface SandboxSessionInternal {
  sandboxId: string
  inviteCode: string
  managerSocketId: string
  managerClientId: string
  managerConnected: boolean
  managerDisconnectTimeout: ReturnType<typeof setTimeout> | null
  minigameId: string
  mode: "versus" | "practice"
  phase: SandboxState["phase"]
  roundNumber: number
  practiceCount: number
  practiceProgressByClient: Map<string, { completed: number; round: number }>
  gameSettings: MinigameSettingsValues
  bots: MinigamePlayer[]
  livePlayers: MinigamePlayer[]
  pendingPlayerLeaves: Map<string, ReturnType<typeof setTimeout>>
  lastResult?: MinigameRoundResult
  awards?: SessionAward[]
  eventLog: SandboxEventLogEntry[]
  botSeq: number
  minigameManager: MinigameManager
}

const resolveSessionSettings = (
  minigameId: string,
  incoming?: MinigameSettingsValues,
): MinigameSettingsValues => {
  const manifest = listMinigameManifests(true).find((m) => m.id === minigameId)

  if (!manifest) {
    return {}
  }

  return resolveMinigameSettings(manifest, incoming)
}

const pushEventLog = (
  session: SandboxSessionInternal,
  entry: Omit<SandboxEventLogEntry, "ts">,
): void => {
  session.eventLog.push({
    ...entry,
    ts: Date.now(),
  })

  if (session.eventLog.length > MAX_EVENT_LOG_ENTRIES) {
    session.eventLog.splice(0, session.eventLog.length - MAX_EVENT_LOG_ENTRIES)
  }
}

const buildSampleQuizAward = (
  players: readonly MinigamePlayer[],
): SessionAward => {
  const winners =
    players.length > 0
      ? [
          {
            playerId: players[0].id,
            clientId: players[0].clientId,
            username: players[0].username,
            valueLabel: "10 correct",
            ...(players[0].avatar ? { avatar: players[0].avatar } : {}),
            ...(players[0].accessory
              ? { accessory: players[0].accessory }
              : {}),
          },
        ]
      : [
          {
            playerId: "sample-player",
            clientId: "sample-player",
            username: "Demo Student",
            valueLabel: "10 correct",
            avatar: "bloop",
            accessory: "crown",
          },
        ]

  return {
    id: "quiz:champion",
    source: "quiz",
    title: "Quiz Champion",
    subtitle: "Sample quiz award preview",
    icon: "🏆",
    winners,
  }
}

const appendSandboxBot = (
  session: SandboxSessionInternal,
  options: SandboxBotOptions,
): MinigamePlayer => {
  session.botSeq += 1
  const botId = `bot-${nanoid(6)}`
  const usedAvatars = [...session.bots, ...session.livePlayers]
    .map((p) => p.avatar)
    .filter((id): id is string => typeof id === "string" && id.length > 0)
  const avatar = isValidAvatarId(options.avatar)
    ? options.avatar
    : pickRandomAvatarId(usedAvatars)
  const accessory = isValidAccessoryId(options.accessory)
    ? options.accessory
    : pickRandomAccessoryId(true)
  const trimmedName = options.username?.trim()
  const bot: MinigamePlayer = {
    id: botId,
    clientId: botId,
    username:
      trimmedName && trimmedName.length > 0
        ? trimmedName
        : `Bot ${session.botSeq}`,
    connected: true,
    avatar,
    accessory,
    ...(options.teamId ? { teamId: options.teamId } : {}),
  }

  session.bots.push(bot)

  return bot
}

const buildLivePlayerStatus = (
  session: SandboxSessionInternal,
): { name: Status; data: StatusDataMap[Status] } => {
  const activeInfo = session.minigameManager.getActiveInfo()

  if (session.phase === "active" && activeInfo) {
    return {
      name: STATUS.MINIGAME_ACTIVE,
      data: {
        minigameId: activeInfo.minigameId,
        name: activeInfo.name,
        roundNumber: activeInfo.roundNumber,
        players: activeInfo.players,
        ...(activeInfo.isPractice ? { isPractice: true } : {}),
      },
    }
  }

  if (session.phase === "summary" && session.lastResult) {
    return {
      name: STATUS.MINIGAME_SUMMARY,
      data: {
        minigameId: session.minigameId,
        name: activeInfo?.name ?? session.minigameId,
        roundNumber: session.roundNumber,
        result: session.lastResult,
      },
    }
  }

  if (session.phase === "awards" && session.awards) {
    const currentPlayers = session.minigameManager.peekCurrentPlayers()

    return {
      name: STATUS.FINISHED,
      data: {
        subject: `Sandbox: ${session.minigameId}`,
        top: currentPlayers.slice(0, 3).map((player) => ({
          username: player.username,
          points: 0,
          ...(player.avatar ? { avatar: player.avatar } : {}),
          ...(player.accessory ? { accessory: player.accessory } : {}),
        })),
        rank: session.mode === "practice" ? 0 : 1,
        awards: session.awards,
      },
    }
  }

  return {
    name: STATUS.WAIT,
    data: { text: "game:waitingForPlayers" },
  }
}

const broadcastStatusToLivePlayers = (
  io: Server,
  session: SandboxSessionInternal,
  status: { name: Status; data: StatusDataMap[Status] },
): void => {
  for (const player of session.livePlayers) {
    io.to(player.id).emit(EVENTS.GAME.STATUS, status)
  }
}

const emitRoomPlayerCount = (
  io: Server,
  session: SandboxSessionInternal,
): void => {
  const total = session.bots.length + session.livePlayers.length
  io.to(session.sandboxId).emit(EVENTS.GAME.TOTAL_PLAYERS, total)
}

const toSandboxState = (session: SandboxSessionInternal): SandboxState => {
  // Never mutate seenPlayers during idle snapshots
  const currentPlayers =
    session.phase === "idle"
      ? session.minigameManager.peekCurrentPlayers()
      : session.minigameManager.getCurrentPlayers()
  const botIds = new Set(session.bots.map((bot) => bot.clientId))
  const bots = currentPlayers.filter((player) => botIds.has(player.clientId))

  return {
    sandboxId: session.sandboxId,
    inviteCode: session.inviteCode,
    minigameId: session.minigameId,
    mode: session.mode,
    phase: session.phase,
    roundNumber: session.roundNumber,
    players: currentPlayers,
    bots,
    lastResult: session.lastResult,
    awards: session.awards,
    practiceCount: session.practiceCount,
    gameSettings: { ...session.gameSettings },
    eventLog: [...session.eventLog],
    ...getServerJoinUrlInfo(),
  }
}

class SandboxService {
  private static instance: SandboxService | null = null
  private readonly sessionsById = new Map<string, SandboxSessionInternal>()
  private readonly sessionsByInviteCode = new Map<
    string,
    SandboxSessionInternal
  >()
  private readonly sessionsByManagerClient = new Map<
    string,
    SandboxSessionInternal
  >()
  private readonly throttledStateEmitters = new Map<string, ThrottledFn>()
  private io: Server | null = null

  constructor() {
    registerInviteCodeChecker((code) => this.sessionsByInviteCode.has(code))
  }

  static getInstance(): SandboxService {
    SandboxService.instance ??= new SandboxService()

    return SandboxService.instance
  }

  attachServer(io: Server): void {
    this.io = io
  }

  getById(sandboxId: string): SandboxSessionInternal | undefined {
    return this.sessionsById.get(sandboxId)
  }

  getByInviteCode(inviteCode: string): SandboxSessionInternal | undefined {
    return this.sessionsByInviteCode.get(inviteCode)
  }

  getByManagerSocketId(socketId: string): SandboxSessionInternal | undefined {
    for (const session of this.sessionsById.values()) {
      if (session.managerSocketId === socketId) {
        return session
      }
    }

    return undefined
  }

  getAllByManagerSocketId(socketId: string): SandboxSessionInternal[] {
    const matches: SandboxSessionInternal[] = []

    for (const session of this.sessionsById.values()) {
      if (session.managerSocketId === socketId) {
        matches.push(session)
      }
    }

    return matches
  }

  getByManagerClientId(clientId: string): SandboxSessionInternal | undefined {
    return this.sessionsByManagerClient.get(clientId)
  }

  getByPlayerSocketId(socketId: string): SandboxSessionInternal | undefined {
    for (const session of this.sessionsById.values()) {
      if (session.livePlayers.some((player) => player.id === socketId)) {
        return session
      }
    }

    return undefined
  }

  getAllByPlayerSocketId(socketId: string): SandboxSessionInternal[] {
    const matches: SandboxSessionInternal[] = []

    for (const session of this.sessionsById.values()) {
      if (session.livePlayers.some((player) => player.id === socketId)) {
        matches.push(session)
      }
    }

    return matches
  }

  getPlayerSandbox(
    sandboxId: string,
    clientId: string,
  ): SandboxSessionInternal | undefined {
    const session = this.sessionsById.get(sandboxId)

    if (!session) {
      return undefined
    }

    return session.livePlayers.some((player) => player.clientId === clientId)
      ? session
      : undefined
  }

  isManager(session: SandboxSessionInternal, clientId: string): boolean {
    return (
      this.sessionsById.has(session.sandboxId) &&
      session.managerClientId === clientId
    )
  }

  createSession(
    io: Server,
    socket: Socket,
    options: SandboxCreateOptions,
  ): SandboxState | null {
    this.attachServer(io)

    const manifests = listMinigameManifests(true)
    const exists = manifests.some((m) => m.id === options.minigameId)

    if (!exists) {
      socket.emit(
        EVENTS.MANAGER.ERROR_MESSAGE,
        `Mini-game "${options.minigameId}" not found`,
      )

      return null
    }

    const clientId = socket.handshake.auth.clientId as string
    const existing = this.sessionsByManagerClient.get(clientId)

    if (existing) {
      this.destroySession(existing.sandboxId, io, { notifyManager: false })
    }

    const sandboxId = uuid()
    const inviteCode = this.generateUniqueInviteCode()
    const mode = options.mode ?? "versus"

    const sessionRef: { current: SandboxSessionInternal | null } = {
      current: null,
    }

    const emitPacket = (target: string | null, packet: MinigameEventPacket) => {
      const { current } = sessionRef

      if (current) {
        pushEventLog(current, {
          dir: "s2c",
          event: packet.event,
          payload: packet.payload,
        })
      }

      if (target) {
        io.to(target).emit(EVENTS.MINIGAME.EVENT, packet)
      } else {
        io.to(sandboxId).emit(EVENTS.MINIGAME.EVENT, packet)
      }
    }

    const minigameManager = new MinigameManager({
      includeDevOnly: true,
      getPlayers: () => {
        const { current } = sessionRef

        if (!current) {
          return []
        }

        return [...current.bots, ...current.livePlayers]
      },
      emitPacketToAll: (packet) => emitPacket(null, packet),
      emitPacketToHost: (packet) => {
        const hostId = sessionRef.current?.managerSocketId

        if (hostId) {
          emitPacket(hostId, packet)
        }
      },
      emitPacketToPlayer: (playerId, packet) => {
        const { current } = sessionRef

        // Log and forward bot-targeted packets to the Sandbox manager socket so previews receive them.
        if (current?.bots.some((bot) => bot.id === playerId)) {
          pushEventLog(current, {
            dir: "s2c",
            event: `${packet.event} -> ${playerId}`,
            payload: packet.payload,
          })

          if (current.managerSocketId) {
            io.to(current.managerSocketId).emit(EVENTS.MINIGAME.EVENT, {
              ...packet,
              targetPlayerId: playerId,
            })
          }

          return
        }

        emitPacket(playerId, packet)
      },
      onRoundComplete: ({ minigameId, name, roundNumber, result }) => {
        const { current } = sessionRef

        if (!current) {
          return
        }

        current.phase = "summary"
        current.roundNumber = roundNumber
        current.lastResult = result

        const summaryData: StatusDataMap[typeof STATUS.MINIGAME_SUMMARY] = {
          minigameId,
          name,
          roundNumber,
          result,
        }

        broadcastStatusToLivePlayers(io, current, {
          name: STATUS.MINIGAME_SUMMARY,
          data: summaryData,
        })
        this.emitState(io, current)
      },
      onError: (message) => {
        const hostId = sessionRef.current?.managerSocketId

        if (hostId) {
          io.to(hostId).emit(EVENTS.MANAGER.ERROR_MESSAGE, message)
        }
      },
    })

    const resolvedSettings = resolveSessionSettings(
      options.minigameId,
      options.gameSettings,
    )
    minigameManager.setGameSettings(options.minigameId, resolvedSettings)

    const session: SandboxSessionInternal = {
      sandboxId,
      inviteCode,
      managerSocketId: socket.id,
      managerClientId: clientId,
      managerConnected: true,
      managerDisconnectTimeout: null,
      minigameId: options.minigameId,
      mode,
      phase: "idle",
      roundNumber: 0,
      practiceCount: 0,
      practiceProgressByClient: new Map(),
      gameSettings: resolvedSettings,
      bots: [],
      livePlayers: [],
      pendingPlayerLeaves: new Map(),
      eventLog: [],
      botSeq: 0,
      minigameManager,
    }

    sessionRef.current = session

    this.sessionsById.set(sandboxId, session)
    this.sessionsByInviteCode.set(inviteCode, session)
    this.sessionsByManagerClient.set(clientId, session)

    socket.join(sandboxId)

    const initialBotCount = Math.min(
      MAX_BOT_COUNT,
      Math.max(0, Math.floor(options.botCount ?? 0)),
    )

    for (let i = 0; i < initialBotCount; i += 1) {
      appendSandboxBot(session, {})
    }

    const state = toSandboxState(session)
    socket.emit(EVENTS.SANDBOX.CREATED, state)

    return state
  }

  destroySession(
    sandboxId: string,
    ioArg?: Server,
    options?: { notifyManager?: boolean },
  ): boolean {
    const io = ioArg ?? this.io
    const session = this.sessionsById.get(sandboxId)

    if (!session) {
      return false
    }

    if (session.managerDisconnectTimeout) {
      clearTimeout(session.managerDisconnectTimeout)
      session.managerDisconnectTimeout = null
    }

    const throttledEmitter = this.throttledStateEmitters.get(session.sandboxId)

    if (throttledEmitter) {
      throttledEmitter.cancel()
      this.throttledStateEmitters.delete(session.sandboxId)
    }

    for (const timeout of session.pendingPlayerLeaves.values()) {
      clearTimeout(timeout)
    }

    session.pendingPlayerLeaves.clear()
    session.minigameManager.destroy()

    if (io) {
      if (options?.notifyManager === false) {
        for (const player of session.livePlayers) {
          io.to(player.id).emit(EVENTS.GAME.RESET, "errors:game.ended")
        }
      } else {
        io.to(session.sandboxId).emit(EVENTS.GAME.RESET, "errors:game.ended")
      }

      io.in(session.sandboxId).socketsLeave(session.sandboxId)
    }

    this.sessionsById.delete(session.sandboxId)
    this.sessionsByInviteCode.delete(session.inviteCode)

    if (
      this.sessionsByManagerClient.get(session.managerClientId)?.sandboxId ===
      session.sandboxId
    ) {
      this.sessionsByManagerClient.delete(session.managerClientId)
    }

    return true
  }

  destroyAll(): void {
    const ids = Array.from(this.sessionsById.keys())

    for (const sandboxId of ids) {
      this.destroySession(sandboxId)
    }
  }

  syncManagerSocket(
    session: SandboxSessionInternal,
    socket: Socket,
    ioArg?: Server,
  ): void {
    if (!this.sessionsById.has(session.sandboxId)) {
      return
    }

    if (session.managerDisconnectTimeout) {
      clearTimeout(session.managerDisconnectTimeout)
      session.managerDisconnectTimeout = null
    }

    if (session.managerSocketId !== socket.id) {
      const io = ioArg ?? this.io

      if (io && session.managerSocketId) {
        io.in(session.managerSocketId).socketsLeave(session.sandboxId)
      }

      session.managerSocketId = socket.id
      socket.join(session.sandboxId)
    }

    session.managerConnected = true
  }

  updateSettings(
    io: Server,
    session: SandboxSessionInternal,
    gameSettings: MinigameSettingsValues,
  ): void {
    const resolved = resolveSessionSettings(session.minigameId, gameSettings)
    session.gameSettings = resolved
    session.minigameManager.setGameSettings(session.minigameId, resolved)
    this.emitState(io, session)
  }

  addBot(
    io: Server,
    session: SandboxSessionInternal,
    options: SandboxBotOptions,
  ): void {
    if (session.bots.length >= MAX_BOT_COUNT) {
      io.to(session.managerSocketId).emit(
        EVENTS.MANAGER.ERROR_MESSAGE,
        `Maximum of ${MAX_BOT_COUNT} sandbox bots reached`,
      )

      return
    }

    const bot = appendSandboxBot(session, options)

    if (session.minigameManager.isActive()) {
      session.minigameManager.handlePlayerJoin(bot)
    }

    emitRoomPlayerCount(io, session)
    this.emitState(io, session)
  }

  removeBot(io: Server, session: SandboxSessionInternal, botId: string): void {
    const index = session.bots.findIndex((bot) => bot.id === botId)

    if (index === -1) {
      return
    }

    const [removed] = session.bots.splice(index, 1)

    if (session.minigameManager.isActive()) {
      session.minigameManager.handlePlayerLeave(removed)
    }

    emitRoomPlayerCount(io, session)
    this.emitState(io, session)
  }

  runBotAction(
    io: Server,
    session: SandboxSessionInternal,
    data: { botId?: string; action: MinigameAction },
  ): void {
    const targetBot = data.botId
      ? session.bots.find((bot) => bot.id === data.botId)
      : session.bots[0]

    if (!targetBot) {
      return
    }

    pushEventLog(session, {
      dir: "c2s",
      event: `botAction:${data.action.type}`,
      payload: { botId: targetBot.id, payload: data.action.payload },
    })

    session.minigameManager.handlePlayerAction(targetBot.clientId, data.action)
    this.emitState(io, session)
  }

  startRound(
    io: Server,
    session: SandboxSessionInternal,
    minigameId?: string,
  ): void {
    const targetId = minigameId ?? session.minigameId

    if (!listMinigameManifests(true).some((m) => m.id === targetId)) {
      io.to(session.managerSocketId).emit(
        EVENTS.MANAGER.ERROR_MESSAGE,
        `Mini-game "${targetId}" not found`,
      )

      return
    }

    if (targetId !== session.minigameId) {
      session.minigameId = targetId
      session.gameSettings = resolveSessionSettings(targetId)
    }

    session.minigameManager.setGameSettings(targetId, session.gameSettings)
    session.lastResult = undefined
    session.awards = undefined

    const onBeforeStart = (started: MinigameStartResult) => {
      session.phase = "active"
      session.roundNumber = started.roundNumber

      if (session.mode === "practice") {
        session.practiceCount = 0
        session.practiceProgressByClient.clear()
      }

      const activeData: StatusDataMap[typeof STATUS.MINIGAME_ACTIVE] = {
        minigameId: started.minigameId,
        name: started.name,
        roundNumber: started.roundNumber,
        players: started.players,
        isPractice: session.mode === "practice" ? true : undefined,
      }

      broadcastStatusToLivePlayers(io, session, {
        name: STATUS.MINIGAME_ACTIVE,
        data: activeData,
      })
      this.emitState(io, session)
    }

    const started =
      session.mode === "practice"
        ? session.minigameManager.startPractice(targetId, onBeforeStart)
        : session.minigameManager.startRound(targetId, undefined, onBeforeStart)

    if (!started) {
      if (session.phase === "active") {
        session.phase = "idle"
        broadcastStatusToLivePlayers(io, session, {
          name: STATUS.WAIT,
          data: { text: "game:waitingForPlayers" },
        })
        this.emitState(io, session)
      }

      return
    }

    if (session.phase === "active") {
      this.emitState(io, session)
    }
  }

  skipRound(io: Server, session: SandboxSessionInternal): void {
    if (session.mode === "practice") {
      session.minigameManager.stopPractice()
    } else {
      session.minigameManager.skipRound()
    }

    session.phase = "idle"
    broadcastStatusToLivePlayers(io, session, {
      name: STATUS.WAIT,
      data: { text: "game:waitingForPlayers" },
    })
    this.emitState(io, session)
  }

  resetSession(io: Server, session: SandboxSessionInternal): void {
    session.minigameManager.resetSession()
    session.minigameManager.setGameSettings(
      session.minigameId,
      session.gameSettings,
    )
    session.phase = "idle"
    session.roundNumber = 0
    session.practiceCount = 0
    session.practiceProgressByClient.clear()
    session.lastResult = undefined
    session.awards = undefined
    session.eventLog = []

    broadcastStatusToLivePlayers(io, session, {
      name: STATUS.WAIT,
      data: { text: "game:waitingForPlayers" },
    })
    this.emitState(io, session)
  }

  simulatePracticeAnswer(
    io: Server,
    session: SandboxSessionInternal,
    data: {
      correct?: boolean
      playerId?: string
      username?: string
      roundCompleted?: boolean
    },
  ): void {
    if (!session.minigameManager.isActive()) {
      session.minigameManager.setGameSettings(
        session.minigameId,
        session.gameSettings,
      )
      const started = session.minigameManager.startPractice(
        session.minigameId,
        (info) => {
          session.mode = "practice"
          session.phase = "active"
          session.roundNumber = info.roundNumber

          broadcastStatusToLivePlayers(io, session, {
            name: STATUS.MINIGAME_ACTIVE,
            data: {
              minigameId: info.minigameId,
              name: info.name,
              roundNumber: info.roundNumber,
              players: info.players,
              isPractice: true,
            },
          })
          this.emitState(io, session)
        },
      )

      if (!started) {
        if (session.phase === "active") {
          session.phase = "idle"
          broadcastStatusToLivePlayers(io, session, {
            name: STATUS.WAIT,
            data: { text: "game:waitingForPlayers" },
          })
          this.emitState(io, session)
        }

        return
      }
    }

    const allPlayers = session.minigameManager.getCurrentPlayers()
    const matched = data.playerId
      ? allPlayers.find(
          (p) => p.id === data.playerId || p.clientId === data.playerId,
        )
      : allPlayers[0]

    const trimmedName = data.username?.trim()
    const player: MinigamePlayer = matched ?? {
      id: "sandbox-demo-player",
      clientId: "sandbox-demo-player",
      username:
        trimmedName && trimmedName.length > 0 ? trimmedName : "Demo Student",
      connected: true,
    }

    const correct = data.correct ?? true
    let progress = session.practiceProgressByClient.get(player.clientId)

    if (!progress) {
      progress = { completed: 0, round: 1 }
      session.practiceProgressByClient.set(player.clientId, progress)
    }

    const currentRound = progress.round
    let completedCount = progress.completed
    let isRoundCompleted = false

    if (correct) {
      completedCount = data.roundCompleted
        ? SANDBOX_PRACTICE_QUESTIONS_PER_ROUND
        : progress.completed + 1
      isRoundCompleted =
        Boolean(data.roundCompleted) ||
        completedCount >= SANDBOX_PRACTICE_QUESTIONS_PER_ROUND

      if (isRoundCompleted) {
        progress.completed = 0
        progress.round += 1
      } else {
        progress.completed = completedCount
      }
    }

    session.practiceCount += 1

    pushEventLog(session, {
      dir: "c2s",
      event: "simulatePracticeAnswer",
      payload: {
        playerId: player.id,
        username: player.username,
        correct,
        completedCount,
        totalQuestions: SANDBOX_PRACTICE_QUESTIONS_PER_ROUND,
        practiceRound: currentRound,
        roundCompleted: isRoundCompleted,
      },
    })

    session.minigameManager.handlePracticeAnswer({
      player,
      correct,
      questionIndex: Math.max(0, completedCount - 1),
      timestamp: Date.now(),
      completedCount,
      totalQuestions: SANDBOX_PRACTICE_QUESTIONS_PER_ROUND,
      practiceRound: currentRound,
      roundCompleted: isRoundCompleted,
    })

    this.emitState(io, session)
  }

  previewAwards(io: Server, session: SandboxSessionInternal): void {
    const activeMode = session.minigameManager.getMode()

    if (activeMode === "practice") {
      session.minigameManager.stopPractice()
    } else if (activeMode === "versus") {
      session.minigameManager.skipRound()
    }

    const minigameAwards = session.minigameManager.getSessionAwardsSnapshot()
    const currentPlayers = session.minigameManager.peekCurrentPlayers()
    const quizAward = buildSampleQuizAward(currentPlayers)

    session.awards = [...minigameAwards, quizAward]
    session.phase = "awards"
    broadcastStatusToLivePlayers(io, session, buildLivePlayerStatus(session))
    this.emitState(io, session)
  }

  handlePlayerAction(
    session: SandboxSessionInternal,
    socketId: string,
    action: MinigameAction,
  ): void {
    if (!this.sessionsById.has(session.sandboxId)) {
      return
    }

    const actingPlayer = session.livePlayers.find((p) => p.id === socketId)

    if (!actingPlayer) {
      return
    }

    pushEventLog(session, {
      dir: "c2s",
      event: `playerAction:${action.type}`,
      payload: { clientId: actingPlayer.clientId, payload: action.payload },
    })

    session.minigameManager.handlePlayerAction(actingPlayer.clientId, action)

    if (this.io) {
      this.scheduleEmitState(this.io, session)
    }
  }

  handleHostAction(
    session: SandboxSessionInternal,
    action: MinigameAction,
  ): void {
    if (!this.sessionsById.has(session.sandboxId)) {
      return
    }

    pushEventLog(session, {
      dir: "c2s",
      event: `hostAction:${action.type}`,
      payload: action.payload,
    })

    session.minigameManager.handleHostAction(action)

    if (this.io) {
      this.scheduleEmitState(this.io, session)
    }
  }

  private scheduleEmitState(io: Server, session: SandboxSessionInternal): void {
    let emitter = this.throttledStateEmitters.get(session.sandboxId)

    if (!emitter) {
      emitter = throttle(() => {
        if (!this.sessionsById.has(session.sandboxId)) {
          return
        }

        const activeIo = this.io ?? io
        this.emitState(activeIo, session)
      }, 150)
      this.throttledStateEmitters.set(session.sandboxId, emitter)
    }

    emitter()
  }

  joinLivePlayer(
    io: Server,
    session: SandboxSessionInternal,
    params: { socket: Socket; username: string },
  ): void {
    const { socket, username } = params
    const clientId = socket.handshake.auth.clientId as string
    const existing = session.livePlayers.find((p) => p.clientId === clientId)

    if (existing) {
      this.reconnectLivePlayer(io, session, socket)

      return
    }

    const parsed = usernameValidator.safeParse(username)

    if (parsed.error) {
      socket.emit(EVENTS.GAME.ERROR_MESSAGE, parsed.error.issues[0].message)

      return
    }

    const trimmedUsername = parsed.data
    const normalized = trimmedUsername.toLowerCase()
    const taken = [...session.bots, ...session.livePlayers].some(
      (p) => p.username.trim().toLowerCase() === normalized,
    )

    if (taken) {
      socket.emit(EVENTS.GAME.ERROR_MESSAGE, "errors:game.usernameTaken")

      return
    }

    socket.join(session.sandboxId)

    const usedAvatars = [...session.bots, ...session.livePlayers]
      .map((p) => p.avatar)
      .filter((id): id is string => typeof id === "string" && id.length > 0)

    const player: MinigamePlayer = {
      id: socket.id,
      clientId,
      username: trimmedUsername,
      connected: true,
      avatar: pickRandomAvatarId(usedAvatars),
      accessory: DEFAULT_ACCESSORY_ID,
    }

    session.livePlayers.push(player)
    socket.emit(EVENTS.GAME.SUCCESS_JOIN, session.sandboxId)

    if (session.minigameManager.isActive()) {
      session.minigameManager.handlePlayerJoin(player)
    }

    const syncStatus = buildLivePlayerStatus(session)
    socket.emit(EVENTS.GAME.STATUS, syncStatus)

    emitRoomPlayerCount(io, session)
    this.emitState(io, session)
  }

  reconnectLivePlayer(
    io: Server,
    session: SandboxSessionInternal,
    socket: Socket,
  ): void {
    const clientId = socket.handshake.auth.clientId as string
    const player = session.livePlayers.find((p) => p.clientId === clientId)

    if (!player) {
      socket.emit(EVENTS.GAME.RESET, "errors:game.notFound")

      return
    }

    const pending = session.pendingPlayerLeaves.get(clientId)

    if (pending) {
      clearTimeout(pending)
      session.pendingPlayerLeaves.delete(clientId)
    }

    if (player.connected && player.id !== socket.id) {
      io.to(player.id).emit(
        EVENTS.GAME.RESET,
        "errors:game.playerAlreadyConnected",
      )
      io.in(player.id).socketsLeave(session.sandboxId)
    }

    socket.join(session.sandboxId)
    player.id = socket.id
    player.connected = true

    const status = buildLivePlayerStatus(session)

    socket.emit(EVENTS.PLAYER.SUCCESS_RECONNECT, {
      gameId: session.sandboxId,
      inviteCode: session.inviteCode,
      currentQuestion: { current: 1, total: 1 },
      status,
      player: { username: player.username, points: 0 },
    })

    if (session.minigameManager.isActive()) {
      session.minigameManager.handlePlayerReconnect(player)
    }

    emitRoomPlayerCount(io, session)
    this.emitState(io, session)
  }

  handleManagerDisconnect(io: Server, session: SandboxSessionInternal): void {
    session.managerConnected = false

    if (session.managerDisconnectTimeout) {
      clearTimeout(session.managerDisconnectTimeout)
    }

    session.managerDisconnectTimeout = setTimeout(() => {
      session.managerDisconnectTimeout = null
      this.destroySession(session.sandboxId, io)
    }, DISCONNECT_GRACE_MS)
  }

  handlePlayerDisconnect(
    io: Server,
    session: SandboxSessionInternal,
    socketId: string,
  ): void {
    const player = session.livePlayers.find((p) => p.id === socketId)

    if (!player) {
      return
    }

    player.connected = false

    const existingTimeout = session.pendingPlayerLeaves.get(player.clientId)

    if (existingTimeout) {
      clearTimeout(existingTimeout)
    }

    const timeout = setTimeout(() => {
      session.pendingPlayerLeaves.delete(player.clientId)
      const index = session.livePlayers.findIndex(
        (p) => p.clientId === player.clientId,
      )

      if (index !== -1) {
        const [removed] = session.livePlayers.splice(index, 1)

        if (session.minigameManager.isActive()) {
          session.minigameManager.handlePlayerLeave(removed)
        }

        emitRoomPlayerCount(io, session)
        this.emitState(io, session)
      }
    }, DISCONNECT_GRACE_MS)

    session.pendingPlayerLeaves.set(player.clientId, timeout)
    emitRoomPlayerCount(io, session)
    this.emitState(io, session)
  }

  emitState(io: Server, session: SandboxSessionInternal): void {
    if (!this.sessionsById.has(session.sandboxId)) {
      return
    }

    io.to(session.managerSocketId).emit(
      EVENTS.SANDBOX.STATE,
      toSandboxState(session),
    )
  }

  private generateUniqueInviteCode(): string {
    return allocateInviteCode((code) => this.sessionsByInviteCode.has(code))
  }
}

export default SandboxService

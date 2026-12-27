import { EVENTS } from "@razzia/common/constants"
import type {
  AnswerSubmission,
  GameMode,
  GameResult,
  LobbyPollKind,
  LobbyPollOption,
  LobbyPollOptionInput,
  LobbyPollState,
  Player,
  QuizPlayerStat,
  Quizz,
  QuizzWithId,
  SessionAward,
  TeamConfig,
  TeamId,
} from "@razzia/common/types/game"
import type { Server, Socket } from "@razzia/common/types/game/socket"
import {
  STATUS,
  type Status,
  type StatusDataMap,
} from "@razzia/common/types/game/status"
import {
  canReverseRaceQuestions,
  getQuestionLobbyPreviews,
} from "@razzia/common/utils/questions"
import {
  balancePlayerTeams,
  DEFAULT_TEAM_CONFIG,
  getActiveTeamIds,
  pickSmallestTeamId,
} from "@razzia/common/utils/teams"
import type { MinigameAction } from "@razzia/minigames/sdk"
import { saveResult } from "@razzia/socket/services/config"
import { CooldownTimer } from "@razzia/socket/services/game/cooldown-timer"
import { PlayerManager } from "@razzia/socket/services/game/player-manager"
import type { RaceSubmission } from "@razzia/socket/services/game/race-manager"
import {
  RoundManager,
  type RoundStartOptions,
} from "@razzia/socket/services/game/round-manager"
import type { SprintSubmission } from "@razzia/socket/services/game/sprint-manager"
import { allocateInviteCode } from "@razzia/socket/services/invite-codes"
import Registry from "@razzia/socket/services/registry"
import { getServerJoinUrlInfo } from "@razzia/socket/utils/join-url"
import { v7 as uuid } from "uuid"

const registry = Registry.getInstance()

class Game {
  readonly gameId: string
  readonly inviteCode: string
  private quizzId: string

  private readonly io: Server
  private readonly _manager: {
    id: string
    clientId: string
    connected: boolean
  }
  private quizz: Quizz
  private originalQuizz: Quizz
  readonly playerManager: PlayerManager
  private readonly round: RoundManager
  private readonly cooldown: CooldownTimer
  private readonly onSaveResult: (_result: GameResult) => void

  private lastBroadcastStatus: {
    name: Status
    data: StatusDataMap[Status]
  } | null = null
  private managerStatus: {
    name: Status
    data: StatusDataMap[Status]
  } | null = null
  private readonly playerStatus = new Map<
    string,
    { name: Status; data: StatusDataMap[Status] }
  >()
  private lobbyPoll: {
    id: string
    kind: LobbyPollKind
    title: string
    options: LobbyPollOptionInput[]
    votesByClientId: Map<string, string>
  } | null = null
  readonly pendingLobbyLeaves = new Map<string, NodeJS.Timeout>()
  private pendingManagerLobbyLeave: NodeJS.Timeout | null = null
  private _locked = false
  private teamConfig: TeamConfig = { ...DEFAULT_TEAM_CONFIG }
  private practiceResultsSaved = false

  // oxlint-disable-next-line max-params
  constructor(
    io: Server,
    socket: Socket,
    quizz: Quizz,
    onSaveResult?: (_result: GameResult) => void,
  ) {
    const clientId = socket.handshake.auth.clientId as string

    this.io = io
    this.onSaveResult = onSaveResult ?? saveResult
    this.originalQuizz = structuredClone(quizz)
    this.quizz = structuredClone(this.originalQuizz)
    this.gameId = uuid()
    this.quizzId = (quizz as Partial<QuizzWithId>).id ?? ""
    this.inviteCode = allocateInviteCode((code) =>
      Boolean(registry.getGameByInviteCode(code)),
    )
    this._manager = {
      id: socket.id,
      clientId,
      connected: true,
    }

    this.cooldown = new CooldownTimer(io, this.gameId)

    this.playerManager = new PlayerManager({
      io,
      gameId: this.gameId,
      getManagerId: () => this._manager.id,
      isStarted: () => this.started,
    })

    this.round = new RoundManager({
      quizz: this.quizz,
      players: this.playerManager,
      cooldown: this.cooldown,
      io,
      gameId: this.gameId,
      getManagerId: () => this._manager.id,
      broadcast: this.broadcastStatus.bind(this),
      send: this.sendStatus.bind(this),
      onNewQuestion: () => {
        this.playerStatus.clear()
        this.managerStatus = null
      },
      onGameFinished: (result) => {
        this.onSaveResult(result)
      },
      onSavePracticeResults: (extras) => {
        this.savePracticeResults(extras)
      },
    })

    socket.join(this.gameId)
    socket.emit(EVENTS.MANAGER.GAME_CREATED, {
      gameId: this.gameId,
      inviteCode: this.inviteCode,
      quizzId: this.quizzId,
    })

    console.log(
      `New game created: ${this.inviteCode} subject: ${quizz.subject}`,
    )
  }

  get manager() {
    return this._manager
  }

  get players(): Player[] {
    return this.playerManager.getAll()
  }

  get started(): boolean {
    return this.round.isStarted()
  }

  get mode(): GameMode {
    return this.round.getMode()
  }

  get locked(): boolean {
    return this._locked
  }

  setLocked(locked: boolean): void {
    this._locked = locked

    if (this.managerStatus?.name === STATUS.SHOW_ROOM) {
      this.managerStatus = {
        name: STATUS.SHOW_ROOM,
        data: {
          ...(this.managerStatus
            .data as StatusDataMap[typeof STATUS.SHOW_ROOM]),
          locked,
        },
      }
    }

    this.io.to(this.gameId).emit(EVENTS.GAME.ROOM_LOCK_CHANGED, locked)
    this.io.to(this._manager.id).emit(EVENTS.GAME.ROOM_LOCK_CHANGED, locked)
  }

  setAutoAdvance(enabled: boolean): void {
    this.round.setAutoAdvance(enabled)
  }

  private broadcastTeamConfig(): void {
    this.io.to(this.gameId).emit(EVENTS.GAME.TEAM_CONFIG, this.teamConfig)
    this.io.to(this._manager.id).emit(EVENTS.GAME.TEAM_CONFIG, this.teamConfig)
  }

  private ensurePlayersAssignedToActiveTeams(): void {
    const activeTeamIds = getActiveTeamIds(this.teamConfig.teamCount)
    const activeSet = new Set<TeamId>(activeTeamIds)
    const simulated = this.playerManager.getAll().map((p) => ({
      id: p.id,
      connected: p.connected,
      teamId: p.teamId && activeSet.has(p.teamId) ? p.teamId : undefined,
    }))
    const assignments = new Map<string, TeamId | undefined>()

    for (const entry of simulated) {
      if (!entry.teamId) {
        const picked = pickSmallestTeamId(simulated, activeTeamIds)
        entry.teamId = picked
      }

      assignments.set(entry.id, entry.teamId)
    }

    this.playerManager.applyTeamAssignments(assignments)
  }

  setTeamConfig(socket: Socket, patch: Partial<TeamConfig>): void {
    if (this._manager.id !== socket.id || this.started) {
      return
    }

    this.teamConfig = {
      ...this.teamConfig,
      ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
      ...(patch.teamCount !== undefined ? { teamCount: patch.teamCount } : {}),
      ...(patch.assignment !== undefined
        ? { assignment: patch.assignment }
        : {}),
      ...(patch.scoring !== undefined ? { scoring: patch.scoring } : {}),
    }

    if (!this.teamConfig.enabled) {
      const cleared = new Map<string, TeamId | undefined>()

      for (const player of this.playerManager.getAll()) {
        cleared.set(player.id, undefined)
      }

      this.playerManager.applyTeamAssignments(cleared)
    } else {
      this.ensurePlayersAssignedToActiveTeams()
    }

    this.broadcastTeamConfig()
  }

  balanceTeams(socket: Socket): void {
    if (
      this._manager.id !== socket.id ||
      this.started ||
      !this.teamConfig.enabled
    ) {
      return
    }

    const activeTeamIds = getActiveTeamIds(this.teamConfig.teamCount)
    const shuffled = [...this.playerManager.getAll()]

    for (let i = shuffled.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1))
      const temp = shuffled[i]
      shuffled[i] = shuffled[j]
      shuffled[j] = temp
    }

    const assignments = balancePlayerTeams(shuffled, activeTeamIds)
    this.playerManager.applyTeamAssignments(assignments)
  }

  assignPlayerTeam(socket: Socket, playerId: string, teamId: TeamId): void {
    if (
      this._manager.id !== socket.id ||
      this.started ||
      !this.teamConfig.enabled
    ) {
      return
    }

    if (!getActiveTeamIds(this.teamConfig.teamCount).includes(teamId)) {
      return
    }

    this.playerManager.setTeam(playerId, teamId)
  }

  selectTeam(socket: Socket, teamId: TeamId): void {
    if (
      this.started ||
      !this.teamConfig.enabled ||
      this.teamConfig.assignment !== "self"
    ) {
      return
    }

    if (!getActiveTeamIds(this.teamConfig.teamCount).includes(teamId)) {
      return
    }

    this.playerManager.setTeam(socket.id, teamId)
  }

  getTeamConfig(): TeamConfig {
    return { ...this.teamConfig }
  }

  getQuizzId(): string {
    return this.quizzId
  }

  getPlayerReconnectToken(clientId: string): string | undefined {
    return this.playerManager.getReconnectToken(clientId)
  }

  resetAllAndLeave(message: string): void {
    this.io.to(this.gameId).emit(EVENTS.GAME.RESET, message)
    this.io.in(this.gameId).socketsLeave(this.gameId)
  }

  // Status broadcasting

  private broadcastStatus<T extends Status>(status: T, data: StatusDataMap[T]) {
    const statusData = { name: status, data }
    this.lastBroadcastStatus = statusData
    this.io.to(this.gameId).emit(EVENTS.GAME.STATUS, statusData)
  }

  private sendStatus<T extends Status>(
    target: string,
    status: T,
    data: StatusDataMap[T],
  ) {
    const statusData = { name: status, data }

    if (this._manager.id === target) {
      this.managerStatus = statusData
    } else {
      this.playerStatus.set(target, statusData)
    }

    this.io.to(target).emit(EVENTS.GAME.STATUS, statusData)
  }

  private buildLobbyPollState(clientId?: string): LobbyPollState | null {
    if (!this.lobbyPoll) {
      return null
    }

    const counts = new Map<string, number>()

    for (const optionId of this.lobbyPoll.votesByClientId.values()) {
      counts.set(optionId, (counts.get(optionId) ?? 0) + 1)
    }

    const options: LobbyPollOption[] = this.lobbyPoll.options.map((opt) => ({
      id: opt.id,
      label: opt.label,
      votes: counts.get(opt.id) ?? 0,
    }))

    const base: LobbyPollState = {
      id: this.lobbyPoll.id,
      kind: this.lobbyPoll.kind,
      title: this.lobbyPoll.title,
      options,
      totalVotes: this.lobbyPoll.votesByClientId.size,
      totalPlayers: this.playerManager.joinedCount(),
    }

    if (clientId !== undefined) {
      base.myVoteOptionId = this.lobbyPoll.votesByClientId.get(clientId) ?? null
    }

    return base
  }

  private broadcastLobbyPoll(): void {
    this.io
      .to(this.gameId)
      .emit(EVENTS.GAME.LOBBY_POLL, this.buildLobbyPollState())
  }

  private clearLobbyPoll(): void {
    if (this.lobbyPoll !== null) {
      this.lobbyPoll = null
      this.broadcastLobbyPoll()
    }
  }

  // Player actions

  join(socket: Socket, username: string) {
    const clientId = socket.handshake.auth.clientId as string
    const existingPlayer = this.playerManager.findByClientId(clientId)

    if (this._locked && !existingPlayer) {
      socket.emit(EVENTS.GAME.ERROR_MESSAGE, "errors:game.roomLocked")

      return
    }

    const joinedPlayer = this.playerManager.join(socket, username)

    if (!joinedPlayer) {
      return
    }

    if (this.teamConfig.enabled) {
      const activeTeamIds = getActiveTeamIds(this.teamConfig.teamCount)
      const pickedTeamId = pickSmallestTeamId(
        this.playerManager
          .getAll()
          .filter((p) => p.id !== joinedPlayer.id),
        activeTeamIds,
      )
      this.playerManager.setTeam(joinedPlayer.id, pickedTeamId)
      socket.emit(EVENTS.GAME.TEAM_CONFIG, this.teamConfig)
    }

    if (this.started) {
      this.round.playerJoinedMidGame(socket, this.lastBroadcastStatus)
    } else {
      this.sendStatus(socket.id, STATUS.WAIT, {
        text: "game:waitingForPlayers",
        correctSentences: getQuestionLobbyPreviews(this.quizz.questions),
      })

      if (this.lobbyPoll) {
        this.broadcastLobbyPoll()
        socket.emit(
          EVENTS.GAME.LOBBY_POLL,
          this.buildLobbyPollState(joinedPlayer.clientId),
        )
      }
    }
  }

  kickPlayer(socket: Socket, playerId: string) {
    const target = this.playerManager.findById(playerId)

    if (this.playerManager.kick(socket, playerId)) {
      this.playerStatus.delete(playerId)

      if (target) {
        this.round.removePlayerAnswer(target.id)
        this.round.handlePlayerLeave(target)
        this.round.checkAllAnswered()

        if (this.started && this.mode === "practice") {
          this.round.emitPracticeProgress()
        }

        if (this.lobbyPoll) {
          this.lobbyPoll.votesByClientId.delete(target.clientId)
          this.broadcastLobbyPoll()
        }
      }
    }
  }

  updatePlayerAvatar(
    socket: Socket,
    avatar?: string,
    accessory?: string,
  ): void {
    if (this.started) {
      return
    }

    this.playerManager.updateAvatar(socket, avatar, accessory)
  }

  setPlayerReady(socket: Socket, ready: boolean): void {
    if (this.started) {
      return
    }

    this.playerManager.setReady(socket, ready)
  }

  startLobbyPoll(
    socket: Socket,
    payload: {
      kind: LobbyPollKind
      title: string
      options: LobbyPollOptionInput[]
    },
  ): void {
    if (this._manager.id !== socket.id || this.started) {
      return
    }

    const seen = new Set<string>()
    const cleanOptions: LobbyPollOptionInput[] = []

    for (const option of payload.options) {
      const id = option.id.trim()
      const label = option.label.trim()

      if (id.length === 0 || label.length === 0 || seen.has(id)) {
        continue
      }

      seen.add(id)
      cleanOptions.push({ id, label })

      if (cleanOptions.length >= 12) {
        break
      }
    }

    if (cleanOptions.length < 2) {
      return
    }

    this.lobbyPoll = {
      id: uuid(),
      kind: payload.kind,
      title: payload.title.trim() || "Class Poll",
      options: cleanOptions,
      votesByClientId: new Map(),
    }
    this.broadcastLobbyPoll()
  }

  closeLobbyPoll(socket: Socket): void {
    if (this._manager.id !== socket.id) {
      return
    }

    this.clearLobbyPoll()
  }

  voteLobbyPoll(socket: Socket, pollId: string, optionId: string): void {
    if (this.started || !this.lobbyPoll || this.lobbyPoll.id !== pollId) {
      return
    }

    const player = this.playerManager.findById(socket.id)

    if (!player) {
      return
    }

    const isValidOption = this.lobbyPoll.options.some(
      (opt) => opt.id === optionId,
    )

    if (!isValidOption) {
      return
    }

    this.lobbyPoll.votesByClientId.set(player.clientId, optionId)
    this.broadcastLobbyPoll()
  }

  // Reconnect

  reconnectManager(socket: Socket) {
    this.clearManagerLobbyTimeout()

    const joinUrlInfo = getServerJoinUrlInfo()
    const hostStatus =
      this.round.getHostReconnectStatus() ??
      this.managerStatus ??
      this.lastBroadcastStatus ??
      (!this.started
        ? {
            name: STATUS.SHOW_ROOM,
            data: {
              text: "game:waitingForPlayers",
              inviteCode: this.inviteCode,
              locked: this._locked,
              canReverseRace: canReverseRaceQuestions(
                this.originalQuizz.questions,
              ),
              ...joinUrlInfo,
            },
          }
        : {
            name: STATUS.WAIT,
            data: { text: "game:waitingForPlayers" },
          })

    if (this._manager.connected) {
      if (this._manager.id === socket.id) {
        socket.emit(EVENTS.MANAGER.SUCCESS_RECONNECT, {
          gameId: this.gameId,
          inviteCode: this.inviteCode,
          currentQuestion: this.round.getReconnectInfo(),
          status: hostStatus,
          players: this.playerManager.getAll(),
          quizzId: this.quizzId,
          mode: this.mode,
          sessionTimer: this.round.getSessionTimerState(),
          lobbyPoll: this.started ? null : this.buildLobbyPollState(),
          minigameOptions: this.round.getMinigameOptions(),
          raceOptions: this.round.getRaceOptions(),
          canReverseRace: canReverseRaceQuestions(this.originalQuizz.questions),
          ...joinUrlInfo,
          locked: this._locked,
          autoAdvance: this.round.getAutoAdvanceState(),
          teamConfig: this.teamConfig,
        })
        socket.emit(EVENTS.GAME.TOTAL_PLAYERS, this.playerManager.joinedCount())
        this.syncManagerAfterReconnect(socket)

        return
      }

      const oldManagerId = this._manager.id
      this.io
        .to(oldManagerId)
        .emit(EVENTS.GAME.RESET, "errors:game.managerAlreadyConnected")
      this.io.in(oldManagerId).socketsLeave(this.gameId)
    }

    socket.join(this.gameId)
    this._manager.id = socket.id
    this._manager.connected = true

    socket.emit(EVENTS.MANAGER.SUCCESS_RECONNECT, {
      gameId: this.gameId,
      inviteCode: this.inviteCode,
      currentQuestion: this.round.getReconnectInfo(),
      status: hostStatus,
      players: this.playerManager.getAll(),
      quizzId: this.quizzId,
      mode: this.mode,
      sessionTimer: this.round.getSessionTimerState(),
      lobbyPoll: this.started ? null : this.buildLobbyPollState(),
      minigameOptions: this.round.getMinigameOptions(),
      raceOptions: this.round.getRaceOptions(),
      canReverseRace: canReverseRaceQuestions(this.originalQuizz.questions),
      ...joinUrlInfo,
      locked: this._locked,
      autoAdvance: this.round.getAutoAdvanceState(),
      teamConfig: this.teamConfig,
    })
    socket.emit(EVENTS.GAME.TOTAL_PLAYERS, this.playerManager.joinedCount())
    this.syncManagerAfterReconnect(socket)

    registry.reactivateGame(this.gameId)
    console.log(`Manager reconnected to game ${this.inviteCode}`)
  }

  private syncManagerAfterReconnect(socket: Socket) {
    if (this.mode === "race" && this.started) {
      const progress = this.round.getLastRaceProgress()

      if (progress) {
        socket.emit(EVENTS.RACE.PROGRESS, progress)
      }
    }

    if (this.round.getMinigamePhase() === "sprint") {
      const progress = this.round.getLastSprintProgress()

      if (progress) {
        socket.emit(EVENTS.SPRINT.PROGRESS, progress)
      }
    }

    if (this.round.isMinigameActiveOrPractice()) {
      this.round.handleHostReconnect()
    }
  }

  reconnectPlayer(socket: Socket, reconnectToken?: string) {
    const clientId = socket.handshake.auth.clientId as string
    const player = this.playerManager.findByClientId(clientId)

    if (!player) {
      socket.emit(EVENTS.GAME.RESET, "errors:game.notFound")

      return
    }

    if (
      player.id !== socket.id &&
      !this.playerManager.verifyReconnectToken(clientId, reconnectToken)
    ) {
      socket.emit(EVENTS.GAME.RESET, "errors:game.notFound")

      return
    }

    const pendingLeave = this.pendingLobbyLeaves.get(clientId)

    if (pendingLeave) {
      clearTimeout(pendingLeave)
      this.pendingLobbyLeaves.delete(clientId)
    }

    const storedToken = this.playerManager.getReconnectToken(clientId)

    if (player.connected) {
      if (player.id === socket.id) {
        const specialReconnect = this.round.getPlayerReconnectInfo(player)
        let status = specialReconnect?.status ??
          this.playerStatus.get(socket.id) ??
          this.lastBroadcastStatus ?? {
            name: STATUS.WAIT,
            data: { text: "game:waitingForPlayers" },
          }

        // Clone to avoid mutating shared state reference
        status = structuredClone(status)

        if (this.mode === "practice" && status.name === STATUS.SHOW_RESULT) {
          status = this.round.getPracticeNextQuestionStatus(player.clientId)
          this.playerStatus.set(socket.id, status)
        } else if (specialReconnect) {
          this.playerStatus.set(socket.id, status)
        }

        if (status.name === STATUS.WAIT && !this.started) {
          status.data = {
            ...status.data,
            correctSentences: getQuestionLobbyPreviews(this.quizz.questions),
          }
        }

        socket.emit(EVENTS.PLAYER.SUCCESS_RECONNECT, {
          gameId: this.gameId,
          inviteCode: this.inviteCode,
          currentQuestion:
            specialReconnect?.currentQuestion ??
            this.round.getReconnectInfo(player.clientId),
          status,
          player: {
            username: player.username,
            points: player.points,
            avatar: player.avatar,
            accessory: player.accessory,
            ready: Boolean(player.ready),
            ...(player.teamId ? { teamId: player.teamId } : {}),
          },
          practiceRound: player.practiceRound ?? 1,
          ...(storedToken ? { reconnectToken: storedToken } : {}),
          lobbyPoll: this.started
            ? null
            : this.buildLobbyPollState(player.clientId),
          teamConfig: this.teamConfig,
          practiceMinigameId: this.round.getActivePracticeMinigameId(),
        })
        socket.emit(EVENTS.GAME.TOTAL_PLAYERS, this.playerManager.joinedCount())
        this.io.to(this._manager.id).emit(EVENTS.MANAGER.UPDATE_PLAYER, player)
        this.playerManager.broadcastCount()

        if (this.started && this.mode === "practice") {
          this.round.emitPracticeProgress()
        }

        this.round.handlePlayerReconnect(player)

        return
      }

      const oldPlayerId = player.id
      this.io
        .to(oldPlayerId)
        .emit(EVENTS.GAME.RESET, "errors:game.playerAlreadyConnected")
      this.io.in(oldPlayerId).socketsLeave(this.gameId)
    }

    socket.join(this.gameId)

    const oldSocketId = player.id
    this.playerManager.updateSocketId(oldSocketId, socket.id)
    this.round.updatePlayerId(oldSocketId, socket.id)
    player.connected = true

    const specialReconnect = this.round.getPlayerReconnectInfo(player)
    let status = specialReconnect?.status ??
      this.playerStatus.get(oldSocketId) ??
      this.lastBroadcastStatus ?? {
        name: STATUS.WAIT,
        data: { text: "game:waitingForPlayers" },
      }

    // Clone to avoid mutating shared state reference
    status = structuredClone(status)

    if (this.mode === "practice" && status.name === STATUS.SHOW_RESULT) {
      status = this.round.getPracticeNextQuestionStatus(player.clientId)
    }

    if (status.name === STATUS.WAIT && !this.started) {
      status.data = {
        ...status.data,
        correctSentences: getQuestionLobbyPreviews(this.quizz.questions),
      }
    }

    // Migrate player status from old socket ID to new socket ID
    this.playerStatus.delete(oldSocketId)
    this.playerStatus.set(socket.id, status)

    socket.emit(EVENTS.PLAYER.SUCCESS_RECONNECT, {
      gameId: this.gameId,
      inviteCode: this.inviteCode,
      currentQuestion:
        specialReconnect?.currentQuestion ??
        this.round.getReconnectInfo(player.clientId),
      status,
      player: {
        username: player.username,
        points: player.points,
        avatar: player.avatar,
        accessory: player.accessory,
        ready: Boolean(player.ready),
        ...(player.teamId ? { teamId: player.teamId } : {}),
      },
      practiceRound: player.practiceRound ?? 1,
      ...(storedToken ? { reconnectToken: storedToken } : {}),
      lobbyPoll: this.started
        ? null
        : this.buildLobbyPollState(player.clientId),
      teamConfig: this.teamConfig,
      practiceMinigameId: this.round.getActivePracticeMinigameId(),
    })
    socket.emit(EVENTS.GAME.TOTAL_PLAYERS, this.playerManager.joinedCount())
    this.io.to(this._manager.id).emit(EVENTS.MANAGER.UPDATE_PLAYER, player)
    this.playerManager.broadcastCount()

    if (this.started && this.mode === "practice") {
      this.round.emitPracticeProgress()
    }

    this.round.handlePlayerReconnect(player)

    console.log(
      `Player ${player.username} reconnected to game ${this.inviteCode}`,
    )
  }

  // Disconnect helpers

  setManagerDisconnected() {
    this._manager.connected = false
  }

  setManagerLobbyTimeout(timeout: NodeJS.Timeout) {
    this.clearManagerLobbyTimeout()
    this.pendingManagerLobbyLeave = timeout
  }

  clearManagerLobbyTimeout() {
    if (this.pendingManagerLobbyLeave) {
      clearTimeout(this.pendingManagerLobbyLeave)
      this.pendingManagerLobbyLeave = null
    }
  }

  removePlayer(socketId: string): Player | undefined {
    const player = this.playerManager.findById(socketId)

    if (!player) {
      return undefined
    }

    const { clientId } = player

    const existing = this.pendingLobbyLeaves.get(clientId)

    if (existing) {
      clearTimeout(existing)
      this.pendingLobbyLeaves.delete(clientId)
    }

    const removedPlayer = this.playerManager.removeByClientId(clientId)

    if (removedPlayer) {
      this.playerStatus.delete(removedPlayer.id)
      this.io.in(removedPlayer.id).socketsLeave(this.gameId)
      this.round.removePlayerAnswer(removedPlayer.id)
      this.round.handlePlayerLeave(removedPlayer)
      this.round.checkAllAnswered()

      if (this.started && this.mode === "practice") {
        this.round.emitPracticeProgress()
      }

      if (this.lobbyPoll) {
        this.lobbyPoll.votesByClientId.delete(removedPlayer.clientId)
        this.broadcastLobbyPoll()
      }

      this.io
        .to(this._manager.id)
        .emit(EVENTS.MANAGER.REMOVE_PLAYER, removedPlayer.id)
      this.playerManager.broadcastCount()
      console.log(
        `Player ${removedPlayer.username} left game ${this.gameId} after grace period`,
      )
    }

    return player
  }

  setPlayerDisconnected(socketId: string): Player | undefined {
    const player = this.playerManager.findById(socketId)

    if (!player) {
      return undefined
    }

    this.playerManager.setDisconnected(socketId)
    this.io.to(this._manager.id).emit(EVENTS.MANAGER.UPDATE_PLAYER, player)
    this.playerManager.broadcastCount()

    if (this.started && this.mode === "practice") {
      this.round.emitPracticeProgress()
    } else if (this.started && this.mode === "race") {
      this.round.handlePlayerDisconnect(player.clientId)
    } else {
      this.round.checkAllAnswered()
    }

    return player
  }

  // Game flow

  abortCooldown() {
    this.cooldown.abort()
  }

  updateQuiz(quizz: Quizz) {
    if (this.started) {
      return
    }

    this.originalQuizz = structuredClone(quizz)
    this.quizz = structuredClone(this.originalQuizz)
    this.quizzId = (quizz as Partial<QuizzWithId>).id ?? ""
    this.round.updateQuizz(this.quizz)

    // Broadcast the new correctSentences to all players in the lobby
    const players = this.playerManager.getAll()

    for (const player of players) {
      this.sendStatus(player.id, STATUS.WAIT, {
        text: "game:waitingForPlayers",
        correctSentences: getQuestionLobbyPreviews(quizz.questions),
      })
    }

    this.sendStatus(this._manager.id, STATUS.SHOW_ROOM, {
      text: "game:waitingForPlayers",
      inviteCode: this.inviteCode,
      locked: this._locked,
      canReverseRace: canReverseRaceQuestions(quizz.questions),
      ...getServerJoinUrlInfo(),
    })
  }

  async start(
    socket: Socket,
    mode: GameMode = "practice",
    options?: RoundStartOptions,
  ) {
    if (!this.started && this._manager.id === socket.id) {
      this.practiceResultsSaved = false
      this.clearLobbyPoll()

      const awayPlayers = this.playerManager
        .getAll()
        .filter((p) => !p.connected)

      for (const player of awayPlayers) {
        this.removePlayer(player.id)
      }

      if (mode === "versus" && this.teamConfig.enabled) {
        this.ensurePlayersAssignedToActiveTeams()
      }
    }

    await this.round.start(
      socket,
      mode,
      mode === "versus" && this.teamConfig.enabled
        ? { ...options, teamConfig: this.teamConfig }
        : options,
    )
  }

  handleMinigamePlayerAction(socket: Socket, action: MinigameAction): void {
    const player = this.playerManager.findById(socket.id)

    if (!player) {
      return
    }

    this.round.handleMinigamePlayerAction(player.clientId, action)
  }

  handleMinigameHostAction(socket: Socket, action: MinigameAction): void {
    if (this._manager.id !== socket.id) {
      return
    }

    this.round.handleMinigameHostAction(action)
  }

  skipMinigame(socket: Socket): void {
    this.round.skipMinigame(socket)
  }

  continueAfterMinigame(socket: Socket): void {
    this.round.continueAfterMinigame(socket)
  }

  launchMinigameNow(socket: Socket, minigameId?: string): void {
    this.round.launchMinigameNow(socket, minigameId)
  }

  sprintSubmit(socket: Socket, submission: SprintSubmission): void {
    this.round.sprintSubmit(socket, submission)
  }

  sprintSkipToMinigame(socket: Socket): void {
    this.round.sprintSkipToMinigame(socket)
  }

  raceSubmit(socket: Socket, submission: RaceSubmission): void {
    this.round.raceSubmit(socket, submission)
  }

  startNextRace(socket: Socket): Promise<void> {
    return this.round.startNextRace(socket)
  }

  submitAnswer(socket: Socket, submission: AnswerSubmission): void {
    this.round.submitAnswer(socket, submission)
  }

  submitSentence(
    socket: Socket,
    submittedSentence: string,
    submittedChunks: string[],
  ) {
    this.submitAnswer(socket, { submittedSentence, submittedChunks })
  }

  practiceSubmit(
    socket: Socket,
    submission: { questionIndex: number } & AnswerSubmission,
  ): void
  // oxlint-disable-next-line max-params
  practiceSubmit(
    socket: Socket,
    questionIndex: number,
    submittedSentence: string,
    submittedChunks: string[],
  ): void
  // oxlint-disable-next-line max-params
  practiceSubmit(
    socket: Socket,
    questionIndexOrSubmission:
      number | ({ questionIndex: number } & AnswerSubmission),
    submittedSentence?: string,
    submittedChunks?: string[],
  ): void {
    const submission =
      typeof questionIndexOrSubmission === "number"
        ? {
            questionIndex: questionIndexOrSubmission,
            submittedSentence,
            submittedChunks,
          }
        : questionIndexOrSubmission

    this.round.practiceSubmit(socket, submission)
  }

  practiceRestart(socket: Socket): void {
    this.round.practiceRestart(socket)
  }

  nextRound(socket: Socket) {
    this.round.nextQuestion(socket)
  }

  abortRound(socket: Socket) {
    this.round.abortQuestion(socket)
  }

  showLeaderboard(socket?: Socket) {
    this.round.showLeaderboard(socket)
  }

  endGameEarly(socket: Socket) {
    this.round.endGameEarly(socket)
  }

  playAgain(socket: Socket) {
    if (this._manager.id !== socket.id) {
      return
    }

    // Stop any running cooldown (e.g. if called mid-practice-mode)
    this.cooldown.abort()

    // Save practice results if in practice mode before resetting state
    this.savePracticeResults()
    this.practiceResultsSaved = false

    // Remove disconnected ghosts before returning to lobby
    const awayPlayers = this.playerManager.getAll().filter((p) => !p.connected)

    for (const player of awayPlayers) {
      this.removePlayer(player.id)
    }

    // Reset all round + player state
    this.quizz = structuredClone(this.originalQuizz)
    this.round.reset()
    this.playerManager.resetScores()

    for (const timeout of this.pendingLobbyLeaves.values()) {
      clearTimeout(timeout)
    }

    this.pendingLobbyLeaves.clear()

    // Clear status caches so reconnects get a clean slate
    this.lastBroadcastStatus = null
    this.managerStatus = null
    this.playerStatus.clear()
    this.lobbyPoll = null

    const players = this.playerManager.getAll()
    const canReverseRace = canReverseRaceQuestions(this.originalQuizz.questions)
    const joinUrlInfo = getServerJoinUrlInfo()
    const roomStatus = {
      name: STATUS.SHOW_ROOM,
      data: {
        text: "game:waitingForPlayers",
        inviteCode: this.inviteCode,
        locked: this._locked,
        canReverseRace,
        ...joinUrlInfo,
      },
    } as const

    // Send players to a waiting screen (WAIT is already in their component map)
    for (const player of players) {
      this.sendStatus(player.id, STATUS.WAIT, {
        text: "game:waitingForNextGame",
        correctSentences: getQuestionLobbyPreviews(this.quizz.questions),
      })
      this.io.to(player.id).emit(EVENTS.PLAYER.UPDATE, player)
    }

    // Send the manager back to the lobby with the full fresh player list
    this.sendStatus(this._manager.id, STATUS.SHOW_ROOM, {
      text: "game:waitingForPlayers",
      inviteCode: this.inviteCode,
      locked: this._locked,
      canReverseRace,
      ...joinUrlInfo,
    })
    this.io.to(this._manager.id).emit(EVENTS.GAME.SESSION_TIMER, null)
    this.io.to(this.gameId).emit(EVENTS.GAME.LOBBY_POLL, null)
    this.io.to(this._manager.id).emit(EVENTS.MANAGER.SUCCESS_RECONNECT, {
      gameId: this.gameId,
      inviteCode: this.inviteCode,
      currentQuestion: this.round.getReconnectInfo(),
      status: roomStatus,
      players,
      quizzId: this.quizzId,
      mode: this.mode,
      sessionTimer: null,
      lobbyPoll: null,
      minigameOptions: null,
      raceOptions: null,
      canReverseRace,
      ...joinUrlInfo,
      locked: this._locked,
      teamConfig: this.teamConfig,
    })

    // Refresh counts for everyone
    this.broadcastTeamConfig()
    this.io
      .to(this.gameId)
      .emit(EVENTS.GAME.TOTAL_PLAYERS, this.playerManager.joinedCount())
    this.io.to(this.gameId).emit(EVENTS.GAME.UPDATE_QUESTION, null)

    console.log(`Game ${this.inviteCode} reset for a new round`)
  }

  savePracticeResults(extras?: {
    awards?: SessionAward[]
    quizStats?: QuizPlayerStat[]
  }): void {
    if (this.mode !== "practice" || this.practiceResultsSaved) {
      return
    }

    const practiceResults = this.round.getPracticeResults()

    if (practiceResults.length === 0) {
      return
    }

    const resultData: GameResult = {
      id: `${Date.now()}-${uuid().substring(0, 8)}`,
      subject: this.round.getQuizzSubject(),
      date: new Date().toISOString(),
      mode: "practice",
      players: this.players.map((p) => ({
        username: p.username,
        points: p.points,
        rank: 0,
      })),
      questions: [],
      rounds: practiceResults,
      ...(extras?.quizStats && extras.quizStats.length > 0
        ? { quizStats: extras.quizStats }
        : {}),
      ...(extras?.awards && extras.awards.length > 0
        ? { awards: extras.awards }
        : {}),
    }
    this.practiceResultsSaved = true
    this.onSaveResult(resultData)
  }

  destroy() {
    this.savePracticeResults()
    this.cooldown.abort()
    this.playerManager.broadcastCount.cancel()
    this.round.reset()
    this.lobbyPoll = null
    this.clearManagerLobbyTimeout()

    for (const timeout of this.pendingLobbyLeaves.values()) {
      clearTimeout(timeout)
    }

    this.pendingLobbyLeaves.clear()
  }
}

export default Game

import { EVENTS } from "@razzia/common/constants"
import type {
  AnswerSubmission,
  AutoAdvanceState,
  GameMode,
  GameResult,
  GameUpdateQuestion,
  LobbyPollKind,
  LobbyPollOptionInput,
  LobbyPollState,
  MinigameManifest,
  MinigamePlayer,
  MinigameRoundResult,
  MinigameSessionOptions,
  MinigameSettingsValues,
  Player,
  PracticeProgress,
  QuizzWithId,
  RaceOptions,
  SessionAward,
  SessionTimerState,
  TeamConfig,
  TeamId,
} from "@razzia/common/types/game"
import type { Status, StatusDataMap } from "@razzia/common/types/game/status"
import type { ManagerConfig } from "@razzia/common/types/manager"
import type { Server as ServerIO, Socket as SocketIO } from "socket.io"

export type Server = ServerIO<ClientToServerEvents, ServerToClientEvents>

export type Socket = SocketIO<ClientToServerEvents, ServerToClientEvents>

export type SprintProgressData = StatusDataMap["SPRINT_PROGRESS"]

export type RaceProgressData = StatusDataMap["RACE_PROGRESS"]

export interface SandboxEventLogEntry {
  ts: number
  dir: "s2c" | "c2s"
  event: string
  payload: unknown
}

export interface SandboxState {
  sandboxId: string
  inviteCode: string
  minigameId: string
  mode: "versus" | "practice"
  phase: "idle" | "active" | "summary" | "awards"
  roundNumber: number
  players: MinigamePlayer[]
  bots: MinigamePlayer[]
  lastResult?: MinigameRoundResult
  awards?: SessionAward[]
  practiceCount?: number
  gameSettings?: MinigameSettingsValues
  eventLog?: SandboxEventLogEntry[]
  publicJoinUrl?: string
  lanIp?: string
}

export interface Message<K extends keyof StatusDataMap = keyof StatusDataMap> {
  gameId?: string
  status: K
  data: StatusDataMap[K]
}

export interface MessageWithoutStatus<T = unknown> {
  gameId?: string
  data: T
}

export interface MessageGameId {
  gameId?: string
}

export type ManagerAuthPayload = string | { syncCode: string; pin?: string }

export type SocketAckResponse<T = unknown> =
  { ok: true; data?: T } | { ok: false; error: string }

export type SocketAckCallback<T = unknown> = (
  _res: SocketAckResponse<T>,
) => void

export interface ServerToClientEvents {
  connect: () => void

  // Game events
  [EVENTS.GAME.STATUS]: (_data: {
    name: Status
    data: StatusDataMap[Status]
  }) => void
  [EVENTS.GAME.SUCCESS_ROOM]: (
    _data: string | { gameId: string; isRegistered: boolean },
  ) => void
  [EVENTS.GAME.SUCCESS_JOIN]: (
    _data: string | { gameId: string; reconnectToken?: string },
  ) => void
  [EVENTS.GAME.TOTAL_PLAYERS]: (_count: number) => void
  [EVENTS.GAME.ERROR_MESSAGE]: (_message: string) => void
  [EVENTS.GAME.START_COOLDOWN]: () => void
  [EVENTS.GAME.COOLDOWN]: (_count: number) => void
  [EVENTS.GAME.RESET]: (_message: string) => void
  [EVENTS.GAME.UPDATE_QUESTION]: (
    _data: {
      current: number
      total: number
    } | null,
  ) => void
  [EVENTS.GAME.PLAYER_ANSWER]: (_count: number) => void
  [EVENTS.GAME.PRACTICE_WRONG]: () => void
  [EVENTS.GAME.SESSION_TIMER]: (_timer: SessionTimerState | null) => void
  [EVENTS.GAME.LOBBY_POLL]: (_poll: LobbyPollState | null) => void
  [EVENTS.GAME.ROOM_LOCK_CHANGED]: (_locked: boolean) => void
  [EVENTS.GAME.AUTO_ADVANCE]: (_state: AutoAdvanceState) => void
  [EVENTS.GAME.TEAM_CONFIG]: (_config: TeamConfig) => void

  // Player events
  [EVENTS.PLAYER.CHECK_PIN_RESULT]: (_data: { valid: boolean }) => void
  [EVENTS.PLAYER.SUCCESS_RECONNECT]: (_data: {
    gameId: string
    inviteCode: string
    status: { name: Status; data: StatusDataMap[Status] }
    player: {
      username: string
      points: number
      avatar?: string
      accessory?: string
      ready?: boolean
      teamId?: TeamId
    }
    currentQuestion: GameUpdateQuestion
    lobbyPoll?: LobbyPollState | null
    teamConfig?: TeamConfig
    practiceMinigameId?: string | null
    practiceRound?: number
    reconnectToken?: string
  }) => void
  [EVENTS.PLAYER.UPDATE_LEADERBOARD]: (_data: { leaderboard: Player[] }) => void
  [EVENTS.PLAYER.UPDATE]: (_player: Player) => void

  // Manager events
  [EVENTS.MANAGER.SUCCESS_RECONNECT]: (_data: {
    gameId: string
    inviteCode: string
    status: { name: Status; data: StatusDataMap[Status] }
    players: Player[]
    currentQuestion: GameUpdateQuestion
    quizzId: string
    mode?: GameMode
    sessionTimer?: SessionTimerState | null
    lobbyPoll?: LobbyPollState | null
    minigameOptions?: MinigameSessionOptions | null
    raceOptions?: RaceOptions | null
    canReverseRace?: boolean
    publicJoinUrl?: string
    lanIp?: string
    locked?: boolean
    autoAdvance?: AutoAdvanceState
    teamConfig?: TeamConfig
  }) => void
  [EVENTS.MANAGER.CONFIG]: (_config: ManagerConfig) => void
  [EVENTS.QUIZZ.DATA]: (_quizz: QuizzWithId) => void
  [EVENTS.MANAGER.GAME_CREATED]: (_data: {
    gameId: string
    inviteCode: string
    quizzId: string
  }) => void
  [EVENTS.MANAGER.STATUS_UPDATE]: (_data: {
    status: Status
    data: StatusDataMap[Status]
  }) => void
  [EVENTS.MANAGER.NEW_PLAYER]: (_player: Player) => void
  [EVENTS.MANAGER.UPDATE_PLAYER]: (_player: Player) => void
  [EVENTS.MANAGER.REMOVE_PLAYER]: (_playerId: string) => void
  [EVENTS.MANAGER.ERROR_MESSAGE]: (_message: string) => void
  [EVENTS.MANAGER.PLAYER_KICKED]: (_playerId: string) => void
  [EVENTS.MANAGER.UNAUTHORIZED]: () => void
  [EVENTS.MANAGER.AUTH_SUCCESS]: (_data: { activeGameId?: string }) => void
  [EVENTS.MANAGER.ACTIVE_GAME]: (_data: { activeGameId: string | null }) => void
  [EVENTS.MANAGER.PRACTICE_PROGRESS]: (_data: {
    students: PracticeProgress[]
    subject: string
    practiceMinigameId?: string
  }) => void

  // Quizz events
  [EVENTS.QUIZZ.SAVE_SUCCESS]: (_data: { id: string }) => void
  [EVENTS.QUIZZ.UPDATE_SUCCESS]: (_data: { id: string }) => void
  [EVENTS.QUIZZ.ERROR]: (_message: string) => void

  // Results events
  [EVENTS.RESULTS.DATA]: (_result: GameResult) => void

  // Minigame events
  [EVENTS.MINIGAME.DATA]: (_manifests: MinigameManifest[]) => void
  [EVENTS.MINIGAME.EVENT]: (_data: {
    minigameId: string
    event: string
    payload: unknown
    targetPlayerId?: string
  }) => void

  // Sprint events
  [EVENTS.SPRINT.PROGRESS]: (_data: SprintProgressData) => void

  // Race events
  [EVENTS.RACE.PROGRESS]: (_data: RaceProgressData) => void

  // Sandbox events
  [EVENTS.SANDBOX.CREATED]: (_state: SandboxState) => void
  [EVENTS.SANDBOX.STATE]: (_state: SandboxState) => void
}

export interface ClientToServerEvents {
  // Manager actions
  [EVENTS.GAME.CREATE]: (_quizzId: string) => void
  [EVENTS.MANAGER.AUTH]: (_payload: ManagerAuthPayload) => void
  [EVENTS.MANAGER.RECONNECT]: (_message: { gameId: string }) => void
  [EVENTS.MANAGER.LEAVE]: (_message: { gameId: string }) => void
  [EVENTS.MANAGER.KICK_PLAYER]: (_message: {
    gameId: string
    playerId: string
  }) => void
  [EVENTS.MANAGER.START_GAME]: (
    _message: MessageGameId & {
      mode?: GameMode
      options?: {
        startIndex?: number
        endIndex?: number
        shuffle?: boolean
        easyMode?: boolean
        timeLimitSec?: number
        autoAdvance?: boolean
        minigame?: MinigameSessionOptions
        race?: RaceOptions
      }
    },
  ) => void
  [EVENTS.MANAGER.ABORT_QUIZ]: (_message: MessageGameId) => void
  [EVENTS.MANAGER.NEXT_QUESTION]: (_message: MessageGameId) => void
  [EVENTS.MANAGER.SHOW_LEADERBOARD]: (_message: MessageGameId) => void
  [EVENTS.MANAGER.GET_CONFIG]: () => void
  [EVENTS.MANAGER.LOGOUT]: () => void
  [EVENTS.MANAGER.EXIT_GAME]: (_message: { gameId: string }) => void
  [EVENTS.MANAGER.END_GAME_EARLY]: (_message: { gameId: string }) => void
  [EVENTS.MANAGER.PLAY_AGAIN]: (_message: { gameId: string }) => void
  [EVENTS.MANAGER.CHANGE_QUIZ]: (
    _message: MessageGameId & { quizzId: string },
  ) => void

  // Quizz actions
  [EVENTS.QUIZZ.GET]: (_id: string) => void
  [EVENTS.QUIZZ.SAVE]: (_quizz: unknown) => void
  [EVENTS.QUIZZ.UPDATE]: (_data: QuizzWithId) => void
  [EVENTS.QUIZZ.DELETE]: (_id: string) => void
  [EVENTS.QUIZZ.MOVE]: (
    _data: { ids: string[]; folder: string },
    _ack?: SocketAckCallback,
  ) => void
  [EVENTS.QUIZZ.TOGGLE_FAVORITE]: (
    _ids: string[],
    _ack?: SocketAckCallback,
  ) => void
  [EVENTS.QUIZZ.SOFT_DELETE]: (_ids: string[], _ack?: SocketAckCallback) => void
  [EVENTS.QUIZZ.RESTORE]: (_ids: string[], _ack?: SocketAckCallback) => void
  [EVENTS.QUIZZ.PERMANENT_DELETE]: (
    _ids: string[],
    _ack?: SocketAckCallback,
  ) => void
  [EVENTS.QUIZZ.DUPLICATE]: (
    _id: string,
    _ack?: SocketAckCallback<{ id: string }>,
  ) => void
  [EVENTS.QUIZZ.COMBINE]: (
    _data: {
      ids: string[]
      subject: string
      folder?: string
    },
    _ack?: SocketAckCallback<{ id: string }>,
  ) => void

  // Manager actions (Folders)
  [EVENTS.MANAGER.CREATE_FOLDER]: (
    _name: string,
    _ack?: SocketAckCallback,
  ) => void
  [EVENTS.MANAGER.DELETE_FOLDER]: (
    _name: string,
    _ack?: SocketAckCallback,
  ) => void
  [EVENTS.MANAGER.RENAME_FOLDER]: (
    _data: {
      oldName: string
      newName: string
    },
    _ack?: SocketAckCallback,
  ) => void
  [EVENTS.MANAGER.START_POLL]: (
    _message: MessageWithoutStatus<{
      kind: LobbyPollKind
      title: string
      options: LobbyPollOptionInput[]
    }>,
  ) => void
  [EVENTS.MANAGER.CLOSE_POLL]: (_message: MessageGameId) => void
  [EVENTS.MANAGER.SET_ROOM_LOCK]: (
    _message: MessageGameId & { locked: boolean },
  ) => void
  [EVENTS.MANAGER.SET_AUTO_ADVANCE]: (
    _message: MessageGameId & { enabled: boolean },
  ) => void
  [EVENTS.MANAGER.SET_TEAM_CONFIG]: (
    _message: MessageGameId & { config: Partial<TeamConfig> },
  ) => void
  [EVENTS.MANAGER.BALANCE_TEAMS]: (_message: MessageGameId) => void
  [EVENTS.MANAGER.ASSIGN_PLAYER_TEAM]: (
    _message: MessageGameId & { playerId: string; teamId: TeamId },
  ) => void

  // Player actions
  [EVENTS.PLAYER.CHECK_PIN]: (_inviteCode: string) => void
  [EVENTS.PLAYER.JOIN]: (_inviteCode: string) => void
  [EVENTS.PLAYER.LOGIN]: (
    _message: MessageWithoutStatus<{ username: string }>,
  ) => void
  [EVENTS.PLAYER.RECONNECT]: (_message: {
    gameId: string
    reconnectToken?: string
  }) => void
  [EVENTS.PLAYER.LEAVE]: (_message: { gameId: string }) => void
  [EVENTS.PLAYER.SUBMIT_SENTENCE]: (
    _message: MessageWithoutStatus<{
      submittedSentence: string
      submittedChunks: string[]
    }>,
  ) => void
  [EVENTS.PLAYER.SUBMIT_ANSWER]: (
    _message: MessageWithoutStatus<AnswerSubmission>,
  ) => void
  [EVENTS.PLAYER.PRACTICE_SUBMIT]: (
    _message: MessageWithoutStatus<
      { questionIndex: number } & AnswerSubmission
    >,
  ) => void
  [EVENTS.PLAYER.PRACTICE_RESTART]: (_message: { gameId: string }) => void
  [EVENTS.PLAYER.UPDATE_AVATAR]: (
    _message: MessageWithoutStatus<{ avatar?: string; accessory?: string }>,
  ) => void
  [EVENTS.PLAYER.SET_READY]: (
    _message: MessageWithoutStatus<{ ready: boolean }>,
  ) => void
  [EVENTS.PLAYER.VOTE_POLL]: (
    _message: MessageWithoutStatus<{ pollId: string; optionId: string }>,
  ) => void
  [EVENTS.PLAYER.SELECT_TEAM]: (
    _message: MessageGameId & { teamId: TeamId },
  ) => void

  // Results actions
  [EVENTS.RESULTS.GET]: (
    _id: string,
    _ack?: SocketAckCallback<GameResult>,
  ) => void
  [EVENTS.RESULTS.DELETE]: (_id: string, _ack?: SocketAckCallback) => void

  // Minigame actions
  [EVENTS.MINIGAME.LIST]: (_data?: { includeDevOnly?: boolean }) => void
  [EVENTS.MINIGAME.PLAYER_ACTION]: (
    _message: MessageWithoutStatus<{
      type: string
      payload?: unknown
    }>,
  ) => void
  [EVENTS.MINIGAME.HOST_ACTION]: (
    _message: MessageWithoutStatus<{
      type: string
      payload?: unknown
    }>,
  ) => void
  [EVENTS.MINIGAME.SKIP]: (_message: MessageGameId) => void
  [EVENTS.MINIGAME.CONTINUE]: (_message: MessageGameId) => void
  [EVENTS.MINIGAME.LAUNCH_NOW]: (
    _message: MessageGameId & { minigameId?: string },
  ) => void

  // Sprint actions
  [EVENTS.SPRINT.SUBMIT]: (
    _message: MessageWithoutStatus<
      { questionIndex: number } & AnswerSubmission
    >,
  ) => void
  [EVENTS.SPRINT.SKIP_TO_MINIGAME]: (_message: MessageGameId) => void

  // Race actions
  [EVENTS.RACE.SUBMIT]: (
    _message: MessageWithoutStatus<
      { questionIndex: number; cardId?: number } & AnswerSubmission
    >,
  ) => void
  [EVENTS.RACE.NEXT_RACE]: (_message: MessageGameId) => void

  // Sandbox actions
  [EVENTS.SANDBOX.CREATE]: (_data: {
    minigameId: string
    mode?: "versus" | "practice"
    botCount?: number
    gameSettings?: MinigameSettingsValues
  }) => void
  [EVENTS.SANDBOX.DESTROY]: (_data: { sandboxId: string }) => void
  [EVENTS.SANDBOX.ADD_BOT]: (_data: {
    sandboxId: string
    username?: string
    avatar?: string
    accessory?: string
    teamId?: string
  }) => void
  [EVENTS.SANDBOX.REMOVE_BOT]: (_data: {
    sandboxId: string
    botId: string
  }) => void
  [EVENTS.SANDBOX.BOT_ACTION]: (_data: {
    sandboxId: string
    botId?: string
    type: string
    payload?: unknown
  }) => void
  [EVENTS.SANDBOX.START_ROUND]: (_data: {
    sandboxId: string
    minigameId?: string
  }) => void
  [EVENTS.SANDBOX.RESET_SESSION]: (_data: { sandboxId: string }) => void
  [EVENTS.SANDBOX.SIMULATE_PRACTICE_ANSWER]: (_data: {
    sandboxId: string
    correct?: boolean
    playerId?: string
    username?: string
    roundCompleted?: boolean
  }) => void
  [EVENTS.SANDBOX.PREVIEW_AWARDS]: (_data: { sandboxId: string }) => void
  [EVENTS.SANDBOX.SYNC]: () => void
  [EVENTS.SANDBOX.UPDATE_SETTINGS]: (_data: {
    sandboxId: string
    gameSettings: MinigameSettingsValues
  }) => void

  // Common
  disconnect: () => void
}

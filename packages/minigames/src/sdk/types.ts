import type {
  MinigameAward,
  MinigameAwardWinner,
  MinigameKind,
  MinigameLeaderboardEntry,
  MinigameManifest,
  MinigamePlayer,
  MinigameRoundResult,
  MinigameSandboxAction,
  MinigameSelectOption,
  MinigameSelectionMode,
  MinigameSessionOptions,
  MinigameSettingDefinition,
  MinigameSettingsValues,
  MinigameSettingValue,
  MinigameTriggerMode,
  QuizPlayerStat,
  SessionAward,
} from "@razzia/common/types/game"

export type {
  MinigameAward,
  MinigameAwardWinner,
  MinigameKind,
  MinigameLeaderboardEntry,
  MinigameManifest,
  MinigamePlayer,
  MinigameRoundResult,
  MinigameSandboxAction,
  MinigameSelectOption,
  MinigameSelectionMode,
  MinigameSessionOptions,
  MinigameSettingDefinition,
  MinigameSettingsValues,
  MinigameSettingValue,
  MinigameTriggerMode,
  QuizPlayerStat,
  SessionAward,
}

export interface MinigameAction {
  type: string
  payload?: unknown
}

export interface PracticeAnswerEvent {
  player: MinigamePlayer
  correct: boolean
  questionIndex: number
  timestamp: number
  completedCount?: number
  totalQuestions?: number
  practiceRound?: number
  roundCompleted?: boolean
}

export interface MinigameServerContext<TSession = Record<string, unknown>> {
  readonly roundNumber: number
  readonly players: MinigamePlayer[]
  readonly settings: Readonly<MinigameSettingsValues>
  sessionState: TSession
  emitToAll: (event: string, payload: unknown) => void
  emitToHost: (event: string, payload: unknown) => void
  emitToPlayer: (playerId: string, event: string, payload: unknown) => void
  startLoop: (hz: number, onTick: (dtSec: number) => void) => () => void
  setTimer: (
    seconds: number,
    onComplete: () => void,
    onTick?: (remainingSec: number) => void,
  ) => () => void
  setTimeout: (ms: number, fn: () => void) => () => void
  assignTeams: (
    teamCount: number,
    names?: readonly string[],
  ) => Record<string, MinigamePlayer[]>
  endRound: (result: MinigameRoundResult) => void
}

export interface MinigameServerPlugin<TSession = Record<string, unknown>> {
  manifest: MinigameManifest
  createSessionState: () => TSession
  onRoundStart: (ctx: MinigameServerContext<TSession>) => void
  onRoundEnd?: (ctx: MinigameServerContext<TSession>) => void
  onPlayerAction?: (
    ctx: MinigameServerContext<TSession>,
    player: MinigamePlayer,
    action: MinigameAction,
  ) => void
  onHostAction?: (
    ctx: MinigameServerContext<TSession>,
    action: MinigameAction,
  ) => void
  onPlayerJoin?: (
    ctx: MinigameServerContext<TSession>,
    player: MinigamePlayer,
  ) => void
  onPlayerLeave?: (
    ctx: MinigameServerContext<TSession>,
    player: MinigamePlayer,
  ) => void
  onPlayerReconnect?: (
    ctx: MinigameServerContext<TSession>,
    player: MinigamePlayer,
  ) => void
  onHostReconnect?: (ctx: MinigameServerContext<TSession>) => void
  onPracticeStart?: (ctx: MinigameServerContext<TSession>) => void
  onPracticeAnswer?: (
    ctx: MinigameServerContext<TSession>,
    event: PracticeAnswerEvent,
  ) => void
  getSessionAwards?: (
    sessionState: TSession,
    players: MinigamePlayer[],
  ) => MinigameAward[]
}

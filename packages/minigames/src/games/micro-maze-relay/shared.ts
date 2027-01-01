import type { MazeDifficulty, MazeStage } from "./maze"

export const GAME_ID = "micro-maze-relay"

export const SERVER_HZ = 10

export const COUNTDOWN_DURATION_SEC = 3

export const WRAP_DURATION_SEC = 2.5

export const FINAL_SPRINT_SEC = 12

export const ALLOWED_STAGE_COUNTS = [3, 5, 7] as const

export const DEFAULT_STAGE_COUNT = 5

export const ALLOWED_DIFFICULTIES: readonly MazeDifficulty[] = [
  "easy",
  "normal",
  "hard",
]

export const DEFAULT_DIFFICULTY: MazeDifficulty = "normal"

export const ALLOWED_DURATIONS = [45, 55, 65] as const

export const DEFAULT_DURATION_SEC = 55

export type FinishMode = "full-clock" | "final-sprint"

export const DEFAULT_FINISH_MODE: FinishMode = "final-sprint"

export const BASE_MOVE_SPEED = 4.2

export const BOOST_MULTIPLIER = 1.65

export const BOOST_DURATION_SEC = 1.25

export const BOOST_DURATION_MS = Math.round(BOOST_DURATION_SEC * 1000)

export const KEY_PICKUP_RADIUS = 0.55

export const SPEED_PAD_RADIUS = 0.55

export const EXIT_REACH_RADIUS = 0.58

export const GATE_UNLOCK_RADIUS = 0.95

// Safety factor on theoretical boosted BFS time so valid corner-cuts pass while spoofed clears fail.
export const STAGE_CLEAR_MIN_FACTOR = 0.7

export const SPRITE_PATHS = {
  goldenKey: "/images/micro-maze-relay/golden-key.png",
  padlockGate: "/images/micro-maze-relay/padlock-gate.png",
  speedPad: "/images/micro-maze-relay/speed-pad.png",
  courtyardTrophy: "/images/micro-maze-relay/courtyard-trophy.png",
  lightningBoots: "/images/micro-maze-relay/lightning-boots.png",
  compassStar: "/images/micro-maze-relay/compass-star.png",
} as const

export const AWARD_ICONS = {
  champion: SPRITE_PATHS.courtyardTrophy,
  sprinter: SPRITE_PATHS.lightningBoots,
  keyholder: SPRITE_PATHS.goldenKey,
  navigator: SPRITE_PATHS.compassStar,
} as const

export const RELAY_EVENTS = {
  init: "init",
  frame: "frame",
  timer: "timer",
  feedback: "feedback",
  resync: "resync",
} as const

export const RELAY_ACTIONS = {
  progress: "progress",
  pickupKey: "pickup-key",
  unlockGate: "unlock-gate",
  hitBoost: "hit-boost",
  stageClear: "stage-clear",
  toggleBotAutopilot: "toggle-bot-autopilot",
} as const

export const RUNNER_COLORS = [
  "#2563EB",
  "#DC2626",
  "#D97706",
  "#7C3AED",
  "#0891B2",
  "#DB2777",
  "#059669",
  "#EA580C",
] as const

export type RelayPhase = "countdown" | "racing" | "wrapping"

export type FacingDir = -1 | 1

export type RelayEventKind =
  | "key-pickup"
  | "gate-unlock"
  | "speed-boost"
  | "stage-clear"
  | "finish"
  | "final-sprint"

export interface InitPayload {
  seed: number
  stageCount: number
  difficulty: MazeDifficulty
  roundDuration: number
  finishMode: FinishMode
  stages: MazeStage[]
}

export interface PlayerFrameState {
  clientId: string
  username: string
  avatar?: string
  accessory?: string
  colorIndex: number
  connected: boolean
  stageIndex: number
  x: number
  y: number
  facing: FacingDir
  moving: boolean
  hasKey: boolean
  gateUnlocked: boolean
  boostUntilMs: number
  usedPads: number[]
  progressPct: number
  stageSplitsMs: number[]
  fastestSplitMs: number | null
  keysUsed: number
  wallBumps: number
  finishTimeMs: number | null
  finishRank: number | null
  lastAckSeq?: number
}

export interface FramePayload {
  phase: RelayPhase
  phaseTimeLeft: number
  timeLeft: number
  roundDuration: number
  finalSprintActive: boolean
  finalSprintLeft: number | null
  serverTimeMs: number
  botAutopilot: boolean
  finishedCount: number
  totalPlayers: number
  players: PlayerFrameState[]
}

export interface RelayFeedbackEvent {
  id: number
  kind: RelayEventKind
  clientId: string
  username: string
  stageIndex: number
  x?: number
  y?: number
  rank?: number
  timeMs?: number
}

export interface RelayResyncPayload {
  stageIndex: number
  x: number
  y: number
  hasKey: boolean
  gateUnlocked: boolean
  boostUntilMs: number
  boostRemainingMs?: number
  usedPads: number[]
  resyncSeq?: number
  rejectedSeq?: number
}

export interface ProgressActionPayload {
  stageIndex: number
  x: number
  y: number
  facing: FacingDir
  moving: boolean
  wallBumps: number
  seq?: number
}

export interface StageActionPayload {
  stageIndex: number
}

export interface HitBoostActionPayload {
  stageIndex: number
  padIndex: number
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

export const isInitPayload = (payload: unknown): payload is InitPayload =>
  isRecord(payload) &&
  typeof payload.seed === "number" &&
  typeof payload.stageCount === "number" &&
  typeof payload.difficulty === "string" &&
  typeof payload.roundDuration === "number" &&
  (payload.finishMode === "full-clock" ||
    payload.finishMode === "final-sprint") &&
  Array.isArray(payload.stages)

export const isFramePayload = (payload: unknown): payload is FramePayload =>
  isRecord(payload) &&
  (payload.phase === "countdown" ||
    payload.phase === "racing" ||
    payload.phase === "wrapping") &&
  typeof payload.phaseTimeLeft === "number" &&
  typeof payload.timeLeft === "number" &&
  typeof payload.roundDuration === "number" &&
  typeof payload.finalSprintActive === "boolean" &&
  typeof payload.serverTimeMs === "number" &&
  typeof payload.botAutopilot === "boolean" &&
  typeof payload.finishedCount === "number" &&
  typeof payload.totalPlayers === "number" &&
  Array.isArray(payload.players)

export const isRelayFeedbackEvent = (
  payload: unknown,
): payload is RelayFeedbackEvent =>
  isRecord(payload) &&
  typeof payload.id === "number" &&
  typeof payload.kind === "string" &&
  typeof payload.clientId === "string" &&
  typeof payload.username === "string" &&
  typeof payload.stageIndex === "number"

export const isRelayResyncPayload = (
  payload: unknown,
): payload is RelayResyncPayload =>
  isRecord(payload) &&
  typeof payload.stageIndex === "number" &&
  typeof payload.x === "number" &&
  typeof payload.y === "number" &&
  typeof payload.hasKey === "boolean" &&
  typeof payload.gateUnlocked === "boolean" &&
  typeof payload.boostUntilMs === "number" &&
  Array.isArray(payload.usedPads)

export const clampNumber = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value))

export const roundCoord = (value: number): number => Math.round(value * 100) / 100

export const getRunnerColor = (colorIndex: number): string =>
  RUNNER_COLORS[Math.abs(colorIndex) % RUNNER_COLORS.length]

export const formatRaceTimeMs = (ms: number): string =>
  `${(Math.max(0, ms) / 1000).toFixed(1)}s`

export const formatSplitMs = (ms: number | null): string =>
  ms === null ? "--" : formatRaceTimeMs(ms)

export const formatOrdinalRank = (rank: number): string => {
  const safe = Math.max(1, Math.floor(rank))
  const mod100 = safe % 100

  if (mod100 >= 11 && mod100 <= 13) {
    return `${safe}th`
  }

  const mod10 = safe % 10

  if (mod10 === 1) {
    return `${safe}st`
  }

  if (mod10 === 2) {
    return `${safe}nd`
  }

  if (mod10 === 3) {
    return `${safe}rd`
  }

  return `${safe}th`
}

export const resolveReconnectedProgressSeq = (
  currentSeq: number,
  serverLastAckSeq: number | undefined,
): number => {
  const safeCurrent =
    Number.isFinite(currentSeq) && currentSeq > 0 ? Math.floor(currentSeq) : 0
  const safeAck =
    typeof serverLastAckSeq === "number" &&
    Number.isFinite(serverLastAckSeq) &&
    serverLastAckSeq > 0
      ? Math.floor(serverLastAckSeq)
      : 0

  return Math.max(safeCurrent, safeAck)
}

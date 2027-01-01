import type {
  MinigameAward,
  MinigameAwardWinner,
  MinigameLeaderboardEntry,
  MinigamePlayer,
  MinigameServerContext,
  MinigameServerPlugin,
  MinigameSettingsValues,
} from "../../sdk"
import { microMazeRelayManifest } from "./manifest"
import {
  canMoveBetween,
  computeBfsDistances,
  findShortestPath,
  generateRelayStages,
  getCellIndex,
  getGateOtherCell,
  type GridCell,
  isGateEdgeBetween,
  isInBounds,
  isSameCell,
  type MazeDifficulty,
  type MazeStage,
} from "./maze"
import {
  ALLOWED_DIFFICULTIES,
  ALLOWED_DURATIONS,
  ALLOWED_STAGE_COUNTS,
  AWARD_ICONS,
  BASE_MOVE_SPEED,
  BOOST_DURATION_MS,
  BOOST_MULTIPLIER,
  clampNumber,
  COUNTDOWN_DURATION_SEC,
  DEFAULT_DIFFICULTY,
  DEFAULT_DURATION_SEC,
  DEFAULT_FINISH_MODE,
  DEFAULT_STAGE_COUNT,
  EXIT_REACH_RADIUS,
  type FacingDir,
  FINAL_SPRINT_SEC,
  type FinishMode,
  formatRaceTimeMs,
  type FramePayload,
  GATE_UNLOCK_RADIUS,
  type InitPayload,
  KEY_PICKUP_RADIUS,
  type PlayerFrameState,
  RELAY_ACTIONS,
  RELAY_EVENTS,
  type RelayFeedbackEvent,
  type RelayPhase,
  type RelayResyncPayload,
  roundCoord,
  SERVER_HZ,
  SPEED_PAD_RADIUS,
  STAGE_CLEAR_MIN_FACTOR,
  WRAP_DURATION_SEC,
} from "./shared"

const MAX_TICK_DT_SEC = 0.1
const BOT_CLIENT_PREFIX = "bot-"
const MAX_BUMP_DELTA_PER_PACKET = 10

const PROGRESS_PICKUP_GRACE = 0.7

const EXIT_VALIDATION_GRACE = 0.75

const GATE_VALIDATION_GRACE = 0.65

const PAD_VALIDATION_GRACE = 0.7

const MOVE_BUDGET_INITIAL_CELLS = 2.4

const MOVE_BUDGET_MAX_CELLS = 7.5

const MAX_SINGLE_PACKET_DIST_CELLS = 7.5

const MAX_MULTI_CELL_PATH_STEPS = 8

const MIN_NAVIGATOR_PROGRESS_PCT = 50

const NAME_COLLATOR = new Intl.Collator()

// "key" means the gate was opened; "undecided" means time ran out before the key was picked up.
export type StageRoute =
  | "no-gate"
  | "key"
  | "key-unused"
  | "bypass"
  | "undecided"

export interface StageRouteRecord {
  stage: number
  route: StageRoute
  timeMs: number
  cleared: boolean
}

export interface RunnerState {
  clientId: string
  username: string
  avatar?: string
  accessory?: string
  colorIndex: number
  connected: boolean
  isBot: boolean
  stageIndex: number
  x: number
  y: number
  facing: FacingDir
  moving: boolean
  hasKey: boolean
  gateUnlocked: boolean
  boostUntilMs: number
  stageStartMs: number
  lastProgressMs: number
  moveBudgetCells: number
  manualOverride: boolean
  usedPads: Set<number>
  usedBoostThisStage: boolean
  progressPct: number
  stageSplitsMs: number[]
  stageRoutes: StageRouteRecord[]
  fastestSplitMs: number | null
  keysUsed: number
  wallBumps: number
  finishTimeMs: number | null
  finishRank: number | null
  lastAckSeq: number
  resyncSeq: number
  botSpeedFactor: number
  botWantsKey: boolean
  botPath: GridCell[]
  botPathStage: number
  botPathUnlocked: boolean
}

export interface MicroMazeSession {
  phase: RelayPhase
  phaseTimeLeft: number
  timeLeft: number
  roundDuration: number
  lastEmittedTimerSec: number
  seed: number
  stageCount: number
  difficulty: MazeDifficulty
  finishMode: FinishMode
  finalSprintActive: boolean
  finalSprintLeft: number | null
  serverTimeMs: number
  raceStartMs: number
  botAutopilot: boolean
  nextColorIndex: number
  nextEventId: number
  nextFinishRank: number
  stages: MazeStage[]
  bfsLocked: number[][]
  bfsUnlocked: number[][]
  runners: Record<string, RunnerState | undefined>
  roundEnded: boolean
  stopLoop: (() => void) | null
  stopPlayTimer: (() => void) | null
  stopPhaseTimeout: (() => void) | null
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

export const resolveStageCount = (
  settings: Readonly<MinigameSettingsValues>,
): number => {
  const raw = settings.stages
  let parsed = Number.NaN

  if (typeof raw === "string") {
    parsed = Number.parseInt(raw, 10)
  } else if (typeof raw === "number") {
    parsed = raw
  }

  for (const allowed of ALLOWED_STAGE_COUNTS) {
    if (allowed === parsed) {
      return allowed
    }
  }

  return DEFAULT_STAGE_COUNT
}

export const resolveDifficulty = (
  settings: Readonly<MinigameSettingsValues>,
): MazeDifficulty => {
  const raw = settings.difficulty

  if (typeof raw === "string") {
    for (const allowed of ALLOWED_DIFFICULTIES) {
      if (allowed === raw) {
        return allowed
      }
    }
  }

  return DEFAULT_DIFFICULTY
}

export const resolveDurationSec = (
  settings: Readonly<MinigameSettingsValues>,
): number => {
  const raw = settings.duration
  let parsed = Number.NaN

  if (typeof raw === "string") {
    parsed = Number.parseInt(raw, 10)
  } else if (typeof raw === "number") {
    parsed = raw
  }

  for (const allowed of ALLOWED_DURATIONS) {
    if (allowed === parsed) {
      return allowed
    }
  }

  return DEFAULT_DURATION_SEC
}

export const resolveFinishMode = (
  settings: Readonly<MinigameSettingsValues>,
): FinishMode =>
  settings.finishMode === "full-clock" ? "full-clock" : DEFAULT_FINISH_MODE

const getRunner = (
  state: MicroMazeSession,
  clientId: string,
): RunnerState | undefined =>
  Object.hasOwn(state.runners, clientId) ? state.runners[clientId] : undefined

const cellCenter = (cell: GridCell): { x: number; y: number } => ({
  x: cell.x + 0.5,
  y: cell.y + 0.5,
})

const computeProgressPct = (
  state: MicroMazeSession,
  runner: RunnerState,
): number => {
  if (runner.finishRank !== null || runner.stageIndex >= state.stageCount) {
    return 100
  }

  if (runner.stageIndex < 0 || runner.stageIndex >= state.stages.length) {
    return 0
  }

  const stage = state.stages[runner.stageIndex]
  const distTables = runner.gateUnlocked ? state.bfsUnlocked : state.bfsLocked

  if (runner.stageIndex >= distTables.length) {
    return 0
  }

  const distTable = distTables[runner.stageIndex]

  const cx = clampNumber(Math.floor(runner.x), 0, stage.width - 1)
  const cy = clampNumber(Math.floor(runner.y), 0, stage.height - 1)
  const cellDist = distTable[getCellIndex(stage.width, cx, cy)] ?? -1
  const totalStageDist = Math.max(1, stage.baseShortestDist)
  const stageFrac =
    cellDist < 0 ? 0 : clampNumber(1 - cellDist / totalStageDist, 0, 0.99)

  return roundCoord(
    clampNumber(((runner.stageIndex + stageFrac) / state.stageCount) * 100, 0, 99.9),
  )
}

export const computeMinStageClearMs = (
  stage: MazeStage,
  options: { gateOrKeyUsed: boolean; usedBoost: boolean },
): number => {
  let shortestCells = stage.baseShortestDist

  if (options.gateOrKeyUsed && stage.gateEdge !== null) {
    shortestCells = Math.min(
      stage.baseShortestDist,
      stage.shortcutShortestDist,
      stage.keyAndGateShortestDist,
    )
  }

  const effectiveSpeed = options.usedBoost
    ? BASE_MOVE_SPEED * BOOST_MULTIPLIER
    : BASE_MOVE_SPEED

  const theoreticalMs = (Math.max(1, shortestCells) * 0.92 * 1000) / effectiveSpeed

  return Math.max(250, Math.round(theoreticalMs * STAGE_CLEAR_MIN_FACTOR))
}

const createRunnerState = (
  state: MicroMazeSession,
  player: MinigamePlayer,
  colorIndex: number,
): RunnerState => {
  const [firstStage] = state.stages
  const start =
    state.stages.length > 0 ? cellCenter(firstStage.start) : { x: 0.5, y: 0.5 }
  const isBot = player.clientId.startsWith(BOT_CLIENT_PREFIX)
  const speedSpread = [0.98, 0.86, 1.03, 0.79, 0.93, 0.89, 1.01, 0.83]
  const botSpeedFactor = speedSpread[colorIndex % speedSpread.length] ?? 0.92

  return {
    clientId: player.clientId,
    username: player.username,
    avatar: player.avatar,
    accessory: player.accessory,
    colorIndex,
    connected: player.connected,
    isBot,
    stageIndex: 0,
    x: start.x,
    y: start.y,
    facing: 1,
    moving: false,
    hasKey: false,
    gateUnlocked: false,
    boostUntilMs: 0,
    stageStartMs: state.serverTimeMs,
    lastProgressMs: state.serverTimeMs,
    moveBudgetCells: MOVE_BUDGET_INITIAL_CELLS,
    manualOverride: false,
    usedPads: new Set<number>(),
    usedBoostThisStage: false,
    progressPct: 0,
    stageSplitsMs: [],
    stageRoutes: [],
    fastestSplitMs: null,
    keysUsed: 0,
    wallBumps: 0,
    finishTimeMs: null,
    finishRank: null,
    lastAckSeq: 0,
    resyncSeq: 0,
    botSpeedFactor,
    botWantsKey: colorIndex % 2 === 0,
    botPath: [],
    botPathStage: -1,
    botPathUnlocked: false,
  }
}

const buildInitPayload = (state: MicroMazeSession): InitPayload => ({
  seed: state.seed,
  stageCount: state.stageCount,
  difficulty: state.difficulty,
  roundDuration: state.roundDuration,
  finishMode: state.finishMode,
  stages: state.stages,
})

const toPlayerFrameState = (runner: RunnerState): PlayerFrameState => ({
  clientId: runner.clientId,
  username: runner.username,
  avatar: runner.avatar,
  accessory: runner.accessory,
  colorIndex: runner.colorIndex,
  connected: runner.connected,
  stageIndex: runner.stageIndex,
  x: roundCoord(runner.x),
  y: roundCoord(runner.y),
  facing: runner.facing,
  moving: runner.moving,
  hasKey: runner.hasKey,
  gateUnlocked: runner.gateUnlocked,
  boostUntilMs: Math.round(runner.boostUntilMs),
  usedPads: [...runner.usedPads],
  progressPct: runner.progressPct,
  stageSplitsMs: [...runner.stageSplitsMs],
  fastestSplitMs: runner.fastestSplitMs,
  keysUsed: runner.keysUsed,
  wallBumps: runner.wallBumps,
  finishTimeMs: runner.finishTimeMs,
  finishRank: runner.finishRank,
  lastAckSeq: runner.lastAckSeq,
})

const compareRunnersForStanding = (
  left: PlayerFrameState,
  right: PlayerFrameState,
): number => {
  if (left.finishRank !== null && right.finishRank !== null) {
    return left.finishRank - right.finishRank
  }

  if (left.finishRank !== null) {
    return -1
  }

  if (right.finishRank !== null) {
    return 1
  }

  if (right.progressPct !== left.progressPct) {
    return right.progressPct - left.progressPct
  }

  if (left.wallBumps !== right.wallBumps) {
    return left.wallBumps - right.wallBumps
  }

  return NAME_COLLATOR.compare(left.username, right.username)
}

export const buildFramePayload = (state: MicroMazeSession): FramePayload => {
  const players: PlayerFrameState[] = []
  let finishedCount = 0

  for (const runner of Object.values(state.runners)) {
    if (runner === undefined) {
      continue
    }

    if (runner.finishRank !== null) {
      finishedCount += 1
    }

    players.push(toPlayerFrameState(runner))
  }

  players.sort(compareRunnersForStanding)

  return {
    phase: state.phase,
    phaseTimeLeft: roundCoord(Math.max(0, state.phaseTimeLeft)),
    timeLeft: roundCoord(Math.max(0, state.timeLeft)),
    roundDuration: state.roundDuration,
    finalSprintActive: state.finalSprintActive,
    finalSprintLeft:
      state.finalSprintLeft === null
        ? null
        : roundCoord(Math.max(0, state.finalSprintLeft)),
    serverTimeMs: Math.round(state.serverTimeMs),
    botAutopilot: state.botAutopilot,
    finishedCount,
    totalPlayers: players.length,
    players,
  }
}

const emitFrame = (ctx: MinigameServerContext<MicroMazeSession>): void => {
  ctx.emitToAll(RELAY_EVENTS.frame, buildFramePayload(ctx.sessionState))
}

const emitTimerIfNeeded = (
  ctx: MinigameServerContext<MicroMazeSession>,
  force = false,
): void => {
  const nextSec = Math.max(0, Math.ceil(ctx.sessionState.timeLeft))

  if (force || nextSec !== ctx.sessionState.lastEmittedTimerSec) {
    ctx.sessionState.lastEmittedTimerSec = nextSec
    ctx.emitToAll(RELAY_EVENTS.timer, { timeLeft: nextSec })
  }
}

const emitFeedback = (
  ctx: MinigameServerContext<MicroMazeSession>,
  data: Omit<RelayFeedbackEvent, "id">,
): void => {
  const event: RelayFeedbackEvent = {
    id: ctx.sessionState.nextEventId,
    ...data,
  }

  ctx.sessionState.nextEventId += 1
  ctx.emitToAll(RELAY_EVENTS.feedback, event)
}

const sendSnapshotToTarget = (
  send: (event: string, payload: unknown) => void,
  state: MicroMazeSession,
): void => {
  send(RELAY_EVENTS.init, buildInitPayload(state))
  send(RELAY_EVENTS.timer, {
    timeLeft: Math.max(0, Math.ceil(state.timeLeft)),
  })
  send(RELAY_EVENTS.frame, buildFramePayload(state))
}

const clearHandles = (state: MicroMazeSession): void => {
  state.stopLoop?.()
  state.stopLoop = null
  state.stopPlayTimer?.()
  state.stopPlayTimer = null
  state.stopPhaseTimeout?.()
  state.stopPhaseTimeout = null
}

const toAwardWinner = (
  player: MinigamePlayer,
  valueLabel: string,
): MinigameAwardWinner => ({
  playerId: player.id,
  clientId: player.clientId,
  username: player.username,
  valueLabel,
  avatar: player.avatar,
  accessory: player.accessory,
})

export const buildRelayAwards = (
  state: MicroMazeSession,
  players: readonly MinigamePlayer[],
): MinigameAward[] => {
  const awards: MinigameAward[] = []
  const records = players.map((player) => ({
    player,
    runner: getRunner(state, player.clientId),
  }))

  if (records.length === 0) {
    return awards
  }

  // Maze Champion: fastest finisher, or furthest progress if nobody finished.
  const finishers = records.filter(
    (entry): entry is { player: MinigamePlayer; runner: RunnerState } =>
      entry.runner?.finishTimeMs !== null &&
      entry.runner?.finishTimeMs !== undefined,
  )

  if (finishers.length > 0) {
    const bestTimeMs = Math.min(
      ...finishers.map((entry) => entry.runner.finishTimeMs ?? Infinity),
    )

    awards.push({
      id: "maze-champion",
      title: "Maze Champion",
      subtitle: "First to reach the Winner's Courtyard",
      icon: AWARD_ICONS.champion,
      winners: finishers
        .filter((entry) => entry.runner.finishTimeMs === bestTimeMs)
        .map((entry) =>
          toAwardWinner(entry.player, formatRaceTimeMs(bestTimeMs)),
        ),
    })
  } else {
    const bestProgress = Math.max(
      ...records.map((entry) => entry.runner?.progressPct ?? 0),
    )

    if (bestProgress > 0) {
      awards.push({
        id: "maze-champion",
        title: "Maze Champion",
        subtitle: "Furthest through the hedge labyrinth",
        icon: AWARD_ICONS.champion,
        winners: records
          .filter((entry) => (entry.runner?.progressPct ?? 0) === bestProgress)
          .map((entry) =>
            toAwardWinner(entry.player, `${Math.round(bestProgress)}%`),
          ),
      })
    }
  }

  // Lightning Sprinter: fastest single-stage split.
  const splitCandidates = records.filter(
    (entry): entry is { player: MinigamePlayer; runner: RunnerState } =>
      entry.runner?.fastestSplitMs !== null &&
      entry.runner?.fastestSplitMs !== undefined,
  )

  if (splitCandidates.length > 0) {
    const bestSplitMs = Math.min(
      ...splitCandidates.map((entry) => entry.runner.fastestSplitMs ?? Infinity),
    )

    awards.push({
      id: "lightning-sprinter",
      title: "Lightning Sprinter",
      subtitle: "Fastest single maze stage clear",
      icon: AWARD_ICONS.sprinter,
      winners: splitCandidates
        .filter((entry) => entry.runner.fastestSplitMs === bestSplitMs)
        .map((entry) =>
          toAwardWinner(entry.player, `${formatRaceTimeMs(bestSplitMs)} stage`),
        ),
    })
  }

  // Master Keyholder: most shortcut gates unlocked.
  const maxKeys = Math.max(
    ...records.map((entry) => entry.runner?.keysUsed ?? 0),
  )

  if (maxKeys > 0) {
    awards.push({
      id: "master-keyholder",
      title: "Master Keyholder",
      subtitle: "Most shortcut gates unlocked",
      icon: AWARD_ICONS.keyholder,
      winners: records
        .filter((entry) => (entry.runner?.keysUsed ?? 0) === maxKeys)
        .map((entry) =>
          toAwardWinner(
            entry.player,
            `${maxKeys} ${maxKeys === 1 ? "gate" : "gates"}`,
          ),
        ),
    })
  }

  // Clean Navigator: restrict to finishers when any exist; otherwise require >=2 stages or >=50% progress.
  const navigatorPool =
    finishers.length > 0
      ? finishers
      : records.filter(
          (entry): entry is { player: MinigamePlayer; runner: RunnerState } => {
            if (entry.runner === undefined) {
              return false
            }

            return (
              entry.runner.stageSplitsMs.length >= 2 ||
              entry.runner.progressPct >= MIN_NAVIGATOR_PROGRESS_PCT
            )
          },
        )

  if (navigatorPool.length > 0) {
    const scoreOf = (runner: RunnerState): number =>
      finishers.length > 0
        ? runner.wallBumps
        : runner.wallBumps / Math.max(1, runner.stageSplitsMs.length)

    const bestScore = Math.min(
      ...navigatorPool.map((entry) => scoreOf(entry.runner)),
    )

    awards.push({
      id: "clean-navigator",
      title: "Clean Navigator",
      subtitle: "Fewest bumps along the garden walls",
      icon: AWARD_ICONS.navigator,
      winners: navigatorPool
        .filter((entry) => Math.abs(scoreOf(entry.runner) - bestScore) < 0.0001)
        .map((entry) => {
          const label =
            finishers.length > 0
              ? `${entry.runner.wallBumps} ${entry.runner.wallBumps === 1 ? "bump" : "bumps"}`
              : `${scoreOf(entry.runner).toFixed(1)} bumps/stage`

          return toAwardWinner(entry.player, label)
        }),
    })
  }

  return awards
}

const buildLeaderboard = (
  state: MicroMazeSession,
  players: readonly MinigamePlayer[],
): MinigameLeaderboardEntry[] => {
  const ranked = players.map((player) => {
    const runner = getRunner(state, player.clientId)

    return {
      player,
      finishRank: runner?.finishRank ?? null,
      finishTimeMs: runner?.finishTimeMs ?? null,
      progressPct: runner?.progressPct ?? 0,
      wallBumps: runner?.wallBumps ?? 0,
    }
  })

  ranked.sort((left, right) => {
    if (left.finishRank !== null && right.finishRank !== null) {
      return left.finishRank - right.finishRank
    }

    if (left.finishRank !== null) {
      return -1
    }

    if (right.finishRank !== null) {
      return 1
    }

    if (right.progressPct !== left.progressPct) {
      return right.progressPct - left.progressPct
    }

    if (left.wallBumps !== right.wallBumps) {
      return left.wallBumps - right.wallBumps
    }

    return NAME_COLLATOR.compare(left.player.username, right.player.username)
  })

  return ranked.map((entry, idx) => ({
    playerId: entry.player.id,
    clientId: entry.player.clientId,
    username: entry.player.username,
    score:
      entry.finishTimeMs !== null
        ? Math.max(100, Math.round(10000 - entry.finishTimeMs / 10))
        : Math.round(entry.progressPct),
    scoreLabel:
      entry.finishTimeMs !== null
        ? formatRaceTimeMs(entry.finishTimeMs)
        : `${Math.round(entry.progressPct)}%`,
    rank: idx + 1,
  }))
}

const buildPlayerStats = (
  state: MicroMazeSession,
  players: readonly MinigamePlayer[],
): Record<string, Record<string, string | number>> => {
  const stats: Record<string, Record<string, string | number>> = {}

  for (const player of players) {
    const runner = getRunner(state, player.clientId)

    stats[player.clientId] = {
      progressPct: Math.round(runner?.progressPct ?? 0),
      stagesCleared: runner?.stageSplitsMs.length ?? 0,
      keysUsed: runner?.keysUsed ?? 0,
      wallBumps: runner?.wallBumps ?? 0,
      fastestSplitMs: runner?.fastestSplitMs ?? 0,
      finishTimeMs: runner?.finishTimeMs ?? 0,
      finishRank: runner?.finishRank ?? 0,
    }
  }

  return stats
}

const getStageRoute = (
  stage: MazeStage,
  runner: RunnerState,
  cleared: boolean,
): StageRoute => {
  if (stage.gateEdge === null) {
    return "no-gate"
  }

  if (runner.gateUnlocked) {
    return "key"
  }

  if (runner.hasKey) {
    return "key-unused"
  }

  return cleared ? "bypass" : "undecided"
}

// Playtest data: players are numbered, never named, because this goes to the server log.
export const buildRoundReport = (state: MicroMazeSession) => ({
  seed: state.seed,
  difficulty: state.difficulty,
  stageCount: state.stageCount,
  finishMode: state.finishMode,
  durationSec: state.roundDuration,
  players: Object.values(state.runners)
    .filter((runner) => runner !== undefined)
    .map((runner) => {
      const stages = [...runner.stageRoutes]

      if (runner.finishRank === null && runner.stageIndex < state.stages.length) {
        stages.push({
          stage: runner.stageIndex + 1,
          route: getStageRoute(state.stages[runner.stageIndex], runner, false),
          timeMs: Math.round(state.serverTimeMs - runner.stageStartMs),
          cleared: false,
        })
      }

      return {
        player: runner.colorIndex + 1,
        isBot: runner.isBot,
        connected: runner.connected,
        finishRank: runner.finishRank,
        finishTimeMs: runner.finishTimeMs,
        stages,
      }
    }),
})

const finishRound = (ctx: MinigameServerContext<MicroMazeSession>): void => {
  const { sessionState, players } = ctx

  if (sessionState.roundEnded) {
    return
  }

  sessionState.roundEnded = true
  clearHandles(sessionState)

  ctx.endRound({
    summaryTitle: "Micro-Maze Relay Results",
    leaderboard: buildLeaderboard(sessionState, players),
    awards: buildRelayAwards(sessionState, players),
    playerStats: buildPlayerStats(sessionState, players),
  })
}

const beginWrapping = (ctx: MinigameServerContext<MicroMazeSession>): void => {
  const { sessionState } = ctx

  if (sessionState.roundEnded || sessionState.phase === "wrapping") {
    return
  }

  sessionState.stopPlayTimer?.()
  sessionState.stopPlayTimer = null
  sessionState.stopPhaseTimeout?.()
  sessionState.stopPhaseTimeout = null

  sessionState.phase = "wrapping"
  sessionState.phaseTimeLeft = WRAP_DURATION_SEC
  sessionState.finalSprintActive = false
  sessionState.finalSprintLeft = null

  for (const runner of Object.values(sessionState.runners)) {
    if (runner !== undefined) {
      runner.moving = false
    }
  }

  console.info(
    `[micro-maze-relay] round-report ${JSON.stringify(buildRoundReport(sessionState))}`,
  )

  emitTimerIfNeeded(ctx, true)
  emitFrame(ctx)

  sessionState.stopPhaseTimeout = ctx.setTimeout(
    WRAP_DURATION_SEC * 1000,
    () => finishRound(ctx),
  )
}

const areAllConnectedRunnersFinished = (
  state: MicroMazeSession,
  players: readonly MinigamePlayer[],
): boolean => {
  const connected = players.filter((player) => {
    const runner = getRunner(state, player.clientId)

    return player.connected && runner?.connected !== false
  })

  if (connected.length === 0) {
    return false
  }

  return connected.every((player) => {
    const runner = getRunner(state, player.clientId)

    return runner !== undefined && runner.finishRank !== null
  })
}

const activateFinalSprintIfNeeded = (
  ctx: MinigameServerContext<MicroMazeSession>,
): void => {
  const { sessionState } = ctx

  if (
    sessionState.finishMode !== "final-sprint" ||
    sessionState.finalSprintActive ||
    sessionState.phase !== "racing"
  ) {
    return
  }

  sessionState.finalSprintActive = true

  // Clamp remaining clock down to 12s if more remains; otherwise keep remaining time intact so BGM/UI urgency still fires.
  if (sessionState.timeLeft > FINAL_SPRINT_SEC) {
    sessionState.timeLeft = FINAL_SPRINT_SEC
    sessionState.phaseTimeLeft = FINAL_SPRINT_SEC
    sessionState.finalSprintLeft = FINAL_SPRINT_SEC

    sessionState.stopPlayTimer?.()
    sessionState.stopPlayTimer = ctx.setTimer(
      FINAL_SPRINT_SEC,
      () => beginWrapping(ctx),
      (remainingSec) => {
        if (sessionState.roundEnded || sessionState.phase !== "racing") {
          return
        }

        sessionState.timeLeft = Math.min(sessionState.timeLeft, remainingSec)
        sessionState.phaseTimeLeft = sessionState.timeLeft
        sessionState.finalSprintLeft = sessionState.timeLeft
        emitTimerIfNeeded(ctx)
      },
    )
  } else {
    sessionState.finalSprintLeft = sessionState.timeLeft
  }

  emitTimerIfNeeded(ctx, true)
  emitFeedback(ctx, {
    kind: "final-sprint",
    clientId: "",
    username: "",
    stageIndex: sessionState.stageCount,
    timeMs: Math.round(sessionState.timeLeft * 1000),
  })
}

const getRunnerCell = (stage: MazeStage, runner: RunnerState): GridCell => ({
  x: clampNumber(Math.floor(runner.x), 0, stage.width - 1),
  y: clampNumber(Math.floor(runner.y), 0, stage.height - 1),
})

const isSameOrOpenAdjacent = (
  stage: MazeStage,
  pair: { from: GridCell; to: GridCell; unlockedGate: boolean },
): boolean =>
  isSameCell(pair.from, pair.to) ||
  canMoveBetween(stage, {
    from: pair.from,
    to: pair.to,
    unlockedGate: pair.unlockedGate,
  })

const tryPickupKey = (
  ctx: MinigameServerContext<MicroMazeSession>,
  runner: RunnerState,
  stageIndex: number,
): boolean => {
  const { sessionState } = ctx

  if (
    sessionState.phase !== "racing" ||
    runner.finishRank !== null ||
    runner.stageIndex !== stageIndex ||
    runner.hasKey ||
    runner.gateUnlocked
  ) {
    return false
  }

  if (stageIndex < 0 || stageIndex >= sessionState.stages.length) {
    return false
  }

  const stage = sessionState.stages[stageIndex]

  if (stage.keyCell === null) {
    return false
  }

  const center = cellCenter(stage.keyCell)
  const dist = Math.hypot(runner.x - center.x, runner.y - center.y)
  const runnerCell = getRunnerCell(stage, runner)

  if (
    dist > KEY_PICKUP_RADIUS + PROGRESS_PICKUP_GRACE ||
    !isSameOrOpenAdjacent(stage, {
      from: runnerCell,
      to: stage.keyCell,
      unlockedGate: runner.gateUnlocked,
    })
  ) {
    return false
  }

  runner.hasKey = true
  emitFeedback(ctx, {
    kind: "key-pickup",
    clientId: runner.clientId,
    username: runner.username,
    stageIndex,
    x: roundCoord(center.x),
    y: roundCoord(center.y),
  })

  return true
}

const tryUnlockGate = (
  ctx: MinigameServerContext<MicroMazeSession>,
  runner: RunnerState,
  stageIndex: number,
): boolean => {
  const { sessionState } = ctx

  if (
    sessionState.phase !== "racing" ||
    runner.finishRank !== null ||
    runner.stageIndex !== stageIndex ||
    !runner.hasKey ||
    runner.gateUnlocked
  ) {
    return false
  }

  if (stageIndex < 0 || stageIndex >= sessionState.stages.length) {
    return false
  }

  const stage = sessionState.stages[stageIndex]

  if (stage.gateEdge === null) {
    return false
  }

  const gateCellA: GridCell = { x: stage.gateEdge.x, y: stage.gateEdge.y }
  const gateCellB = getGateOtherCell(stage.gateEdge)
  const cellA = cellCenter(gateCellA)
  const cellB = cellCenter(gateCellB)
  const midX = (cellA.x + cellB.x) * 0.5
  const midY = (cellA.y + cellB.y) * 0.5
  const dist = Math.hypot(runner.x - midX, runner.y - midY)
  const runnerCell = getRunnerCell(stage, runner)
  const canReachGate =
    isSameOrOpenAdjacent(stage, {
      from: runnerCell,
      to: gateCellA,
      unlockedGate: false,
    }) ||
    isSameOrOpenAdjacent(stage, {
      from: runnerCell,
      to: gateCellB,
      unlockedGate: false,
    })

  if (dist > GATE_UNLOCK_RADIUS + GATE_VALIDATION_GRACE || !canReachGate) {
    return false
  }

  runner.gateUnlocked = true
  runner.keysUsed += 1
  runner.progressPct = Math.max(
    runner.progressPct,
    computeProgressPct(sessionState, runner),
  )

  emitFeedback(ctx, {
    kind: "gate-unlock",
    clientId: runner.clientId,
    username: runner.username,
    stageIndex,
    x: roundCoord(midX),
    y: roundCoord(midY),
  })

  return true
}

const tryHitBoost = (
  ctx: MinigameServerContext<MicroMazeSession>,
  runner: RunnerState,
  hit: { stageIndex: number; padIndex: number },
): boolean => {
  const { sessionState } = ctx
  const { stageIndex, padIndex } = hit

  if (
    sessionState.phase !== "racing" ||
    runner.finishRank !== null ||
    runner.stageIndex !== stageIndex
  ) {
    return false
  }

  if (stageIndex < 0 || stageIndex >= sessionState.stages.length) {
    return false
  }

  const stage = sessionState.stages[stageIndex]

  if (padIndex < 0 || padIndex >= stage.speedPads.length) {
    return false
  }

  if (runner.usedPads.has(padIndex)) {
    return false
  }

  const pad = stage.speedPads[padIndex]
  const center = cellCenter(pad)
  const dist = Math.hypot(runner.x - center.x, runner.y - center.y)
  const runnerCell = getRunnerCell(stage, runner)

  if (
    dist > SPEED_PAD_RADIUS + PAD_VALIDATION_GRACE ||
    !isSameOrOpenAdjacent(stage, {
      from: runnerCell,
      to: pad,
      unlockedGate: runner.gateUnlocked,
    })
  ) {
    return false
  }

  runner.usedPads.add(padIndex)
  runner.usedBoostThisStage = true
  runner.boostUntilMs = Math.max(
    runner.boostUntilMs,
    sessionState.serverTimeMs + BOOST_DURATION_MS,
  )

  emitFeedback(ctx, {
    kind: "speed-boost",
    clientId: runner.clientId,
    username: runner.username,
    stageIndex,
    x: roundCoord(center.x),
    y: roundCoord(center.y),
  })

  return true
}

const tryStageClear = (
  ctx: MinigameServerContext<MicroMazeSession>,
  runner: RunnerState,
  clear: { stageIndex: number; players: readonly MinigamePlayer[] },
): boolean => {
  const { sessionState } = ctx
  const { stageIndex, players } = clear

  if (
    sessionState.phase !== "racing" ||
    runner.finishRank !== null ||
    runner.stageIndex !== stageIndex
  ) {
    return false
  }

  if (stageIndex < 0 || stageIndex >= sessionState.stages.length) {
    return false
  }

  const stage = sessionState.stages[stageIndex]

  const exitCenter = cellCenter(stage.exit)
  const distToExit = Math.hypot(runner.x - exitCenter.x, runner.y - exitCenter.y)
  const runnerCell = getRunnerCell(stage, runner)

  if (
    distToExit > EXIT_REACH_RADIUS + EXIT_VALIDATION_GRACE ||
    !isSameOrOpenAdjacent(stage, {
      from: runnerCell,
      to: stage.exit,
      unlockedGate: runner.gateUnlocked,
    })
  ) {
    return false
  }

  const stageElapsedMs = sessionState.serverTimeMs - runner.stageStartMs
  const minClearMs = computeMinStageClearMs(stage, {
    gateOrKeyUsed: runner.gateUnlocked,
    usedBoost: runner.usedBoostThisStage,
  })

  if (stageElapsedMs < minClearMs) {
    return false
  }

  // Give autopilot bots varied, realistic minor wall bumps so Clean Navigator spreads cleanly.
  if (
    runner.isBot &&
    sessionState.botAutopilot &&
    !runner.manualOverride &&
    (runner.colorIndex * 3 + stageIndex * 2) % 5 === 1
  ) {
    runner.wallBumps += 1
  }

  const splitMs = Math.max(minClearMs, Math.round(stageElapsedMs))

  runner.stageSplitsMs.push(splitMs)
  // Record before hasKey / gateUnlocked reset for the next stage.
  runner.stageRoutes.push({
    stage: stageIndex + 1,
    route: getStageRoute(stage, runner, true),
    timeMs: splitMs,
    cleared: true,
  })

  if (runner.fastestSplitMs === null || splitMs < runner.fastestSplitMs) {
    runner.fastestSplitMs = splitMs
  }

  runner.hasKey = false
  runner.gateUnlocked = false
  runner.usedPads.clear()
  // Carry active boost flag across stages so fast boosted clears aren't falsely rejected.
  runner.usedBoostThisStage = runner.boostUntilMs > sessionState.serverTimeMs
  runner.botPath = []
  runner.botPathStage = -1
  runner.stageIndex += 1

  if (runner.stageIndex >= sessionState.stageCount) {
    const finishTimeMs = Math.max(
      1,
      Math.round(sessionState.serverTimeMs - sessionState.raceStartMs),
    )

    sessionState.nextFinishRank += 1
    runner.finishTimeMs = finishTimeMs
    runner.finishRank = sessionState.nextFinishRank
    runner.progressPct = 100
    runner.moving = false

    emitFeedback(ctx, {
      kind: "finish",
      clientId: runner.clientId,
      username: runner.username,
      stageIndex,
      x: roundCoord(exitCenter.x),
      y: roundCoord(exitCenter.y),
      rank: runner.finishRank,
      timeMs: finishTimeMs,
    })

    const allFinished = areAllConnectedRunnersFinished(sessionState, players)

    if (runner.finishRank === 1 && !allFinished) {
      activateFinalSprintIfNeeded(ctx)
    }

    if (allFinished) {
      beginWrapping(ctx)
    }

    return true
  }

  const nextStart =
    runner.stageIndex >= 0 && runner.stageIndex < sessionState.stages.length
      ? cellCenter(sessionState.stages[runner.stageIndex].start)
      : { x: 0.5, y: 0.5 }

  runner.x = nextStart.x
  runner.y = nextStart.y
  runner.moving = false
  runner.stageStartMs = sessionState.serverTimeMs
  runner.lastProgressMs = sessionState.serverTimeMs
  runner.moveBudgetCells = MOVE_BUDGET_INITIAL_CELLS
  runner.progressPct = computeProgressPct(sessionState, runner)

  emitFeedback(ctx, {
    kind: "stage-clear",
    clientId: runner.clientId,
    username: runner.username,
    stageIndex,
    x: roundCoord(exitCenter.x),
    y: roundCoord(exitCenter.y),
    timeMs: splitMs,
  })

  return true
}

const buildBotPath = (runner: RunnerState, stage: MazeStage): GridCell[] => {
  const fromCell: GridCell = {
    x: clampNumber(Math.floor(runner.x), 0, stage.width - 1),
    y: clampNumber(Math.floor(runner.y), 0, stage.height - 1),
  }

  if (
    runner.botWantsKey &&
    stage.keyCell !== null &&
    stage.gateEdge !== null &&
    !runner.hasKey &&
    !runner.gateUnlocked
  ) {
    const toKey = findShortestPath(stage, {
      from: fromCell,
      to: stage.keyCell,
      unlockedGate: false,
    })

    if (toKey.length > 0) {
      const keyToExit = findShortestPath(stage, {
        from: stage.keyCell,
        to: stage.exit,
        unlockedGate: true,
      })

      return [...toKey, ...keyToExit.slice(1)]
    }
  }

  return findShortestPath(stage, {
    from: fromCell,
    to: stage.exit,
    unlockedGate: runner.gateUnlocked || runner.hasKey,
  })
}

const stepBotRunner = (
  ctx: MinigameServerContext<MicroMazeSession>,
  runner: RunnerState,
  step: { dtSec: number; players: readonly MinigamePlayer[] },
): void => {
  const { sessionState } = ctx
  const { dtSec, players } = step

  if (
    !sessionState.botAutopilot ||
    !runner.isBot ||
    runner.manualOverride ||
    runner.finishRank !== null ||
    sessionState.phase !== "racing"
  ) {
    return
  }

  if (
    runner.stageIndex < 0 ||
    runner.stageIndex >= sessionState.stages.length
  ) {
    return
  }

  const stage = sessionState.stages[runner.stageIndex]

  const wantUnlocked = runner.gateUnlocked || runner.hasKey

  if (
    runner.botPath.length === 0 ||
    runner.botPathStage !== runner.stageIndex ||
    runner.botPathUnlocked !== wantUnlocked
  ) {
    runner.botPath = buildBotPath(runner, stage)
    runner.botPathStage = runner.stageIndex
    runner.botPathUnlocked = wantUnlocked
  }

  const boostActive = runner.boostUntilMs > sessionState.serverTimeMs
  const speed =
    BASE_MOVE_SPEED *
    runner.botSpeedFactor *
    (boostActive ? BOOST_MULTIPLIER : 1)
  let remainingMove = speed * dtSec

  while (remainingMove > 0 && runner.botPath.length > 0) {
    const [targetCell] = runner.botPath
    const target = cellCenter(targetCell)
    const dx = target.x - runner.x
    const dy = target.y - runner.y
    const dist = Math.hypot(dx, dy)

    if (dist <= 0.001) {
      runner.botPath.shift()

      continue
    }

    if (Math.abs(dx) > 0.02) {
      runner.facing = dx >= 0 ? 1 : -1
    }

    if (dist <= remainingMove) {
      runner.x = target.x
      runner.y = target.y
      remainingMove -= dist
      runner.botPath.shift()
    } else {
      runner.x += (dx / dist) * remainingMove
      runner.y += (dy / dist) * remainingMove
      remainingMove = 0
    }

    runner.moving = true

    if (
      stage.keyCell !== null &&
      !runner.hasKey &&
      !runner.gateUnlocked
    ) {
      tryPickupKey(ctx, runner, stage.index)
    }

    if (stage.gateEdge !== null && runner.hasKey && !runner.gateUnlocked) {
      const currentCell = {
        x: clampNumber(Math.floor(runner.x), 0, stage.width - 1),
        y: clampNumber(Math.floor(runner.y), 0, stage.height - 1),
      }
      const nextStepIsGate =
        runner.botPath.length > 0 &&
        isGateEdgeBetween(stage.gateEdge, currentCell, runner.botPath[0])

      if (
        nextStepIsGate ||
        Math.hypot(
          runner.x - (stage.gateEdge.x + 0.5),
          runner.y - (stage.gateEdge.y + 0.5),
        ) <= GATE_UNLOCK_RADIUS
      ) {
        tryUnlockGate(ctx, runner, stage.index)
      }
    }

    for (let padIdx = 0; padIdx < stage.speedPads.length; padIdx += 1) {
      if (!runner.usedPads.has(padIdx)) {
        tryHitBoost(ctx, runner, { stageIndex: stage.index, padIndex: padIdx })
      }
    }
  }

  runner.progressPct = computeProgressPct(sessionState, runner)

  const exitCenter = cellCenter(stage.exit)

  if (
    Math.hypot(runner.x - exitCenter.x, runner.y - exitCenter.y) <=
    EXIT_REACH_RADIUS
  ) {
    tryStageClear(ctx, runner, { stageIndex: stage.index, players })
  }
}

const beginRacing = (ctx: MinigameServerContext<MicroMazeSession>): void => {
  const { sessionState } = ctx

  if (sessionState.roundEnded || sessionState.phase !== "countdown") {
    return
  }

  sessionState.stopPhaseTimeout = null
  sessionState.phase = "racing"
  sessionState.phaseTimeLeft = sessionState.roundDuration
  sessionState.timeLeft = sessionState.roundDuration
  sessionState.raceStartMs = sessionState.serverTimeMs

  for (const runner of Object.values(sessionState.runners)) {
    if (runner !== undefined) {
      runner.stageStartMs = sessionState.serverTimeMs
      runner.lastProgressMs = sessionState.serverTimeMs
      runner.moveBudgetCells = MOVE_BUDGET_INITIAL_CELLS
    }
  }

  emitTimerIfNeeded(ctx, true)
  emitFrame(ctx)

  sessionState.stopPlayTimer = ctx.setTimer(
    sessionState.roundDuration,
    () => beginWrapping(ctx),
    (remainingSec) => {
      if (sessionState.roundEnded || sessionState.phase !== "racing") {
        return
      }

      sessionState.timeLeft = Math.min(sessionState.timeLeft, remainingSec)
      sessionState.phaseTimeLeft = sessionState.timeLeft

      if (sessionState.finalSprintActive) {
        sessionState.finalSprintLeft = sessionState.timeLeft
      }

      emitTimerIfNeeded(ctx)
    },
  )
}

const stepSimulation = (
  ctx: MinigameServerContext<MicroMazeSession>,
  rawDtSec: number,
): void => {
  const { sessionState, players } = ctx

  if (sessionState.roundEnded) {
    return
  }

  const dtSec = clampNumber(rawDtSec, 0, MAX_TICK_DT_SEC)

  sessionState.serverTimeMs += dtSec * 1000

  if (sessionState.phase === "countdown") {
    sessionState.phaseTimeLeft = Math.max(0, sessionState.phaseTimeLeft - dtSec)
    emitFrame(ctx)

    return
  }

  if (sessionState.phase === "wrapping") {
    sessionState.phaseTimeLeft = Math.max(0, sessionState.phaseTimeLeft - dtSec)
    emitFrame(ctx)

    return
  }

  sessionState.timeLeft = Math.max(0, sessionState.timeLeft - dtSec)
  sessionState.phaseTimeLeft = sessionState.timeLeft

  if (sessionState.finalSprintActive) {
    sessionState.finalSprintLeft = sessionState.timeLeft
  }

  for (const runner of Object.values(sessionState.runners)) {
    if (runner !== undefined) {
      if (runner.finishRank === null) {
        const boostActive = runner.boostUntilMs > sessionState.serverTimeMs
        const speedCap =
          BASE_MOVE_SPEED * (boostActive ? BOOST_MULTIPLIER : 1) * 1.35

        runner.moveBudgetCells = Math.min(
          MOVE_BUDGET_MAX_CELLS,
          runner.moveBudgetCells + speedCap * dtSec,
        )
      }

      stepBotRunner(ctx, runner, { dtSec, players })
    }
  }

  emitTimerIfNeeded(ctx)
  emitFrame(ctx)

  if (sessionState.timeLeft <= 0) {
    beginWrapping(ctx)
  }
}

const parseStageIndex = (payload: unknown): number | null => {
  if (!isRecord(payload)) {
    return null
  }

  const raw = payload.stageIndex

  if (typeof raw !== "number" || !Number.isFinite(raw)) {
    return null
  }

  const index = Math.floor(raw)

  return index >= 0 ? index : null
}

const parseSeq = (payload: unknown): number | null => {
  if (!isRecord(payload)) {
    return null
  }

  const raw = payload.seq

  if (typeof raw !== "number" || !Number.isFinite(raw)) {
    return null
  }

  const seq = Math.floor(raw)

  return seq >= 1 ? seq : null
}

const emitResync = (
  ctx: MinigameServerContext<MicroMazeSession>,
  playerId: string,
  info: { runner: RunnerState; rejectedSeq?: number },
): void => {
  const { runner, rejectedSeq } = info

  runner.resyncSeq += 1

  const payload: RelayResyncPayload = {
    stageIndex: runner.stageIndex,
    x: roundCoord(runner.x),
    y: roundCoord(runner.y),
    hasKey: runner.hasKey,
    gateUnlocked: runner.gateUnlocked,
    boostUntilMs: Math.round(runner.boostUntilMs),
    boostRemainingMs: Math.max(
      0,
      Math.round(runner.boostUntilMs - ctx.sessionState.serverTimeMs),
    ),
    usedPads: [...runner.usedPads],
    resyncSeq: runner.resyncSeq,
    ...(rejectedSeq === undefined ? {} : { rejectedSeq }),
  }

  ctx.emitToPlayer(playerId, RELAY_EVENTS.resync, payload)
}

const handleProgressAction = (
  ctx: MinigameServerContext<MicroMazeSession>,
  player: MinigamePlayer,
  payload: unknown,
): void => {
  const { sessionState } = ctx
  const runner = getRunner(sessionState, player.clientId)

  if (
    runner === undefined ||
    sessionState.phase !== "racing" ||
    runner.finishRank !== null ||
    !isRecord(payload)
  ) {
    return
  }

  const seq = parseSeq(payload)

  // Drop stale or out-of-order progress packets without moving or spamming resync.
  if (seq !== null && seq <= runner.lastAckSeq) {
    return
  }

  const stageIndex = parseStageIndex(payload)

  if (stageIndex === null || stageIndex !== runner.stageIndex) {
    emitResync(ctx, player.id, {
      runner,
      rejectedSeq: seq ?? undefined,
    })

    return
  }

  if (stageIndex < 0 || stageIndex >= sessionState.stages.length) {
    return
  }

  const stage = sessionState.stages[stageIndex]

  const rawX = payload.x
  const rawY = payload.y

  if (
    typeof rawX !== "number" ||
    !Number.isFinite(rawX) ||
    typeof rawY !== "number" ||
    !Number.isFinite(rawY)
  ) {
    return
  }

  // Ignore idle packets from autopilot bots so a previewed PlayerView never pins a bot in place.
  if (
    sessionState.botAutopilot &&
    runner.isBot &&
    !runner.manualOverride &&
    payload.moving !== true
  ) {
    return
  }

  if (sessionState.botAutopilot && runner.isBot && payload.moving === true) {
    runner.manualOverride = true
  }

  const clampedX = clampNumber(rawX, 0.15, stage.width - 0.15)
  const clampedY = clampNumber(rawY, 0.15, stage.height - 0.15)
  const dx = clampedX - runner.x
  const dy = clampedY - runner.y
  const dist = Math.hypot(dx, dy)

  if (
    dist > MAX_SINGLE_PACKET_DIST_CELLS ||
    dist > runner.moveBudgetCells + 0.05
  ) {
    emitResync(ctx, player.id, {
      runner,
      rejectedSeq: seq ?? undefined,
    })

    return
  }

  const fromCell = getRunnerCell(stage, runner)
  const toCell: GridCell = {
    x: clampNumber(Math.floor(clampedX), 0, stage.width - 1),
    y: clampNumber(Math.floor(clampedY), 0, stage.height - 1),
  }
  let moveCost = dist

  if (fromCell.x !== toCell.x || fromCell.y !== toCell.y) {
    const manhattan =
      Math.abs(toCell.x - fromCell.x) + Math.abs(toCell.y - fromCell.y)

    if (manhattan === 1) {
      // Fast-path orthogonal 1-cell moves with O(1) wall check.
      if (
        !canMoveBetween(stage, {
          from: fromCell,
          to: toCell,
          unlockedGate: runner.gateUnlocked,
        })
      ) {
        emitResync(ctx, player.id, {
          runner,
          rejectedSeq: seq ?? undefined,
        })

        return
      }
    } else {
      // Validate multi-cell movement against actual maze walls and shortcut gate state.
      const path = findShortestPath(stage, {
        from: fromCell,
        to: toCell,
        unlockedGate: runner.gateUnlocked,
      })

      if (path.length === 0 || path.length - 1 > MAX_MULTI_CELL_PATH_STEPS) {
        emitResync(ctx, player.id, {
          runner,
          rejectedSeq: seq ?? undefined,
        })

        return
      }

      moveCost = Math.max(dist, path.length - 1 - 0.35)

      if (moveCost > runner.moveBudgetCells + 0.05) {
        emitResync(ctx, player.id, {
          runner,
          rejectedSeq: seq ?? undefined,
        })

        return
      }
    }
  }

  runner.moveBudgetCells = Math.max(0, runner.moveBudgetCells - moveCost)
  runner.x = clampedX
  runner.y = clampedY

  if (seq !== null && seq > runner.lastAckSeq) {
    runner.lastAckSeq = seq
  }

  if (payload.facing === -1 || payload.facing === 1) {
    runner.facing = payload.facing
  }

  if (typeof payload.moving === "boolean") {
    runner.moving = payload.moving
  }

  if (typeof payload.wallBumps === "number" && Number.isFinite(payload.wallBumps)) {
    const requested = Math.max(0, Math.floor(payload.wallBumps))
    const capped = Math.min(
      runner.wallBumps + MAX_BUMP_DELTA_PER_PACKET,
      requested,
    )

    if (capped > runner.wallBumps) {
      runner.wallBumps = capped
    }
  }

  runner.lastProgressMs = sessionState.serverTimeMs

  const cell = {
    x: Math.floor(runner.x),
    y: Math.floor(runner.y),
  }

  if (isInBounds(stage, cell)) {
    runner.progressPct = computeProgressPct(sessionState, runner)
  }
}

const createEmptySession = (): MicroMazeSession => {
  const seed = 1
  const stages = generateRelayStages(
    seed,
    DEFAULT_STAGE_COUNT,
    DEFAULT_DIFFICULTY,
  )

  return {
    phase: "countdown",
    phaseTimeLeft: COUNTDOWN_DURATION_SEC,
    timeLeft: DEFAULT_DURATION_SEC,
    roundDuration: DEFAULT_DURATION_SEC,
    lastEmittedTimerSec: DEFAULT_DURATION_SEC,
    seed,
    stageCount: DEFAULT_STAGE_COUNT,
    difficulty: DEFAULT_DIFFICULTY,
    finishMode: DEFAULT_FINISH_MODE,
    finalSprintActive: false,
    finalSprintLeft: null,
    serverTimeMs: 0,
    raceStartMs: 0,
    botAutopilot: false,
    nextColorIndex: 0,
    nextEventId: 1,
    nextFinishRank: 0,
    stages,
    bfsLocked: stages.map((stage) => computeBfsDistances(stage, false)),
    bfsUnlocked: stages.map((stage) => computeBfsDistances(stage, true)),
    runners: {},
    roundEnded: false,
    stopLoop: null,
    stopPlayTimer: null,
    stopPhaseTimeout: null,
  }
}

const initializeRound = (
  ctx: MinigameServerContext<MicroMazeSession>,
): void => {
  const { sessionState, players, settings } = ctx

  clearHandles(sessionState)

  const stageCount = resolveStageCount(settings)
  const difficulty = resolveDifficulty(settings)
  const roundDuration = resolveDurationSec(settings)
  const finishMode = resolveFinishMode(settings)
  const seed = Math.floor(Math.random() * 0xfffffffe) + 1
  const stages = generateRelayStages(seed, stageCount, difficulty)

  sessionState.phase = "countdown"
  sessionState.phaseTimeLeft = COUNTDOWN_DURATION_SEC
  sessionState.roundDuration = roundDuration
  sessionState.timeLeft = roundDuration
  sessionState.lastEmittedTimerSec = roundDuration
  sessionState.seed = seed
  sessionState.stageCount = stageCount
  sessionState.difficulty = difficulty
  sessionState.finishMode = finishMode
  sessionState.finalSprintActive = false
  sessionState.finalSprintLeft = null
  sessionState.serverTimeMs = 0
  sessionState.raceStartMs = 0
  sessionState.botAutopilot = false
  sessionState.nextColorIndex = 0
  sessionState.nextEventId = 1
  sessionState.nextFinishRank = 0
  sessionState.stages = stages
  sessionState.bfsLocked = stages.map((stage) =>
    computeBfsDistances(stage, false),
  )
  sessionState.bfsUnlocked = stages.map((stage) =>
    computeBfsDistances(stage, true),
  )
  sessionState.runners = {}
  sessionState.roundEnded = false

  for (const player of players) {
    sessionState.runners[player.clientId] = createRunnerState(
      sessionState,
      player,
      sessionState.nextColorIndex,
    )
    sessionState.nextColorIndex += 1
  }

  ctx.emitToAll(RELAY_EVENTS.init, buildInitPayload(sessionState))
  emitTimerIfNeeded(ctx, true)
  emitFrame(ctx)

  sessionState.stopLoop = ctx.startLoop(SERVER_HZ, (dtSec) =>
    stepSimulation(ctx, dtSec),
  )
  sessionState.stopPhaseTimeout = ctx.setTimeout(
    COUNTDOWN_DURATION_SEC * 1000,
    () => beginRacing(ctx),
  )
}

const syncPlayerRecord = (
  state: MicroMazeSession,
  player: MinigamePlayer,
): RunnerState => {
  const existing = getRunner(state, player.clientId)

  if (existing !== undefined) {
    existing.connected = true
    existing.username = player.username
    existing.avatar = player.avatar
    existing.accessory = player.accessory

    return existing
  }

  const created = createRunnerState(state, player, state.nextColorIndex)

  state.runners[player.clientId] = created
  state.nextColorIndex += 1

  return created
}

export const microMazeRelayServerPlugin: MinigameServerPlugin<MicroMazeSession> =
  {
    manifest: microMazeRelayManifest,
    createSessionState: createEmptySession,
    onRoundStart: initializeRound,
    onRoundEnd: (ctx) => {
      ctx.sessionState.roundEnded = true
      clearHandles(ctx.sessionState)
    },
    onPlayerAction: (ctx, player, action) => {
      const { sessionState } = ctx

      if (sessionState.roundEnded) {
        return
      }

      const runner = getRunner(sessionState, player.clientId)

      if (runner === undefined) {
        return
      }

      // Never emit full "frame" inside onPlayerAction; the 10 Hz loop coalesces frames.
      if (action.type === RELAY_ACTIONS.progress) {
        handleProgressAction(ctx, player, action.payload)

        return
      }

      if (action.type === RELAY_ACTIONS.pickupKey) {
        const stageIndex = parseStageIndex(action.payload)

        if (stageIndex !== null) {
          tryPickupKey(ctx, runner, stageIndex)
        }

        return
      }

      if (action.type === RELAY_ACTIONS.unlockGate) {
        const stageIndex = parseStageIndex(action.payload)

        if (stageIndex !== null) {
          tryUnlockGate(ctx, runner, stageIndex)
        }

        return
      }

      if (action.type === RELAY_ACTIONS.hitBoost) {
        if (!isRecord(action.payload)) {
          return
        }

        const stageIndex = parseStageIndex(action.payload)
        const rawPad = action.payload.padIndex

        if (
          stageIndex !== null &&
          typeof rawPad === "number" &&
          Number.isFinite(rawPad)
        ) {
          tryHitBoost(ctx, runner, {
            stageIndex,
            padIndex: Math.floor(rawPad),
          })
        }

        return
      }

      if (action.type === RELAY_ACTIONS.stageClear) {
        const stageIndex = parseStageIndex(action.payload)

        if (stageIndex !== null) {
          tryStageClear(ctx, runner, { stageIndex, players: ctx.players })
        }
      }
    },
    onHostAction: (ctx, action) => {
      if (action.type !== RELAY_ACTIONS.toggleBotAutopilot) {
        return
      }

      ctx.sessionState.botAutopilot = !ctx.sessionState.botAutopilot

      for (const runner of Object.values(ctx.sessionState.runners)) {
        if (runner?.isBot) {
          runner.manualOverride = false
          runner.botPath = []
          runner.botPathStage = -1
        }
      }

      emitFrame(ctx)
    },
    onPlayerJoin: (ctx, player) => {
      syncPlayerRecord(ctx.sessionState, player)
      sendSnapshotToTarget(
        (event, payload) => ctx.emitToPlayer(player.id, event, payload),
        ctx.sessionState,
      )
    },
    onPlayerLeave: (ctx, player) => {
      const { sessionState } = ctx
      const runner = getRunner(sessionState, player.clientId)

      if (runner !== undefined) {
        runner.connected = false
        runner.moving = false
      }

      if (
        !sessionState.roundEnded &&
        sessionState.phase === "racing" &&
        areAllConnectedRunnersFinished(sessionState, ctx.players)
      ) {
        beginWrapping(ctx)
      }
    },
    onPlayerReconnect: (ctx, player) => {
      syncPlayerRecord(ctx.sessionState, player)
      sendSnapshotToTarget(
        (event, payload) => ctx.emitToPlayer(player.id, event, payload),
        ctx.sessionState,
      )
    },
    onHostReconnect: (ctx) => {
      sendSnapshotToTarget(
        (event, payload) => ctx.emitToHost(event, payload),
        ctx.sessionState,
      )
    },
    getSessionAwards: (sessionState, players) =>
      buildRelayAwards(sessionState, players),
  }

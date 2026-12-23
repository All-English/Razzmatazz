import type {
  MinigameAward,
  MinigameAwardWinner,
  MinigameLeaderboardEntry,
  MinigamePlayer,
  MinigameServerContext,
  MinigameServerPlugin,
  MinigameSettingsValues,
} from "../../sdk"
import { floorIsLavaManifest } from "./manifest"

export const GRID_COLS = 7

export const GRID_ROWS = 5

export const TILE_COUNT = GRID_COLS * GRID_ROWS

export const PLAYER_RADIUS = 0.24

export const PLAYER_SPEED = 2.4

export const LAVA_GRACE_MARGIN = 0.14

export const HEAT_DURATION_SEC = 25

export const TOTAL_HEATS = 3

export const COUNTDOWN_DURATION_SEC = 3.0

export const SCRAMBLE_DURATION_SEC = 0.6

export const STANDARD_WARNING_SEC = 2.8

export const SPICY_WARNING_SEC = 2.55

export const INFERNO_WARNING_SEC = 2.35

export const DROP_DURATION_SEC = 1.0

export const TRANSITION_DURATION_SEC = 1.8

export const ALL_ELIMINATED_BEAT_MS = 1500

export const ALL_ELIMINATED_FINALE_MS = 2500

export const CELEBRATE_BEAT_MS = 3600

export const CLOSE_CALL_WINDOW_SEC = 1.0

export const CHEER_COOLDOWN_SEC = 0.6

export const GEM_PICKUP_RADIUS = 0.42

export const RUBY_GEM_POINTS = 1

export const GOLD_GEM_POINTS = 2

export const LARGE_CLASS_PLAYER_THRESHOLD = 8

export const SERVER_HZ = 20

const STUMBLE_DURATION_SEC = 0.9
const MAX_TICK_DT_SEC = 0.1
const PHASE_EPSILON_SEC = 1e-6
const MOVE_DEADZONE = 0.06
const FACING_DEADZONE = 0.08
const SPAWN_JITTER = 0.18
const MIN_SAFE_TILES = 5
const MAX_BFS_DIST = 5
const MAX_WAVE_SHUFFLE_RETRIES = 24
const STANDARD_DANGER_RATIOS = [0.48, 0.6, 0.7, 0.78] as const
const SPICY_DANGER_RATIOS = [0.52, 0.64, 0.74, 0.8] as const
const INFERNO_DANGER_RATIOS = [0.55, 0.68, 0.76, 0.82] as const
const ALLOWED_CHEERS = ["GO!", "NICE!", "RUN!", "WOO!"] as const
const ALLOWED_CHEER_SET = new Set<string>(ALLOWED_CHEERS)
const ORTHO_DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const

export type MapDifficulty = "standard" | "spicy" | "inferno"

export type DifficultyPreset = "easy" | "normal" | "hard"

export interface DifficultyConfig {
  warningSec: Readonly<Record<MapDifficulty, number>>
  dangerRatioOffset: number
  maxDangerRatio: number
  minSafeTiles: number
  closeCallWindowSec: number
  lavaGraceMargin: number
}

export const DIFFICULTY_CONFIGS: Readonly<
  Record<DifficultyPreset, DifficultyConfig>
> = {
  easy: {
    warningSec: {
      standard: 3.5,
      spicy: 3.2,
      inferno: 2.95,
    },
    dangerRatioOffset: -0.12,
    maxDangerRatio: 0.72,
    minSafeTiles: 7,
    closeCallWindowSec: 1.2,
    lavaGraceMargin: 0.18,
  },
  normal: {
    warningSec: {
      standard: STANDARD_WARNING_SEC,
      spicy: SPICY_WARNING_SEC,
      inferno: INFERNO_WARNING_SEC,
    },
    dangerRatioOffset: 0,
    maxDangerRatio: 0.85,
    minSafeTiles: MIN_SAFE_TILES,
    closeCallWindowSec: CLOSE_CALL_WINDOW_SEC,
    lavaGraceMargin: LAVA_GRACE_MARGIN,
  },
  hard: {
    warningSec: {
      standard: 2.4,
      spicy: 2.2,
      inferno: 2.05,
    },
    dangerRatioOffset: 0.06,
    maxDangerRatio: 0.85,
    minSafeTiles: 4,
    closeCallWindowSec: 0.85,
    lavaGraceMargin: LAVA_GRACE_MARGIN,
  },
}

export function resolveDifficultyPreset(
  settings?: Readonly<MinigameSettingsValues>,
): DifficultyPreset {
  const raw = settings?.difficulty

  if (raw === "easy" || raw === "normal" || raw === "hard") {
    return raw
  }

  return "normal"
}

export type WarningPattern = "islands" | "scatter"

export type GemKind = "ruby" | "gold"

export interface FloorIsLavaGem {
  id: number
  tile: number
  x: number
  y: number
  kind: GemKind
  value: number
}

export type FloorIsLavaPhase =
  "countdown" | "scramble" | "warning" | "drop" | "transition" | "celebrate"

export interface ArenaPreset {
  id: string
  name: string
  difficulty: MapDifficulty
  barriers: readonly number[]
}

export interface FloorIsLavaFrameAvatar {
  x: number
  y: number
  facing: 1 | -1
  moving: boolean
  alive: boolean
  stumbleProgress: number | null
  eliminatedWave: number | null
  heatsSurvived: number
  gemPoints: number
}

export interface FloorIsLavaFrame {
  heatNumber: 1 | 2 | 3
  totalHeats: 3
  mapId: string
  mapName: string
  difficulty: MapDifficulty
  barriers: number[]
  phase: FloorIsLavaPhase
  wave: number
  phaseTimeLeft: number
  phaseDuration: number
  timeLeft: number
  warningTiles: number[]
  lavaTiles: number[]
  gems: FloorIsLavaGem[]
  avatars: Record<string, FloorIsLavaFrameAvatar>
}

export interface FloorIsLavaAvatarState {
  x: number
  y: number
  dx: number
  dy: number
  facing: 1 | -1
  moving: boolean
  alive: boolean
  stumbleUntilSec: number | null
  eliminatedWave: number | null
  heatsSurvived: number
  totalSurvivalSec: number
  distanceRun: number
  closeCalls: number
  gemPoints: number
  wasOnWarningTile: boolean
  pendingCloseCallWave: number | null
  lastCheerSec: number
}

export interface FloorIsLavaSession {
  usedStandardIds: string[]
  usedSpicyIds: string[]
  usedInfernoIds: string[]
  heatNumber: 1 | 2 | 3
  mapId: string
  mapName: string
  difficulty: MapDifficulty
  difficultyPreset: DifficultyPreset
  barriers: number[]
  phase: FloorIsLavaPhase
  wave: number
  phaseElapsedSec: number
  phaseDuration: number
  phaseTimeLeft: number
  heatElapsedSec: number
  heatTimeLeft: number
  lastTimerSec: number
  sessionElapsedSec: number
  warningTiles: number[]
  lavaTiles: number[]
  lastSafeTiles: number[]
  gems: FloorIsLavaGem[]
  nextGemId: number
  avatars: Record<string, FloorIsLavaAvatarState>
  heatTimeExpired: boolean
  heatEnding: boolean
  heatResolved: boolean
  roundFinished: boolean
  nextEventSeq: number
  stopLoop: (() => void) | null
  stopHeatTimer: (() => void) | null
  stopPhaseTimeout: (() => void) | null
}

export const ARENA_PRESETS: readonly ArenaPreset[] = [
  {
    id: "obsidian-pillars",
    name: "Obsidian Pillars",
    difficulty: "standard",
    barriers: [8, 12, 22, 26],
  },
  {
    id: "basalt-spine",
    name: "Basalt Spine",
    difficulty: "standard",
    barriers: [3, 17, 31],
  },
  {
    id: "magma-crossroads",
    name: "Magma Crossroads",
    difficulty: "standard",
    barriers: [10, 15, 19, 24],
  },
  {
    id: "horizon-bridge",
    name: "Horizon Bridge",
    difficulty: "standard",
    barriers: [14, 16, 18, 20],
  },
  {
    id: "corner-plaza",
    name: "Corner Plaza",
    difficulty: "spicy",
    barriers: [0, 6, 16, 18, 28, 34],
  },
  {
    id: "twin-walls",
    name: "Twin Walls",
    difficulty: "spicy",
    barriers: [8, 15, 17, 19, 26],
  },
  {
    id: "cinder-gates",
    name: "Cinder Gates",
    difficulty: "spicy",
    barriers: [8, 9, 12, 22, 25, 26],
  },
  {
    id: "volcano-fortress",
    name: "Volcano Fortress",
    difficulty: "spicy",
    barriers: [0, 6, 10, 24, 28, 34],
  },
  {
    id: "four-chambers",
    name: "Four Chambers",
    difficulty: "inferno",
    barriers: [3, 14, 16, 18, 20, 31],
  },
  {
    id: "three-lanes",
    name: "Three Lanes",
    difficulty: "inferno",
    barriers: [9, 16, 23, 11, 18, 25],
  },
  {
    id: "obsidian-maze",
    name: "Obsidian Maze",
    difficulty: "inferno",
    barriers: [8, 10, 12, 22, 24, 26],
  },
  {
    id: "citadel-rings",
    name: "Citadel Rings",
    difficulty: "inferno",
    barriers: [9, 10, 14, 20, 24, 25],
  },
]

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value))

const clampOuterX = (value: number): number =>
  clamp(value, PLAYER_RADIUS, GRID_COLS - PLAYER_RADIUS)

const clampOuterY = (value: number): number =>
  clamp(value, PLAYER_RADIUS, GRID_ROWS - PLAYER_RADIUS)

const tileIndexOf = (x: number, y: number): number => {
  const col = clamp(Math.floor(x), 0, GRID_COLS - 1)
  const row = clamp(Math.floor(y), 0, GRID_ROWS - 1)

  return row * GRID_COLS + col
}

const tileCol = (tile: number): number => tile % GRID_COLS

const tileRow = (tile: number): number => Math.floor(tile / GRID_COLS)

const manhattanDist = (left: number, right: number): number =>
  Math.abs(tileCol(left) - tileCol(right)) +
  Math.abs(tileRow(left) - tileRow(right))

const roundTenth = (value: number): number => Math.round(value * 10) / 10

const getWarningDurationSec = (
  difficulty: MapDifficulty,
  preset: DifficultyPreset = "normal",
): number => DIFFICULTY_CONFIGS[preset].warningSec[difficulty]

const getDangerRatios = (difficulty: MapDifficulty): readonly number[] => {
  if (difficulty === "inferno") {
    return INFERNO_DANGER_RATIOS
  }

  if (difficulty === "spicy") {
    return SPICY_DANGER_RATIOS
  }

  return STANDARD_DANGER_RATIOS
}

const getNextHeatNumber = (current: 1 | 2 | 3): 2 | 3 => (current === 1 ? 2 : 3)

const getHeatDifficulty = (heatNumber: 1 | 2 | 3): MapDifficulty => {
  if (heatNumber === 3) {
    return "inferno"
  }

  if (heatNumber === 2) {
    return "spicy"
  }

  return "standard"
}

const getDeckForDifficulty = (
  state: FloorIsLavaSession,
  difficulty: MapDifficulty,
): string[] => {
  if (difficulty === "inferno") {
    return state.usedInfernoIds
  }

  if (difficulty === "spicy") {
    return state.usedSpicyIds
  }

  return state.usedStandardIds
}

const getOpenTiles = (barriers: readonly number[]): number[] => {
  const barrierSet = new Set(barriers)
  const openTiles: number[] = []

  for (let index = 0; index < TILE_COUNT; index += 1) {
    if (!barrierSet.has(index)) {
      openTiles.push(index)
    }
  }

  return openTiles
}

const getOrthoNeighbors = (tile: number): number[] => {
  const col = tileCol(tile)
  const row = tileRow(tile)
  const neighbors: number[] = []

  for (const [dCol, dRow] of ORTHO_DIRS) {
    const nextCol = col + dCol
    const nextRow = row + dRow

    if (
      nextCol >= 0 &&
      nextCol < GRID_COLS &&
      nextRow >= 0 &&
      nextRow < GRID_ROWS
    ) {
      neighbors.push(nextRow * GRID_COLS + nextCol)
    }
  }

  return neighbors
}

const shuffleTiles = (tiles: readonly number[]): number[] => {
  const copy = [...tiles]

  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1))
    const current = copy[index]

    copy[index] = copy[swapIndex]
    copy[swapIndex] = current
  }

  return copy
}

const computeBfsDistances = (
  sources: ReadonlySet<number>,
  barrierSet: ReadonlySet<number>,
): Map<number, number> => {
  const distances = new Map<number, number>()
  const queue: number[] = []

  for (const source of sources) {
    if (!barrierSet.has(source)) {
      distances.set(source, 0)
      queue.push(source)
    }
  }

  let head = 0

  while (head < queue.length) {
    const tile = queue[head]

    head += 1

    const baseDist = distances.get(tile) ?? 0

    for (const nextTile of getOrthoNeighbors(tile)) {
      if (barrierSet.has(nextTile) || distances.has(nextTile)) {
        continue
      }

      distances.set(nextTile, baseDist + 1)
      queue.push(nextTile)
    }
  }

  return distances
}

const getMaxDistanceToSafe = (
  openTiles: readonly number[],
  safeSet: ReadonlySet<number>,
  barrierSet: ReadonlySet<number>,
): number => {
  const distances = computeBfsDistances(safeSet, barrierSet)
  let maxDist = 0

  for (const tile of openTiles) {
    const dist = distances.get(tile)

    if (dist === undefined) {
      return Number.POSITIVE_INFINITY
    }

    if (dist > maxDist) {
      maxDist = dist
    }
  }

  return maxDist
}

export function countSafeComponents(
  safeSet: ReadonlySet<number>,
  barrierSet: ReadonlySet<number>,
): number {
  const visited = new Set<number>()
  let components = 0

  for (const startTile of safeSet) {
    if (barrierSet.has(startTile) || visited.has(startTile)) {
      continue
    }

    components += 1
    visited.add(startTile)

    const queue = [startTile]
    let head = 0

    while (head < queue.length) {
      const tile = queue[head]

      head += 1

      for (const neighbor of getOrthoNeighbors(tile)) {
        if (
          safeSet.has(neighbor) &&
          !barrierSet.has(neighbor) &&
          !visited.has(neighbor)
        ) {
          visited.add(neighbor)
          queue.push(neighbor)
        }
      }
    }
  }

  return components
}

const isValidSafeSet = (options: {
  openTiles: readonly number[]
  safeSet: ReadonlySet<number>
  barrierSet: ReadonlySet<number>
}): boolean => {
  const { openTiles, safeSet, barrierSet } = options

  return (
    countSafeComponents(safeSet, barrierSet) >= 2 &&
    getMaxDistanceToSafe(openTiles, safeSet, barrierSet) <= MAX_BFS_DIST
  )
}

const pickSeparatedSeeds = (
  pool: readonly number[],
  count: number,
): number[] => {
  const shuffled = shuffleTiles(pool)
  const seeds: number[] = []

  for (const tile of shuffled) {
    if (seeds.every((seed) => manhattanDist(seed, tile) >= 3)) {
      seeds.push(tile)

      if (seeds.length >= count) {
        return seeds
      }
    }
  }

  return seeds
}

const tryBuildIslandsSafeSet = (options: {
  candidatePool: readonly number[]
  safeCount: number
  barrierSet: ReadonlySet<number>
}): Set<number> | null => {
  const { candidatePool, safeCount, barrierSet } = options
  const desiredIslands = safeCount >= 9 ? 3 : 2
  let seeds = pickSeparatedSeeds(candidatePool, desiredIslands)

  if (seeds.length < 2 && desiredIslands > 2) {
    seeds = pickSeparatedSeeds(candidatePool, 2)
  }

  if (seeds.length < 2) {
    return null
  }

  const candidateSet = new Set(candidatePool)
  const islands: Array<Set<number>> = seeds.map((seed) => new Set([seed]))
  const islandByTile = new Map<number, number>()
  const safeSet = new Set<number>(seeds)

  for (const [islandIndex, seed] of seeds.entries()) {
    islandByTile.set(seed, islandIndex)
  }

  while (safeSet.size < safeCount) {
    const order = islands
      .map((island, index) => ({ index, size: island.size }))
      .sort((left, right) => left.size - right.size)
    let added = false

    for (const entry of order) {
      const island = islands[entry.index]
      const frontier = new Set<number>()

      for (const member of island) {
        for (const neighbor of getOrthoNeighbors(member)) {
          if (
            !candidateSet.has(neighbor) ||
            safeSet.has(neighbor) ||
            barrierSet.has(neighbor)
          ) {
            continue
          }

          const touchesOther = getOrthoNeighbors(neighbor).some((adj) => {
            const adjIsland = islandByTile.get(adj)

            return adjIsland !== undefined && adjIsland !== entry.index
          })

          if (!touchesOther) {
            frontier.add(neighbor)
          }
        }
      }

      if (frontier.size > 0) {
        const frontierList = [...frontier]
        const chosen =
          frontierList[Math.floor(Math.random() * frontierList.length)]

        island.add(chosen)
        islandByTile.set(chosen, entry.index)
        safeSet.add(chosen)
        added = true

        break
      }
    }

    if (!added) {
      break
    }
  }

  if (safeSet.size < safeCount) {
    const remaining = shuffleTiles(
      candidatePool.filter((tile) => !safeSet.has(tile)),
    )

    for (const tile of remaining) {
      if (safeSet.size >= safeCount) {
        break
      }

      safeSet.add(tile)

      if (countSafeComponents(safeSet, barrierSet) < 2) {
        safeSet.delete(tile)
      }
    }
  }

  if (safeSet.size < safeCount) {
    return null
  }

  return safeSet
}

const buildFallbackWarningTiles = (options: {
  openTiles: readonly number[]
  candidatePool: readonly number[]
  safeCount: number
  barrierSet: ReadonlySet<number>
}): number[] => {
  const { openTiles, candidatePool, safeCount, barrierSet } = options
  const centerX = (GRID_COLS - 1) / 2
  const centerY = (GRID_ROWS - 1) / 2
  const sortedByCenter = [...candidatePool].sort((left, right) => {
    const leftDist = Math.hypot(
      tileCol(left) - centerX,
      tileRow(left) - centerY,
    )
    const rightDist = Math.hypot(
      tileCol(right) - centerX,
      tileRow(right) - centerY,
    )

    return leftDist - rightDist || left - right
  })
  const safeSet = new Set<number>([sortedByCenter[0]])

  while (safeSet.size < safeCount) {
    const distances = computeBfsDistances(safeSet, barrierSet)
    let bestTile: number | null = null
    let bestDist = -1
    let bestPreservesSplit = false

    for (const tile of candidatePool) {
      if (safeSet.has(tile)) {
        continue
      }

      const dist = distances.get(tile) ?? Number.POSITIVE_INFINITY
      const probe = new Set(safeSet)

      probe.add(tile)

      const preservesSplit =
        safeSet.size < 2 || countSafeComponents(probe, barrierSet) >= 2
      const isBetter =
        bestTile === null ||
        (preservesSplit && !bestPreservesSplit) ||
        (preservesSplit === bestPreservesSplit && dist > bestDist)

      if (isBetter) {
        bestTile = tile
        bestDist = dist
        bestPreservesSplit = preservesSplit
      }
    }

    if (bestTile === null) {
      break
    }

    safeSet.add(bestTile)
  }

  return openTiles
    .filter((tile) => !safeSet.has(tile))
    .sort((left, right) => left - right)
}

const resolveCircleAgainstTile = (
  pos: { x: number; y: number },
  tile: number,
): { x: number; y: number } => {
  const col = tileCol(tile)
  const row = tileRow(tile)
  const closestX = clamp(pos.x, col, col + 1)
  const closestY = clamp(pos.y, row, row + 1)
  const diffX = pos.x - closestX
  const diffY = pos.y - closestY
  const distSq = diffX * diffX + diffY * diffY

  if (distSq >= PLAYER_RADIUS * PLAYER_RADIUS) {
    return pos
  }

  if (distSq > 1e-12) {
    const dist = Math.sqrt(distSq)
    const overlap = PLAYER_RADIUS - dist

    return {
      x: pos.x + (diffX / dist) * overlap,
      y: pos.y + (diffY / dist) * overlap,
    }
  }

  const toLeft = pos.x - col
  const toRight = col + 1 - pos.x
  const toTop = pos.y - row
  const toBottom = row + 1 - pos.y
  const minEdge = Math.min(toLeft, toRight, toTop, toBottom)

  if (minEdge === toLeft) {
    return { x: col - PLAYER_RADIUS, y: pos.y }
  }

  if (minEdge === toRight) {
    return { x: col + 1 + PLAYER_RADIUS, y: pos.y }
  }

  if (minEdge === toTop) {
    return { x: pos.x, y: row - PLAYER_RADIUS }
  }

  return { x: pos.x, y: row + 1 + PLAYER_RADIUS }
}

const pickOpenTileSpawn = (
  barriers: readonly number[],
): { x: number; y: number } => {
  const openTiles = getOpenTiles(barriers)
  const chosenTile = openTiles[Math.floor(Math.random() * openTiles.length)]
  const col = tileCol(chosenTile)
  const row = tileRow(chosenTile)
  const jitterX = (Math.random() * 2 - 1) * SPAWN_JITTER
  const jitterY = (Math.random() * 2 - 1) * SPAWN_JITTER

  return resolveArenaCollision(
    { x: col + 0.5 + jitterX, y: row + 0.5 + jitterY },
    barriers,
  )
}

const createFreshAvatar = (
  barriers: readonly number[],
): FloorIsLavaAvatarState => {
  const spawn = pickOpenTileSpawn(barriers)

  return {
    x: spawn.x,
    y: spawn.y,
    dx: 0,
    dy: 0,
    facing: 1,
    moving: false,
    alive: true,
    stumbleUntilSec: null,
    eliminatedWave: null,
    heatsSurvived: 0,
    totalSurvivalSec: 0,
    distanceRun: 0,
    closeCalls: 0,
    gemPoints: 0,
    wasOnWarningTile: false,
    pendingCloseCallWave: null,
    lastCheerSec: -CHEER_COOLDOWN_SEC,
  }
}

const getAvatar = (
  state: FloorIsLavaSession,
  clientId: string,
): FloorIsLavaAvatarState | undefined =>
  Object.hasOwn(state.avatars, clientId) ? state.avatars[clientId] : undefined

const ensureAvatar = (
  state: FloorIsLavaSession,
  clientId: string,
): FloorIsLavaAvatarState => {
  const existing = getAvatar(state, clientId)

  if (existing !== undefined) {
    return existing
  }

  const created = createFreshAvatar(state.barriers)

  state.avatars[clientId] = created

  return created
}

const toAwardWinner = (
  player: MinigamePlayer,
  valueLabel: string,
): MinigameAwardWinner => ({
  playerId: player.id,
  clientId: player.clientId,
  username: player.username,
  valueLabel,
  ...(player.avatar !== undefined ? { avatar: player.avatar } : {}),
  ...(player.accessory !== undefined ? { accessory: player.accessory } : {}),
})

const parseCheerText = (payload: unknown): string => {
  if (typeof payload === "object" && payload !== null) {
    if (
      "label" in payload &&
      typeof payload.label === "string" &&
      ALLOWED_CHEER_SET.has(payload.label)
    ) {
      return payload.label
    }

    if (
      "emoji" in payload &&
      typeof payload.emoji === "string" &&
      ALLOWED_CHEER_SET.has(payload.emoji)
    ) {
      return payload.emoji
    }
  }

  return ALLOWED_CHEERS[0]
}

export function clampMoveVector(payload: unknown): { dx: number; dy: number } {
  if (
    typeof payload !== "object" ||
    payload === null ||
    !("dx" in payload) ||
    !("dy" in payload) ||
    typeof payload.dx !== "number" ||
    typeof payload.dy !== "number" ||
    !Number.isFinite(payload.dx) ||
    !Number.isFinite(payload.dy)
  ) {
    return { dx: 0, dy: 0 }
  }

  const { dx, dy } = payload
  const length = Math.hypot(dx, dy)

  if (length < MOVE_DEADZONE) {
    return { dx: 0, dy: 0 }
  }

  if (length > 1) {
    return { dx: dx / length, dy: dy / length }
  }

  return { dx, dy }
}

export function resolveArenaCollision(
  pos: { x: number; y: number },
  barriers: readonly number[],
): { x: number; y: number } {
  let current = {
    x: clampOuterX(pos.x),
    y: clampOuterY(pos.y),
  }

  for (let pass = 0; pass < 2; pass += 1) {
    for (const tile of barriers) {
      current = resolveCircleAgainstTile(current, tile)
    }
  }

  return {
    x: clampOuterX(current.x),
    y: clampOuterY(current.y),
  }
}

export function pickNextMap(
  usedIds: string[],
  difficulty: MapDifficulty,
): ArenaPreset {
  const pool = ARENA_PRESETS.filter(
    (preset) => preset.difficulty === difficulty,
  )
  const usedSet = new Set(usedIds)
  let available = pool.filter((preset) => !usedSet.has(preset.id))

  if (available.length === 0) {
    const lastId = usedIds.at(-1)

    usedIds.length = 0
    available = pool.filter((preset) => preset.id !== lastId)

    if (available.length === 0) {
      available = pool
    }
  }

  const selected = available[Math.floor(Math.random() * available.length)]

  usedIds.push(selected.id)

  return selected
}

export function selectWarningTiles(options: {
  barriers: readonly number[]
  wave: number
  difficulty: MapDifficulty
  difficultyPreset?: DifficultyPreset
  previousSafeTiles?: readonly number[]
  pattern?: WarningPattern
}): number[] {
  const {
    barriers,
    wave,
    difficulty,
    difficultyPreset,
    previousSafeTiles,
    pattern,
  } = options
  const config = DIFFICULTY_CONFIGS[difficultyPreset ?? "normal"]
  const openTiles = getOpenTiles(barriers)

  if (openTiles.length <= config.minSafeTiles) {
    return []
  }

  const ratios = getDangerRatios(difficulty)
  const ratioIndex = clamp(Math.floor(wave) - 1, 0, ratios.length - 1)
  const ratio = clamp(
    ratios[ratioIndex] + config.dangerRatioOffset,
    0.2,
    config.maxDangerRatio,
  )
  const maxWarning = openTiles.length - config.minSafeTiles
  const targetWarning = clamp(
    Math.round(openTiles.length * ratio),
    1,
    maxWarning,
  )
  const safeCount = openTiles.length - targetWarning
  const barrierSet = new Set(barriers)
  const hasPrevious =
    previousSafeTiles !== undefined && previousSafeTiles.length > 0
  const prevSafeSet = new Set<number>(previousSafeTiles ?? [])
  const eligibleSafePool = hasPrevious
    ? openTiles.filter((tile) => !prevSafeSet.has(tile))
    : openTiles

  if (eligibleSafePool.length < safeCount) {
    const safeSet = new Set<number>(eligibleSafePool)
    const prevCandidates = shuffleTiles(
      openTiles.filter((tile) => prevSafeSet.has(tile)),
    )

    for (const tile of prevCandidates) {
      if (safeSet.size >= safeCount) {
        break
      }

      safeSet.add(tile)
    }

    return openTiles
      .filter((tile) => !safeSet.has(tile))
      .sort((left, right) => left - right)
  }

  const mode: WarningPattern =
    pattern ?? (Math.random() < 0.5 ? "islands" : "scatter")

  for (let attempt = 0; attempt < MAX_WAVE_SHUFFLE_RETRIES; attempt += 1) {
    const safeSet =
      mode === "islands"
        ? tryBuildIslandsSafeSet({
            candidatePool: eligibleSafePool,
            safeCount,
            barrierSet,
          })
        : new Set(shuffleTiles(eligibleSafePool).slice(0, safeCount))

    if (
      safeSet !== null &&
      isValidSafeSet({ openTiles, safeSet, barrierSet })
    ) {
      return openTiles
        .filter((tile) => !safeSet.has(tile))
        .sort((left, right) => left - right)
    }
  }

  return buildFallbackWarningTiles({
    openTiles,
    candidatePool: eligibleSafePool,
    safeCount,
    barrierSet,
  })
}

export function isFootInLava(options: {
  x: number
  y: number
  lavaTiles: ReadonlySet<number>
  barriers: ReadonlySet<number>
  graceMargin?: number
}): boolean {
  const { x, y, lavaTiles, barriers, graceMargin } = options
  const margin = graceMargin ?? LAVA_GRACE_MARGIN
  const tileIndex = tileIndexOf(x, y)

  if (!lavaTiles.has(tileIndex)) {
    return false
  }

  for (let index = 0; index < TILE_COUNT; index += 1) {
    if (barriers.has(index) || lavaTiles.has(index)) {
      continue
    }

    const col = tileCol(index)
    const row = tileRow(index)
    const closestX = clamp(x, col, col + 1)
    const closestY = clamp(y, row, row + 1)

    if (Math.hypot(x - closestX, y - closestY) <= margin) {
      return false
    }
  }

  return true
}

const buildSafeComponentMap = (
  safeSet: ReadonlySet<number>,
  barrierSet: ReadonlySet<number>,
): Map<number, number> => {
  const componentByTile = new Map<number, number>()
  let componentId = 0

  for (const startTile of safeSet) {
    if (barrierSet.has(startTile) || componentByTile.has(startTile)) {
      continue
    }

    componentByTile.set(startTile, componentId)
    const queue = [startTile]
    let head = 0

    while (head < queue.length) {
      const tile = queue[head]

      head += 1

      for (const neighbor of getOrthoNeighbors(tile)) {
        if (
          safeSet.has(neighbor) &&
          !barrierSet.has(neighbor) &&
          !componentByTile.has(neighbor)
        ) {
          componentByTile.set(neighbor, componentId)
          queue.push(neighbor)
        }
      }
    }

    componentId += 1
  }

  return componentByTile
}

const distanceFromTargets = (
  tile: number,
  targets: readonly number[],
): number => {
  if (targets.length === 0) {
    const centerX = (GRID_COLS - 1) / 2
    const centerY = (GRID_ROWS - 1) / 2

    return Math.hypot(tileCol(tile) - centerX, tileRow(tile) - centerY)
  }

  let best = Number.POSITIVE_INFINITY

  for (const target of targets) {
    const dist = manhattanDist(tile, target)

    if (dist < best) {
      best = dist
    }
  }

  return best
}

const pickTopScoredTile = (
  scored: ReadonlyArray<{ tile: number; score: number }>,
): number => {
  const sorted = [...scored].sort(
    (left, right) => right.score - left.score || left.tile - right.tile,
  )
  const bestScore = sorted[0].score
  const topWindow = sorted
    .filter((entry) => bestScore - entry.score <= 1.2)
    .slice(0, 3)

  return topWindow[Math.floor(Math.random() * topWindow.length)].tile
}

const createGem = (options: {
  id: number
  tile: number
  kind: GemKind
}): FloorIsLavaGem => {
  const { id, tile, kind } = options

  return {
    id,
    tile,
    x: tileCol(tile) + 0.5,
    y: tileRow(tile) + 0.5,
    kind,
    value: kind === "gold" ? GOLD_GEM_POINTS : RUBY_GEM_POINTS,
  }
}

export function spawnWaveGems(options: {
  barriers: readonly number[]
  warningTiles: readonly number[]
  previousSafeTiles: readonly number[]
  occupiedTiles: ReadonlySet<number>
  existingGemTiles?: ReadonlySet<number>
  playerCount: number
  nextGemId: number
}): { gems: FloorIsLavaGem[]; nextGemId: number } {
  const {
    barriers,
    warningTiles,
    previousSafeTiles,
    occupiedTiles,
    existingGemTiles,
    playerCount,
    nextGemId,
  } = options
  const existingSet = existingGemTiles ?? new Set<number>()
  const barrierSet = new Set(barriers)
  const warningSet = new Set(warningTiles)
  const openTiles = getOpenTiles(barriers)
  const safeTiles = openTiles.filter((tile) => !warningSet.has(tile))
  const safeSet = new Set(safeTiles)
  const rubyCount = playerCount >= LARGE_CLASS_PLAYER_THRESHOLD ? 3 : 2
  const componentByTile = buildSafeComponentMap(safeSet, barrierSet)
  const usedComponents = new Set<number>()
  const chosenTiles: number[] = []
  const chosenSet = new Set<number>()
  const gems: FloorIsLavaGem[] = []
  let gemId = nextGemId

  for (let index = 0; index < rubyCount; index += 1) {
    const remainingSafe = safeTiles.filter(
      (tile) => !chosenSet.has(tile) && !existingSet.has(tile),
    )

    if (remainingSafe.length === 0) {
      break
    }

    const unoccupiedSafe = remainingSafe.filter(
      (tile) => !occupiedTiles.has(tile),
    )
    const rubyPool = unoccupiedSafe.length > 0 ? unoccupiedSafe : remainingSafe
    const scored = rubyPool.map((tile) => {
      const compId = componentByTile.get(tile)
      const newComponentBonus =
        compId !== undefined && !usedComponents.has(compId) ? 3 : 0
      const farFromPrev = distanceFromTargets(tile, previousSafeTiles)
      const spreadFromChosen =
        chosenTiles.length > 0 ? distanceFromTargets(tile, chosenTiles) : 0

      return {
        tile,
        score: newComponentBonus + farFromPrev * 1.15 + spreadFromChosen * 0.9,
      }
    })
    const pickedTile = pickTopScoredTile(scored)
    const pickedComp = componentByTile.get(pickedTile)

    if (pickedComp !== undefined) {
      usedComponents.add(pickedComp)
    }

    chosenTiles.push(pickedTile)
    chosenSet.add(pickedTile)
    gems.push(createGem({ id: gemId, tile: pickedTile, kind: "ruby" }))
    gemId += 1
  }

  const distToSafe = computeBfsDistances(safeSet, barrierSet)
  const availableWarning = warningTiles.filter((tile) => !existingSet.has(tile))
  const escapableWarning = availableWarning.filter(
    (tile) => distToSafe.get(tile) === 1,
  )
  const goldBasePool =
    escapableWarning.length > 0 ? escapableWarning : availableWarning

  if (goldBasePool.length > 0) {
    const unoccupiedGold = goldBasePool.filter(
      (tile) => !occupiedTiles.has(tile),
    )
    const goldPool = unoccupiedGold.length > 0 ? unoccupiedGold : goldBasePool
    const scoredGold = goldPool.map((tile) => {
      const farFromPrev = distanceFromTargets(tile, previousSafeTiles)
      const spreadFromChosen =
        chosenTiles.length > 0 ? distanceFromTargets(tile, chosenTiles) : 0

      return {
        tile,
        score: farFromPrev + spreadFromChosen * 0.75,
      }
    })
    const pickedGoldTile = pickTopScoredTile(scoredGold)

    gems.push(createGem({ id: gemId, tile: pickedGoldTile, kind: "gold" }))
    gemId += 1
  }

  return { gems, nextGemId: gemId }
}

export function buildFloorIsLavaAwards(
  sessionState: FloorIsLavaSession,
  players: readonly MinigamePlayer[],
): MinigameAward[] {
  const awards: MinigameAward[] = []
  let maxHeatsSurvived = 0
  let maxRoundedSurvival = 0
  let maxCloseCalls = 0
  let maxRoundedDistance = 0
  let maxGemPoints = 0

  for (const player of players) {
    const avatar = getAvatar(sessionState, player.clientId)
    const heatsSurvived = avatar?.heatsSurvived ?? 0
    const survival = roundTenth(avatar?.totalSurvivalSec ?? 0)
    const closeCalls = avatar?.closeCalls ?? 0
    const distance = roundTenth(avatar?.distanceRun ?? 0)
    const gemPoints = avatar?.gemPoints ?? 0

    if (heatsSurvived > maxHeatsSurvived) {
      maxHeatsSurvived = heatsSurvived
    }

    if (survival > maxRoundedSurvival) {
      maxRoundedSurvival = survival
    }

    if (closeCalls > maxCloseCalls) {
      maxCloseCalls = closeCalls
    }

    if (distance > maxRoundedDistance) {
      maxRoundedDistance = distance
    }

    if (gemPoints > maxGemPoints) {
      maxGemPoints = gemPoints
    }
  }

  if (maxHeatsSurvived > 0) {
    const label =
      maxHeatsSurvived >= TOTAL_HEATS
        ? `Survived ${TOTAL_HEATS}/${TOTAL_HEATS}!`
        : `Survived ${maxHeatsSurvived}/${TOTAL_HEATS}`
    const survivorWinners = players
      .filter(
        (player) =>
          (getAvatar(sessionState, player.clientId)?.heatsSurvived ?? 0) ===
          maxHeatsSurvived,
      )
      .map((player) => toAwardWinner(player, label))

    if (survivorWinners.length > 0) {
      awards.push({
        id: "lava-survivor",
        title: "Lava Survivor",
        subtitle: "Outlasted the crumbling stone tiles",
        icon: "/images/floor-is-lava/lava-survivor.png",
        winners: survivorWinners,
      })
    }
  } else if (players.length > 0) {
    const label = `${maxRoundedSurvival.toFixed(1)}s`
    const survivorWinners = players
      .filter(
        (player) =>
          roundTenth(
            getAvatar(sessionState, player.clientId)?.totalSurvivalSec ?? 0,
          ) === maxRoundedSurvival,
      )
      .map((player) => toAwardWinner(player, label))

    if (survivorWinners.length > 0) {
      awards.push({
        id: "lava-survivor",
        title: "Lava Survivor",
        subtitle: "Longest total time standing above the lava",
        icon: "/images/floor-is-lava/lava-survivor.png",
        winners: survivorWinners,
      })
    }
  }

  if (maxCloseCalls > 0) {
    const label = maxCloseCalls === 1 ? "1 escape" : `${maxCloseCalls} escapes`
    const closeCallWinners = players
      .filter(
        (player) =>
          (getAvatar(sessionState, player.clientId)?.closeCalls ?? 0) ===
          maxCloseCalls,
      )
      .map((player) => toAwardWinner(player, label))

    if (closeCallWinners.length > 0) {
      awards.push({
        id: "close-call",
        title: "Close Call",
        subtitle: "Most last-second dashes off crumbling tiles",
        icon: "/images/floor-is-lava/close-call.png",
        winners: closeCallWinners,
      })
    }
  }

  if (maxRoundedDistance > 0) {
    const label = `${maxRoundedDistance.toFixed(1)} tiles`
    const runnerWinners = players
      .filter(
        (player) =>
          roundTenth(
            getAvatar(sessionState, player.clientId)?.distanceRun ?? 0,
          ) === maxRoundedDistance,
      )
      .map((player) => toAwardWinner(player, label))

    if (runnerWinners.length > 0) {
      awards.push({
        id: "marathon-runner",
        title: "Marathon Runner",
        subtitle: "Most arena ground covered across all rounds",
        icon: "/images/floor-is-lava/marathon-runner.png",
        winners: runnerWinners,
      })
    }
  }

  if (maxGemPoints > 0) {
    const label = maxGemPoints === 1 ? "1 gem pt" : `${maxGemPoints} gem pts`
    const gemWinners = players
      .filter(
        (player) =>
          (getAvatar(sessionState, player.clientId)?.gemPoints ?? 0) ===
          maxGemPoints,
      )
      .map((player) => toAwardWinner(player, label))

    if (gemWinners.length > 0) {
      awards.push({
        id: "gem-hunter",
        title: "Gem Hunter",
        subtitle: "Most magma gem points snatched across all rounds",
        icon: "/images/floor-is-lava/gem-hunter.png",
        winners: gemWinners,
      })
    }
  }

  return awards
}

const stopHeatTimer = (state: FloorIsLavaSession): void => {
  if (state.stopHeatTimer !== null) {
    const cancel = state.stopHeatTimer

    state.stopHeatTimer = null
    cancel()
  }
}

const stopPhaseTimeout = (state: FloorIsLavaSession): void => {
  if (state.stopPhaseTimeout !== null) {
    const cancel = state.stopPhaseTimeout

    state.stopPhaseTimeout = null
    cancel()
  }
}

const stopAllTimers = (state: FloorIsLavaSession): void => {
  if (state.stopLoop !== null) {
    const cancel = state.stopLoop

    state.stopLoop = null
    cancel()
  }

  stopHeatTimer(state)
  stopPhaseTimeout(state)
}

const buildFrame = (state: FloorIsLavaSession): FloorIsLavaFrame => {
  const avatars: Record<string, FloorIsLavaFrameAvatar> = {}

  for (const [clientId, avatar] of Object.entries(state.avatars)) {
    let stumbleProgress: number | null = null

    if (
      !avatar.alive &&
      avatar.stumbleUntilSec !== null &&
      state.sessionElapsedSec < avatar.stumbleUntilSec
    ) {
      const remaining = avatar.stumbleUntilSec - state.sessionElapsedSec

      stumbleProgress = clamp(1 - remaining / STUMBLE_DURATION_SEC, 0, 1)
    }

    avatars[clientId] = {
      x: avatar.x,
      y: avatar.y,
      facing: avatar.facing,
      moving: avatar.moving,
      alive: avatar.alive,
      stumbleProgress,
      eliminatedWave: avatar.eliminatedWave,
      heatsSurvived: avatar.heatsSurvived,
      gemPoints: avatar.gemPoints,
    }
  }

  return {
    heatNumber: state.heatNumber,
    totalHeats: TOTAL_HEATS,
    mapId: state.mapId,
    mapName: state.mapName,
    difficulty: state.difficulty,
    barriers: [...state.barriers],
    phase: state.phase,
    wave: state.wave,
    phaseTimeLeft: state.phaseTimeLeft,
    phaseDuration: state.phaseDuration,
    timeLeft: state.heatTimeLeft,
    warningTiles: [...state.warningTiles],
    lavaTiles: [...state.lavaTiles],
    gems: state.gems.map((gem) => ({ ...gem })),
    avatars,
  }
}

const nextEventId = (state: FloorIsLavaSession): number => {
  const id = state.nextEventSeq

  state.nextEventSeq += 1

  return id
}

const moveAlivePlayers = (
  ctx: MinigameServerContext<FloorIsLavaSession>,
  dtSec: number,
): void => {
  const { sessionState } = ctx

  for (const player of ctx.players) {
    const avatar = ensureAvatar(sessionState, player.clientId)

    if (!avatar.alive) {
      avatar.moving = false

      continue
    }

    if (avatar.dx < -FACING_DEADZONE) {
      avatar.facing = -1
    } else if (avatar.dx > FACING_DEADZONE) {
      avatar.facing = 1
    }

    const prevX = avatar.x
    const prevY = avatar.y
    const nextPos = resolveArenaCollision(
      {
        x: prevX + avatar.dx * PLAYER_SPEED * dtSec,
        y: prevY + avatar.dy * PLAYER_SPEED * dtSec,
      },
      sessionState.barriers,
    )
    const movedDist = Math.hypot(nextPos.x - prevX, nextPos.y - prevY)

    avatar.x = nextPos.x
    avatar.y = nextPos.y
    avatar.distanceRun += movedDist
    avatar.moving = Math.hypot(avatar.dx, avatar.dy) >= MOVE_DEADZONE
  }
}

const collectWaveGems = (
  ctx: MinigameServerContext<FloorIsLavaSession>,
): void => {
  const { sessionState } = ctx

  if (
    sessionState.gems.length === 0 ||
    (sessionState.phase !== "scramble" &&
      sessionState.phase !== "warning" &&
      sessionState.phase !== "drop")
  ) {
    return
  }

  const remainingGems: FloorIsLavaGem[] = []

  for (const gem of sessionState.gems) {
    let winnerPlayer: MinigamePlayer | null = null
    let winnerAvatar: FloorIsLavaAvatarState | null = null
    let closestDist = GEM_PICKUP_RADIUS

    for (const player of ctx.players) {
      const avatar = getAvatar(sessionState, player.clientId)

      if (avatar === undefined || !avatar.alive) {
        continue
      }

      const dist = Math.hypot(avatar.x - gem.x, avatar.y - gem.y)

      if (
        dist <= GEM_PICKUP_RADIUS &&
        (winnerPlayer === null || dist < closestDist)
      ) {
        winnerPlayer = player
        winnerAvatar = avatar
        closestDist = dist
      }
    }

    if (winnerPlayer !== null && winnerAvatar !== null) {
      winnerAvatar.gemPoints += gem.value
      ctx.emitToAll("gemPickup", {
        id: nextEventId(sessionState),
        gemId: gem.id,
        kind: gem.kind,
        value: gem.value,
        clientId: winnerPlayer.clientId,
        username: winnerPlayer.username,
        x: gem.x,
        y: gem.y,
      })
    } else {
      remainingGems.push(gem)
    }
  }

  sessionState.gems = remainingGems
}

const updateCloseCallFlags = (
  ctx: MinigameServerContext<FloorIsLavaSession>,
  warningSet: ReadonlySet<number>,
): void => {
  const { sessionState } = ctx
  const closeCallWindow =
    DIFFICULTY_CONFIGS[sessionState.difficultyPreset].closeCallWindowSec

  for (const player of ctx.players) {
    const avatar = getAvatar(sessionState, player.clientId)

    if (avatar === undefined || !avatar.alive) {
      continue
    }

    const onWarning = warningSet.has(tileIndexOf(avatar.x, avatar.y))

    if (onWarning) {
      avatar.wasOnWarningTile = true
      avatar.pendingCloseCallWave = null
    } else if (avatar.wasOnWarningTile) {
      avatar.wasOnWarningTile = false

      if (sessionState.phaseTimeLeft < closeCallWindow) {
        avatar.pendingCloseCallWave = sessionState.wave
      }
    }
  }
}

const eliminatePlayer = (
  ctx: MinigameServerContext<FloorIsLavaSession>,
  player: MinigamePlayer,
  avatar: FloorIsLavaAvatarState,
): void => {
  const { sessionState } = ctx

  avatar.alive = false
  avatar.eliminatedWave = sessionState.wave
  avatar.totalSurvivalSec += sessionState.heatElapsedSec
  avatar.stumbleUntilSec = sessionState.sessionElapsedSec + STUMBLE_DURATION_SEC
  avatar.dx = 0
  avatar.dy = 0
  avatar.moving = false
  avatar.wasOnWarningTile = false
  avatar.pendingCloseCallWave = null

  ctx.emitToAll("splash", {
    id: nextEventId(sessionState),
    clientId: player.clientId,
    username: player.username,
    x: avatar.x,
    y: avatar.y,
  })
}

const checkLavaAndCloseCalls = (
  ctx: MinigameServerContext<FloorIsLavaSession>,
  confirmCloseCalls: boolean,
): number => {
  const { sessionState } = ctx
  const lavaSet = new Set(sessionState.lavaTiles)
  const barrierSet = new Set(sessionState.barriers)
  let aliveCount = 0

  for (const player of ctx.players) {
    const avatar = getAvatar(sessionState, player.clientId)

    if (avatar === undefined || !avatar.alive) {
      continue
    }

    const inLava = isFootInLava({
      x: avatar.x,
      y: avatar.y,
      lavaTiles: lavaSet,
      barriers: barrierSet,
      graceMargin:
        DIFFICULTY_CONFIGS[sessionState.difficultyPreset].lavaGraceMargin,
    })

    if (inLava) {
      eliminatePlayer(ctx, player, avatar)

      continue
    }

    aliveCount += 1

    if (
      confirmCloseCalls &&
      avatar.pendingCloseCallWave === sessionState.wave
    ) {
      avatar.closeCalls += 1
      avatar.pendingCloseCallWave = null
      ctx.emitToAll("closeCall", {
        id: nextEventId(sessionState),
        clientId: player.clientId,
        username: player.username,
        x: avatar.x,
        y: avatar.y,
      })
    }
  }

  return aliveCount
}

const resetWaveFlags = (state: FloorIsLavaSession): void => {
  for (const avatar of Object.values(state.avatars)) {
    avatar.wasOnWarningTile = false
    avatar.pendingCloseCallWave = null
  }
}

const buildScoreLabel = (options: {
  heatsSurvived: number
  totalSurvivalSec: number
  gemPoints: number
}): string => {
  const { heatsSurvived, totalSurvivalSec, gemPoints } = options
  let baseLabel = `${roundTenth(totalSurvivalSec).toFixed(1)}s`

  if (heatsSurvived >= TOTAL_HEATS) {
    baseLabel = `Survived ${TOTAL_HEATS}/${TOTAL_HEATS}!`
  } else if (heatsSurvived > 0) {
    baseLabel = `Survived ${heatsSurvived}/${TOTAL_HEATS}`
  }

  if (gemPoints > 0) {
    const suffix = gemPoints === 1 ? "pt" : "pts"

    return `${baseLabel} · ${gemPoints} ${suffix}`
  }

  return baseLabel
}

const finishRound = (ctx: MinigameServerContext<FloorIsLavaSession>): void => {
  const { sessionState, players } = ctx

  if (sessionState.roundFinished) {
    return
  }

  sessionState.roundFinished = true
  stopAllTimers(sessionState)

  const ranked = players
    .map((player) => {
      const avatar = getAvatar(sessionState, player.clientId)
      const heatsSurvived = avatar?.heatsSurvived ?? 0
      const gemPoints = avatar?.gemPoints ?? 0
      const totalSurvivalSec = avatar?.totalSurvivalSec ?? 0
      const score =
        heatsSurvived * 1_000_000 +
        gemPoints * 1_000 +
        Math.round(totalSurvivalSec * 10)

      return {
        player,
        score,
        scoreLabel: buildScoreLabel({
          heatsSurvived,
          totalSurvivalSec,
          gemPoints,
        }),
      }
    })
    .sort((left, right) => right.score - left.score)

  const leaderboard: MinigameLeaderboardEntry[] = []
  let previousRank = 1

  for (const [index, entry] of ranked.entries()) {
    const previous = index > 0 ? ranked[index - 1] : undefined
    const rank =
      previous && previous.score === entry.score ? previousRank : index + 1

    previousRank = rank
    leaderboard.push({
      playerId: entry.player.id,
      clientId: entry.player.clientId,
      username: entry.player.username,
      score: entry.score,
      scoreLabel: entry.scoreLabel,
      rank,
    })
  }

  const playerStats: Record<string, Record<string, string | number>> = {}

  for (const player of players) {
    const avatar = getAvatar(sessionState, player.clientId)

    playerStats[player.clientId] = {
      heatsSurvived: avatar?.heatsSurvived ?? 0,
      survivalSec: roundTenth(avatar?.totalSurvivalSec ?? 0),
      closeCalls: avatar?.closeCalls ?? 0,
      gemPoints: avatar?.gemPoints ?? 0,
      distanceTiles: roundTenth(avatar?.distanceRun ?? 0),
    }
  }

  ctx.endRound({
    summaryTitle: "Floor Is Lava Results",
    leaderboard,
    awards: buildFloorIsLavaAwards(sessionState, players),
    playerStats,
  })
}

const beginNextHeat = (
  ctx: MinigameServerContext<FloorIsLavaSession>,
): void => {
  const { sessionState } = ctx

  if (sessionState.roundFinished) {
    return
  }

  sessionState.stopPhaseTimeout = null
  sessionState.heatTimeExpired = false
  sessionState.heatResolved = false
  sessionState.heatEnding = false
  sessionState.phase = "countdown"
  sessionState.wave = 1
  sessionState.phaseDuration = COUNTDOWN_DURATION_SEC
  sessionState.phaseElapsedSec = 0
  sessionState.phaseTimeLeft = COUNTDOWN_DURATION_SEC
  sessionState.heatElapsedSec = 0
  sessionState.heatTimeLeft = HEAT_DURATION_SEC
  sessionState.lastTimerSec = HEAT_DURATION_SEC
  sessionState.warningTiles = []
  sessionState.lavaTiles = []
  sessionState.lastSafeTiles = []
  sessionState.gems = []

  for (const player of ctx.players) {
    const avatar = ensureAvatar(sessionState, player.clientId)
    const spawn = pickOpenTileSpawn(sessionState.barriers)

    avatar.x = spawn.x
    avatar.y = spawn.y
    avatar.dx = 0
    avatar.dy = 0
    avatar.moving = false
    avatar.alive = true
    avatar.stumbleUntilSec = null
    avatar.eliminatedWave = null
    avatar.wasOnWarningTile = false
    avatar.pendingCloseCallWave = null
  }

  ctx.emitToAll("frame", buildFrame(sessionState))
  ctx.emitToAll("timer", { timeLeft: HEAT_DURATION_SEC })
}

const completeHeat = (
  ctx: MinigameServerContext<FloorIsLavaSession>,
  endedByTimer: boolean,
): void => {
  const { sessionState } = ctx

  if (sessionState.roundFinished || sessionState.heatResolved) {
    return
  }

  sessionState.heatResolved = true
  stopHeatTimer(sessionState)
  stopPhaseTimeout(sessionState)

  const survivalToAdd = endedByTimer
    ? HEAT_DURATION_SEC
    : sessionState.heatElapsedSec
  let anyAlive = false

  for (const player of ctx.players) {
    const avatar = getAvatar(sessionState, player.clientId)

    if (avatar?.alive) {
      anyAlive = true
      avatar.heatsSurvived += 1
      avatar.totalSurvivalSec += survivalToAdd
      avatar.dx = 0
      avatar.dy = 0
      avatar.moving = false
    }
  }

  if (sessionState.heatNumber < TOTAL_HEATS) {
    const nextHeat = getNextHeatNumber(sessionState.heatNumber)
    const nextDifficulty = getHeatDifficulty(nextHeat)
    const nextMap = pickNextMap(
      getDeckForDifficulty(sessionState, nextDifficulty),
      nextDifficulty,
    )

    sessionState.heatNumber = nextHeat
    sessionState.mapId = nextMap.id
    sessionState.mapName = nextMap.name
    sessionState.difficulty = nextMap.difficulty
    sessionState.barriers = [...nextMap.barriers]
    sessionState.phase = "transition"
    sessionState.phaseDuration = TRANSITION_DURATION_SEC
    sessionState.phaseElapsedSec = 0
    sessionState.phaseTimeLeft = TRANSITION_DURATION_SEC
    sessionState.heatTimeLeft = HEAT_DURATION_SEC
    sessionState.lastTimerSec = HEAT_DURATION_SEC
    sessionState.warningTiles = []
    sessionState.lavaTiles = []
    sessionState.lastSafeTiles = []
    sessionState.gems = []
    sessionState.heatTimeExpired = false
    resetWaveFlags(sessionState)
    ctx.emitToAll("frame", buildFrame(sessionState))

    sessionState.stopPhaseTimeout = ctx.setTimeout(
      TRANSITION_DURATION_SEC * 1000,
      () => {
        beginNextHeat(ctx)
      },
    )

    return
  }

  const finaleMs = anyAlive ? CELEBRATE_BEAT_MS : ALL_ELIMINATED_FINALE_MS

  sessionState.phase = "celebrate"
  sessionState.phaseDuration = finaleMs / 1000
  sessionState.phaseElapsedSec = 0
  sessionState.phaseTimeLeft = finaleMs / 1000
  sessionState.warningTiles = []
  sessionState.lavaTiles = []
  sessionState.lastSafeTiles = []
  sessionState.gems = []
  resetWaveFlags(sessionState)
  ctx.emitToAll("frame", buildFrame(sessionState))

  sessionState.stopPhaseTimeout = ctx.setTimeout(finaleMs, () => {
    finishRound(ctx)
  })
}

const startHeatTimer = (
  ctx: MinigameServerContext<FloorIsLavaSession>,
): void => {
  const { sessionState } = ctx

  stopHeatTimer(sessionState)
  sessionState.stopHeatTimer = ctx.setTimer(
    HEAT_DURATION_SEC,
    () => {
      if (
        sessionState.roundFinished ||
        sessionState.heatResolved ||
        sessionState.heatEnding
      ) {
        return
      }

      sessionState.heatTimeExpired = true
      sessionState.heatTimeLeft = 0
      sessionState.lastTimerSec = 0
      stopHeatTimer(sessionState)
      ctx.emitToAll("timer", { timeLeft: 0 })

      if (sessionState.phase === "warning" || sessionState.phase === "drop") {
        ctx.emitToAll("frame", buildFrame(sessionState))

        return
      }

      completeHeat(ctx, true)
    },
    (remainingSec) => {
      if (sessionState.roundFinished || sessionState.heatEnding) {
        return
      }

      const clampedRemaining = Math.max(0, remainingSec)

      sessionState.lastTimerSec = clampedRemaining
      ctx.emitToAll("timer", { timeLeft: clampedRemaining })
    },
  )
}

const advanceActivePhase = (
  ctx: MinigameServerContext<FloorIsLavaSession>,
): void => {
  const { sessionState } = ctx

  if (sessionState.phase === "scramble") {
    if (sessionState.phaseTimeLeft > PHASE_EPSILON_SEC) {
      return
    }

    const warningDuration = getWarningDurationSec(
      sessionState.difficulty,
      sessionState.difficultyPreset,
    )

    sessionState.phase = "warning"
    sessionState.phaseDuration = warningDuration
    sessionState.phaseElapsedSec = 0
    sessionState.phaseTimeLeft = warningDuration
    const previousSafeTiles = sessionState.lastSafeTiles
    const warningTiles = selectWarningTiles({
      barriers: sessionState.barriers,
      wave: sessionState.wave,
      difficulty: sessionState.difficulty,
      difficultyPreset: sessionState.difficultyPreset,
      previousSafeTiles,
    })
    const warningSet = new Set(warningTiles)
    const occupiedTiles = new Set<number>()

    for (const player of ctx.players) {
      const avatar = getAvatar(sessionState, player.clientId)

      if (avatar?.alive) {
        occupiedTiles.add(tileIndexOf(avatar.x, avatar.y))
      }
    }

    const existingGemTiles = new Set<number>(
      sessionState.gems.map((gem) => gem.tile),
    )
    const spawned = spawnWaveGems({
      barriers: sessionState.barriers,
      warningTiles,
      previousSafeTiles,
      occupiedTiles,
      existingGemTiles,
      playerCount: ctx.players.length,
      nextGemId: sessionState.nextGemId,
    })

    sessionState.warningTiles = warningTiles
    sessionState.lastSafeTiles = getOpenTiles(sessionState.barriers).filter(
      (tile) => !warningSet.has(tile),
    )
    sessionState.gems = [...sessionState.gems, ...spawned.gems]
    sessionState.nextGemId = spawned.nextGemId
    resetWaveFlags(sessionState)

    for (const player of ctx.players) {
      const avatar = getAvatar(sessionState, player.clientId)

      if (avatar?.alive) {
        avatar.wasOnWarningTile = warningSet.has(
          tileIndexOf(avatar.x, avatar.y),
        )
      }
    }

    return
  }

  if (sessionState.phase === "warning") {
    updateCloseCallFlags(ctx, new Set(sessionState.warningTiles))

    if (sessionState.phaseTimeLeft > PHASE_EPSILON_SEC) {
      return
    }

    sessionState.lavaTiles = [...sessionState.warningTiles]
    sessionState.warningTiles = []
    sessionState.phase = "drop"
    sessionState.phaseDuration = DROP_DURATION_SEC
    sessionState.phaseElapsedSec = 0
    sessionState.phaseTimeLeft = DROP_DURATION_SEC

    const dropLavaSet = new Set(sessionState.lavaTiles)
    const survivingGems: FloorIsLavaGem[] = []

    for (const gem of sessionState.gems) {
      if (dropLavaSet.has(gem.tile)) {
        ctx.emitToAll("gemBurn", {
          id: nextEventId(sessionState),
          gemId: gem.id,
          kind: gem.kind,
          x: gem.x,
          y: gem.y,
        })
      } else {
        survivingGems.push(gem)
      }
    }

    sessionState.gems = survivingGems

    const aliveCount = checkLavaAndCloseCalls(ctx, true)

    resetWaveFlags(sessionState)

    if (
      ctx.players.length > 0 &&
      aliveCount === 0 &&
      !sessionState.heatEnding
    ) {
      sessionState.heatEnding = true
      stopHeatTimer(sessionState)
      sessionState.stopPhaseTimeout = ctx.setTimeout(
        ALL_ELIMINATED_BEAT_MS,
        () => {
          completeHeat(ctx, false)
        },
      )
    }

    return
  }

  if (sessionState.phase === "drop") {
    const aliveCount = checkLavaAndCloseCalls(ctx, false)

    if (
      ctx.players.length > 0 &&
      aliveCount === 0 &&
      !sessionState.heatEnding
    ) {
      sessionState.heatEnding = true
      stopHeatTimer(sessionState)
      sessionState.stopPhaseTimeout = ctx.setTimeout(
        ALL_ELIMINATED_BEAT_MS,
        () => {
          completeHeat(ctx, false)
        },
      )

      return
    }

    if (sessionState.phaseTimeLeft > PHASE_EPSILON_SEC) {
      return
    }

    if (sessionState.heatTimeExpired) {
      completeHeat(ctx, true)

      return
    }

    sessionState.lavaTiles = []
    sessionState.warningTiles = []
    sessionState.wave += 1
    sessionState.phase = "scramble"
    sessionState.phaseDuration = SCRAMBLE_DURATION_SEC
    sessionState.phaseElapsedSec = 0
    sessionState.phaseTimeLeft = SCRAMBLE_DURATION_SEC
    resetWaveFlags(sessionState)
  }
}

const tickGame = (
  ctx: MinigameServerContext<FloorIsLavaSession>,
  rawDtSec: number,
): void => {
  const { sessionState } = ctx

  if (sessionState.roundFinished) {
    return
  }

  const dtSec = clamp(
    Number.isFinite(rawDtSec) ? rawDtSec : 0,
    0,
    MAX_TICK_DT_SEC,
  )

  sessionState.sessionElapsedSec += dtSec

  if (
    sessionState.phase === "transition" ||
    sessionState.phase === "celebrate"
  ) {
    sessionState.phaseElapsedSec += dtSec
    sessionState.phaseTimeLeft = Math.max(
      0,
      sessionState.phaseDuration - sessionState.phaseElapsedSec,
    )
    ctx.emitToAll("frame", buildFrame(sessionState))

    return
  }

  if (sessionState.phase === "countdown") {
    sessionState.phaseElapsedSec += dtSec
    sessionState.phaseTimeLeft = Math.max(
      0,
      sessionState.phaseDuration - sessionState.phaseElapsedSec,
    )
    sessionState.heatElapsedSec = 0
    sessionState.heatTimeLeft = HEAT_DURATION_SEC

    for (const avatar of Object.values(sessionState.avatars)) {
      avatar.moving = false
    }

    if (sessionState.phaseTimeLeft <= PHASE_EPSILON_SEC) {
      sessionState.phase = "scramble"
      sessionState.phaseDuration = SCRAMBLE_DURATION_SEC
      sessionState.phaseElapsedSec = 0
      sessionState.phaseTimeLeft = SCRAMBLE_DURATION_SEC
      sessionState.heatElapsedSec = 0
      sessionState.heatTimeLeft = HEAT_DURATION_SEC
      sessionState.lastTimerSec = HEAT_DURATION_SEC
      startHeatTimer(ctx)
    }

    ctx.emitToAll("frame", buildFrame(sessionState))

    return
  }

  if (!sessionState.heatEnding) {
    sessionState.heatElapsedSec = Math.min(
      HEAT_DURATION_SEC,
      sessionState.heatElapsedSec + dtSec,
    )
    sessionState.heatTimeLeft = sessionState.heatTimeExpired
      ? 0
      : Math.max(0, HEAT_DURATION_SEC - sessionState.heatElapsedSec)
    sessionState.phaseElapsedSec += dtSec
    sessionState.phaseTimeLeft = Math.max(
      0,
      sessionState.phaseDuration - sessionState.phaseElapsedSec,
    )
    moveAlivePlayers(ctx, dtSec)
    collectWaveGems(ctx)
    advanceActivePhase(ctx)
  }

  ctx.emitToAll("frame", buildFrame(sessionState))
}

export const floorIsLavaServerPlugin: MinigameServerPlugin<FloorIsLavaSession> =
  {
    manifest: floorIsLavaManifest,
    createSessionState: () => ({
      usedStandardIds: [],
      usedSpicyIds: [],
      usedInfernoIds: [],
      heatNumber: 1,
      mapId: ARENA_PRESETS[0].id,
      mapName: ARENA_PRESETS[0].name,
      difficulty: ARENA_PRESETS[0].difficulty,
      difficultyPreset: "normal",
      barriers: [...ARENA_PRESETS[0].barriers],
      phase: "countdown",
      wave: 1,
      phaseElapsedSec: 0,
      phaseDuration: COUNTDOWN_DURATION_SEC,
      phaseTimeLeft: COUNTDOWN_DURATION_SEC,
      heatElapsedSec: 0,
      heatTimeLeft: HEAT_DURATION_SEC,
      lastTimerSec: HEAT_DURATION_SEC,
      sessionElapsedSec: 0,
      warningTiles: [],
      lavaTiles: [],
      lastSafeTiles: [],
      gems: [],
      nextGemId: 1,
      avatars: {},
      heatTimeExpired: false,
      heatEnding: false,
      heatResolved: false,
      roundFinished: false,
      nextEventSeq: 1,
      stopLoop: null,
      stopHeatTimer: null,
      stopPhaseTimeout: null,
    }),
    onRoundStart: (ctx) => {
      const { sessionState } = ctx

      stopAllTimers(sessionState)

      const firstMap = pickNextMap(sessionState.usedStandardIds, "standard")

      sessionState.heatNumber = 1
      sessionState.mapId = firstMap.id
      sessionState.mapName = firstMap.name
      sessionState.difficulty = firstMap.difficulty
      sessionState.difficultyPreset = resolveDifficultyPreset(ctx.settings)
      sessionState.barriers = [...firstMap.barriers]
      sessionState.phase = "countdown"
      sessionState.wave = 1
      sessionState.phaseElapsedSec = 0
      sessionState.phaseDuration = COUNTDOWN_DURATION_SEC
      sessionState.phaseTimeLeft = COUNTDOWN_DURATION_SEC
      sessionState.heatElapsedSec = 0
      sessionState.heatTimeLeft = HEAT_DURATION_SEC
      sessionState.lastTimerSec = HEAT_DURATION_SEC
      sessionState.sessionElapsedSec = 0
      sessionState.warningTiles = []
      sessionState.lavaTiles = []
      sessionState.lastSafeTiles = []
      sessionState.gems = []
      sessionState.nextGemId = 1
      sessionState.avatars = {}
      sessionState.heatTimeExpired = false
      sessionState.heatEnding = false
      sessionState.heatResolved = false
      sessionState.roundFinished = false
      sessionState.nextEventSeq = 1

      for (const player of ctx.players) {
        sessionState.avatars[player.clientId] = createFreshAvatar(
          sessionState.barriers,
        )
      }

      ctx.emitToAll("frame", buildFrame(sessionState))
      ctx.emitToAll("timer", { timeLeft: HEAT_DURATION_SEC })

      sessionState.stopLoop = ctx.startLoop(SERVER_HZ, (dtSec) => {
        tickGame(ctx, dtSec)
      })
    },
    onRoundEnd: (ctx) => {
      ctx.sessionState.roundFinished = true
      stopAllTimers(ctx.sessionState)
    },
    onPlayerAction: (ctx, player, action) => {
      const { sessionState } = ctx

      if (sessionState.roundFinished) {
        return
      }

      const avatar = getAvatar(sessionState, player.clientId)

      if (avatar === undefined) {
        return
      }

      if (action.type === "move") {
        if (
          !avatar.alive ||
          sessionState.phase === "transition" ||
          sessionState.phase === "celebrate"
        ) {
          avatar.dx = 0
          avatar.dy = 0
          avatar.moving = false

          return
        }

        const { dx, dy } = clampMoveVector(action.payload)

        avatar.dx = dx
        avatar.dy = dy

        return
      }

      if (action.type === "cheer") {
        if (avatar.alive) {
          return
        }

        if (
          sessionState.sessionElapsedSec - avatar.lastCheerSec <
          CHEER_COOLDOWN_SEC
        ) {
          return
        }

        avatar.lastCheerSec = sessionState.sessionElapsedSec
        ctx.emitToHost("cheer", {
          id: nextEventId(sessionState),
          clientId: player.clientId,
          username: player.username,
          emoji: parseCheerText(action.payload),
        })
      }
    },
    onPlayerJoin: (ctx, player) => {
      ensureAvatar(ctx.sessionState, player.clientId)
      ctx.emitToPlayer(player.id, "frame", buildFrame(ctx.sessionState))
      ctx.emitToPlayer(player.id, "timer", {
        timeLeft: ctx.sessionState.lastTimerSec,
      })
    },
    onPlayerLeave: (ctx, player) => {
      const avatar = getAvatar(ctx.sessionState, player.clientId)

      if (avatar !== undefined) {
        avatar.dx = 0
        avatar.dy = 0
        avatar.moving = false
      }
    },
    onPlayerReconnect: (ctx, player) => {
      ctx.emitToPlayer(player.id, "frame", buildFrame(ctx.sessionState))
      ctx.emitToPlayer(player.id, "timer", {
        timeLeft: ctx.sessionState.lastTimerSec,
      })
    },
    onHostReconnect: (ctx) => {
      ctx.emitToHost("frame", buildFrame(ctx.sessionState))
      ctx.emitToHost("timer", { timeLeft: ctx.sessionState.lastTimerSec })
    },
  }

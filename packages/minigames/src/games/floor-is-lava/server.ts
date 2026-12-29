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

export const HEAT_DURATION_SEC = 20

export const HEATS_PER_ROUND = 2

export const MAX_CAMPAIGN_TIER = 6

export const COUNTDOWN_DURATION_SEC = 3.0

export const SCRAMBLE_DURATION_SEC = 0.6

export const STANDARD_WARNING_SEC = 2.85

export const SPICY_WARNING_SEC = 2.55

export const INFERNO_WARNING_SEC = 2.35

export const DROP_DURATION_SEC = 0.8

export const TRANSITION_DURATION_SEC = 1.6

export const ALL_ELIMINATED_BEAT_MS = 1150

export const ALL_ELIMINATED_FINALE_MS = 2200

export const CELEBRATE_BEAT_MS = 2500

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
const RECENT_MAP_HISTORY_LIMIT = 2
const ALLOWED_CHEERS = ["GO!", "NICE!", "RUN!", "WOO!"] as const
const ALLOWED_CHEER_SET = new Set<string>(ALLOWED_CHEERS)
const ORTHO_DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const

export type MapDifficulty = "standard" | "spicy" | "inferno"

export type CampaignTier = 1 | 2 | 3 | 4 | 5 | 6

export interface CampaignTierConfig {
  tier: CampaignTier
  label: string
  difficulty: MapDifficulty
  warningSec: number
  dangerRatios: readonly [number, number, number, number]
}

export const CAMPAIGN_TIERS: Readonly<
  Record<CampaignTier, CampaignTierConfig>
> = {
  1: {
    tier: 1,
    label: "Standard Warmup",
    difficulty: "standard",
    warningSec: STANDARD_WARNING_SEC,
    dangerRatios: [0.44, 0.56, 0.66, 0.74],
  },
  2: {
    tier: 2,
    label: "Standard+",
    difficulty: "standard",
    warningSec: 2.7,
    dangerRatios: [0.48, 0.6, 0.7, 0.78],
  },
  3: {
    tier: 3,
    label: "Spicy",
    difficulty: "spicy",
    warningSec: SPICY_WARNING_SEC,
    dangerRatios: [0.52, 0.64, 0.74, 0.8],
  },
  4: {
    tier: 4,
    label: "Spicy+",
    difficulty: "spicy",
    warningSec: 2.45,
    dangerRatios: [0.54, 0.66, 0.75, 0.81],
  },
  5: {
    tier: 5,
    label: "Inferno",
    difficulty: "inferno",
    warningSec: INFERNO_WARNING_SEC,
    dangerRatios: [0.56, 0.68, 0.77, 0.82],
  },
  6: {
    tier: 6,
    label: "Magma Finale",
    difficulty: "inferno",
    warningSec: 2.25,
    dangerRatios: [0.58, 0.7, 0.78, 0.84],
  },
}

export function resolveCampaignTier(roundNumber: number): CampaignTier {
  if (!Number.isFinite(roundNumber) || roundNumber <= 1) {
    return 1
  }

  const clamped = Math.min(MAX_CAMPAIGN_TIER, Math.floor(roundNumber))

  if (clamped === 2) {
    return 2
  }

  if (clamped === 3) {
    return 3
  }

  if (clamped === 4) {
    return 4
  }

  if (clamped === 5) {
    return 5
  }

  return 6
}

export type DifficultyPreset = "easy" | "normal" | "hard"

export interface DifficultyConfig {
  warningSecOffset: number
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
    warningSecOffset: 0.65,
    dangerRatioOffset: -0.12,
    maxDangerRatio: 0.72,
    minSafeTiles: 7,
    closeCallWindowSec: 1.2,
    lavaGraceMargin: 0.18,
  },
  normal: {
    warningSecOffset: 0,
    dangerRatioOffset: 0,
    maxDangerRatio: 0.85,
    minSafeTiles: MIN_SAFE_TILES,
    closeCallWindowSec: CLOSE_CALL_WINDOW_SEC,
    lavaGraceMargin: LAVA_GRACE_MARGIN,
  },
  hard: {
    warningSecOffset: -0.35,
    dangerRatioOffset: 0.06,
    maxDangerRatio: 0.85,
    minSafeTiles: 4,
    closeCallWindowSec: 0.85,
    lavaGraceMargin: LAVA_GRACE_MARGIN,
  },
}

export const getTierWarningDurationSec = (
  tier: CampaignTier,
  preset: DifficultyPreset = "normal",
): number =>
  Math.max(
    1.5,
    roundTenth(
      (CAMPAIGN_TIERS[tier].warningSec +
        DIFFICULTY_CONFIGS[preset].warningSecOffset) *
        10,
    ) / 10,
  )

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
  roundHeatsSurvived: number
  gemPoints: number
  roundGemPoints: number
}

export interface FloorIsLavaFrame {
  roundNumber: number
  campaignTier: CampaignTier
  tierLabel: string
  heatNumber: 1 | 2
  totalHeats: 2
  totalHeatsCompleted: number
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
  roundHeatsSurvived: number
  totalSurvivalSec: number
  distanceRun: number
  closeCalls: number
  gemPoints: number
  roundGemPoints: number
  wasOnWarningTile: boolean
  pendingCloseCallWave: number | null
  lastCheerSec: number
}

export interface FloorIsLavaSession {
  usedStandardIds: string[]
  usedSpicyIds: string[]
  usedInfernoIds: string[]
  usedEndlessIds: string[]
  recentMapIds: string[]
  lastWavePattern: WarningPattern | null
  roundNumber: number
  campaignTier: CampaignTier
  tierLabel: string
  heatNumber: 1 | 2
  totalHeatsCompleted: number
  roundsCompleted: number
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
  cachedBarriersRef: number[] | null
  cachedWarningRef: number[] | null
  cachedLavaRef: number[] | null
  cachedSolidBarriersRef: number[] | null
  cachedSolidLavaRef: number[] | null
  cachedBarrierSet: Set<number>
  cachedWarningSet: Set<number>
  cachedLavaSet: Set<number>
  cachedSolidTiles: number[]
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

const getDangerRatiosForTier = (tier: CampaignTier): readonly number[] =>
  CAMPAIGN_TIERS[tier].dangerRatios

const tierFromDifficulty = (difficulty: MapDifficulty): CampaignTier => {
  if (difficulty === "inferno") {
    return 5
  }

  if (difficulty === "spicy") {
    return 3
  }

  return 1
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

const getCachedBarrierSet = (state: FloorIsLavaSession): Set<number> => {
  if (state.cachedBarriersRef !== state.barriers) {
    state.cachedBarrierSet = new Set(state.barriers)
    state.cachedBarriersRef = state.barriers
  }

  return state.cachedBarrierSet
}

const getCachedWarningSet = (state: FloorIsLavaSession): Set<number> => {
  if (state.cachedWarningRef !== state.warningTiles) {
    state.cachedWarningSet = new Set(state.warningTiles)
    state.cachedWarningRef = state.warningTiles
  }

  return state.cachedWarningSet
}

const getCachedLavaSet = (state: FloorIsLavaSession): Set<number> => {
  if (state.cachedLavaRef !== state.lavaTiles) {
    state.cachedLavaSet = new Set(state.lavaTiles)
    state.cachedLavaRef = state.lavaTiles
  }

  return state.cachedLavaSet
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

const pickSpacedTile = (
  candidates: readonly number[],
  occupied?: ReadonlyArray<{ x: number; y: number }>,
): number => {
  if (!occupied || occupied.length === 0 || candidates.length <= 1) {
    return candidates[Math.floor(Math.random() * candidates.length)]
  }

  const preferredMinDistSq = 1.5 * 1.5
  const scored: Array<{ tile: number; minDistSq: number }> = []
  const preferred: number[] = []

  for (const tile of candidates) {
    const cx = tileCol(tile) + 0.5
    const cy = tileRow(tile) + 0.5
    let minDistSq = Number.POSITIVE_INFINITY

    for (const pos of occupied) {
      const dx = cx - pos.x
      const dy = cy - pos.y
      const distSq = dx * dx + dy * dy

      if (distSq < minDistSq) {
        minDistSq = distSq
      }
    }

    scored.push({ tile, minDistSq })

    if (minDistSq >= preferredMinDistSq) {
      preferred.push(tile)
    }
  }

  if (preferred.length > 0) {
    return preferred[Math.floor(Math.random() * preferred.length)]
  }

  scored.sort((a, b) => b.minDistSq - a.minDistSq)
  const topCount = Math.max(1, Math.ceil(scored.length * 0.3))

  return scored[Math.floor(Math.random() * topCount)].tile
}

const pickOpenTileSpawn = (
  barriers: readonly number[],
  occupied?: ReadonlyArray<{ x: number; y: number }>,
): { x: number; y: number } => {
  const openTiles = getOpenTiles(barriers)
  const chosenTile = pickSpacedTile(openTiles, occupied)
  const col = tileCol(chosenTile)
  const row = tileRow(chosenTile)
  const jitterX = (Math.random() * 2 - 1) * SPAWN_JITTER
  const jitterY = (Math.random() * 2 - 1) * SPAWN_JITTER

  return resolveArenaCollision(
    { x: col + 0.5 + jitterX, y: row + 0.5 + jitterY },
    barriers,
  )
}

const pickSafeOpenTileSpawn = (
  state: FloorIsLavaSession,
): { x: number; y: number } => {
  const occupied = Object.values(state.avatars).filter((av) => av.alive)

  if (state.lavaTiles.length === 0 && state.warningTiles.length === 0) {
    return pickOpenTileSpawn(state.barriers, occupied)
  }

  const baseHazardSet = new Set<number>([...state.barriers, ...state.lavaTiles])
  const strictHazardSet = new Set<number>([
    ...baseHazardSet,
    ...state.warningTiles,
  ])
  const strictSafeTiles: number[] = []
  const fallbackSafeTiles: number[] = []

  for (let index = 0; index < TILE_COUNT; index += 1) {
    if (!strictHazardSet.has(index)) {
      strictSafeTiles.push(index)
    }

    if (!baseHazardSet.has(index)) {
      fallbackSafeTiles.push(index)
    }
  }

  const safeTiles =
    strictSafeTiles.length > 0 ? strictSafeTiles : fallbackSafeTiles

  if (safeTiles.length === 0) {
    return pickOpenTileSpawn(state.barriers, occupied)
  }

  const chosenTile = pickSpacedTile(safeTiles, occupied)
  const col = tileCol(chosenTile)
  const row = tileRow(chosenTile)
  const jitterX = (Math.random() * 2 - 1) * SPAWN_JITTER
  const jitterY = (Math.random() * 2 - 1) * SPAWN_JITTER

  return resolveArenaCollision(
    { x: col + 0.5 + jitterX, y: row + 0.5 + jitterY },
    getSolidTiles(state),
  )
}

const createFreshAvatar = (
  barriers: readonly number[],
  spawnOverride?: { x: number; y: number },
): FloorIsLavaAvatarState => {
  const spawn = spawnOverride ?? pickOpenTileSpawn(barriers)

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
    roundHeatsSurvived: 0,
    totalSurvivalSec: 0,
    distanceRun: 0,
    closeCalls: 0,
    gemPoints: 0,
    roundGemPoints: 0,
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

  const joinAsSpectator =
    state.heatEnding ||
    state.phase === "transition" ||
    state.phase === "celebrate"
  const created = createFreshAvatar(
    state.barriers,
    joinAsSpectator
      ? { x: GRID_COLS / 2, y: GRID_ROWS / 2 }
      : pickSafeOpenTileSpawn(state),
  )

  if (joinAsSpectator) {
    created.alive = false
    created.eliminatedWave = state.wave
  }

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
      "text" in payload &&
      typeof payload.text === "string" &&
      ALLOWED_CHEER_SET.has(payload.text)
    ) {
      return payload.text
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
  excludeIds: readonly string[] = [],
): ArenaPreset {
  const pool = ARENA_PRESETS.filter(
    (preset) => preset.difficulty === difficulty,
  )

  return pickFromPool(usedIds, pool, excludeIds)
}

const pickFromPool = (
  usedIds: string[],
  pool: readonly ArenaPreset[],
  excludeIds: readonly string[],
): ArenaPreset => {
  const usedSet = new Set(usedIds)
  const excludeSet = new Set(excludeIds)
  let available = pool.filter(
    (preset) => !usedSet.has(preset.id) && !excludeSet.has(preset.id),
  )

  if (available.length === 0) {
    available = pool.filter((preset) => !usedSet.has(preset.id))
  }

  if (available.length === 0) {
    const lastId = usedIds.at(-1)

    usedIds.length = 0
    available = pool.filter(
      (preset) => preset.id !== lastId && !excludeSet.has(preset.id),
    )

    if (available.length === 0) {
      available = pool.filter((preset) => preset.id !== lastId)
    }

    if (available.length === 0) {
      available = [...pool]
    }
  }

  const selected = available[Math.floor(Math.random() * available.length)]

  usedIds.push(selected.id)

  return selected
}

const recordRecentMap = (state: FloorIsLavaSession, mapId: string): void => {
  state.recentMapIds.push(mapId)

  while (state.recentMapIds.length > RECENT_MAP_HISTORY_LIMIT) {
    state.recentMapIds.shift()
  }
}

export function pickNextArenaForRound(state: FloorIsLavaSession): ArenaPreset {
  const selected =
    state.roundNumber > MAX_CAMPAIGN_TIER
      ? pickFromPool(state.usedEndlessIds, ARENA_PRESETS, state.recentMapIds)
      : pickNextMap(
          getDeckForDifficulty(
            state,
            CAMPAIGN_TIERS[state.campaignTier].difficulty,
          ),
          CAMPAIGN_TIERS[state.campaignTier].difficulty,
          state.recentMapIds,
        )

  recordRecentMap(state, selected.id)

  return selected
}

const pickNextWavePattern = (state: FloorIsLavaSession): WarningPattern => {
  if (state.lastWavePattern === null) {
    const initial: WarningPattern = Math.random() < 0.5 ? "islands" : "scatter"

    state.lastWavePattern = initial

    return initial
  }

  const alternate: WarningPattern =
    state.lastWavePattern === "islands" ? "scatter" : "islands"
  const next: WarningPattern =
    state.roundNumber > MAX_CAMPAIGN_TIER || Math.random() < 0.72
      ? alternate
      : state.lastWavePattern

  state.lastWavePattern = next

  return next
}

export function selectWarningTiles(options: {
  barriers: readonly number[]
  wave: number
  difficulty: MapDifficulty
  campaignTier?: CampaignTier
  difficultyPreset?: DifficultyPreset
  previousSafeTiles?: readonly number[]
  pattern?: WarningPattern
}): number[] {
  const {
    barriers,
    wave,
    difficulty,
    campaignTier,
    difficultyPreset,
    previousSafeTiles,
    pattern,
  } = options
  const config = DIFFICULTY_CONFIGS[difficultyPreset ?? "normal"]
  const resolvedTier = campaignTier ?? tierFromDifficulty(difficulty)
  const openTiles = getOpenTiles(barriers)

  if (openTiles.length <= config.minSafeTiles) {
    return []
  }

  const ratios = getDangerRatiosForTier(resolvedTier)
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

  const mode: WarningPattern =
    pattern ?? (Math.random() < 0.5 ? "islands" : "scatter")
  const safePool =
    eligibleSafePool.length >= safeCount ? eligibleSafePool : openTiles

  for (let attempt = 0; attempt < MAX_WAVE_SHUFFLE_RETRIES; attempt += 1) {
    const safeSet =
      mode === "islands"
        ? tryBuildIslandsSafeSet({
            candidatePool: safePool,
            safeCount,
            barrierSet,
          })
        : new Set(shuffleTiles(safePool).slice(0, safeCount))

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
    candidatePool: safePool,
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

const nudgeOntoNearestSafeTile = (options: {
  x: number
  y: number
  lavaTiles: ReadonlySet<number>
  barriers: ReadonlySet<number>
}): { x: number; y: number } => {
  const { x, y, lavaTiles, barriers } = options

  if (!lavaTiles.has(tileIndexOf(x, y))) {
    return { x, y }
  }

  let bestCol = -1
  let bestRow = -1
  let bestDistSq = Number.POSITIVE_INFINITY

  for (let index = 0; index < TILE_COUNT; index += 1) {
    if (barriers.has(index) || lavaTiles.has(index)) {
      continue
    }

    const col = tileCol(index)
    const row = tileRow(index)
    const closestX = clamp(x, col, col + 1)
    const closestY = clamp(y, row, row + 1)
    const diffX = x - closestX
    const diffY = y - closestY
    const distSq = diffX * diffX + diffY * diffY

    if (distSq < bestDistSq) {
      bestDistSq = distSq
      bestCol = col
      bestRow = row
    }
  }

  if (bestCol === -1) {
    return { x, y }
  }

  return {
    x: clamp(x, bestCol + PLAYER_RADIUS, bestCol + 1 - PLAYER_RADIUS),
    y: clamp(y, bestRow + PLAYER_RADIUS, bestRow + 1 - PLAYER_RADIUS),
  }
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
    const clearOfBarriersSafe = unoccupiedSafe.filter(
      (tile) => !barrierSet.has(tile + GRID_COLS),
    )
    let rubyPool = remainingSafe

    if (clearOfBarriersSafe.length > 0) {
      rubyPool = clearOfBarriersSafe
    } else if (unoccupiedSafe.length > 0) {
      rubyPool = unoccupiedSafe
    }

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
    const clearOfBarriersGold = unoccupiedGold.filter(
      (tile) => !barrierSet.has(tile + GRID_COLS),
    )
    let goldPool = goldBasePool

    if (clearOfBarriersGold.length > 0) {
      goldPool = clearOfBarriersGold
    } else if (unoccupiedGold.length > 0) {
      goldPool = unoccupiedGold
    }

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
    const totalHeats = Math.max(
      sessionState.totalHeatsCompleted,
      maxHeatsSurvived,
    )
    const label = `${Math.min(maxHeatsSurvived, totalHeats)}/${totalHeats} Heats Survived`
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
        subtitle: "Stayed safe the longest!",
        icon: "/images/floor-is-lava/lava-survivor.png",
        winners: survivorWinners,
      })
    }
  } else if (players.length > 0) {
    const label = `${maxRoundedSurvival.toFixed(1)}s safe`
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
        subtitle: "Stayed safe the longest!",
        icon: "/images/floor-is-lava/lava-survivor.png",
        winners: survivorWinners,
      })
    }
  }

  if (maxCloseCalls > 0) {
    const label =
      maxCloseCalls === 1 ? "1 close call" : `${maxCloseCalls} close calls`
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
        subtitle: "Jumped away just in time!",
        icon: "/images/floor-is-lava/close-call.png",
        winners: closeCallWinners,
      })
    }
  }

  if (maxRoundedDistance > 0) {
    const label = `${maxRoundedDistance.toFixed(1)}m`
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
        subtitle: "Ran the farthest!",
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
        subtitle: "Got the most gems!",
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
      roundHeatsSurvived: avatar.roundHeatsSurvived,
      gemPoints: avatar.gemPoints,
      roundGemPoints: avatar.roundGemPoints,
    }
  }

  return {
    roundNumber: state.roundNumber,
    campaignTier: state.campaignTier,
    tierLabel: state.tierLabel,
    heatNumber: state.heatNumber,
    totalHeats: HEATS_PER_ROUND,
    totalHeatsCompleted: state.totalHeatsCompleted,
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

const getSolidTiles = (state: FloorIsLavaSession): readonly number[] => {
  if (state.phase === "drop" && state.lavaTiles.length > 0) {
    if (
      state.cachedSolidBarriersRef !== state.barriers ||
      state.cachedSolidLavaRef !== state.lavaTiles
    ) {
      state.cachedSolidTiles = [...state.barriers, ...state.lavaTiles]
      state.cachedSolidBarriersRef = state.barriers
      state.cachedSolidLavaRef = state.lavaTiles
    }

    return state.cachedSolidTiles
  }

  return state.barriers
}

const moveAlivePlayers = (
  ctx: MinigameServerContext<FloorIsLavaSession>,
  dtSec: number,
  players: readonly MinigamePlayer[],
): void => {
  const { sessionState } = ctx
  const solidTiles = getSolidTiles(sessionState)

  for (const player of players) {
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
      solidTiles,
    )
    const movedDist = Math.hypot(nextPos.x - prevX, nextPos.y - prevY)
    const isMoving = Math.hypot(avatar.dx, avatar.dy) >= MOVE_DEADZONE

    avatar.x = nextPos.x
    avatar.y = nextPos.y
    avatar.moving = isMoving

    if (isMoving) {
      avatar.distanceRun += movedDist
    }
  }
}

const collectWaveGems = (
  ctx: MinigameServerContext<FloorIsLavaSession>,
  players: readonly MinigamePlayer[],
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

    for (const player of players) {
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
      winnerAvatar.roundGemPoints += gem.value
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
  sessionState: FloorIsLavaSession,
  players: readonly MinigamePlayer[],
  warningSet: ReadonlySet<number>,
): void => {
  const closeCallWindow =
    DIFFICULTY_CONFIGS[sessionState.difficultyPreset].closeCallWindowSec

  for (const player of players) {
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
  players: readonly MinigamePlayer[],
  confirmCloseCalls: boolean,
): number => {
  const { sessionState } = ctx
  const lavaSet = getCachedLavaSet(sessionState)
  const barrierSet = getCachedBarrierSet(sessionState)
  let aliveCount = 0

  for (const player of players) {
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
  totalHeatsCompleted: number
  totalSurvivalSec: number
  gemPoints: number
}): string => {
  const { heatsSurvived, totalHeatsCompleted, totalSurvivalSec, gemPoints } =
    options
  let baseLabel = `${roundTenth(totalSurvivalSec).toFixed(1)}s safe`

  if (heatsSurvived > 0) {
    const total = Math.max(totalHeatsCompleted, heatsSurvived)

    baseLabel = `${Math.min(heatsSurvived, total)}/${total} Heats Survived`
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
        heatsSurvived * 1_000_000_000 +
        gemPoints * 100_000 +
        Math.min(99_999, Math.round(totalSurvivalSec * 10))

      return {
        player,
        score,
        scoreLabel: buildScoreLabel({
          heatsSurvived,
          totalHeatsCompleted: sessionState.totalHeatsCompleted,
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
      heatsPlayed: sessionState.totalHeatsCompleted,
      roundsPlayed: sessionState.roundsCompleted,
      survivalSec: roundTenth(avatar?.totalSurvivalSec ?? 0),
      closeCalls: avatar?.closeCalls ?? 0,
      gemPoints: avatar?.gemPoints ?? 0,
      distanceMeters: roundTenth(avatar?.distanceRun ?? 0),
    }
  }

  ctx.endRound({
    summaryTitle: `Floor Is Lava · Round ${sessionState.roundNumber}`,
    leaderboard,
    awards: [],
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

  const nextMap = pickNextArenaForRound(sessionState)

  sessionState.stopPhaseTimeout = null
  sessionState.heatNumber = 2
  sessionState.mapId = nextMap.id
  sessionState.mapName = nextMap.name
  sessionState.difficulty = CAMPAIGN_TIERS[sessionState.campaignTier].difficulty
  sessionState.barriers = [...nextMap.barriers]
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

  const { players } = ctx
  const placedSpawns: Array<{ x: number; y: number }> = []

  for (const player of players) {
    const avatar = ensureAvatar(sessionState, player.clientId)
    const spawn = pickOpenTileSpawn(sessionState.barriers, placedSpawns)

    placedSpawns.push(spawn)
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
  sessionState.totalHeatsCompleted += 1
  stopHeatTimer(sessionState)
  stopPhaseTimeout(sessionState)

  const survivalToAdd = endedByTimer
    ? HEAT_DURATION_SEC
    : sessionState.heatElapsedSec
  let anyAlive = false
  const { players } = ctx

  for (const player of players) {
    const avatar = getAvatar(sessionState, player.clientId)

    if (avatar?.alive) {
      anyAlive = true
      avatar.heatsSurvived += 1
      avatar.roundHeatsSurvived += 1
      avatar.totalSurvivalSec += survivalToAdd
      avatar.dx = 0
      avatar.dy = 0
      avatar.moving = false
    }
  }

  if (sessionState.heatNumber < HEATS_PER_ROUND) {
    sessionState.phase = "transition"
    sessionState.phaseDuration = TRANSITION_DURATION_SEC
    sessionState.phaseElapsedSec = 0
    sessionState.phaseTimeLeft = TRANSITION_DURATION_SEC
    sessionState.heatTimeLeft = 0
    sessionState.lastTimerSec = 0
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

  sessionState.roundsCompleted += 1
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
  players: readonly MinigamePlayer[],
): void => {
  const { sessionState } = ctx

  if (sessionState.phase === "scramble") {
    if (sessionState.phaseTimeLeft > PHASE_EPSILON_SEC) {
      return
    }

    const warningDuration = getTierWarningDurationSec(
      sessionState.campaignTier,
      sessionState.difficultyPreset,
    )

    sessionState.phase = "warning"
    sessionState.phaseDuration = warningDuration
    sessionState.phaseElapsedSec = 0
    sessionState.phaseTimeLeft = warningDuration
    const previousSafeTiles = sessionState.lastSafeTiles
    const wavePattern = pickNextWavePattern(sessionState)
    const warningTiles = selectWarningTiles({
      barriers: sessionState.barriers,
      wave: sessionState.wave,
      difficulty: sessionState.difficulty,
      campaignTier: sessionState.campaignTier,
      difficultyPreset: sessionState.difficultyPreset,
      previousSafeTiles,
      pattern: wavePattern,
    })
    sessionState.warningTiles = warningTiles
    const warningSet = getCachedWarningSet(sessionState)
    const occupiedTiles = new Set<number>()

    for (const player of players) {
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
      playerCount: players.length,
      nextGemId: sessionState.nextGemId,
    })

    sessionState.lastSafeTiles = getOpenTiles(sessionState.barriers).filter(
      (tile) => !warningSet.has(tile),
    )
    sessionState.gems = [...sessionState.gems, ...spawned.gems]
    sessionState.nextGemId = spawned.nextGemId
    resetWaveFlags(sessionState)

    for (const player of players) {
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
    updateCloseCallFlags(
      sessionState,
      players,
      getCachedWarningSet(sessionState),
    )

    if (sessionState.phaseTimeLeft > PHASE_EPSILON_SEC) {
      return
    }

    sessionState.lavaTiles = [...sessionState.warningTiles]
    sessionState.warningTiles = []
    sessionState.phase = "drop"
    sessionState.phaseDuration = DROP_DURATION_SEC
    sessionState.phaseElapsedSec = 0
    sessionState.phaseTimeLeft = DROP_DURATION_SEC

    const dropLavaSet = getCachedLavaSet(sessionState)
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

    const aliveCount = checkLavaAndCloseCalls(ctx, players, true)

    resetWaveFlags(sessionState)

    if (aliveCount > 0) {
      const barrierSet = getCachedBarrierSet(sessionState)
      const solidTiles = getSolidTiles(sessionState)

      for (const player of players) {
        const avatar = getAvatar(sessionState, player.clientId)

        if (avatar === undefined || !avatar.alive) {
          continue
        }

        const safePos = nudgeOntoNearestSafeTile({
          x: avatar.x,
          y: avatar.y,
          lavaTiles: dropLavaSet,
          barriers: barrierSet,
        })
        const clampedPos = resolveArenaCollision(safePos, solidTiles)

        avatar.x = clampedPos.x
        avatar.y = clampedPos.y
      }
    }

    if (players.length > 0 && aliveCount === 0 && !sessionState.heatEnding) {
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
    const { players } = ctx
    moveAlivePlayers(ctx, dtSec, players)
    collectWaveGems(ctx, players)
    advanceActivePhase(ctx, players)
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
      usedEndlessIds: [],
      recentMapIds: [],
      lastWavePattern: null,
      roundNumber: 1,
      campaignTier: 1,
      tierLabel: CAMPAIGN_TIERS[1].label,
      heatNumber: 1,
      totalHeatsCompleted: 0,
      roundsCompleted: 0,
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
      cachedBarriersRef: null,
      cachedWarningRef: null,
      cachedLavaRef: null,
      cachedSolidBarriersRef: null,
      cachedSolidLavaRef: null,
      cachedBarrierSet: new Set(),
      cachedWarningSet: new Set(),
      cachedLavaSet: new Set(),
      cachedSolidTiles: [],
      stopLoop: null,
      stopHeatTimer: null,
      stopPhaseTimeout: null,
    }),
    onRoundStart: (ctx) => {
      const { sessionState } = ctx

      stopAllTimers(sessionState)

      const roundNumber = Math.max(1, Math.floor(ctx.roundNumber))
      const campaignTier = resolveCampaignTier(roundNumber)
      const tierConfig = CAMPAIGN_TIERS[campaignTier]

      sessionState.roundNumber = roundNumber
      sessionState.campaignTier = campaignTier
      sessionState.tierLabel = tierConfig.label
      sessionState.difficulty = tierConfig.difficulty
      sessionState.difficultyPreset = resolveDifficultyPreset(ctx.settings)

      const firstMap = pickNextArenaForRound(sessionState)

      sessionState.heatNumber = 1
      sessionState.mapId = firstMap.id
      sessionState.mapName = firstMap.name
      sessionState.barriers = [...firstMap.barriers]
      sessionState.phase = "countdown"
      sessionState.wave = 1
      sessionState.phaseElapsedSec = 0
      sessionState.phaseDuration = COUNTDOWN_DURATION_SEC
      sessionState.phaseTimeLeft = COUNTDOWN_DURATION_SEC
      sessionState.heatElapsedSec = 0
      sessionState.heatTimeLeft = HEAT_DURATION_SEC
      sessionState.lastTimerSec = HEAT_DURATION_SEC
      sessionState.warningTiles = []
      sessionState.lavaTiles = []
      sessionState.lastSafeTiles = []
      sessionState.gems = []
      sessionState.heatTimeExpired = false
      sessionState.heatEnding = false
      sessionState.heatResolved = false
      sessionState.roundFinished = false

      const { players } = ctx
      const placedSpawns: Array<{ x: number; y: number }> = []

      for (const player of players) {
        const avatar = ensureAvatar(sessionState, player.clientId)
        const spawn = pickOpenTileSpawn(sessionState.barriers, placedSpawns)

        placedSpawns.push(spawn)
        avatar.x = spawn.x
        avatar.y = spawn.y
        avatar.dx = 0
        avatar.dy = 0
        avatar.moving = false
        avatar.alive = true
        avatar.stumbleUntilSec = null
        avatar.eliminatedWave = null
        avatar.roundHeatsSurvived = 0
        avatar.roundGemPoints = 0
        avatar.wasOnWarningTile = false
        avatar.pendingCloseCallWave = null
        avatar.lastCheerSec =
          sessionState.sessionElapsedSec - CHEER_COOLDOWN_SEC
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
          label: parseCheerText(action.payload),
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
      ensureAvatar(ctx.sessionState, player.clientId)
      ctx.emitToPlayer(player.id, "frame", buildFrame(ctx.sessionState))
      ctx.emitToPlayer(player.id, "timer", {
        timeLeft: ctx.sessionState.lastTimerSec,
      })
    },
    onHostReconnect: (ctx) => {
      ctx.emitToHost("frame", buildFrame(ctx.sessionState))
      ctx.emitToHost("timer", { timeLeft: ctx.sessionState.lastTimerSec })
    },
    getSessionAwards: (sessionState, players) =>
      buildFloorIsLavaAwards(sessionState, players),
  }

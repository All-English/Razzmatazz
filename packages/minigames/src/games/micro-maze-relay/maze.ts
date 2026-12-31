export type Direction = "N" | "E" | "S" | "W"

export type MazeDifficulty = "easy" | "normal" | "hard"

export interface GridCell {
  x: number
  y: number
}

export interface GateEdge {
  x: number
  y: number
  dir: Direction
}

export interface MazeStage {
  index: number
  name: string
  width: number
  height: number
  cells: number[]
  start: GridCell
  exit: GridCell
  speedPads: GridCell[]
  keyCell: GridCell | null
  gateEdge: GateEdge | null
  baseShortestDist: number
  shortcutShortestDist: number
  keyAndGateShortestDist: number
  maxDist: number
}

export const WALL_N = 1

export const WALL_E = 2

export const WALL_S = 4

export const WALL_W = 8

export const ALL_WALLS = WALL_N | WALL_E | WALL_S | WALL_W

export const DIRECTIONS: readonly Direction[] = ["N", "E", "S", "W"]

export const DIR_BIT: Record<Direction, number> = {
  N: WALL_N,
  E: WALL_E,
  S: WALL_S,
  W: WALL_W,
}

export const DIR_OPPOSITE: Record<Direction, Direction> = {
  N: "S",
  E: "W",
  S: "N",
  W: "E",
}

export const DIR_DX: Record<Direction, number> = {
  N: 0,
  E: 1,
  S: 0,
  W: -1,
}

export const DIR_DY: Record<Direction, number> = {
  N: -1,
  E: 0,
  S: 1,
  W: 0,
}

const STAGE_NAMES = [
  "Sunlit Entry",
  "Breeze Lane",
  "Keystone Bend",
  "Laurel Loop",
  "Archway Run",
  "Fountain Approach",
  "Grand Terrace",
] as const

const STAGE_DIMENSIONS: Record<
  MazeDifficulty,
  Record<number, Array<[number, number]>>
> = {
  easy: {
    3: [
      [7, 5],
      [9, 5],
      [9, 7],
    ],
    5: [
      [7, 5],
      [7, 5],
      [9, 5],
      [9, 7],
      [9, 7],
    ],
    7: [
      [5, 5],
      [7, 5],
      [7, 5],
      [9, 5],
      [9, 5],
      [9, 7],
      [9, 7],
    ],
  },
  normal: {
    3: [
      [7, 5],
      [9, 7],
      [11, 7],
    ],
    5: [
      [7, 5],
      [9, 5],
      [9, 7],
      [11, 7],
      [11, 7],
    ],
    7: [
      [7, 5],
      [7, 5],
      [9, 5],
      [9, 5],
      [9, 7],
      [11, 7],
      [11, 7],
    ],
  },
  hard: {
    3: [
      [9, 5],
      [11, 7],
      [13, 7],
    ],
    5: [
      [9, 5],
      [9, 7],
      [11, 7],
      [11, 7],
      [13, 7],
    ],
    7: [
      [7, 5],
      [9, 5],
      [9, 7],
      [11, 7],
      [11, 7],
      [13, 7],
      [13, 7],
    ],
  },
}

const BRAID_RATIO_BY_DIFFICULTY: Record<MazeDifficulty, number> = {
  easy: 0.22,
  normal: 0.1,
  hard: 0.04,
}

export const createMulberry32 = (seed: number): (() => number) => {
  let state = seed >>> 0

  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)

    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t)

    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export const getCellIndex = (width: number, x: number, y: number): number =>
  y * width + x

export const isInBounds = (
  size: { width: number; height: number },
  cell: GridCell,
): boolean =>
  cell.x >= 0 && cell.y >= 0 && cell.x < size.width && cell.y < size.height

export const isSameCell = (a: GridCell, b: GridCell): boolean =>
  a.x === b.x && a.y === b.y

export const getDirectionBetween = (
  from: GridCell,
  to: GridCell,
): Direction | null => {
  const dx = to.x - from.x
  const dy = to.y - from.y

  if (dx === 1 && dy === 0) {
    return "E"
  }

  if (dx === -1 && dy === 0) {
    return "W"
  }

  if (dx === 0 && dy === 1) {
    return "S"
  }

  if (dx === 0 && dy === -1) {
    return "N"
  }

  return null
}

export const getGateOtherCell = (gate: GateEdge): GridCell => ({
  x: gate.x + DIR_DX[gate.dir],
  y: gate.y + DIR_DY[gate.dir],
})

export const isGateEdgeBetween = (
  gate: GateEdge | null,
  from: GridCell,
  to: GridCell,
): boolean => {
  if (gate === null) {
    return false
  }

  const other = getGateOtherCell(gate)

  return (
    (from.x === gate.x &&
      from.y === gate.y &&
      to.x === other.x &&
      to.y === other.y) ||
    (from.x === other.x &&
      from.y === other.y &&
      to.x === gate.x &&
      to.y === gate.y)
  )
}

export const hasWall = (
  stage: Pick<MazeStage, "width" | "height" | "cells">,
  cell: GridCell,
  dir: Direction,
): boolean => {
  if (!isInBounds(stage, cell)) {
    return true
  }

  const mask = stage.cells[getCellIndex(stage.width, cell.x, cell.y)] ?? ALL_WALLS

  return (mask & DIR_BIT[dir]) !== 0
}

export const canMoveBetween = (
  stage: Pick<MazeStage, "width" | "height" | "cells" | "gateEdge">,
  move: { from: GridCell; to: GridCell; unlockedGate?: boolean },
): boolean => {
  const { from, to, unlockedGate = false } = move

  if (!isInBounds(stage, from) || !isInBounds(stage, to)) {
    return false
  }

  const dir = getDirectionBetween(from, to)

  if (dir === null) {
    return false
  }

  if (!hasWall(stage, from, dir)) {
    return true
  }

  return unlockedGate && isGateEdgeBetween(stage.gateEdge, from, to)
}

export const computeBfsDistancesFrom = (
  stage: Pick<MazeStage, "width" | "height" | "cells" | "gateEdge">,
  target: GridCell,
  unlockedGate = false,
): number[] => {
  const total = stage.width * stage.height
  const dist = new Array<number>(total).fill(-1)

  if (!isInBounds(stage, target)) {
    return dist
  }

  const queueX = new Array<number>(total)
  const queueY = new Array<number>(total)
  let head = 0
  let tail = 0

  dist[getCellIndex(stage.width, target.x, target.y)] = 0
  queueX[tail] = target.x
  queueY[tail] = target.y
  tail += 1

  while (head < tail) {
    const cx = queueX[head]
    const cy = queueY[head]

    head += 1

    const currentDist = dist[getCellIndex(stage.width, cx, cy)]
    const fromCell = { x: cx, y: cy }

    for (const dir of DIRECTIONS) {
      const nx = cx + DIR_DX[dir]
      const ny = cy + DIR_DY[dir]
      const nextCell = { x: nx, y: ny }

      if (!isInBounds(stage, nextCell)) {
        continue
      }

      const nextIdx = getCellIndex(stage.width, nx, ny)

      if (dist[nextIdx] !== -1) {
        continue
      }

      if (!canMoveBetween(stage, { from: fromCell, to: nextCell, unlockedGate })) {
        continue
      }

      dist[nextIdx] = currentDist + 1
      queueX[tail] = nx
      queueY[tail] = ny
      tail += 1
    }
  }

  return dist
}

export const computeBfsDistances = (
  stage: Pick<MazeStage, "width" | "height" | "cells" | "gateEdge" | "exit">,
  unlockedGate = false,
): number[] => computeBfsDistancesFrom(stage, stage.exit, unlockedGate)

export const findShortestPath = (
  stage: Pick<MazeStage, "width" | "height" | "cells" | "gateEdge">,
  query: { from: GridCell; to: GridCell; unlockedGate?: boolean },
): GridCell[] => {
  const { from, to, unlockedGate = false } = query

  if (!isInBounds(stage, from) || !isInBounds(stage, to)) {
    return []
  }

  if (isSameCell(from, to)) {
    return [{ x: from.x, y: from.y }]
  }

  const distFromTarget = computeBfsDistancesFrom(stage, to, unlockedGate)
  const startDist = distFromTarget[getCellIndex(stage.width, from.x, from.y)]

  if (startDist < 0) {
    return []
  }

  const path: GridCell[] = [{ x: from.x, y: from.y }]
  let current: GridCell = { x: from.x, y: from.y }
  let currentDist = startDist

  while (currentDist > 0) {
    let nextStep: GridCell | null = null

    for (const dir of DIRECTIONS) {
      const candidate = {
        x: current.x + DIR_DX[dir],
        y: current.y + DIR_DY[dir],
      }

      if (!isInBounds(stage, candidate)) {
        continue
      }

      if (
        !canMoveBetween(stage, {
          from: current,
          to: candidate,
          unlockedGate,
        })
      ) {
        continue
      }

      const candidateDist =
        distFromTarget[getCellIndex(stage.width, candidate.x, candidate.y)]

      if (candidateDist === currentDist - 1) {
        nextStep = candidate

        break
      }
    }

    if (nextStep === null) {
      break
    }

    path.push(nextStep)
    current = nextStep
    currentDist -= 1
  }

  return path
}

export const getStageDimensions = (
  stageCount: number,
  difficulty: MazeDifficulty,
): Array<[number, number]> => {
  const byCount = STAGE_DIMENSIONS[difficulty]

  if (Object.hasOwn(byCount, stageCount)) {
    return byCount[stageCount].map(([w, h]) => [w, h])
  }

  const { 5: fallback } = byCount

  if (stageCount <= 3) {
    return fallback.slice(0, stageCount).map(([w, h]) => [w, h])
  }

  const out: Array<[number, number]> = []

  for (let i = 0; i < stageCount; i += 1) {
    const pick = fallback[Math.min(i, fallback.length - 1)]

    out.push([pick[0], pick[1]])
  }

  return out
}

const carvePassage = (
  cells: number[],
  width: number,
  edge: { from: GridCell; dir: Direction },
): void => {
  const { from, dir } = edge
  const toX = from.x + DIR_DX[dir]
  const toY = from.y + DIR_DY[dir]
  const fromIdx = getCellIndex(width, from.x, from.y)
  const toIdx = getCellIndex(width, toX, toY)

  cells[fromIdx] &= ~DIR_BIT[dir]
  cells[toIdx] &= ~DIR_BIT[DIR_OPPOSITE[dir]]
}

const shuffleInPlace = (items: GateEdge[], rng: () => number): void => {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1))
    const temp = items[i]

    items[i] = items[j]
    items[j] = temp
  }
}

const GROWING_TREE_NEWEST_BIAS = 0.55

const generatePerfectMazeCells = (
  width: number,
  height: number,
  rng: () => number,
): number[] => {
  const total = width * height
  const cells = new Array<number>(total).fill(ALL_WALLS)
  const visited = new Array<boolean>(total).fill(false)
  const active: GridCell[] = [
    { x: Math.floor(width / 2), y: Math.floor(height / 2) },
  ]

  visited[getCellIndex(width, active[0].x, active[0].y)] = true

  // Mixed Growing Tree (newest/random blend from center) breaks up long DFS dividing walls.
  while (active.length > 0) {
    const activeIdx =
      rng() < GROWING_TREE_NEWEST_BIAS
        ? active.length - 1
        : Math.floor(rng() * active.length)
    const current = active[activeIdx]
    const neighbors: Array<{ cell: GridCell; dir: Direction }> = []

    for (const dir of DIRECTIONS) {
      const next = { x: current.x + DIR_DX[dir], y: current.y + DIR_DY[dir] }

      if (!isInBounds({ width, height }, next)) {
        continue
      }

      if (!visited[getCellIndex(width, next.x, next.y)]) {
        neighbors.push({ cell: next, dir })
      }
    }

    if (neighbors.length === 0) {
      active.splice(activeIdx, 1)

      continue
    }

    const pick = neighbors[Math.floor(rng() * neighbors.length)]

    carvePassage(cells, width, { from: current, dir: pick.dir })
    visited[getCellIndex(width, pick.cell.x, pick.cell.y)] = true
    active.push(pick.cell)
  }

  return cells
}

const listClosedInteriorWalls = (
  stage: Pick<MazeStage, "width" | "height" | "cells">,
): GateEdge[] => {
  const walls: GateEdge[] = []

  for (let y = 0; y < stage.height; y += 1) {
    for (let x = 0; x < stage.width; x += 1) {
      const cell = { x, y }

      if (x + 1 < stage.width && hasWall(stage, cell, "E")) {
        walls.push({ x, y, dir: "E" })
      }

      if (y + 1 < stage.height && hasWall(stage, cell, "S")) {
        walls.push({ x, y, dir: "S" })
      }
    }
  }

  return walls
}

interface ShortcutSelection {
  gateEdge: GateEdge
  keyCell: GridCell
  saving: number
  keyTotalDist: number
  offMainPath: boolean
  nearestGateDist: number
  startToKey: number
  detourCost: number
}

interface KeyPickContext {
  gateEdge: GateEdge
  distFromStartLocked: number[]
  distToExitLocked: number[]
  baseDist: number
}

interface KeyPickResult {
  keyCell: GridCell
  keyTotalDist: number
  keyGain: number
  offMainPath: boolean
  nearestGateDist: number
  startToKey: number
  detourCost: number
}

interface KeyEvalOptions {
  minGateDist: number
  minStartDist: number
  maxStartDist: number
  minDetour: number
  requireOffMainPath: boolean
  requireBeatsBypass: boolean
}

const countPathTurns = (path: GridCell[]): number => {
  let turns = 0

  for (let i = 2; i < path.length; i += 1) {
    const dx1 = path[i - 1].x - path[i - 2].x
    const dy1 = path[i - 1].y - path[i - 2].y
    const dx2 = path[i].x - path[i - 1].x
    const dy2 = path[i].y - path[i - 1].y

    if (dx1 !== dx2 || dy1 !== dy2) {
      turns += 1
    }
  }

  return turns
}

export const isPerimeterCell = (
  size: { width: number; height: number },
  cell: GridCell,
): boolean =>
  cell.x === 0 ||
  cell.y === 0 ||
  cell.x === size.width - 1 ||
  cell.y === size.height - 1

export interface PathRoutingMetrics {
  turns: number
  interiorCells: number
  interiorRatio: number
  maxConsecutivePerimeter: number
  realForks: number
}

const hasDeepOffPathBranch = (
  stage: Pick<MazeStage, "width" | "height" | "cells" | "gateEdge">,
  branchStart: GridCell,
  pathSet: Set<number>,
): boolean => {
  const startIdx = getCellIndex(stage.width, branchStart.x, branchStart.y)

  if (pathSet.has(startIdx)) {
    return false
  }

  const visited = new Set<number>([startIdx])
  const queue: GridCell[] = [branchStart]
  let head = 0

  while (head < queue.length && visited.size < 2) {
    const curr = queue[head]

    head += 1

    for (const dir of DIRECTIONS) {
      const next = { x: curr.x + DIR_DX[dir], y: curr.y + DIR_DY[dir] }

      if (!isInBounds(stage, next)) {
        continue
      }

      const nextIdx = getCellIndex(stage.width, next.x, next.y)

      if (pathSet.has(nextIdx) || visited.has(nextIdx)) {
        continue
      }

      if (!canMoveBetween(stage, { from: curr, to: next, unlockedGate: false })) {
        continue
      }

      visited.add(nextIdx)
      queue.push(next)

      if (visited.size >= 2) {
        return true
      }
    }
  }

  return visited.size >= 2
}

export const analyzePathRouting = (
  stage: Pick<MazeStage, "width" | "height" | "cells" | "gateEdge">,
  basePath: GridCell[],
): PathRoutingMetrics => {
  const turns = countPathTurns(basePath)
  const pathSet = new Set<number>()
  let interiorCells = 0
  let currentPerimeterRun = 0
  let maxConsecutivePerimeter = 0

  for (const cell of basePath) {
    pathSet.add(getCellIndex(stage.width, cell.x, cell.y))

    if (isPerimeterCell(stage, cell)) {
      currentPerimeterRun += 1

      if (currentPerimeterRun > maxConsecutivePerimeter) {
        maxConsecutivePerimeter = currentPerimeterRun
      }
    } else {
      interiorCells += 1
      currentPerimeterRun = 0
    }
  }

  // Count real junctions before the final step into the exit whose off-path branch reaches >= 2 cells.
  let realForks = 0
  const maxForkIdx = basePath.length - 3

  for (let i = 0; i <= maxForkIdx; i += 1) {
    const cell = basePath[i]
    let hasFork = false

    for (const dir of DIRECTIONS) {
      const neighbor = { x: cell.x + DIR_DX[dir], y: cell.y + DIR_DY[dir] }

      if (!isInBounds(stage, neighbor)) {
        continue
      }

      if (!canMoveBetween(stage, { from: cell, to: neighbor, unlockedGate: false })) {
        continue
      }

      if (hasDeepOffPathBranch(stage, neighbor, pathSet)) {
        hasFork = true

        break
      }
    }

    if (hasFork) {
      realForks += 1
    }
  }

  return {
    turns,
    interiorCells,
    interiorRatio: interiorCells / Math.max(1, basePath.length),
    maxConsecutivePerimeter,
    realForks,
  }
}

const hasOpen2x2At = (
  stage: Pick<MazeStage, "width" | "height" | "cells">,
  topLeft: GridCell,
): boolean => {
  const { x, y } = topLeft

  if (x < 0 || y < 0 || x + 1 >= stage.width || y + 1 >= stage.height) {
    return false
  }

  return (
    !hasWall(stage, { x, y }, "E") &&
    !hasWall(stage, { x, y }, "S") &&
    !hasWall(stage, { x: x + 1, y }, "S") &&
    !hasWall(stage, { x, y: y + 1 }, "E")
  )
}

const createsOpen2x2 = (
  stage: Pick<MazeStage, "width" | "height" | "cells">,
  wall: GateEdge,
): boolean => {
  let normX = wall.x
  let normY = wall.y
  let normDir = wall.dir

  if (normDir === "W") {
    normX -= 1
    normDir = "E"
  } else if (normDir === "N") {
    normY -= 1
    normDir = "S"
  }

  if (normDir === "E") {
    return (
      hasOpen2x2At(stage, { x: normX, y: normY - 1 }) ||
      hasOpen2x2At(stage, { x: normX, y: normY })
    )
  }

  return (
    hasOpen2x2At(stage, { x: normX - 1, y: normY }) ||
    hasOpen2x2At(stage, { x: normX, y: normY })
  )
}

const pickBestKeyCell = (
  stage: Pick<MazeStage, "width" | "height" | "cells" | "start" | "exit">,
  context: KeyPickContext,
): KeyPickResult | null => {
  const { gateEdge, distFromStartLocked, distToExitLocked, baseDist } = context
  const probeStage = { ...stage, gateEdge }
  const unlockedToExit = computeBfsDistancesFrom(probeStage, stage.exit, true)
  const gateOther = getGateOtherCell(gateEdge)

  const distToGateA = computeBfsDistancesFrom(
    probeStage,
    { x: gateEdge.x, y: gateEdge.y },
    false,
  )
  const distToGateB = computeBfsDistancesFrom(probeStage, gateOther, false)

  const evaluateCandidates = (opts: KeyEvalOptions) => {
    let bestCandidate: (KeyPickResult & { score: number }) | null = null

    for (let y = 0; y < stage.height; y += 1) {
      for (let x = 0; x < stage.width; x += 1) {
        const candidate = { x, y }

        if (
          isSameCell(candidate, stage.start) ||
          isSameCell(candidate, stage.exit)
        ) {
          continue
        }

        const idx = getCellIndex(stage.width, x, y)
        const startToKey = distFromStartLocked[idx]
        const keyToExitUnlocked = unlockedToExit[idx]
        const keyToExitLocked = distToExitLocked[idx]

        if (
          startToKey < opts.minStartDist ||
          startToKey > opts.maxStartDist ||
          keyToExitUnlocked < 1 ||
          keyToExitLocked < 0
        ) {
          continue
        }

        const detourCost = startToKey + keyToExitLocked - baseDist

        // True only when the key does not lie on ANY tied optimal bypass route.
        const offMainPath = detourCost > 0

        if (opts.requireOffMainPath && !offMainPath) {
          continue
        }

        if (detourCost < opts.minDetour) {
          continue
        }

        const keyGain = keyToExitLocked - keyToExitUnlocked

        if (keyGain < 2) {
          continue
        }

        const nearestGateDist = Math.min(distToGateA[idx], distToGateB[idx])

        if (nearestGateDist < opts.minGateDist) {
          continue
        }

        const totalViaKey = startToKey + keyToExitUnlocked
        const routeSaving = baseDist - totalViaKey

        if (opts.requireBeatsBypass && routeSaving <= 0) {
          continue
        }

        // Anchor keys mid-maze (~42% from Start) separated from the locked gate in a real off-path detour.
        const offPathBonus = offMainPath ? 24 : 0
        const targetStartDist = Math.round(baseDist * 0.42)
        const score =
          offPathBonus +
          Math.min(routeSaving, 8) * 8 +
          Math.min(detourCost, 6) * 4 +
          Math.min(nearestGateDist, 7) * 3 +
          Math.min(keyGain, 10) * 2 -
          Math.abs(startToKey - targetStartDist) * 1.5

        if (bestCandidate === null || score > bestCandidate.score) {
          bestCandidate = {
            keyCell: candidate,
            keyTotalDist: totalViaKey,
            keyGain,
            offMainPath,
            nearestGateDist,
            startToKey,
            detourCost,
            score,
          }
        }
      }
    }

    return bestCandidate
  }

  const best =
    evaluateCandidates({
      minGateDist: 4,
      minStartDist: Math.max(4, Math.floor(baseDist * 0.25)),
      maxStartDist: Math.max(6, Math.ceil(baseDist * 0.72)),
      minDetour: 2,
      requireOffMainPath: true,
      requireBeatsBypass: true,
    }) ??
    evaluateCandidates({
      minGateDist: 3,
      minStartDist: Math.max(3, Math.floor(baseDist * 0.22)),
      maxStartDist: Math.ceil(baseDist * 0.8),
      minDetour: 1,
      requireOffMainPath: true,
      requireBeatsBypass: true,
    }) ??
    evaluateCandidates({
      minGateDist: 2,
      minStartDist: Math.max(3, Math.floor(baseDist * 0.22)),
      maxStartDist: baseDist,
      minDetour: 0,
      requireOffMainPath: true,
      requireBeatsBypass: true,
    }) ??
    evaluateCandidates({
      minGateDist: 2,
      minStartDist: 2,
      maxStartDist: baseDist,
      minDetour: 0,
      requireOffMainPath: true,
      requireBeatsBypass: true,
    }) ??
    evaluateCandidates({
      minGateDist: 1,
      minStartDist: 1,
      maxStartDist: baseDist,
      minDetour: 0,
      requireOffMainPath: false,
      requireBeatsBypass: true,
    }) ??
    evaluateCandidates({
      minGateDist: 1,
      minStartDist: 1,
      maxStartDist: baseDist,
      minDetour: 0,
      requireOffMainPath: false,
      requireBeatsBypass: false,
    })

  return best === null
    ? null
    : {
        keyCell: best.keyCell,
        keyTotalDist: best.keyTotalDist,
        keyGain: best.keyGain,
        offMainPath: best.offMainPath,
        nearestGateDist: best.nearestGateDist,
        startToKey: best.startToKey,
        detourCost: best.detourCost,
      }
}

const chooseShortcutGateAndKey = (
  stage: Pick<MazeStage, "width" | "height" | "cells" | "start" | "exit">,
  rng: () => number,
): ShortcutSelection | null => {
  const closedWalls = listClosedInteriorWalls(stage)

  shuffleInPlace(closedWalls, rng)

  const baseProbe = { ...stage, gateEdge: null }
  const distFromStartLocked = computeBfsDistancesFrom(
    baseProbe,
    stage.start,
    false,
  )
  const distToExitLocked = computeBfsDistancesFrom(
    baseProbe,
    stage.exit,
    false,
  )
  const baseDist =
    distToExitLocked[getCellIndex(stage.width, stage.start.x, stage.start.y)]

  if (baseDist < 6) {
    return null
  }

  let best: (ShortcutSelection & { score: number }) | null = null

  for (const gateEdge of closedWalls) {
    const other = getGateOtherCell(gateEdge)
    const idxA = getCellIndex(stage.width, gateEdge.x, gateEdge.y)
    const idxB = getCellIndex(stage.width, other.x, other.y)
    const startA = distFromStartLocked[idxA]
    const exitA = distToExitLocked[idxA]
    const startB = distFromStartLocked[idxB]
    const exitB = distToExitLocked[idxB]

    if (startA < 0 || exitA < 0 || startB < 0 || exitB < 0) {
      continue
    }

    // Distance using this gate edge in either direction.
    const unlockedDist = Math.min(startA + 1 + exitB, startB + 1 + exitA)
    const saving = baseDist - unlockedDist

    if (saving < 3) {
      continue
    }

    // Avoid trivializing the entire maze by putting the gate directly connecting start & exit.
    if (unlockedDist < 3) {
      continue
    }

    const pickedKey = pickBestKeyCell(stage, {
      gateEdge,
      distFromStartLocked,
      distToExitLocked,
      baseDist,
    })

    if (pickedKey === null) {
      continue
    }

    const centerX = stage.width * 0.5
    const edgeMidX = (gateEdge.x + other.x) * 0.5 + 0.5
    const centerBonus = 1 - Math.abs(edgeMidX - centerX) / centerX
    const keyBeatsBypass = pickedKey.keyTotalDist < baseDist ? 24 : 0
    const offPathBonus = pickedKey.offMainPath ? 32 : 0
    const minStartReq = Math.max(3, Math.floor(baseDist * 0.22))
    const wellSpacedKey =
      pickedKey.startToKey >= minStartReq && pickedKey.nearestGateDist >= 3
    const spacingBonus =
      (wellSpacedKey ? 64 : 0) +
      Math.min(pickedKey.nearestGateDist, 6) * 4 +
      (pickedKey.startToKey >= Math.max(4, Math.floor(baseDist * 0.25)) ? 16 : 0) +
      (pickedKey.detourCost >= 2 ? 10 : 0)
    const score =
      offPathBonus +
      keyBeatsBypass +
      spacingBonus +
      Math.min(saving, 10) * 5 +
      Math.min(pickedKey.keyGain, 10) * 2 +
      centerBonus * 4

    if (best === null || score > best.score) {
      best = {
        gateEdge,
        keyCell: pickedKey.keyCell,
        saving,
        keyTotalDist: pickedKey.keyTotalDist,
        offMainPath: pickedKey.offMainPath,
        nearestGateDist: pickedKey.nearestGateDist,
        startToKey: pickedKey.startToKey,
        detourCost: pickedKey.detourCost,
        score,
      }
    }
  }

  return best === null
    ? null
    : {
        gateEdge: best.gateEdge,
        keyCell: best.keyCell,
        saving: best.saving,
        keyTotalDist: best.keyTotalDist,
        offMainPath: best.offMainPath,
        nearestGateDist: best.nearestGateDist,
        startToKey: best.startToKey,
        detourCost: best.detourCost,
      }
}

const addBraidedLoops = (
  stage: Pick<
    MazeStage,
    "width" | "height" | "cells" | "start" | "exit" | "gateEdge" | "keyCell"
  >,
  options: {
    targetRatio: number
    minGateSaving: number
    minBaseDist: number
    rng: () => number
  },
): void => {
  const { targetRatio, minGateSaving, minBaseDist, rng } = options
  const closedWalls = listClosedInteriorWalls(stage).filter(
    (wall) =>
      stage.gateEdge === null ||
      !(
        wall.x === stage.gateEdge.x &&
        wall.y === stage.gateEdge.y &&
        wall.dir === stage.gateEdge.dir
      ),
  )

  shuffleInPlace(closedWalls, rng)
  const targetOpenings = Math.floor(closedWalls.length * targetRatio)
  const startIdx = getCellIndex(stage.width, stage.start.x, stage.start.y)
  let opened = 0

  for (const wall of closedWalls) {
    if (opened >= targetOpenings) {
      break
    }

    const other = getGateOtherCell(wall)
    const fromIdx = getCellIndex(stage.width, wall.x, wall.y)
    const toIdx = getCellIndex(stage.width, other.x, other.y)
    const prevFrom = stage.cells[fromIdx]
    const prevTo = stage.cells[toIdx]

    carvePassage(stage.cells, stage.width, {
      from: { x: wall.x, y: wall.y },
      dir: wall.dir,
    })

    // Never carve an empty 2x2 open plaza with no interior hedge pillar.
    if (createsOpen2x2(stage, wall)) {
      stage.cells[fromIdx] = prevFrom
      stage.cells[toIdx] = prevTo

      continue
    }

    const lockedDist = computeBfsDistances(stage, false)[startIdx]

    if (lockedDist < minBaseDist) {
      stage.cells[fromIdx] = prevFrom
      stage.cells[toIdx] = prevTo

      continue
    }

    if (stage.gateEdge !== null) {
      const unlockedDists = computeBfsDistances(stage, true)
      const unlockedDist = unlockedDists[startIdx]

      if (lockedDist - unlockedDist < minGateSaving) {
        stage.cells[fromIdx] = prevFrom
        stage.cells[toIdx] = prevTo

        continue
      }

      if (stage.keyCell !== null) {
        const startToKey = computeBfsDistancesFrom(
          stage,
          stage.keyCell,
          false,
        )[startIdx]
        const keyToExitUnlocked =
          unlockedDists[
            getCellIndex(stage.width, stage.keyCell.x, stage.keyCell.y)
          ]

        if (
          startToKey < 0 ||
          keyToExitUnlocked < 0 ||
          startToKey + keyToExitUnlocked >= lockedDist
        ) {
          stage.cells[fromIdx] = prevFrom
          stage.cells[toIdx] = prevTo

          continue
        }
      }
    }

    opened += 1
  }
}

const pickSpacedPadCandidates = (
  pool: Array<{ cell: GridCell; routeRatio: number }>,
  desiredCount: number,
  chosen: GridCell[],
): void => {
  for (
    let i = chosen.length;
    i < desiredCount && chosen.length < desiredCount;
    i += 1
  ) {
    const targetRatio = (i + 1) / (desiredCount + 1)
    let best: { cell: GridCell; diff: number } | null = null

    for (const candidate of pool) {
      const tooClose = chosen.some(
        (existing) =>
          Math.abs(existing.x - candidate.cell.x) +
            Math.abs(existing.y - candidate.cell.y) <
          2,
      )

      if (tooClose) {
        continue
      }

      const diff = Math.abs(candidate.routeRatio - targetRatio)

      if (best === null || diff < best.diff) {
        best = { cell: candidate.cell, diff }
      }
    }

    if (best !== null) {
      chosen.push({ x: best.cell.x, y: best.cell.y })
    }
  }
}

const placeSpeedPads = (
  stage: Pick<
    MazeStage,
    "width" | "height" | "cells" | "start" | "exit" | "gateEdge" | "keyCell"
  >,
  desiredCount: number,
): GridCell[] => {
  if (desiredCount <= 0) {
    return []
  }

  const basePath = findShortestPath(stage, {
    from: stage.start,
    to: stage.exit,
    unlockedGate: false,
  })
  const allCandidates: Array<{
    cell: GridCell
    routeRatio: number
    isStraight: boolean
  }> = []
  const denom = Math.max(1, basePath.length - 1)

  for (let i = 1; i < basePath.length - 1; i += 1) {
    const prev = basePath[i - 1]
    const cell = basePath[i]
    const next = basePath[i + 1]

    if (isSameCell(cell, stage.start) || isSameCell(cell, stage.exit)) {
      continue
    }

    if (stage.keyCell !== null && isSameCell(cell, stage.keyCell)) {
      continue
    }

    if (stage.gateEdge !== null) {
      const gateA = { x: stage.gateEdge.x, y: stage.gateEdge.y }
      const gateB = getGateOtherCell(stage.gateEdge)

      if (isSameCell(cell, gateA) || isSameCell(cell, gateB)) {
        continue
      }
    }

    const isStraight =
      cell.x - prev.x === next.x - cell.x &&
      cell.y - prev.y === next.y - cell.y

    allCandidates.push({
      cell,
      routeRatio: i / denom,
      isStraight,
    })
  }

  if (allCandidates.length === 0) {
    return []
  }

  const chosen: GridCell[] = []
  const straightCandidates = allCandidates.filter((item) => item.isStraight)

  // Prefer straightaway corridor cells so boosts feel fast instead of hitting immediate corners.
  pickSpacedPadCandidates(straightCandidates, desiredCount, chosen)

  if (chosen.length < desiredCount) {
    pickSpacedPadCandidates(allCandidates, desiredCount, chosen)
  }

  if (chosen.length === 0) {
    const fallback = straightCandidates[0] ?? allCandidates[0]

    chosen.push({ x: fallback.cell.x, y: fallback.cell.y })
  }

  return chosen
}

interface StageCandidateRecord {
  stage: MazeStage
  meetsFullQuality: boolean
  meetsBasicQuality: boolean
  keyBeatsBypass: boolean
  keyOffMainPath: boolean
  keyWellSpaced: boolean
  qualityScore: number
}

const getStageQualityTargets = (
  size: [number, number],
  options: { difficulty: MazeDifficulty; stageIndex: number },
): {
  minPathLen: number
  minTurns: number
  minInteriorCells: number
  maxConsecutivePerimeter: number
  minRealForks: number
} => {
  const [width] = size
  const { difficulty, stageIndex } = options
  let pathBonus = 2

  if (difficulty === "normal") {
    pathBonus = 3
  } else if (difficulty === "hard") {
    pathBonus = 4
  }

  let minTurns = 5

  if (width <= 5) {
    minTurns = 2
  } else if (difficulty === "easy") {
    minTurns = 3
  } else if (difficulty === "normal") {
    minTurns = 4
  }

  let minRealForks = 3

  if (width <= 5) {
    minRealForks = 1
  } else if (difficulty === "easy") {
    minRealForks = stageIndex === 0 ? 1 : 2
  } else if (stageIndex === 0) {
    minRealForks = 2
  }

  return {
    minPathLen: width + pathBonus,
    minTurns,
    minInteriorCells: Math.max(2, Math.floor((width - 2) * 0.6)),
    maxConsecutivePerimeter: Math.max(4, Math.ceil(width * 0.55)),
    minRealForks,
  }
}

const isBetterStageCandidate = (
  candidate: StageCandidateRecord,
  currentBest: StageCandidateRecord,
): boolean => {
  if (candidate.meetsFullQuality !== currentBest.meetsFullQuality) {
    return candidate.meetsFullQuality
  }

  if (candidate.meetsBasicQuality !== currentBest.meetsBasicQuality) {
    return candidate.meetsBasicQuality
  }

  const candHasGate = candidate.stage.gateEdge !== null
  const bestHasGate = currentBest.stage.gateEdge !== null

  if (candHasGate !== bestHasGate) {
    return candHasGate
  }

  if (candidate.keyBeatsBypass !== currentBest.keyBeatsBypass) {
    return candidate.keyBeatsBypass
  }

  if (candidate.keyOffMainPath !== currentBest.keyOffMainPath) {
    return candidate.keyOffMainPath
  }

  if (candidate.keyWellSpaced !== currentBest.keyWellSpaced) {
    return candidate.keyWellSpaced
  }

  return candidate.qualityScore > currentBest.qualityScore
}

const buildSingleStage = (
  stageIndex: number,
  size: [number, number],
  options: { difficulty: MazeDifficulty; rng: () => number },
): MazeStage => {
  const [width, height] = size
  const { difficulty, rng } = options
  const wantGate = stageIndex >= 2
  const targets = getStageQualityTargets(size, { difficulty, stageIndex })
  let desiredPads = 0

  if (stageIndex >= 3) {
    desiredPads = 2
  } else if (stageIndex >= 1) {
    desiredPads = 1
  }

  const maxAttempts = wantGate ? 28 : 22
  const minEvalAttempts = 8

  let bestRecord: StageCandidateRecord | null = null

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const cells = generatePerfectMazeCells(width, height, rng)
    const startY = Math.floor(rng() * height)
    const exitY = Math.floor(rng() * height)
    const start: GridCell = { x: 0, y: startY }
    const exit: GridCell = { x: width - 1, y: exitY }

    const baseStage = {
      width,
      height,
      cells,
      start,
      exit,
      gateEdge: null as GateEdge | null,
      keyCell: null as GridCell | null,
    }

    let selection: ShortcutSelection | null = null

    if (wantGate) {
      selection = chooseShortcutGateAndKey(baseStage, rng)

      if (selection !== null) {
        baseStage.gateEdge = selection.gateEdge
        baseStage.keyCell = selection.keyCell
      }
    }

    addBraidedLoops(baseStage, {
      targetRatio: BRAID_RATIO_BY_DIFFICULTY[difficulty],
      minGateSaving:
        selection === null ? 0 : Math.max(2, Math.min(4, selection.saving)),
      minBaseDist: width + 2,
      rng,
    })

    const lockedDists = computeBfsDistances(baseStage, false)
    const unlockedDists = computeBfsDistances(baseStage, true)
    const startIdx = getCellIndex(width, start.x, start.y)
    const baseShortestDist = lockedDists[startIdx]
    const shortcutShortestDist = unlockedDists[startIdx]
    const basePath = findShortestPath(baseStage, {
      from: start,
      to: exit,
      unlockedGate: false,
    })
    const routing = analyzePathRouting(baseStage, basePath)
    const meetsBasicQuality =
      baseShortestDist >= width + 2 && routing.turns >= 2
    const meetsFullQuality =
      baseShortestDist >= targets.minPathLen &&
      routing.turns >= targets.minTurns &&
      routing.interiorCells >= targets.minInteriorCells &&
      routing.maxConsecutivePerimeter <= targets.maxConsecutivePerimeter &&
      routing.realForks >= targets.minRealForks

    let keyAndGateShortestDist = baseShortestDist
    let keyOffMainPath = false
    let keyWellSpaced = false

    if (baseStage.keyCell !== null && baseStage.gateEdge !== null) {
      const keyIdx = getCellIndex(
        width,
        baseStage.keyCell.x,
        baseStage.keyCell.y,
      )
      const fromKeyLocked = computeBfsDistancesFrom(
        baseStage,
        baseStage.keyCell,
        false,
      )
      const startToKey = fromKeyLocked[startIdx]
      const gateOther = getGateOtherCell(baseStage.gateEdge)
      const gateAIdx = getCellIndex(
        width,
        baseStage.gateEdge.x,
        baseStage.gateEdge.y,
      )
      const gateBIdx = getCellIndex(width, gateOther.x, gateOther.y)
      const nearestGateDist = Math.min(
        fromKeyLocked[gateAIdx],
        fromKeyLocked[gateBIdx],
      )
      const keyToExitLocked = lockedDists[keyIdx]
      const keyToExit = unlockedDists[keyIdx]

      if (startToKey >= 0 && keyToExit >= 0) {
        keyAndGateShortestDist = startToKey + keyToExit
      }

      if (startToKey >= 0 && keyToExitLocked >= 0) {
        keyOffMainPath = startToKey + keyToExitLocked > baseShortestDist
      }

      keyWellSpaced =
        startToKey >= Math.max(3, Math.floor(baseShortestDist * 0.22)) &&
        nearestGateDist >= 3
    }

    let maxDist = baseShortestDist

    for (const d of lockedDists) {
      if (d > maxDist) {
        maxDist = d
      }
    }

    const speedPads = placeSpeedPads(baseStage, desiredPads)
    const candidate: MazeStage = {
      index: stageIndex,
      name: STAGE_NAMES[stageIndex] ?? `Garden ${stageIndex + 1}`,
      width,
      height,
      cells: baseStage.cells,
      start,
      exit,
      speedPads,
      keyCell: baseStage.keyCell,
      gateEdge: baseStage.gateEdge,
      baseShortestDist,
      shortcutShortestDist,
      keyAndGateShortestDist,
      maxDist: Math.max(1, maxDist),
    }

    const keyBeatsBypass =
      baseStage.keyCell !== null &&
      keyAndGateShortestDist < baseShortestDist &&
      shortcutShortestDist < baseShortestDist - 1
    const gateSaving = wantGate ? baseShortestDist - shortcutShortestDist : 0
    const qualityScore =
      routing.realForks * 14 +
      routing.interiorRatio * 30 -
      routing.maxConsecutivePerimeter * 4 +
      Math.min(routing.turns, 12) * 3 +
      baseShortestDist * 1.5 +
      gateSaving * 6
    const record: StageCandidateRecord = {
      stage: candidate,
      meetsFullQuality,
      meetsBasicQuality,
      keyBeatsBypass,
      keyOffMainPath,
      keyWellSpaced,
      qualityScore,
    }

    if (bestRecord === null || isBetterStageCandidate(record, bestRecord)) {
      bestRecord = record
    }

    // Evaluate at least minEvalAttempts candidates so we pick the strongest layout, not the first barely-passing one.
    if (
      attempt + 1 >= minEvalAttempts &&
      bestRecord.meetsFullQuality &&
      (!wantGate ||
        (bestRecord.keyBeatsBypass &&
          bestRecord.keyOffMainPath &&
          bestRecord.keyWellSpaced))
    ) {
      return bestRecord.stage
    }
  }

  if (bestRecord !== null) {
    return bestRecord.stage
  }

  return buildSingleStageFallback(stageIndex, size, rng)
}

const buildSingleStageFallback = (
  stageIndex: number,
  size: [number, number],
  rng: () => number,
): MazeStage => {
  const [width, height] = size
  const cells = generatePerfectMazeCells(width, height, rng)
  const start: GridCell = { x: 0, y: Math.floor(height / 2) }
  const exit: GridCell = { x: width - 1, y: Math.floor(height / 2) }
  const baseStage = {
    width,
    height,
    cells,
    start,
    exit,
    gateEdge: null as GateEdge | null,
    keyCell: null as GridCell | null,
  }
  const lockedDists = computeBfsDistances(baseStage, false)
  const baseShortestDist = lockedDists[getCellIndex(width, start.x, start.y)]
  let maxDist = baseShortestDist

  for (const d of lockedDists) {
    if (d > maxDist) {
      maxDist = d
    }
  }

  return {
    index: stageIndex,
    name: STAGE_NAMES[stageIndex] ?? `Garden ${stageIndex + 1}`,
    width,
    height,
    cells,
    start,
    exit,
    speedPads: [],
    keyCell: null,
    gateEdge: null,
    baseShortestDist,
    shortcutShortestDist: baseShortestDist,
    keyAndGateShortestDist: baseShortestDist,
    maxDist: Math.max(1, maxDist),
  }
}

export const generateRelayStages = (
  seed: number,
  stageCount: number,
  difficulty: MazeDifficulty,
): MazeStage[] => {
  const safeCount = Math.max(1, Math.min(7, Math.floor(stageCount)))
  const dims = getStageDimensions(safeCount, difficulty)
  const rng = createMulberry32(seed)
  const stages: MazeStage[] = []

  for (let i = 0; i < safeCount; i += 1) {
    stages.push(buildSingleStage(i, dims[i], { difficulty, rng }))
  }

  return stages
}

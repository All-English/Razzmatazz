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
  easy: 0.14,
  normal: 0.1,
  hard: 0.08,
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

const computeBfsDistancesFromCells = (
  stage: Pick<MazeStage, "width" | "height" | "cells" | "gateEdge">,
  sources: readonly GridCell[],
  unlockedGate = false,
): number[] => {
  const total = stage.width * stage.height
  const dist = new Array<number>(total).fill(-1)
  const queueX = new Array<number>(total)
  const queueY = new Array<number>(total)
  let head = 0
  let tail = 0

  for (const source of sources) {
    if (!isInBounds(stage, source)) {
      continue
    }

    const idx = getCellIndex(stage.width, source.x, source.y)

    if (dist[idx] !== -1) {
      continue
    }

    dist[idx] = 0
    queueX[tail] = source.x
    queueY[tail] = source.y
    tail += 1
  }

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

export const computeBfsDistancesFrom = (
  stage: Pick<MazeStage, "width" | "height" | "cells" | "gateEdge">,
  target: GridCell,
  unlockedGate = false,
): number[] => computeBfsDistancesFromCells(stage, [target], unlockedGate)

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

const GROWING_TREE_NEWEST_BIAS_BY_DIFFICULTY: Record<MazeDifficulty, number> = {
  easy: 0.65,
  normal: 0.78,
  hard: 0.82,
}

const ROUTE_SIM_BASE_SPEED = 4.2

const ROUTE_SIM_BOOST_MULTIPLIER = 1.65

const ROUTE_SIM_BOOST_DURATION_SEC = 1.25

export interface RouteTimeEstimate {
  stageTimeSec: number
  effectiveTimeSec: number
  padsHit: number
}

export const estimateRouteTimeSec = (
  path: readonly GridCell[],
  pads: readonly GridCell[],
  options?: {
    baseSpeed?: number
    boostMultiplier?: number
    boostDurationSec?: number
    includeCarryover?: boolean
  },
): RouteTimeEstimate => {
  const baseSpeed = options?.baseSpeed ?? ROUTE_SIM_BASE_SPEED
  const boostMultiplier =
    options?.boostMultiplier ?? ROUTE_SIM_BOOST_MULTIPLIER
  const boostDurationSec =
    options?.boostDurationSec ?? ROUTE_SIM_BOOST_DURATION_SEC
  const includeCarryover = options?.includeCarryover ?? false
  const boostSpeed = baseSpeed * boostMultiplier
  const usedPadIndices = new Set<number>()
  let boostLeft = 0
  let timeSec = 0
  let padsHit = 0

  for (let i = 0; i < path.length - 1; i += 1) {
    const cell = path[i]

    for (let p = 0; p < pads.length; p += 1) {
      if (!usedPadIndices.has(p) && isSameCell(cell, pads[p])) {
        usedPadIndices.add(p)
        padsHit += 1
        boostLeft = boostDurationSec
      }
    }

    if (boostLeft <= 0) {
      timeSec += 1 / baseSpeed
    } else {
      const boostedDist = boostLeft * boostSpeed

      if (boostedDist >= 1) {
        const dt = 1 / boostSpeed

        timeSec += dt
        boostLeft = Math.max(0, boostLeft - dt)
      } else {
        timeSec += boostLeft + (1 - boostedDist) / baseSpeed
        boostLeft = 0
      }
    }
  }

  const carrySaving = includeCarryover ? boostLeft * (boostMultiplier - 1) : 0

  return {
    stageTimeSec: timeSec,
    effectiveTimeSec: timeSec - carrySaving,
    padsHit,
  }
}

export interface DeadEndBranchStats {
  totalTraps: number
  shallowTraps: number
  deepTraps: number
  deepTraps4to6: number
  deceptiveDeepTraps: number
  maxTrapDepth: number
}

export const analyzeDeadEndBranches = (
  stage: Pick<MazeStage, "width" | "height" | "cells" | "gateEdge" | "exit">,
  openPath: readonly GridCell[],
  keyCell: GridCell | null = null,
): DeadEndBranchStats => {
  const pathSet = new Set(
    openPath.map((c) => getCellIndex(stage.width, c.x, c.y)),
  )
  const keyIdx =
    keyCell === null
      ? -1
      : getCellIndex(stage.width, keyCell.x, keyCell.y)
  const seen = new Set<number>()
  let totalTraps = 0
  let shallowTraps = 0
  let deepTraps = 0
  let deepTraps4to6 = 0
  let deceptiveDeepTraps = 0
  let maxTrapDepth = 0

  for (let y = 0; y < stage.height; y += 1) {
    for (let x = 0; x < stage.width; x += 1) {
      const startIdx = getCellIndex(stage.width, x, y)

      if (pathSet.has(startIdx) || seen.has(startIdx)) {
        continue
      }

      const comp: GridCell[] = [{ x, y }]
      const entryIndices = new Set<number>()
      let containsKey = false
      let head = 0

      seen.add(startIdx)

      while (head < comp.length) {
        const cur = comp[head]
        const curIdx = getCellIndex(stage.width, cur.x, cur.y)

        head += 1

        if (curIdx === keyIdx) {
          containsKey = true
        }

        for (const dir of DIRECTIONS) {
          const next = { x: cur.x + DIR_DX[dir], y: cur.y + DIR_DY[dir] }

          if (!isInBounds(stage, next)) {
            continue
          }

          if (
            !canMoveBetween(stage, {
              from: cur,
              to: next,
              unlockedGate: false,
            })
          ) {
            continue
          }

          const nIdx = getCellIndex(stage.width, next.x, next.y)

          if (pathSet.has(nIdx)) {
            entryIndices.add(nIdx)
          } else if (!seen.has(nIdx)) {
            seen.add(nIdx)
            comp.push(next)
          }
        }
      }

      if (entryIndices.size !== 1 || containsKey) {
        continue
      }

      totalTraps += 1

      const [entryIdx] = entryIndices
      const entryCell: GridCell = {
        x: entryIdx % stage.width,
        y: Math.floor(entryIdx / stage.width),
      }
      const compSet = new Set(
        comp.map((c) => getCellIndex(stage.width, c.x, c.y)),
      )
      const distMap = new Map<number, number>([[entryIdx, 0]])
      const queue: GridCell[] = [entryCell]
      let qHead = 0
      let compMaxDepth = 0
      let deepestTips: GridCell[] = []

      while (qHead < queue.length) {
        const cur = queue[qHead]
        const curD = distMap.get(getCellIndex(stage.width, cur.x, cur.y)) ?? 0

        qHead += 1

        if (curD > compMaxDepth) {
          compMaxDepth = curD
          deepestTips = [cur]
        } else if (curD === compMaxDepth && curD > 0) {
          deepestTips.push(cur)
        }

        for (const dir of DIRECTIONS) {
          const next = { x: cur.x + DIR_DX[dir], y: cur.y + DIR_DY[dir] }

          if (!isInBounds(stage, next)) {
            continue
          }

          const nIdx = getCellIndex(stage.width, next.x, next.y)

          if (!compSet.has(nIdx) || distMap.has(nIdx)) {
            continue
          }

          if (
            !canMoveBetween(stage, {
              from: cur,
              to: next,
              unlockedGate: false,
            })
          ) {
            continue
          }

          distMap.set(nIdx, curD + 1)
          queue.push(next)
        }
      }

      if (compMaxDepth > maxTrapDepth) {
        maxTrapDepth = compMaxDepth
      }

      if (compMaxDepth <= 2) {
        shallowTraps += 1
      } else if (compMaxDepth >= 4) {
        deepTraps += 1

        if (compMaxDepth <= 6) {
          deepTraps4to6 += 1
        }

        const entryExitDist =
          Math.abs(entryCell.x - stage.exit.x) +
          Math.abs(entryCell.y - stage.exit.y)
        const headsTowardExit = deepestTips.some((tip) => {
          const tipExitDist =
            Math.abs(tip.x - stage.exit.x) + Math.abs(tip.y - stage.exit.y)

          return tip.x > entryCell.x || tipExitDist < entryExitDist
        })

        if (headsTowardExit) {
          deceptiveDeepTraps += 1
        }
      }
    }
  }

  return {
    totalTraps,
    shallowTraps,
    deepTraps,
    deepTraps4to6,
    deceptiveDeepTraps,
    maxTrapDepth,
  }
}

const getDeadEndStemLength = (
  stage: Pick<MazeStage, "width" | "height" | "cells">,
  startCell: GridCell,
): number => {
  if (countCellWalls(stage, startCell) < 3) {
    return 0
  }

  let length = 1
  let prev: GridCell = startCell
  let current: GridCell | null = null

  for (const dir of DIRECTIONS) {
    if (!hasWall(stage, startCell, dir)) {
      const next = {
        x: startCell.x + DIR_DX[dir],
        y: startCell.y + DIR_DY[dir],
      }

      if (isInBounds(stage, next)) {
        current = next

        break
      }
    }
  }

  while (current !== null && length < 8) {
    if (countCellWalls(stage, current) < 2) {
      break
    }

    length += 1

    if (countCellWalls(stage, current) >= 3) {
      break
    }

    let nextStep: GridCell | null = null

    for (const dir of DIRECTIONS) {
      if (hasWall(stage, current, dir)) {
        continue
      }

      const candidate = {
        x: current.x + DIR_DX[dir],
        y: current.y + DIR_DY[dir],
      }

      if (!isInBounds(stage, candidate) || isSameCell(candidate, prev)) {
        continue
      }

      nextStep = candidate

      break
    }

    prev = current
    current = nextStep
  }

  return length
}

const STRAIGHT_CARVE_BIAS = 0.4

interface ActiveCarveCell extends GridCell {
  prevDir: Direction | null
}

const generatePerfectMazeCells = (
  size: { width: number; height: number },
  rng: () => number,
  difficulty: MazeDifficulty = "normal",
): number[] => {
  const { width, height } = size
  const total = width * height
  const cells = new Array<number>(total).fill(ALL_WALLS)
  const visited = new Array<boolean>(total).fill(false)
  const newestBias = GROWING_TREE_NEWEST_BIAS_BY_DIFFICULTY[difficulty]
  const active: ActiveCarveCell[] = [
    { x: Math.floor(width / 2), y: Math.floor(height / 2), prevDir: null },
  ]

  visited[getCellIndex(width, active[0].x, active[0].y)] = true

  // Mixed Growing Tree with straight-line momentum avoids both Great Walls and choppy zigzags.
  while (active.length > 0) {
    const activeIdx =
      rng() < newestBias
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

    const straightPick =
      current.prevDir !== null
        ? neighbors.find((item) => item.dir === current.prevDir)
        : undefined
    const pick =
      straightPick !== undefined && rng() < STRAIGHT_CARVE_BIAS
        ? straightPick
        : neighbors[Math.floor(rng() * neighbors.length)]

    carvePassage(cells, width, { from: current, dir: pick.dir })
    visited[getCellIndex(width, pick.cell.x, pick.cell.y)] = true
    active.push({ x: pick.cell.x, y: pick.cell.y, prevDir: pick.dir })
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
  keySaving: number
  keyTotalDist: number
  offMainPath: boolean
  nearestGateDist: number
  manhattanGate: number
  distFromOpen: number
  startToKey: number
  detourCost: number
}

interface KeyPickContext {
  gateEdge: GateEdge
  distFromStartLocked: number[]
  distToExitLocked: number[]
  distFromOpenPath: number[]
  baseDist: number
}

interface KeyPickResult {
  keyCell: GridCell
  keyTotalDist: number
  keyGain: number
  offMainPath: boolean
  nearestGateDist: number
  manhattanGate: number
  distFromOpen: number
  startToKey: number
  detourCost: number
  isPassThrough: boolean
  isDeadEnd: boolean
  backtracksToStart: boolean
}

interface KeyEvalOptions {
  minGateDist: number
  minManhattanGate: number
  minStartDist: number
  maxStartDist: number
  minDetour: number
  minManhattanStart: number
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

const countCellWalls = (
  stage: Pick<MazeStage, "width" | "height" | "cells">,
  cell: GridCell,
): number => {
  const mask =
    stage.cells[getCellIndex(stage.width, cell.x, cell.y)] ?? ALL_WALLS
  let walls = 0

  for (const dir of DIRECTIONS) {
    if ((mask & DIR_BIT[dir]) !== 0) {
      walls += 1
    }
  }

  return walls
}

const getLongestInteriorWallSpan = (
  stage: Pick<MazeStage, "width" | "height" | "cells">,
): number => {
  let maxSpan = 0

  for (let x = 0; x < stage.width - 1; x += 1) {
    let run = 0

    for (let y = 0; y < stage.height; y += 1) {
      if (hasWall(stage, { x, y }, "E")) {
        run += 1

        if (run > maxSpan) {
          maxSpan = run
        }
      } else {
        run = 0
      }
    }
  }

  for (let y = 0; y < stage.height - 1; y += 1) {
    let run = 0

    for (let x = 0; x < stage.width; x += 1) {
      if (hasWall(stage, { x, y }, "S")) {
        run += 1

        if (run > maxSpan) {
          maxSpan = run
        }
      } else {
        run = 0
      }
    }
  }

  return maxSpan
}

const findLongInteriorWallCandidates = (
  stage: Pick<MazeStage, "width" | "height" | "cells">,
): GateEdge[] => {
  const maxVert = stage.height <= 5 ? 3 : 4
  const maxHoriz = Math.min(4, Math.floor(stage.width * 0.5))
  const candidates: GateEdge[] = []

  const pushMiddleThird = (run: GateEdge[], limit: number) => {
    if (run.length <= limit) {
      return
    }

    const start = Math.floor(run.length / 3)
    const end = Math.max(start + 1, Math.ceil((run.length * 2) / 3))

    for (let i = start; i < end; i += 1) {
      candidates.push(run[i])
    }
  }

  for (let x = 0; x < stage.width - 1; x += 1) {
    let run: GateEdge[] = []

    for (let y = 0; y < stage.height; y += 1) {
      if (hasWall(stage, { x, y }, "E")) {
        run.push({ x, y, dir: "E" })
      } else {
        pushMiddleThird(run, maxVert)
        run = []
      }
    }

    pushMiddleThird(run, maxVert)
  }

  for (let y = 0; y < stage.height - 1; y += 1) {
    let run: GateEdge[] = []

    for (let x = 0; x < stage.width; x += 1) {
      if (hasWall(stage, { x, y }, "S")) {
        run.push({ x, y, dir: "S" })
      } else {
        pushMiddleThird(run, maxHoriz)
        run = []
      }
    }

    pushMiddleThird(run, maxHoriz)
  }

  return candidates
}

const getLongestStraightRun = (path: GridCell[]): number => {
  if (path.length < 2) {
    return path.length
  }

  let best = 1
  let run = 1
  let prevDx = path[1].x - path[0].x
  let prevDy = path[1].y - path[0].y

  for (let i = 2; i < path.length; i += 1) {
    const dx = path[i].x - path[i - 1].x
    const dy = path[i].y - path[i - 1].y

    if (dx === prevDx && dy === prevDy) {
      run += 1
    } else {
      prevDx = dx
      prevDy = dy
      run = 1
    }

    if (run > best) {
      best = run
    }
  }

  return best
}

const computeOffPathMetrics = (
  stage: Pick<MazeStage, "width" | "height" | "cells" | "gateEdge">,
  openPath: GridCell[],
  keyPath: GridCell[] | null,
): { maxOffPathPct: number; unusedCellsPct: number } => {
  const total = stage.width * stage.height
  const primarySet = new Set<number>()

  for (const c of openPath) {
    primarySet.add(getCellIndex(stage.width, c.x, c.y))
  }

  if (keyPath !== null) {
    for (const c of keyPath) {
      primarySet.add(getCellIndex(stage.width, c.x, c.y))
    }
  }

  const seen = new Set<number>()
  let maxComp = 0

  for (let y = 0; y < stage.height; y += 1) {
    for (let x = 0; x < stage.width; x += 1) {
      const idx = getCellIndex(stage.width, x, y)

      if (primarySet.has(idx) || seen.has(idx)) {
        continue
      }

      const queue: GridCell[] = [{ x, y }]
      let head = 0

      seen.add(idx)

      while (head < queue.length) {
        const cur = queue[head]

        head += 1

        for (const dir of DIRECTIONS) {
          const next = { x: cur.x + DIR_DX[dir], y: cur.y + DIR_DY[dir] }

          if (!isInBounds(stage, next)) {
            continue
          }

          const nIdx = getCellIndex(stage.width, next.x, next.y)

          if (primarySet.has(nIdx) || seen.has(nIdx)) {
            continue
          }

          if (
            !canMoveBetween(stage, {
              from: cur,
              to: next,
              unlockedGate: false,
            })
          ) {
            continue
          }

          seen.add(nIdx)
          queue.push(next)
        }
      }

      if (queue.length > maxComp) {
        maxComp = queue.length
      }
    }
  }

  const dist = new Array<number>(total).fill(-1)
  const q2: GridCell[] = []

  for (const idx of primarySet) {
    dist[idx] = 0
    q2.push({ x: idx % stage.width, y: Math.floor(idx / stage.width) })
  }

  let head2 = 0

  while (head2 < q2.length) {
    const cur = q2[head2]

    head2 += 1
    const d = dist[getCellIndex(stage.width, cur.x, cur.y)]

    for (const dir of DIRECTIONS) {
      const next = { x: cur.x + DIR_DX[dir], y: cur.y + DIR_DY[dir] }

      if (!isInBounds(stage, next)) {
        continue
      }

      const nIdx = getCellIndex(stage.width, next.x, next.y)

      if (dist[nIdx] !== -1) {
        continue
      }

      if (
        !canMoveBetween(stage, {
          from: cur,
          to: next,
          unlockedGate: stage.gateEdge !== null,
        })
      ) {
        continue
      }

      dist[nIdx] = d + 1
      q2.push(next)
    }
  }

  let far = 0

  for (const d of dist) {
    if (d > 2 || d === -1) {
      far += 1
    }
  }

  return {
    maxOffPathPct: maxComp / total,
    unusedCellsPct: far / total,
  }
}

const isSmoothPassThroughKey = (
  stage: Pick<MazeStage, "width" | "height" | "cells" | "gateEdge">,
  keyCell: GridCell,
  dists: { fromStart: number[]; toGate: number[]; startToKey: number; gateDist: number },
): boolean => {
  const incoming: number[] = []
  const outgoing: number[] = []

  for (const dir of DIRECTIONS) {
    const next = { x: keyCell.x + DIR_DX[dir], y: keyCell.y + DIR_DY[dir] }

    if (!isInBounds(stage, next)) {
      continue
    }

    if (
      !canMoveBetween(stage, { from: keyCell, to: next, unlockedGate: false })
    ) {
      continue
    }

    const nIdx = getCellIndex(stage.width, next.x, next.y)

    if (dists.fromStart[nIdx] === dists.startToKey - 1) {
      incoming.push(nIdx)
    }

    if (dists.toGate[nIdx] === dists.gateDist - 1) {
      outgoing.push(nIdx)
    }
  }

  for (const inIdx of incoming) {
    for (const outIdx of outgoing) {
      if (inIdx !== outIdx) {
        return true
      }
    }
  }

  return false
}

const pickBestKeyCell = (
  stage: Pick<MazeStage, "width" | "height" | "cells" | "start" | "exit">,
  context: KeyPickContext,
): KeyPickResult | null => {
  const {
    gateEdge,
    distFromStartLocked,
    distToExitLocked,
    distFromOpenPath,
    baseDist,
  } = context
  const probeStage = { ...stage, gateEdge }
  const unlockedToExit = computeBfsDistancesFrom(probeStage, stage.exit, true)
  const gateOther = getGateOtherCell(gateEdge)
  const startIdx = getCellIndex(stage.width, stage.start.x, stage.start.y)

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

        const manhattanStart =
          Math.abs(x - stage.start.x) + Math.abs(y - stage.start.y)

        if (manhattanStart < opts.minManhattanStart) {
          continue
        }

        const manhattanGate = Math.min(
          Math.abs(x - gateEdge.x) + Math.abs(y - gateEdge.y),
          Math.abs(x - gateOther.x) + Math.abs(y - gateOther.y),
        )

        if (manhattanGate < opts.minManhattanGate) {
          continue
        }

        const idx = getCellIndex(stage.width, x, y)
        const startToKey = distFromStartLocked[idx]
        const keyToExitUnlocked = unlockedToExit[idx]
        const keyToExitLocked = distToExitLocked[idx]
        const distFromOpen = Math.max(0, distFromOpenPath[idx])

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

        const backtracksToStart =
          startToKey + unlockedToExit[startIdx] <= keyToExitUnlocked + 1

        const keyGain = keyToExitLocked - keyToExitUnlocked

        if (keyGain < 2) {
          continue
        }

        const distA = distToGateA[idx]
        const distB = distToGateB[idx]
        const nearestGateDist = Math.min(distA, distB)

        if (nearestGateDist < opts.minGateDist) {
          continue
        }

        const totalViaKey = startToKey + keyToExitUnlocked
        const routeSaving = baseDist - totalViaKey

        if (opts.requireBeatsBypass && routeSaving <= 0) {
          continue
        }

        const toGate = distA <= distB ? distToGateA : distToGateB
        const isDeadEnd = countCellWalls(stage, candidate) >= 3
        const isPassThrough =
          !isDeadEnd &&
          isSmoothPassThroughKey(probeStage, candidate, {
            fromStart: distFromStartLocked,
            toGate,
            startToKey,
            gateDist: nearestGateDist,
          })

        // Time-balanced Key vs. Bypass scoring: target 4-5 cell savings to match a 1.25s speed pad.
        const offPathBonus = offMainPath ? 24 : 0
        let savingScore = -Math.min(28, Math.max(0, routeSaving - 6) * 10)

        if (routeSaving === 4 || routeSaving === 5) {
          savingScore = 44
        } else if (routeSaving === 3 || routeSaving === 6) {
          savingScore = 30
        } else if (routeSaving === 2) {
          savingScore = 14
        } else if (routeSaving === 1) {
          savingScore = -4
        }

        let detourScore = -18

        if (detourCost >= 4 && detourCost <= 10) {
          detourScore = 36
        } else if (detourCost === 3) {
          detourScore = 14
        } else if (detourCost > 10) {
          detourScore = Math.max(8, 36 - (detourCost - 10) * 3)
        }

        let openWingScore = -16

        if (distFromOpen >= 3) {
          openWingScore = 28
        } else if (distFromOpen === 2) {
          openWingScore = 14
        }

        const targetStartDist = Math.round(baseDist * 0.48)
        const score =
          offPathBonus +
          savingScore +
          detourScore +
          openWingScore +
          (isPassThrough ? 4 : 0) +
          (backtracksToStart ? -12 : 0) +
          (manhattanStart <= 2 ? -24 : 0) +
          Math.min(nearestGateDist, 9) * 5 +
          Math.min(manhattanGate, 6) * 7 +
          Math.min(keyGain, 10) * 1.5 -
          Math.abs(startToKey - targetStartDist) * 1.2

        if (bestCandidate === null || score > bestCandidate.score) {
          bestCandidate = {
            keyCell: candidate,
            keyTotalDist: totalViaKey,
            keyGain,
            offMainPath,
            nearestGateDist,
            manhattanGate,
            distFromOpen,
            startToKey,
            detourCost,
            isPassThrough,
            isDeadEnd,
            backtracksToStart,
            score,
          }
        }
      }
    }

    return bestCandidate
  }

  const targetGateSteps = stage.width >= 11 ? 6 : 5
  const targetGateManhattan = stage.width >= 11 ? 4 : 3

  const best =
    evaluateCandidates({
      minGateDist: targetGateSteps,
      minManhattanGate: targetGateManhattan,
      minStartDist: Math.max(4, Math.floor(baseDist * 0.22)),
      maxStartDist: Math.ceil(baseDist * 0.85),
      minDetour: 4,
      minManhattanStart: 3,
      requireOffMainPath: true,
      requireBeatsBypass: true,
    }) ??
    evaluateCandidates({
      minGateDist: 5,
      minManhattanGate: 3,
      minStartDist: Math.max(3, Math.floor(baseDist * 0.22)),
      maxStartDist: Math.ceil(baseDist * 0.85),
      minDetour: 3,
      minManhattanStart: 3,
      requireOffMainPath: true,
      requireBeatsBypass: true,
    }) ??
    evaluateCandidates({
      minGateDist: 4,
      minManhattanGate: 3,
      minStartDist: Math.max(3, Math.floor(baseDist * 0.22)),
      maxStartDist: Math.ceil(baseDist * 0.88),
      minDetour: 2,
      minManhattanStart: 2,
      requireOffMainPath: true,
      requireBeatsBypass: true,
    }) ??
    evaluateCandidates({
      minGateDist: 3,
      minManhattanGate: 2,
      minStartDist: Math.max(3, Math.floor(baseDist * 0.22)),
      maxStartDist: baseDist,
      minDetour: 1,
      minManhattanStart: 2,
      requireOffMainPath: true,
      requireBeatsBypass: true,
    }) ??
    evaluateCandidates({
      minGateDist: 2,
      minManhattanGate: 1,
      minStartDist: Math.max(3, Math.floor(baseDist * 0.22)),
      maxStartDist: baseDist,
      minDetour: 0,
      minManhattanStart: 1,
      requireOffMainPath: true,
      requireBeatsBypass: true,
    }) ??
    evaluateCandidates({
      minGateDist: 1,
      minManhattanGate: 1,
      minStartDist: 1,
      maxStartDist: baseDist,
      minDetour: 0,
      minManhattanStart: 1,
      requireOffMainPath: false,
      requireBeatsBypass: true,
    }) ??
    evaluateCandidates({
      minGateDist: 1,
      minManhattanGate: 1,
      minStartDist: 1,
      maxStartDist: baseDist,
      minDetour: 0,
      minManhattanStart: 1,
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
        manhattanGate: best.manhattanGate,
        distFromOpen: best.distFromOpen,
        startToKey: best.startToKey,
        detourCost: best.detourCost,
        isPassThrough: best.isPassThrough,
        isDeadEnd: best.isDeadEnd,
        backtracksToStart: best.backtracksToStart,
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

  const openPath = findShortestPath(baseProbe, {
    from: stage.start,
    to: stage.exit,
    unlockedGate: false,
  })
  const openPathSet = new Set(
    openPath.map((c) => getCellIndex(stage.width, c.x, c.y)),
  )
  const distFromOpenPath = computeBfsDistancesFromCells(
    baseProbe,
    openPath,
    false,
  )

  const runPass = (floors: {
    minGateToExit: number
    minGateToStart: number
  }): ShortcutSelection | null => {
    const { minGateToExit, minGateToStart } = floors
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

      if (
        Math.min(startA, startB) < minGateToStart ||
        Math.min(exitA, exitB) < minGateToExit
      ) {
        continue
      }

      // Distance using this gate edge in either direction.
      const unlockedDist = Math.min(startA + 1 + exitB, startB + 1 + exitA)
      const saving = baseDist - unlockedDist

      if (saving < 3 || unlockedDist < 3) {
        continue
      }

      const pickedKey = pickBestKeyCell(stage, {
        gateEdge,
        distFromStartLocked,
        distToExitLocked,
        distFromOpenPath,
        baseDist,
      })

      if (pickedKey === null) {
        continue
      }

      const gateProbe = { ...stage, gateEdge }
      const toKey = findShortestPath(gateProbe, {
        from: stage.start,
        to: pickedKey.keyCell,
        unlockedGate: false,
      })
      const keyToExit = findShortestPath(gateProbe, {
        from: pickedKey.keyCell,
        to: stage.exit,
        unlockedGate: true,
      })
      const keyPath = [...toKey, ...keyToExit.slice(1)]
      let sharedCells = 0

      for (const c of keyPath) {
        if (openPathSet.has(getCellIndex(stage.width, c.x, c.y))) {
          sharedCells += 1
        }
      }

      const overlapRatio = sharedCells / Math.max(1, keyPath.length)
      const centerX = stage.width * 0.5
      const centerY = stage.height * 0.5
      const edgeMidX = (gateEdge.x + other.x) * 0.5 + 0.5
      const edgeMidY = (gateEdge.y + other.y) * 0.5 + 0.5
      const centerBonus =
        (1 - Math.abs(edgeMidX - centerX) / centerX +
          (1 - Math.abs(edgeMidY - centerY) / centerY)) *
        0.5
      const graphBalance =
        1 -
        Math.abs(Math.min(startA, startB) - Math.min(exitA, exitB)) /
          Math.max(1, baseDist)
      const keySaving = baseDist - pickedKey.keyTotalDist
      const keyBeatsBypass = keySaving > 0 ? 28 : 0
      const offPathBonus = pickedKey.offMainPath ? 32 : 0
      const minStartReq = Math.max(3, Math.floor(baseDist * 0.22))
      const manhattanStart =
        Math.abs(pickedKey.keyCell.x - stage.start.x) +
        Math.abs(pickedKey.keyCell.y - stage.start.y)
      const reqGateDist = stage.width >= 11 ? 5 : 4
      const reqManhattanGate = stage.width >= 11 ? 4 : 3
      const wellSpacedKey =
        pickedKey.startToKey >= minStartReq &&
        manhattanStart >= 3 &&
        pickedKey.nearestGateDist >= reqGateDist &&
        pickedKey.manhattanGate >= reqManhattanGate &&
        pickedKey.detourCost >= 3
      let keySavingScore = -Math.min(24, Math.max(0, keySaving - 6) * 8)

      if (keySaving === 4 || keySaving === 5) {
        keySavingScore = 42
      } else if (keySaving === 3 || keySaving === 6) {
        keySavingScore = 28
      } else if (keySaving === 2) {
        keySavingScore = 12
      } else if (keySaving === 1) {
        keySavingScore = -4
      }

      let detourBonus = -14

      if (pickedKey.detourCost >= 4 && pickedKey.detourCost <= 10) {
        detourBonus = 28
      } else if (pickedKey.detourCost >= 3) {
        detourBonus = 12
      }

      let wingDepthBonus = -12

      if (pickedKey.distFromOpen >= 3) {
        wingDepthBonus = 24
      } else if (pickedKey.distFromOpen === 2) {
        wingDepthBonus = 12
      }

      const spacingBonus =
        (wellSpacedKey ? 64 : 0) +
        Math.min(pickedKey.nearestGateDist, 9) * 5 +
        Math.min(pickedKey.manhattanGate, 6) * 7 +
        (pickedKey.startToKey >= Math.max(4, Math.floor(baseDist * 0.25))
          ? 14
          : 0)
      const flowBonus =
        detourBonus +
        wingDepthBonus +
        (pickedKey.backtracksToStart ? -12 : 0) +
        Math.round((1 - overlapRatio) * 44) -
        (overlapRatio > 0.7 ? 18 : 0)
      const gateExitPenalty = Math.min(exitA, exitB) <= 1 ? -14 : 0
      const startNearPenalty = manhattanStart <= 2 ? -24 : 0
      const score =
        offPathBonus +
        keyBeatsBypass +
        spacingBonus +
        flowBonus +
        keySavingScore +
        Math.min(pickedKey.keyGain, 10) * 1.5 +
        graphBalance * 16 +
        centerBonus * 14 +
        gateExitPenalty +
        startNearPenalty

      if (best === null || score > best.score) {
        best = {
          gateEdge,
          keyCell: pickedKey.keyCell,
          saving,
          keySaving,
          keyTotalDist: pickedKey.keyTotalDist,
          offMainPath: pickedKey.offMainPath,
          nearestGateDist: pickedKey.nearestGateDist,
          manhattanGate: pickedKey.manhattanGate,
          distFromOpen: pickedKey.distFromOpen,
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
          keySaving: best.keySaving,
          keyTotalDist: best.keyTotalDist,
          offMainPath: best.offMainPath,
          nearestGateDist: best.nearestGateDist,
          manhattanGate: best.manhattanGate,
          distFromOpen: best.distFromOpen,
          startToKey: best.startToKey,
          detourCost: best.detourCost,
        }
  }

  const primaryExitFloor = stage.width >= 9 ? 3 : 2

  return (
    runPass({ minGateToExit: primaryExitFloor, minGateToStart: 2 }) ??
    (primaryExitFloor > 2
      ? runPass({ minGateToExit: 2, minGateToStart: 2 })
      : null) ??
    runPass({ minGateToExit: 1, minGateToStart: 2 }) ??
    runPass({ minGateToExit: 1, minGateToStart: 1 })
  )
}

const addBraidedLoops = (
  stage: Pick<
    MazeStage,
    "width" | "height" | "cells" | "start" | "exit" | "gateEdge" | "keyCell"
  >,
  options: {
    targetRatio: number
    minGateSaving: number
    minProtectedKeySaving: number
    minBaseDist: number
    difficulty: MazeDifficulty
    rng: () => number
  },
): void => {
  const {
    targetRatio,
    minGateSaving,
    minProtectedKeySaving,
    minBaseDist,
    difficulty,
    rng,
  } = options
  const isGateWall = (wall: GateEdge) =>
    stage.gateEdge !== null &&
    wall.x === stage.gateEdge.x &&
    wall.y === stage.gateEdge.y &&
    wall.dir === stage.gateEdge.dir
  const wallKey = (wall: GateEdge) => `${wall.x},${wall.y},${wall.dir}`

  const barrierWalls = findLongInteriorWallCandidates(stage).filter(
    (wall) => !isGateWall(wall),
  )
  const barrierKeys = new Set(barrierWalls.map(wallKey))
  const allClosed = listClosedInteriorWalls(stage).filter(
    (wall) => !isGateWall(wall) && !barrierKeys.has(wallKey(wall)),
  )
  const shallowDeadEndWalls: GateEdge[] = []
  const regularWalls: GateEdge[] = []
  const deepDeadEndWalls: GateEdge[] = []

  for (const wall of allClosed) {
    const cellA = { x: wall.x, y: wall.y }
    const cellB = getGateOtherCell(wall)
    const stemA = getDeadEndStemLength(stage, cellA)
    const stemB = getDeadEndStemLength(stage, cellB)
    const maxStem = Math.max(stemA, stemB)
    const touchesDeadEnd = stemA > 0 || stemB > 0

    if (difficulty !== "easy" && touchesDeadEnd) {
      if (maxStem >= 4) {
        deepDeadEndWalls.push(wall)
      } else if (maxStem <= 2) {
        shallowDeadEndWalls.push(wall)
      } else {
        regularWalls.push(wall)
      }
    } else {
      regularWalls.push(wall)
    }
  }

  shuffleInPlace(barrierWalls, rng)
  shuffleInPlace(shallowDeadEndWalls, rng)
  shuffleInPlace(regularWalls, rng)
  shuffleInPlace(deepDeadEndWalls, rng)

  const orderedWalls = [
    ...barrierWalls,
    ...shallowDeadEndWalls,
    ...regularWalls,
    ...deepDeadEndWalls,
  ]
  const targetOpenings = Math.max(
    barrierWalls.length > 0 ? 1 : 0,
    Math.floor((allClosed.length + barrierWalls.length) * targetRatio),
  )
  const startIdx = getCellIndex(stage.width, stage.start.x, stage.start.y)
  let opened = 0

  for (const wall of orderedWalls) {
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
        const minStartReq = Math.max(3, Math.floor(lockedDist * 0.22))

        if (
          startToKey < minStartReq ||
          keyToExitUnlocked < 0 ||
          lockedDist - (startToKey + keyToExitUnlocked) < minProtectedKeySaving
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

interface PadCandidate {
  cell: GridCell
  pathIdx: number
  routeRatio: number
  runwayAfter: number
  inSafeMargin: boolean
  onKeyPath: boolean
}

const pickSpacedPadCandidates = (
  pool: PadCandidate[],
  desiredCount: number,
  state: {
    chosen: PadCandidate[]
    minPathGap: number
    preferOffKeyPath: boolean
    maxOnKeyPads: number
  },
): void => {
  const { chosen, minPathGap, preferOffKeyPath, maxOnKeyPads } = state

  for (
    let i = chosen.length;
    i < desiredCount && chosen.length < desiredCount;
    i += 1
  ) {
    const targetRatio = (i + 1) / (desiredCount + 1)
    const onKeyCount = chosen.filter((c) => c.onKeyPath).length
    let best: { cand: PadCandidate; score: number } | null = null

    for (const candidate of pool) {
      if (candidate.onKeyPath && onKeyCount >= maxOnKeyPads) {
        continue
      }

      const tooClose = chosen.some(
        (existing) =>
          Math.abs(existing.pathIdx - candidate.pathIdx) < minPathGap,
      )

      if (tooClose) {
        continue
      }

      const keyBonus = preferOffKeyPath && !candidate.onKeyPath ? 18 : 0
      const marginBonus = candidate.inSafeMargin ? 10 : 0
      const score =
        candidate.runwayAfter * 10 +
        marginBonus +
        keyBonus -
        Math.abs(candidate.routeRatio - targetRatio) * 8

      if (best === null || score > best.score) {
        best = { cand: candidate, score }
      }
    }

    if (best !== null) {
      chosen.push(best.cand)
    }
  }
}

const placeSpeedPads = (
  stage: Pick<
    MazeStage,
    "width" | "height" | "cells" | "start" | "exit" | "gateEdge" | "keyCell"
  >,
  desiredCount: number,
  paths?: { openPath?: GridCell[]; keyPath?: GridCell[] | null },
): GridCell[] => {
  if (desiredCount <= 0) {
    return []
  }

  const basePath =
    paths?.openPath ??
    findShortestPath(stage, {
      from: stage.start,
      to: stage.exit,
      unlockedGate: false,
    })
  const keyPathSet = new Set<number>()
  let netCellSaving = 0

  if (stage.keyCell !== null && stage.gateEdge !== null) {
    const keyPath =
      paths?.keyPath ??
      (() => {
        const toKey = findShortestPath(stage, {
          from: stage.start,
          to: stage.keyCell,
          unlockedGate: false,
        })
        const keyToExit = findShortestPath(stage, {
          from: stage.keyCell,
          to: stage.exit,
          unlockedGate: true,
        })

        return [...toKey, ...keyToExit.slice(1)]
      })()

    netCellSaving = basePath.length - keyPath.length

    for (const cell of keyPath) {
      keyPathSet.add(getCellIndex(stage.width, cell.x, cell.y))
    }
  }

  const allCandidates: PadCandidate[] = []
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

    const dx1 = cell.x - prev.x
    const dy1 = cell.y - prev.y
    const isStraight = dx1 === next.x - cell.x && dy1 === next.y - cell.y
    let runwayAfter = 0

    if (isStraight) {
      runwayAfter = 1

      for (let j = i + 1; j < basePath.length - 1; j += 1) {
        const ndx = basePath[j + 1].x - basePath[j].x
        const ndy = basePath[j + 1].y - basePath[j].y

        if (ndx === dx1 && ndy === dy1) {
          runwayAfter += 1
        } else {
          break
        }
      }
    }

    allCandidates.push({
      cell,
      pathIdx: i,
      routeRatio: i / denom,
      runwayAfter,
      inSafeMargin: i >= 2 && i <= basePath.length - 4,
      onKeyPath: keyPathSet.has(getCellIndex(stage.width, cell.x, cell.y)),
    })
  }

  if (allCandidates.length === 0) {
    return []
  }

  const chosen: PadCandidate[] = []
  const idealGap = Math.max(6, Math.floor(basePath.length * 0.35))
  const safeTiers = [
    allCandidates.filter((item) => item.runwayAfter >= 2 && item.inSafeMargin),
    allCandidates.filter((item) => item.runwayAfter >= 1 && item.inSafeMargin),
  ]
  const fallbackTiers = [
    allCandidates.filter((item) => item.runwayAfter >= 2),
    allCandidates.filter((item) => item.runwayAfter >= 1),
    allCandidates,
  ]
  const allTiers = [...safeTiers, ...fallbackTiers]
  const hasKeyRoute = keyPathSet.size > 0
  const maxOnKeyPads = hasKeyRoute ? 1 : desiredCount

  const tryPickFromPool = (pool: PadCandidate[], minPathGap: number): void => {
    if (chosen.length >= desiredCount || pool.length === 0) {
      return
    }

    const offKeyPool = hasKeyRoute
      ? pool.filter((item) => !item.onKeyPath)
      : pool

    if (hasKeyRoute && offKeyPool.length > 0) {
      pickSpacedPadCandidates(offKeyPool, desiredCount, {
        chosen,
        minPathGap,
        preferOffKeyPath: true,
        maxOnKeyPads,
      })
    }

    if (chosen.length < desiredCount) {
      pickSpacedPadCandidates(pool, desiredCount, {
        chosen,
        minPathGap,
        preferOffKeyPath: hasKeyRoute,
        maxOnKeyPads,
      })
    }
  }

  // Pass 0: time-aware pad placement.
  // Always reserve 1 bypass-only pad first (runway >= 2, falling back to 1 runway=1 bypass pad if none).
  // On 2-pad stages, put pad 2 on bypass-only when key saves >= 6 cells, or on a shared cell when key saves <= 5 cells.
  if (hasKeyRoute) {
    const offKeyRunway2Pool = safeTiers[0].filter((item) => !item.onKeyPath)
    const sharedRunway2Pool = safeTiers[0].filter((item) => item.onKeyPath)

    if (offKeyRunway2Pool.length > 0) {
      for (const minPathGap of [idealGap, 5]) {
        pickSpacedPadCandidates(offKeyRunway2Pool, 1, {
          chosen,
          minPathGap,
          preferOffKeyPath: true,
          maxOnKeyPads: 0,
        })
      }
    }

    if (chosen.length === 0) {
      const offKeyRunway1Pool = safeTiers[1].filter((item) => !item.onKeyPath)

      if (offKeyRunway1Pool.length > 0) {
        for (const minPathGap of [idealGap, 5]) {
          pickSpacedPadCandidates(offKeyRunway1Pool, 1, {
            chosen,
            minPathGap,
            preferOffKeyPath: true,
            maxOnKeyPads: 0,
          })
        }
      }
    }

    if (desiredCount >= 2 && chosen.length < desiredCount) {
      if (netCellSaving >= 6) {
        if (offKeyRunway2Pool.length > 0) {
          for (const minPathGap of [idealGap, 5]) {
            pickSpacedPadCandidates(offKeyRunway2Pool, desiredCount, {
              chosen,
              minPathGap,
              preferOffKeyPath: true,
              maxOnKeyPads: 0,
            })
          }
        }
      } else {
        if (sharedRunway2Pool.length > 0) {
          for (const minPathGap of [idealGap, 5]) {
            pickSpacedPadCandidates(sharedRunway2Pool, desiredCount, {
              chosen,
              minPathGap,
              preferOffKeyPath: false,
              maxOnKeyPads: 1,
            })
          }
        }

        if (chosen.length < desiredCount) {
          const sharedRunway1Pool = safeTiers[1].filter(
            (item) => item.onKeyPath,
          )

          if (sharedRunway1Pool.length > 0) {
            for (const minPathGap of [idealGap, 5]) {
              pickSpacedPadCandidates(sharedRunway1Pool, desiredCount, {
                chosen,
                minPathGap,
                preferOffKeyPath: false,
                maxOnKeyPads: 1,
              })
            }
          }
        }
      }
    }
  }

  // Pass 1: safe Start/Exit margins with gap >= 5.
  for (const pool of safeTiers) {
    for (const minPathGap of [idealGap, 5]) {
      tryPickFromPool(pool, minPathGap)
    }
  }

  // Pass 2: relax Start/Exit margins while keeping gap >= 5.
  if (chosen.length < desiredCount) {
    for (const pool of fallbackTiers) {
      for (const minPathGap of [idealGap, 5]) {
        tryPickFromPool(pool, minPathGap)
      }
    }
  }

  // Pass 3: relax spacing gap while preserving maxOnKeyPads.
  if (chosen.length < desiredCount) {
    for (const minPathGap of [4, 2]) {
      for (const pool of allTiers) {
        tryPickFromPool(pool, minPathGap)
      }
    }
  }

  // Pass 4: final emergency safety fill if strict filtering left a pad unfilled on small gated stages.
  if (chosen.length < desiredCount) {
    for (const pool of allTiers) {
      if (chosen.length >= desiredCount) {
        break
      }

      pickSpacedPadCandidates(pool, desiredCount, {
        chosen,
        minPathGap: 2,
        preferOffKeyPath: hasKeyRoute,
        maxOnKeyPads: desiredCount,
      })
    }
  }

  if (chosen.length === 0) {
    chosen.push(allCandidates[0])
  }

  return chosen.map((item) => ({ x: item.cell.x, y: item.cell.y }))
}

interface StageCandidateRecord {
  stage: MazeStage
  noPerimeterHighway: boolean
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
  const candHasGate = candidate.stage.gateEdge !== null
  const bestHasGate = currentBest.stage.gateEdge !== null

  if (candHasGate !== bestHasGate) {
    return candHasGate
  }

  if (candidate.meetsBasicQuality !== currentBest.meetsBasicQuality) {
    return candidate.meetsBasicQuality
  }

  if (candidate.noPerimeterHighway !== currentBest.noPerimeterHighway) {
    return candidate.noPerimeterHighway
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

  if (candidate.meetsFullQuality !== currentBest.meetsFullQuality) {
    return candidate.meetsFullQuality
  }

  return candidate.qualityScore > currentBest.qualityScore
}

const pickDecoySpeedPad = (
  stage: Pick<
    MazeStage,
    "width" | "height" | "cells" | "start" | "exit" | "gateEdge" | "keyCell"
  >,
  paths: { openPath: readonly GridCell[]; keyPath: readonly GridCell[] | null },
  existingPads: readonly GridCell[],
): GridCell | null => {
  const openPathSet = new Set(
    paths.openPath.map((c) => getCellIndex(stage.width, c.x, c.y)),
  )
  const keyPathSet = new Set<number>()

  if (paths.keyPath !== null) {
    for (const c of paths.keyPath) {
      keyPathSet.add(getCellIndex(stage.width, c.x, c.y))
    }
  }

  const blockedSet = new Set<number>([
    ...openPathSet,
    ...keyPathSet,
    getCellIndex(stage.width, stage.start.x, stage.start.y),
    getCellIndex(stage.width, stage.exit.x, stage.exit.y),
  ])

  if (stage.keyCell !== null) {
    blockedSet.add(getCellIndex(stage.width, stage.keyCell.x, stage.keyCell.y))
  }

  if (stage.gateEdge !== null) {
    const gateOther = getGateOtherCell(stage.gateEdge)

    blockedSet.add(
      getCellIndex(stage.width, stage.gateEdge.x, stage.gateEdge.y),
    )
    blockedSet.add(getCellIndex(stage.width, gateOther.x, gateOther.y))
  }

  for (const pad of existingPads) {
    blockedSet.add(getCellIndex(stage.width, pad.x, pad.y))
  }

  const seen = new Set<number>()
  let best: { cell: GridCell; score: number } | null = null

  for (let y = 0; y < stage.height; y += 1) {
    for (let x = 0; x < stage.width; x += 1) {
      const startIdx = getCellIndex(stage.width, x, y)

      if (openPathSet.has(startIdx) || seen.has(startIdx)) {
        continue
      }

      const comp: GridCell[] = [{ x, y }]
      const entryIndices = new Set<number>()
      let touchesKeyRoute = false
      let head = 0

      seen.add(startIdx)

      while (head < comp.length) {
        const cur = comp[head]
        const curIdx = getCellIndex(stage.width, cur.x, cur.y)

        head += 1

        if (keyPathSet.has(curIdx)) {
          touchesKeyRoute = true
        }

        for (const dir of DIRECTIONS) {
          const next = { x: cur.x + DIR_DX[dir], y: cur.y + DIR_DY[dir] }

          if (!isInBounds(stage, next)) {
            continue
          }

          if (
            !canMoveBetween(stage, {
              from: cur,
              to: next,
              unlockedGate: false,
            })
          ) {
            continue
          }

          const nIdx = getCellIndex(stage.width, next.x, next.y)

          if (openPathSet.has(nIdx)) {
            entryIndices.add(nIdx)
          } else if (!seen.has(nIdx)) {
            seen.add(nIdx)
            comp.push(next)
          }
        }
      }

      if (entryIndices.size !== 1 || touchesKeyRoute || comp.length < 4) {
        continue
      }

      const [entryIdx] = entryIndices
      const entryCell: GridCell = {
        x: entryIdx % stage.width,
        y: Math.floor(entryIdx / stage.width),
      }
      const compSet = new Set(
        comp.map((c) => getCellIndex(stage.width, c.x, c.y)),
      )
      const distMap = new Map<number, number>([[entryIdx, 0]])
      const queue: GridCell[] = [entryCell]
      let qHead = 0
      let maxDepth = 0
      let deepestTips: GridCell[] = []

      while (qHead < queue.length) {
        const cur = queue[qHead]
        const curD = distMap.get(getCellIndex(stage.width, cur.x, cur.y)) ?? 0

        qHead += 1

        if (curD > maxDepth) {
          maxDepth = curD
          deepestTips = [cur]
        } else if (curD === maxDepth && curD > 0) {
          deepestTips.push(cur)
        }

        for (const dir of DIRECTIONS) {
          const next = { x: cur.x + DIR_DX[dir], y: cur.y + DIR_DY[dir] }

          if (!isInBounds(stage, next)) {
            continue
          }

          const nIdx = getCellIndex(stage.width, next.x, next.y)

          if (!compSet.has(nIdx) || distMap.has(nIdx)) {
            continue
          }

          if (
            !canMoveBetween(stage, {
              from: cur,
              to: next,
              unlockedGate: false,
            })
          ) {
            continue
          }

          distMap.set(nIdx, curD + 1)
          queue.push(next)
        }
      }

      if (maxDepth < 4) {
        continue
      }

      const entryExitDist =
        Math.abs(entryCell.x - stage.exit.x) +
        Math.abs(entryCell.y - stage.exit.y)
      const isDeceptive = deepestTips.some((tip) => {
        const tipExitDist =
          Math.abs(tip.x - stage.exit.x) + Math.abs(tip.y - stage.exit.y)

        return tip.x > entryCell.x || tipExitDist < entryExitDist
      })
      const maxCandidateDepth = Math.min(3, maxDepth - 1)

      for (const cell of comp) {
        const idx = getCellIndex(stage.width, cell.x, cell.y)
        const depth = distMap.get(idx) ?? 0

        if (
          depth < 2 ||
          depth > maxCandidateDepth ||
          blockedSet.has(idx)
        ) {
          continue
        }

        const mask = stage.cells[idx] ?? ALL_WALLS
        const isStraight =
          mask === (WALL_N | WALL_S) || mask === (WALL_E | WALL_W)
        let minPadDist = 6

        for (const pad of existingPads) {
          const d = Math.abs(cell.x - pad.x) + Math.abs(cell.y - pad.y)

          if (d < minPadDist) {
            minPadDist = d
          }
        }

        const score =
          (isDeceptive ? 30 : 0) +
          (isStraight ? 20 : 0) +
          (depth === 2 ? 12 : 6) +
          Math.min(minPadDist, 6) * 4 +
          Math.min(maxDepth, 6) * 3

        if (best === null || score > best.score) {
          best = { cell, score }
        }
      }
    }
  }

  return best === null ? null : { x: best.cell.x, y: best.cell.y }
}

const buildSingleStage = (
  stageIndex: number,
  size: [number, number],
  options: {
    difficulty: MazeDifficulty
    isFinalStage: boolean
    rng: () => number
  },
): MazeStage => {
  const [width, height] = size
  const { difficulty, isFinalStage, rng } = options
  const wantGate = stageIndex >= 2
  const wantDecoyPad =
    (difficulty === "hard" && stageIndex >= 2) ||
    (difficulty === "normal" && isFinalStage && stageIndex >= 2)
  const targets = getStageQualityTargets(size, { difficulty, stageIndex })
  let desiredPads = 0

  if (stageIndex >= 3) {
    desiredPads = 2
  } else if (stageIndex >= 1) {
    desiredPads = 1
  }

  const maxAttempts = wantGate ? 24 : 18
  const minEvalAttempts = 7
  const maxAllowedWall = height <= 5 ? 4 : 5
  let maxTurnsPerStep = 0.66
  let targetForks = 8

  if (difficulty === "easy") {
    maxTurnsPerStep = 0.62
    targetForks = 4.5
  } else if (difficulty === "normal") {
    maxTurnsPerStep = 0.62
    targetForks = 6.5
  }

  let bestRecord: StageCandidateRecord | null = null

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const cells = generatePerfectMazeCells({ width, height }, rng, difficulty)
    const startY = Math.floor(rng() * height)
    const exitPool: number[] = []

    for (let y = 0; y < height; y += 1) {
      if (height >= 7 ? Math.abs(y - startY) >= 2 : y !== startY) {
        exitPool.push(y)
      }
    }

    const fallbackExitPool: number[] = []

    for (let y = 0; y < height; y += 1) {
      if (y !== startY) {
        fallbackExitPool.push(y)
      }
    }

    const pool = exitPool.length > 0 ? exitPool : fallbackExitPool
    const exitY = pool[Math.floor(rng() * pool.length)] ?? (startY + 1) % height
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

    const preBraidBaseDist = computeBfsDistances(baseStage, false)[
      getCellIndex(width, start.x, start.y)
    ]
    const minProtectedKeySaving =
      selection === null || selection.keySaving < 1
        ? 0
        : Math.min(selection.keySaving, preBraidBaseDist >= 18 ? 4 : 3)

    addBraidedLoops(baseStage, {
      targetRatio: BRAID_RATIO_BY_DIFFICULTY[difficulty],
      minGateSaving:
        selection === null ? 0 : Math.max(2, Math.min(4, selection.saving)),
      minProtectedKeySaving,
      minBaseDist: width + 2,
      difficulty,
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
    const turnsPerStep = routing.turns / Math.max(1, basePath.length - 2)
    const straightRun = getLongestStraightRun(basePath)
    const maxInteriorWall = getLongestInteriorWallSpan(baseStage)

    let keyAndGateShortestDist = baseShortestDist
    let keyOffMainPath = false
    let keyWellSpaced = false
    let postNearestGateDist = 0
    let postManhattanGate = 0
    let postManhattanStart = 0
    let postKeyDetour = 0
    let postKeyDistFromOpen = 0
    let keyOverlapRatio = 0
    let keyPath: GridCell[] | null = null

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

      postNearestGateDist = Math.min(
        fromKeyLocked[gateAIdx],
        fromKeyLocked[gateBIdx],
      )
      postManhattanGate = Math.min(
        Math.abs(baseStage.keyCell.x - baseStage.gateEdge.x) +
          Math.abs(baseStage.keyCell.y - baseStage.gateEdge.y),
        Math.abs(baseStage.keyCell.x - gateOther.x) +
          Math.abs(baseStage.keyCell.y - gateOther.y),
      )
      postManhattanStart =
        Math.abs(baseStage.keyCell.x - start.x) +
        Math.abs(baseStage.keyCell.y - start.y)
      const keyToExitLocked = lockedDists[keyIdx]
      const keyToExit = unlockedDists[keyIdx]

      if (startToKey >= 0 && keyToExit >= 0) {
        keyAndGateShortestDist = startToKey + keyToExit
      }

      if (startToKey >= 0 && keyToExitLocked >= 0) {
        postKeyDetour = startToKey + keyToExitLocked - baseShortestDist
        keyOffMainPath = postKeyDetour > 0
      }

      const distFromOpen = computeBfsDistancesFromCells(
        baseStage,
        basePath,
        false,
      )

      postKeyDistFromOpen = Math.max(0, distFromOpen[keyIdx])

      keyWellSpaced =
        startToKey >= Math.max(3, Math.floor(baseShortestDist * 0.22)) &&
        postManhattanStart >= 3 &&
        postNearestGateDist >= (width >= 11 ? 5 : 4) &&
        postManhattanGate >= (width >= 11 ? 4 : 3) &&
        postKeyDetour >= 3

      const toKey = findShortestPath(baseStage, {
        from: start,
        to: baseStage.keyCell,
        unlockedGate: false,
      })
      const keyToExitPath = findShortestPath(baseStage, {
        from: baseStage.keyCell,
        to: exit,
        unlockedGate: true,
      })

      keyPath = [...toKey, ...keyToExitPath.slice(1)]

      const basePathSet = new Set(
        basePath.map((c) => getCellIndex(width, c.x, c.y)),
      )
      let sharedCells = 0

      for (const c of keyPath) {
        if (basePathSet.has(getCellIndex(width, c.x, c.y))) {
          sharedCells += 1
        }
      }

      keyOverlapRatio = sharedCells / Math.max(1, keyPath.length)
    }

    const offPath = computeOffPathMetrics(baseStage, basePath, keyPath)
    const deadEndStats = analyzeDeadEndBranches(
      baseStage,
      basePath,
      baseStage.keyCell,
    )
    const meetsBasicQuality =
      baseShortestDist >= width + 2 && routing.turns >= 2
    const noPerimeterHighway =
      routing.interiorCells >= targets.minInteriorCells &&
      routing.maxConsecutivePerimeter <= targets.maxConsecutivePerimeter
    const meetsFullQuality =
      baseShortestDist >= targets.minPathLen &&
      routing.turns >= targets.minTurns &&
      noPerimeterHighway &&
      routing.realForks >= targets.minRealForks &&
      maxInteriorWall <= maxAllowedWall &&
      turnsPerStep <= maxTurnsPerStep &&
      offPath.maxOffPathPct <= 0.36 &&
      (width * height < 63 || offPath.unusedCellsPct <= 0.38) &&
      (difficulty === "easy" || width < 9 || deadEndStats.deepTraps >= 1)

    let maxDist = baseShortestDist

    for (const d of lockedDists) {
      if (d > maxDist) {
        maxDist = d
      }
    }

    const speedPads = placeSpeedPads(baseStage, desiredPads, {
      openPath: basePath,
      keyPath,
    })

    if (wantDecoyPad) {
      const decoyPad = pickDecoySpeedPad(
        baseStage,
        { openPath: basePath, keyPath },
        speedPads,
      )

      if (decoyPad !== null) {
        speedPads.push(decoyPad)
      }
    }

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
    let postKeyChoiceScore = 0

    if (baseStage.keyCell !== null && baseStage.gateEdge !== null) {
      let savingBonus = 0

      if (keyPath !== null) {
        const openTime = estimateRouteTimeSec(basePath, speedPads, {
          includeCarryover: true,
        })
        const keyTime = estimateRouteTimeSec(keyPath, speedPads, {
          includeCarryover: true,
        })
        const timeAdvSec =
          openTime.effectiveTimeSec - keyTime.effectiveTimeSec

        if (timeAdvSec >= 0.05 && timeAdvSec <= 0.5) {
          savingBonus = 46
        } else if (timeAdvSec >= -0.38 && timeAdvSec < 0.05) {
          savingBonus = 24
        } else if (timeAdvSec > 0.5 && timeAdvSec <= 0.85) {
          savingBonus = 18
        } else if (timeAdvSec < -0.38) {
          savingBonus = -Math.min(54, Math.round((-0.38 - timeAdvSec) * 75))
        } else {
          savingBonus = -Math.min(38, Math.round((timeAdvSec - 0.85) * 45))
        }
      }

      let detourBonus = -12

      if (postKeyDetour >= 4 && postKeyDetour <= 10) {
        detourBonus = 24
      } else if (postKeyDetour >= 3) {
        detourBonus = 10
      }

      let openWingBonus = -10

      if (postKeyDistFromOpen >= 3) {
        openWingBonus = 20
      } else if (postKeyDistFromOpen === 2) {
        openWingBonus = 10
      }

      postKeyChoiceScore =
        savingBonus +
        detourBonus +
        openWingBonus +
        (postManhattanStart <= 2 ? -20 : 0) +
        Math.min(postNearestGateDist, 9) * 4 +
        Math.min(postManhattanGate, 6) * 6 +
        Math.round((1 - keyOverlapRatio) * 24)
    }

    let deadEndQualityScore = 0

    if (difficulty !== "easy" && width >= 9) {
      if (deadEndStats.deepTraps4to6 === 2) {
        deadEndQualityScore = 34
      } else if (deadEndStats.deepTraps4to6 === 1) {
        deadEndQualityScore = 24
      } else if (deadEndStats.deepTraps >= 1) {
        deadEndQualityScore = 16
      } else {
        deadEndQualityScore = -18
      }

      if (deadEndStats.deceptiveDeepTraps >= 1) {
        deadEndQualityScore += 16
      }

      deadEndQualityScore -= Math.max(0, deadEndStats.shallowTraps - 3) * 4
    }

    const straightBonus =
      straightRun >= 3 && straightRun <= 5
        ? 10
        : -Math.max(0, straightRun - 5) * 6
    const qualityScore =
      24 -
      Math.abs(routing.realForks - targetForks) * 4 +
      routing.interiorRatio * 30 -
      routing.maxConsecutivePerimeter * 4 -
      Math.max(0, turnsPerStep - 0.52) * 65 +
      straightBonus -
      Math.max(0, maxInteriorWall - 3) * 16 -
      Math.max(0, offPath.maxOffPathPct - 0.25) * 120 -
      Math.max(0, offPath.unusedCellsPct - 0.24) * 95 +
      postKeyChoiceScore +
      deadEndQualityScore +
      baseShortestDist * 1.4
    const record: StageCandidateRecord = {
      stage: candidate,
      noPerimeterHighway,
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
  const cells = generatePerfectMazeCells({ width, height }, rng)
  const start: GridCell = { x: 0, y: Math.min(1, height - 1) }
  const exit: GridCell = { x: width - 1, y: Math.max(0, height - 2) }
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
    stages.push(
      buildSingleStage(i, dims[i], {
        difficulty,
        isFinalStage: i === safeCount - 1,
        rng,
      }),
    )
  }

  return stages
}

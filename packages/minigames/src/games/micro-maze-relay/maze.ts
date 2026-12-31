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

const generatePerfectMazeCells = (
  width: number,
  height: number,
  rng: () => number,
): number[] => {
  const total = width * height
  const cells = new Array<number>(total).fill(ALL_WALLS)
  const visited = new Array<boolean>(total).fill(false)
  const stack: GridCell[] = [{ x: 0, y: Math.floor(height / 2) }]

  visited[getCellIndex(width, stack[0].x, stack[0].y)] = true

  while (stack.length > 0) {
    const current = stack[stack.length - 1]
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
      stack.pop()

      continue
    }

    const pick = neighbors[Math.floor(rng() * neighbors.length)]

    carvePassage(cells, width, { from: current, dir: pick.dir })
    visited[getCellIndex(width, pick.cell.x, pick.cell.y)] = true
    stack.push(pick.cell)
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
}

const pickBestKeyCell = (
  stage: Pick<MazeStage, "width" | "height" | "cells" | "start" | "exit">,
  gateEdge: GateEdge,
  distFromStartLocked: number[],
): { keyCell: GridCell; keyTotalDist: number; keyGain: number } | null => {
  const probeStage = { ...stage, gateEdge }
  const lockedToExit = computeBfsDistancesFrom(probeStage, stage.exit, false)
  const unlockedToExit = computeBfsDistancesFrom(probeStage, stage.exit, true)
  const baseDist =
    lockedToExit[getCellIndex(stage.width, stage.start.x, stage.start.y)]
  const gateOther = getGateOtherCell(gateEdge)

  const distToGateA = computeBfsDistancesFrom(
    probeStage,
    { x: gateEdge.x, y: gateEdge.y },
    false,
  )
  const distToGateB = computeBfsDistancesFrom(probeStage, gateOther, false)

  const evaluateCandidates = (minGateDist: number) => {
    let bestCandidate: {
      keyCell: GridCell
      keyTotalDist: number
      keyGain: number
      score: number
    } | null = null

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
        const keyToExitLocked = lockedToExit[idx]

        if (startToKey < 1 || keyToExitUnlocked < 1 || keyToExitLocked < 0) {
          continue
        }

        const keyGain = keyToExitLocked - keyToExitUnlocked

        if (keyGain < 2) {
          continue
        }

        const nearestGateDist = Math.min(distToGateA[idx], distToGateB[idx])

        if (nearestGateDist < minGateDist) {
          continue
        }

        const totalViaKey = startToKey + keyToExitUnlocked
        const routeSaving = baseDist - totalViaKey

        // Prefer keys separated from the gate that make the shortcut route faster than bypassing it.
        const score =
          routeSaving * 12 +
          keyGain * 4 -
          nearestGateDist * 1.5 -
          Math.abs(startToKey - Math.floor(baseDist * 0.38)) * 0.4

        if (bestCandidate === null || score > bestCandidate.score) {
          bestCandidate = {
            keyCell: candidate,
            keyTotalDist: totalViaKey,
            keyGain,
            score,
          }
        }
      }
    }

    return bestCandidate
  }

  const best = evaluateCandidates(2) ?? evaluateCandidates(1)

  return best === null
    ? null
    : {
        keyCell: best.keyCell,
        keyTotalDist: best.keyTotalDist,
        keyGain: best.keyGain,
      }
}

const chooseShortcutGateAndKey = (
  stage: Pick<MazeStage, "width" | "height" | "cells" | "start" | "exit">,
  rng: () => number,
): ShortcutSelection | null => {
  const closedWalls = listClosedInteriorWalls(stage)

  shuffleInPlace(closedWalls, rng)

  const distFromStartLocked = computeBfsDistancesFrom(
    { ...stage, gateEdge: null },
    stage.start,
    false,
  )
  const distToExitLocked = computeBfsDistancesFrom(
    { ...stage, gateEdge: null },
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

    const pickedKey = pickBestKeyCell(stage, gateEdge, distFromStartLocked)

    if (pickedKey === null) {
      continue
    }

    const centerX = stage.width * 0.5
    const edgeMidX = (gateEdge.x + other.x) * 0.5 + 0.5
    const centerBonus = 1 - Math.abs(edgeMidX - centerX) / centerX
    const keyBeatsBypass = pickedKey.keyTotalDist < baseDist ? 20 : 0
    const score =
      keyBeatsBypass +
      saving * 6 +
      pickedKey.keyGain * 2 +
      centerBonus * 4

    if (best === null || score > best.score) {
      best = {
        gateEdge,
        keyCell: pickedKey.keyCell,
        saving,
        keyTotalDist: pickedKey.keyTotalDist,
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
      }
}

const addBraidedLoops = (
  stage: Pick<
    MazeStage,
    "width" | "height" | "cells" | "start" | "exit" | "gateEdge"
  >,
  options: { targetRatio: number; minGateSaving: number; rng: () => number },
): void => {
  const { targetRatio, minGateSaving, rng } = options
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

    carvePassage(stage.cells, stage.width, { from: { x: wall.x, y: wall.y }, dir: wall.dir })

    if (stage.gateEdge !== null) {
      const lockedDist = computeBfsDistances(stage, false)[
        getCellIndex(stage.width, stage.start.x, stage.start.y)
      ]
      const unlockedDist = computeBfsDistances(stage, true)[
        getCellIndex(stage.width, stage.start.x, stage.start.y)
      ]

      if (lockedDist - unlockedDist < minGateSaving) {
        stage.cells[fromIdx] = prevFrom
        stage.cells[toIdx] = prevTo

        continue
      }
    }

    opened += 1
  }
}

const placeSpeedPads = (
  stage: Pick<
    MazeStage,
    "width" | "height" | "cells" | "start" | "exit" | "gateEdge" | "keyCell"
  >,
  desiredCount: number,
  rng: () => number,
): GridCell[] => {
  if (desiredCount <= 0) {
    return []
  }

  const basePath = findShortestPath(stage, {
    from: stage.start,
    to: stage.exit,
    unlockedGate: false,
  })
  const candidates: GridCell[] = basePath.filter((cell) => {
    if (isSameCell(cell, stage.start) || isSameCell(cell, stage.exit)) {
      return false
    }

    if (stage.keyCell !== null && isSameCell(cell, stage.keyCell)) {
      return false
    }

    return true
  })

  if (candidates.length === 0) {
    return []
  }

  const chosen: GridCell[] = []

  // Spread pads evenly along the route for rewarding bursts.
  for (let i = 0; i < desiredCount; i += 1) {
    const ratio = (i + 1) / (desiredCount + 1)
    const idealIdx = Math.min(
      candidates.length - 1,
      Math.max(0, Math.round(ratio * (candidates.length - 1))),
    )
    const jitter = Math.floor(rng() * 3) - 1
    const picked =
      candidates[
        Math.min(candidates.length - 1, Math.max(0, idealIdx + jitter))
      ]

    if (
      chosen.some(
        (existing) =>
          Math.abs(existing.x - picked.x) + Math.abs(existing.y - picked.y) < 2,
      )
    ) {
      continue
    }

    chosen.push({ x: picked.x, y: picked.y })
  }

  if (chosen.length === 0) {
    const mid = candidates[Math.floor(candidates.length / 2)]

    chosen.push({ x: mid.x, y: mid.y })
  }

  return chosen
}

const buildSingleStage = (
  stageIndex: number,
  size: [number, number],
  options: { difficulty: MazeDifficulty; rng: () => number },
): MazeStage => {
  const [width, height] = size
  const { difficulty, rng } = options
  const wantGate = stageIndex >= 2
  let desiredPads = 0

  if (stageIndex >= 3) {
    desiredPads = 2
  } else if (stageIndex >= 1) {
    desiredPads = 1
  }

  const maxAttempts = wantGate ? 10 : 1

  let bestStage: MazeStage | null = null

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
      minGateSaving: selection === null ? 0 : Math.max(2, Math.min(4, selection.saving)),
      rng,
    })

    const lockedDists = computeBfsDistances(baseStage, false)
    const unlockedDists = computeBfsDistances(baseStage, true)
    const startIdx = getCellIndex(width, start.x, start.y)
    const baseShortestDist = lockedDists[startIdx]
    const shortcutShortestDist = unlockedDists[startIdx]

    let keyAndGateShortestDist = baseShortestDist

    if (baseStage.keyCell !== null && baseStage.gateEdge !== null) {
      const startToKey = computeBfsDistancesFrom(
        baseStage,
        baseStage.keyCell,
        false,
      )[startIdx]
      const keyToExit =
        unlockedDists[
          getCellIndex(width, baseStage.keyCell.x, baseStage.keyCell.y)
        ]

      if (startToKey >= 0 && keyToExit >= 0) {
        keyAndGateShortestDist = startToKey + keyToExit
      }
    }

    let maxDist = baseShortestDist

    for (const d of lockedDists) {
      if (d > maxDist) {
        maxDist = d
      }
    }

    const speedPads = placeSpeedPads(baseStage, desiredPads, rng)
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

    if (bestStage === null) {
      bestStage = candidate
    } else {
      const bestSaving =
        bestStage.baseShortestDist - bestStage.shortcutShortestDist
      const candSaving =
        candidate.baseShortestDist - candidate.shortcutShortestDist

      const bestKeyBeatsBypass =
        bestStage.keyCell !== null &&
        bestStage.keyAndGateShortestDist < bestStage.baseShortestDist
      const candKeyBeatsBypass =
        candidate.keyCell !== null &&
        candidate.keyAndGateShortestDist < candidate.baseShortestDist

      if (
        (candidate.gateEdge !== null && bestStage.gateEdge === null) ||
        (candKeyBeatsBypass && !bestKeyBeatsBypass) ||
        (candidate.gateEdge !== null &&
          candKeyBeatsBypass === bestKeyBeatsBypass &&
          candSaving > bestSaving)
      ) {
        bestStage = candidate
      }
    }

    // Accept immediately once we have a genuine shortcut gate whose key route beats bypassing it.
    if (
      !wantGate ||
      (candidate.gateEdge !== null &&
        candidate.keyCell !== null &&
        candidate.shortcutShortestDist < candidate.baseShortestDist - 1 &&
        candidate.keyAndGateShortestDist < candidate.baseShortestDist)
    ) {
      return candidate
    }
  }

  if (bestStage !== null) {
    return bestStage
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

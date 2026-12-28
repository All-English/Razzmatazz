import { describe, expect, it, vi } from "vitest"
import type {
  MinigamePlayer,
  MinigameRoundResult,
  MinigameServerContext,
  MinigameSettingsValues,
} from "../../sdk"
import { floorIsLavaManifest } from "./manifest"
import {
  ALL_ELIMINATED_BEAT_MS,
  ALL_ELIMINATED_FINALE_MS,
  ARENA_PRESETS,
  buildFloorIsLavaAwards,
  CELEBRATE_BEAT_MS,
  CHEER_COOLDOWN_SEC,
  clampMoveVector,
  COUNTDOWN_DURATION_SEC,
  countSafeComponents,
  DIFFICULTY_CONFIGS,
  DROP_DURATION_SEC,
  floorIsLavaServerPlugin,
  GEM_PICKUP_RADIUS,
  GOLD_GEM_POINTS,
  GRID_COLS,
  GRID_ROWS,
  HEAT_DURATION_SEC,
  INFERNO_WARNING_SEC,
  isFootInLava,
  LARGE_CLASS_PLAYER_THRESHOLD,
  LAVA_GRACE_MARGIN,
  pickNextMap,
  PLAYER_RADIUS,
  PLAYER_SPEED,
  resolveArenaCollision,
  resolveDifficultyPreset,
  RUBY_GEM_POINTS,
  SCRAMBLE_DURATION_SEC,
  selectWarningTiles,
  SERVER_HZ,
  spawnWaveGems,
  SPICY_WARNING_SEC,
  STANDARD_WARNING_SEC,
  TILE_COUNT,
  TOTAL_HEATS,
  TRANSITION_DURATION_SEC,
  type DifficultyPreset,
  type FloorIsLavaFrame,
  type FloorIsLavaSession,
  type WarningPattern,
} from "./server"

interface EmittedEvent {
  event: string
  payload: unknown
}

interface ScheduledTimeout {
  ms: number
  fn: () => void
  cancelled: boolean
}

interface TestHarness {
  ctx: MinigameServerContext<FloorIsLavaSession>
  allEvents: EmittedEvent[]
  hostEvents: EmittedEvent[]
  playerEvents: Array<{ playerId: string; event: string; payload: unknown }>
  timeouts: ScheduledTimeout[]
  tick: (dtSec: number) => void
  fireHeatTimer: () => void
  tickHeatTimer: (remainingSec: number) => void
  getHeatTimerCancelled: () => boolean
  getHeatTimerStartCount: () => number
  getEndedResult: () => MinigameRoundResult | null
  getLatestFrame: () => FloorIsLavaFrame | undefined
  flushTimeoutAt: (index: number) => void
}

const ORTHO_OFFSETS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const

const makePlayer = (
  id: string,
  clientId: string,
  username: string,
): MinigamePlayer => ({
  id,
  clientId,
  username,
  connected: true,
})

const createHarness = (
  players: MinigamePlayer[],
  existingSession?: FloorIsLavaSession,
  settings?: MinigameSettingsValues,
): TestHarness => {
  const allEvents: EmittedEvent[] = []
  const hostEvents: EmittedEvent[] = []
  const playerEvents: Array<{
    playerId: string
    event: string
    payload: unknown
  }> = []
  const timeouts: ScheduledTimeout[] = []
  let loopFn: ((dtSec: number) => void) | null = null
  let loopCancelled = false
  let heatComplete: (() => void) | null = null
  let heatTick: ((remainingSec: number) => void) | null = null
  let heatCancelled = false
  let heatTimerStartCount = 0
  let endedResult: MinigameRoundResult | null = null

  const ctx: MinigameServerContext<FloorIsLavaSession> = {
    roundNumber: 1,
    players,
    settings: settings ?? {},
    sessionState:
      existingSession ?? floorIsLavaServerPlugin.createSessionState(),
    emitToAll: (event, payload) => {
      allEvents.push({ event, payload })
    },
    emitToHost: (event, payload) => {
      hostEvents.push({ event, payload })
    },
    emitToPlayer: (playerId, event, payload) => {
      playerEvents.push({ playerId, event, payload })
    },
    startLoop: (_hz, onTick) => {
      loopFn = onTick
      loopCancelled = false

      return () => {
        loopCancelled = true
      }
    },
    setTimer: (_seconds, onComplete, onTick) => {
      heatComplete = onComplete
      heatTick = onTick ?? null
      heatCancelled = false
      heatTimerStartCount += 1

      return () => {
        heatCancelled = true
      }
    },
    setTimeout: (ms, fn) => {
      const entry: ScheduledTimeout = { ms, fn, cancelled: false }

      timeouts.push(entry)

      return () => {
        entry.cancelled = true
      }
    },
    assignTeams: () => ({}),
    endRound: (result) => {
      endedResult = result
    },
  }

  return {
    ctx,
    allEvents,
    hostEvents,
    playerEvents,
    timeouts,
    tick: (dtSec) => {
      if (!loopCancelled && loopFn !== null) {
        loopFn(dtSec)
      }
    },
    fireHeatTimer: () => {
      if (!heatCancelled && heatComplete !== null) {
        heatComplete()
      }
    },
    tickHeatTimer: (remainingSec) => {
      if (!heatCancelled && heatTick !== null) {
        heatTick(remainingSec)
      }
    },
    getHeatTimerCancelled: () => heatCancelled,
    getHeatTimerStartCount: () => heatTimerStartCount,
    getEndedResult: () => endedResult,
    getLatestFrame: () => {
      for (let index = allEvents.length - 1; index >= 0; index -= 1) {
        const entry = allEvents[index]

        if (entry.event === "frame") {
          return entry.payload as FloorIsLavaFrame
        }
      }

      return undefined
    },
    flushTimeoutAt: (index) => {
      const entry = timeouts.at(index)

      if (entry !== undefined && !entry.cancelled) {
        entry.fn()
      }
    },
  }
}

const getOpenNeighbors = (
  tile: number,
  barrierSet: ReadonlySet<number>,
): number[] => {
  const col = tile % GRID_COLS
  const row = Math.floor(tile / GRID_COLS)
  const neighbors: number[] = []

  for (const [dCol, dRow] of ORTHO_OFFSETS) {
    const nextCol = col + dCol
    const nextRow = row + dRow

    if (
      nextCol >= 0 &&
      nextCol < GRID_COLS &&
      nextRow >= 0 &&
      nextRow < GRID_ROWS
    ) {
      const nextTile = nextRow * GRID_COLS + nextCol

      if (!barrierSet.has(nextTile)) {
        neighbors.push(nextTile)
      }
    }
  }

  return neighbors
}

const getMaxBfsDistToSafe = (
  barriers: readonly number[],
  warningTiles: readonly number[],
): number => {
  const barrierSet = new Set(barriers)
  const warningSet = new Set(warningTiles)
  const distances = new Map<number, number>()
  const queue: number[] = []
  let openCount = 0

  for (let tile = 0; tile < TILE_COUNT; tile += 1) {
    if (barrierSet.has(tile)) {
      continue
    }

    openCount += 1

    if (!warningSet.has(tile)) {
      distances.set(tile, 0)
      queue.push(tile)
    }
  }

  let head = 0

  while (head < queue.length) {
    const tile = queue[head]

    head += 1

    const baseDist = distances.get(tile) ?? 0

    for (const neighbor of getOpenNeighbors(tile, barrierSet)) {
      if (!distances.has(neighbor)) {
        distances.set(neighbor, baseDist + 1)
        queue.push(neighbor)
      }
    }
  }

  if (distances.size < openCount) {
    return Number.POSITIVE_INFINITY
  }

  let maxDist = 0

  for (const dist of distances.values()) {
    if (dist > maxDist) {
      maxDist = dist
    }
  }

  return maxDist
}

const stepLoop = (
  harness: TestHarness,
  totalSec: number,
  stepSec = 1 / SERVER_HZ,
): void => {
  const steps = Math.round(totalSec / stepSec)

  for (let step = 0; step < steps; step += 1) {
    harness.tick(stepSec)
  }
}

const findSafeTile = (
  barriers: readonly number[],
  hazardTiles: readonly number[],
): number => {
  const barrierSet = new Set(barriers)
  const hazardSet = new Set(hazardTiles)

  for (let tile = 0; tile < TILE_COUNT; tile += 1) {
    if (!barrierSet.has(tile) && !hazardSet.has(tile)) {
      return tile
    }
  }

  throw new Error("Expected at least one safe tile")
}

const tileCenter = (tile: number): { x: number; y: number } => ({
  x: (tile % GRID_COLS) + 0.5,
  y: Math.floor(tile / GRID_COLS) + 0.5,
})

describe("Floor Is Lava server plugin", () => {
  it("exports the exact emoji-free 3-heat manifest metadata", () => {
    expect(floorIsLavaManifest).toEqual({
      id: "floor-is-lava",
      name: "Floor Is Lava",
      description:
        "Race across crumbling volcanic arenas and survive three escalating rounds!",
      icon: "",
      kind: "intermission",
      supportsVersus: true,
      supportsPractice: false,
      minPlayers: 1,
      defaultDurationSec: 95,
      settings: [
        {
          id: "difficulty",
          label: "Difficulty",
          description:
            "Adjusts tile warning time, lava coverage, and edge forgiveness.",
          type: "select",
          options: [
            { value: "easy", label: "Easy" },
            { value: "normal", label: "Normal" },
            { value: "hard", label: "Hard" },
          ],
          defaultValue: "normal",
        },
      ],
      tutorial: [
        {
          text: "Drag anywhere on your screen to run across the stone tiles.",
          image: "/images/floor-is-lava/tutorial-1.webp",
        },
        {
          text: "Move off shaking orange tiles before they melt into glowing lava!",
          image: "/images/floor-is-lava/tutorial-2.webp",
        },
        {
          text: "Grab Ruby (+1) and Gold (+2) gems, and survive all 3 rounds!",
          image: "/images/floor-is-lava/tutorial-3.webp",
        },
      ],
      devOnly: false,
    })
  })

  it("validates all 12 7x5 arena presets for tiers, bounds, connectivity, dead ends, and spawns", () => {
    const standardCount = ARENA_PRESETS.filter(
      (preset) => preset.difficulty === "standard",
    ).length
    const spicyCount = ARENA_PRESETS.filter(
      (preset) => preset.difficulty === "spicy",
    ).length
    const infernoCount = ARENA_PRESETS.filter(
      (preset) => preset.difficulty === "inferno",
    ).length
    const uniqueIds = new Set(ARENA_PRESETS.map((preset) => preset.id))

    expect(GRID_COLS).toBe(7)
    expect(GRID_ROWS).toBe(5)
    expect(TILE_COUNT).toBe(35)
    expect(TOTAL_HEATS).toBe(3)
    expect(ARENA_PRESETS).toHaveLength(12)
    expect(standardCount).toBe(4)
    expect(spicyCount).toBe(4)
    expect(infernoCount).toBe(4)
    expect(uniqueIds.size).toBe(12)

    for (const preset of ARENA_PRESETS) {
      const barrierSet = new Set<number>()

      for (const tile of preset.barriers) {
        expect(tile).toBeGreaterThanOrEqual(0)
        expect(tile).toBeLessThan(TILE_COUNT)
        expect(barrierSet.has(tile)).toBe(false)
        barrierSet.add(tile)
      }

      const openTiles: number[] = []

      for (let tile = 0; tile < TILE_COUNT; tile += 1) {
        if (!barrierSet.has(tile)) {
          openTiles.push(tile)
          expect(
            getOpenNeighbors(tile, barrierSet).length,
          ).toBeGreaterThanOrEqual(2)

          const center = tileCenter(tile)

          for (const dX of [-0.18, 0, 0.18]) {
            for (const dY of [-0.18, 0, 0.18]) {
              const resolved = resolveArenaCollision(
                { x: center.x + dX, y: center.y + dY },
                preset.barriers,
              )
              const resolvedTile =
                Math.floor(resolved.y) * GRID_COLS + Math.floor(resolved.x)

              expect(barrierSet.has(resolvedTile)).toBe(false)
            }
          }
        }
      }

      const visited = new Set<number>([openTiles[0]])
      const queue = [openTiles[0]]
      let head = 0

      while (head < queue.length) {
        const current = queue[head]

        head += 1

        for (const neighbor of getOpenNeighbors(current, barrierSet)) {
          if (!visited.has(neighbor)) {
            visited.add(neighbor)
            queue.push(neighbor)
          }
        }
      }

      expect(visited.size).toBe(openTiles.length)
    }

    const harness = createHarness([makePlayer("p1", "c1", "Ava")])
    const savedRandom = vi.spyOn(Math, "random").mockReturnValue(0)

    floorIsLavaServerPlugin.onRoundStart(harness.ctx)
    savedRandom.mockRestore()

    const avatar = harness.ctx.sessionState.avatars.c1
    const spawnTile = Math.floor(avatar.y) * GRID_COLS + Math.floor(avatar.x)

    expect(harness.ctx.sessionState.barriers.includes(spawnTile)).toBe(false)
  })

  it("cycles through all 4 maps per tier without repeating across 4 full 3-round plays", () => {
    const usedStandard: string[] = []
    const usedSpicy: string[] = []
    const usedInferno: string[] = []

    const decks = [
      { difficulty: "standard" as const, used: usedStandard },
      { difficulty: "spicy" as const, used: usedSpicy },
      { difficulty: "inferno" as const, used: usedInferno },
    ]

    for (const deck of decks) {
      const firstCycle: string[] = []

      for (let draw = 0; draw < 4; draw += 1) {
        const map = pickNextMap(deck.used, deck.difficulty)

        expect(map.difficulty).toBe(deck.difficulty)
        firstCycle.push(map.id)
      }

      expect(new Set(firstCycle).size).toBe(4)

      const lastOfFirst = firstCycle.at(-1)
      const firstOfSecond = pickNextMap(deck.used, deck.difficulty)

      expect(firstOfSecond.id).not.toBe(lastOfFirst)
      expect(deck.used).toEqual([firstOfSecond.id])
    }
  })

  it("validates and clamps movement input while applying uniform 2.4 speed", () => {
    expect(PLAYER_SPEED).toBe(2.4)
    expect(clampMoveVector(null)).toEqual({ dx: 0, dy: 0 })
    expect(clampMoveVector("left")).toEqual({ dx: 0, dy: 0 })
    expect(clampMoveVector({ dx: Number.NaN, dy: 0 })).toEqual({ dx: 0, dy: 0 })
    expect(clampMoveVector({ dx: Number.POSITIVE_INFINITY, dy: 1 })).toEqual({
      dx: 0,
      dy: 0,
    })
    expect(clampMoveVector({ dx: 0.03, dy: 0.04 })).toEqual({ dx: 0, dy: 0 })
    expect(clampMoveVector({ dx: 0.5, dy: 0 })).toEqual({ dx: 0.5, dy: 0 })

    const diagonal = clampMoveVector({ dx: 3, dy: 4 })

    expect(diagonal.dx).toBeCloseTo(0.6, 6)
    expect(diagonal.dy).toBeCloseTo(0.8, 6)

    const players = [
      makePlayer("p1", "c1", "Ava"),
      makePlayer("p2", "c2", "Ben"),
    ]
    const harness = createHarness(players)

    floorIsLavaServerPlugin.onRoundStart(harness.ctx)
    stepLoop(harness, COUNTDOWN_DURATION_SEC)
    harness.ctx.sessionState.barriers = []
    harness.ctx.sessionState.avatars.c1.x = 1.0
    harness.ctx.sessionState.avatars.c1.y = 2.5
    harness.ctx.sessionState.avatars.c2.x = 1.0
    harness.ctx.sessionState.avatars.c2.y = 3.5

    floorIsLavaServerPlugin.onPlayerAction?.(harness.ctx, players[0], {
      type: "move",
      payload: { dx: 1, dy: 0 },
    })
    floorIsLavaServerPlugin.onPlayerAction?.(harness.ctx, players[1], {
      type: "move",
      payload: { dx: 10, dy: 0 },
    })

    harness.tick(0.1)

    expect(harness.ctx.sessionState.avatars.c1.x).toBeCloseTo(
      1.0 + PLAYER_SPEED * 0.1,
      6,
    )
    expect(harness.ctx.sessionState.avatars.c2.x).toBeCloseTo(
      harness.ctx.sessionState.avatars.c1.x,
      6,
    )
    expect(harness.ctx.sessionState.avatars.c1.facing).toBe(1)
  })

  it("clamps 7x5 outer bounds, blocks barrier entry, slides corners, and prevents wall distance farming", () => {
    const outer = resolveArenaCollision({ x: -5, y: 12 }, [])

    expect(outer.x).toBe(PLAYER_RADIUS)
    expect(outer.y).toBe(GRID_ROWS - PLAYER_RADIUS)

    const farRight = resolveArenaCollision({ x: 12, y: 2.5 }, [])

    expect(farRight.x).toBe(GRID_COLS - PLAYER_RADIUS)

    const blocked = resolveArenaCollision({ x: 1.5, y: 1.5 }, [8])

    expect(
      blocked.x <= 1 - PLAYER_RADIUS ||
        blocked.x >= 2 + PLAYER_RADIUS ||
        blocked.y <= 1 - PLAYER_RADIUS ||
        blocked.y >= 2 + PLAYER_RADIUS,
    ).toBe(true)

    const cornerSlide = resolveArenaCollision({ x: 0.9, y: 0.9 }, [8])

    expect(Math.hypot(cornerSlide.x - 1, cornerSlide.y - 1)).toBeCloseTo(
      PLAYER_RADIUS,
      5,
    )

    const players = [makePlayer("p1", "c1", "Ava")]
    const harness = createHarness(players)

    floorIsLavaServerPlugin.onRoundStart(harness.ctx)
    stepLoop(harness, COUNTDOWN_DURATION_SEC)
    harness.ctx.sessionState.barriers = []
    harness.ctx.sessionState.avatars.c1.x = PLAYER_RADIUS
    harness.ctx.sessionState.avatars.c1.y = 2.5
    floorIsLavaServerPlugin.onPlayerAction?.(harness.ctx, players[0], {
      type: "move",
      payload: { dx: -1, dy: 0 },
    })

    stepLoop(harness, 0.5)

    expect(harness.ctx.sessionState.avatars.c1.x).toBe(PLAYER_RADIUS)
    expect(harness.ctx.sessionState.avatars.c1.distanceRun).toBe(0)
  })

  it("generates hybrid islands & scatter waves with >= 2 safe components, >= 5 safe tiles, BFS <= 5, and no consecutive safe repeats", () => {
    const patterns: readonly WarningPattern[] = ["islands", "scatter"]

    for (const pattern of patterns) {
      for (const preset of ARENA_PRESETS) {
        const barrierSet = new Set(preset.barriers)
        const openTiles: number[] = []

        for (let tile = 0; tile < TILE_COUNT; tile += 1) {
          if (!barrierSet.has(tile)) {
            openTiles.push(tile)
          }
        }

        let previousSafeTiles: number[] = []
        let prevWarningCount = 0

        for (let wave = 1; wave <= 5; wave += 1) {
          const warningTiles = selectWarningTiles({
            barriers: preset.barriers,
            wave,
            difficulty: preset.difficulty,
            previousSafeTiles,
            pattern,
          })
          const warningSet = new Set(warningTiles)
          const safeTiles = openTiles.filter((tile) => !warningSet.has(tile))
          const safeSet = new Set(safeTiles)

          expect(warningTiles.length).toBeGreaterThanOrEqual(prevWarningCount)
          prevWarningCount = warningTiles.length
          expect(safeTiles.length).toBeGreaterThanOrEqual(5)
          expect(warningSet.size).toBe(warningTiles.length)

          for (const tile of warningTiles) {
            expect(barrierSet.has(tile)).toBe(false)
          }

          expect(
            countSafeComponents(safeSet, barrierSet),
          ).toBeGreaterThanOrEqual(2)
          expect(
            getMaxBfsDistToSafe(preset.barriers, warningTiles),
          ).toBeLessThanOrEqual(5)

          const prevSafeSet = new Set(previousSafeTiles)

          for (const tile of safeTiles) {
            expect(prevSafeSet.has(tile)).toBe(false)
          }

          previousSafeTiles = safeTiles
        }
      }
    }
  })

  it("applies lava grace margin and triggers the 1.5s beat when everyone is eliminated", () => {
    const lavaTiles = new Set<number>([17])
    const barriers = new Set<number>()

    expect(isFootInLava({ x: 3.5, y: 2.5, lavaTiles, barriers })).toBe(true)
    expect(
      isFootInLava({
        x: 3 + LAVA_GRACE_MARGIN - 0.01,
        y: 2.5,
        lavaTiles,
        barriers,
      }),
    ).toBe(false)
    expect(
      isFootInLava({
        x: 3 + LAVA_GRACE_MARGIN + 0.02,
        y: 2.5,
        lavaTiles,
        barriers,
      }),
    ).toBe(true)

    const players = [makePlayer("p1", "c1", "Ava")]
    const harness = createHarness(players)

    floorIsLavaServerPlugin.onRoundStart(harness.ctx)
    stepLoop(harness, COUNTDOWN_DURATION_SEC + SCRAMBLE_DURATION_SEC)

    expect(harness.getLatestFrame()?.phase).toBe("warning")

    const [hazardTile] = harness.ctx.sessionState.warningTiles
    const hazardPos = tileCenter(hazardTile)

    harness.ctx.sessionState.avatars.c1.x = hazardPos.x
    harness.ctx.sessionState.avatars.c1.y = hazardPos.y
    stepLoop(harness, STANDARD_WARNING_SEC)

    expect(harness.ctx.sessionState.avatars.c1.alive).toBe(false)
    expect(harness.getHeatTimerCancelled()).toBe(true)
    expect(harness.timeouts.at(-1)?.ms).toBe(ALL_ELIMINATED_BEAT_MS)
    expect(harness.allEvents.some((event) => event.event === "splash")).toBe(
      true,
    )
    expect(harness.hostEvents.some((event) => event.event === "splash")).toBe(
      false,
    )
  })

  it("tracks confirmed close calls only when leaving late and not stepping back", () => {
    const players = [
      makePlayer("p1", "c1", "LateEscaper"),
      makePlayer("p2", "c2", "EarlyEscaper"),
      makePlayer("p3", "c3", "SteppedBack"),
    ]
    const harness = createHarness(players)

    floorIsLavaServerPlugin.onRoundStart(harness.ctx)
    stepLoop(harness, COUNTDOWN_DURATION_SEC + SCRAMBLE_DURATION_SEC)

    const { barriers, warningTiles } = harness.ctx.sessionState
    const [hazardTile] = warningTiles
    const hazardPos = tileCenter(hazardTile)
    const safePos = tileCenter(findSafeTile(barriers, warningTiles))

    harness.ctx.sessionState.avatars.c1.x = hazardPos.x
    harness.ctx.sessionState.avatars.c1.y = hazardPos.y
    harness.ctx.sessionState.avatars.c2.x = hazardPos.x
    harness.ctx.sessionState.avatars.c2.y = hazardPos.y
    harness.ctx.sessionState.avatars.c3.x = hazardPos.x
    harness.ctx.sessionState.avatars.c3.y = hazardPos.y

    stepLoop(harness, 0.2)

    harness.ctx.sessionState.avatars.c2.x = safePos.x
    harness.ctx.sessionState.avatars.c2.y = safePos.y

    const lateWaitSec = STANDARD_WARNING_SEC - 0.9

    stepLoop(harness, lateWaitSec)

    harness.ctx.sessionState.avatars.c1.x = safePos.x
    harness.ctx.sessionState.avatars.c1.y = safePos.y
    harness.ctx.sessionState.avatars.c3.x = safePos.x
    harness.ctx.sessionState.avatars.c3.y = safePos.y

    stepLoop(harness, 0.1)

    harness.ctx.sessionState.avatars.c3.x = hazardPos.x
    harness.ctx.sessionState.avatars.c3.y = hazardPos.y

    stepLoop(harness, STANDARD_WARNING_SEC - 0.2 - lateWaitSec - 0.05)

    expect(harness.ctx.sessionState.avatars.c1.alive).toBe(true)
    expect(harness.ctx.sessionState.avatars.c1.closeCalls).toBe(1)
    expect(harness.ctx.sessionState.avatars.c2.alive).toBe(true)
    expect(harness.ctx.sessionState.avatars.c2.closeCalls).toBe(0)
    expect(harness.ctx.sessionState.avatars.c3.alive).toBe(false)
    expect(harness.ctx.sessionState.avatars.c3.closeCalls).toBe(0)

    const closeCallEvents = harness.allEvents.filter(
      (event) => event.event === "closeCall",
    )

    expect(closeCallEvents).toHaveLength(1)
    expect((closeCallEvents[0].payload as { clientId: string }).clientId).toBe(
      "c1",
    )
    expect(
      harness.hostEvents.some((event) => event.event === "closeCall"),
    ).toBe(false)
  })

  it("progresses through all 3 heats (standard -> spicy -> inferno), celebrates, and returns image-badge awards", () => {
    const players = [
      makePlayer("p1", "c1", "Ava"),
      makePlayer("p2", "c2", "Ben"),
    ]
    const harness = createHarness(players)

    floorIsLavaServerPlugin.onRoundStart(harness.ctx)
    expect(harness.ctx.sessionState.heatNumber).toBe(1)
    expect(harness.ctx.sessionState.difficulty).toBe("standard")
    expect(harness.ctx.sessionState.phase).toBe("countdown")
    expect(harness.getHeatTimerStartCount()).toBe(0)
    stepLoop(harness, COUNTDOWN_DURATION_SEC)
    expect(harness.ctx.sessionState.phase).toBe("scramble")
    expect(harness.getHeatTimerStartCount()).toBe(1)

    harness.ctx.sessionState.avatars.c1.distanceRun = 6.24
    harness.ctx.sessionState.avatars.c2.distanceRun = 6.22
    harness.ctx.sessionState.avatars.c1.closeCalls = 2
    harness.ctx.sessionState.avatars.c2.closeCalls = 2

    harness.fireHeatTimer()

    const heat1Clear = harness.getLatestFrame()

    expect(heat1Clear?.phase).toBe("transition")
    expect(heat1Clear?.heatNumber).toBe(1)
    expect(heat1Clear?.totalHeats).toBe(3)
    expect(heat1Clear?.difficulty).toBe("standard")
    expect(harness.timeouts[0]?.ms).toBe(TRANSITION_DURATION_SEC * 1000)

    harness.flushTimeoutAt(0)

    expect(harness.ctx.sessionState.phase).toBe("countdown")
    expect(harness.ctx.sessionState.heatNumber).toBe(2)
    expect(harness.ctx.sessionState.difficulty).toBe("spicy")
    expect(harness.getHeatTimerStartCount()).toBe(1)
    expect(harness.ctx.sessionState.avatars.c1.heatsSurvived).toBe(1)

    stepLoop(harness, COUNTDOWN_DURATION_SEC + SCRAMBLE_DURATION_SEC)
    expect(harness.ctx.sessionState.phaseDuration).toBe(SPICY_WARNING_SEC)
    expect(harness.getHeatTimerStartCount()).toBe(2)

    const heat2SafePos = tileCenter(
      findSafeTile(
        harness.ctx.sessionState.barriers,
        harness.ctx.sessionState.warningTiles,
      ),
    )

    harness.ctx.sessionState.gems = []
    harness.ctx.sessionState.avatars.c1.x = heat2SafePos.x
    harness.ctx.sessionState.avatars.c1.y = heat2SafePos.y
    harness.ctx.sessionState.avatars.c2.x = heat2SafePos.x
    harness.ctx.sessionState.avatars.c2.y = heat2SafePos.y

    stepLoop(harness, SPICY_WARNING_SEC + DROP_DURATION_SEC)
    expect(harness.ctx.sessionState.wave).toBe(2)

    harness.fireHeatTimer()

    const heat2Clear = harness.getLatestFrame()

    expect(heat2Clear?.phase).toBe("transition")
    expect(heat2Clear?.heatNumber).toBe(2)
    expect(heat2Clear?.totalHeats).toBe(3)
    expect(heat2Clear?.difficulty).toBe("spicy")
    expect(harness.timeouts[1]?.ms).toBe(TRANSITION_DURATION_SEC * 1000)

    harness.flushTimeoutAt(1)

    expect(harness.ctx.sessionState.phase).toBe("countdown")
    expect(harness.ctx.sessionState.heatNumber).toBe(3)
    expect(harness.ctx.sessionState.difficulty).toBe("inferno")
    expect(harness.getHeatTimerStartCount()).toBe(2)
    expect(harness.ctx.sessionState.avatars.c1.heatsSurvived).toBe(2)

    stepLoop(harness, COUNTDOWN_DURATION_SEC + SCRAMBLE_DURATION_SEC)
    expect(harness.ctx.sessionState.phaseDuration).toBe(INFERNO_WARNING_SEC)
    expect(harness.getHeatTimerStartCount()).toBe(3)

    const heat3SafePos = tileCenter(
      findSafeTile(
        harness.ctx.sessionState.barriers,
        harness.ctx.sessionState.warningTiles,
      ),
    )

    harness.ctx.sessionState.gems = []
    harness.ctx.sessionState.avatars.c1.x = heat3SafePos.x
    harness.ctx.sessionState.avatars.c1.y = heat3SafePos.y
    harness.ctx.sessionState.avatars.c2.x = heat3SafePos.x
    harness.ctx.sessionState.avatars.c2.y = heat3SafePos.y

    stepLoop(harness, INFERNO_WARNING_SEC + DROP_DURATION_SEC)
    harness.fireHeatTimer()

    expect(CELEBRATE_BEAT_MS).toBe(3600)
    expect(ALL_ELIMINATED_FINALE_MS).toBe(2500)
    expect(harness.getLatestFrame()?.phase).toBe("celebrate")
    expect(harness.timeouts[2]?.ms).toBe(CELEBRATE_BEAT_MS)

    harness.flushTimeoutAt(2)

    const result = harness.getEndedResult()

    expect(result).not.toBeNull()
    expect(result?.summaryTitle).toBe("Floor Is Lava")
    expect(result?.leaderboard?.[0]?.rank).toBe(1)
    expect(result?.leaderboard?.[1]?.rank).toBe(1)
    expect(result?.leaderboard?.[0]?.scoreLabel).toBe("3/3 Rounds Finished")

    const survivorAward = result?.awards.find(
      (award) => award.id === "lava-survivor",
    )
    const closeCallAward = result?.awards.find(
      (award) => award.id === "close-call",
    )
    const runnerAward = result?.awards.find(
      (award) => award.id === "marathon-runner",
    )

    expect(survivorAward?.icon).toBe("/images/floor-is-lava/lava-survivor.png")
    expect(survivorAward?.subtitle).toBe("Stayed safe the longest!")
    expect(survivorAward?.winners).toHaveLength(2)
    expect(survivorAward?.winners[0]?.valueLabel).toBe("3/3 Rounds Finished")
    expect(closeCallAward?.icon).toBe("/images/floor-is-lava/close-call.png")
    expect(closeCallAward?.subtitle).toBe("Jumped away just in time!")
    expect(closeCallAward?.winners).toHaveLength(2)
    expect(closeCallAward?.winners[0]?.valueLabel).toBe("2 close calls")
    expect(runnerAward?.icon).toBe("/images/floor-is-lava/marathon-runner.png")
    expect(runnerAward?.subtitle).toBe("Ran the farthest!")
    expect(runnerAward?.winners).toHaveLength(2)
    expect(runnerAward?.winners[0]?.valueLabel).toBe("6.2m")
    expect(result?.playerStats?.c1.distanceMeters).toBe(6.2)

    const allElimState = floorIsLavaServerPlugin.createSessionState()

    allElimState.avatars.c1 = {
      ...harness.ctx.sessionState.avatars.c1,
      heatsSurvived: 0,
      totalSurvivalSec: 18.44,
      closeCalls: 1,
      distanceRun: 0,
    }
    allElimState.avatars.c2 = {
      ...harness.ctx.sessionState.avatars.c2,
      heatsSurvived: 0,
      totalSurvivalSec: 18.36,
      closeCalls: 0,
      distanceRun: 0,
    }

    const fallbackAwards = buildFloorIsLavaAwards(allElimState, players)

    expect(fallbackAwards[0]?.winners).toHaveLength(2)
    expect(fallbackAwards[0]?.subtitle).toBe("Stayed safe the longest!")
    expect(fallbackAwards[0]?.winners[0]?.valueLabel).toBe("18.4s safe")
    expect(fallbackAwards[1]?.winners[0]?.valueLabel).toBe("1 close call")
    expect(
      fallbackAwards.find((award) => award.id === "marathon-runner"),
    ).toBeUndefined()

    const twoHeatState = floorIsLavaServerPlugin.createSessionState()

    twoHeatState.avatars.c1 = {
      ...harness.ctx.sessionState.avatars.c1,
      heatsSurvived: 2,
      totalSurvivalSec: HEAT_DURATION_SEC * 2,
      closeCalls: 0,
      distanceRun: 0,
    }
    twoHeatState.avatars.c2 = {
      ...harness.ctx.sessionState.avatars.c2,
      heatsSurvived: 1,
      totalSurvivalSec: HEAT_DURATION_SEC + 12,
      closeCalls: 0,
      distanceRun: 0,
    }

    expect(
      buildFloorIsLavaAwards(twoHeatState, players)[0]?.winners[0]?.valueLabel,
    ).toBe("2/3 Rounds Finished")
  })

  it("rate-limits text-only cheers to eliminated players and emits frame + timer on reconnect", () => {
    const players = [makePlayer("p1", "c1", "Ava")]
    const harness = createHarness(players)

    floorIsLavaServerPlugin.onRoundStart(harness.ctx)
    stepLoop(harness, COUNTDOWN_DURATION_SEC)
    harness.tickHeatTimer(19)

    floorIsLavaServerPlugin.onPlayerAction?.(harness.ctx, players[0], {
      type: "cheer",
      payload: { emoji: "NICE!" },
    })
    expect(
      harness.hostEvents.filter((event) => event.event === "cheer"),
    ).toHaveLength(0)

    harness.ctx.sessionState.avatars.c1.alive = false

    floorIsLavaServerPlugin.onPlayerAction?.(harness.ctx, players[0], {
      type: "cheer",
      payload: { emoji: "NICE!" },
    })
    floorIsLavaServerPlugin.onPlayerAction?.(harness.ctx, players[0], {
      type: "cheer",
      payload: { label: "RUN!" },
    })

    let cheers = harness.hostEvents.filter((event) => event.event === "cheer")

    expect(cheers).toHaveLength(1)
    expect((cheers[0].payload as { emoji: string }).emoji).toBe("NICE!")

    stepLoop(harness, CHEER_COOLDOWN_SEC + 0.05)
    floorIsLavaServerPlugin.onPlayerAction?.(harness.ctx, players[0], {
      type: "cheer",
      payload: { emoji: "INVALID" },
    })

    cheers = harness.hostEvents.filter((event) => event.event === "cheer")
    expect(cheers).toHaveLength(2)
    expect((cheers[1].payload as { emoji: string }).emoji).toBe("GO!")
    expect(harness.allEvents.some((event) => event.event === "cheer")).toBe(
      false,
    )

    stepLoop(harness, CHEER_COOLDOWN_SEC + 0.05)
    floorIsLavaServerPlugin.onPlayerAction?.(harness.ctx, players[0], {
      type: "cheer",
      payload: { label: "WOO!" },
    })

    cheers = harness.hostEvents.filter((event) => event.event === "cheer")
    expect(cheers).toHaveLength(3)
    expect((cheers[2].payload as { emoji: string }).emoji).toBe("WOO!")

    harness.playerEvents.length = 0
    harness.hostEvents.length = 0
    floorIsLavaServerPlugin.onPlayerReconnect?.(harness.ctx, players[0])
    floorIsLavaServerPlugin.onHostReconnect?.(harness.ctx)

    expect(harness.playerEvents.map((event) => event.event)).toEqual([
      "frame",
      "timer",
    ])
    expect(
      (harness.playerEvents[1].payload as { timeLeft: number }).timeLeft,
    ).toBe(19)
    expect(harness.hostEvents.map((event) => event.event)).toEqual([
      "frame",
      "timer",
    ])
    expect(
      (harness.hostEvents[1].payload as { timeLeft: number }).timeLeft,
    ).toBe(19)
  })

  it("lets an active warning -> drop final wave finish before transitioning when the timer hits 0", () => {
    const players = [
      makePlayer("p1", "c1", "Survivor"),
      makePlayer("p2", "c2", "Dropper"),
    ]
    const harness = createHarness(players)

    floorIsLavaServerPlugin.onRoundStart(harness.ctx)
    stepLoop(harness, COUNTDOWN_DURATION_SEC + SCRAMBLE_DURATION_SEC)

    expect(harness.ctx.sessionState.phase).toBe("warning")

    const { barriers, warningTiles } = harness.ctx.sessionState
    const safePos = tileCenter(findSafeTile(barriers, warningTiles))
    const [hazardTile] = warningTiles
    const hazardPos = tileCenter(hazardTile)

    harness.ctx.sessionState.avatars.c1.x = safePos.x
    harness.ctx.sessionState.avatars.c1.y = safePos.y
    harness.ctx.sessionState.avatars.c2.x = hazardPos.x
    harness.ctx.sessionState.avatars.c2.y = hazardPos.y

    harness.fireHeatTimer()

    expect(harness.ctx.sessionState.heatTimeExpired).toBe(true)
    expect(harness.ctx.sessionState.phase).toBe("warning")
    expect(harness.getLatestFrame()?.timeLeft).toBe(0)

    stepLoop(harness, STANDARD_WARNING_SEC / 2)

    expect(harness.ctx.sessionState.phase).toBe("warning")
    expect(harness.getLatestFrame()?.timeLeft).toBe(0)

    stepLoop(harness, STANDARD_WARNING_SEC / 2 + 0.05)

    expect(harness.ctx.sessionState.phase).toBe("drop")
    expect(harness.ctx.sessionState.avatars.c1.alive).toBe(true)
    expect(harness.ctx.sessionState.avatars.c2.alive).toBe(false)
    expect(harness.getLatestFrame()?.timeLeft).toBe(0)

    stepLoop(harness, DROP_DURATION_SEC - 0.1)

    expect(harness.ctx.sessionState.phase).toBe("drop")

    stepLoop(harness, 0.15)

    expect(harness.ctx.sessionState.phase).toBe("transition")
    expect(harness.ctx.sessionState.heatNumber).toBe(1)
    expect(harness.ctx.sessionState.heatTimeExpired).toBe(false)
    expect(harness.ctx.sessionState.avatars.c1.heatsSurvived).toBe(1)
    expect(harness.ctx.sessionState.avatars.c1.totalSurvivalSec).toBe(
      HEAT_DURATION_SEC,
    )
    expect(harness.ctx.sessionState.avatars.c2.heatsSurvived).toBe(0)

    harness.flushTimeoutAt(0)
    expect(harness.ctx.sessionState.phase).toBe("countdown")
    expect(harness.ctx.sessionState.heatNumber).toBe(2)
    expect(harness.ctx.sessionState.avatars.c1.alive).toBe(true)
    expect(harness.ctx.sessionState.avatars.c2.alive).toBe(true)
  })

  it("ends the heat immediately when the timer expires during scramble", () => {
    const players = [makePlayer("p1", "c1", "Ava")]
    const harness = createHarness(players)

    floorIsLavaServerPlugin.onRoundStart(harness.ctx)
    stepLoop(harness, COUNTDOWN_DURATION_SEC)

    expect(harness.ctx.sessionState.phase).toBe("scramble")

    harness.fireHeatTimer()

    expect(harness.ctx.sessionState.phase).toBe("transition")
    expect(harness.ctx.sessionState.heatNumber).toBe(1)
    expect(harness.ctx.sessionState.heatTimeExpired).toBe(false)
    expect(harness.ctx.sessionState.avatars.c1.heatsSurvived).toBe(1)
    expect(harness.ctx.sessionState.avatars.c1.totalSurvivalSec).toBe(
      HEAT_DURATION_SEC,
    )

    harness.flushTimeoutAt(0)
    expect(harness.ctx.sessionState.phase).toBe("countdown")
    expect(harness.ctx.sessionState.heatNumber).toBe(2)
    expect(harness.ctx.sessionState.avatars.c1.alive).toBe(true)
  })

  it("enters celebrate for ALL_ELIMINATED_FINALE_MS (2.5s) when everyone falls in Heat 3", () => {
    const players = [makePlayer("p1", "c1", "Ava")]
    const harness = createHarness(players)

    floorIsLavaServerPlugin.onRoundStart(harness.ctx)
    stepLoop(harness, COUNTDOWN_DURATION_SEC)
    harness.fireHeatTimer()
    harness.flushTimeoutAt(0)

    stepLoop(harness, COUNTDOWN_DURATION_SEC)
    harness.fireHeatTimer()
    harness.flushTimeoutAt(1)

    expect(harness.ctx.sessionState.heatNumber).toBe(3)
    expect(harness.ctx.sessionState.difficulty).toBe("inferno")
    expect(harness.ctx.sessionState.phase).toBe("countdown")
    expect(harness.ctx.sessionState.lastSafeTiles).toEqual([])

    stepLoop(harness, COUNTDOWN_DURATION_SEC + SCRAMBLE_DURATION_SEC)

    const [hazardTile] = harness.ctx.sessionState.warningTiles
    const hazardPos = tileCenter(hazardTile)

    expect(
      harness.ctx.sessionState.lastSafeTiles.length,
    ).toBeGreaterThanOrEqual(5)
    harness.ctx.sessionState.avatars.c1.x = hazardPos.x
    harness.ctx.sessionState.avatars.c1.y = hazardPos.y
    stepLoop(harness, INFERNO_WARNING_SEC)

    expect(harness.ctx.sessionState.avatars.c1.alive).toBe(false)
    expect(harness.timeouts[2]?.ms).toBe(ALL_ELIMINATED_BEAT_MS)

    harness.flushTimeoutAt(2)

    expect(harness.getEndedResult()).toBeNull()
    expect(harness.getLatestFrame()?.phase).toBe("celebrate")
    expect(harness.ctx.sessionState.warningTiles).toEqual([])
    expect(harness.ctx.sessionState.lavaTiles).toEqual([])
    expect(harness.ctx.sessionState.phaseDuration).toBe(
      ALL_ELIMINATED_FINALE_MS / 1000,
    )
    expect(harness.timeouts[3]?.ms).toBe(ALL_ELIMINATED_FINALE_MS)

    harness.flushTimeoutAt(3)
    expect(harness.getEndedResult()).not.toBeNull()
  })

  it("holds players stationary during countdowns, buffers move input, and delays the heat timer until GO", () => {
    const players = [makePlayer("p1", "c1", "Ava")]
    const harness = createHarness(players)

    floorIsLavaServerPlugin.onRoundStart(harness.ctx)
    harness.ctx.sessionState.barriers = []
    harness.ctx.sessionState.avatars.c1.x = 2.0
    harness.ctx.sessionState.avatars.c1.y = 2.5

    expect(harness.ctx.sessionState.phase).toBe("countdown")
    expect(harness.getHeatTimerStartCount()).toBe(0)

    floorIsLavaServerPlugin.onPlayerAction?.(harness.ctx, players[0], {
      type: "move",
      payload: { dx: 1, dy: 0 },
    })

    stepLoop(harness, COUNTDOWN_DURATION_SEC - 0.1)

    expect(harness.ctx.sessionState.phase).toBe("countdown")
    expect(harness.ctx.sessionState.avatars.c1.x).toBe(2.0)
    expect(harness.ctx.sessionState.avatars.c1.moving).toBe(false)

    stepLoop(harness, 0.1)

    expect(harness.ctx.sessionState.phase).toBe("scramble")
    expect(harness.getHeatTimerStartCount()).toBe(1)

    harness.tick(0.05)

    expect(harness.ctx.sessionState.avatars.c1.x).toBeCloseTo(
      2.0 + PLAYER_SPEED * 0.05,
      6,
    )
    expect(harness.ctx.sessionState.avatars.c1.moving).toBe(true)
  })

  it("spawns scaled ruby & escapable gold gems away from occupied tiles", () => {
    const [preset] = ARENA_PRESETS
    const barrierSet = new Set(preset.barriers)
    const warningTiles = selectWarningTiles({
      barriers: preset.barriers,
      wave: 2,
      difficulty: preset.difficulty,
      previousSafeTiles: [0, 1, 7],
      pattern: "islands",
    })
    const warningSet = new Set(warningTiles)
    const occupiedTiles = new Set<number>([0, 1, 2, 3, 4])

    const smallClass = spawnWaveGems({
      barriers: preset.barriers,
      warningTiles,
      previousSafeTiles: [0, 1, 7],
      occupiedTiles,
      playerCount: LARGE_CLASS_PLAYER_THRESHOLD - 1,
      nextGemId: 10,
    })

    expect(smallClass.gems).toHaveLength(3)
    expect(smallClass.nextGemId).toBe(13)
    expect(smallClass.gems.filter((gem) => gem.kind === "ruby")).toHaveLength(2)
    expect(smallClass.gems.filter((gem) => gem.kind === "gold")).toHaveLength(1)

    const largeClass = spawnWaveGems({
      barriers: preset.barriers,
      warningTiles,
      previousSafeTiles: [0, 1, 7],
      occupiedTiles,
      playerCount: LARGE_CLASS_PLAYER_THRESHOLD,
      nextGemId: 1,
    })

    expect(largeClass.gems).toHaveLength(4)
    expect(largeClass.nextGemId).toBe(5)
    expect(largeClass.gems.filter((gem) => gem.kind === "ruby")).toHaveLength(3)
    expect(largeClass.gems.filter((gem) => gem.kind === "gold")).toHaveLength(1)

    const seenTiles = new Set<number>()

    for (const gem of largeClass.gems) {
      expect(seenTiles.has(gem.tile)).toBe(false)
      seenTiles.add(gem.tile)
      expect(barrierSet.has(gem.tile)).toBe(false)
      expect(occupiedTiles.has(gem.tile)).toBe(false)
      expect(gem.x).toBe((gem.tile % GRID_COLS) + 0.5)
      expect(gem.y).toBe(Math.floor(gem.tile / GRID_COLS) + 0.5)

      if (gem.kind === "ruby") {
        expect(warningSet.has(gem.tile)).toBe(false)
        expect(gem.value).toBe(RUBY_GEM_POINTS)
      } else {
        expect(warningSet.has(gem.tile)).toBe(true)
        expect(gem.value).toBe(GOLD_GEM_POINTS)
      }
    }

    const goldGem = largeClass.gems.find((gem) => gem.kind === "gold")
    const safeTiles = new Set<number>()

    for (let tile = 0; tile < TILE_COUNT; tile += 1) {
      if (!barrierSet.has(tile) && !warningSet.has(tile)) {
        safeTiles.add(tile)
      }
    }

    expect(goldGem).toBeDefined()

    const goldTile = goldGem?.tile ?? 0
    const distQueue: Array<{ tile: number; dist: number }> = []
    const visited = new Set<number>()

    for (const safeTile of safeTiles) {
      visited.add(safeTile)
      distQueue.push({ tile: safeTile, dist: 0 })
    }

    let head = 0
    let goldDist = Number.POSITIVE_INFINITY

    while (head < distQueue.length) {
      const current = distQueue[head]

      head += 1

      if (current.tile === goldTile) {
        goldDist = current.dist

        break
      }

      for (const neighbor of getOpenNeighbors(current.tile, barrierSet)) {
        if (!visited.has(neighbor)) {
          visited.add(neighbor)
          distQueue.push({ tile: neighbor, dist: current.dist + 1 })
        }
      }
    }

    expect(goldDist).toBe(1)

    const existingGemTiles = new Set<number>(
      largeClass.gems.map((gem) => gem.tile),
    )
    const followUp = spawnWaveGems({
      barriers: preset.barriers,
      warningTiles,
      previousSafeTiles: [0, 1, 7],
      occupiedTiles,
      existingGemTiles,
      playerCount: LARGE_CLASS_PLAYER_THRESHOLD,
      nextGemId: largeClass.nextGemId,
    })

    expect(followUp.gems.length).toBeGreaterThan(0)

    for (const gem of followUp.gems) {
      expect(existingGemTiles.has(gem.tile)).toBe(false)
    }
  })

  it("awards first-come gem pickups to the closest player and banks points even on lava fall", () => {
    const players = [
      makePlayer("p1", "c1", "Closer"),
      makePlayer("p2", "c2", "Farther"),
    ]
    const harness = createHarness(players)

    floorIsLavaServerPlugin.onRoundStart(harness.ctx)
    stepLoop(harness, COUNTDOWN_DURATION_SEC + SCRAMBLE_DURATION_SEC)

    const { warningTiles } = harness.ctx.sessionState
    const [goldTile] = warningTiles
    const goldPos = tileCenter(goldTile)

    harness.ctx.sessionState.gems = [
      {
        id: 99,
        tile: goldTile,
        x: goldPos.x,
        y: goldPos.y,
        kind: "gold",
        value: GOLD_GEM_POINTS,
      },
    ]
    harness.ctx.sessionState.avatars.c1.x = goldPos.x + 0.1
    harness.ctx.sessionState.avatars.c1.y = goldPos.y
    harness.ctx.sessionState.avatars.c2.x = goldPos.x + GEM_PICKUP_RADIUS - 0.05
    harness.ctx.sessionState.avatars.c2.y = goldPos.y

    harness.tick(0.05)

    expect(harness.ctx.sessionState.gems).toHaveLength(0)
    expect(harness.ctx.sessionState.avatars.c1.gemPoints).toBe(GOLD_GEM_POINTS)
    expect(harness.ctx.sessionState.avatars.c2.gemPoints).toBe(0)

    const pickups = harness.allEvents.filter(
      (event) => event.event === "gemPickup",
    )

    expect(pickups).toHaveLength(1)
    expect((pickups[0].payload as { clientId: string }).clientId).toBe("c1")
    expect((pickups[0].payload as { value: number }).value).toBe(
      GOLD_GEM_POINTS,
    )

    stepLoop(harness, STANDARD_WARNING_SEC)

    expect(harness.ctx.sessionState.avatars.c1.alive).toBe(false)
    expect(harness.ctx.sessionState.avatars.c1.gemPoints).toBe(GOLD_GEM_POINTS)
  })

  it("keeps uncollected safe-tile gems across waves until collected or burned by lava", () => {
    const players = [makePlayer("p1", "c1", "Ava")]
    const harness = createHarness(players)

    floorIsLavaServerPlugin.onRoundStart(harness.ctx)
    stepLoop(harness, COUNTDOWN_DURATION_SEC + SCRAMBLE_DURATION_SEC)

    const { barriers, warningTiles } = harness.ctx.sessionState
    const [goldTile] = warningTiles
    const goldPos = tileCenter(goldTile)
    const rubyTile = findSafeTile(barriers, warningTiles)
    const rubyPos = tileCenter(rubyTile)
    const otherTile = findSafeTile([...barriers, rubyTile], warningTiles)
    const otherPos = tileCenter(otherTile)

    harness.ctx.sessionState.avatars.c1.x = otherPos.x
    harness.ctx.sessionState.avatars.c1.y = otherPos.y
    harness.ctx.sessionState.gems = [
      {
        id: 1,
        tile: goldTile,
        x: goldPos.x,
        y: goldPos.y,
        kind: "gold",
        value: GOLD_GEM_POINTS,
      },
      {
        id: 2,
        tile: rubyTile,
        x: rubyPos.x,
        y: rubyPos.y,
        kind: "ruby",
        value: RUBY_GEM_POINTS,
      },
    ]

    stepLoop(harness, STANDARD_WARNING_SEC)

    expect(harness.ctx.sessionState.phase).toBe("drop")

    let burns = harness.allEvents.filter((event) => event.event === "gemBurn")

    expect(burns).toHaveLength(1)
    expect((burns[0].payload as { gemId: number }).gemId).toBe(1)
    expect(harness.ctx.sessionState.gems).toHaveLength(1)
    expect(harness.ctx.sessionState.gems[0]?.id).toBe(2)

    harness.ctx.sessionState.avatars.c1.x = rubyPos.x
    harness.ctx.sessionState.avatars.c1.y = rubyPos.y
    harness.tick(0.05)

    expect(harness.ctx.sessionState.gems).toHaveLength(0)
    expect(harness.ctx.sessionState.avatars.c1.gemPoints).toBe(RUBY_GEM_POINTS)

    harness.ctx.sessionState.avatars.c1.x = otherPos.x
    harness.ctx.sessionState.avatars.c1.y = otherPos.y
    harness.ctx.sessionState.gems = [
      {
        id: 3,
        tile: rubyTile,
        x: rubyPos.x,
        y: rubyPos.y,
        kind: "ruby",
        value: RUBY_GEM_POINTS,
      },
    ]
    stepLoop(harness, DROP_DURATION_SEC)

    expect(harness.ctx.sessionState.phase).toBe("scramble")
    expect(harness.ctx.sessionState.gems.map((gem) => gem.id)).toEqual([3])

    harness.ctx.sessionState.gems.push({
      id: 4,
      tile: otherTile,
      x: otherPos.x,
      y: otherPos.y,
      kind: "ruby",
      value: RUBY_GEM_POINTS,
    })
    harness.tick(0.05)

    expect(harness.ctx.sessionState.avatars.c1.gemPoints).toBe(
      RUBY_GEM_POINTS * 2,
    )
    expect(harness.ctx.sessionState.gems.map((gem) => gem.id)).toEqual([3])

    stepLoop(harness, SCRAMBLE_DURATION_SEC)

    expect(harness.ctx.sessionState.phase).toBe("warning")
    expect(harness.ctx.sessionState.warningTiles.includes(rubyTile)).toBe(true)
    expect(harness.ctx.sessionState.gems.some((gem) => gem.id === 3)).toBe(true)
    expect(harness.ctx.sessionState.gems.length).toBeGreaterThan(1)
    expect(
      new Set(harness.ctx.sessionState.gems.map((gem) => gem.tile)).size,
    ).toBe(harness.ctx.sessionState.gems.length)

    const wave2SafePos = tileCenter(
      findSafeTile(
        [
          ...harness.ctx.sessionState.barriers,
          ...harness.ctx.sessionState.gems.map((gem) => gem.tile),
        ],
        harness.ctx.sessionState.warningTiles,
      ),
    )

    harness.ctx.sessionState.avatars.c1.x = wave2SafePos.x
    harness.ctx.sessionState.avatars.c1.y = wave2SafePos.y
    stepLoop(harness, STANDARD_WARNING_SEC)

    expect(harness.ctx.sessionState.phase).toBe("drop")
    burns = harness.allEvents.filter((event) => event.event === "gemBurn")
    expect(
      burns.some((event) => (event.payload as { gemId: number }).gemId === 3),
    ).toBe(true)
    expect(harness.ctx.sessionState.gems.some((gem) => gem.id === 3)).toBe(
      false,
    )
  })

  it("ranks leaderboard by heats survived -> gem points -> survival seconds and awards Gem Hunter ties", () => {
    const players = [
      makePlayer("p1", "c1", "GemChamp"),
      makePlayer("p2", "c2", "GemTie"),
      makePlayer("p3", "c3", "SurvivorZero"),
    ]
    const harness = createHarness(players)

    floorIsLavaServerPlugin.onRoundStart(harness.ctx)
    stepLoop(harness, COUNTDOWN_DURATION_SEC)
    harness.fireHeatTimer()
    harness.flushTimeoutAt(0)
    stepLoop(harness, COUNTDOWN_DURATION_SEC)
    harness.fireHeatTimer()
    harness.flushTimeoutAt(1)
    stepLoop(harness, COUNTDOWN_DURATION_SEC)

    harness.ctx.sessionState.avatars.c1.gemPoints = 3
    harness.ctx.sessionState.avatars.c2.gemPoints = 3
    harness.ctx.sessionState.avatars.c3.gemPoints = 0
    harness.ctx.sessionState.avatars.c1.totalSurvivalSec = HEAT_DURATION_SEC * 2
    harness.ctx.sessionState.avatars.c2.totalSurvivalSec =
      HEAT_DURATION_SEC * 2 - 2
    harness.ctx.sessionState.avatars.c3.totalSurvivalSec =
      HEAT_DURATION_SEC * 2 + 5

    harness.fireHeatTimer()
    harness.flushTimeoutAt(2)

    const result = harness.getEndedResult()

    expect(result).not.toBeNull()
    expect(result?.leaderboard?.[0]?.clientId).toBe("c1")
    expect(result?.leaderboard?.[0]?.rank).toBe(1)
    expect(result?.leaderboard?.[0]?.scoreLabel).toBe(
      "3/3 Rounds Finished · 3 pts",
    )
    expect(result?.leaderboard?.[1]?.clientId).toBe("c2")
    expect(result?.leaderboard?.[1]?.rank).toBe(2)
    expect(result?.leaderboard?.[1]?.scoreLabel).toBe(
      "3/3 Rounds Finished · 3 pts",
    )
    expect(result?.leaderboard?.[2]?.clientId).toBe("c3")
    expect(result?.leaderboard?.[2]?.rank).toBe(3)
    expect(result?.leaderboard?.[2]?.scoreLabel).toBe("3/3 Rounds Finished")
    expect(result?.playerStats?.c1.gemPoints).toBe(3)

    const gemAward = result?.awards.find((award) => award.id === "gem-hunter")

    expect(gemAward?.title).toBe("Gem Hunter")
    expect(gemAward?.subtitle).toBe("Got the most gems!")
    expect(gemAward?.icon).toBe("/images/floor-is-lava/gem-hunter.png")
    expect(gemAward?.winners).toHaveLength(2)
    expect(gemAward?.winners[0]?.valueLabel).toBe("3 gem pts")

    const noGemsState = floorIsLavaServerPlugin.createSessionState()

    noGemsState.avatars.c1 = {
      ...harness.ctx.sessionState.avatars.c1,
      gemPoints: 0,
    }
    expect(
      buildFloorIsLavaAwards(noGemsState, [players[0]]).find(
        (award) => award.id === "gem-hunter",
      ),
    ).toBeUndefined()
  })

  it("resolves lobby difficulty presets and defaults invalid values to normal", () => {
    expect(resolveDifficultyPreset()).toBe("normal")
    expect(resolveDifficultyPreset({})).toBe("normal")
    expect(resolveDifficultyPreset({ difficulty: "extreme" })).toBe("normal")
    expect(resolveDifficultyPreset({ difficulty: 123 })).toBe("normal")
    expect(resolveDifficultyPreset({ difficulty: "easy" })).toBe("easy")
    expect(resolveDifficultyPreset({ difficulty: "normal" })).toBe("normal")
    expect(resolveDifficultyPreset({ difficulty: "hard" })).toBe("hard")
  })

  it("scales warning durations across all 3 heats for easy, normal, and hard presets", () => {
    const presets: readonly DifficultyPreset[] = ["easy", "normal", "hard"]

    for (const preset of presets) {
      const config = DIFFICULTY_CONFIGS[preset]
      const harness = createHarness(
        [makePlayer("p1", "c1", "Ava")],
        undefined,
        {
          difficulty: preset,
        },
      )

      floorIsLavaServerPlugin.onRoundStart(harness.ctx)
      stepLoop(harness, COUNTDOWN_DURATION_SEC + SCRAMBLE_DURATION_SEC)
      expect(harness.ctx.sessionState.phaseDuration).toBe(
        config.warningSec.standard,
      )

      const heat1SafePos = tileCenter(
        findSafeTile(
          harness.ctx.sessionState.barriers,
          harness.ctx.sessionState.warningTiles,
        ),
      )

      harness.ctx.sessionState.avatars.c1.x = heat1SafePos.x
      harness.ctx.sessionState.avatars.c1.y = heat1SafePos.y
      harness.fireHeatTimer()
      stepLoop(harness, config.warningSec.standard + DROP_DURATION_SEC)
      harness.flushTimeoutAt(0)
      stepLoop(harness, COUNTDOWN_DURATION_SEC + SCRAMBLE_DURATION_SEC)
      expect(harness.ctx.sessionState.phaseDuration).toBe(
        config.warningSec.spicy,
      )

      const heat2SafePos = tileCenter(
        findSafeTile(
          harness.ctx.sessionState.barriers,
          harness.ctx.sessionState.warningTiles,
        ),
      )

      harness.ctx.sessionState.avatars.c1.x = heat2SafePos.x
      harness.ctx.sessionState.avatars.c1.y = heat2SafePos.y
      harness.fireHeatTimer()
      stepLoop(harness, config.warningSec.spicy + DROP_DURATION_SEC)
      harness.flushTimeoutAt(1)
      stepLoop(harness, COUNTDOWN_DURATION_SEC + SCRAMBLE_DURATION_SEC)
      expect(harness.ctx.sessionState.phaseDuration).toBe(
        config.warningSec.inferno,
      )
    }
  })

  it("scales warning tile counts, minimum safe tiles, and keeps arenas reachable across presets", () => {
    const [arena] = ARENA_PRESETS
    const openCount = TILE_COUNT - arena.barriers.length
    const easyWave1 = selectWarningTiles({
      barriers: arena.barriers,
      wave: 1,
      difficulty: arena.difficulty,
      difficultyPreset: "easy",
      pattern: "scatter",
    })
    const normalWave1 = selectWarningTiles({
      barriers: arena.barriers,
      wave: 1,
      difficulty: arena.difficulty,
      difficultyPreset: "normal",
      pattern: "scatter",
    })
    const hardWave1 = selectWarningTiles({
      barriers: arena.barriers,
      wave: 1,
      difficulty: arena.difficulty,
      difficultyPreset: "hard",
      pattern: "scatter",
    })

    expect(easyWave1.length).toBeLessThan(normalWave1.length)
    expect(normalWave1.length).toBeLessThan(hardWave1.length)

    const presets: readonly DifficultyPreset[] = ["easy", "normal", "hard"]

    for (const preset of presets) {
      const config = DIFFICULTY_CONFIGS[preset]

      for (const arenaPreset of ARENA_PRESETS) {
        const warningTiles = selectWarningTiles({
          barriers: arenaPreset.barriers,
          wave: 4,
          difficulty: arenaPreset.difficulty,
          difficultyPreset: preset,
          pattern: "scatter",
        })
        const presetOpenCount = TILE_COUNT - arenaPreset.barriers.length

        expect(presetOpenCount - warningTiles.length).toBeGreaterThanOrEqual(
          config.minSafeTiles,
        )
        expect(
          getMaxBfsDistToSafe(arenaPreset.barriers, warningTiles),
        ).toBeLessThanOrEqual(5)
      }
    }

    expect(openCount - easyWave1.length).toBeGreaterThanOrEqual(
      DIFFICULTY_CONFIGS.easy.minSafeTiles,
    )
    expect(DIFFICULTY_CONFIGS.easy.minSafeTiles).toBe(7)
    expect(DIFFICULTY_CONFIGS.normal.minSafeTiles).toBe(5)
    expect(DIFFICULTY_CONFIGS.hard.minSafeTiles).toBe(4)
  })

  it("applies wider lava edge forgiveness on easy mode only", () => {
    const presets: readonly DifficultyPreset[] = ["easy", "normal", "hard"]

    for (const preset of presets) {
      const harness = createHarness(
        [makePlayer("p1", "c1", "Ava")],
        undefined,
        {
          difficulty: preset,
        },
      )

      floorIsLavaServerPlugin.onRoundStart(harness.ctx)
      stepLoop(harness, COUNTDOWN_DURATION_SEC + SCRAMBLE_DURATION_SEC)

      harness.ctx.sessionState.barriers = []
      harness.ctx.sessionState.warningTiles = [17]
      harness.ctx.sessionState.avatars.c1.x = 3.16
      harness.ctx.sessionState.avatars.c1.y = 2.5

      stepLoop(harness, DIFFICULTY_CONFIGS[preset].warningSec.standard)

      expect(harness.ctx.sessionState.phase).toBe("drop")
      expect(harness.ctx.sessionState.avatars.c1.alive).toBe(preset === "easy")
    }
  })

  it("scales close-call escape windows for easy, normal, and hard presets", () => {
    const runEscapeTest = (
      preset: DifficultyPreset,
      exitWithRemainingSec: number,
    ): number => {
      const harness = createHarness(
        [makePlayer("p1", "c1", "Ava")],
        undefined,
        {
          difficulty: preset,
        },
      )

      floorIsLavaServerPlugin.onRoundStart(harness.ctx)
      stepLoop(harness, COUNTDOWN_DURATION_SEC + SCRAMBLE_DURATION_SEC)

      const { barriers, warningTiles } = harness.ctx.sessionState
      const [hazardTile] = warningTiles
      const hazardPos = tileCenter(hazardTile)
      const safePos = tileCenter(findSafeTile(barriers, warningTiles))
      const warningSec = DIFFICULTY_CONFIGS[preset].warningSec.standard

      harness.ctx.sessionState.avatars.c1.x = hazardPos.x
      harness.ctx.sessionState.avatars.c1.y = hazardPos.y
      stepLoop(harness, warningSec - exitWithRemainingSec - 0.05)

      harness.ctx.sessionState.avatars.c1.x = safePos.x
      harness.ctx.sessionState.avatars.c1.y = safePos.y
      stepLoop(harness, 0.05)
      stepLoop(harness, exitWithRemainingSec + 0.05)

      return harness.ctx.sessionState.avatars.c1.closeCalls
    }

    expect(runEscapeTest("easy", 1.1)).toBe(1)
    expect(runEscapeTest("normal", 1.1)).toBe(0)
    expect(runEscapeTest("normal", 0.9)).toBe(1)
    expect(runEscapeTest("hard", 0.9)).toBe(0)
    expect(runEscapeTest("hard", 0.75)).toBe(1)
  })

  it("completes a fast headless 3-bot simulation (random, greedy, careful) with no NaN or dead ends", () => {
    const botPlayers = [
      makePlayer("p-rand", "bot-random", "RandomBot"),
      makePlayer("p-greed", "bot-greedy", "GreedyBot"),
      makePlayer("p-care", "bot-careful", "CarefulBot"),
    ]
    const harness = createHarness(botPlayers)
    let seed = 42

    const nextRand = (): number => {
      seed = (seed * 1664525 + 1013904223) % 4294967296

      return seed / 4294967296
    }

    const vectorToward = (
      from: { x: number; y: number },
      to: { x: number; y: number },
    ): { dx: number; dy: number } => {
      const diffX = to.x - from.x
      const diffY = to.y - from.y
      const dist = Math.hypot(diffX, diffY)

      if (dist < 0.05) {
        return { dx: 0, dy: 0 }
      }

      return { dx: diffX / dist, dy: diffY / dist }
    }

    const pickNearestSafe = (
      state: FloorIsLavaSession,
      pos: { x: number; y: number },
    ): { x: number; y: number } => {
      const hazards = new Set<number>([
        ...state.barriers,
        ...state.warningTiles,
        ...state.lavaTiles,
      ])
      let best = pos
      let bestDist = Number.POSITIVE_INFINITY

      for (let tile = 0; tile < TILE_COUNT; tile += 1) {
        if (hazards.has(tile)) {
          continue
        }

        const center = tileCenter(tile)
        const dist = Math.hypot(center.x - pos.x, center.y - pos.y)

        if (dist < bestDist) {
          bestDist = dist
          best = center
        }
      }

      return best
    }

    floorIsLavaServerPlugin.onRoundStart(harness.ctx)

    let firedTimerHeat = 0
    let flushedTimeoutCount = 0
    let ticks = 0
    const maxTicks = 4000

    while (harness.getEndedResult() === null && ticks < maxTicks) {
      ticks += 1
      const state = harness.ctx.sessionState

      if (state.phase === "transition" || state.phase === "celebrate") {
        while (flushedTimeoutCount < harness.timeouts.length) {
          const entry = harness.timeouts[flushedTimeoutCount]
          flushedTimeoutCount += 1

          if (!entry.cancelled) {
            entry.fn()

            break
          }
        }

        continue
      }

      if (
        state.heatElapsedSec >= HEAT_DURATION_SEC &&
        firedTimerHeat < state.heatNumber &&
        !state.heatEnding
      ) {
        firedTimerHeat = state.heatNumber
        harness.fireHeatTimer()

        continue
      }

      const randAv = state.avatars["bot-random"]

      if (randAv.alive) {
        const roll = nextRand()
        let payload = { dx: nextRand() * 2 - 1, dy: nextRand() * 2 - 1 }

        if (roll < 0.05) {
          payload = { dx: Number.NaN, dy: 0 }
        } else if (roll < 0.1) {
          payload = { dx: 99, dy: -99 }
        }

        floorIsLavaServerPlugin.onPlayerAction?.(harness.ctx, botPlayers[0], {
          type: "move",
          payload,
        })
      } else {
        floorIsLavaServerPlugin.onPlayerAction?.(harness.ctx, botPlayers[0], {
          type: "cheer",
          payload: { label: "GO!" },
        })
      }

      const greedAv = state.avatars["bot-greedy"]

      if (greedAv.alive) {
        const gold = state.gems.find((gem) => gem.kind === "gold")
        const targetGem = gold ?? state.gems.at(0)
        const target =
          targetGem !== undefined
            ? { x: targetGem.x, y: targetGem.y }
            : pickNearestSafe(state, greedAv)
        const vec = vectorToward(greedAv, target)

        floorIsLavaServerPlugin.onPlayerAction?.(harness.ctx, botPlayers[1], {
          type: "move",
          payload: vec,
        })
      }

      const careAv = state.avatars["bot-careful"]

      if (careAv.alive) {
        const ruby = state.gems.find(
          (gem) =>
            gem.kind === "ruby" && !state.warningTiles.includes(gem.tile),
        )
        const safeTarget =
          state.phase === "warning" || state.phase === "drop" || !ruby
            ? pickNearestSafe(state, careAv)
            : { x: ruby.x, y: ruby.y }
        const vec = vectorToward(careAv, safeTarget)

        floorIsLavaServerPlugin.onPlayerAction?.(harness.ctx, botPlayers[2], {
          type: "move",
          payload: vec,
        })
      }

      harness.tick(1 / SERVER_HZ)

      if (state.heatEnding && flushedTimeoutCount < harness.timeouts.length) {
        const entry = harness.timeouts[flushedTimeoutCount]
        flushedTimeoutCount += 1

        if (!entry.cancelled) {
          entry.fn()
        }
      }

      const barrierSet = new Set(state.barriers)

      for (const player of botPlayers) {
        const avatar = state.avatars[player.clientId]

        expect(Number.isFinite(avatar.x)).toBe(true)
        expect(Number.isFinite(avatar.y)).toBe(true)
        expect(Number.isFinite(avatar.distanceRun)).toBe(true)
        expect(Number.isFinite(avatar.totalSurvivalSec)).toBe(true)
        expect(avatar.x).toBeGreaterThanOrEqual(PLAYER_RADIUS - 1e-6)
        expect(avatar.x).toBeLessThanOrEqual(GRID_COLS - PLAYER_RADIUS + 1e-6)
        expect(avatar.y).toBeGreaterThanOrEqual(PLAYER_RADIUS - 1e-6)
        expect(avatar.y).toBeLessThanOrEqual(GRID_ROWS - PLAYER_RADIUS + 1e-6)

        if (avatar.alive) {
          const tile = Math.floor(avatar.y) * GRID_COLS + Math.floor(avatar.x)

          expect(barrierSet.has(tile)).toBe(false)
        }
      }
    }

    const result = harness.getEndedResult()

    expect(ticks).toBeLessThan(maxTicks)
    expect(result).not.toBeNull()
    expect(result?.leaderboard).toHaveLength(3)
    expect(result?.awards.length).toBeGreaterThan(0)
  })
})

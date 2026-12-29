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
  CAMPAIGN_TIERS,
  CELEBRATE_BEAT_MS,
  CHEER_COOLDOWN_SEC,
  clampMoveVector,
  COUNTDOWN_DURATION_SEC,
  countSafeComponents,
  DIFFICULTY_CONFIGS,
  DROP_DURATION_SEC,
  floorIsLavaServerPlugin,
  GEM_PICKUP_RADIUS,
  getTierWarningDurationSec,
  GOLD_GEM_POINTS,
  GRID_COLS,
  GRID_ROWS,
  HEAT_DURATION_SEC,
  HEATS_PER_ROUND,
  INFERNO_WARNING_SEC,
  isFootInLava,
  LARGE_CLASS_PLAYER_THRESHOLD,
  LAVA_GRACE_MARGIN,
  MAX_CAMPAIGN_TIER,
  pickNextArenaForRound,
  pickNextMap,
  PLAYER_RADIUS,
  PLAYER_SPEED,
  resolveArenaCollision,
  resolveCampaignTier,
  resolveDifficultyPreset,
  RUBY_GEM_POINTS,
  SCRAMBLE_DURATION_SEC,
  selectWarningTiles,
  SERVER_HZ,
  spawnWaveGems,
  STANDARD_WARNING_SEC,
  TILE_COUNT,
  TRANSITION_DURATION_SEC,
  type CampaignTier,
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

interface HarnessOptions {
  existingSession?: FloorIsLavaSession
  settings?: MinigameSettingsValues
  roundNumber?: number
}

const createHarness = (
  players: MinigamePlayer[],
  options: HarnessOptions = {},
): TestHarness => {
  const { existingSession, settings, roundNumber = 1 } = options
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
    roundNumber,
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
  it("exports the exact emoji-free persistent Escalating Campaign manifest metadata", () => {
    expect(floorIsLavaManifest).toEqual({
      id: "floor-is-lava",
      name: "Floor Is Lava",
      description:
        "Dodge melting volcanic tiles across escalating rounds and collect gems!",
      icon: "",
      kind: "persistent",
      supportsVersus: true,
      supportsPractice: false,
      minPlayers: 1,
      defaultDurationSec: 52,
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
          text: "Move off shaking orange tiles before they crack and shrink!",
          image: "/images/floor-is-lava/tutorial-2.webp",
        },
        {
          text: "Stay on safe stone tiles when the floor melts into glowing lava!",
          image: "/images/floor-is-lava/tutorial-3.webp",
        },
        {
          text: "Grab Ruby (+1) and Gold (+2) gems as each new arena heats up!",
          image: "/images/floor-is-lava/tutorial-4.webp",
        },
      ],
      devOnly: false,
    })
    expect(floorIsLavaManifest.partyMixEligible).toBeUndefined()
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
    expect(HEATS_PER_ROUND).toBe(2)
    expect(HEAT_DURATION_SEC).toBe(20)
    expect(MAX_CAMPAIGN_TIER).toBe(6)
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

  it("runs 2 quick heats per round, persists stats across rounds, scales R1-6 + R7+, and returns awards via getSessionAwards", () => {
    const players = [
      makePlayer("p1", "c1", "Ava"),
      makePlayer("p2", "c2", "Ben"),
    ]
    const sharedSession = floorIsLavaServerPlugin.createSessionState()

    // Round 1 (Standard Warmup)
    const r1 = createHarness(players, {
      existingSession: sharedSession,
      roundNumber: 1,
    })

    floorIsLavaServerPlugin.onRoundStart(r1.ctx)
    expect(sharedSession.roundNumber).toBe(1)
    expect(sharedSession.campaignTier).toBe(1)
    expect(sharedSession.tierLabel).toBe("Standard Warmup")
    expect(sharedSession.heatNumber).toBe(1)
    expect(sharedSession.difficulty).toBe("standard")
    expect(sharedSession.phase).toBe("countdown")
    expect(r1.getHeatTimerStartCount()).toBe(0)
    stepLoop(r1, COUNTDOWN_DURATION_SEC)
    expect(sharedSession.phase).toBe("scramble")
    expect(r1.getHeatTimerStartCount()).toBe(1)

    sharedSession.avatars.c1.distanceRun = 4.24
    sharedSession.avatars.c2.distanceRun = 4.22
    sharedSession.avatars.c1.closeCalls = 1
    sharedSession.avatars.c2.closeCalls = 1

    r1.fireHeatTimer()

    const heat1Clear = r1.getLatestFrame()

    expect(heat1Clear?.phase).toBe("transition")
    expect(heat1Clear?.heatNumber).toBe(1)
    expect(heat1Clear?.totalHeats).toBe(2)
    expect(heat1Clear?.roundNumber).toBe(1)
    expect(r1.timeouts[0]?.ms).toBe(TRANSITION_DURATION_SEC * 1000)

    r1.flushTimeoutAt(0)

    expect(sharedSession.phase).toBe("countdown")
    expect(sharedSession.heatNumber).toBe(2)
    expect(sharedSession.avatars.c1.heatsSurvived).toBe(1)
    expect(sharedSession.avatars.c1.roundHeatsSurvived).toBe(1)

    stepLoop(r1, COUNTDOWN_DURATION_SEC + SCRAMBLE_DURATION_SEC)
    expect(sharedSession.phaseDuration).toBe(STANDARD_WARNING_SEC)
    expect(r1.getHeatTimerStartCount()).toBe(2)

    // Move survivors onto a safe tile before the final wave drops so survival assertions are deterministic
    const r1SafePos = tileCenter(
      findSafeTile(sharedSession.barriers, sharedSession.warningTiles),
    )

    sharedSession.avatars.c1.x = r1SafePos.x
    sharedSession.avatars.c1.y = r1SafePos.y
    sharedSession.avatars.c2.x = r1SafePos.x
    sharedSession.avatars.c2.y = r1SafePos.y

    r1.fireHeatTimer()
    stepLoop(r1, STANDARD_WARNING_SEC + DROP_DURATION_SEC)

    expect(CELEBRATE_BEAT_MS).toBe(2500)
    expect(ALL_ELIMINATED_FINALE_MS).toBe(2200)
    expect(r1.getLatestFrame()?.phase).toBe("celebrate")
    expect(r1.timeouts[1]?.ms).toBe(CELEBRATE_BEAT_MS)

    r1.flushTimeoutAt(1)

    const r1Result = r1.getEndedResult()

    expect(r1Result).not.toBeNull()
    expect(r1Result?.summaryTitle).toBe("Floor Is Lava · Round 1")
    // Persistent rounds emit empty per-round awards and defer badges to getSessionAwards
    expect(r1Result?.awards).toEqual([])
    expect(sharedSession.totalHeatsCompleted).toBe(2)
    expect(sharedSession.roundsCompleted).toBe(1)

    // Round 2 (Standard+) preserves cumulative stats and initializes late joiners
    const latePlayer = makePlayer("p3", "c3", "Cara")
    const r2 = createHarness([...players, latePlayer], {
      existingSession: sharedSession,
      roundNumber: 2,
    })

    floorIsLavaServerPlugin.onRoundStart(r2.ctx)
    expect(sharedSession.roundNumber).toBe(2)
    expect(sharedSession.campaignTier).toBe(2)
    expect(sharedSession.tierLabel).toBe("Standard+")
    expect(sharedSession.avatars.c1.heatsSurvived).toBe(2)
    expect(sharedSession.avatars.c1.roundHeatsSurvived).toBe(0)
    expect(sharedSession.avatars.c1.distanceRun).toBeCloseTo(4.24, 2)
    expect(sharedSession.avatars.c3.heatsSurvived).toBe(0)

    // Add 1 more heat for Ava only, then finish Heat 2
    stepLoop(r2, COUNTDOWN_DURATION_SEC)
    sharedSession.avatars.c1.distanceRun += 2.0
    sharedSession.avatars.c1.closeCalls += 1
    sharedSession.avatars.c1.gemPoints = 3
    sharedSession.avatars.c3.alive = false
    r2.fireHeatTimer()
    r2.flushTimeoutAt(0)
    stepLoop(r2, COUNTDOWN_DURATION_SEC)
    r2.fireHeatTimer()
    r2.flushTimeoutAt(1)

    const r2Result = r2.getEndedResult()

    expect(r2Result?.awards).toEqual([])
    expect(sharedSession.totalHeatsCompleted).toBe(4)
    expect(sharedSession.roundsCompleted).toBe(2)
    expect(r2Result?.playerStats?.c1.heatsSurvived).toBe(4)
    expect(r2Result?.playerStats?.c1.heatsPlayed).toBe(4)
    expect(r2Result?.playerStats?.c1.roundsPlayed).toBe(2)
    expect(r2Result?.playerStats?.c1.distanceMeters).toBe(6.2)

    const awards =
      floorIsLavaServerPlugin.getSessionAwards?.(sharedSession, [
        ...players,
        latePlayer,
      ]) ?? []
    const survivorAward = awards.find((award) => award.id === "lava-survivor")
    const closeCallAward = awards.find((award) => award.id === "close-call")
    const runnerAward = awards.find((award) => award.id === "marathon-runner")
    const gemAward = awards.find((award) => award.id === "gem-hunter")

    expect(survivorAward?.icon).toBe("/images/floor-is-lava/lava-survivor.png")
    expect(survivorAward?.winners[0]?.valueLabel).toBe("4/4 Heats Survived")
    expect(closeCallAward?.icon).toBe("/images/floor-is-lava/close-call.png")
    expect(closeCallAward?.winners[0]?.valueLabel).toBe("2 close calls")
    expect(runnerAward?.icon).toBe("/images/floor-is-lava/marathon-runner.png")
    expect(runnerAward?.winners[0]?.valueLabel).toBe("6.2m")
    expect(gemAward?.icon).toBe("/images/floor-is-lava/gem-hunter.png")
    expect(gemAward?.winners[0]?.valueLabel).toBe("3 gem pts")

    const allElimState = floorIsLavaServerPlugin.createSessionState()

    allElimState.avatars.c1 = {
      ...sharedSession.avatars.c1,
      heatsSurvived: 0,
      totalSurvivalSec: 18.44,
      closeCalls: 1,
      distanceRun: 0,
    }
    allElimState.avatars.c2 = {
      ...sharedSession.avatars.c2,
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
  })

  it("scales smoothly across Rounds 1-6 without repeating maps and holds Tier 6 with variation on Round 7+", () => {
    const tiers: readonly CampaignTier[] = [1, 2, 3, 4, 5, 6]
    let prevWarn = Number.POSITIVE_INFINITY
    let prevWave1Ratio = 0

    for (const tier of tiers) {
      expect(resolveCampaignTier(tier)).toBe(tier)
      const warn = getTierWarningDurationSec(tier, "normal")
      const [ratio] = CAMPAIGN_TIERS[tier].dangerRatios

      expect(warn).toBeLessThan(prevWarn)
      expect(ratio).toBeGreaterThan(prevWave1Ratio)
      prevWarn = warn
      prevWave1Ratio = ratio
    }

    expect(resolveCampaignTier(7)).toBe(6)
    expect(resolveCampaignTier(12)).toBe(6)

    const session = floorIsLavaServerPlugin.createSessionState()
    const seenMapsR1To6 = new Set<string>()

    for (let round = 1; round <= 6; round += 1) {
      session.roundNumber = round
      session.campaignTier = resolveCampaignTier(round)

      for (let heat = 0; heat < HEATS_PER_ROUND; heat += 1) {
        const map = pickNextArenaForRound(session)

        expect(seenMapsR1To6.has(map.id)).toBe(false)
        seenMapsR1To6.add(map.id)
      }
    }

    expect(seenMapsR1To6.size).toBe(12)

    // Rounds 7-10 stay capped at Tier 6 and never repeat maps back-to-back
    let lastId = session.recentMapIds.at(-1)
    const r7To10Maps: string[] = []

    for (let round = 7; round <= 10; round += 1) {
      session.roundNumber = round
      session.campaignTier = resolveCampaignTier(round)
      expect(session.campaignTier).toBe(6)

      for (let heat = 0; heat < HEATS_PER_ROUND; heat += 1) {
        const map = pickNextArenaForRound(session)

        expect(map.id).not.toBe(lastId)
        lastId = map.id
        r7To10Maps.push(map.id)
      }
    }

    expect(new Set(r7To10Maps).size).toBe(8)
  })

  it("rate-limits text-only cheers to eliminated players and emits frame + timer on reconnect", () => {
    const players = [makePlayer("p1", "c1", "Ava")]
    const harness = createHarness(players)

    floorIsLavaServerPlugin.onRoundStart(harness.ctx)
    stepLoop(harness, COUNTDOWN_DURATION_SEC)
    harness.tickHeatTimer(19)

    floorIsLavaServerPlugin.onPlayerAction?.(harness.ctx, players[0], {
      type: "cheer",
      payload: { label: "NICE!" },
    })
    expect(
      harness.hostEvents.filter((event) => event.event === "cheer"),
    ).toHaveLength(0)

    harness.ctx.sessionState.avatars.c1.alive = false

    floorIsLavaServerPlugin.onPlayerAction?.(harness.ctx, players[0], {
      type: "cheer",
      payload: { label: "NICE!" },
    })
    floorIsLavaServerPlugin.onPlayerAction?.(harness.ctx, players[0], {
      type: "cheer",
      payload: { label: "RUN!" },
    })

    let cheers = harness.hostEvents.filter((event) => event.event === "cheer")

    expect(cheers).toHaveLength(1)
    expect((cheers[0].payload as { label: string }).label).toBe("NICE!")

    stepLoop(harness, CHEER_COOLDOWN_SEC + 0.05)
    floorIsLavaServerPlugin.onPlayerAction?.(harness.ctx, players[0], {
      type: "cheer",
      payload: { label: "INVALID" },
    })

    cheers = harness.hostEvents.filter((event) => event.event === "cheer")
    expect(cheers).toHaveLength(2)
    expect((cheers[1].payload as { label: string }).label).toBe("GO!")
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
    expect((cheers[2].payload as { label: string }).label).toBe("WOO!")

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

    stepLoop(harness, DROP_DURATION_SEC - 0.15)

    expect(harness.ctx.sessionState.phase).toBe("drop")

    stepLoop(harness, 0.2)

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

  it("enters celebrate for ALL_ELIMINATED_FINALE_MS (2.2s) when everyone falls in Heat 2", () => {
    const players = [makePlayer("p1", "c1", "Ava")]
    const harness = createHarness(players, { roundNumber: 5 })

    floorIsLavaServerPlugin.onRoundStart(harness.ctx)
    expect(harness.ctx.sessionState.campaignTier).toBe(5)
    expect(harness.ctx.sessionState.difficulty).toBe("inferno")

    stepLoop(harness, COUNTDOWN_DURATION_SEC)
    harness.fireHeatTimer()
    harness.flushTimeoutAt(0)

    expect(harness.ctx.sessionState.heatNumber).toBe(2)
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
    expect(harness.timeouts[1]?.ms).toBe(ALL_ELIMINATED_BEAT_MS)

    harness.flushTimeoutAt(1)

    expect(harness.getEndedResult()).toBeNull()
    expect(harness.getLatestFrame()?.phase).toBe("celebrate")
    expect(harness.ctx.sessionState.warningTiles).toEqual([])
    expect(harness.ctx.sessionState.lavaTiles).toEqual([])
    expect(harness.ctx.sessionState.phaseDuration).toBe(
      ALL_ELIMINATED_FINALE_MS / 1000,
    )
    expect(harness.timeouts[2]?.ms).toBe(ALL_ELIMINATED_FINALE_MS)

    harness.flushTimeoutAt(2)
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

  it("ranks leaderboard by heats survived -> gem points -> survival seconds and awards Gem Hunter ties via getSessionAwards", () => {
    const players = [
      makePlayer("p1", "c1", "GemChamp"),
      makePlayer("p2", "c2", "GemTie"),
      makePlayer("p3", "c3", "SurvivorZero"),
    ]
    const sharedSession = floorIsLavaServerPlugin.createSessionState()
    const harness = createHarness(players, {
      existingSession: sharedSession,
      roundNumber: 1,
    })

    floorIsLavaServerPlugin.onRoundStart(harness.ctx)
    stepLoop(harness, COUNTDOWN_DURATION_SEC)
    harness.fireHeatTimer()
    harness.flushTimeoutAt(0)
    stepLoop(harness, COUNTDOWN_DURATION_SEC)

    sharedSession.avatars.c1.gemPoints = 3
    sharedSession.avatars.c2.gemPoints = 3
    sharedSession.avatars.c3.gemPoints = 0
    sharedSession.avatars.c1.totalSurvivalSec = HEAT_DURATION_SEC
    sharedSession.avatars.c2.totalSurvivalSec = HEAT_DURATION_SEC - 2
    sharedSession.avatars.c3.totalSurvivalSec = HEAT_DURATION_SEC + 5

    harness.fireHeatTimer()
    harness.flushTimeoutAt(1)

    const result = harness.getEndedResult()

    expect(result).not.toBeNull()
    expect(result?.awards).toEqual([])
    expect(result?.leaderboard?.[0]?.clientId).toBe("c1")
    expect(result?.leaderboard?.[0]?.rank).toBe(1)
    expect(result?.leaderboard?.[0]?.scoreLabel).toBe(
      "2/2 Heats Survived · 3 pts",
    )
    expect(result?.leaderboard?.[1]?.clientId).toBe("c2")
    expect(result?.leaderboard?.[1]?.rank).toBe(2)
    expect(result?.leaderboard?.[1]?.scoreLabel).toBe(
      "2/2 Heats Survived · 3 pts",
    )
    expect(result?.leaderboard?.[2]?.clientId).toBe("c3")
    expect(result?.leaderboard?.[2]?.rank).toBe(3)
    expect(result?.leaderboard?.[2]?.scoreLabel).toBe("2/2 Heats Survived")
    expect(result?.playerStats?.c1.gemPoints).toBe(3)

    const awards =
      floorIsLavaServerPlugin.getSessionAwards?.(sharedSession, players) ?? []
    const gemAward = awards.find((award) => award.id === "gem-hunter")

    expect(gemAward?.title).toBe("Gem Hunter")
    expect(gemAward?.subtitle).toBe("Got the most gems!")
    expect(gemAward?.icon).toBe("/images/floor-is-lava/gem-hunter.png")
    expect(gemAward?.winners).toHaveLength(2)
    expect(gemAward?.winners[0]?.valueLabel).toBe("3 gem pts")

    const noGemsState = floorIsLavaServerPlugin.createSessionState()

    noGemsState.avatars.c1 = {
      ...sharedSession.avatars.c1,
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

  it("scales warning durations across Rounds 1-6 for easy, normal, and hard presets", () => {
    const presets: readonly DifficultyPreset[] = ["easy", "normal", "hard"]
    const sampleRounds: readonly CampaignTier[] = [1, 3, 6]

    for (const preset of presets) {
      for (const tier of sampleRounds) {
        const harness = createHarness([makePlayer("p1", "c1", "Ava")], {
          settings: { difficulty: preset },
          roundNumber: tier,
        })

        floorIsLavaServerPlugin.onRoundStart(harness.ctx)
        stepLoop(harness, COUNTDOWN_DURATION_SEC + SCRAMBLE_DURATION_SEC)
        expect(harness.ctx.sessionState.phaseDuration).toBe(
          getTierWarningDurationSec(tier, preset),
        )
      }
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
      const harness = createHarness([makePlayer("p1", "c1", "Ava")], {
        settings: { difficulty: preset },
      })

      floorIsLavaServerPlugin.onRoundStart(harness.ctx)
      stepLoop(harness, COUNTDOWN_DURATION_SEC + SCRAMBLE_DURATION_SEC)

      harness.ctx.sessionState.barriers = []
      harness.ctx.sessionState.warningTiles = [17]
      harness.ctx.sessionState.avatars.c1.x = 3.16
      harness.ctx.sessionState.avatars.c1.y = 2.5

      stepLoop(harness, getTierWarningDurationSec(1, preset))

      expect(harness.ctx.sessionState.phase).toBe("drop")
      expect(harness.ctx.sessionState.avatars.c1.alive).toBe(preset === "easy")
    }
  })

  it("scales close-call escape windows for easy, normal, and hard presets", () => {
    const runEscapeTest = (
      preset: DifficultyPreset,
      exitWithRemainingSec: number,
    ): number => {
      const harness = createHarness([makePlayer("p1", "c1", "Ava")], {
        settings: { difficulty: preset },
      })

      floorIsLavaServerPlugin.onRoundStart(harness.ctx)
      stepLoop(harness, COUNTDOWN_DURATION_SEC + SCRAMBLE_DURATION_SEC)

      const { barriers, warningTiles } = harness.ctx.sessionState
      const [hazardTile] = warningTiles
      const hazardPos = tileCenter(hazardTile)
      const safePos = tileCenter(findSafeTile(barriers, warningTiles))
      const warningSec = getTierWarningDurationSec(1, preset)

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

  it("blocks survivors from sliding into open lava during the 0.8s drop phase", () => {
    expect(DROP_DURATION_SEC).toBe(0.8)

    const players = [makePlayer("p1", "c1", "Ava")]
    const harness = createHarness(players)

    floorIsLavaServerPlugin.onRoundStart(harness.ctx)
    stepLoop(harness, COUNTDOWN_DURATION_SEC + SCRAMBLE_DURATION_SEC)

    const safeIsland = new Set<number>([16, 17])
    const allOtherTiles: number[] = []

    for (let tile = 0; tile < TILE_COUNT; tile += 1) {
      if (!safeIsland.has(tile)) {
        allOtherTiles.push(tile)
      }
    }

    harness.ctx.sessionState.barriers = []
    harness.ctx.sessionState.warningTiles = allOtherTiles
    harness.ctx.sessionState.avatars.c1.x = 2.5
    harness.ctx.sessionState.avatars.c1.y = 2.5

    stepLoop(harness, STANDARD_WARNING_SEC)
    expect(harness.ctx.sessionState.phase).toBe("drop")

    floorIsLavaServerPlugin.onPlayerAction?.(harness.ctx, players[0], {
      type: "move",
      payload: { dx: 0, dy: -1 },
    })
    stepLoop(harness, 0.15)

    expect(harness.ctx.sessionState.phase).toBe("drop")
    expect(harness.ctx.sessionState.avatars.c1.alive).toBe(true)
    expect(harness.ctx.sessionState.avatars.c1.y).toBeCloseTo(
      2 + PLAYER_RADIUS,
      6,
    )
    expect(harness.allEvents.some((event) => event.event === "splash")).toBe(
      false,
    )

    floorIsLavaServerPlugin.onPlayerAction?.(harness.ctx, players[0], {
      type: "move",
      payload: { dx: 1, dy: 0 },
    })
    stepLoop(harness, 0.6)

    expect(harness.ctx.sessionState.phase).toBe("drop")
    expect(harness.ctx.sessionState.avatars.c1.alive).toBe(true)
    expect(harness.ctx.sessionState.avatars.c1.x).toBeCloseTo(
      4 - PLAYER_RADIUS,
      6,
    )
    expect(harness.allEvents.some((event) => event.event === "splash")).toBe(
      false,
    )
  })

  it("nudges a grace-saved survivor onto the nearest safe tile without adding fake distance", () => {
    const players = [makePlayer("p1", "c1", "Ava")]
    const harness = createHarness(players)

    floorIsLavaServerPlugin.onRoundStart(harness.ctx)
    stepLoop(harness, COUNTDOWN_DURATION_SEC + SCRAMBLE_DURATION_SEC)

    harness.ctx.sessionState.barriers = [10]
    harness.ctx.sessionState.warningTiles = [9, 17]
    harness.ctx.sessionState.avatars.c1.x = 3.12
    harness.ctx.sessionState.avatars.c1.y = 2.08
    harness.ctx.sessionState.avatars.c1.dx = 0
    harness.ctx.sessionState.avatars.c1.dy = 0
    harness.ctx.sessionState.avatars.c1.distanceRun = 0

    stepLoop(harness, STANDARD_WARNING_SEC)

    const avatar = harness.ctx.sessionState.avatars.c1

    expect(harness.ctx.sessionState.phase).toBe("drop")
    expect(avatar.alive).toBe(true)
    expect(Math.floor(avatar.x)).toBe(2)
    expect(Math.floor(avatar.y)).toBe(2)
    expect(avatar.distanceRun).toBe(0)

    floorIsLavaServerPlugin.onPlayerAction?.(harness.ctx, players[0], {
      type: "move",
      payload: { dx: 1, dy: 0 },
    })
    stepLoop(harness, 0.3)

    expect(avatar.alive).toBe(true)
    expect(avatar.x).toBeLessThanOrEqual(3 - PLAYER_RADIUS + 1e-6)
  })

  it("spawns late-joining players on safe tiles instead of active lava during drop", () => {
    const firstPlayer = makePlayer("p1", "c1", "Ava")
    const latePlayer = makePlayer("p2", "c2", "Ben")
    const harness = createHarness([firstPlayer])

    floorIsLavaServerPlugin.onRoundStart(harness.ctx)
    stepLoop(harness, COUNTDOWN_DURATION_SEC + SCRAMBLE_DURATION_SEC)

    const safeIsland = new Set<number>([16, 17])
    const warningTiles: number[] = []

    for (let tile = 0; tile < TILE_COUNT; tile += 1) {
      if (!safeIsland.has(tile)) {
        warningTiles.push(tile)
      }
    }

    harness.ctx.sessionState.barriers = []
    harness.ctx.sessionState.warningTiles = warningTiles
    harness.ctx.sessionState.avatars.c1.x = 2.5
    harness.ctx.sessionState.avatars.c1.y = 2.5
    stepLoop(harness, STANDARD_WARNING_SEC)

    expect(harness.ctx.sessionState.phase).toBe("drop")
    floorIsLavaServerPlugin.onPlayerJoin?.(harness.ctx, latePlayer)

    const lateAvatar = harness.ctx.sessionState.avatars.c2
    const lateTile =
      Math.floor(lateAvatar.y) * GRID_COLS + Math.floor(lateAvatar.x)

    expect(safeIsland.has(lateTile)).toBe(true)
  })

  it("spawns late-joining players off warning tiles during active warning", () => {
    const firstPlayer = makePlayer("p1", "c1", "Ava")
    const latePlayer = makePlayer("p2", "c2", "Ben")
    const harness = createHarness([firstPlayer])

    floorIsLavaServerPlugin.onRoundStart(harness.ctx)
    stepLoop(harness, COUNTDOWN_DURATION_SEC + SCRAMBLE_DURATION_SEC)

    expect(harness.ctx.sessionState.phase).toBe("warning")

    const warningSet = new Set(harness.ctx.sessionState.warningTiles)
    const barrierSet = new Set(harness.ctx.sessionState.barriers)

    floorIsLavaServerPlugin.onPlayerJoin?.(harness.ctx, latePlayer)

    const lateAvatar = harness.ctx.sessionState.avatars.c2
    const lateTile =
      Math.floor(lateAvatar.y) * GRID_COLS + Math.floor(lateAvatar.x)

    expect(warningSet.has(lateTile)).toBe(false)
    expect(barrierSet.has(lateTile)).toBe(false)
  })

  it("spawns late joiners as spectators during transition and celebrate phases", () => {
    for (const phase of ["transition", "celebrate"] as const) {
      const firstPlayer = makePlayer("p1", "c1", "Ava")
      const latePlayer = makePlayer("p2", "c2", "Ben")
      const harness = createHarness([firstPlayer])

      floorIsLavaServerPlugin.onRoundStart(harness.ctx)
      harness.ctx.sessionState.phase = phase
      harness.ctx.sessionState.wave = 2
      floorIsLavaServerPlugin.onPlayerJoin?.(harness.ctx, latePlayer)

      expect(harness.ctx.sessionState.avatars.c2.alive).toBe(false)
      expect(harness.ctx.sessionState.avatars.c2.eliminatedWave).toBe(2)
    }
  })

  it("spreads 6 starting players onto distinct spaced open tiles on round start", () => {
    const players = Array.from({ length: 6 }, (_, i) =>
      makePlayer(`p${i + 1}`, `c${i + 1}`, `Bot ${i + 1}`),
    )
    const harness = createHarness(players)

    floorIsLavaServerPlugin.onRoundStart(harness.ctx)

    const spawnTiles = new Set<number>()

    for (const player of players) {
      const av = harness.ctx.sessionState.avatars[player.clientId]
      spawnTiles.add(Math.floor(av.y) * GRID_COLS + Math.floor(av.x))
    }

    expect(spawnTiles.size).toBe(6)
  })

  it("spawns late joiners as spectators during the all-eliminated heatEnding beat", () => {
    const firstPlayer = makePlayer("p1", "c1", "Ava")
    const latePlayer = makePlayer("p2", "c2", "Ben")
    const harness = createHarness([firstPlayer])

    floorIsLavaServerPlugin.onRoundStart(harness.ctx)
    stepLoop(harness, COUNTDOWN_DURATION_SEC + SCRAMBLE_DURATION_SEC)

    const [hazardTile] = harness.ctx.sessionState.warningTiles
    const hazardPos = tileCenter(hazardTile)

    harness.ctx.sessionState.avatars.c1.x = hazardPos.x
    harness.ctx.sessionState.avatars.c1.y = hazardPos.y
    stepLoop(harness, STANDARD_WARNING_SEC)

    expect(harness.ctx.sessionState.avatars.c1.alive).toBe(false)
    expect(harness.ctx.sessionState.heatEnding).toBe(true)

    floorIsLavaServerPlugin.onPlayerJoin?.(harness.ctx, latePlayer)
    expect(harness.ctx.sessionState.avatars.c2.alive).toBe(false)
    expect(harness.ctx.sessionState.avatars.c2.eliminatedWave).toBe(
      harness.ctx.sessionState.wave,
    )

    const endBeatIndex = harness.timeouts.length - 1
    expect(harness.timeouts[endBeatIndex]?.ms).toBe(ALL_ELIMINATED_BEAT_MS)
    harness.flushTimeoutAt(endBeatIndex)

    expect(harness.ctx.sessionState.avatars.c1.heatsSurvived).toBe(0)
    expect(harness.ctx.sessionState.avatars.c2.heatsSurvived).toBe(0)
  })

  it("prevents survival seconds past 100s from overflowing the leaderboard gemPoints bucket", () => {
    const gemLeader = makePlayer("p1", "c1", "GemLeader")
    const survivalGrinder = makePlayer("p2", "c2", "SurvivalGrinder")
    const harness = createHarness([gemLeader, survivalGrinder])

    floorIsLavaServerPlugin.onRoundStart(harness.ctx)
    stepLoop(harness, COUNTDOWN_DURATION_SEC)
    harness.fireHeatTimer()
    harness.flushTimeoutAt(0)
    stepLoop(harness, COUNTDOWN_DURATION_SEC)

    harness.ctx.sessionState.avatars.c1.heatsSurvived = 4
    harness.ctx.sessionState.avatars.c1.gemPoints = 2
    harness.ctx.sessionState.avatars.c1.totalSurvivalSec = 95
    harness.ctx.sessionState.avatars.c1.alive = false
    harness.ctx.sessionState.avatars.c2.heatsSurvived = 4
    harness.ctx.sessionState.avatars.c2.gemPoints = 1
    harness.ctx.sessionState.avatars.c2.totalSurvivalSec = 140
    harness.ctx.sessionState.avatars.c2.alive = false
    harness.fireHeatTimer()
    harness.flushTimeoutAt(1)

    const result = harness.getEndedResult()

    expect(result).not.toBeNull()
    expect(result?.leaderboard?.[0]?.clientId).toBe("c1")
    expect(result?.leaderboard?.[1]?.clientId).toBe("c2")
  })

  it("keeps Easy-mode Wave 2+ safe islands separated and reachable", () => {
    const preset = ARENA_PRESETS.find((map) => map.barriers.length === 6)

    expect(preset).toBeDefined()

    const barriers = preset?.barriers ?? []
    const barrierSet = new Set(barriers)
    const openCount = TILE_COUNT - barriers.length
    const w1Warn = selectWarningTiles({
      barriers,
      wave: 1,
      difficulty: "standard",
      campaignTier: 1,
      difficultyPreset: "easy",
      pattern: "islands",
    })
    const w1WarnSet = new Set(w1Warn)
    const w1Safe: number[] = []

    for (let tile = 0; tile < TILE_COUNT; tile += 1) {
      if (!barrierSet.has(tile) && !w1WarnSet.has(tile)) {
        w1Safe.push(tile)
      }
    }

    const w2Warn = selectWarningTiles({
      barriers,
      wave: 2,
      difficulty: "standard",
      campaignTier: 1,
      difficultyPreset: "easy",
      previousSafeTiles: w1Safe,
      pattern: "islands",
    })
    const w2WarnSet = new Set(w2Warn)
    const w2Safe = new Set<number>()

    for (let tile = 0; tile < TILE_COUNT; tile += 1) {
      if (!barrierSet.has(tile) && !w2WarnSet.has(tile)) {
        w2Safe.add(tile)
      }
    }

    expect(openCount - w2Warn.length).toBeGreaterThanOrEqual(
      DIFFICULTY_CONFIGS.easy.minSafeTiles,
    )
    expect(countSafeComponents(w2Safe, barrierSet)).toBeGreaterThanOrEqual(2)
    expect(getMaxBfsDistToSafe(barriers, w2Warn)).toBeLessThanOrEqual(5)
  })

  it("completes a fast multi-round headless 3-bot simulation (R1, R2, R3, R7) with no NaN or dead ends", () => {
    const botPlayers = [
      makePlayer("p-rand", "bot-random", "RandomBot"),
      makePlayer("p-greed", "bot-greedy", "GreedyBot"),
      makePlayer("p-care", "bot-careful", "CarefulBot"),
    ]
    const sharedSession = floorIsLavaServerPlugin.createSessionState()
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

    const simRounds = [1, 2, 3, 7]

    for (const roundNumber of simRounds) {
      const harness = createHarness(botPlayers, {
        existingSession: sharedSession,
        roundNumber,
      })

      floorIsLavaServerPlugin.onRoundStart(harness.ctx)
      expect(sharedSession.campaignTier).toBe(resolveCampaignTier(roundNumber))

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
        const lavaSet = new Set(state.lavaTiles)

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

            if (state.phase === "drop") {
              expect(lavaSet.has(tile)).toBe(false)
            }
          }
        }
      }

      const result = harness.getEndedResult()

      expect(ticks).toBeLessThan(maxTicks)
      expect(result).not.toBeNull()
      expect(result?.awards).toEqual([])
      expect(result?.leaderboard).toHaveLength(3)
    }

    expect(sharedSession.roundsCompleted).toBe(simRounds.length)
    expect(sharedSession.totalHeatsCompleted).toBe(
      simRounds.length * HEATS_PER_ROUND,
    )

    const sessionAwards =
      floorIsLavaServerPlugin.getSessionAwards?.(sharedSession, botPlayers) ??
      []

    expect(sessionAwards.length).toBeGreaterThan(0)
  })
})

import { describe, expect, it } from "vitest"
import type {
  MinigamePlayer,
  MinigameServerContext,
  MinigameSettingsValues,
} from "../../sdk"
import { AQUARIUM_BADGE_PATHS, getAquariumItem } from "./catalog"
import {
  BIG_CAP,
  classAquariumServerPlugin,
  computeSpawnPlacement,
  computeWaterDelta,
  DECOR_CAP,
  PROTECTED_NEWEST_SMALL,
  SHARK_PATROL_DURATION_MS,
  SMALL_CAP,
  type AquariumOfferPayload,
  type AquariumTankItem,
  type ClassAquariumSession,
  type ClassAquariumStateSnapshot,
} from "./server"

interface EmittedEvent {
  event: string
  payload: unknown
}

interface PlayerEmittedEvent {
  playerId: string
  event: string
  payload: unknown
}

interface ScheduledTimeout {
  ms: number
  fn: () => void
  cancelled: boolean
}

interface TestHarness {
  ctx: MinigameServerContext<ClassAquariumSession>
  hostEvents: EmittedEvent[]
  playerEvents: PlayerEmittedEvent[]
  timeouts: ScheduledTimeout[]
  setPlayers: (nextPlayers: MinigamePlayer[]) => void
  getLastPlayerOffer: (playerId: string) => AquariumOfferPayload | null | undefined
  getLatestHostState: () => ClassAquariumStateSnapshot | undefined
  flushNextTimeout: () => void
}

const makePlayer = (
  id: string,
  clientId: string,
  username: string,
): MinigamePlayer => ({
  id,
  clientId,
  username,
  connected: true,
  avatar: "bloop",
  accessory: "none",
})

const createHarness = (
  initialPlayers: MinigamePlayer[],
  settings?: MinigameSettingsValues,
): TestHarness => {
  let players = [...initialPlayers]
  const hostEvents: EmittedEvent[] = []
  const playerEvents: PlayerEmittedEvent[] = []
  const timeouts: ScheduledTimeout[] = []
  const sessionState = classAquariumServerPlugin.createSessionState()

  const ctx: MinigameServerContext<ClassAquariumSession> = {
    roundNumber: 1,
    get players() {
      return players
    },
    settings: settings ?? {},
    sessionState,
    emitToAll: (event, payload) => {
      hostEvents.push({ event, payload })
    },
    emitToHost: (event, payload) => {
      hostEvents.push({ event, payload })
    },
    emitToPlayer: (playerId, event, payload) => {
      playerEvents.push({ playerId, event, payload })
    },
    startLoop: () => () => undefined,
    setTimer: () => () => undefined,
    setTimeout: (ms, fn) => {
      const entry: ScheduledTimeout = { ms, fn, cancelled: false }

      timeouts.push(entry)

      return () => {
        entry.cancelled = true
      }
    },
    assignTeams: () => ({}),
    endRound: () => undefined,
  }

  return {
    ctx,
    hostEvents,
    playerEvents,
    timeouts,
    setPlayers: (nextPlayers) => {
      players = [...nextPlayers]
    },
    getLastPlayerOffer: (playerId) => {
      for (let index = playerEvents.length - 1; index >= 0; index -= 1) {
        const entry = playerEvents[index]

        if (entry.playerId === playerId && entry.event === "offer") {
          return entry.payload as AquariumOfferPayload | null
        }
      }

      return undefined
    },
    getLatestHostState: () => {
      for (let index = hostEvents.length - 1; index >= 0; index -= 1) {
        const entry = hostEvents[index]

        if (entry.event === "state") {
          return entry.payload as ClassAquariumStateSnapshot
        }
      }

      return undefined
    },
    flushNextTimeout: () => {
      const pending = timeouts.find((entry) => !entry.cancelled)

      if (pending !== undefined) {
        pending.cancelled = true
        pending.fn()
      }
    },
  }
}

const submitAnswer = (
  harness: TestHarness,
  player: MinigamePlayer,
  opts?: {
    correct?: boolean
    questionIndex?: number
    totalQuestions?: number
    roundCompleted?: boolean
  },
): void => {
  classAquariumServerPlugin.onPracticeAnswer?.(harness.ctx, {
    player,
    correct: opts?.correct ?? true,
    questionIndex: opts?.questionIndex ?? 0,
    totalQuestions: opts?.totalQuestions ?? 8,
    roundCompleted: opts?.roundCompleted ?? false,
    timestamp: Date.now(),
  })
}

describe("classAquariumServerPlugin", () => {
  it("starts dry and resets cleanly on onPracticeStart", () => {
    const p1 = makePlayer("s1", "c1", "Maya")
    const harness = createHarness([p1])

    expect(harness.ctx.sessionState.waterLevel).toBe(0)
    expect(harness.ctx.sessionState.reefOvercharge).toBe(0)
    expect(harness.ctx.sessionState.items).toHaveLength(0)

    submitAnswer(harness, p1, { correct: true, totalQuestions: 8 })
    expect(harness.ctx.sessionState.waterLevel).toBeGreaterThan(0)

    classAquariumServerPlugin.onPracticeStart?.(harness.ctx)
    expect(harness.ctx.sessionState.waterLevel).toBe(0)
    expect(harness.ctx.sessionState.reefOvercharge).toBe(0)
    expect(harness.ctx.sessionState.items).toHaveLength(0)
    expect(harness.getLatestHostState()?.waterLevel).toBe(0)
  })

  it("computes water delta across class size, pace multipliers, wrong answers, late joiners, and 100% overcharge", () => {
    expect(computeWaterDelta(1, 8, 1.0)).toBeCloseTo(1 / 8, 6)
    expect(computeWaterDelta(1, 8, 0.7)).toBeCloseTo(1 / 5.6, 6)
    expect(computeWaterDelta(1, 8, 1.4)).toBeCloseTo(1 / 11.2, 6)
    expect(computeWaterDelta(1, 2, 0.7)).toBeCloseTo(0.2, 6)
    expect(computeWaterDelta(50, 20, 1.4)).toBeCloseTo(0.005, 6)

    const p1 = makePlayer("s1", "c1", "Maya")
    const p2 = makePlayer("s2", "c2", "Leo")
    const harness = createHarness([p1], { fillPace: "fast" })

    // Wrong answer adds zero water and zero milestone credit.
    submitAnswer(harness, p1, { correct: false, totalQuestions: 8 })
    expect(harness.ctx.sessionState.waterLevel).toBe(0)
    expect(harness.ctx.sessionState.playersByClient.c1).toBeUndefined()

    submitAnswer(harness, p1, { correct: true, totalQuestions: 8 })

    const waterAfterOne = harness.ctx.sessionState.waterLevel

    expect(waterAfterOne).toBeCloseTo(1 / 5.6, 5)

    // Late joiner must never shrink existing water level.
    harness.setPlayers([p1, p2])
    submitAnswer(harness, p2, { correct: true, totalQuestions: 8 })
    expect(harness.ctx.sessionState.waterLevel).toBeGreaterThan(waterAfterOne)

    // Fill to 100% and verify reef-full cue emits once, then overcharge grows.
    for (let step = 0; step < 15; step += 1) {
      submitAnswer(harness, p1, { correct: true, totalQuestions: 8 })
    }

    const reefFullEvents = harness.hostEvents.filter(
      (entry) => entry.event === "reef-full",
    )

    expect(harness.ctx.sessionState.waterLevel).toBe(1)
    expect(reefFullEvents).toHaveLength(1)
    expect(harness.ctx.sessionState.reefOvercharge).toBeGreaterThan(0)
    expect(harness.ctx.sessionState.reefOvercharge).toBeLessThanOrEqual(1)
  })

  it("gates <25% water to decor-only offers and unlocks small critters at >=25%", () => {
    // 4 players x 8 questions = 32 target answers -> 3 answers = 3/32 = 9.375% (< 25%).
    const players = [
      makePlayer("s1", "c1", "Maya"),
      makePlayer("s2", "c2", "Leo"),
      makePlayer("s3", "c3", "Ava"),
      makePlayer("s4", "c4", "Noah"),
    ]
    const [p1] = players
    const harness = createHarness(players, { pickEvery: "3", fillPace: "normal" })

    submitAnswer(harness, p1, { correct: true, totalQuestions: 8 })
    submitAnswer(harness, p1, { correct: true, totalQuestions: 8 })
    expect(harness.getLastPlayerOffer("s1")).toBeUndefined()

    submitAnswer(harness, p1, { correct: true, totalQuestions: 8 })

    const firstOffer = harness.getLastPlayerOffer("s1")

    expect(firstOffer).toBeDefined()
    expect(firstOffer?.tier).toBe("decor")
    expect(firstOffer?.choices).toHaveLength(5)
    expect(
      firstOffer?.choices.every(
        (id) => getAquariumItem(id)?.category === "decor",
      ),
    ).toBe(true)

    // Dismiss the decor offer and push water past 25%.
    if (firstOffer !== null && firstOffer !== undefined) {
      classAquariumServerPlugin.onPlayerAction?.(harness.ctx, p1, {
        type: "skip",
        payload: { offerId: firstOffer.offerId },
      })
    }

    harness.ctx.sessionState.waterLevel = 0.3

    submitAnswer(harness, p1, { correct: true, totalQuestions: 8 })
    submitAnswer(harness, p1, { correct: true, totalQuestions: 8 })
    submitAnswer(harness, p1, { correct: true, totalQuestions: 8 })

    const secondOffer = harness.getLastPlayerOffer("s1")

    expect(secondOffer?.tier).toBe("small")
    expect(secondOffer?.choices).toHaveLength(12)

    const smallChoiceCount =
      secondOffer?.choices.filter(
        (id) => getAquariumItem(id)?.category === "small",
      ).length ?? 0
    const decorChoiceCount =
      secondOffer?.choices.filter(
        (id) => getAquariumItem(id)?.category === "decor",
      ).length ?? 0

    expect(smallChoiceCount).toBe(7)
    expect(decorChoiceCount).toBe(5)
  })

  it("honors pickEvery cadence settings of 2 and 5", () => {
    const p1 = makePlayer("s1", "c1", "Maya")
    const fastCadence = createHarness([p1], { pickEvery: "2" })

    submitAnswer(fastCadence, p1, { correct: true, totalQuestions: 8 })
    expect(fastCadence.getLastPlayerOffer("s1")).toBeUndefined()
    submitAnswer(fastCadence, p1, { correct: true, totalQuestions: 8 })
    expect(fastCadence.getLastPlayerOffer("s1")?.choices).toHaveLength(12)

    const slowCadence = createHarness([p1], { pickEvery: "5" })

    for (let step = 0; step < 4; step += 1) {
      submitAnswer(slowCadence, p1, { correct: true, totalQuestions: 8 })
    }

    expect(slowCadence.getLastPlayerOffer("s1")).toBeUndefined()
    submitAnswer(slowCadence, p1, { correct: true, totalQuestions: 8 })
    expect(slowCadence.getLastPlayerOffer("s1")?.choices).toHaveLength(12)
  })

  it("prioritizes Big Centerpiece on round completion without double modal", () => {
    const p1 = makePlayer("s1", "c1", "Maya")
    const harness = createHarness([p1], { pickEvery: "3" })

    submitAnswer(harness, p1, { correct: true, totalQuestions: 3 })
    submitAnswer(harness, p1, { correct: true, totalQuestions: 3 })
    submitAnswer(harness, p1, {
      correct: true,
      totalQuestions: 3,
      roundCompleted: true,
    })

    const progress = harness.ctx.sessionState.playersByClient.c1
    const offer = harness.getLastPlayerOffer("s1")

    expect(progress?.pendingOffers).toHaveLength(1)
    expect(progress?.correctSinceSmallPick).toBe(0)
    expect(progress?.roundsCompleted).toBe(1)
    expect(offer?.tier).toBe("big")
    expect(offer?.choices).toHaveLength(5)
    expect(
      offer?.choices.every((id) => getAquariumItem(id)?.category === "big"),
    ).toBe(true)
  })

  it("validates pick/skip payloads strictly and replays active offers on reconnect", () => {
    const p1 = makePlayer("s1", "c1", "Maya")
    const harness = createHarness([p1], { pickEvery: "2" })

    submitAnswer(harness, p1, { correct: true, totalQuestions: 8 })
    submitAnswer(harness, p1, { correct: true, totalQuestions: 8 })

    const offer = harness.getLastPlayerOffer("s1")

    expect(offer).not.toBeNull()
    expect(offer).toBeDefined()

    if (offer === null || offer === undefined) {
      return
    }

    // Invalid payloads must be ignored safely.
    classAquariumServerPlugin.onPlayerAction?.(harness.ctx, p1, {
      type: "pick",
      payload: null,
    })
    classAquariumServerPlugin.onPlayerAction?.(harness.ctx, p1, {
      type: "pick",
      payload: { offerId: "wrong-id", itemId: offer.choices[0] },
    })
    classAquariumServerPlugin.onPlayerAction?.(harness.ctx, p1, {
      type: "pick",
      payload: { offerId: offer.offerId, itemId: "whale-shark" },
    })
    classAquariumServerPlugin.onPlayerAction?.(harness.ctx, p1, {
      type: "skip",
      payload: { offerId: "wrong-id" },
    })

    expect(harness.ctx.sessionState.items).toHaveLength(0)

    // Reconnect on a new socket ID replays the active head offer with restored: true.
    const reconnectedP1: MinigamePlayer = { ...p1, id: "s1-reconnected" }

    harness.setPlayers([reconnectedP1])
    classAquariumServerPlugin.onPlayerReconnect?.(harness.ctx, reconnectedP1)

    const replayed = harness.getLastPlayerOffer("s1-reconnected")

    expect(replayed?.offerId).toBe(offer.offerId)
    expect(replayed?.restored).toBe(true)

    // Host reconnect re-emits full state snapshot.
    const hostStateBefore = harness.hostEvents.length

    classAquariumServerPlugin.onHostReconnect?.(harness.ctx)
    expect(harness.hostEvents.length).toBe(hostStateBefore + 1)
    expect(harness.hostEvents[harness.hostEvents.length - 1]?.event).toBe(
      "state",
    )

    // Valid pick spawns the chosen item and clears the offer.
    const [chosenId] = offer.choices

    classAquariumServerPlugin.onPlayerAction?.(harness.ctx, reconnectedP1, {
      type: "pick",
      payload: { offerId: offer.offerId, itemId: chosenId },
    })

    expect(harness.ctx.sessionState.items).toHaveLength(1)
    expect(harness.ctx.sessionState.items[0]?.itemId).toBe(chosenId)
    expect(harness.getLastPlayerOffer("s1-reconnected")).toBeNull()
  })

  it("runs Friendly Shark Patrol when small items exceed cap while protecting the newest 12", () => {
    const p1 = makePlayer("s1", "c1", "Maya")
    const harness = createHarness([p1], { pickEvery: "2", sharkPatrol: true })

    harness.ctx.sessionState.waterLevel = 0.6

    // Pre-seed exactly SMALL_CAP small fish so the next pick triggers crowding.
    for (let index = 0; index < SMALL_CAP; index += 1) {
      harness.ctx.sessionState.items.push({
        id: `seed-small-${index}`,
        itemId: "blue-tang",
        category: "small",
        x: 0.5,
        y: 0.4,
        z: 0.5,
        scale: 1,
        phase: 0,
        addedAt: index + 1,
        addedBy: { clientId: "c1", username: "Maya" },
      })
    }

    const progress = {
      correctCount: 2,
      correctSinceSmallPick: 0,
      roundsCompleted: 0,
      decorAdded: 0,
      crittersAdded: 0,
      bigAdded: 0,
      pendingOffers: [
        {
          offerId: "offer-crowd",
          tier: "small" as const,
          choices: ["clownfish", "blue-tang", "seahorse"] as Array<
            "clownfish" | "blue-tang" | "seahorse"
          >,
          createdAt: Date.now(),
        },
      ],
    }

    harness.ctx.sessionState.playersByClient.c1 = progress

    classAquariumServerPlugin.onPlayerAction?.(harness.ctx, p1, {
      type: "pick",
      payload: { offerId: "offer-crowd", itemId: "clownfish" },
    })

    const patrolEvent = harness.hostEvents.find(
      (entry) => entry.event === "shark-patrol",
    )

    expect(patrolEvent).toBeDefined()

    if (patrolEvent === undefined) {
      throw new Error("Expected shark patrol event")
    }

    expect(harness.ctx.sessionState.sharkPatrolActive).toBe(true)
    expect(harness.timeouts[0]?.ms).toBe(SHARK_PATROL_DURATION_MS)

    const { targetIds } = patrolEvent.payload as { targetIds: string[] }

    expect(targetIds.length).toBeGreaterThanOrEqual(2)
    expect(targetIds.length).toBeLessThanOrEqual(3)

    // Verify newest 12 small fish are strictly protected.
    const smallAfterSpawn = harness.ctx.sessionState.items.filter(
      (item) => item.category === "small",
    )
    const protectedNewest = new Set(
      smallAfterSpawn.slice(-PROTECTED_NEWEST_SMALL).map((item) => item.id),
    )

    for (const targetId of targetIds) {
      expect(protectedNewest.has(targetId)).toBe(false)
    }

    // Flush the managed 2200ms timeout to finish the patrol.
    harness.flushNextTimeout()

    expect(harness.ctx.sessionState.sharkPatrolActive).toBe(false)
    expect(harness.ctx.sessionState.sharkGulps).toBe(targetIds.length)
    expect(harness.ctx.sessionState.items).toHaveLength(
      SMALL_CAP + 1 - targetIds.length,
    )
  })

  it("releases oldest small fish to Open Ocean when sharkPatrol is false and enforces decor/big caps", () => {
    const p1 = makePlayer("s1", "c1", "Maya")
    const harness = createHarness([p1], { sharkPatrol: false })

    harness.ctx.sessionState.waterLevel = 0.8

    for (let index = 0; index < SMALL_CAP; index += 1) {
      harness.ctx.sessionState.items.push({
        id: `seed-small-${index}`,
        itemId: "sunburst-tang",
        category: "small",
        x: 0.5,
        y: 0.4,
        z: 0.5,
        scale: 1,
        phase: 0,
        addedAt: index + 1,
        addedBy: { clientId: "c1", username: "Maya" },
      })
    }

    for (let index = 0; index < DECOR_CAP; index += 1) {
      harness.ctx.sessionState.items.push({
        id: `seed-decor-${index}`,
        itemId: "kelp",
        category: "decor",
        x: 0.3,
        y: 0,
        z: 0.4,
        scale: 1,
        phase: 0,
        addedAt: index + 1,
        addedBy: { clientId: "c1", username: "Maya" },
      })
    }

    for (let index = 0; index < BIG_CAP; index += 1) {
      harness.ctx.sessionState.items.push({
        id: `seed-big-${index}`,
        itemId: "sea-turtle",
        category: "big",
        x: 0.6,
        y: 0.5,
        z: 0.5,
        scale: 1,
        phase: 0,
        addedAt: index + 1,
        addedBy: { clientId: "c1", username: "Maya" },
      })
    }

    harness.ctx.sessionState.playersByClient.c1 = {
      correctCount: 5,
      correctSinceSmallPick: 0,
      roundsCompleted: 1,
      decorAdded: 0,
      crittersAdded: 0,
      bigAdded: 0,
      pendingOffers: [
        {
          offerId: "offer-small",
          tier: "small",
          choices: ["clownfish", "seahorse", "sand-crab"],
          createdAt: Date.now(),
        },
        {
          offerId: "offer-decor",
          tier: "decor",
          choices: ["kelp", "coral", "anemone"],
          createdAt: Date.now(),
        },
        {
          offerId: "offer-big",
          tier: "big",
          choices: ["sea-turtle", "manta-ray", "whale-shark"],
          createdAt: Date.now(),
        },
      ],
    }

    classAquariumServerPlugin.onPlayerAction?.(harness.ctx, p1, {
      type: "pick",
      payload: { offerId: "offer-small", itemId: "clownfish" },
    })

    expect(
      harness.hostEvents.some((entry) => entry.event === "open-ocean"),
    ).toBe(true)
    expect(harness.ctx.sessionState.openOceanCount).toBeGreaterThanOrEqual(1)
    expect(
      harness.ctx.sessionState.items.filter((item) => item.category === "small")
        .length,
    ).toBeLessThanOrEqual(SMALL_CAP)

    classAquariumServerPlugin.onPlayerAction?.(harness.ctx, p1, {
      type: "pick",
      payload: { offerId: "offer-decor", itemId: "coral" },
    })
    expect(
      harness.ctx.sessionState.items.filter((item) => item.category === "decor")
        .length,
    ).toBe(DECOR_CAP)

    classAquariumServerPlugin.onPlayerAction?.(harness.ctx, p1, {
      type: "pick",
      payload: { offerId: "offer-big", itemId: "manta-ray" },
    })
    expect(
      harness.ctx.sessionState.items.filter((item) => item.category === "big")
        .length,
    ).toBe(BIG_CAP)
  })

  it("triggers Shark Patrol manually via onHostAction on empty and populated tanks", () => {
    const p1 = makePlayer("s1", "c1", "Maya")
    const harness = createHarness([p1])

    // Empty tank still allows a clean shark swim-by preview.
    classAquariumServerPlugin.onHostAction?.(harness.ctx, {
      type: "trigger-shark-patrol",
    })

    const emptyPatrol = harness.hostEvents.find(
      (entry) => entry.event === "shark-patrol",
    )

    expect(emptyPatrol).toBeDefined()

    if (emptyPatrol === undefined) {
      throw new Error("Expected empty tank shark patrol event")
    }

    expect((emptyPatrol.payload as { targetIds: string[] }).targetIds).toEqual(
      [],
    )
    expect(harness.ctx.sessionState.sharkPatrolActive).toBe(true)

    harness.flushNextTimeout()
    expect(harness.ctx.sessionState.sharkPatrolActive).toBe(false)
    expect(harness.ctx.sessionState.sharkGulps).toBe(0)

    // Populated tank below SMALL_CAP targets up to 2 oldest small fish and ignores duplicate triggers.
    for (let index = 0; index < 3; index += 1) {
      harness.ctx.sessionState.items.push({
        id: `manual-small-${index}`,
        itemId: "clownfish",
        category: "small",
        x: 0.4,
        y: 0.4,
        z: 0.5,
        scale: 1,
        phase: 0,
        addedAt: index + 1,
        addedBy: { clientId: "c1", username: "Maya" },
      })
    }

    const hostCountBefore = harness.hostEvents.filter(
      (entry) => entry.event === "shark-patrol",
    ).length

    classAquariumServerPlugin.onHostAction?.(harness.ctx, {
      type: "trigger-shark-patrol",
    })
    classAquariumServerPlugin.onHostAction?.(harness.ctx, {
      type: "trigger-shark-patrol",
    })

    const patrolEvents = harness.hostEvents.filter(
      (entry) => entry.event === "shark-patrol",
    )

    expect(patrolEvents).toHaveLength(hostCountBefore + 1)

    const populatedPatrol = patrolEvents.at(-1)

    expect(populatedPatrol).toBeDefined()

    if (populatedPatrol === undefined) {
      throw new Error("Expected populated tank shark patrol event")
    }

    expect(
      (populatedPatrol.payload as { targetIds: string[] }).targetIds,
    ).toEqual(["manual-small-0", "manual-small-1"])
    expect(harness.ctx.sessionState.sharkPatrolActive).toBe(true)

    harness.flushNextTimeout()
    expect(harness.ctx.sessionState.sharkPatrolActive).toBe(false)
    expect(harness.ctx.sessionState.sharkGulps).toBe(2)
    expect(harness.ctx.sessionState.items.map((item) => item.id)).toEqual([
      "manual-small-2",
    ])
  })

  it("spreads stationary floor items across the sandbed including treasure chests", () => {
    const itemIds = [
      "kelp",
      "coral",
      "anemone",
      "rock-arch",
      "pearl-clam",
      "treasure-chest",
    ] as const
    const placed: AquariumTankItem[] = []

    for (let index = 0; index < itemIds.length; index += 1) {
      const id = itemIds[index]
      const catalog = getAquariumItem(id)

      expect(catalog).toBeDefined()

      if (catalog === undefined) {
        throw new Error(`Missing catalog item ${id}`)
      }

      const placement = computeSpawnPlacement(catalog, 1, placed)

      placed.push({
        id: `floor-${index}`,
        itemId: catalog.id,
        category: catalog.category,
        x: placement.x,
        y: placement.y,
        z: placement.z,
        scale: placement.scale,
        phase: placement.phase,
        addedAt: index + 1,
        addedBy: { clientId: "c1", username: "Maya" },
      })
    }

    for (const item of placed) {
      expect(item.y).toBe(0)
      expect(item.x).toBeGreaterThanOrEqual(0.08)
      expect(item.x).toBeLessThanOrEqual(0.92)
    }

    const kelp = placed.find((item) => item.itemId === "kelp")

    expect(kelp).toBeDefined()
    expect(kelp?.z).toBeGreaterThanOrEqual(0.18)
    expect(kelp?.z).toBeLessThanOrEqual(0.54)

    const rockArch = placed.find((item) => item.itemId === "rock-arch")
    const treasureChest = placed.find((item) => item.itemId === "treasure-chest")

    expect(rockArch).toBeDefined()
    expect(rockArch?.x).toBeGreaterThanOrEqual(0.14)
    expect(rockArch?.x).toBeLessThanOrEqual(0.86)
    expect(treasureChest).toBeDefined()
    expect(treasureChest?.x).toBeGreaterThanOrEqual(0.14)
    expect(treasureChest?.x).toBeLessThanOrEqual(0.86)

    for (let i = 0; i < placed.length; i += 1) {
      for (let j = i + 1; j < placed.length; j += 1) {
        const a = placed[i]
        const b = placed[j]
        const weightedDist = Math.hypot((a.x - b.x) * 1.8, (a.z - b.z) * 0.7)

        expect(weightedDist).toBeGreaterThanOrEqual(0.18)
      }
    }

    expect(placed.some((item) => item.x < 0.35)).toBe(true)
    expect(placed.some((item) => item.x > 0.65)).toBe(true)
  })

  it("builds multi-winner session awards with ties and Ocean Guardian at 100% water", () => {
    const p1 = makePlayer("s1", "c1", "Maya")
    const p2 = makePlayer("s2", "c2", "Leo")
    const p3 = makePlayer("s3", "c3", "Ava")
    const session = classAquariumServerPlugin.createSessionState()

    session.waterLevel = 1
    session.playersByClient = {
      c1: {
        correctCount: 6,
        correctSinceSmallPick: 0,
        roundsCompleted: 1,
        decorAdded: 2,
        crittersAdded: 1,
        bigAdded: 1,
        pendingOffers: [],
      },
      c2: {
        correctCount: 5,
        correctSinceSmallPick: 0,
        roundsCompleted: 1,
        decorAdded: 2,
        crittersAdded: 2,
        bigAdded: 0,
        pendingOffers: [],
      },
      c3: {
        correctCount: 0,
        correctSinceSmallPick: 0,
        roundsCompleted: 0,
        decorAdded: 0,
        crittersAdded: 0,
        bigAdded: 0,
        pendingOffers: [],
      },
    }

    const awards =
      classAquariumServerPlugin.getSessionAwards?.(session, [p1, p2, p3]) ?? []

    expect(awards).toHaveLength(3)

    const reefArchitect = awards.find((award) => award.id === "reef-architect")
    const marineBiologist = awards.find(
      (award) => award.id === "marine-biologist",
    )
    const oceanGuardian = awards.find((award) => award.id === "ocean-guardian")

    expect(reefArchitect?.icon).toBe(AQUARIUM_BADGE_PATHS.reefArchitect)
    expect(reefArchitect?.winners.map((w) => w.clientId)).toEqual(["c1", "c2"])

    expect(marineBiologist?.icon).toBe(AQUARIUM_BADGE_PATHS.marineBiologist)
    expect(marineBiologist?.winners.map((w) => w.clientId)).toEqual([
      "c1",
      "c2",
    ])

    expect(oceanGuardian?.icon).toBe(AQUARIUM_BADGE_PATHS.oceanGuardian)
    expect(oceanGuardian?.winners.map((w) => w.clientId)).toEqual(["c1", "c2"])
  })
})

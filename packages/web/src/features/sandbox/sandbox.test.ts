import {
  getClientMinigame,
  getClientMinigameManifest,
  listClientMinigameManifests,
  loadClientMinigame,
  preloadClientMinigame,
} from "@razzia/minigames/client-registry"
import { describe, expect, it, vi } from "vitest"
import {
  findSnapshotOverlap,
  isHighFrequencyEvent,
  type SnapshotItem,
} from "./SandboxInspector"
import { clampSplitRatio } from "./SandboxWorkspace"
import {
  computeFittedViewport,
  PROJECTOR_VIEWPORT,
  TABLET_DENSITY_PRESETS,
} from "./ScaledViewportFrame"
import { createMinigameEventBus } from "./useMinigameEventBus"

const CORE_MINIGAME_IDS = ["_template", "floor-is-lava", "class-aquarium"]

describe("lazy client-registry", () => {
  it("lists manifests synchronously in dev/test and filters devOnly", () => {
    const allManifests = listClientMinigameManifests(true)
    const prodManifests = listClientMinigameManifests(false)
    const allIds = allManifests.map((m) => m.id)

    for (const id of CORE_MINIGAME_IDS) {
      expect(allIds).toContain(id)
    }

    expect(prodManifests.every((m) => !m.devOnly)).toBe(true)
    expect(prodManifests.some((m) => m.id === "_template")).toBe(false)
    expect(prodManifests.some((m) => m.id === "class-aquarium")).toBe(true)
  })

  it("looks up individual manifests synchronously via getClientMinigameManifest", () => {
    const allIds = listClientMinigameManifests(true).map((m) => m.id)

    for (const id of allIds) {
      const manifest = getClientMinigameManifest(id)

      expect(manifest?.id).toBe(id)
    }

    expect(getClientMinigameManifest("does-not-exist")).toBeUndefined()
  })

  it("returns cached lazy plugins with accurate PracticeHostView/PracticePlayerView presence", async () => {
    expect(getClientMinigame("does-not-exist")).toBeUndefined()
    expect(await loadClientMinigame("does-not-exist")).toBeUndefined()
    await expect(
      preloadClientMinigame("does-not-exist"),
    ).resolves.toBeUndefined()

    const allIds = listClientMinigameManifests(true).map((m) => m.id)

    const results = await Promise.all(
      allIds.map(async (id) => {
        const proxyA = getClientMinigame(id)
        const proxyB = getClientMinigame(id)
        const loadPromiseA = loadClientMinigame(id)
        const loadPromiseB = loadClientMinigame(id)
        const loaded = await loadPromiseA

        return { id, proxyA, proxyB, loadPromiseA, loadPromiseB, loaded }
      }),
    )

    for (const {
      id,
      proxyA,
      proxyB,
      loadPromiseA,
      loadPromiseB,
      loaded,
    } of results) {
      expect(proxyA).toBeDefined()
      expect(proxyA).toBe(proxyB)
      expect(loadPromiseA).toBe(loadPromiseB)
      expect(loaded?.manifest.id).toBe(id)
      expect(Boolean(proxyA?.PracticeHostView)).toBe(
        Boolean(loaded?.PracticeHostView),
      )
      expect(Boolean(proxyA?.PracticePlayerView)).toBe(
        Boolean(loaded?.PracticePlayerView),
      )
    }

    expect(getClientMinigame("_template")?.PracticeHostView).toBeDefined()
    expect(getClientMinigame("_template")?.PracticePlayerView).toBeUndefined()
    expect(getClientMinigame("class-aquarium")?.PracticeHostView).toBeDefined()
    expect(
      getClientMinigame("class-aquarium")?.PracticePlayerView,
    ).toBeDefined()
    expect(getClientMinigame("floor-is-lava")?.PracticeHostView).toBeUndefined()
    expect(
      getClientMinigame("floor-is-lava")?.PracticePlayerView,
    ).toBeUndefined()
  })
})

describe("createMinigameEventBus", () => {
  it("caches and replays broadcast events to late host and player subscribers", () => {
    const bus = createMinigameEventBus()
    const statePayload = { roundNumber: 1, scores: { a: 5 } }

    bus.dispatch("state", statePayload)

    const hostHandler = vi.fn()
    const bot1Handler = vi.fn()
    const bot2Handler = vi.fn()

    bus.onEvent("state", hostHandler)
    bus.onPlayerEvent("bot-1")("state", bot1Handler)
    bus.onPlayerEvent("bot-2")("state", bot2Handler)

    expect(hostHandler).toHaveBeenCalledTimes(1)
    expect(hostHandler).toHaveBeenCalledWith(statePayload)
    expect(bot1Handler).toHaveBeenCalledTimes(1)
    expect(bot1Handler).toHaveBeenCalledWith(statePayload)
    expect(bot2Handler).toHaveBeenCalledTimes(1)
    expect(bot2Handler).toHaveBeenCalledWith(statePayload)
  })

  it("replays per-player cached offers and clears them on null payload", () => {
    const bus = createMinigameEventBus()
    const offer = { choices: ["clownfish", "coral"] }

    bus.dispatch("offer", offer, "bot-1")

    const bot1Handler = vi.fn()
    const bot2Handler = vi.fn()

    bus.onPlayerEvent("bot-1")("offer", bot1Handler)
    bus.onPlayerEvent("bot-2")("offer", bot2Handler)

    expect(bot1Handler).toHaveBeenCalledWith(offer)
    expect(bot2Handler).not.toHaveBeenCalled()

    bus.dispatch("offer", null, "bot-1")

    const lateBot1Handler = vi.fn()

    bus.onPlayerEvent("bot-1")("offer", lateBot1Handler)
    expect(lateBot1Handler).not.toHaveBeenCalled()
  })

  it("clears caches without dropping active listeners and evicts individual bots cleanly", () => {
    const bus = createMinigameEventBus()
    const liveHostHandler = vi.fn()

    bus.onEvent("state", liveHostHandler)
    bus.dispatch("state", { tick: 1 })
    bus.dispatch("offer", { id: "a" }, "bot-1")
    bus.dispatch("offer", { id: "b" }, "bot-2")

    const bot1SubBefore = bus.onPlayerEvent("bot-1")
    const bot2SubBefore = bus.onPlayerEvent("bot-2")

    bus.evictPlayer("bot-1")

    expect(bus.onPlayerEvent("bot-1")).not.toBe(bot1SubBefore)
    expect(bus.onPlayerEvent("bot-2")).toBe(bot2SubBefore)

    const bot1Late = vi.fn()
    const bot2Late = vi.fn()

    bus.onPlayerEvent("bot-1")("offer", bot1Late)
    bus.onPlayerEvent("bot-2")("offer", bot2Late)
    expect(bot1Late).not.toHaveBeenCalled()
    expect(bot2Late).toHaveBeenCalledWith({ id: "b" })

    bus.clearCaches()

    const lateHostHandler = vi.fn()

    bus.onEvent("state", lateHostHandler)
    expect(lateHostHandler).not.toHaveBeenCalled()

    bus.dispatch("state", { tick: 2 })
    expect(liveHostHandler).toHaveBeenLastCalledWith({ tick: 2 })

    bus.clear()
    expect(bus.onPlayerEvent("bot-2")).not.toBe(bot2SubBefore)
  })
})

describe("SandboxInspector helpers", () => {
  const makeItem = (
    ts: number,
    event: string,
    serialized = "{}",
  ): SnapshotItem => ({
    ts,
    dir: "s2c",
    event,
    serialized,
  })

  it("identifies high-frequency tick events including targeted bot variants", () => {
    expect(isHighFrequencyEvent("state")).toBe(true)
    expect(isHighFrequencyEvent("frame")).toBe(true)
    expect(isHighFrequencyEvent("tick")).toBe(true)
    expect(isHighFrequencyEvent("frame -> bot-123")).toBe(true)
    expect(isHighFrequencyEvent("STATE -> bot-abc")).toBe(true)
    expect(isHighFrequencyEvent("offer -> bot-123")).toBe(false)
    expect(isHighFrequencyEvent("botAction:tap")).toBe(false)
    expect(isHighFrequencyEvent("timer")).toBe(false)
  })

  it("computes exact overlap across rolling buffers and identical timestamps", () => {
    const e1 = makeItem(100, "state", '{"n":1}')
    const e2 = makeItem(100, "state", '{"n":1}')
    const e3 = makeItem(101, "offer", '{"n":2}')
    const e4 = makeItem(102, "timer", '{"n":3}')

    expect(findSnapshotOverlap([e1, e2], [e1, e2, e2])).toBe(2)
    expect(findSnapshotOverlap([e1, e2, e3], [e2, e3, e4])).toBe(2)
    expect(findSnapshotOverlap([e1, e2], [e1, e2])).toBe(2)
    expect(findSnapshotOverlap([e1], [e4])).toBe(0)
  })
})

describe("ScaledViewportFrame and split layout helpers", () => {
  it("guards against zero or negative container and viewport dimensions", () => {
    expect(
      computeFittedViewport({
        availableWidth: 0,
        availableHeight: 500,
        logicalWidth: 1920,
        logicalHeight: 1080,
      }),
    ).toEqual({
      scale: 0,
      renderedWidth: 0,
      renderedHeight: 0,
    })
    expect(
      computeFittedViewport({
        availableWidth: 800,
        availableHeight: -10,
        logicalWidth: 1920,
        logicalHeight: 1080,
      }),
    ).toEqual({
      scale: 0,
      renderedWidth: 0,
      renderedHeight: 0,
    })
    expect(
      computeFittedViewport({
        availableWidth: 800,
        availableHeight: 600,
        logicalWidth: 0,
        logicalHeight: 1080,
      }),
    ).toEqual({
      scale: 0,
      renderedWidth: 0,
      renderedHeight: 0,
    })
  })

  it("fits 16:9 projector viewports cleanly in both width-bound and height-bound spaces", () => {
    const widthBound = computeFittedViewport({
      availableWidth: 960,
      availableHeight: 800,
      logicalWidth: PROJECTOR_VIEWPORT.width,
      logicalHeight: PROJECTOR_VIEWPORT.height,
    })

    expect(widthBound.scale).toBeCloseTo(0.5, 5)
    expect(widthBound.renderedWidth).toBe(960)
    expect(widthBound.renderedHeight).toBe(540)

    const heightBound = computeFittedViewport({
      availableWidth: 1200,
      availableHeight: 540,
      logicalWidth: PROJECTOR_VIEWPORT.width,
      logicalHeight: PROJECTOR_VIEWPORT.height,
    })

    expect(heightBound.scale).toBeCloseTo(0.5, 5)
    expect(heightBound.renderedWidth).toBe(960)
    expect(heightBound.renderedHeight).toBe(540)

    const upscaled = computeFittedViewport({
      availableWidth: 2880,
      availableHeight: 1620,
      logicalWidth: PROJECTOR_VIEWPORT.width,
      logicalHeight: PROJECTOR_VIEWPORT.height,
    })

    expect(upscaled.scale).toBeCloseTo(1.5, 5)
    expect(upscaled.renderedWidth).toBe(2880)
    expect(upscaled.renderedHeight).toBe(1620)
  })

  it("keeps every 1920x1200 tablet density preset at an exact 16:10 aspect ratio", () => {
    for (const preset of Object.values(TABLET_DENSITY_PRESETS)) {
      expect(preset.logicalWidth / preset.logicalHeight).toBeCloseTo(16 / 10, 6)
      expect(preset.physicalLabel).toBe("1920×1200")
    }
  })

  it("clamps split ratios within safe interactive bounds", () => {
    expect(clampSplitRatio(0.05)).toBe(0.25)
    expect(clampSplitRatio(0.95)).toBe(0.75)
    expect(clampSplitRatio(0.54)).toBe(0.54)
  })
})

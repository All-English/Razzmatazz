import { describe, expect, it } from "vitest"
import {
  applyThumbstickDeadzone,
  clampDpadOrigin,
  computeThumbstickMetrics,
  DPAD_ARM_THRESHOLD,
  DPAD_EDGE_MARGIN,
  getDpadArmHighlights,
  mapThumbstickKey,
  normalizeThumbstickVector,
  readThumbstickKeys,
  shouldEmitThumbstickMove,
  THUMBSTICK_BASE_SIZE,
  THUMBSTICK_DEADZONE,
  THUMBSTICK_DRAG_RADIUS,
  THUMBSTICK_MAX_SIZE,
  THUMBSTICK_MIN_SIZE,
  THUMBSTICK_THROTTLE_MS,
} from "./thumbstick"

describe("normalizeThumbstickVector", () => {
  it("snaps tiny vectors to zero and clamps magnitude to 1", () => {
    expect(normalizeThumbstickVector(0, 0)).toEqual({ dx: 0, dy: 0 })
    expect(normalizeThumbstickVector(0.0005, -0.0005)).toEqual({ dx: 0, dy: 0 })
    expect(normalizeThumbstickVector(0.5, 0)).toEqual({ dx: 0.5, dy: 0 })

    const diag = normalizeThumbstickVector(3, 4)

    expect(diag.dx).toBeCloseTo(0.6)
    expect(diag.dy).toBeCloseTo(0.8)
  })
})

describe("applyThumbstickDeadzone", () => {
  it("zeroes inputs inside the deadzone", () => {
    const inside = THUMBSTICK_DEADZONE * 0.5

    expect(applyThumbstickDeadzone(inside, 0)).toEqual({ dx: 0, dy: 0 })
  })

  it("clamps diagonal drags and respects axis locks", () => {
    const both = applyThumbstickDeadzone(2, 2)

    expect(Math.hypot(both.dx, both.dy)).toBeCloseTo(1)
    expect(applyThumbstickDeadzone(0.8, 0.9, "horizontal")).toEqual({
      dx: 0.8,
      dy: 0,
    })
    expect(applyThumbstickDeadzone(0.9, -0.7, "vertical")).toEqual({
      dx: 0,
      dy: -0.7,
    })
  })
})

describe("shouldEmitThumbstickMove", () => {
  it("skips duplicate stops and emits immediately on start, stop, or sharp turns", () => {
    expect(
      shouldEmitThumbstickMove({ dx: 0, dy: 0, timeMs: 0 }, { dx: 0, dy: 0 }, 500),
    ).toBe(false)
    expect(
      shouldEmitThumbstickMove({ dx: 0, dy: 0, timeMs: 0 }, { dx: 0.5, dy: 0 }, 5),
    ).toBe(true)
    expect(
      shouldEmitThumbstickMove({ dx: 0.5, dy: 0, timeMs: 0 }, { dx: 0, dy: 0 }, 5),
    ).toBe(true)
    expect(
      shouldEmitThumbstickMove({ dx: 1, dy: 0, timeMs: 0 }, { dx: -1, dy: 0 }, 5),
    ).toBe(true)
  })

  it("throttles small steady updates until the throttle window passes", () => {
    expect(
      shouldEmitThumbstickMove(
        { dx: 0.5, dy: 0, timeMs: 100 },
        { dx: 0.55, dy: 0 },
        100 + THUMBSTICK_THROTTLE_MS - 1,
      ),
    ).toBe(false)
    expect(
      shouldEmitThumbstickMove(
        { dx: 0.5, dy: 0, timeMs: 100 },
        { dx: 0.55, dy: 0 },
        100 + THUMBSTICK_THROTTLE_MS,
      ),
    ).toBe(true)
  })
})

describe("mapThumbstickKey and readThumbstickKeys", () => {
  it("maps arrow and WASD keys and ignores unrelated keys", () => {
    expect(mapThumbstickKey("ArrowLeft")).toBe("arrowleft")
    expect(mapThumbstickKey("W")).toBe("w")
    expect(mapThumbstickKey("Space")).toBeNull()
  })

  it("cancels opposing directions, normalizes diagonals, and respects axis", () => {
    expect(readThumbstickKeys(new Set(["a", "d"]))).toEqual({ dx: 0, dy: 0 })

    const diag = readThumbstickKeys(new Set(["arrowright", "w"]))

    expect(diag.dx).toBeCloseTo(Math.SQRT1_2)
    expect(diag.dy).toBeCloseTo(-Math.SQRT1_2)

    expect(readThumbstickKeys(new Set(["arrowleft", "arrowup"]), "horizontal")).toEqual({
      dx: -1,
      dy: 0,
    })
  })
})

describe("getDpadArmHighlights", () => {
  it("keeps all arms off when idle or below threshold", () => {
    expect(getDpadArmHighlights(0, 0)).toEqual({
      up: false,
      down: false,
      left: false,
      right: false,
    })
    expect(
      getDpadArmHighlights(DPAD_ARM_THRESHOLD * 0.5, -DPAD_ARM_THRESHOLD * 0.5),
    ).toEqual({
      up: false,
      down: false,
      left: false,
      right: false,
    })
  })

  it("highlights cardinal and diagonal arms symmetrically", () => {
    expect(getDpadArmHighlights(0, -1)).toEqual({
      up: true,
      down: false,
      left: false,
      right: false,
    })
    expect(getDpadArmHighlights(0.7, 0.7)).toEqual({
      up: false,
      down: true,
      left: false,
      right: true,
    })
  })
})

describe("clampDpadOrigin", () => {
  it("leaves interior points unchanged and clamps near edges", () => {
    expect(clampDpadOrigin({ x: 200, y: 150, width: 800, height: 600 })).toEqual({
      x: 200,
      y: 150,
    })
    expect(clampDpadOrigin({ x: 5, y: 595, width: 800, height: 600 })).toEqual({
      x: DPAD_EDGE_MARGIN,
      y: 600 - DPAD_EDGE_MARGIN,
    })
  })

  it("centers inside containers smaller than twice the edge margin", () => {
    expect(clampDpadOrigin({ x: 10, y: 20, width: 80, height: 60 })).toEqual({
      x: 40,
      y: 30,
    })
  })

  it("clamps using a custom responsive edge margin", () => {
    expect(
      clampDpadOrigin({
        x: 5,
        y: 395,
        width: 500,
        height: 400,
        edgeMargin: 36,
      }),
    ).toEqual({
      x: 36,
      y: 364,
    })
  })
})

describe("computeThumbstickMetrics", () => {
  it("falls back to base metrics for invalid or empty dimensions", () => {
    const base = {
      sizePx: THUMBSTICK_BASE_SIZE,
      edgeMargin: DPAD_EDGE_MARGIN,
      dragRadius: THUMBSTICK_DRAG_RADIUS,
    }

    expect(computeThumbstickMetrics(0, 0)).toEqual(base)
    expect(computeThumbstickMetrics(-100, 400)).toEqual(base)
    expect(computeThumbstickMetrics(Number.NaN, 500)).toEqual(base)
  })

  it("clamps compact Sandbox and phone sizes down to THUMBSTICK_MIN_SIZE", () => {
    expect(computeThumbstickMetrics(460, 345)).toEqual({
      sizePx: THUMBSTICK_MIN_SIZE,
      edgeMargin: 36,
      dragRadius: 27,
    })
    expect(computeThumbstickMetrics(667, 375)).toEqual({
      sizePx: THUMBSTICK_MIN_SIZE,
      edgeMargin: 36,
      dragRadius: 27,
    })
  })

  it("scales proportionally on medium containers and caps on full tablets", () => {
    expect(computeThumbstickMetrics(640, 480)).toEqual({
      sizePx: 86,
      edgeMargin: 43,
      dragRadius: 32,
    })
    expect(computeThumbstickMetrics(1024, 768)).toEqual({
      sizePx: THUMBSTICK_MAX_SIZE,
      edgeMargin: 56,
      dragRadius: 42,
    })
    expect(computeThumbstickMetrics(1366, 1024)).toEqual({
      sizePx: THUMBSTICK_MAX_SIZE,
      edgeMargin: 56,
      dragRadius: 42,
    })
  })
})

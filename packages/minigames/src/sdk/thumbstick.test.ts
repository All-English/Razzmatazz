import { describe, expect, it } from "vitest"
import {
  applyThumbstickDeadzone,
  mapThumbstickKey,
  normalizeThumbstickVector,
  readThumbstickKeys,
  shouldEmitThumbstickMove,
  THUMBSTICK_DEADZONE,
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

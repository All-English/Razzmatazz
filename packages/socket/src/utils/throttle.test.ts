import { BROADCAST_INTERVAL_MS, throttle } from "@razzia/socket/utils/throttle"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

describe("throttle", () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it("executes immediately on leading call and batches trailing calls", () => {
    const fn = vi.fn()
    const throttled = throttle(fn)

    throttled()
    expect(fn).toHaveBeenCalledTimes(1)

    throttled()
    throttled()
    throttled()
    expect(fn).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(BROADCAST_INTERVAL_MS - 1)
    expect(fn).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(1)
    expect(fn).toHaveBeenCalledTimes(2)

    vi.advanceTimersByTime(BROADCAST_INTERVAL_MS * 2)
    expect(fn).toHaveBeenCalledTimes(2)
  })

  it("fires immediately again after cooldown expires", () => {
    const fn = vi.fn()
    const throttled = throttle(fn, 100)

    throttled()
    expect(fn).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(100)
    throttled()
    expect(fn).toHaveBeenCalledTimes(2)
  })

  it("cancels a pending trailing execution and resets cooldown", () => {
    const fn = vi.fn()
    const throttled = throttle(fn, 100)

    throttled()
    throttled()
    expect(fn).toHaveBeenCalledTimes(1)

    throttled.cancel()
    vi.advanceTimersByTime(500)
    expect(fn).toHaveBeenCalledTimes(1)

    throttled()
    expect(fn).toHaveBeenCalledTimes(2)
  })
})

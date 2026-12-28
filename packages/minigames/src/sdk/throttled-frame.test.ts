import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  createThrottledFrameScheduler,
  DEFAULT_HUD_FRAME_INTERVAL_MS,
} from "./throttled-frame"

interface TestFrame {
  seq: number
  phase: "countdown" | "playing" | "celebrate"
}

describe("createThrottledFrameScheduler", () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it("commits the first frame immediately", () => {
    const committed: TestFrame[] = []
    const scheduler = createThrottledFrameScheduler<TestFrame>({
      intervalMs: DEFAULT_HUD_FRAME_INTERVAL_MS,
      getPhase: (frame) => frame.phase,
      now: () => Date.now(),
      onCommit: (frame) => {
        committed.push(frame)
      },
    })

    scheduler.push({ seq: 1, phase: "playing" })

    expect(committed).toEqual([{ seq: 1, phase: "playing" }])
  })

  it("coalesces rapid 20 Hz frames and flushes the latest frame on the trailing timer", () => {
    const committed: TestFrame[] = []
    const scheduler = createThrottledFrameScheduler<TestFrame>({
      intervalMs: 250,
      getPhase: (frame) => frame.phase,
      now: () => Date.now(),
      onCommit: (frame) => {
        committed.push(frame)
      },
    })

    scheduler.push({ seq: 1, phase: "playing" })
    vi.advanceTimersByTime(50)
    scheduler.push({ seq: 2, phase: "playing" })
    vi.advanceTimersByTime(50)
    scheduler.push({ seq: 3, phase: "playing" })
    vi.advanceTimersByTime(50)
    scheduler.push({ seq: 4, phase: "playing" })

    expect(committed).toEqual([{ seq: 1, phase: "playing" }])

    // Remaining time until 250 ms from t=0 is 100 ms.
    vi.advanceTimersByTime(99)
    expect(committed).toEqual([{ seq: 1, phase: "playing" }])

    vi.advanceTimersByTime(1)
    expect(committed).toEqual([
      { seq: 1, phase: "playing" },
      { seq: 4, phase: "playing" },
    ])
  })

  it("commits immediately when phase changes and cancels any pending trailing timer", () => {
    const committed: TestFrame[] = []
    const scheduler = createThrottledFrameScheduler<TestFrame>({
      intervalMs: 250,
      getPhase: (frame) => frame.phase,
      now: () => Date.now(),
      onCommit: (frame) => {
        committed.push(frame)
      },
    })

    scheduler.push({ seq: 1, phase: "playing" })
    vi.advanceTimersByTime(50)
    scheduler.push({ seq: 2, phase: "playing" })
    vi.advanceTimersByTime(50)
    scheduler.push({ seq: 3, phase: "celebrate" })

    expect(committed).toEqual([
      { seq: 1, phase: "playing" },
      { seq: 3, phase: "celebrate" },
    ])

    // Confirm the cancelled trailing timer for seq 2 never fires.
    vi.advanceTimersByTime(300)
    expect(committed).toEqual([
      { seq: 1, phase: "playing" },
      { seq: 3, phase: "celebrate" },
    ])
  })

  it("prevents pending trailing commits after cancel()", () => {
    const committed: TestFrame[] = []
    const scheduler = createThrottledFrameScheduler<TestFrame>({
      intervalMs: 250,
      getPhase: (frame) => frame.phase,
      now: () => Date.now(),
      onCommit: (frame) => {
        committed.push(frame)
      },
    })

    scheduler.push({ seq: 1, phase: "playing" })
    vi.advanceTimersByTime(50)
    scheduler.push({ seq: 2, phase: "playing" })
    scheduler.cancel()
    vi.advanceTimersByTime(500)

    expect(committed).toEqual([{ seq: 1, phase: "playing" }])
  })
})

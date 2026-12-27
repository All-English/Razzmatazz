import { EVENTS, NO_TIME_LIMIT } from "@razzia/common/constants"
import type { Server } from "@razzia/common/types/game/socket"
import { CooldownTimer } from "@razzia/socket/services/game/cooldown-timer"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const createMockServer = () => {
  const emitted: Array<{ target: string; event: string; args: unknown[] }> = []
  const io = {
    to: (target: string) => ({
      emit: (event: string, ...args: unknown[]) => {
        emitted.push({ target, event, args })
      },
    }),
  } as unknown as Server

  return { io, emitted }
}

describe("CooldownTimer", () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it("resolves immediately on abort() and clears its interval", async () => {
    const { io, emitted } = createMockServer()
    const timer = new CooldownTimer(io, "game-1")

    let resolved = false
    const promise = timer.start(30).then(() => {
      resolved = true
    })

    expect(vi.getTimerCount()).toBe(1)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(emitted).toEqual([
      { target: "game-1", event: EVENTS.GAME.COOLDOWN, args: [29] },
    ])

    timer.abort()
    await promise

    expect(resolved).toBe(true)
    expect(vi.getTimerCount()).toBe(0)

    // No further countdown events after abort
    await vi.advanceTimersByTimeAsync(5_000)
    expect(emitted).toHaveLength(1)
  })

  it("does not create a polling interval for NO_TIME_LIMIT and resolves directly on abort()", async () => {
    const { io, emitted } = createMockServer()
    const timer = new CooldownTimer(io, "game-2")

    let resolved = false
    const promise = timer.start(NO_TIME_LIMIT).then(() => {
      resolved = true
    })

    expect(vi.getTimerCount()).toBe(0)

    await vi.advanceTimersByTimeAsync(60_000)
    expect(resolved).toBe(false)
    expect(emitted).toHaveLength(0)

    timer.abort()
    await promise

    expect(resolved).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })
})

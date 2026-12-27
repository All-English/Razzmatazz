import type { Socket } from "@razzia/common/types/game/socket"
import {
  getSocketRateLimitKey,
  SlidingWindowRateLimiter,
} from "@razzia/socket/utils/rate-limit"
import { describe, expect, it } from "vitest"

const makeSocket = (
  id: string,
  address?: string,
  headers: Record<string, string | string[]> = {},
): Socket =>
  ({
    id,
    handshake: {
      address,
      headers,
      auth: { clientId: `client-${id}` },
    },
  }) as unknown as Socket

describe("SlidingWindowRateLimiter", () => {
  it("enforces maxAttempts within window and resets after window passes", () => {
    const limiter = new SlidingWindowRateLimiter({
      maxAttempts: 3,
      windowMs: 60_000,
    })

    expect(limiter.consume("k1", 1_000).allowed).toBe(true)
    expect(limiter.consume("k1", 2_000).allowed).toBe(true)
    expect(limiter.consume("k1", 3_000).allowed).toBe(true)

    const blocked = limiter.consume("k1", 4_000)
    expect(blocked.allowed).toBe(false)
    expect(blocked.retryAfterMs).toBeGreaterThan(0)

    // Once the earliest attempt ages out (> 60s after 1_000), a new attempt succeeds
    expect(limiter.consume("k1", 61_001).allowed).toBe(true)
  })

  it("applies exponential backoff when enableBackoff is true and clears on clearKey", () => {
    const limiter = new SlidingWindowRateLimiter({
      maxAttempts: 2,
      windowMs: 10_000,
      enableBackoff: true,
      maxBackoffMs: 60_000,
    })

    expect(limiter.consume("k2", 0).allowed).toBe(true)
    expect(limiter.consume("k2", 100).allowed).toBe(true)

    const firstBlock = limiter.consume("k2", 200)
    expect(firstBlock.allowed).toBe(false)
    expect(firstBlock.retryAfterMs).toBe(10_000)

    // Still blocked inside backoff window
    expect(limiter.consume("k2", 5_000).allowed).toBe(false)

    // Clear on auth success resets bucket immediately
    limiter.clearKey("k2")
    expect(limiter.consume("k2", 5_100).allowed).toBe(true)
  })

  it("derives rate limit key from proxy headers on loopback, direct address, or socket id", () => {
    expect(
      getSocketRateLimitKey(
        makeSocket("s1", "127.0.0.1", { "x-real-ip": "203.0.113.10" }),
      ),
    ).toBe("ip:203.0.113.10")

    expect(
      getSocketRateLimitKey(
        makeSocket("s2", "::1", {
          "x-forwarded-for": "198.51.100.2, 10.0.0.1",
        }),
      ),
    ).toBe("ip:198.51.100.2")

    expect(
      getSocketRateLimitKey(
        makeSocket("s3", "192.0.2.5", { "x-real-ip": "spoofed" }),
      ),
    ).toBe("ip:192.0.2.5")

    expect(getSocketRateLimitKey(makeSocket("s4"))).toBe("socket:s4")
  })
})

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import {
  orderToPoint,
  timeToPoint,
  createInviteCode,
  normalizeFilename,
  validateSocketClientId,
} from "./game"

describe("Game Utilities", () => {
  describe("orderToPoint", () => {
    it("should award 1000 points if there is only 1 player", () => {
      expect(orderToPoint(0, 1)).toBe(1000)
    })

    it("should calculate correct points for multiple players based on rank", () => {
      // 5 players total:
      // index 0 (1st): 1000 points
      // index 1 (2nd): 875 points
      // index 2 (3rd): 750 points
      // index 3 (4th): 625 points
      // index 4 (5th): 500 points
      expect(orderToPoint(0, 5)).toBe(1000)
      expect(orderToPoint(1, 5)).toBe(875)
      expect(orderToPoint(2, 5)).toBe(750)
      expect(orderToPoint(3, 5)).toBe(625)
      expect(orderToPoint(4, 5)).toBe(500)
    })
  })

  describe("timeToPoint", () => {
    beforeEach(() => {
      vi.useFakeTimers()
    })

    afterEach(() => {
      vi.useRealTimers()
    })

    it("should award max points (1000) if no time has passed", () => {
      const startTime = Date.now()
      const score = timeToPoint(startTime, 30)
      expect(score).toBe(1000)
    })

    it("should decay score linearly over elapsed time", () => {
      const startTime = Date.now()
      // Advance time by 15 seconds (exactly half of 30 second limit)
      vi.advanceTimersByTime(15000)
      const score = timeToPoint(startTime, 30)
      // Expect score to decay by half (to 500)
      expect(score).toBeCloseTo(500)
    })

    it("should not return points below zero if time limit exceeded", () => {
      const startTime = Date.now()
      // Advance time past the 30 second limit
      vi.advanceTimersByTime(45000)
      const score = timeToPoint(startTime, 30)
      expect(score).toBe(0)
    })

    it("should guard against non-positive seconds and clamp to [0, 1000]", () => {
      const now = Date.now()
      expect(timeToPoint(now, 0)).toBe(0)
      expect(timeToPoint(now, -10)).toBe(0)
      expect(timeToPoint(now, Number.NaN)).toBe(0)
      // Future startTime (clock skew) clamps cleanly at MAX_POINTS
      expect(timeToPoint(now + 5_000, 30)).toBe(1000)
    })
  })

  describe("createInviteCode", () => {
    it("should generate a 4-digit code by default", () => {
      const code = createInviteCode()
      expect(code).toMatch(/^\d{4}$/)
    })

    it("should generate a code of arbitrary length", () => {
      const code = createInviteCode(6)
      expect(code).toMatch(/^\d{6}$/)
    })
  })

  describe("normalizeFilename", () => {
    it("should slugify and normalize strings correctly", () => {
      const subject = "ESL Quiz #1: Sentence Builder!"
      const filename = normalizeFilename(subject)

      // Expected slug output before nanoid append: "esl-quiz-1" (up to 10 chars)
      expect(filename.startsWith("esl-quiz-1")).toBe(true)
      // Total length should be: 10 chars (slug) + 1 (hyphen) + 8 (nanoid) = 19 chars
      expect(filename.length).toBe(19)
    })

    it("should strip unicode accents and marks", () => {
      const subject = "Café Crème"
      const filename = normalizeFilename(subject)

      expect(filename.startsWith("cafe-creme")).toBe(true)
    })

    it("should fall back to a safe alphanumeric prefix for non-ASCII subjects", () => {
      const filename = normalizeFilename("안녕하세요")
      expect(filename).toMatch(/^[a-z0-9][a-z0-9_-]+$/i)
    })
  })

  describe("validateSocketClientId", () => {
    it("rejects missing, non-string, empty, or whitespace-only clientId", () => {
      const badAuths: Array<Record<string, unknown> | undefined> = [
        undefined,
        {},
        { clientId: undefined },
        { clientId: null },
        { clientId: 123 },
        { clientId: "" },
        { clientId: "   " },
      ]

      for (const auth of badAuths) {
        const next = vi.fn()
        validateSocketClientId({ handshake: { auth } }, next)
        expect(next).toHaveBeenCalledTimes(1)
        expect(next.mock.calls[0]?.[0]).toBeInstanceOf(Error)
      }
    })

    it("accepts and trims valid clientId", () => {
      const auth: Record<string, unknown> = { clientId: "  client-abc  " }
      const next = vi.fn()
      validateSocketClientId({ handshake: { auth } }, next)

      expect(next).toHaveBeenCalledWith()
      expect(auth.clientId).toBe("client-abc")
    })
  })
})

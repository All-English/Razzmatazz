import type { Socket } from "@razzia/common/types/game/socket"

const DEFAULT_MAX_KEYS = 5_000
const DEFAULT_MAX_BACKOFF_MS = 15 * 60 * 1000

export interface SlidingWindowRateLimiterOptions {
  maxAttempts: number
  windowMs: number
  maxKeys?: number
  enableBackoff?: boolean
  maxBackoffMs?: number
}

interface RateLimitBucket {
  timestamps: number[]
  blockedUntil: number
  violations: number
}

export interface RateLimitDecision {
  allowed: boolean
  retryAfterMs: number
}

const LOOPBACK_ADDRESSES = new Set([
  "127.0.0.1",
  "::1",
  "::ffff:127.0.0.1",
  "localhost",
])

export class SlidingWindowRateLimiter {
  private readonly maxAttempts: number
  private readonly windowMs: number
  private readonly maxKeys: number
  private readonly enableBackoff: boolean
  private readonly maxBackoffMs: number
  private readonly buckets = new Map<string, RateLimitBucket>()

  constructor(options: SlidingWindowRateLimiterOptions) {
    this.maxAttempts = options.maxAttempts
    this.windowMs = options.windowMs
    this.maxKeys = options.maxKeys ?? DEFAULT_MAX_KEYS
    this.enableBackoff = options.enableBackoff ?? false
    this.maxBackoffMs = options.maxBackoffMs ?? DEFAULT_MAX_BACKOFF_MS
  }

  consume(key: string, now = Date.now()): RateLimitDecision {
    const existing = this.buckets.get(key)
    const bucket: RateLimitBucket = existing ?? {
      timestamps: [],
      blockedUntil: 0,
      violations: 0,
    }

    if (bucket.blockedUntil > now) {
      return {
        allowed: false,
        retryAfterMs: bucket.blockedUntil - now,
      }
    }

    const cutoff = now - this.windowMs
    bucket.timestamps = bucket.timestamps.filter((ts) => ts > cutoff)

    if (bucket.timestamps.length === 0 && bucket.blockedUntil <= now) {
      bucket.violations = 0
    }

    if (bucket.timestamps.length >= this.maxAttempts) {
      let retryAfterMs = Math.max(
        1,
        this.windowMs - (now - bucket.timestamps[0]),
      )

      if (this.enableBackoff) {
        bucket.violations += 1
        const backoffMs = Math.min(
          this.maxBackoffMs,
          this.windowMs * 2 ** (bucket.violations - 1),
        )
        bucket.blockedUntil = now + backoffMs
        retryAfterMs = backoffMs
      }

      this.buckets.set(key, bucket)

      return {
        allowed: false,
        retryAfterMs,
      }
    }

    bucket.timestamps.push(now)
    this.buckets.set(key, bucket)

    if (this.buckets.size > this.maxKeys) {
      this.prune(now)
    }

    return {
      allowed: true,
      retryAfterMs: 0,
    }
  }

  clearKey(key: string): void {
    this.buckets.delete(key)
  }

  reset(): void {
    this.buckets.clear()
  }

  private prune(now: number): void {
    const cutoff = now - this.windowMs

    for (const [key, bucket] of this.buckets.entries()) {
      const hasRecent = bucket.timestamps.some((ts) => ts > cutoff)

      if (!hasRecent && bucket.blockedUntil <= now) {
        this.buckets.delete(key)
      }
    }
  }
}

const firstHeaderValue = (value: string | string[] | undefined): string => {
  if (typeof value === "string") {
    return value
  }

  if (Array.isArray(value) && value.length > 0) {
    return value[0]
  }

  return ""
}

export const getSocketRateLimitKey = (socket: Socket): string => {
  const handshake = socket.handshake as {
    address?: string
    headers?: Record<string, string | string[] | undefined>
  }
  const rawAddress = handshake.address?.trim() ?? ""
  const headers = handshake.headers ?? {}

  if (!rawAddress || LOOPBACK_ADDRESSES.has(rawAddress)) {
    const realIp = firstHeaderValue(headers["x-real-ip"]).trim()

    if (realIp.length > 0) {
      return `ip:${realIp}`
    }

    const forwarded = firstHeaderValue(headers["x-forwarded-for"])
      .split(",")[0]
      .trim()

    if (forwarded.length > 0) {
      return `ip:${forwarded}`
    }
  }

  if (rawAddress.length > 0) {
    return `ip:${rawAddress}`
  }

  return `socket:${socket.id}`
}

export const managerAuthRateLimiter = new SlidingWindowRateLimiter({
  maxAttempts: 10,
  windowMs: 60_000,
  enableBackoff: true,
})

export const checkPinRateLimiter = new SlidingWindowRateLimiter({
  maxAttempts: 15,
  windowMs: 60_000,
})

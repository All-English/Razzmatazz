import { ConvexError, v } from "convex/values"
import { internal } from "./_generated/api"
import type { Doc } from "./_generated/dataModel"
import {
  internalMutation,
  mutation,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server"

/**
 * Standalone `convex/sync.ts` starter for self-hosters deploying Razzmatazz on
 * a fresh Convex project (without an existing shared Sync-Code backend).
 *
 * Add the following table definitions to `convex/schema.ts` (alongside
 * `...razzmatazzTables` from `schema.snippet.ts`):
 * ```ts
 * workspaces: defineTable({
 *   code: v.string(),
 *   pinHash: v.union(v.string(), v.null()),
 *   createdAt: v.number(),
 *   updatedAt: v.number(),
 * }).index("by_code", ["code"]),
 *
 * workspaceAuthAttempts: defineTable({
 *   key: v.string(),
 *   failedCount: v.number(),
 *   windowStartedAt: v.number(),
 *   lockedUntil: v.number(),
 *   updatedAt: v.number(),
 * }).index("by_key", ["key"]),
 * ```
 *
 * Configure allowed browser origins in your Convex deployment env:
 *   npx convex env set ALLOWED_ORIGINS "https://*.example.com,http://localhost:3000"
 */

const SYNC_CODE_PATTERN = /^[A-Z0-9-]{4,32}$/
const PIN_PATTERN = /^\d{4}$/
const PBKDF2_PREFIX = "pbkdf2$"
const PBKDF2_ITERATIONS = 100_000
const PBKDF2_SALT_BYTES = 16
const PBKDF2_KEY_BITS = 256
const HEX_PATTERN = /^[0-9a-f]+$/iu

const AUTH_WINDOW_MS = 15 * 60 * 1000
const AUTH_FREE_ATTEMPTS = 5
const AUTH_BASE_BACKOFF_MS = 15 * 1000
const AUTH_MAX_LOCKOUT_MS = 15 * 60 * 1000

const CREATE_WINDOW_MS = 15 * 60 * 1000
const CREATE_MAX_PER_WINDOW = 10

const DEFAULT_DELETE_BATCH_SIZE = 100
const MAX_DELETE_BATCH_SIZE = 400

export type WorkspaceAuthErrorCode =
  | "FORBIDDEN_ORIGIN"
  | "INVALID_CODE"
  | "NOT_FOUND"
  | "INVALID_PIN"

const createWorkspaceErrorCodeValidator = v.union(
  v.literal("FORBIDDEN_ORIGIN"),
  v.literal("INVALID_CODE"),
  v.literal("INVALID_PIN"),
  v.literal("ALREADY_TAKEN"),
  v.literal("RATE_LIMITED"),
)

const verifyWorkspaceAuthErrorCodeValidator = v.union(
  v.literal("FORBIDDEN_ORIGIN"),
  v.literal("INVALID_CODE"),
  v.literal("INVALID_CREDENTIALS"),
  v.literal("RATE_LIMITED"),
)

type DeleteWorkspaceResult = {
  normalizedCode: string
  workspaceDeleted: boolean
  deleted: {
    quizzes: number
    quizBodies: number
    folders: number
    results: number
    resultBodies: number
    settings: number
  }
  hasMore: boolean
}

export type AuthorizeWorkspaceResult =
  | { ok: true; normalizedCode: string; ws: Doc<"workspaces"> }
  | { ok: false; errorCode: WorkspaceAuthErrorCode; message: string }

function stripTrailingSlashes(value: string): string {
  return value.trim().replace(/\/+$/u, "")
}

function getAllowedOrigins(): string[] {
  const raw = process.env.ALLOWED_ORIGINS
  if (!raw || !raw.trim()) {
    return []
  }
  return raw
    .split(",")
    .map(stripTrailingSlashes)
    .filter((entry) => entry.length > 0)
}

function getDefaultPort(protocol: string): string {
  if (protocol === "https:") {
    return "443"
  }
  if (protocol === "http:") {
    return "80"
  }
  return ""
}

function isLocalOrigin(origin: string): boolean {
  let parsed: URL
  try {
    parsed = new URL(origin)
  } catch {
    return false
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return false
  }
  if (parsed.pathname !== "/" || parsed.search !== "" || parsed.hash !== "") {
    return false
  }
  const host = parsed.hostname.toLowerCase()
  return (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "[::1]" ||
    host === "::1"
  )
}

function parsePatternHostPort(
  authority: string,
): { host: string; port: string | null } | null {
  if (!authority) {
    return null
  }
  if (authority.startsWith("[")) {
    const closingIdx = authority.indexOf("]")
    if (closingIdx === -1) {
      return null
    }
    const host = authority.slice(0, closingIdx + 1).toLowerCase()
    const remainder = authority.slice(closingIdx + 1)
    if (!remainder) {
      return { host, port: null }
    }
    if (!remainder.startsWith(":")) {
      return null
    }
    const port = remainder.slice(1)
    if (port !== "*" && !/^\d+$/u.test(port)) {
      return null
    }
    return { host, port }
  }

  const colonIdx = authority.lastIndexOf(":")
  if (colonIdx !== -1) {
    const host = authority.slice(0, colonIdx).toLowerCase()
    const port = authority.slice(colonIdx + 1)
    if (!host || (port !== "*" && !/^\d+$/u.test(port))) {
      return null
    }
    return { host, port }
  }

  return { host: authority.toLowerCase(), port: null }
}

function hostMatchesPattern(originHost: string, patternHost: string): boolean {
  const normalizedOriginHost =
    originHost === "::1" ? "[::1]" : originHost.toLowerCase()
  const normalizedPatternHost =
    patternHost === "::1" ? "[::1]" : patternHost.toLowerCase()

  if (normalizedOriginHost === normalizedPatternHost) {
    return true
  }

  if (!normalizedPatternHost.includes("*")) {
    return false
  }

  const originLabels = normalizedOriginHost.split(".")
  const patternLabels = normalizedPatternHost.split(".")
  if (originLabels.length !== patternLabels.length) {
    return false
  }

  for (let i = 0; i < patternLabels.length; i += 1) {
    if (patternLabels[i] === "*") {
      if (!originLabels[i] || originLabels[i].length === 0) {
        return false
      }
      continue
    }
    if (patternLabels[i] !== originLabels[i]) {
      return false
    }
  }

  return true
}

function originMatchesPattern(origin: string, rawPattern: string): boolean {
  const pattern = stripTrailingSlashes(rawPattern)
  if (!pattern) {
    return false
  }

  let parsedOrigin: URL
  try {
    parsedOrigin = new URL(origin)
  } catch {
    return false
  }

  if (parsedOrigin.protocol !== "http:" && parsedOrigin.protocol !== "https:") {
    return false
  }
  if (
    parsedOrigin.pathname !== "/" ||
    parsedOrigin.search !== "" ||
    parsedOrigin.hash !== "" ||
    parsedOrigin.username !== "" ||
    parsedOrigin.password !== ""
  ) {
    return false
  }

  if (pattern === "*") {
    return true
  }

  const schemeSepIdx = pattern.indexOf("://")
  if (schemeSepIdx === -1) {
    return false
  }

  const patternProtocol = `${pattern.slice(0, schemeSepIdx).toLowerCase()}:`
  if (patternProtocol !== parsedOrigin.protocol) {
    return false
  }

  const authority = pattern.slice(schemeSepIdx + 3)
  if (
    authority.includes("/") ||
    authority.includes("?") ||
    authority.includes("#") ||
    authority.includes("@")
  ) {
    return false
  }

  const parsedPattern = parsePatternHostPort(authority)
  if (!parsedPattern) {
    return false
  }

  if (!hostMatchesPattern(parsedOrigin.hostname, parsedPattern.host)) {
    return false
  }

  if (parsedPattern.port === "*") {
    return true
  }

  const originPort =
    parsedOrigin.port || getDefaultPort(parsedOrigin.protocol)
  const expectedPort =
    parsedPattern.port ?? getDefaultPort(patternProtocol)
  return originPort === expectedPort
}

function isOriginAllowed(origin: string | undefined): boolean {
  if (!origin) {
    // Allow non-browser server-to-server calls that omit the Origin header.
    return true
  }
  const normalizedOrigin = stripTrailingSlashes(origin)
  if (!normalizedOrigin) {
    return true
  }
  const allowedOrigins = getAllowedOrigins()
  if (allowedOrigins.length === 0) {
    return isLocalOrigin(normalizedOrigin)
  }
  return allowedOrigins.some((pattern) =>
    originMatchesPattern(normalizedOrigin, pattern),
  )
}

function normalizeSyncCode(raw: string): string {
  return raw.trim().toUpperCase()
}

function bytesToHex(bytes: Uint8Array): string {
  let hex = ""
  for (const byte of bytes) {
    hex += byte.toString(16).padStart(2, "0")
  }
  return hex
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> | null {
  if (hex.length === 0 || hex.length % 2 !== 0 || !HEX_PATTERN.test(hex)) {
    return null
  }
  const buffer = new ArrayBuffer(hex.length / 2)
  const out = new Uint8Array(buffer)
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  }
  return out
}

async function derivePbkdf2Hex(
  normalizedCode: string,
  pin: string,
  salt: Uint8Array<ArrayBuffer>,
): Promise<string> {
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(`${normalizedCode}:${pin}`),
    "PBKDF2",
    false,
    ["deriveBits"],
  )
  const derived = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt,
      iterations: PBKDF2_ITERATIONS,
      hash: "SHA-256",
    },
    keyMaterial,
    PBKDF2_KEY_BITS,
  )
  return bytesToHex(new Uint8Array(derived))
}

async function hashWorkspacePinLegacySha256(
  normalizedCode: string,
  pin: string,
): Promise<string> {
  const data = new TextEncoder().encode(`${normalizedCode}:${pin}`)
  const digest = await crypto.subtle.digest("SHA-256", data)
  return bytesToHex(new Uint8Array(digest))
}

async function hashWorkspacePin(
  normalizedCode: string,
  pin: string,
): Promise<string> {
  const saltBuffer = new ArrayBuffer(PBKDF2_SALT_BYTES)
  const salt = new Uint8Array(saltBuffer)
  crypto.getRandomValues(salt)
  const derivedHex = await derivePbkdf2Hex(normalizedCode, pin, salt)
  return `${PBKDF2_PREFIX}${bytesToHex(salt)}$${derivedHex}`
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) {
    return false
  }
  let diff = 0
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  }
  return diff === 0
}

const VERIFIED_PIN_CACHE_MAX = 128
const VERIFIED_PIN_CACHE_TTL_MS = 5 * 60 * 1000
const verifiedPinCache = new Map<string, number>()

async function getVerifiedPinCacheKey(
  normalizedCode: string,
  pin: string,
  storedHash: string,
): Promise<string> {
  // Store only a SHA-256 digest of the PIN in the cache key (never plaintext).
  const digest = await hashWorkspacePinLegacySha256(normalizedCode, pin)
  return `${normalizedCode}\0${storedHash}\0${digest}`
}

async function verifyWorkspacePin(
  normalizedCode: string,
  pin: string,
  storedHash: string,
): Promise<boolean> {
  if (storedHash.startsWith(PBKDF2_PREFIX)) {
    const cacheKey = await getVerifiedPinCacheKey(
      normalizedCode,
      pin,
      storedHash,
    )
    const now = Date.now()
    const cachedExpiry = verifiedPinCache.get(cacheKey)
    if (cachedExpiry !== undefined && now < cachedExpiry) {
      return true
    }

    const parts = storedHash.split("$")
    if (parts.length !== 3) {
      return false
    }
    const salt = hexToBytes(parts[1])
    const expectedHex = parts[2]
    if (
      !salt ||
      salt.length !== PBKDF2_SALT_BYTES ||
      expectedHex.length !== PBKDF2_KEY_BITS / 4 ||
      !HEX_PATTERN.test(expectedHex)
    ) {
      return false
    }
    const candidateHex = await derivePbkdf2Hex(normalizedCode, pin, salt)
    const valid = timingSafeEqualHex(candidateHex, expectedHex.toLowerCase())

    if (valid) {
      if (verifiedPinCache.size >= VERIFIED_PIN_CACHE_MAX) {
        const oldestKey = verifiedPinCache.keys().next().value
        if (oldestKey !== undefined) {
          verifiedPinCache.delete(oldestKey)
        }
      }
      verifiedPinCache.set(cacheKey, now + VERIFIED_PIN_CACHE_TTL_MS)
    }

    return valid
  }

  // Backward-compatible verification for legacy unsalted SHA-256 hashes.
  const legacyHex = await hashWorkspacePinLegacySha256(normalizedCode, pin)
  return timingSafeEqualHex(legacyHex, storedHash.toLowerCase())
}

export async function authorizeWorkspace(
  ctx: QueryCtx | MutationCtx,
  args: { syncCode: string; pin?: string; origin?: string },
): Promise<AuthorizeWorkspaceResult> {
  if (!isOriginAllowed(args.origin)) {
    return {
      ok: false,
      errorCode: "FORBIDDEN_ORIGIN",
      message: "Origin is not allowed for this Convex deployment",
    }
  }

  const normalizedCode = normalizeSyncCode(args.syncCode)
  if (!SYNC_CODE_PATTERN.test(normalizedCode)) {
    return {
      ok: false,
      errorCode: "INVALID_CODE",
      message: "Sync code must be 4-32 alphanumeric characters or hyphens",
    }
  }

  const ws = await ctx.db
    .query("workspaces")
    .withIndex("by_code", (q) => q.eq("code", normalizedCode))
    .unique()

  if (!ws) {
    return {
      ok: false,
      errorCode: "NOT_FOUND",
      message: "Workspace not found",
    }
  }

  if (ws.pinHash !== null) {
    const cleanPin = args.pin?.trim() ?? ""
    if (!cleanPin) {
      return {
        ok: false,
        errorCode: "INVALID_PIN",
        message: "A valid PIN is required for this workspace",
      }
    }
    const valid = await verifyWorkspacePin(normalizedCode, cleanPin, ws.pinHash)
    if (!valid) {
      return {
        ok: false,
        errorCode: "INVALID_PIN",
        message: "Invalid workspace PIN",
      }
    }
  }

  return { ok: true, normalizedCode, ws }
}

export const verifyWorkspaceAuth = mutation({
  args: {
    syncCode: v.string(),
    pin: v.optional(v.string()),
    origin: v.optional(v.string()),
  },
  returns: v.union(
    v.object({ ok: v.literal(true), normalizedCode: v.string() }),
    v.object({
      ok: v.literal(false),
      errorCode: verifyWorkspaceAuthErrorCodeValidator,
      message: v.string(),
    }),
  ),
  handler: async (ctx, args) => {
    if (!isOriginAllowed(args.origin)) {
      return {
        ok: false as const,
        errorCode: "FORBIDDEN_ORIGIN" as const,
        message: "Origin is not allowed for this Convex deployment",
      }
    }

    const normalizedCode = normalizeSyncCode(args.syncCode)
    if (!SYNC_CODE_PATTERN.test(normalizedCode)) {
      return {
        ok: false as const,
        errorCode: "INVALID_CODE" as const,
        message: "Sync code must be 4-32 alphanumeric characters or hyphens",
      }
    }

    const now = Date.now()
    const attemptKey = `auth:${normalizedCode}`
    const attempt = await ctx.db
      .query("workspaceAuthAttempts")
      .withIndex("by_key", (q) => q.eq("key", attemptKey))
      .unique()

    if (attempt && attempt.lockedUntil > now) {
      return {
        ok: false as const,
        errorCode: "RATE_LIMITED" as const,
        message: "Too many authentication attempts. Please try again later.",
      }
    }

    const ws = await ctx.db
      .query("workspaces")
      .withIndex("by_code", (q) => q.eq("code", normalizedCode))
      .unique()

    const cleanPin = args.pin?.trim() ?? ""
    let authenticated = false

    if (ws) {
      if (ws.pinHash === null) {
        authenticated = true
      } else if (cleanPin.length > 0) {
        authenticated = await verifyWorkspacePin(
          normalizedCode,
          cleanPin,
          ws.pinHash,
        )
      }
    }

    if (!authenticated) {
      const windowExpired =
        !attempt || now - attempt.windowStartedAt > AUTH_WINDOW_MS
      const failedCount = windowExpired ? 1 : attempt.failedCount + 1
      const windowStartedAt = windowExpired ? now : attempt.windowStartedAt
      const lockedUntil =
        failedCount > AUTH_FREE_ATTEMPTS
          ? now +
            Math.min(
              AUTH_MAX_LOCKOUT_MS,
              AUTH_BASE_BACKOFF_MS * 2 ** (failedCount - AUTH_FREE_ATTEMPTS - 1),
            )
          : 0

      if (attempt) {
        await ctx.db.patch(attempt._id, {
          failedCount,
          windowStartedAt,
          lockedUntil,
          updatedAt: now,
        })
      } else {
        await ctx.db.insert("workspaceAuthAttempts", {
          key: attemptKey,
          failedCount,
          windowStartedAt,
          lockedUntil,
          updatedAt: now,
        })
      }

      return {
        ok: false as const,
        errorCode: "INVALID_CREDENTIALS" as const,
        message: "Invalid sync code or PIN",
      }
    }

    if (attempt) {
      await ctx.db.delete(attempt._id)
    }

    return { ok: true as const, normalizedCode }
  },
})

export const createWorkspace = mutation({
  args: {
    syncCode: v.string(),
    pin: v.optional(v.string()),
    origin: v.optional(v.string()),
  },
  returns: v.union(
    v.object({ ok: v.literal(true), normalizedCode: v.string() }),
    v.object({
      ok: v.literal(false),
      errorCode: createWorkspaceErrorCodeValidator,
      message: v.string(),
    }),
  ),
  handler: async (ctx, args) => {
    if (!isOriginAllowed(args.origin)) {
      return {
        ok: false as const,
        errorCode: "FORBIDDEN_ORIGIN" as const,
        message: "Origin is not allowed for this Convex deployment",
      }
    }

    const now = Date.now()
    const rateKey = `create:${
      args.origin ? stripTrailingSlashes(args.origin).toLowerCase() : "server"
    }`
    const rateDoc = await ctx.db
      .query("workspaceAuthAttempts")
      .withIndex("by_key", (q) => q.eq("key", rateKey))
      .unique()

    const windowActive =
      rateDoc !== null && now - rateDoc.windowStartedAt < CREATE_WINDOW_MS
    if (windowActive && rateDoc.failedCount >= CREATE_MAX_PER_WINDOW) {
      return {
        ok: false as const,
        errorCode: "RATE_LIMITED" as const,
        message: "Too many workspaces created recently. Please try again later.",
      }
    }

    const normalizedCode = normalizeSyncCode(args.syncCode)
    if (!SYNC_CODE_PATTERN.test(normalizedCode)) {
      return {
        ok: false as const,
        errorCode: "INVALID_CODE" as const,
        message: "Sync code must be 4-32 alphanumeric characters or hyphens",
      }
    }

    const cleanPin = args.pin?.trim() ?? ""
    if (cleanPin.length > 0 && !PIN_PATTERN.test(cleanPin)) {
      return {
        ok: false as const,
        errorCode: "INVALID_PIN" as const,
        message: "PIN must be exactly 4 digits (or left blank for no PIN)",
      }
    }

    const existing = await ctx.db
      .query("workspaces")
      .withIndex("by_code", (q) => q.eq("code", normalizedCode))
      .unique()

    if (existing) {
      return {
        ok: false as const,
        errorCode: "ALREADY_TAKEN" as const,
        message: `Workspace "${normalizedCode}" is already taken`,
      }
    }

    const pinHash =
      cleanPin.length === 4
        ? await hashWorkspacePin(normalizedCode, cleanPin)
        : null

    await ctx.db.insert("workspaces", {
      code: normalizedCode,
      pinHash,
      createdAt: now,
      updatedAt: now,
    })

    if (rateDoc) {
      await ctx.db.patch(rateDoc._id, {
        failedCount: windowActive ? rateDoc.failedCount + 1 : 1,
        windowStartedAt: windowActive ? rateDoc.windowStartedAt : now,
        lockedUntil: 0,
        updatedAt: now,
      })
    } else {
      await ctx.db.insert("workspaceAuthAttempts", {
        key: rateKey,
        failedCount: 1,
        windowStartedAt: now,
        lockedUntil: 0,
        updatedAt: now,
      })
    }

    return { ok: true as const, normalizedCode }
  },
})

export const setWorkspacePin = internalMutation({
  args: {
    syncCode: v.string(),
    pin: v.optional(v.union(v.string(), v.null())),
  },
  returns: v.object({
    normalizedCode: v.string(),
    hasPin: v.boolean(),
  }),
  handler: async (ctx, args) => {
    const normalizedCode = normalizeSyncCode(args.syncCode)
    if (!SYNC_CODE_PATTERN.test(normalizedCode)) {
      throw new ConvexError({
        code: "INVALID_CODE",
        message: "Sync code must be 4-32 alphanumeric characters or hyphens",
      })
    }

    const ws = await ctx.db
      .query("workspaces")
      .withIndex("by_code", (q) => q.eq("code", normalizedCode))
      .unique()

    if (!ws) {
      throw new ConvexError({
        code: "NOT_FOUND",
        message: `Workspace "${normalizedCode}" not found`,
      })
    }

    const cleanPin = typeof args.pin === "string" ? args.pin.trim() : ""
    if (cleanPin.length > 0 && !PIN_PATTERN.test(cleanPin)) {
      throw new ConvexError({
        code: "INVALID_PIN",
        message: "PIN must be exactly 4 digits (or null/blank to clear)",
      })
    }

    const pinHash =
      cleanPin.length === 4
        ? await hashWorkspacePin(normalizedCode, cleanPin)
        : null

    await ctx.db.patch(ws._id, {
      pinHash,
      updatedAt: Date.now(),
    })

    return {
      normalizedCode,
      hasPin: pinHash !== null,
    }
  },
})

export const deleteWorkspace = internalMutation({
  args: {
    syncCode: v.string(),
    batchSize: v.optional(v.number()),
  },
  returns: v.object({
    normalizedCode: v.string(),
    workspaceDeleted: v.boolean(),
    deleted: v.object({
      quizzes: v.number(),
      quizBodies: v.number(),
      folders: v.number(),
      results: v.number(),
      resultBodies: v.number(),
      settings: v.number(),
    }),
    hasMore: v.boolean(),
  }),
  handler: async (ctx, args): Promise<DeleteWorkspaceResult> => {
    const normalizedCode = normalizeSyncCode(args.syncCode)
    if (!SYNC_CODE_PATTERN.test(normalizedCode)) {
      throw new ConvexError({
        code: "INVALID_CODE",
        message: "Sync code must be 4-32 alphanumeric characters or hyphens",
      })
    }

    const batchSize = args.batchSize ?? DEFAULT_DELETE_BATCH_SIZE
    if (
      !Number.isInteger(batchSize) ||
      batchSize < 1 ||
      batchSize > MAX_DELETE_BATCH_SIZE
    ) {
      throw new ConvexError({
        code: "INVALID_BATCH_SIZE",
        message: `batchSize must be an integer between 1 and ${MAX_DELETE_BATCH_SIZE}`,
      })
    }

    const [
      ws,
      authAttempt,
      quizBatch,
      quizBodyBatch,
      folderBatch,
      resultBatch,
      resultBodyBatch,
      settingsBatch,
    ] = await Promise.all([
      ctx.db
        .query("workspaces")
        .withIndex("by_code", (q) => q.eq("code", normalizedCode))
        .unique(),
      ctx.db
        .query("workspaceAuthAttempts")
        .withIndex("by_key", (q) => q.eq("key", `auth:${normalizedCode}`))
        .unique(),
      ctx.db
        .query("razzmatazzQuizzes")
        .withIndex("by_syncCode_isDeleted", (q) =>
          q.eq("syncCode", normalizedCode),
        )
        .take(batchSize + 1),
      ctx.db
        .query("razzmatazzQuizBodies")
        .withIndex("by_syncCode_quizId", (q) =>
          q.eq("syncCode", normalizedCode),
        )
        .take(batchSize + 1),
      ctx.db
        .query("razzmatazzFolders")
        .withIndex("by_syncCode", (q) => q.eq("syncCode", normalizedCode))
        .take(batchSize + 1),
      ctx.db
        .query("razzmatazzResults")
        .withIndex("by_syncCode_playedAt", (q) =>
          q.eq("syncCode", normalizedCode),
        )
        .take(batchSize + 1),
      ctx.db
        .query("razzmatazzResultBodies")
        .withIndex("by_syncCode_resultId", (q) =>
          q.eq("syncCode", normalizedCode),
        )
        .take(batchSize + 1),
      ctx.db
        .query("razzmatazzSettings")
        .withIndex("by_syncCode", (q) => q.eq("syncCode", normalizedCode))
        .take(batchSize + 1),
    ])

    if (
      !ws &&
      quizBatch.length === 0 &&
      quizBodyBatch.length === 0 &&
      folderBatch.length === 0 &&
      resultBatch.length === 0 &&
      resultBodyBatch.length === 0 &&
      settingsBatch.length === 0
    ) {
      throw new ConvexError({
        code: "NOT_FOUND",
        message: `Workspace "${normalizedCode}" not found`,
      })
    }

    const quizzesToDelete = quizBatch.slice(0, batchSize)
    const quizBodiesToDelete = quizBodyBatch.slice(0, batchSize)
    const foldersToDelete = folderBatch.slice(0, batchSize)
    const resultsToDelete = resultBatch.slice(0, batchSize)
    const resultBodiesToDelete = resultBodyBatch.slice(0, batchSize)
    const settingsToDelete = settingsBatch.slice(0, batchSize)

    for (const doc of quizzesToDelete) {
      await ctx.db.delete(doc._id)
    }
    for (const doc of quizBodiesToDelete) {
      await ctx.db.delete(doc._id)
    }
    for (const doc of foldersToDelete) {
      await ctx.db.delete(doc._id)
    }
    for (const doc of resultsToDelete) {
      await ctx.db.delete(doc._id)
    }
    for (const doc of resultBodiesToDelete) {
      await ctx.db.delete(doc._id)
    }
    for (const doc of settingsToDelete) {
      await ctx.db.delete(doc._id)
    }

    const hasMore =
      quizBatch.length > batchSize ||
      quizBodyBatch.length > batchSize ||
      folderBatch.length > batchSize ||
      resultBatch.length > batchSize ||
      resultBodyBatch.length > batchSize ||
      settingsBatch.length > batchSize

    if (hasMore) {
      await ctx.scheduler.runAfter(0, internal.sync.deleteWorkspace, {
        syncCode: normalizedCode,
        batchSize,
      })
      return {
        normalizedCode,
        workspaceDeleted: false,
        deleted: {
          quizzes: quizzesToDelete.length,
          quizBodies: quizBodiesToDelete.length,
          folders: foldersToDelete.length,
          results: resultsToDelete.length,
          resultBodies: resultBodiesToDelete.length,
          settings: settingsToDelete.length,
        },
        hasMore: true,
      }
    }

    if (authAttempt) {
      await ctx.db.delete(authAttempt._id)
    }

    let workspaceDeleted = false
    if (ws) {
      await ctx.db.delete(ws._id)
      workspaceDeleted = true
    }

    return {
      normalizedCode,
      workspaceDeleted,
      deleted: {
        quizzes: quizzesToDelete.length,
        quizBodies: quizBodiesToDelete.length,
        folders: foldersToDelete.length,
        results: resultsToDelete.length,
        resultBodies: resultBodiesToDelete.length,
        settings: settingsToDelete.length,
      },
      hasMore: false,
    }
  },
})

import { v } from "convex/values"
import type { Doc } from "./_generated/dataModel"
import { mutation, type MutationCtx, type QueryCtx } from "./_generated/server"

/**
 * Standalone `convex/sync.ts` starter for self-hosters deploying Razzmatazz on
 * a fresh Convex project (without an existing shared Sync-Code backend).
 *
 * Add the following table definition to `convex/schema.ts`:
 * ```ts
 * workspaces: defineTable({
 *   code: v.string(),
 *   pinHash: v.union(v.string(), v.null()),
 *   createdAt: v.number(),
 *   updatedAt: v.number(),
 * }).index("by_code", ["code"]),
 * ```
 *
 * Configure allowed browser origins in your Convex deployment env:
 *   npx convex env set ALLOWED_ORIGINS "https://*.example.com,http://localhost:3000"
 */

const LOCAL_ORIGIN_PATTERN = /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/i

const SYNC_CODE_PATTERN = /^[A-Z0-9-]{4,32}$/

export type WorkspaceAuthErrorCode =
  "FORBIDDEN_ORIGIN" | "INVALID_CODE" | "NOT_FOUND" | "INVALID_PIN"

const createWorkspaceErrorCodeValidator = v.union(
  v.literal("FORBIDDEN_ORIGIN"),
  v.literal("INVALID_CODE"),
  v.literal("INVALID_PIN"),
  v.literal("ALREADY_TAKEN"),
)

const PIN_PATTERN = /^\d{4}$/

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

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")
}

function originMatchesPattern(origin: string, rawPattern: string): boolean {
  const pattern = stripTrailingSlashes(rawPattern)
  if (!pattern) {
    return false
  }
  if (!pattern.includes("*")) {
    return origin.toLowerCase() === pattern.toLowerCase()
  }
  if (pattern === "*") {
    return true
  }
  const escaped = escapeRegExp(pattern)
    .replace(/:\\\*/gu, ":\\d+")
    .replace(/\\\*/gu, "[^/?#:@]+")
  return new RegExp(`^${escaped}$`, "i").test(origin)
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
    return LOCAL_ORIGIN_PATTERN.test(normalizedOrigin)
  }
  return allowedOrigins.some((pattern) =>
    originMatchesPattern(normalizedOrigin, pattern),
  )
}

function normalizeSyncCode(raw: string): string {
  return raw.trim().toUpperCase()
}

async function hashWorkspacePin(
  normalizedCode: string,
  pin: string,
): Promise<string> {
  const data = new TextEncoder().encode(`${normalizedCode}:${pin}`)
  const digest = await crypto.subtle.digest("SHA-256", data)
  const bytes = new Uint8Array(digest)
  let hex = ""
  for (const byte of bytes) {
    hex += byte.toString(16).padStart(2, "0")
  }
  return hex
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
    if (!args.pin) {
      return {
        ok: false,
        errorCode: "INVALID_PIN",
        message: "A valid PIN is required for this workspace",
      }
    }
    const candidateHash = await hashWorkspacePin(normalizedCode, args.pin)
    if (!timingSafeEqualHex(candidateHash, ws.pinHash)) {
      return {
        ok: false,
        errorCode: "INVALID_PIN",
        message: "Invalid workspace PIN",
      }
    }
  }

  return { ok: true, normalizedCode, ws }
}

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
    const now = Date.now()

    await ctx.db.insert("workspaces", {
      code: normalizedCode,
      pinHash,
      createdAt: now,
      updatedAt: now,
    })

    return { ok: true as const, normalizedCode }
  },
})

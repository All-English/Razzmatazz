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
const DEFAULT_DELETE_BATCH_SIZE = 100
const MAX_DELETE_BATCH_SIZE = 500

type DeleteWorkspaceResult = {
  normalizedCode: string
  workspaceDeleted: boolean
  deleted: {
    quizzes: number
    folders: number
    results: number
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
    const cleanPin = args.pin?.trim() ?? ""
    if (!cleanPin) {
      return {
        ok: false,
        errorCode: "INVALID_PIN",
        message: "A valid PIN is required for this workspace",
      }
    }
    const candidateHash = await hashWorkspacePin(normalizedCode, cleanPin)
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
      folders: v.number(),
      results: v.number(),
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

    const [ws, quizBatch, folderBatch, resultBatch, settingsBatch] =
      await Promise.all([
        ctx.db
          .query("workspaces")
          .withIndex("by_code", (q) => q.eq("code", normalizedCode))
          .unique(),
        ctx.db
          .query("razzmatazzQuizzes")
          .withIndex("by_syncCode_isDeleted", (q) =>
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
          .query("razzmatazzSettings")
          .withIndex("by_syncCode", (q) => q.eq("syncCode", normalizedCode))
          .take(batchSize + 1),
      ])

    if (
      !ws &&
      quizBatch.length === 0 &&
      folderBatch.length === 0 &&
      resultBatch.length === 0 &&
      settingsBatch.length === 0
    ) {
      throw new ConvexError({
        code: "NOT_FOUND",
        message: `Workspace "${normalizedCode}" not found`,
      })
    }

    const quizzesToDelete = quizBatch.slice(0, batchSize)
    const foldersToDelete = folderBatch.slice(0, batchSize)
    const resultsToDelete = resultBatch.slice(0, batchSize)
    const settingsToDelete = settingsBatch.slice(0, batchSize)

    for (const doc of quizzesToDelete) {
      await ctx.db.delete(doc._id)
    }
    for (const doc of foldersToDelete) {
      await ctx.db.delete(doc._id)
    }
    for (const doc of resultsToDelete) {
      await ctx.db.delete(doc._id)
    }
    for (const doc of settingsToDelete) {
      await ctx.db.delete(doc._id)
    }

    const hasMore =
      quizBatch.length > batchSize ||
      folderBatch.length > batchSize ||
      resultBatch.length > batchSize ||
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
          folders: foldersToDelete.length,
          results: resultsToDelete.length,
          settings: settingsToDelete.length,
        },
        hasMore: true,
      }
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
        folders: foldersToDelete.length,
        results: resultsToDelete.length,
        settings: settingsToDelete.length,
      },
      hasMore: false,
    }
  },
})

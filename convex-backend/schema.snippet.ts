import { defineTable } from "convex/server"
import { v } from "convex/values"

/**
 * Drop-in table definitions for Razzmatazz sync storage.
 *
 * Spread these into your `convex/schema.ts`:
 * ```ts
 * import { defineSchema } from "convex/server"
 * import { razzmatazzTables } from "./schema.snippet"
 *
 * export default defineSchema({
 *   // ...your existing tables (including `workspaces`)
 *   ...razzmatazzTables,
 * })
 * ```
 */
export const razzmatazzTables = {
  razzmatazzQuizzes: defineTable({
    syncCode: v.string(),
    quizId: v.string(),
    subject: v.string(),
    subjectLower: v.string(),
    // Legacy inline blob kept optional for zero-downtime migration to razzmatazzQuizBodies.
    questionsJson: v.optional(v.string()),
    questionCount: v.number(),
    hasMismatch: v.boolean(),
    folder: v.string(),
    favorite: v.boolean(),
    updatedAt: v.number(),
    isDeleted: v.boolean(),
    deletedAt: v.union(v.number(), v.null()),
  })
    .index("by_syncCode_isDeleted", ["syncCode", "isDeleted"])
    .index("by_syncCode_quizId", ["syncCode", "quizId"])
    .index("by_syncCode_subjectLower", ["syncCode", "subjectLower"])
    .index("by_syncCode_isDeleted_subjectLower", [
      "syncCode",
      "isDeleted",
      "subjectLower",
    ])
    .index("by_syncCode_folder", ["syncCode", "folder"])
    .index("by_isDeleted_deletedAt", ["isDeleted", "deletedAt"]),

  razzmatazzQuizBodies: defineTable({
    syncCode: v.string(),
    quizId: v.string(),
    questionsJson: v.string(),
    updatedAt: v.number(),
  }).index("by_syncCode_quizId", ["syncCode", "quizId"]),

  razzmatazzFolders: defineTable({
    syncCode: v.string(),
    path: v.string(),
    updatedAt: v.number(),
  })
    .index("by_syncCode", ["syncCode"])
    .index("by_syncCode_path", ["syncCode", "path"]),

  razzmatazzResults: defineTable({
    syncCode: v.string(),
    resultId: v.string(),
    quizId: v.optional(v.string()),
    subject: v.string(),
    date: v.string(),
    playedAt: v.number(),
    mode: v.union(v.literal("versus"), v.literal("practice")),
    playerCount: v.number(),
    // Legacy inline blob kept optional for zero-downtime migration to razzmatazzResultBodies.
    resultJson: v.optional(v.string()),
  })
    .index("by_syncCode_playedAt", ["syncCode", "playedAt"])
    .index("by_syncCode_resultId", ["syncCode", "resultId"]),

  razzmatazzResultBodies: defineTable({
    syncCode: v.string(),
    resultId: v.string(),
    resultJson: v.string(),
    playedAt: v.number(),
  }).index("by_syncCode_resultId", ["syncCode", "resultId"]),

  razzmatazzSettings: defineTable({
    syncCode: v.string(),
    theme: v.optional(
      v.union(v.literal("system"), v.literal("light"), v.literal("dark")),
    ),
    language: v.optional(v.string()),
    showPracticeProgress: v.optional(v.boolean()),
    defaultGameMode: v.optional(
      v.union(v.literal("versus"), v.literal("practice")),
    ),
    aiProvider: v.optional(v.union(v.literal("gemini"), v.literal("chatgpt"))),
    aiModelGemini: v.optional(v.string()),
    aiModelOpenai: v.optional(v.string()),
    updatedAt: v.number(),
  }).index("by_syncCode", ["syncCode"]),
}

import { ConvexError, v } from "convex/values"
import { internal } from "./_generated/api"
import type { Doc } from "./_generated/dataModel"
import type { MutationCtx, QueryCtx } from "./_generated/server"
import { internalMutation, mutation, query } from "./_generated/server"
import { authorizeWorkspace } from "./sync"

const MAX_JSON_BYTES = 900_000
const MAX_ACTIVE_QUIZZES = 500
const MAX_TRASH_QUIZZES = 500
const MAX_FOLDERS = 200
const MAX_RESULTS = 200
const MAX_BATCH_IDS = 500
const MAX_PURGE_BATCH = 100
const DEFAULT_MIGRATE_BATCH = 50
const MAX_MIGRATE_BATCH = 100
const MAX_DERIVATION_STEPS = 20_000
const MAX_QUESTIONS_PER_QUIZ = 200
const MAX_SUBJECT_LEN = 200
const MAX_FOLDER_LEN = 200
const MAX_ID_LEN = 128
const MAX_DATE_LEN = 64
const MAX_SETTING_STR_LEN = 128
const MAX_PLAYER_COUNT = 10_000
const MAX_TITLE_DISAMBIGUATION_ATTEMPTS = 100
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000

const gameModeValidator = v.union(v.literal("versus"), v.literal("practice"))
const themeValidator = v.union(
  v.literal("system"),
  v.literal("light"),
  v.literal("dark"),
)
const aiProviderValidator = v.union(v.literal("gemini"), v.literal("chatgpt"))
const nullableStringValidator = v.union(v.string(), v.null())

const authErrorCodeValidator = v.union(
  v.literal("FORBIDDEN_ORIGIN"),
  v.literal("INVALID_CODE"),
  v.literal("NOT_FOUND"),
  v.literal("INVALID_PIN"),
)

const workspaceAuthArgs = {
  syncCode: v.string(),
  pin: v.optional(v.string()),
  origin: v.optional(v.string()),
}

const quizMetaValidator = v.object({
  id: v.string(),
  subject: v.string(),
  questionCount: v.number(),
  hasMismatch: v.boolean(),
  folder: v.string(),
  favorite: v.boolean(),
  updatedAt: v.number(),
  deletedAt: v.union(v.number(), v.null()),
})

const resultMetaValidator = v.object({
  id: v.string(),
  quizId: v.optional(v.string()),
  subject: v.string(),
  date: v.string(),
  playedAt: v.number(),
  mode: gameModeValidator,
  playerCount: v.number(),
})

const settingsValidator = v.object({
  theme: v.optional(themeValidator),
  language: v.optional(v.string()),
  showPracticeProgress: v.optional(v.boolean()),
  defaultGameMode: v.optional(gameModeValidator),
  aiProvider: v.optional(aiProviderValidator),
  aiModelGemini: v.optional(v.string()),
  aiModelOpenai: v.optional(v.string()),
  updatedAt: v.number(),
})

type AuthInput = {
  syncCode: string
  pin?: string
  origin?: string
}

type MigratePhase = "quizzes" | "results"

type MigrateInlineBodiesResult = {
  phase: MigratePhase
  scanned: number
  migrated: number
  isDone: boolean
  scheduledNext: boolean
}

async function requireAuthorizedWorkspace(
  ctx: QueryCtx | MutationCtx,
  args: AuthInput,
): Promise<string> {
  const auth = await authorizeWorkspace(ctx, {
    syncCode: args.syncCode,
    pin: args.pin,
    origin: args.origin,
  })
  if (!auth.ok) {
    throw new ConvexError({ code: auth.errorCode, message: auth.message })
  }
  return auth.normalizedCode
}

function assertJsonSizeWithinLimit(json: string, fieldName: string): void {
  if (json.length > MAX_JSON_BYTES) {
    throw new ConvexError({
      code: "PAYLOAD_TOO_LARGE",
      message: `${fieldName} exceeds the ${MAX_JSON_BYTES} byte limit`,
    })
  }
  const byteLength = new TextEncoder().encode(json).byteLength
  if (byteLength > MAX_JSON_BYTES) {
    throw new ConvexError({
      code: "PAYLOAD_TOO_LARGE",
      message: `${fieldName} exceeds the ${MAX_JSON_BYTES} byte limit`,
    })
  }
}

function assertBatchWithinLimit(ids: string[]): void {
  if (ids.length > MAX_BATCH_IDS) {
    throw new ConvexError({
      code: "BATCH_TOO_LARGE",
      message: `Batch size exceeds maximum of ${MAX_BATCH_IDS} items`,
    })
  }
}

function dedupeIds(ids: string[]): string[] {
  assertBatchWithinLimit(ids)
  return Array.from(new Set(ids))
}

function validateSubject(raw: string): string {
  const subject = raw.trim()
  if (!subject) {
    throw new ConvexError({
      code: "INVALID_SUBJECT",
      message: "errors:quizz.subjectEmpty",
    })
  }
  if (subject.length > MAX_SUBJECT_LEN) {
    throw new ConvexError({
      code: "INVALID_SUBJECT",
      message: `Subject cannot exceed ${MAX_SUBJECT_LEN} characters`,
    })
  }
  return subject
}

function normalizeFolderPath(raw: string, allowEmpty = false): string {
  const stripped = raw.trim().replace(/^\/+|\/+$/gu, "")
  if (!stripped) {
    if (allowEmpty) {
      return ""
    }
    throw new ConvexError({
      code: "INVALID_FOLDER",
      message: "Folder name cannot be empty",
    })
  }
  if (stripped.length > MAX_FOLDER_LEN) {
    throw new ConvexError({
      code: "INVALID_FOLDER",
      message: `Folder path cannot exceed ${MAX_FOLDER_LEN} characters`,
    })
  }
  if (stripped.includes("//")) {
    throw new ConvexError({
      code: "INVALID_FOLDER",
      message: "Folder path cannot contain empty segments",
    })
  }
  const segments = stripped.split("/")
  for (const segment of segments) {
    const trimmed = segment.trim()
    if (!trimmed || trimmed !== segment || trimmed === "." || trimmed === "..") {
      throw new ConvexError({
        code: "INVALID_FOLDER",
        message: "Folder path contains an invalid segment",
      })
    }
  }
  return stripped
}

function compareSubjects(a: string, b: string): number {
  return a.localeCompare(b, undefined, {
    numeric: true,
    sensitivity: "base",
  })
}

function slugifySubject(subject: string): string {
  const slug = subject
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
  return slug || "quiz"
}

async function generateUniqueQuizId(
  ctx: MutationCtx,
  normalizedCode: string,
  subject: string,
): Promise<string> {
  const prefix = slugifySubject(subject)
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const suffix = crypto.randomUUID().replace(/-/gu, "").slice(0, 12)
    const candidate = `${prefix}-${suffix}`
    const existing = await ctx.db
      .query("razzmatazzQuizzes")
      .withIndex("by_syncCode_quizId", (q) =>
        q.eq("syncCode", normalizedCode).eq("quizId", candidate),
      )
      .unique()
    if (!existing) {
      return candidate
    }
  }
  throw new ConvexError({
    code: "ID_GENERATION_FAILED",
    message: "Failed to generate a unique quiz ID",
  })
}

function parseQuestionsArray(questionsJson: string): unknown[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(questionsJson)
  } catch {
    throw new ConvexError({
      code: "INVALID_JSON",
      message: "questionsJson must be valid JSON",
    })
  }
  if (!Array.isArray(parsed)) {
    throw new ConvexError({
      code: "INVALID_JSON",
      message: "questionsJson must serialize an array of questions",
    })
  }
  if (parsed.length === 0) {
    throw new ConvexError({
      code: "INVALID_QUIZ",
      message: "errors:quizz.noQuestions",
    })
  }
  if (parsed.length > MAX_QUESTIONS_PER_QUIZ) {
    throw new ConvexError({
      code: "TOO_MANY_QUESTIONS",
      message: `Quiz cannot exceed ${MAX_QUESTIONS_PER_QUIZ} questions`,
    })
  }
  for (const item of parsed) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new ConvexError({
        code: "INVALID_QUIZ",
        message: "Each question must be a valid object",
      })
    }
    const prompt = (item as { prompt?: unknown }).prompt
    if (typeof prompt !== "string" || !prompt.trim()) {
      throw new ConvexError({
        code: "INVALID_QUIZ",
        message: "errors:quizz.promptEmpty",
      })
    }
  }
  return parsed
}

function validateResultJson(resultJson: string): void {
  assertJsonSizeWithinLimit(resultJson, "resultJson")
  let parsed: unknown
  try {
    parsed = JSON.parse(resultJson)
  } catch {
    throw new ConvexError({
      code: "INVALID_JSON",
      message: "resultJson must be valid JSON",
    })
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new ConvexError({
      code: "INVALID_JSON",
      message: "resultJson must serialize a JSON object",
    })
  }
}

const isPunctuationOrSymbol = (char: string): boolean =>
  /[\p{P}\p{S}]/u.test(char)

function getChunksPunctuation(chunks: string[]): Set<string> {
  const punctuationRegex = /[\p{P}\p{S}]/gu
  const set = new Set<string>()
  for (const chunk of chunks) {
    const normalized = chunk.replace(/[“”]/g, '"').replace(/[‘’]/g, "'")
    const matches = normalized.match(punctuationRegex)
    if (matches) {
      for (const char of matches) {
        set.add(char.toLowerCase())
      }
    }
  }
  return set
}

function normalizeForComparison(
  str: string,
  allowedPunctuation: Set<string>,
): string {
  const normalizedStr = str.replace(/[“”]/g, '"').replace(/[‘’]/g, "'")
  const lower = normalizedStr.toLowerCase()
  let result = ""
  for (const char of lower) {
    if (/\s/u.test(char)) {
      continue
    }
    if (isPunctuationOrSymbol(char) && !allowedPunctuation.has(char)) {
      continue
    }
    result += char
  }
  return result
}

function isDerivationSuccessful(sentence: string, chunks: string[]): boolean {
  if (
    !sentence.trim() ||
    chunks.length === 0 ||
    chunks.some((chunk) => !chunk.trim())
  ) {
    return false
  }

  const allowedPunctuation = getChunksPunctuation(chunks)
  const target = normalizeForComparison(sentence, allowedPunctuation)
  if (target.length === 0) {
    return false
  }

  const normalizedChunks = chunks.map((chunk) =>
    normalizeForComparison(chunk, allowedPunctuation),
  )
  const totalNormalizedLength = normalizedChunks.reduce(
    (sum, part) => sum + part.length,
    0,
  )
  if (totalNormalizedLength !== target.length) {
    return false
  }

  const used = new Array<boolean>(chunks.length).fill(false)
  const failedStates = new Set<string>()
  let usedCount = 0
  let steps = 0

  function makeStateKey(offset: number): string {
    const remaining: string[] = []
    for (let i = 0; i < normalizedChunks.length; i += 1) {
      if (!used[i]) {
        remaining.push(normalizedChunks[i])
      }
    }
    remaining.sort()
    return `${offset}|${remaining.join("\u0000")}`
  }

  function dfs(offset: number): boolean {
    steps += 1
    if (steps > MAX_DERIVATION_STEPS) {
      return false
    }
    if (usedCount === chunks.length) {
      return offset === target.length
    }
    const stateKey = makeStateKey(offset)
    if (failedStates.has(stateKey)) {
      return false
    }
    const seenAtDepth = new Set<string>()
    for (let i = 0; i < chunks.length; i += 1) {
      if (used[i]) {
        continue
      }
      const normChunk = normalizedChunks[i]
      if (seenAtDepth.has(normChunk)) {
        continue
      }
      seenAtDepth.add(normChunk)
      if (!target.startsWith(normChunk, offset)) {
        continue
      }
      used[i] = true
      usedCount += 1
      if (dfs(offset + normChunk.length)) {
        return true
      }
      usedCount -= 1
      used[i] = false
      if (steps > MAX_DERIVATION_STEPS) {
        return false
      }
    }
    failedStates.add(stateKey)
    return false
  }

  return dfs(0)
}

function computeHasMismatch(questions: unknown[]): boolean {
  return questions.some((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      return true
    }
    const q = item as {
      type?: unknown
      correctSentence?: unknown
      scrambledChunks?: unknown
    }
    if (q.type === "single" || q.type === "multi") {
      return false
    }
    if (q.type !== undefined && q.type !== "sentence") {
      return true
    }
    if (
      typeof q.correctSentence !== "string" ||
      !Array.isArray(q.scrambledChunks)
    ) {
      return true
    }
    const sentence = q.correctSentence.trim()
    if (!sentence || q.scrambledChunks.length === 0) {
      return true
    }
    const chunks = q.scrambledChunks.filter(
      (chunk): chunk is string =>
        typeof chunk === "string" && chunk.trim().length > 0,
    )
    if (chunks.length !== q.scrambledChunks.length) {
      return true
    }
    return !isDerivationSuccessful(q.correctSentence, chunks)
  })
}

async function readQuizQuestionsJson(
  ctx: QueryCtx | MutationCtx,
  normalizedCode: string,
  quizDoc: Doc<"razzmatazzQuizzes">,
): Promise<string> {
  const body = await ctx.db
    .query("razzmatazzQuizBodies")
    .withIndex("by_syncCode_quizId", (q) =>
      q.eq("syncCode", normalizedCode).eq("quizId", quizDoc.quizId),
    )
    .unique()
  if (body) {
    return body.questionsJson
  }
  return quizDoc.questionsJson ?? "[]"
}

async function upsertQuizBody(
  ctx: MutationCtx,
  normalizedCode: string,
  quizId: string,
  questionsJson: string,
  updatedAt: number,
): Promise<void> {
  const existing = await ctx.db
    .query("razzmatazzQuizBodies")
    .withIndex("by_syncCode_quizId", (q) =>
      q.eq("syncCode", normalizedCode).eq("quizId", quizId),
    )
    .unique()
  if (existing) {
    await ctx.db.patch(existing._id, { questionsJson, updatedAt })
  } else {
    await ctx.db.insert("razzmatazzQuizBodies", {
      syncCode: normalizedCode,
      quizId,
      questionsJson,
      updatedAt,
    })
  }
}

async function deleteQuizBody(
  ctx: MutationCtx,
  normalizedCode: string,
  quizId: string,
): Promise<void> {
  const body = await ctx.db
    .query("razzmatazzQuizBodies")
    .withIndex("by_syncCode_quizId", (q) =>
      q.eq("syncCode", normalizedCode).eq("quizId", quizId),
    )
    .unique()
  if (body) {
    await ctx.db.delete(body._id)
  }
}

async function readResultJson(
  ctx: QueryCtx | MutationCtx,
  normalizedCode: string,
  resultDoc: Doc<"razzmatazzResults">,
): Promise<string> {
  const body = await ctx.db
    .query("razzmatazzResultBodies")
    .withIndex("by_syncCode_resultId", (q) =>
      q.eq("syncCode", normalizedCode).eq("resultId", resultDoc.resultId),
    )
    .unique()
  if (body) {
    return body.resultJson
  }
  return resultDoc.resultJson ?? "{}"
}

async function upsertResultBody(
  ctx: MutationCtx,
  normalizedCode: string,
  resultId: string,
  resultJson: string,
  playedAt: number,
): Promise<void> {
  const existing = await ctx.db
    .query("razzmatazzResultBodies")
    .withIndex("by_syncCode_resultId", (q) =>
      q.eq("syncCode", normalizedCode).eq("resultId", resultId),
    )
    .unique()
  if (existing) {
    await ctx.db.patch(existing._id, { resultJson, playedAt })
  } else {
    await ctx.db.insert("razzmatazzResultBodies", {
      syncCode: normalizedCode,
      resultId,
      resultJson,
      playedAt,
    })
  }
}

async function deleteResultBody(
  ctx: MutationCtx,
  normalizedCode: string,
  resultId: string,
): Promise<void> {
  const body = await ctx.db
    .query("razzmatazzResultBodies")
    .withIndex("by_syncCode_resultId", (q) =>
      q.eq("syncCode", normalizedCode).eq("resultId", resultId),
    )
    .unique()
  if (body) {
    await ctx.db.delete(body._id)
  }
}

async function hasActiveTitleConflict(
  ctx: QueryCtx | MutationCtx,
  normalizedCode: string,
  subjectLower: string,
  excludeQuizId?: string,
): Promise<boolean> {
  const matches = await ctx.db
    .query("razzmatazzQuizzes")
    .withIndex("by_syncCode_isDeleted_subjectLower", (q) =>
      q
        .eq("syncCode", normalizedCode)
        .eq("isDeleted", false)
        .eq("subjectLower", subjectLower),
    )
    .take(10)
  return matches.some((doc) => doc.quizId !== excludeQuizId)
}

async function hasAnyTitleConflict(
  ctx: QueryCtx | MutationCtx,
  normalizedCode: string,
  subjectLower: string,
): Promise<boolean> {
  const existing = await ctx.db
    .query("razzmatazzQuizzes")
    .withIndex("by_syncCode_subjectLower", (q) =>
      q.eq("syncCode", normalizedCode).eq("subjectLower", subjectLower),
    )
    .first()
  return existing !== null
}

function matchesFolderOrChild(path: string, target: string): boolean {
  return path === target || path.startsWith(`${target}/`)
}

function normalizeOptionalStringSetting(
  value: string | null | undefined,
  fieldName: string,
): { provided: false } | { provided: true; value: string | undefined } {
  if (value === undefined) {
    return { provided: false }
  }
  if (value === null) {
    return { provided: true, value: undefined }
  }
  const trimmed = value.trim()
  if (trimmed.length > MAX_SETTING_STR_LEN) {
    throw new ConvexError({
      code: "INVALID_SETTING",
      message: `${fieldName} cannot exceed ${MAX_SETTING_STR_LEN} characters`,
    })
  }
  return { provided: true, value: trimmed.length > 0 ? trimmed : undefined }
}

export const verifyWorkspace = query({
  args: workspaceAuthArgs,
  returns: v.union(
    v.object({ ok: v.literal(true), normalizedCode: v.string() }),
    v.object({
      ok: v.literal(false),
      errorCode: authErrorCodeValidator,
      message: v.string(),
    }),
  ),
  handler: async (ctx, args) => {
    const auth = await authorizeWorkspace(ctx, {
      syncCode: args.syncCode,
      pin: args.pin,
      origin: args.origin,
    })
    if (!auth.ok) {
      return {
        ok: false as const,
        errorCode: auth.errorCode,
        message: auth.message,
      }
    }
    return {
      ok: true as const,
      normalizedCode: auth.normalizedCode,
    }
  },
})

export const getDashboard = query({
  args: workspaceAuthArgs,
  returns: v.object({
    quizz: v.array(quizMetaValidator),
    trash: v.array(quizMetaValidator),
    folders: v.array(v.string()),
    results: v.array(resultMetaValidator),
    settings: v.union(settingsValidator, v.null()),
  }),
  handler: async (ctx, args) => {
    const normalizedCode = await requireAuthorizedWorkspace(ctx, args)

    const [activeDocs, trashDocs, folderDocs, resultDocs, settingsDoc] =
      await Promise.all([
        ctx.db
          .query("razzmatazzQuizzes")
          .withIndex("by_syncCode_isDeleted", (q) =>
            q.eq("syncCode", normalizedCode).eq("isDeleted", false),
          )
          .take(MAX_ACTIVE_QUIZZES),
        ctx.db
          .query("razzmatazzQuizzes")
          .withIndex("by_syncCode_isDeleted", (q) =>
            q.eq("syncCode", normalizedCode).eq("isDeleted", true),
          )
          .take(MAX_TRASH_QUIZZES),
        ctx.db
          .query("razzmatazzFolders")
          .withIndex("by_syncCode", (q) => q.eq("syncCode", normalizedCode))
          .take(MAX_FOLDERS),
        ctx.db
          .query("razzmatazzResults")
          .withIndex("by_syncCode_playedAt", (q) =>
            q.eq("syncCode", normalizedCode),
          )
          .order("desc")
          .take(MAX_RESULTS),
        ctx.db
          .query("razzmatazzSettings")
          .withIndex("by_syncCode", (q) => q.eq("syncCode", normalizedCode))
          .unique(),
      ])

    const quizz = activeDocs
      .map((doc) => ({
        id: doc.quizId,
        subject: doc.subject,
        questionCount: doc.questionCount,
        hasMismatch: doc.hasMismatch,
        folder: doc.folder,
        favorite: doc.favorite,
        updatedAt: doc.updatedAt,
        deletedAt: doc.deletedAt,
      }))
      .sort((a, b) => compareSubjects(a.subject, b.subject))

    const trash = trashDocs
      .map((doc) => ({
        id: doc.quizId,
        subject: doc.subject,
        questionCount: doc.questionCount,
        hasMismatch: doc.hasMismatch,
        folder: doc.folder,
        favorite: doc.favorite,
        updatedAt: doc.updatedAt,
        deletedAt: doc.deletedAt,
      }))
      .sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0))

    const folders = folderDocs
      .map((doc) => doc.path)
      .sort((a, b) => compareSubjects(a, b))

    const results = resultDocs.map((doc) => ({
      id: doc.resultId,
      ...(doc.quizId !== undefined ? { quizId: doc.quizId } : {}),
      subject: doc.subject,
      date: doc.date,
      playedAt: doc.playedAt,
      mode: doc.mode,
      playerCount: doc.playerCount,
    }))

    const settings = settingsDoc
      ? {
          ...(settingsDoc.theme !== undefined
            ? { theme: settingsDoc.theme }
            : {}),
          ...(settingsDoc.language !== undefined
            ? { language: settingsDoc.language }
            : {}),
          ...(settingsDoc.showPracticeProgress !== undefined
            ? { showPracticeProgress: settingsDoc.showPracticeProgress }
            : {}),
          ...(settingsDoc.defaultGameMode !== undefined
            ? { defaultGameMode: settingsDoc.defaultGameMode }
            : {}),
          ...(settingsDoc.aiProvider !== undefined
            ? { aiProvider: settingsDoc.aiProvider }
            : {}),
          ...(settingsDoc.aiModelGemini !== undefined
            ? { aiModelGemini: settingsDoc.aiModelGemini }
            : {}),
          ...(settingsDoc.aiModelOpenai !== undefined
            ? { aiModelOpenai: settingsDoc.aiModelOpenai }
            : {}),
          updatedAt: settingsDoc.updatedAt,
        }
      : null

    return { quizz, trash, folders, results, settings }
  },
})

export const listQuizzes = query({
  args: workspaceAuthArgs,
  returns: v.array(quizMetaValidator),
  handler: async (ctx, args) => {
    const normalizedCode = await requireAuthorizedWorkspace(ctx, args)
    const activeDocs = await ctx.db
      .query("razzmatazzQuizzes")
      .withIndex("by_syncCode_isDeleted", (q) =>
        q.eq("syncCode", normalizedCode).eq("isDeleted", false),
      )
      .take(MAX_ACTIVE_QUIZZES)

    return activeDocs
      .map((doc) => ({
        id: doc.quizId,
        subject: doc.subject,
        questionCount: doc.questionCount,
        hasMismatch: doc.hasMismatch,
        folder: doc.folder,
        favorite: doc.favorite,
        updatedAt: doc.updatedAt,
        deletedAt: doc.deletedAt,
      }))
      .sort((a, b) => compareSubjects(a.subject, b.subject))
  },
})

export const listTrash = query({
  args: workspaceAuthArgs,
  returns: v.array(quizMetaValidator),
  handler: async (ctx, args) => {
    const normalizedCode = await requireAuthorizedWorkspace(ctx, args)
    const trashDocs = await ctx.db
      .query("razzmatazzQuizzes")
      .withIndex("by_syncCode_isDeleted", (q) =>
        q.eq("syncCode", normalizedCode).eq("isDeleted", true),
      )
      .take(MAX_TRASH_QUIZZES)

    return trashDocs
      .map((doc) => ({
        id: doc.quizId,
        subject: doc.subject,
        questionCount: doc.questionCount,
        hasMismatch: doc.hasMismatch,
        folder: doc.folder,
        favorite: doc.favorite,
        updatedAt: doc.updatedAt,
        deletedAt: doc.deletedAt,
      }))
      .sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0))
  },
})

export const listFolders = query({
  args: workspaceAuthArgs,
  returns: v.array(v.string()),
  handler: async (ctx, args) => {
    const normalizedCode = await requireAuthorizedWorkspace(ctx, args)
    const folderDocs = await ctx.db
      .query("razzmatazzFolders")
      .withIndex("by_syncCode", (q) => q.eq("syncCode", normalizedCode))
      .take(MAX_FOLDERS)

    return folderDocs
      .map((doc) => doc.path)
      .sort((a, b) => compareSubjects(a, b))
  },
})

export const listResults = query({
  args: workspaceAuthArgs,
  returns: v.array(resultMetaValidator),
  handler: async (ctx, args) => {
    const normalizedCode = await requireAuthorizedWorkspace(ctx, args)
    const resultDocs = await ctx.db
      .query("razzmatazzResults")
      .withIndex("by_syncCode_playedAt", (q) =>
        q.eq("syncCode", normalizedCode),
      )
      .order("desc")
      .take(MAX_RESULTS)

    return resultDocs.map((doc) => ({
      id: doc.resultId,
      ...(doc.quizId !== undefined ? { quizId: doc.quizId } : {}),
      subject: doc.subject,
      date: doc.date,
      playedAt: doc.playedAt,
      mode: doc.mode,
      playerCount: doc.playerCount,
    }))
  },
})

export const getSettings = query({
  args: workspaceAuthArgs,
  returns: v.union(settingsValidator, v.null()),
  handler: async (ctx, args) => {
    const normalizedCode = await requireAuthorizedWorkspace(ctx, args)
    const settingsDoc = await ctx.db
      .query("razzmatazzSettings")
      .withIndex("by_syncCode", (q) => q.eq("syncCode", normalizedCode))
      .unique()

    return settingsDoc
      ? {
          ...(settingsDoc.theme !== undefined
            ? { theme: settingsDoc.theme }
            : {}),
          ...(settingsDoc.language !== undefined
            ? { language: settingsDoc.language }
            : {}),
          ...(settingsDoc.showPracticeProgress !== undefined
            ? { showPracticeProgress: settingsDoc.showPracticeProgress }
            : {}),
          ...(settingsDoc.defaultGameMode !== undefined
            ? { defaultGameMode: settingsDoc.defaultGameMode }
            : {}),
          ...(settingsDoc.aiProvider !== undefined
            ? { aiProvider: settingsDoc.aiProvider }
            : {}),
          ...(settingsDoc.aiModelGemini !== undefined
            ? { aiModelGemini: settingsDoc.aiModelGemini }
            : {}),
          ...(settingsDoc.aiModelOpenai !== undefined
            ? { aiModelOpenai: settingsDoc.aiModelOpenai }
            : {}),
          updatedAt: settingsDoc.updatedAt,
        }
      : null
  },
})

export const getQuiz = query({
  args: {
    ...workspaceAuthArgs,
    id: v.string(),
    includeDeleted: v.optional(v.boolean()),
  },
  returns: v.union(
    v.object({
      id: v.string(),
      subject: v.string(),
      questionsJson: v.string(),
      folder: v.string(),
      favorite: v.boolean(),
      updatedAt: v.number(),
    }),
    v.null(),
  ),
  handler: async (ctx, args) => {
    const normalizedCode = await requireAuthorizedWorkspace(ctx, args)
    const doc = await ctx.db
      .query("razzmatazzQuizzes")
      .withIndex("by_syncCode_quizId", (q) =>
        q.eq("syncCode", normalizedCode).eq("quizId", args.id),
      )
      .unique()

    if (!doc || (doc.isDeleted && !args.includeDeleted)) {
      return null
    }
    const questionsJson = await readQuizQuestionsJson(ctx, normalizedCode, doc)
    return {
      id: doc.quizId,
      subject: doc.subject,
      questionsJson,
      folder: doc.folder,
      favorite: doc.favorite,
      updatedAt: doc.updatedAt,
    }
  },
})

export const getResult = query({
  args: { ...workspaceAuthArgs, id: v.string() },
  returns: v.union(v.object({ resultJson: v.string() }), v.null()),
  handler: async (ctx, args) => {
    const normalizedCode = await requireAuthorizedWorkspace(ctx, args)
    const doc = await ctx.db
      .query("razzmatazzResults")
      .withIndex("by_syncCode_resultId", (q) =>
        q.eq("syncCode", normalizedCode).eq("resultId", args.id),
      )
      .unique()

    if (!doc) {
      return null
    }
    const resultJson = await readResultJson(ctx, normalizedCode, doc)
    return { resultJson }
  },
})

export const createQuiz = mutation({
  args: {
    ...workspaceAuthArgs,
    subject: v.string(),
    questionsJson: v.string(),
    questionCount: v.optional(v.number()),
    hasMismatch: v.optional(v.boolean()),
    folder: v.optional(v.string()),
    favorite: v.optional(v.boolean()),
  },
  returns: v.object({ id: v.string() }),
  handler: async (ctx, args) => {
    const normalizedCode = await requireAuthorizedWorkspace(ctx, args)
    const subject = validateSubject(args.subject)
    const folder =
      args.folder !== undefined ? normalizeFolderPath(args.folder, true) : ""

    assertJsonSizeWithinLimit(args.questionsJson, "questionsJson")
    const questions = parseQuestionsArray(args.questionsJson)

    const subjectLower = subject.toLowerCase()
    if (await hasActiveTitleConflict(ctx, normalizedCode, subjectLower)) {
      throw new ConvexError({
        code: "DUPLICATE_TITLE",
        message: "errors:quizz.duplicateTitle",
      })
    }

    const id = await generateUniqueQuizId(ctx, normalizedCode, subject)
    const now = Date.now()
    await ctx.db.insert("razzmatazzQuizzes", {
      syncCode: normalizedCode,
      quizId: id,
      subject,
      subjectLower,
      questionCount: questions.length,
      hasMismatch: computeHasMismatch(questions),
      folder,
      favorite: args.favorite ?? false,
      updatedAt: now,
      isDeleted: false,
      deletedAt: null,
    })
    await upsertQuizBody(ctx, normalizedCode, id, args.questionsJson, now)

    return { id }
  },
})

export const updateQuiz = mutation({
  args: {
    ...workspaceAuthArgs,
    id: v.string(),
    subject: v.string(),
    questionsJson: v.string(),
    questionCount: v.optional(v.number()),
    hasMismatch: v.optional(v.boolean()),
    folder: v.optional(v.string()),
    favorite: v.optional(v.boolean()),
  },
  returns: v.object({ id: v.string() }),
  handler: async (ctx, args) => {
    const normalizedCode = await requireAuthorizedWorkspace(ctx, args)
    const subject = validateSubject(args.subject)
    const folder =
      args.folder !== undefined
        ? normalizeFolderPath(args.folder, true)
        : undefined

    assertJsonSizeWithinLimit(args.questionsJson, "questionsJson")
    const questions = parseQuestionsArray(args.questionsJson)

    const existing = await ctx.db
      .query("razzmatazzQuizzes")
      .withIndex("by_syncCode_quizId", (q) =>
        q.eq("syncCode", normalizedCode).eq("quizId", args.id),
      )
      .unique()

    if (!existing || existing.isDeleted) {
      throw new ConvexError({
        code: "NOT_FOUND",
        message: `Quiz "${args.id}" not found`,
      })
    }

    const subjectLower = subject.toLowerCase()
    if (
      await hasActiveTitleConflict(ctx, normalizedCode, subjectLower, args.id)
    ) {
      throw new ConvexError({
        code: "DUPLICATE_TITLE",
        message: "errors:quizz.duplicateTitle",
      })
    }

    const now = Date.now()
    await ctx.db.patch(existing._id, {
      subject,
      subjectLower,
      questionsJson: undefined,
      questionCount: questions.length,
      hasMismatch: computeHasMismatch(questions),
      ...(folder !== undefined ? { folder } : {}),
      ...(args.favorite !== undefined ? { favorite: args.favorite } : {}),
      updatedAt: now,
    })
    await upsertQuizBody(ctx, normalizedCode, args.id, args.questionsJson, now)

    return { id: args.id }
  },
})

export const moveQuizzes = mutation({
  args: {
    ...workspaceAuthArgs,
    ids: v.array(v.string()),
    folder: v.string(),
  },
  returns: v.object({ updatedCount: v.number() }),
  handler: async (ctx, args) => {
    const normalizedCode = await requireAuthorizedWorkspace(ctx, args)
    const ids = dedupeIds(args.ids)
    const folder = normalizeFolderPath(args.folder, true)
    const now = Date.now()
    const docs = await Promise.all(
      ids.map((quizId) =>
        ctx.db
          .query("razzmatazzQuizzes")
          .withIndex("by_syncCode_quizId", (q) =>
            q.eq("syncCode", normalizedCode).eq("quizId", quizId),
          )
          .unique(),
      ),
    )
    const targets = docs.filter(
      (doc): doc is NonNullable<typeof doc> => doc !== null && !doc.isDeleted,
    )

    await Promise.all(
      targets.map((doc) => ctx.db.patch(doc._id, { folder, updatedAt: now })),
    )

    return { updatedCount: targets.length }
  },
})

export const toggleFavorite = mutation({
  args: {
    ...workspaceAuthArgs,
    ids: v.array(v.string()),
  },
  returns: v.object({ updatedCount: v.number() }),
  handler: async (ctx, args) => {
    const normalizedCode = await requireAuthorizedWorkspace(ctx, args)
    const ids = dedupeIds(args.ids)
    const now = Date.now()

    const docs = await Promise.all(
      ids.map((quizId) =>
        ctx.db
          .query("razzmatazzQuizzes")
          .withIndex("by_syncCode_quizId", (q) =>
            q.eq("syncCode", normalizedCode).eq("quizId", quizId),
          )
          .unique(),
      ),
    )
    const targets = docs.filter(
      (doc): doc is NonNullable<typeof doc> => doc !== null && !doc.isDeleted,
    )

    await Promise.all(
      targets.map((doc) =>
        ctx.db.patch(doc._id, { favorite: !doc.favorite, updatedAt: now }),
      ),
    )

    return { updatedCount: targets.length }
  },
})

export const softDeleteQuizzes = mutation({
  args: {
    ...workspaceAuthArgs,
    ids: v.array(v.string()),
  },
  returns: v.object({ updatedCount: v.number() }),
  handler: async (ctx, args) => {
    const normalizedCode = await requireAuthorizedWorkspace(ctx, args)
    const ids = dedupeIds(args.ids)
    const now = Date.now()

    const docs = await Promise.all(
      ids.map((quizId) =>
        ctx.db
          .query("razzmatazzQuizzes")
          .withIndex("by_syncCode_quizId", (q) =>
            q.eq("syncCode", normalizedCode).eq("quizId", quizId),
          )
          .unique(),
      ),
    )
    const targets = docs.filter(
      (doc): doc is NonNullable<typeof doc> => doc !== null && !doc.isDeleted,
    )

    await Promise.all(
      targets.map((doc) =>
        ctx.db.patch(doc._id, {
          isDeleted: true,
          deletedAt: now,
          updatedAt: now,
        }),
      ),
    )

    return { updatedCount: targets.length }
  },
})

export const restoreQuizzes = mutation({
  args: {
    ...workspaceAuthArgs,
    ids: v.array(v.string()),
  },
  returns: v.object({ updatedCount: v.number() }),
  handler: async (ctx, args) => {
    const normalizedCode = await requireAuthorizedWorkspace(ctx, args)
    const ids = dedupeIds(args.ids)
    const now = Date.now()

    const [activeDocs, docs] = await Promise.all([
      ctx.db
        .query("razzmatazzQuizzes")
        .withIndex("by_syncCode_isDeleted", (q) =>
          q.eq("syncCode", normalizedCode).eq("isDeleted", false),
        )
        .take(MAX_ACTIVE_QUIZZES),
      Promise.all(
        ids.map((quizId) =>
          ctx.db
            .query("razzmatazzQuizzes")
            .withIndex("by_syncCode_quizId", (q) =>
              q.eq("syncCode", normalizedCode).eq("quizId", quizId),
            )
            .unique(),
        ),
      ),
    ])

    const activeTitles = new Set<string>(
      activeDocs.map((doc) => doc.subjectLower),
    )
    const patches: Array<Promise<void>> = []

    for (const doc of docs) {
      if (!doc || !doc.isDeleted) {
        continue
      }

      let restoredSubject = doc.subject
      let restoredSubjectLower = doc.subjectLower
      if (activeTitles.has(restoredSubjectLower)) {
        const baseSubject = doc.subject.trim() || "Untitled"
        let resolved: string | null = null
        for (
          let attempt = 1;
          attempt <= MAX_TITLE_DISAMBIGUATION_ATTEMPTS;
          attempt += 1
        ) {
          const suffix = attempt === 1 ? " (Restored)" : ` (Restored ${attempt})`
          const candidate = `${baseSubject.slice(0, MAX_SUBJECT_LEN - suffix.length)}${suffix}`
          if (!activeTitles.has(candidate.toLowerCase())) {
            resolved = candidate
            break
          }
        }
        if (resolved === null) {
          const fallbackSuffix = ` (${crypto.randomUUID().slice(0, 6)})`
          resolved = `${baseSubject.slice(0, MAX_SUBJECT_LEN - fallbackSuffix.length)}${fallbackSuffix}`
        }
        restoredSubject = resolved
        restoredSubjectLower = resolved.toLowerCase()
      }

      activeTitles.add(restoredSubjectLower)
      patches.push(
        ctx.db.patch(doc._id, {
          isDeleted: false,
          deletedAt: null,
          subject: restoredSubject,
          subjectLower: restoredSubjectLower,
          updatedAt: now,
        }),
      )
    }

    await Promise.all(patches)

    return { updatedCount: patches.length }
  },
})

export const permanentDeleteQuizzes = mutation({
  args: {
    ...workspaceAuthArgs,
    ids: v.array(v.string()),
  },
  returns: v.object({ deletedCount: v.number() }),
  handler: async (ctx, args) => {
    const normalizedCode = await requireAuthorizedWorkspace(ctx, args)
    const ids = dedupeIds(args.ids)

    const docs = await Promise.all(
      ids.map((quizId) =>
        ctx.db
          .query("razzmatazzQuizzes")
          .withIndex("by_syncCode_quizId", (q) =>
            q.eq("syncCode", normalizedCode).eq("quizId", quizId),
          )
          .unique(),
      ),
    )
    const targets = docs.filter(
      (doc): doc is NonNullable<typeof doc> => doc !== null,
    )

    await Promise.all(
      targets.map(async (doc) => {
        await deleteQuizBody(ctx, normalizedCode, doc.quizId)
        await ctx.db.delete(doc._id)
      }),
    )

    return { deletedCount: targets.length }
  },
})

export const duplicateQuiz = mutation({
  args: {
    ...workspaceAuthArgs,
    id: v.string(),
  },
  returns: v.object({ id: v.string() }),
  handler: async (ctx, args) => {
    const normalizedCode = await requireAuthorizedWorkspace(ctx, args)
    const source = await ctx.db
      .query("razzmatazzQuizzes")
      .withIndex("by_syncCode_quizId", (q) =>
        q.eq("syncCode", normalizedCode).eq("quizId", args.id),
      )
      .unique()

    if (!source || source.isDeleted) {
      throw new ConvexError({
        code: "NOT_FOUND",
        message: `Quiz "${args.id}" not found`,
      })
    }

    const sourceQuestionsJson = await readQuizQuestionsJson(
      ctx,
      normalizedCode,
      source,
    )
    const baseSubject = source.subject.trim() || "Untitled"
    const prefix = "Copy of "
    let candidate = `${prefix}${baseSubject}`.slice(0, MAX_SUBJECT_LEN)
    let foundAvailable = !(await hasAnyTitleConflict(
      ctx,
      normalizedCode,
      candidate.toLowerCase(),
    ))

    for (
      let count = 1;
      !foundAvailable && count <= MAX_TITLE_DISAMBIGUATION_ATTEMPTS;
      count += 1
    ) {
      const suffix = ` (${count})`
      candidate = `${prefix}${baseSubject.slice(0, Math.max(1, MAX_SUBJECT_LEN - prefix.length - suffix.length))}${suffix}`
      foundAvailable = !(await hasAnyTitleConflict(
        ctx,
        normalizedCode,
        candidate.toLowerCase(),
      ))
    }

    if (!foundAvailable) {
      const suffix = ` (${crypto.randomUUID().slice(0, 6)})`
      candidate = `${prefix}${baseSubject.slice(0, Math.max(1, MAX_SUBJECT_LEN - prefix.length - suffix.length))}${suffix}`
    }

    const newId = await generateUniqueQuizId(ctx, normalizedCode, candidate)
    const now = Date.now()
    await ctx.db.insert("razzmatazzQuizzes", {
      syncCode: normalizedCode,
      quizId: newId,
      subject: candidate,
      subjectLower: candidate.toLowerCase(),
      questionCount: source.questionCount,
      hasMismatch: source.hasMismatch,
      folder: source.folder,
      favorite: source.favorite,
      updatedAt: now,
      isDeleted: false,
      deletedAt: null,
    })
    await upsertQuizBody(ctx, normalizedCode, newId, sourceQuestionsJson, now)

    return { id: newId }
  },
})

export const combineQuizzes = mutation({
  args: {
    ...workspaceAuthArgs,
    ids: v.array(v.string()),
    subject: v.string(),
    folder: v.optional(v.string()),
  },
  returns: v.object({ id: v.string() }),
  handler: async (ctx, args) => {
    const normalizedCode = await requireAuthorizedWorkspace(ctx, args)
    const ids = dedupeIds(args.ids)
    const subject = validateSubject(args.subject)

    const subjectLower = subject.toLowerCase()
    if (await hasActiveTitleConflict(ctx, normalizedCode, subjectLower)) {
      throw new ConvexError({
        code: "DUPLICATE_TITLE",
        message: "errors:quizz.duplicateTitle",
      })
    }

    const rawDocs = await Promise.all(
      ids.map((quizId) =>
        ctx.db
          .query("razzmatazzQuizzes")
          .withIndex("by_syncCode_quizId", (q) =>
            q.eq("syncCode", normalizedCode).eq("quizId", quizId),
          )
          .unique(),
      ),
    )
    const sourceDocs = rawDocs.filter(
      (doc): doc is NonNullable<typeof doc> => doc !== null && !doc.isDeleted,
    )

    if (sourceDocs.length === 0) {
      throw new ConvexError({
        code: "NOT_FOUND",
        message: "No matching quizzes found to combine",
      })
    }

    const totalExpectedQuestions = sourceDocs.reduce(
      (sum, doc) => sum + doc.questionCount,
      0,
    )
    if (totalExpectedQuestions > MAX_QUESTIONS_PER_QUIZ) {
      throw new ConvexError({
        code: "TOO_MANY_QUESTIONS",
        message: `Combined quiz cannot exceed ${MAX_QUESTIONS_PER_QUIZ} questions`,
      })
    }

    const rawBodies = await Promise.all(
      sourceDocs.map((doc) => readQuizQuestionsJson(ctx, normalizedCode, doc)),
    )
    const combinedQuestions: unknown[] = []
    const sourceFolders = sourceDocs.map((doc) => doc.folder)

    for (const rawQuestionsJson of rawBodies) {
      combinedQuestions.push(...parseQuestionsArray(rawQuestionsJson))
    }
    if (combinedQuestions.length === 0) {
      throw new ConvexError({
        code: "INVALID_QUIZ",
        message: "errors:quizz.noQuestions",
      })
    }
    if (combinedQuestions.length > MAX_QUESTIONS_PER_QUIZ) {
      throw new ConvexError({
        code: "TOO_MANY_QUESTIONS",
        message: `Combined quiz cannot exceed ${MAX_QUESTIONS_PER_QUIZ} questions`,
      })
    }

    const questionsJson = JSON.stringify(combinedQuestions)
    assertJsonSizeWithinLimit(questionsJson, "questionsJson")

    let targetFolder =
      args.folder !== undefined ? normalizeFolderPath(args.folder, true) : ""
    if (args.folder === undefined) {
      const firstFolder = sourceFolders[0]
      if (sourceFolders.every((folder) => folder === firstFolder)) {
        targetFolder = firstFolder
      }
    }

    const newId = await generateUniqueQuizId(ctx, normalizedCode, subject)
    const now = Date.now()
    await ctx.db.insert("razzmatazzQuizzes", {
      syncCode: normalizedCode,
      quizId: newId,
      subject,
      subjectLower,
      questionCount: combinedQuestions.length,
      hasMismatch: computeHasMismatch(combinedQuestions),
      folder: targetFolder,
      favorite: false,
      updatedAt: now,
      isDeleted: false,
      deletedAt: null,
    })
    await upsertQuizBody(ctx, normalizedCode, newId, questionsJson, now)

    return { id: newId }
  },
})

export const createFolder = mutation({
  args: {
    ...workspaceAuthArgs,
    name: v.string(),
  },
  returns: v.object({ created: v.boolean(), path: v.string() }),
  handler: async (ctx, args) => {
    const normalizedCode = await requireAuthorizedWorkspace(ctx, args)
    const path = normalizeFolderPath(args.name)

    const existing = await ctx.db
      .query("razzmatazzFolders")
      .withIndex("by_syncCode_path", (q) =>
        q.eq("syncCode", normalizedCode).eq("path", path),
      )
      .unique()

    if (existing) {
      return { created: false, path }
    }

    await ctx.db.insert("razzmatazzFolders", {
      syncCode: normalizedCode,
      path,
      updatedAt: Date.now(),
    })

    return { created: true, path }
  },
})

export const renameFolder = mutation({
  args: {
    ...workspaceAuthArgs,
    oldName: v.string(),
    newName: v.string(),
  },
  returns: v.object({
    renamedFolders: v.number(),
    updatedQuizzes: v.number(),
  }),
  handler: async (ctx, args) => {
    const normalizedCode = await requireAuthorizedWorkspace(ctx, args)
    const oldName = normalizeFolderPath(args.oldName)
    const newName = normalizeFolderPath(args.newName)

    if (oldName === newName) {
      return { renamedFolders: 0, updatedQuizzes: 0 }
    }
    if (matchesFolderOrChild(newName, oldName)) {
      throw new ConvexError({
        code: "INVALID_FOLDER",
        message: "Cannot rename a folder into itself or a subfolder",
      })
    }

    const now = Date.now()
    const folderDocs = await ctx.db
      .query("razzmatazzFolders")
      .withIndex("by_syncCode", (q) => q.eq("syncCode", normalizedCode))
      .take(MAX_FOLDERS)

    const existingPaths = new Set(folderDocs.map((doc) => doc.path))
    let renamedFolders = 0

    for (const doc of folderDocs) {
      if (!matchesFolderOrChild(doc.path, oldName)) {
        continue
      }
      const nextPath =
        doc.path === oldName
          ? newName
          : `${newName}${doc.path.slice(oldName.length)}`
      if (nextPath.length > MAX_FOLDER_LEN) {
        throw new ConvexError({
          code: "INVALID_FOLDER",
          message: `Renamed folder path cannot exceed ${MAX_FOLDER_LEN} characters`,
        })
      }
      existingPaths.delete(doc.path)
      if (existingPaths.has(nextPath)) {
        await ctx.db.delete(doc._id)
      } else {
        await ctx.db.patch(doc._id, { path: nextPath, updatedAt: now })
        existingPaths.add(nextPath)
      }
      renamedFolders += 1
    }

    const folderPrefixEnd = `${oldName}\uffff`
    const candidateQuizzes = await ctx.db
      .query("razzmatazzQuizzes")
      .withIndex("by_syncCode_folder", (q) =>
        q
          .eq("syncCode", normalizedCode)
          .gte("folder", oldName)
          .lte("folder", folderPrefixEnd),
      )
      .take(MAX_ACTIVE_QUIZZES + MAX_TRASH_QUIZZES)

    let updatedQuizzes = 0
    for (const doc of candidateQuizzes) {
      if (!matchesFolderOrChild(doc.folder, oldName)) {
        continue
      }
      const nextFolder =
        doc.folder === oldName
          ? newName
          : `${newName}${doc.folder.slice(oldName.length)}`
      await ctx.db.patch(doc._id, { folder: nextFolder, updatedAt: now })
      updatedQuizzes += 1
    }

    return { renamedFolders, updatedQuizzes }
  },
})

export const deleteFolder = mutation({
  args: {
    ...workspaceAuthArgs,
    name: v.string(),
  },
  returns: v.object({
    deletedFolders: v.number(),
    trashedQuizzes: v.number(),
  }),
  handler: async (ctx, args) => {
    const normalizedCode = await requireAuthorizedWorkspace(ctx, args)
    const name = normalizeFolderPath(args.name)

    const now = Date.now()
    const folderDocs = await ctx.db
      .query("razzmatazzFolders")
      .withIndex("by_syncCode", (q) => q.eq("syncCode", normalizedCode))
      .take(MAX_FOLDERS)

    let deletedFolders = 0
    for (const doc of folderDocs) {
      if (!matchesFolderOrChild(doc.path, name)) {
        continue
      }
      await ctx.db.delete(doc._id)
      deletedFolders += 1
    }

    const folderPrefixEnd = `${name}\uffff`
    const candidateQuizzes = await ctx.db
      .query("razzmatazzQuizzes")
      .withIndex("by_syncCode_folder", (q) =>
        q
          .eq("syncCode", normalizedCode)
          .gte("folder", name)
          .lte("folder", folderPrefixEnd),
      )
      .take(MAX_ACTIVE_QUIZZES + MAX_TRASH_QUIZZES)

    let trashedQuizzes = 0
    for (const doc of candidateQuizzes) {
      if (!matchesFolderOrChild(doc.folder, name)) {
        continue
      }
      if (!doc.isDeleted) {
        await ctx.db.patch(doc._id, {
          isDeleted: true,
          deletedAt: now,
          folder: "",
          updatedAt: now,
        })
        trashedQuizzes += 1
      } else {
        await ctx.db.patch(doc._id, { folder: "", updatedAt: now })
      }
    }

    return { deletedFolders, trashedQuizzes }
  },
})

export const saveResult = mutation({
  args: {
    ...workspaceAuthArgs,
    id: v.string(),
    quizId: v.optional(v.string()),
    subject: v.string(),
    date: v.string(),
    playedAt: v.number(),
    mode: gameModeValidator,
    playerCount: v.number(),
    resultJson: v.string(),
  },
  returns: v.object({ id: v.string() }),
  handler: async (ctx, args) => {
    const normalizedCode = await requireAuthorizedWorkspace(ctx, args)
    const id = args.id.trim()
    if (!id || id.length > MAX_ID_LEN) {
      throw new ConvexError({
        code: "INVALID_RESULT",
        message: `Result id must be 1-${MAX_ID_LEN} characters`,
      })
    }
    const subject = validateSubject(args.subject)
    const date = args.date.trim()
    if (!date || date.length > MAX_DATE_LEN) {
      throw new ConvexError({
        code: "INVALID_RESULT",
        message: `Result date must be 1-${MAX_DATE_LEN} characters`,
      })
    }
    if (args.quizId !== undefined && args.quizId.length > MAX_ID_LEN) {
      throw new ConvexError({
        code: "INVALID_RESULT",
        message: `quizId cannot exceed ${MAX_ID_LEN} characters`,
      })
    }
    if (
      !Number.isInteger(args.playerCount) ||
      args.playerCount < 0 ||
      args.playerCount > MAX_PLAYER_COUNT
    ) {
      throw new ConvexError({
        code: "INVALID_RESULT",
        message: `playerCount must be an integer between 0 and ${MAX_PLAYER_COUNT}`,
      })
    }
    if (!Number.isFinite(args.playedAt) || args.playedAt < 0) {
      throw new ConvexError({
        code: "INVALID_RESULT",
        message: "playedAt must be a non-negative finite number",
      })
    }
    validateResultJson(args.resultJson)

    const existing = await ctx.db
      .query("razzmatazzResults")
      .withIndex("by_syncCode_resultId", (q) =>
        q.eq("syncCode", normalizedCode).eq("resultId", id),
      )
      .unique()

    const payload = {
      ...(args.quizId !== undefined ? { quizId: args.quizId } : {}),
      subject,
      date,
      playedAt: args.playedAt,
      mode: args.mode,
      playerCount: args.playerCount,
    }

    if (existing) {
      await ctx.db.patch(existing._id, {
        ...payload,
        resultJson: undefined,
      })
    } else {
      await ctx.db.insert("razzmatazzResults", {
        syncCode: normalizedCode,
        resultId: id,
        ...payload,
      })
    }
    await upsertResultBody(
      ctx,
      normalizedCode,
      id,
      args.resultJson,
      args.playedAt,
    )

    const resultRows = await ctx.db
      .query("razzmatazzResults")
      .withIndex("by_syncCode_playedAt", (q) =>
        q.eq("syncCode", normalizedCode),
      )
      .order("desc")
      .take(MAX_RESULTS + 50)

    if (resultRows.length > MAX_RESULTS) {
      const overflow = resultRows.slice(MAX_RESULTS)
      await Promise.all(
        overflow.map(async (row) => {
          await deleteResultBody(ctx, normalizedCode, row.resultId)
          await ctx.db.delete(row._id)
        }),
      )
    }

    return { id }
  },
})

export const deleteResult = mutation({
  args: {
    ...workspaceAuthArgs,
    id: v.string(),
  },
  returns: v.object({ deleted: v.boolean() }),
  handler: async (ctx, args) => {
    const normalizedCode = await requireAuthorizedWorkspace(ctx, args)
    const existing = await ctx.db
      .query("razzmatazzResults")
      .withIndex("by_syncCode_resultId", (q) =>
        q.eq("syncCode", normalizedCode).eq("resultId", args.id),
      )
      .unique()

    if (!existing) {
      return { deleted: false }
    }
    await deleteResultBody(ctx, normalizedCode, existing.resultId)
    await ctx.db.delete(existing._id)
    return { deleted: true }
  },
})

export const updateSettings = mutation({
  args: {
    ...workspaceAuthArgs,
    theme: v.optional(themeValidator),
    language: v.optional(nullableStringValidator),
    showPracticeProgress: v.optional(v.boolean()),
    defaultGameMode: v.optional(gameModeValidator),
    aiProvider: v.optional(aiProviderValidator),
    aiModelGemini: v.optional(nullableStringValidator),
    aiModelOpenai: v.optional(nullableStringValidator),
  },
  returns: settingsValidator,
  handler: async (ctx, args) => {
    const normalizedCode = await requireAuthorizedWorkspace(ctx, args)
    const existing = await ctx.db
      .query("razzmatazzSettings")
      .withIndex("by_syncCode", (q) => q.eq("syncCode", normalizedCode))
      .unique()

    const languageUpdate = normalizeOptionalStringSetting(
      args.language,
      "language",
    )
    const aiModelGeminiUpdate = normalizeOptionalStringSetting(
      args.aiModelGemini,
      "aiModelGemini",
    )
    const aiModelOpenaiUpdate = normalizeOptionalStringSetting(
      args.aiModelOpenai,
      "aiModelOpenai",
    )
    const now = Date.now()

    if (existing) {
      await ctx.db.patch(existing._id, {
        ...(args.theme !== undefined ? { theme: args.theme } : {}),
        ...(languageUpdate.provided ? { language: languageUpdate.value } : {}),
        ...(args.showPracticeProgress !== undefined
          ? { showPracticeProgress: args.showPracticeProgress }
          : {}),
        ...(args.defaultGameMode !== undefined
          ? { defaultGameMode: args.defaultGameMode }
          : {}),
        ...(args.aiProvider !== undefined
          ? { aiProvider: args.aiProvider }
          : {}),
        ...(aiModelGeminiUpdate.provided
          ? { aiModelGemini: aiModelGeminiUpdate.value }
          : {}),
        ...(aiModelOpenaiUpdate.provided
          ? { aiModelOpenai: aiModelOpenaiUpdate.value }
          : {}),
        updatedAt: now,
      })

      const theme = args.theme !== undefined ? args.theme : existing.theme
      const language = languageUpdate.provided
        ? languageUpdate.value
        : existing.language
      const showPracticeProgress =
        args.showPracticeProgress !== undefined
          ? args.showPracticeProgress
          : existing.showPracticeProgress
      const defaultGameMode =
        args.defaultGameMode !== undefined
          ? args.defaultGameMode
          : existing.defaultGameMode
      const aiProvider =
        args.aiProvider !== undefined ? args.aiProvider : existing.aiProvider
      const aiModelGemini = aiModelGeminiUpdate.provided
        ? aiModelGeminiUpdate.value
        : existing.aiModelGemini
      const aiModelOpenai = aiModelOpenaiUpdate.provided
        ? aiModelOpenaiUpdate.value
        : existing.aiModelOpenai

      return {
        ...(theme !== undefined ? { theme } : {}),
        ...(language !== undefined ? { language } : {}),
        ...(showPracticeProgress !== undefined ? { showPracticeProgress } : {}),
        ...(defaultGameMode !== undefined ? { defaultGameMode } : {}),
        ...(aiProvider !== undefined ? { aiProvider } : {}),
        ...(aiModelGemini !== undefined ? { aiModelGemini } : {}),
        ...(aiModelOpenai !== undefined ? { aiModelOpenai } : {}),
        updatedAt: now,
      }
    }

    const insertedSettings = {
      ...(args.theme !== undefined ? { theme: args.theme } : {}),
      ...(languageUpdate.provided && languageUpdate.value !== undefined
        ? { language: languageUpdate.value }
        : {}),
      ...(args.showPracticeProgress !== undefined
        ? { showPracticeProgress: args.showPracticeProgress }
        : {}),
      ...(args.defaultGameMode !== undefined
        ? { defaultGameMode: args.defaultGameMode }
        : {}),
      ...(args.aiProvider !== undefined ? { aiProvider: args.aiProvider } : {}),
      ...(aiModelGeminiUpdate.provided &&
      aiModelGeminiUpdate.value !== undefined
        ? { aiModelGemini: aiModelGeminiUpdate.value }
        : {}),
      ...(aiModelOpenaiUpdate.provided &&
      aiModelOpenaiUpdate.value !== undefined
        ? { aiModelOpenai: aiModelOpenaiUpdate.value }
        : {}),
      updatedAt: now,
    }

    await ctx.db.insert("razzmatazzSettings", {
      syncCode: normalizedCode,
      ...insertedSettings,
    })

    return insertedSettings
  },
})

export const purgeExpiredTrash = internalMutation({
  args: {},
  returns: v.object({ deletedCount: v.number() }),
  handler: async (ctx): Promise<{ deletedCount: number }> => {
    const cutoff = Date.now() - THIRTY_DAYS_MS
    // Guard with gte("deletedAt", 0) because null sorts before numbers in Convex.
    const expired = await ctx.db
      .query("razzmatazzQuizzes")
      .withIndex("by_isDeleted_deletedAt", (q) =>
        q.eq("isDeleted", true).gte("deletedAt", 0).lt("deletedAt", cutoff),
      )
      .take(MAX_PURGE_BATCH)

    for (const doc of expired) {
      await deleteQuizBody(ctx, doc.syncCode, doc.quizId)
      await ctx.db.delete(doc._id)
    }

    if (expired.length === MAX_PURGE_BATCH) {
      await ctx.scheduler.runAfter(
        0,
        internal.razzmatazz.purgeExpiredTrash,
        {},
      )
    }

    return { deletedCount: expired.length }
  },
})

export const migrateInlineBodies = internalMutation({
  args: {
    phase: v.optional(v.union(v.literal("quizzes"), v.literal("results"))),
    cursor: v.optional(v.union(v.string(), v.null())),
    batchSize: v.optional(v.number()),
  },
  returns: v.object({
    phase: v.union(v.literal("quizzes"), v.literal("results")),
    scanned: v.number(),
    migrated: v.number(),
    isDone: v.boolean(),
    scheduledNext: v.boolean(),
  }),
  handler: async (ctx, args): Promise<MigrateInlineBodiesResult> => {
    const phase: MigratePhase = args.phase ?? "quizzes"
    const cursor = args.cursor ?? null
    const batchSize = args.batchSize ?? DEFAULT_MIGRATE_BATCH

    if (
      !Number.isInteger(batchSize) ||
      batchSize < 1 ||
      batchSize > MAX_MIGRATE_BATCH
    ) {
      throw new ConvexError({
        code: "INVALID_BATCH_SIZE",
        message: `batchSize must be an integer between 1 and ${MAX_MIGRATE_BATCH}`,
      })
    }

    let migrated = 0

    if (phase === "quizzes") {
      const page = await ctx.db
        .query("razzmatazzQuizzes")
        .paginate({ cursor, numItems: batchSize })

      for (const doc of page.page) {
        if (doc.questionsJson === undefined) {
          continue
        }
        const existingBody = await ctx.db
          .query("razzmatazzQuizBodies")
          .withIndex("by_syncCode_quizId", (q) =>
            q.eq("syncCode", doc.syncCode).eq("quizId", doc.quizId),
          )
          .unique()
        if (!existingBody) {
          await ctx.db.insert("razzmatazzQuizBodies", {
            syncCode: doc.syncCode,
            quizId: doc.quizId,
            questionsJson: doc.questionsJson,
            updatedAt: doc.updatedAt,
          })
        }
        await ctx.db.patch(doc._id, { questionsJson: undefined })
        migrated += 1
      }

      if (!page.isDone) {
        await ctx.scheduler.runAfter(
          0,
          internal.razzmatazz.migrateInlineBodies,
          {
            phase: "quizzes",
            cursor: page.continueCursor,
            batchSize,
          },
        )
        return {
          phase: "quizzes",
          scanned: page.page.length,
          migrated,
          isDone: false,
          scheduledNext: true,
        }
      }

      await ctx.scheduler.runAfter(0, internal.razzmatazz.migrateInlineBodies, {
        phase: "results",
        cursor: null,
        batchSize,
      })
      return {
        phase: "quizzes",
        scanned: page.page.length,
        migrated,
        isDone: false,
        scheduledNext: true,
      }
    }

    const page = await ctx.db
      .query("razzmatazzResults")
      .paginate({ cursor, numItems: batchSize })

    for (const doc of page.page) {
      if (doc.resultJson === undefined) {
        continue
      }
      const existingBody = await ctx.db
        .query("razzmatazzResultBodies")
        .withIndex("by_syncCode_resultId", (q) =>
          q.eq("syncCode", doc.syncCode).eq("resultId", doc.resultId),
        )
        .unique()
      if (!existingBody) {
        await ctx.db.insert("razzmatazzResultBodies", {
          syncCode: doc.syncCode,
          resultId: doc.resultId,
          resultJson: doc.resultJson,
          playedAt: doc.playedAt,
        })
      }
      await ctx.db.patch(doc._id, { resultJson: undefined })
      migrated += 1
    }

    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.razzmatazz.migrateInlineBodies, {
        phase: "results",
        cursor: page.continueCursor,
        batchSize,
      })
      return {
        phase: "results",
        scanned: page.page.length,
        migrated,
        isDone: false,
        scheduledNext: true,
      }
    }

    return {
      phase: "results",
      scanned: page.page.length,
      migrated,
      isDone: true,
      scheduledNext: false,
    }
  },
})

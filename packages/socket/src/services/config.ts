import { EXAMPLE_QUIZZ, QUESTION_TYPES } from "@razzia/common/constants"
import type {
  GameResult,
  GameResultMeta,
  Question,
  QuizzMeta,
  QuizzWithId,
  SentenceQuestion,
} from "@razzia/common/types/game"
import {
  deriveCorrectChunks,
  isValidChunksOrder,
} from "@razzia/common/utils/chunks"
import { hasSentenceMismatch } from "@razzia/common/utils/questions"
import { quizzValidator } from "@razzia/common/validators/quizz"
import { normalizeFilename } from "@razzia/socket/utils/game"
import crypto from "crypto"
import fs from "fs"
import { dirname, resolve } from "path"

interface GameConfig {
  managerPassword: string
}

const MAX_NEW_FILE_ATTEMPTS = 10
const SAFE_ID_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/
const FORBIDDEN_IDS = new Set(["__proto__", "constructor", "prototype"])

const getPath = (targetPath = "") => {
  const inContainerPath = process.env.CONFIG_PATH

  return inContainerPath
    ? resolve(inContainerPath, targetPath)
    : resolve(process.cwd(), "../../config", targetPath)
}

const atomicWriteFileSync = (
  filePath: string,
  content: string,
  options?: { exclusive?: boolean },
): void => {
  const dir = dirname(filePath)

  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true })
  }

  if (options?.exclusive) {
    fs.writeFileSync(filePath, content, { flag: "wx", encoding: "utf-8" })

    return
  }

  const tempPath = `${filePath}.${process.pid}.${crypto.randomBytes(6).toString("hex")}.tmp`

  try {
    fs.writeFileSync(tempPath, content, "utf-8")
    fs.renameSync(tempPath, filePath)
  } catch (error) {
    try {
      if (fs.existsSync(tempPath)) {
        fs.unlinkSync(tempPath)
      }
    } catch {
      // Ignore temporary file cleanup error
    }

    throw error
  }
}

const backupCorruptFile = (filePath: string): void => {
  try {
    if (fs.existsSync(filePath)) {
      const backupPath = `${filePath}.corrupt.${Date.now()}`
      fs.copyFileSync(filePath, backupPath)
    }
  } catch (backupError) {
    console.error(`Failed to back up corrupt file "${filePath}":`, backupError)
  }
}

const isNodeErrorWithCode = (error: unknown, code: string): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  (error as { code?: unknown }).code === code

const writeNewQuizzFile = (subject: string, data: unknown): string => {
  const serialized = JSON.stringify(data, null, 2)

  for (let attempt = 0; attempt < MAX_NEW_FILE_ATTEMPTS; attempt += 1) {
    const id = normalizeFilename(subject)
    const filePath = getPath(`quizz/${id}.json`)

    try {
      atomicWriteFileSync(filePath, serialized, { exclusive: true })

      return id
    } catch (error) {
      if (isNodeErrorWithCode(error, "EEXIST")) {
        continue
      }

      throw error
    }
  }

  throw new Error("Failed to allocate unique quiz filename")
}

export const assertSafeId = (id: string): void => {
  if (
    typeof id !== "string" ||
    !SAFE_ID_REGEX.test(id) ||
    FORBIDDEN_IDS.has(id)
  ) {
    throw new Error("Invalid ID: Path traversal attempt detected")
  }
}

export interface QuizzMetaEntry {
  folder?: string
  favorite?: boolean
  deletedAt?: string | null
}

export type QuizzMetaStore = Record<string, QuizzMetaEntry>

const createEmptyMetaStore = (): QuizzMetaStore =>
  Object.create(null) as QuizzMetaStore

const normalizeFolderName = (name: string): string =>
  name
    .trim()
    .replace(/^\/+|\/+$/gu, "")
    .replace(/\/{2,}/gu, "/")

const validateFolderPath = (name: string): string => {
  const normalized = normalizeFolderName(name)

  if (normalized.length === 0 || normalized.split("/").includes("..")) {
    throw new Error("errors:invalidRequest")
  }

  return normalized
}

export const initConfig = () => {
  const isConfigFolderExists = fs.existsSync(getPath())

  if (!isConfigFolderExists) {
    fs.mkdirSync(getPath(), { recursive: true })
  }

  const isGameConfigExists = fs.existsSync(getPath("game.json"))

  if (!isGameConfigExists) {
    atomicWriteFileSync(
      getPath("game.json"),
      JSON.stringify(
        {
          managerPassword: "PASSWORD",
        },
        null,
        2,
      ),
    )
  }

  const isQuizzExists = fs.existsSync(getPath("quizz"))

  if (!isQuizzExists) {
    fs.mkdirSync(getPath("quizz"), { recursive: true })

    atomicWriteFileSync(
      getPath("quizz/example.json"),
      JSON.stringify(EXAMPLE_QUIZZ, null, 2),
    )
  }

  const isQuizzMetaExists = fs.existsSync(getPath("quizz-meta.json"))

  if (!isQuizzMetaExists) {
    atomicWriteFileSync(getPath("quizz-meta.json"), JSON.stringify({}, null, 2))
  }

  const isFoldersExists = fs.existsSync(getPath("folders.json"))

  if (!isFoldersExists) {
    atomicWriteFileSync(
      getPath("folders.json"),
      JSON.stringify({ folders: [] }, null, 2),
    )
  }
}

export const getGameConfig = (): GameConfig => {
  const isExists = fs.existsSync(getPath("game.json"))

  let fileConfig: Partial<GameConfig> = {}

  if (isExists) {
    try {
      const config = fs.readFileSync(getPath("game.json"), "utf-8")
      fileConfig = JSON.parse(config) as GameConfig
    } catch (error) {
      console.error("Failed to read/parse game config:", error)
      throw new Error("Game config file is corrupted")
    }
  }

  const managerPassword =
    process.env.MANAGER_PASSWORD ?? fileConfig.managerPassword ?? "PASSWORD"

  return {
    managerPassword,
  }
}

export const getQuizzMetaStore = (): QuizzMetaStore => {
  const filePath = getPath("quizz-meta.json")

  if (!fs.existsSync(filePath)) {
    return createEmptyMetaStore()
  }

  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(filePath, "utf-8"))

    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      backupCorruptFile(filePath)

      return createEmptyMetaStore()
    }

    const store = Object.assign(
      createEmptyMetaStore(),
      parsed as QuizzMetaStore,
    )

    for (const forbidden of FORBIDDEN_IDS) {
      Reflect.deleteProperty(store, forbidden)
    }

    return store
  } catch (error) {
    console.error("Failed to parse quizz-meta.json:", error)
    backupCorruptFile(filePath)

    return createEmptyMetaStore()
  }
}

export const saveQuizzMetaStore = (store: QuizzMetaStore): void => {
  try {
    atomicWriteFileSync(
      getPath("quizz-meta.json"),
      JSON.stringify(store, null, 2),
    )
  } catch (error) {
    console.error("Failed to save quizz-meta.json:", error)
    throw error
  }
}

export const getQuizzMeta = () => {
  const store = getQuizzMetaStore()

  return getQuizz(false).map(({ id, subject, questions }) => {
    const hasMismatch = questions.some(hasSentenceMismatch)

    const filePath = getPath(`quizz/${id}.json`)
    let lastModified = ""

    try {
      lastModified = fs.statSync(filePath).mtime.toISOString()
    } catch {
      lastModified = new Date().toISOString()
    }

    const entry = Object.hasOwn(store, id) ? store[id] : undefined

    return {
      id,
      subject,
      hasMismatch,
      questionCount: questions.length,
      lastModified,
      folder: entry?.folder ?? "",
      favorite: entry?.favorite ?? false,
      deletedAt: entry?.deletedAt ?? undefined,
    }
  })
}

const healQuizz = (
  parsed: { questions?: Array<Partial<Question>> },
  filePath: string,
  identifier: string,
): boolean => {
  const questionsBefore = parsed.questions
    ? JSON.stringify(parsed.questions)
    : ""

  if (parsed.questions && Array.isArray(parsed.questions)) {
    parsed.questions = parsed.questions.map((q) => {
      if (q.type && q.type !== QUESTION_TYPES.SENTENCE) {
        return q
      }

      const sentenceQuestion = q as Partial<SentenceQuestion>

      if (
        sentenceQuestion.correctSentence &&
        sentenceQuestion.scrambledChunks &&
        (!sentenceQuestion.correctChunks ||
          !isValidChunksOrder(
            sentenceQuestion.correctSentence,
            sentenceQuestion.correctChunks,
          ) ||
          sentenceQuestion.correctChunks.length !==
            sentenceQuestion.scrambledChunks.length)
      ) {
        const healed = deriveCorrectChunks(
          sentenceQuestion.correctSentence,
          sentenceQuestion.scrambledChunks,
        )

        if (healed.length > 0) {
          return { ...sentenceQuestion, correctChunks: healed }
        }
      }

      return q
    })
  }

  const modified = parsed.questions
    ? JSON.stringify(parsed.questions) !== questionsBefore
    : false

  if (modified) {
    atomicWriteFileSync(filePath, JSON.stringify(parsed, null, 2))
    console.info(
      `Auto-healed invalid correctChunks in quizz config "${identifier}"`,
    )
  }

  return modified
}

export const getQuizzById = (id: string) => {
  assertSafeId(id)
  const filePath = getPath(`quizz/${id}.json`)

  if (!fs.existsSync(filePath)) {
    throw new Error(`Quizz "${id}" not found`)
  }

  const data = fs.readFileSync(filePath, "utf-8")
  const parsed = JSON.parse(data) as { questions?: Array<Partial<Question>> }

  healQuizz(parsed, filePath, `${id}.json`)

  const result = quizzValidator.safeParse(parsed)

  if (!result.success) {
    throw new Error(`Invalid quizz "${id}"`)
  }

  return { id, ...result.data }
}

export const getQuizz = (includeDeleted = false) => {
  const isExists = fs.existsSync(getPath("quizz"))

  if (!isExists) {
    return []
  }

  try {
    const files = fs
      .readdirSync(getPath("quizz"))
      .filter((file) => file.endsWith(".json"))

    const metaStore = getQuizzMetaStore()

    const quizz: QuizzWithId[] = files.flatMap((file) => {
      const id = file.slice(0, -5)

      if (
        !includeDeleted &&
        Object.hasOwn(metaStore, id) &&
        Boolean(metaStore[id].deletedAt)
      ) {
        return []
      }

      try {
        const filePath = getPath(`quizz/${file}`)
        const data = fs.readFileSync(filePath, "utf-8")
        const parsed = JSON.parse(data) as {
          questions?: Array<Partial<Question>>
        }

        healQuizz(parsed, filePath, file)

        const result = quizzValidator.safeParse(parsed)

        if (!result.success) {
          console.warn(`Invalid quizz config "${file}":`, result.error.issues)

          return []
        }

        return [{ id, ...result.data }]
      } catch (error) {
        console.warn(`Failed to read/parse quizz config "${file}":`, error)

        return []
      }
    })

    return quizz.sort((a, b) =>
      a.subject.localeCompare(b.subject, undefined, {
        numeric: true,
        sensitivity: "base",
      }),
    )
  } catch (error) {
    console.error("Failed to read quizz config:", error)

    return []
  }
}

export const updateQuizz = (id: string, data: unknown): { id: string } => {
  assertSafeId(id)
  const result = quizzValidator.safeParse(data)

  if (!result.success) {
    throw new Error(result.error.issues[0].message)
  }

  // Check for duplicate title (excluding itself)
  const existing = getQuizz()
  const isDuplicate = existing.some(
    (q) =>
      q.id !== id &&
      q.subject.toLowerCase().trim() ===
        result.data.subject.toLowerCase().trim(),
  )

  if (isDuplicate) {
    throw new Error("errors:quizz.duplicateTitle")
  }

  const oldPath = getPath(`quizz/${id}.json`)

  if (!fs.existsSync(oldPath)) {
    throw new Error(`Quizz "${id}" not found`)
  }

  atomicWriteFileSync(oldPath, JSON.stringify(result.data, null, 2))

  return { id }
}

export const deleteQuizz = (id: string): void => {
  assertSafeId(id)
  const filePath = getPath(`quizz/${id}.json`)

  if (!fs.existsSync(filePath)) {
    throw new Error(`Quizz "${id}" not found`)
  }

  fs.unlinkSync(filePath)

  const store = getQuizzMetaStore()

  if (Object.hasOwn(store, id)) {
    Reflect.deleteProperty(store, id)
    saveQuizzMetaStore(store)
  }
}

export const saveResult = (data: GameResult): void => {
  try {
    assertSafeId(data.id)
    const resultsPath = getPath("results")

    if (!fs.existsSync(resultsPath)) {
      fs.mkdirSync(resultsPath, { recursive: true })
    }

    atomicWriteFileSync(
      getPath(`results/${data.id}.json`),
      JSON.stringify(data, null, 2),
    )

    console.log(`Saved result for "${data.subject}"`)
  } catch (error) {
    console.error("Failed to save result:", error)
  }
}

export const getResultsMeta = (): GameResultMeta[] => {
  const resultsPath = getPath("results")

  if (!fs.existsSync(resultsPath)) {
    return []
  }

  const readMeta = (file: string): GameResultMeta | null => {
    try {
      const data = fs.readFileSync(getPath(`results/${file}`), "utf-8")
      const result = JSON.parse(data) as GameResult

      return {
        id: result.id,
        subject: result.subject,
        date: result.date,
        playerCount: result.players.length,
        mode: result.mode ?? "versus",
      }
    } catch {
      return null
    }
  }

  try {
    return fs
      .readdirSync(resultsPath)
      .filter((file) => file.endsWith(".json"))
      .map(readMeta)
      .filter((meta): meta is GameResultMeta => meta !== null)
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
  } catch {
    return []
  }
}

export const getResultById = (id: string): GameResult => {
  assertSafeId(id)
  const filePath = getPath(`results/${id}.json`)

  if (!fs.existsSync(filePath)) {
    throw new Error(`Result "${id}" not found`)
  }

  return JSON.parse(fs.readFileSync(filePath, "utf-8")) as GameResult
}

export const deleteResult = (id: string): void => {
  assertSafeId(id)
  const filePath = getPath(`results/${id}.json`)

  if (!fs.existsSync(filePath)) {
    throw new Error(`Result "${id}" not found`)
  }

  fs.unlinkSync(filePath)
}

export const saveQuizz = (data: unknown): { id: string } => {
  const result = quizzValidator.safeParse(data)

  if (!result.success) {
    throw new Error(result.error.issues[0].message)
  }

  // Check for duplicate title
  const existing = getQuizz()
  const isDuplicate = existing.some(
    (q) =>
      q.subject.toLowerCase().trim() ===
      result.data.subject.toLowerCase().trim(),
  )

  if (isDuplicate) {
    throw new Error("errors:quizz.duplicateTitle")
  }

  const id = writeNewQuizzFile(result.data.subject, result.data)

  // Extract folder from raw data if present
  let folder = ""

  if (
    data &&
    typeof data === "object" &&
    "folder" in data &&
    typeof data.folder === "string"
  ) {
    ;({ folder } = data)
  }

  // Initialize metadata in store
  const store = getQuizzMetaStore()
  store[id] = { folder, favorite: false, deletedAt: null }
  saveQuizzMetaStore(store)

  return { id }
}

export const getTrashMeta = (): QuizzMeta[] => {
  const store = getQuizzMetaStore()
  const deletedIds = Object.keys(store).filter((id) =>
    Boolean(store[id].deletedAt),
  )

  return deletedIds
    .map((id): QuizzMeta | null => {
      try {
        assertSafeId(id)
        const filePath = getPath(`quizz/${id}.json`)

        if (!fs.existsSync(filePath)) {
          return null
        }

        const data = fs.readFileSync(filePath, "utf-8")
        const parsed = JSON.parse(data) as {
          subject?: string
          questions?: unknown[]
        }
        const entry = Object.hasOwn(store, id) ? store[id] : undefined

        return {
          id,
          subject: parsed.subject ?? "Untitled",
          questionCount: parsed.questions?.length ?? 0,
          deletedAt: entry?.deletedAt ?? undefined,
          folder: entry?.folder ?? "",
          favorite: entry?.favorite ?? false,
        }
      } catch {
        return null
      }
    })
    .filter((x): x is QuizzMeta => x !== null)
}

export const getFolders = (): string[] => {
  const filePath = getPath("folders.json")

  if (!fs.existsSync(filePath)) {
    return []
  }

  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(filePath, "utf-8"))

    if (
      !parsed ||
      typeof parsed !== "object" ||
      !("folders" in parsed) ||
      !Array.isArray((parsed as { folders?: unknown }).folders)
    ) {
      backupCorruptFile(filePath)

      return []
    }

    return (parsed as { folders: unknown[] }).folders.filter(
      (entry): entry is string => typeof entry === "string",
    )
  } catch (error) {
    console.error("Failed to parse folders.json:", error)
    backupCorruptFile(filePath)

    return []
  }
}

export const saveFolders = (folders: string[]): void => {
  try {
    atomicWriteFileSync(
      getPath("folders.json"),
      JSON.stringify({ folders }, null, 2),
    )
  } catch (error) {
    console.error("Failed to save folders.json:", error)
    throw error
  }
}

export const createFolder = (name: string): void => {
  const normalized = validateFolderPath(name)
  const folders = getFolders()

  if (!folders.includes(normalized)) {
    folders.push(normalized)
    saveFolders(folders)
  }
}

export const deleteFolder = (name: string): void => {
  const folders = getFolders()
  const updated = folders.filter((f) => f !== name && !f.startsWith(`${name}/`))
  saveFolders(updated)

  const store = getQuizzMetaStore()
  const now = new Date().toISOString()
  let modified = false

  for (const [, entry] of Object.entries(store)) {
    if (
      entry.folder === name ||
      Boolean(entry.folder?.startsWith(`${name}/`))
    ) {
      entry.deletedAt ??= now
      entry.folder = ""
      modified = true
    }
  }

  if (modified) {
    saveQuizzMetaStore(store)
  }
}

export const renameFolder = (oldName: string, newName: string): void => {
  const normalizedOld = validateFolderPath(oldName)
  const normalizedNew = validateFolderPath(newName)

  if (
    normalizedOld === normalizedNew ||
    normalizedNew.startsWith(`${normalizedOld}/`)
  ) {
    throw new Error("errors:invalidRequest")
  }

  const folders = getFolders()
  const updatedFolders = Array.from(
    new Set(
      folders.map((f) => {
        if (f === normalizedOld) {
          return normalizedNew
        }

        if (f.startsWith(`${normalizedOld}/`)) {
          return normalizedNew + f.slice(normalizedOld.length)
        }

        return f
      }),
    ),
  )
  saveFolders(updatedFolders)

  const store = getQuizzMetaStore()
  let modified = false

  for (const [, entry] of Object.entries(store)) {
    if (entry.folder === normalizedOld) {
      entry.folder = normalizedNew
      modified = true
    } else if (entry.folder?.startsWith(`${normalizedOld}/`)) {
      entry.folder = normalizedNew + entry.folder.slice(normalizedOld.length)
      modified = true
    }
  }

  if (modified) {
    saveQuizzMetaStore(store)
  }
}

export const moveQuizz = (ids: string[], folder: string): void => {
  ids.forEach(assertSafeId)
  const store = getQuizzMetaStore()

  for (const id of ids) {
    if (!Object.hasOwn(store, id)) {
      store[id] = {}
    }

    store[id].folder = folder
  }

  saveQuizzMetaStore(store)
}

export const toggleFavorite = (ids: string[]): void => {
  ids.forEach(assertSafeId)
  const store = getQuizzMetaStore()

  for (const id of ids) {
    if (!Object.hasOwn(store, id)) {
      store[id] = {}
    }

    store[id].favorite = !store[id].favorite
  }

  saveQuizzMetaStore(store)
}

export const softDeleteQuizz = (ids: string[]): void => {
  ids.forEach(assertSafeId)
  const store = getQuizzMetaStore()
  const now = new Date().toISOString()

  for (const id of ids) {
    if (!Object.hasOwn(store, id)) {
      store[id] = {}
    }

    store[id].deletedAt ??= now
  }

  saveQuizzMetaStore(store)
}

export const restoreQuizz = (ids: string[]): void => {
  ids.forEach(assertSafeId)
  const store = getQuizzMetaStore()

  for (const id of ids) {
    if (Object.hasOwn(store, id)) {
      store[id].deletedAt = null
    }
  }

  saveQuizzMetaStore(store)
}

export const permanentDeleteQuizz = (ids: string[]): void => {
  ids.forEach(assertSafeId)
  const store = getQuizzMetaStore()

  for (const id of ids) {
    const filePath = getPath(`quizz/${id}.json`)

    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath)
    }

    Reflect.deleteProperty(store, id)
  }

  saveQuizzMetaStore(store)
}

export const duplicateQuizz = (id: string): { id: string } => {
  assertSafeId(id)
  const filePath = getPath(`quizz/${id}.json`)

  if (!fs.existsSync(filePath)) {
    throw new Error(`Quizz "${id}" not found`)
  }

  const data = fs.readFileSync(filePath, "utf-8")
  const parsed = JSON.parse(data) as {
    subject?: string
    questions?: unknown[]
  }

  const baseSubject = parsed.subject ?? "Untitled"
  let newSubject = `Copy of ${baseSubject}`

  // Check all including soft deleted to avoid duplicate filename/id issues
  const existing = getQuizz(true)
  let count = 1

  while (
    existing.some(
      (q) => q.subject.toLowerCase().trim() === newSubject.toLowerCase().trim(),
    )
  ) {
    newSubject = `Copy of ${baseSubject} (${count})`
    count += 1
  }

  parsed.subject = newSubject

  const newId = writeNewQuizzFile(newSubject, parsed)

  const store = getQuizzMetaStore()
  const oldEntry = Object.hasOwn(store, id) ? store[id] : {}
  store[newId] = {
    folder: oldEntry.folder ?? "",
    favorite: oldEntry.favorite ?? false,
    deletedAt: null,
  }
  saveQuizzMetaStore(store)

  return { id: newId }
}

export const combineQuizzes = (
  ids: string[],
  subject: string,
  folder?: string,
): { id: string } => {
  ids.forEach(assertSafeId)
  const existing = getQuizz(true)
  const isDuplicate = existing.some(
    (q) => q.subject.toLowerCase().trim() === subject.toLowerCase().trim(),
  )

  if (isDuplicate) {
    throw new Error("errors:quizz.duplicateTitle")
  }

  const questions: Question[] = []

  for (const id of ids) {
    try {
      const q = getQuizzById(id)
      questions.push(...q.questions)
    } catch (err) {
      console.error(`Failed to load quiz ${id} for combining:`, err)
    }
  }

  const validation = quizzValidator.safeParse({
    subject,
    questions,
  })

  if (!validation.success) {
    throw new Error(validation.error.issues[0].message)
  }

  const newId = writeNewQuizzFile(validation.data.subject, validation.data)

  const store = getQuizzMetaStore()

  // Determine if a folder is explicitly provided (including ""), or if all source quizzes share one folder
  let targetFolder = folder ?? ""

  if (folder === undefined && ids.length > 0) {
    const [firstId] = ids
    const firstFolder = Object.hasOwn(store, firstId)
      ? (store[firstId].folder ?? "")
      : ""
    const allSameFolder = ids.every(
      (id) =>
        (Object.hasOwn(store, id) ? (store[id].folder ?? "") : "") ===
        firstFolder,
    )

    if (allSameFolder) {
      targetFolder = firstFolder
    }
  }

  store[newId] = { folder: targetFolder, favorite: false, deletedAt: null }
  saveQuizzMetaStore(store)

  return { id: newId }
}

export const purgeExpiredTrash = (): void => {
  const store = getQuizzMetaStore()
  const now = new Date()
  const expiredIds: string[] = []

  for (const [id, entry] of Object.entries(store)) {
    if (entry.deletedAt) {
      const deletedMs = new Date(entry.deletedAt).getTime()

      if (Number.isNaN(deletedMs)) {
        continue
      }

      const diffTime = now.getTime() - deletedMs
      const diffDays = diffTime / (1000 * 60 * 60 * 24)

      if (diffDays > 30) {
        expiredIds.push(id)
      }
    }
  }

  if (expiredIds.length > 0) {
    console.info(
      `Purging ${expiredIds.length} expired quizzes from Trash:`,
      expiredIds,
    )
    permanentDeleteQuizz(expiredIds)
  }
}

import { QUESTION_TYPES } from "@razzia/common/constants"
import {
  razzmatazzApi,
  syncApi,
  type WorkspaceAuthResult,
} from "@razzia/common/convex/api"
import type {
  GameResult,
  QuizzWithId,
  SentenceQuestion,
} from "@razzia/common/types/game"
import {
  deriveCorrectChunks,
  isValidChunksOrder,
} from "@razzia/common/utils/chunks"
import { quizzValidator } from "@razzia/common/validators/quizz"
import { ConvexHttpClient } from "convex/browser"
import { ConvexError } from "convex/values"

export interface ConvexManagerCreds {
  syncCode: string
  pin?: string
  origin?: string
}

export interface SaveGameResultOptions {
  quizId?: string
  onFailure?: (_error: unknown) => void
}

const CONVEX_REQUEST_TIMEOUT_MS = 15_000
const SAVE_RETRY_DELAYS_MS = [500, 1_000, 2_000]

let cachedClient: ConvexHttpClient | null = null
let cachedUrl: string | null = null
const activeSaves = new Set<Promise<void>>()

export const isConvexMode = (): boolean =>
  Boolean(process.env.CONVEX_URL?.trim())

const getConvexClient = (): ConvexHttpClient => {
  const url = process.env.CONVEX_URL?.trim()

  if (!url) {
    throw new Error("CONVEX_URL is not configured")
  }

  if (!cachedClient || cachedUrl !== url) {
    cachedClient = new ConvexHttpClient(url)
    cachedUrl = url
  }

  return cachedClient
}

export const resetConvexClientForTests = (): void => {
  cachedClient = null
  cachedUrl = null
  activeSaves.clear()
}

const withTimeout = <T>(
  promise: Promise<T>,
  timeoutMs = CONVEX_REQUEST_TIMEOUT_MS,
): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Convex request timed out after ${timeoutMs}ms`))
    }, timeoutMs)

    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error: unknown) => {
        clearTimeout(timer)
        reject(error instanceof Error ? error : new Error(String(error)))
      },
    )
  })

const healQuestionsInMemory = (questions: unknown[]): unknown[] =>
  questions.map((raw) => {
    if (!raw || typeof raw !== "object") {
      return raw
    }

    const q = raw as Omit<Partial<SentenceQuestion>, "type"> & {
      type?: string
    }

    if (q.type && q.type !== QUESTION_TYPES.SENTENCE) {
      return raw
    }

    if (
      q.correctSentence &&
      q.scrambledChunks &&
      (!q.correctChunks ||
        !isValidChunksOrder(q.correctSentence, q.correctChunks) ||
        q.correctChunks.length !== q.scrambledChunks.length)
    ) {
      const healed = deriveCorrectChunks(q.correctSentence, q.scrambledChunks)

      if (healed.length > 0) {
        return { ...q, correctChunks: healed }
      }
    }

    return raw
  })

const delayMs = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms)
  })

export const verifyWorkspace = (
  creds: ConvexManagerCreds,
): Promise<WorkspaceAuthResult> =>
  withTimeout(getConvexClient().query(razzmatazzApi.verifyWorkspace, creds))

const isMissingFunctionError = (error: unknown): boolean => {
  if (!(error instanceof Error) || error instanceof ConvexError) {
    return false
  }

  return (
    /could not find public function/iu.test(error.message) ||
    /\[Request ID: [^\]]+\]\s*Server Error/iu.test(error.message)
  )
}

export const verifyWorkspaceAuth = async (
  creds: ConvexManagerCreds,
): Promise<WorkspaceAuthResult> => {
  try {
    return await withTimeout(
      getConvexClient().mutation(syncApi.verifyWorkspaceAuth, creds),
    )
  } catch (error) {
    if (isMissingFunctionError(error)) {
      return verifyWorkspace(creds)
    }

    throw error
  }
}

export const fetchQuizForGame = async (
  creds: ConvexManagerCreds,
  quizId: string,
): Promise<QuizzWithId | null> => {
  const doc = await withTimeout(
    getConvexClient().query(razzmatazzApi.getQuiz, {
      ...creds,
      id: quizId,
    }),
  )

  if (!doc) {
    return null
  }

  let parsedQuestions: unknown = null

  try {
    parsedQuestions = JSON.parse(doc.questionsJson)
  } catch (error) {
    console.error(`Invalid questionsJson in Convex quiz "${doc.id}":`, error)

    return null
  }

  if (!Array.isArray(parsedQuestions)) {
    console.error(`Convex quiz "${doc.id}" questionsJson is not an array`)

    return null
  }

  const healedQuestions = healQuestionsInMemory(parsedQuestions)
  const validation = quizzValidator.safeParse({
    subject: doc.subject,
    questions: healedQuestions,
  })

  if (!validation.success) {
    console.error(`Invalid Convex quiz "${doc.id}":`, validation.error.issues)

    return null
  }

  return { id: doc.id, ...validation.data }
}

const buildResultPayload = (
  creds: ConvexManagerCreds,
  result: GameResult,
  quizId?: string,
) => {
  const parsedTime = Date.parse(result.date)
  const playedAt = Number.isNaN(parsedTime) ? Date.now() : parsedTime

  return {
    ...creds,
    id: result.id,
    ...(quizId ? { quizId } : {}),
    subject: result.subject,
    date: result.date,
    playedAt,
    mode:
      result.mode === "practice" ? ("practice" as const) : ("versus" as const),
    playerCount: result.players.length,
    resultJson: JSON.stringify(result),
  }
}

const executeSaveWithRetries = async (
  resolveCreds: () => ConvexManagerCreds,
  result: GameResult,
  options: SaveGameResultOptions,
): Promise<void> => {
  const { quizId, onFailure } = options

  for (let attempt = 0; attempt <= SAVE_RETRY_DELAYS_MS.length; attempt += 1) {
    const payload = buildResultPayload(resolveCreds(), result, quizId)

    try {
      // oxlint-disable-next-line no-await-in-loop
      await withTimeout(
        getConvexClient().mutation(razzmatazzApi.saveResult, payload),
      )
      console.log(`Saved result "${result.id}" to Convex`)

      return
    } catch (error) {
      if (error instanceof ConvexError) {
        console.error(
          `Convex rejected saving result "${result.id}":`,
          error.data,
        )
        onFailure?.(error)

        return
      }

      const retryDelay = SAVE_RETRY_DELAYS_MS[attempt]

      // oxlint-disable-next-line typescript/no-unnecessary-condition
      if (retryDelay === undefined) {
        console.error(
          `Failed to save result "${result.id}" to Convex after ${attempt} retries:`,
          error,
        )
        onFailure?.(error)

        return
      }

      console.warn(
        `Transient error saving result "${result.id}" to Convex; retrying in ${retryDelay}ms:`,
        error,
      )
      // oxlint-disable-next-line no-await-in-loop
      await delayMs(retryDelay)
    }
  }
}

export const saveGameResult = (
  credsOrProvider: ConvexManagerCreds | (() => ConvexManagerCreds),
  result: GameResult,
  quizIdOrOptions?: string | SaveGameResultOptions,
): Promise<void> => {
  const resolveCreds =
    typeof credsOrProvider === "function"
      ? credsOrProvider
      : () => credsOrProvider
  const options: SaveGameResultOptions =
    typeof quizIdOrOptions === "string"
      ? { quizId: quizIdOrOptions }
      : (quizIdOrOptions ?? {})

  const savePromise = executeSaveWithRetries(resolveCreds, result, options)
  activeSaves.add(savePromise)
  void savePromise.finally(() => {
    activeSaves.delete(savePromise)
  })

  return savePromise
}

export const drainPendingSaves = async (timeoutMs = 5_000): Promise<void> => {
  if (activeSaves.size === 0) {
    return
  }

  const allSaves = Promise.allSettled(Array.from(activeSaves))

  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      resolve()
    }, timeoutMs)

    void allSaves.finally(() => {
      clearTimeout(timer)
      resolve()
    })
  })
}

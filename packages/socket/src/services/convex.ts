import { QUESTION_TYPES } from "@razzia/common/constants"
import {
  razzmatazzApi,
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

const SAVE_RETRY_DELAY_MS = 1000

let cachedClient: ConvexHttpClient | null = null
let cachedUrl: string | null = null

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
}

const healQuestionsInMemory = (questions: unknown[]): unknown[] =>
  questions.map((raw) => {
    if (!raw || typeof raw !== "object") {
      return raw
    }

    const q = raw as Partial<SentenceQuestion>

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
  getConvexClient().query(razzmatazzApi.verifyWorkspace, creds)

export const fetchQuizForGame = async (
  creds: ConvexManagerCreds,
  quizId: string,
): Promise<QuizzWithId | null> => {
  const doc = await getConvexClient().query(razzmatazzApi.getQuiz, {
    ...creds,
    id: quizId,
  })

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

export const saveGameResult = async (
  creds: ConvexManagerCreds,
  result: GameResult,
  quizId?: string,
): Promise<void> => {
  const parsedTime = Date.parse(result.date)
  const playedAt = Number.isNaN(parsedTime) ? Date.now() : parsedTime
  const payload = {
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

  try {
    await getConvexClient().mutation(razzmatazzApi.saveResult, payload)
    console.log(`Saved result "${result.id}" to Convex`)

    return
  } catch (error) {
    if (error instanceof ConvexError) {
      console.error(`Convex rejected saving result "${result.id}":`, error.data)

      return
    }

    console.warn(
      `Transient error saving result "${result.id}" to Convex; retrying in ${SAVE_RETRY_DELAY_MS}ms:`,
      error,
    )
  }

  await delayMs(SAVE_RETRY_DELAY_MS)

  try {
    await getConvexClient().mutation(razzmatazzApi.saveResult, payload)
    console.log(`Saved result "${result.id}" to Convex`)
  } catch (retryError) {
    console.error(
      `Failed to save result "${result.id}" to Convex after retry:`,
      retryError,
    )
  }
}

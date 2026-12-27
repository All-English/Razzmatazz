import {
  MAX_ANSWERS,
  MEDIA_TYPES,
  MIN_ANSWERS,
  NO_TIME_LIMIT,
  QUESTION_TYPES,
  SCORING_MODES,
} from "@razzia/common/constants"
import { z } from "zod"

export const questionMediaValidator = z.object({
  type: z
    .enum([MEDIA_TYPES.IMAGE, MEDIA_TYPES.VIDEO, MEDIA_TYPES.AUDIO])
    .optional(),
  url: z.url("errors:quizz.invalidMediaUrl").refine((value) => {
    try {
      const parsed = new URL(value)

      return parsed.protocol === "http:" || parsed.protocol === "https:"
    } catch {
      return false
    }
  }, "errors:quizz.invalidMediaUrl"),
})

const baseQuestionFields = {
  prompt: z.string().trim().min(1, "errors:quizz.promptEmpty").max(1000),
  media: questionMediaValidator.optional(),
  cooldown: z.number().int().min(3).max(120),
  time: z.union([z.literal(NO_TIME_LIMIT), z.number().int().min(1).max(3600)]),
}

export const sentenceQuestionValidator = z.object({
  type: z.literal(QUESTION_TYPES.SENTENCE),
  ...baseQuestionFields,
  scrambledChunks: z
    .array(z.string().trim().min(1, "errors:quizz.chunkEmpty").max(500))
    .min(2, "errors:quizz.tooFewChunks")
    .max(100),
  correctChunks: z
    .array(z.string().trim().min(1, "errors:quizz.chunkEmpty").max(500))
    .min(2, "errors:quizz.tooFewChunks")
    .max(100),
  correctSentence: z
    .string()
    .trim()
    .min(1, "errors:quizz.sentenceEmpty")
    .max(2000),
})

const choiceAnswersValidator = z
  .array(z.string().trim().min(1, "errors:quizz.answerEmpty").max(500))
  .min(MIN_ANSWERS, "errors:quizz.tooFewAnswers")
  .max(MAX_ANSWERS, "errors:quizz.tooManyAnswers")

const solutionIndexValidator = z
  .number()
  .int("errors:quizz.invalidSolution")
  .min(0, "errors:quizz.invalidSolution")

export const singleQuestionValidator = z
  .object({
    type: z.literal(QUESTION_TYPES.SINGLE),
    ...baseQuestionFields,
    answers: choiceAnswersValidator,
    solutions: z
      .array(solutionIndexValidator)
      .min(1, "errors:quizz.noSolution")
      .max(1, "errors:quizz.invalidSolution"),
  })
  .superRefine((question, ctx) => {
    if (question.solutions.some((index) => index >= question.answers.length)) {
      ctx.addIssue({
        code: "custom",
        path: ["solutions"],
        message: "errors:quizz.invalidSolution",
      })
    }
  })

export const multiQuestionValidator = z
  .object({
    type: z.literal(QUESTION_TYPES.MULTI),
    ...baseQuestionFields,
    answers: choiceAnswersValidator,
    solutions: z
      .array(solutionIndexValidator)
      .min(1, "errors:quizz.noSolution"),
    options: z
      .object({
        scoringMode: z.enum([
          SCORING_MODES.STRICT,
          SCORING_MODES.BALANCED,
          SCORING_MODES.LENIENT,
        ]),
      })
      .optional(),
  })
  .superRefine((question, ctx) => {
    const hasOutOfRange = question.solutions.some(
      (index) => index >= question.answers.length,
    )
    const hasDuplicates =
      new Set(question.solutions).size !== question.solutions.length

    if (hasOutOfRange || hasDuplicates) {
      ctx.addIssue({
        code: "custom",
        path: ["solutions"],
        message: "errors:quizz.invalidSolution",
      })
    }
  })

const typedQuestionValidator = z.discriminatedUnion("type", [
  sentenceQuestionValidator,
  singleQuestionValidator,
  multiQuestionValidator,
])

export const questionValidator = z.preprocess((value) => {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const record = value as Record<string, unknown>

    if (record.type === undefined) {
      return { ...record, type: QUESTION_TYPES.SENTENCE }
    }
  }

  return value
}, typedQuestionValidator)

export const quizzValidator = z.object({
  subject: z.string().trim().min(1, "errors:quizz.subjectEmpty").max(200),
  questions: z
    .array(questionValidator)
    .min(1, "errors:quizz.noQuestions")
    .max(200),
})

export type QuizzValidated = z.infer<typeof quizzValidator>

import { MAX_ANSWERS, QUESTION_TYPES } from "@razzia/common/constants"
import type {
  Question,
  QuestionMedia,
  QuestionType,
} from "@razzia/common/types/game"
import {
  getQuestionType,
  isChoiceQuestion,
  isMultiQuestion,
  isSentenceQuestion,
  isSingleQuestion,
} from "@razzia/common/utils/questions"
import { deriveCorrectChunks } from "@razzia/web/features/quizz/utils/chunks"
import {
  cloneQuestionDrafts,
  type QuestionTypeDrafts,
} from "@razzia/web/features/quizz/utils/question-type-switch"

export type EditorQuestion = Question & { id: string }

export type EditorUndoReason =
  | "questionDeleted"
  | "typeChanged"
  | "chunkRemoved"
  | "choiceRemoved"
  | "mediaRemoved"

export type EditorUndoEntry =
  | {
      id: number
      reason: "questionDeleted"
      question: EditorQuestion
      index: number
      drafts?: QuestionTypeDrafts
    }
  | {
      id: number
      reason: "typeChanged"
      questionId: string
      previousQuestion: EditorQuestion
      previousDrafts?: QuestionTypeDrafts
    }
  | {
      id: number
      reason: "chunkRemoved"
      questionId: string
      chunk: string
      index: number
    }
  | {
      id: number
      reason: "choiceRemoved"
      questionId: string
      answer: string
      index: number
      wasSolution: boolean
    }
  | {
      id: number
      reason: "mediaRemoved"
      questionId: string
      media: QuestionMedia
    }

export interface ApplyEditorUndoResult {
  applied: boolean
  questions: EditorQuestion[]
  focusIndex?: number
  insertedAtIndex?: number
  restoredDrafts?: {
    questionId: string
    drafts?: QuestionTypeDrafts
  }
}

export const hasQuestionLostContent = (q: Question): boolean => {
  if (q.prompt.trim().length > 0) {
    return true
  }

  if (q.media?.url.trim()) {
    return true
  }

  if (isSentenceQuestion(q)) {
    return (
      q.correctSentence.trim().length > 0 ||
      q.scrambledChunks.some((chunk) => chunk.trim().length > 0)
    )
  }

  if (isChoiceQuestion(q)) {
    return q.answers.some((answer) => answer.trim().length > 0)
  }

  return false
}

export const hasTypeSwitchLostContent = (
  prev: Question,
  nextType: QuestionType,
): boolean => {
  if (getQuestionType(prev) === nextType) {
    return false
  }

  if (isSentenceQuestion(prev)) {
    return (
      prev.correctSentence.trim().length > 0 ||
      prev.scrambledChunks.some((chunk) => chunk.trim().length > 0)
    )
  }

  if (isChoiceQuestion(prev) && nextType === QUESTION_TYPES.SENTENCE) {
    return prev.answers.some((answer) => answer.trim().length > 0)
  }

  if (isMultiQuestion(prev) && nextType === QUESTION_TYPES.SINGLE) {
    return prev.solutions.length > 1
  }

  return false
}

export const hasChunkRemovalLostContent = (chunk: string): boolean =>
  chunk.trim().length > 0

export const hasChoiceRemovalLostContent = (
  answer: string,
  wasSolution: boolean,
): boolean => answer.trim().length > 0 || wasSolution

export const hasMediaRemovalLostContent = (media?: QuestionMedia): boolean =>
  Boolean(media?.type && media.url.trim().length > 0)

export const shouldInvalidateUndoOnQuestionUpdate = (
  entry: EditorUndoEntry,
  prevQuestion: EditorQuestion,
  updates: Record<string, unknown>,
): boolean => {
  if (entry.reason === "questionDeleted" || entry.questionId !== prevQuestion.id) {
    return false
  }

  if (entry.reason === "typeChanged") {
    return true
  }

  if (entry.reason === "chunkRemoved") {
    if (
      "scrambledChunks" in updates &&
      Array.isArray(updates.scrambledChunks) &&
      isSentenceQuestion(prevQuestion)
    ) {
      const nextChunks = updates.scrambledChunks as unknown[]

      if (nextChunks.length !== prevQuestion.scrambledChunks.length) {
        return true
      }

      let changedCount = 0

      for (let i = 0; i < nextChunks.length; i += 1) {
        if (nextChunks[i] !== prevQuestion.scrambledChunks[i]) {
          changedCount += 1
        }
      }

      return changedCount > 1
    }

    return false
  }

  if (entry.reason === "choiceRemoved") {
    if ("solutions" in updates) {
      return true
    }

    if (
      "answers" in updates &&
      Array.isArray(updates.answers) &&
      isChoiceQuestion(prevQuestion) &&
      updates.answers.length !== prevQuestion.answers.length
    ) {
      return true
    }

    return false
  }

  if ("media" in updates) {
    const media = updates.media as { url?: unknown } | undefined

    return typeof media?.url === "string" && media.url.trim().length > 0
  }

  return false
}

export const shouldInvalidateUndoOnQuestionRemove = (
  entry: EditorUndoEntry,
  removedQuestionId: string,
): boolean =>
  entry.reason !== "questionDeleted" && entry.questionId === removedQuestionId

export const shouldInvalidateUndoOnTypeChange = (
  entry: EditorUndoEntry,
  changedQuestionId: string,
): boolean =>
  entry.reason !== "questionDeleted" && entry.questionId === changedQuestionId

export const applyEditorUndo = (
  questions: EditorQuestion[],
  entry: EditorUndoEntry,
): ApplyEditorUndoResult => {
  if (entry.reason === "questionDeleted") {
    if (questions.some((q) => q.id === entry.question.id)) {
      return { applied: false, questions }
    }

    const insertIndex = Math.max(0, Math.min(entry.index, questions.length))
    const next = [...questions]
    next.splice(insertIndex, 0, structuredClone(entry.question))

    return {
      applied: true,
      questions: next,
      focusIndex: insertIndex,
      insertedAtIndex: insertIndex,
      restoredDrafts: {
        questionId: entry.question.id,
        drafts: cloneQuestionDrafts(entry.drafts),
      },
    }
  }

  if (entry.reason === "typeChanged") {
    const idx = questions.findIndex((q) => q.id === entry.questionId)

    if (idx === -1) {
      return { applied: false, questions }
    }

    const next = [...questions]
    next[idx] = structuredClone(entry.previousQuestion)

    return {
      applied: true,
      questions: next,
      focusIndex: idx,
      restoredDrafts: {
        questionId: entry.questionId,
        drafts: cloneQuestionDrafts(entry.previousDrafts),
      },
    }
  }

  if (entry.reason === "chunkRemoved") {
    const idx = questions.findIndex((q) => q.id === entry.questionId)
    const target = idx === -1 ? undefined : questions[idx]

    if (!target || !isSentenceQuestion(target)) {
      return { applied: false, questions }
    }

    const insertAt = Math.max(
      0,
      Math.min(entry.index, target.scrambledChunks.length),
    )
    const nextChunks = [...target.scrambledChunks]
    nextChunks.splice(insertAt, 0, entry.chunk)

    const next = [...questions]
    next[idx] = {
      ...target,
      scrambledChunks: nextChunks,
      correctChunks: deriveCorrectChunks(target.correctSentence, nextChunks),
    }

    return {
      applied: true,
      questions: next,
      focusIndex: idx,
    }
  }

  if (entry.reason === "choiceRemoved") {
    const idx = questions.findIndex((q) => q.id === entry.questionId)
    const target = idx === -1 ? undefined : questions[idx]

    if (
      !target ||
      !isChoiceQuestion(target) ||
      target.answers.length >= MAX_ANSWERS
    ) {
      return { applied: false, questions }
    }

    const insertAt = Math.max(0, Math.min(entry.index, target.answers.length))
    const nextAnswers = [...target.answers]
    nextAnswers.splice(insertAt, 0, entry.answer)

    const shiftedSolutions = target.solutions.map((sol) =>
      sol >= insertAt ? sol + 1 : sol,
    )

    const restoredSolutions = isSingleQuestion(target)
      ? [insertAt]
      : Array.from(new Set([...shiftedSolutions, insertAt])).sort(
          (a, b) => a - b,
        )
    const nextSolutions = entry.wasSolution
      ? restoredSolutions
      : shiftedSolutions

    const next = [...questions]
    next[idx] = {
      ...target,
      answers: nextAnswers,
      solutions: nextSolutions,
    }

    return {
      applied: true,
      questions: next,
      focusIndex: idx,
    }
  }

  const idx = questions.findIndex((q) => q.id === entry.questionId)
  const target = idx === -1 ? undefined : questions[idx]

  if (!target || target.media?.url.trim()) {
    return { applied: false, questions }
  }

  const next = [...questions]
  next[idx] = {
    ...target,
    media: { ...entry.media },
  }

  return {
    applied: true,
    questions: next,
    focusIndex: idx,
  }
}

import {
  MIN_ANSWERS,
  QUESTION_TYPES,
  SCORING_MODES,
} from "@razzia/common/constants"
import type {
  BaseQuestion,
  MultiChoiceQuestion,
  Question,
  QuestionType,
  QuizzWithId,
  SentenceQuestion,
  SingleChoiceQuestion,
} from "@razzia/common/types/game"
import {
  getQuestionType,
  isChoiceQuestion,
  isSentenceQuestion,
  isSingleQuestion,
} from "@razzia/common/utils/questions"
import {
  dismissEditorUndoToast,
  showEditorUndoToast,
} from "@razzia/web/features/quizz/components/EditorUndoToast"
import {
  deriveCorrectChunks,
  isValidChunksOrder,
} from "@razzia/web/features/quizz/utils/chunks"
import {
  applyEditorUndo,
  hasChoiceRemovalLostContent,
  hasChunkRemovalLostContent,
  hasMediaRemovalLostContent,
  hasQuestionLostContent,
  hasTypeSwitchLostContent,
  shouldInvalidateUndoOnQuestionRemove,
  shouldInvalidateUndoOnQuestionUpdate,
  shouldInvalidateUndoOnTypeChange,
  type EditorUndoEntry,
} from "@razzia/web/features/quizz/utils/editor-undo"
import {
  cloneQuestionDrafts,
  switchQuestionType,
  type QuestionTypeDrafts,
} from "@razzia/web/features/quizz/utils/question-type-switch"
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PropsWithChildren,
} from "react"
import { useTranslation } from "react-i18next"
import { v7 as uuid } from "uuid"

export type QuestionWithId = Question & {
  id: string
}

export type QuestionPatch =
  | Partial<BaseQuestion>
  | Partial<Omit<SentenceQuestion, "type">>
  | Partial<Omit<SingleChoiceQuestion, "type">>
  | Partial<Omit<MultiChoiceQuestion, "type">>

export interface ScrollRequest {
  index: number
  token: number
}

interface QuizzEditorContextType {
  quizzId: string | null
  subject: string
  setSubject: (_subject: string) => void
  questions: QuestionWithId[]
  currentIndex: number
  currentQuestion: QuestionWithId
  setCurrentIndex: (_index: number) => void
  focusQuestion: (_index: number) => void
  scrollRequest: ScrollRequest | null
  addQuestion: (_type?: QuestionType) => void
  changeQuestionType: (_index: number, _nextType: QuestionType) => void
  duplicateQuestion: (_index: number) => void
  removeQuestion: (_index: number) => void
  reorderQuestions: (_from: number, _to: number) => void
  updateQuestion: (_index: number, _updates: QuestionPatch) => void
  removeChunk: (_questionIndex: number, _chunkIndex: number) => void
  removeChoice: (_questionIndex: number, _choiceIndex: number) => void
  removeMedia: (_questionIndex: number) => void
  applyTimingsToAll: (_cooldown: number, _time: number) => void
  setQuestions: (_questions: QuestionWithId[]) => void
  validationErrors: Record<number, string>
  setValidationErrors: (_errors: Record<number, string>) => void
  clearValidationError: (_index: number) => void
  registerSaveHandler: (_handler: (() => void) | null) => void
  triggerSave: () => void
  isDirty: boolean
  hasSaved: boolean
  setHasSaved: (_val: boolean) => void
}

const QuizzEditorContext = createContext<QuizzEditorContextType | null>(null)

const createDefaultQuestion = (
  type: QuestionType = QUESTION_TYPES.SENTENCE,
): QuestionWithId => {
  const base = {
    id: uuid(),
    prompt: "",
    cooldown: 5,
    time: 30,
  }

  if (type === QUESTION_TYPES.SINGLE) {
    return {
      ...base,
      type: QUESTION_TYPES.SINGLE,
      answers: ["", "", "", ""],
      solutions: [0],
    }
  }

  if (type === QUESTION_TYPES.MULTI) {
    return {
      ...base,
      type: QUESTION_TYPES.MULTI,
      answers: ["", "", "", ""],
      solutions: [0],
      options: { scoringMode: SCORING_MODES.BALANCED },
    }
  }

  return {
    ...base,
    type: QUESTION_TYPES.SENTENCE,
    scrambledChunks: ["", ""],
    correctChunks: ["", ""],
    correctSentence: "",
  }
}

const clampIndex = (index: number, array: unknown[]) =>
  Math.max(0, Math.min(index, array.length - 1))

const remapErrorsOnRemove = (
  errors: Record<number, string>,
  removedIndex: number,
): Record<number, string> => {
  const next: Record<number, string> = {}

  for (const [key, message] of Object.entries(errors)) {
    const idx = Number(key)

    if (idx < removedIndex) {
      next[idx] = message
    } else if (idx > removedIndex) {
      next[idx - 1] = message
    }
  }

  return next
}

const remapErrorsOnInsert = (
  errors: Record<number, string>,
  insertedIndex: number,
): Record<number, string> => {
  const next: Record<number, string> = {}

  for (const [key, message] of Object.entries(errors)) {
    const idx = Number(key)

    if (idx < insertedIndex) {
      next[idx] = message
    } else {
      next[idx + 1] = message
    }
  }

  return next
}

const remapErrorsOnDuplicate = (
  errors: Record<number, string>,
  duplicatedIndex: number,
): Record<number, string> => {
  const next: Record<number, string> = {}

  for (const [key, message] of Object.entries(errors)) {
    const idx = Number(key)

    if (idx <= duplicatedIndex) {
      next[idx] = message
    } else {
      next[idx + 1] = message
    }
  }

  return next
}

const remapErrorsOnReorder = (
  errors: Record<number, string>,
  from: number,
  to: number,
): Record<number, string> => {
  if (from === to) {
    return errors
  }

  const next: Record<number, string> = {}

  for (const [key, message] of Object.entries(errors)) {
    const idx = Number(key)

    if (idx === from) {
      next[to] = message
    } else if (from < to && idx > from && idx <= to) {
      next[idx - 1] = message
    } else if (to < from && idx >= to && idx < from) {
      next[idx + 1] = message
    } else {
      next[idx] = message
    }
  }

  return next
}

const toQuestionWithId = (q: Question): QuestionWithId => {
  if (isSentenceQuestion(q)) {
    const correctChunks =
      q.correctChunks.length === q.scrambledChunks.length &&
      isValidChunksOrder(q.correctSentence, q.correctChunks)
        ? q.correctChunks
        : deriveCorrectChunks(q.correctSentence, q.scrambledChunks)

    return {
      ...q,
      id: uuid(),
      type: QUESTION_TYPES.SENTENCE,
      correctChunks,
    }
  }

  if (isSingleQuestion(q)) {
    return {
      ...q,
      id: uuid(),
      type: QUESTION_TYPES.SINGLE,
      answers: [...q.answers],
      solutions: [...q.solutions],
    }
  }

  return {
    ...q,
    id: uuid(),
    type: QUESTION_TYPES.MULTI,
    answers: [...q.answers],
    solutions: [...q.solutions],
    options: {
      scoringMode: q.options?.scoringMode ?? SCORING_MODES.BALANCED,
    },
  }
}

const normalizeQuestion = (q: Question) => {
  const base = {
    type: getQuestionType(q),
    prompt: q.prompt,
    cooldown: q.cooldown,
    time: q.time,
    media: q.media,
  }

  if (isSentenceQuestion(q)) {
    return {
      ...base,
      scrambledChunks: q.scrambledChunks,
      correctChunks: q.correctChunks,
      correctSentence: q.correctSentence,
    }
  }

  if (isSingleQuestion(q)) {
    return {
      ...base,
      answers: q.answers,
      solutions: q.solutions,
    }
  }

  return {
    ...base,
    answers: q.answers,
    solutions: q.solutions,
    options: {
      scoringMode: q.options?.scoringMode ?? SCORING_MODES.BALANCED,
    },
  }
}

type QuizzEditorProviderProps = PropsWithChildren<{
  initialData?: QuizzWithId
}>

export const QuizzEditorProvider = ({
  children,
  initialData,
}: QuizzEditorProviderProps) => {
  const initialQuestions = useMemo<QuestionWithId[]>(
    () =>
      initialData
        ? initialData.questions.map(toQuestionWithId)
        : [createDefaultQuestion()],
    [initialData],
  )

  const [subject, setSubject] = useState(
    initialData?.subject ?? "Untitled Quiz",
  )
  const [questions, setQuestionsState] =
    useState<QuestionWithId[]>(initialQuestions)
  const [rawCurrentIndex, setRawCurrentIndex] = useState(0)
  const currentIndex = clampIndex(rawCurrentIndex, questions)
  const currentQuestion = questions[currentIndex]
  const { t } = useTranslation()
  const tRef = useRef(t)
  const [hasSaved, setHasSavedState] = useState(false)
  const [validationErrors, setValidationErrors] = useState<
    Record<number, string>
  >({})
  const [scrollRequest, setScrollRequest] = useState<ScrollRequest | null>(null)
  const typeDraftsRef = useRef<Map<string, QuestionTypeDrafts>>(new Map())
  const saveHandlerRef = useRef<(() => void) | null>(null)
  const questionsRef = useRef(questions)
  const pendingUndoRef = useRef<EditorUndoEntry | null>(null)
  const undoSeqRef = useRef(0)

  useEffect(() => {
    tRef.current = t
  }, [t])

  useEffect(() => {
    questionsRef.current = questions
  }, [questions])

  // Track the initial normalized state (from the same auto-healed questions) to determine dirty state
  const initialNormalizedSubject = useMemo(
    () => initialData?.subject ?? "Untitled Quiz",
    [initialData],
  )

  const initialNormalizedQuestions = useMemo(
    () => initialQuestions.map(normalizeQuestion),
    [initialQuestions],
  )

  const isDirty = useMemo(() => {
    if (subject !== initialNormalizedSubject) {
      return true
    }

    if (questions.length !== initialNormalizedQuestions.length) {
      return true
    }

    for (let i = 0; i < questions.length; i += 1) {
      if (
        JSON.stringify(normalizeQuestion(questions[i])) !==
        JSON.stringify(initialNormalizedQuestions[i])
      ) {
        return true
      }
    }

    return false
  }, [subject, initialNormalizedSubject, questions, initialNormalizedQuestions])

  const setCurrentIndex = useCallback((index: number) => {
    const maxIndex = Math.max(0, questionsRef.current.length - 1)
    setRawCurrentIndex(Math.max(0, Math.min(index, maxIndex)))
  }, [])

  const focusQuestion = useCallback((index: number) => {
    const maxIndex = Math.max(0, questionsRef.current.length - 1)
    const clamped = Math.max(0, Math.min(index, maxIndex))
    setRawCurrentIndex(clamped)
    setScrollRequest((prev) => ({
      index: clamped,
      token: (prev?.token ?? 0) + 1,
    }))
  }, [])

  const clearValidationError = useCallback((index: number) => {
    setValidationErrors((prev) => {
      if (!(index in prev)) {
        return prev
      }

      const next: Record<number, string> = {}

      for (const [key, msg] of Object.entries(prev)) {
        const idx = Number(key)

        if (idx !== index) {
          next[idx] = msg
        }
      }

      return next
    })
  }, [])

  const dismissUndo = useCallback(() => {
    pendingUndoRef.current = null
    dismissEditorUndoToast()
  }, [])

  useEffect(() => () => dismissUndo(), [dismissUndo])

  const setHasSaved = useCallback(
    (val: boolean) => {
      if (val) {
        dismissUndo()
      }

      setHasSavedState(val)
    },
    [dismissUndo],
  )

  const applyUndo = useCallback(
    (entryId: number) => {
      const entry = pendingUndoRef.current

      if (!entry || entry.id !== entryId) {
        return
      }

      pendingUndoRef.current = null
      dismissEditorUndoToast()

      const result = applyEditorUndo(questionsRef.current, entry)

      if (!result.applied) {
        return
      }

      questionsRef.current = result.questions
      setQuestionsState(result.questions)

      if (result.restoredDrafts) {
        if (result.restoredDrafts.drafts) {
          typeDraftsRef.current.set(
            result.restoredDrafts.questionId,
            result.restoredDrafts.drafts,
          )
        } else {
          typeDraftsRef.current.delete(result.restoredDrafts.questionId)
        }
      }

      if (result.insertedAtIndex !== undefined) {
        const insertedAt = result.insertedAtIndex
        setValidationErrors((prev) => remapErrorsOnInsert(prev, insertedAt))
      } else if (result.focusIndex !== undefined) {
        clearValidationError(result.focusIndex)
      }

      if (result.focusIndex !== undefined) {
        focusQuestion(result.focusIndex)
      }
    },
    [clearValidationError, focusQuestion],
  )

  type UndoEntryInput =
    | {
        reason: "questionDeleted"
        question: QuestionWithId
        index: number
        drafts?: QuestionTypeDrafts
      }
    | {
        reason: "typeChanged"
        questionId: string
        previousQuestion: QuestionWithId
        previousDrafts?: QuestionTypeDrafts
      }
    | {
        reason: "chunkRemoved"
        questionId: string
        chunk: string
        index: number
      }
    | {
        reason: "choiceRemoved"
        questionId: string
        answer: string
        index: number
        wasSolution: boolean
      }
    | {
        reason: "mediaRemoved"
        questionId: string
        media: NonNullable<Question["media"]>
      }

  const offerUndo = useCallback(
    (input: UndoEntryInput) => {
      undoSeqRef.current += 1
      const id = undoSeqRef.current
      const entry: EditorUndoEntry = { ...input, id }
      pendingUndoRef.current = entry

      showEditorUndoToast({
        label: tRef.current(`quizz:undo.${entry.reason}`),
        undoLabel: tRef.current("common:undo"),
        onUndo: () => applyUndo(id),
      })
    },
    [applyUndo],
  )

  const setQuestions = useCallback(
    (nextQuestions: QuestionWithId[]) => {
      dismissUndo()

      const validIds = new Set(nextQuestions.map((q) => q.id))

      for (const key of typeDraftsRef.current.keys()) {
        if (!validIds.has(key)) {
          typeDraftsRef.current.delete(key)
        }
      }

      questionsRef.current = nextQuestions
      setQuestionsState(nextQuestions)
      setRawCurrentIndex((prev) =>
        prev >= nextQuestions.length ? 0 : Math.max(0, prev),
      )
      setValidationErrors({})
    },
    [dismissUndo],
  )

  const addQuestion = useCallback(
    (type?: QuestionType) => {
      const currentList = questionsRef.current
      const active = currentList.at(currentIndex)
      const nextType =
        type ?? (active ? getQuestionType(active) : QUESTION_TYPES.SENTENCE)
      const nextIndex = currentList.length
      const created = createDefaultQuestion(nextType)

      questionsRef.current = [...currentList, created]
      setQuestionsState(questionsRef.current)
      setRawCurrentIndex(nextIndex)
      setScrollRequest((prev) => ({
        index: nextIndex,
        token: (prev?.token ?? 0) + 1,
      }))
    },
    [currentIndex],
  )

  const changeQuestionType = useCallback(
    (index: number, nextType: QuestionType) => {
      const currentList = questionsRef.current
      const target = currentList.at(index)

      if (!target || getQuestionType(target) === nextType) {
        return
      }

      const previousQuestion = structuredClone(target)
      const previousDrafts = cloneQuestionDrafts(
        typeDraftsRef.current.get(target.id),
      )

      const { question, drafts } = switchQuestionType(
        target,
        nextType,
        typeDraftsRef.current.get(target.id),
      )

      typeDraftsRef.current.set(target.id, drafts)
      const nextQuestions = currentList.map((q, i) =>
        i === index ? question : q,
      )
      questionsRef.current = nextQuestions
      setQuestionsState(nextQuestions)
      clearValidationError(index)

      if (hasTypeSwitchLostContent(previousQuestion, nextType)) {
        offerUndo({
          reason: "typeChanged",
          questionId: target.id,
          previousQuestion,
          previousDrafts,
        })
      } else if (
        pendingUndoRef.current &&
        shouldInvalidateUndoOnTypeChange(pendingUndoRef.current, target.id)
      ) {
        dismissUndo()
      }
    },
    [clearValidationError, dismissUndo, offerUndo],
  )

  const duplicateQuestion = useCallback((index: number) => {
    const currentList = questionsRef.current
    const source = currentList.at(index)

    if (!source) {
      return
    }

    const newId = uuid()
    const clonedDrafts = cloneQuestionDrafts(
      typeDraftsRef.current.get(source.id),
    )

    if (clonedDrafts) {
      typeDraftsRef.current.set(newId, clonedDrafts)
    }

    const copy: QuestionWithId = {
      ...structuredClone(source),
      id: newId,
    }

    const nextQuestions = [...currentList]
    nextQuestions.splice(index + 1, 0, copy)
    questionsRef.current = nextQuestions
    setQuestionsState(nextQuestions)
    setValidationErrors((prev) => remapErrorsOnDuplicate(prev, index))
    setRawCurrentIndex(index + 1)
    setScrollRequest((prev) => ({
      index: index + 1,
      token: (prev?.token ?? 0) + 1,
    }))
  }, [])

  const removeQuestion = useCallback(
    (index: number) => {
      const currentList = questionsRef.current
      const removed = currentList.at(index)

      if (currentList.length <= 1 || !removed) {
        return
      }

      const removedClone = structuredClone(removed)
      const removedDrafts = cloneQuestionDrafts(
        typeDraftsRef.current.get(removed.id),
      )

      typeDraftsRef.current.delete(removed.id)

      const nextQuestions = currentList.filter((_, i) => i !== index)
      const nextLength = nextQuestions.length

      questionsRef.current = nextQuestions
      setQuestionsState(nextQuestions)
      setValidationErrors((prev) => remapErrorsOnRemove(prev, index))
      setRawCurrentIndex((current) => {
        if (current < index) {
          return current
        }

        if (current > index) {
          return current - 1
        }

        return Math.max(0, Math.min(current, nextLength - 1))
      })

      if (hasQuestionLostContent(removedClone)) {
        offerUndo({
          reason: "questionDeleted",
          question: removedClone,
          index,
          drafts: removedDrafts,
        })
      } else if (
        pendingUndoRef.current &&
        shouldInvalidateUndoOnQuestionRemove(pendingUndoRef.current, removed.id)
      ) {
        dismissUndo()
      }
    },
    [dismissUndo, offerUndo],
  )

  const reorderQuestions = useCallback((from: number, to: number) => {
    if (from === to) {
      return
    }

    const currentList = questionsRef.current

    if (
      from < 0 ||
      from >= currentList.length ||
      to < 0 ||
      to >= currentList.length
    ) {
      return
    }

    const nextQuestions = [...currentList]
    const [moved] = nextQuestions.splice(from, 1)
    nextQuestions.splice(to, 0, moved)

    questionsRef.current = nextQuestions
    setQuestionsState(nextQuestions)
    setValidationErrors((prev) => remapErrorsOnReorder(prev, from, to))
    setRawCurrentIndex(to)
  }, [])

  const updateQuestion = useCallback(
    (index: number, updates: QuestionPatch) => {
      const currentList = questionsRef.current
      const prevTarget = currentList.at(index)

      if (!prevTarget) {
        return
      }

      if (
        pendingUndoRef.current &&
        shouldInvalidateUndoOnQuestionUpdate(
          pendingUndoRef.current,
          prevTarget,
          updates as Record<string, unknown>,
        )
      ) {
        dismissUndo()
      }

      const nextQuestions = currentList.map((q, i) => {
        if (i !== index) {
          return q
        }

        const next = {
          ...q,
          ...updates,
          type: getQuestionType(q),
        } as QuestionWithId

        // If the sentence or scrambled chunks changed on a sentence question, re-derive the correct order
        if (
          isSentenceQuestion(next) &&
          (("correctSentence" in updates &&
            updates.correctSentence !== undefined) ||
            ("scrambledChunks" in updates &&
              updates.scrambledChunks !== undefined))
        ) {
          next.correctChunks = deriveCorrectChunks(
            next.correctSentence,
            next.scrambledChunks,
          )
        }

        return next
      })

      questionsRef.current = nextQuestions
      setQuestionsState(nextQuestions)
      clearValidationError(index)
    },
    [clearValidationError, dismissUndo],
  )

  const removeChunk = useCallback(
    (questionIndex: number, chunkIndex: number) => {
      const currentList = questionsRef.current
      const target = currentList.at(questionIndex)

      if (
        !target ||
        !isSentenceQuestion(target) ||
        target.scrambledChunks.length <= 2 ||
        chunkIndex < 0 ||
        chunkIndex >= target.scrambledChunks.length
      ) {
        return
      }

      const removedChunk = target.scrambledChunks[chunkIndex]
      const nextChunks = target.scrambledChunks.filter(
        (_, i) => i !== chunkIndex,
      )
      const nextCorrectChunks = deriveCorrectChunks(
        target.correctSentence,
        nextChunks,
      )
      const nextQuestions = currentList.map((q, i) =>
        i === questionIndex
          ? {
              ...target,
              scrambledChunks: nextChunks,
              correctChunks: nextCorrectChunks,
            }
          : q,
      )

      questionsRef.current = nextQuestions
      setQuestionsState(nextQuestions)
      clearValidationError(questionIndex)

      if (hasChunkRemovalLostContent(removedChunk)) {
        offerUndo({
          reason: "chunkRemoved",
          questionId: target.id,
          chunk: removedChunk,
          index: chunkIndex,
        })
      } else if (
        pendingUndoRef.current &&
        shouldInvalidateUndoOnQuestionUpdate(pendingUndoRef.current, target, {
          scrambledChunks: nextChunks,
        })
      ) {
        dismissUndo()
      }
    },
    [clearValidationError, dismissUndo, offerUndo],
  )

  const removeChoice = useCallback(
    (questionIndex: number, choiceIndex: number) => {
      const currentList = questionsRef.current
      const target = currentList.at(questionIndex)

      if (
        !target ||
        !isChoiceQuestion(target) ||
        target.answers.length <= MIN_ANSWERS ||
        choiceIndex < 0 ||
        choiceIndex >= target.answers.length
      ) {
        return
      }

      const removedAnswer = target.answers[choiceIndex]
      const wasSolution = target.solutions.includes(choiceIndex)
      const nextAnswers = target.answers.filter((_, i) => i !== choiceIndex)
      const remappedSolutions = target.solutions
        .filter((sol) => sol !== choiceIndex)
        .map((sol) => (sol > choiceIndex ? sol - 1 : sol))
      const nextSolutions =
        isSingleQuestion(target) && remappedSolutions.length === 0
          ? [0]
          : remappedSolutions

      const nextQuestions = currentList.map((q, i) =>
        i === questionIndex
          ? {
              ...target,
              answers: nextAnswers,
              solutions: nextSolutions,
            }
          : q,
      )

      questionsRef.current = nextQuestions
      setQuestionsState(nextQuestions)
      clearValidationError(questionIndex)

      if (hasChoiceRemovalLostContent(removedAnswer, wasSolution)) {
        offerUndo({
          reason: "choiceRemoved",
          questionId: target.id,
          answer: removedAnswer,
          index: choiceIndex,
          wasSolution,
        })
      } else if (
        pendingUndoRef.current &&
        shouldInvalidateUndoOnQuestionUpdate(pendingUndoRef.current, target, {
          answers: nextAnswers,
          solutions: nextSolutions,
        })
      ) {
        dismissUndo()
      }
    },
    [clearValidationError, dismissUndo, offerUndo],
  )

  const removeMedia = useCallback(
    (questionIndex: number) => {
      const currentList = questionsRef.current
      const target = currentList.at(questionIndex)

      if (!target?.media) {
        return
      }

      const prevMedia = target.media
      const nextQuestions = currentList.map((q, i) =>
        i === questionIndex
          ? {
              ...q,
              media: undefined,
            }
          : q,
      )

      questionsRef.current = nextQuestions
      setQuestionsState(nextQuestions)
      clearValidationError(questionIndex)

      if (hasMediaRemovalLostContent(prevMedia)) {
        offerUndo({
          reason: "mediaRemoved",
          questionId: target.id,
          media: { ...prevMedia },
        })
      }
    },
    [clearValidationError, offerUndo],
  )

  const applyTimingsToAll = useCallback((cooldown: number, time: number) => {
    const nextQuestions = questionsRef.current.map((q) => ({
      ...q,
      cooldown,
      time,
    }))
    questionsRef.current = nextQuestions
    setQuestionsState(nextQuestions)
  }, [])

  const registerSaveHandler = useCallback((handler: (() => void) | null) => {
    saveHandlerRef.current = handler
  }, [])

  const triggerSave = useCallback(() => {
    saveHandlerRef.current?.()
  }, [])

  const quizzId = initialData?.id ?? null

  const contextValue = useMemo(
    () => ({
      quizzId,
      subject,
      setSubject,
      questions,
      currentIndex,
      currentQuestion,
      setCurrentIndex,
      focusQuestion,
      scrollRequest,
      addQuestion,
      changeQuestionType,
      duplicateQuestion,
      removeQuestion,
      reorderQuestions,
      updateQuestion,
      removeChunk,
      removeChoice,
      removeMedia,
      applyTimingsToAll,
      setQuestions,
      validationErrors,
      setValidationErrors,
      clearValidationError,
      registerSaveHandler,
      triggerSave,
      isDirty,
      hasSaved,
      setHasSaved,
    }),
    [
      quizzId,
      subject,
      setSubject,
      questions,
      currentIndex,
      currentQuestion,
      setCurrentIndex,
      focusQuestion,
      scrollRequest,
      addQuestion,
      changeQuestionType,
      duplicateQuestion,
      removeQuestion,
      reorderQuestions,
      updateQuestion,
      removeChunk,
      removeChoice,
      removeMedia,
      applyTimingsToAll,
      setQuestions,
      validationErrors,
      setValidationErrors,
      clearValidationError,
      registerSaveHandler,
      triggerSave,
      isDirty,
      hasSaved,
      setHasSaved,
    ],
  )

  return (
    <QuizzEditorContext.Provider value={contextValue}>
      {children}
    </QuizzEditorContext.Provider>
  )
}

export const useQuizzEditor = () => {
  const ctx = useContext(QuizzEditorContext)

  if (!ctx) {
    throw new Error("useQuizzEditor must be used inside QuizzEditorProvider")
  }

  return ctx
}

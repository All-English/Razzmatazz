import { QUESTION_TYPES, SCORING_MODES } from "@razzia/common/constants"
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
  isSentenceQuestion,
  isSingleQuestion,
} from "@razzia/common/utils/questions"
import {
  deriveCorrectChunks,
  isValidChunksOrder,
} from "@razzia/web/features/quizz/utils/chunks"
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
  const [hasSaved, setHasSaved] = useState(false)
  const [validationErrors, setValidationErrors] = useState<
    Record<number, string>
  >({})
  const [scrollRequest, setScrollRequest] = useState<ScrollRequest | null>(null)
  const typeDraftsRef = useRef<Map<string, QuestionTypeDrafts>>(new Map())
  const saveHandlerRef = useRef<(() => void) | null>(null)
  const questionsRef = useRef(questions)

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

  const setQuestions = useCallback((nextQuestions: QuestionWithId[]) => {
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
  }, [])

  const addQuestion = useCallback(
    (type?: QuestionType) => {
      const currentList = questionsRef.current
      const active = currentList.at(currentIndex)
      const nextType =
        type ?? (active ? getQuestionType(active) : QUESTION_TYPES.SENTENCE)
      const nextIndex = currentList.length
      const created = createDefaultQuestion(nextType)

      questionsRef.current = [...currentList, created]
      setQuestionsState((prev) => [...prev, created])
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
      const target = questionsRef.current.at(index)

      if (!target) {
        return
      }

      const { question, drafts } = switchQuestionType(
        target,
        nextType,
        typeDraftsRef.current.get(target.id),
      )

      typeDraftsRef.current.set(target.id, drafts)
      setQuestionsState((prev) =>
        prev.map((q, i) => (i === index ? question : q)),
      )
      clearValidationError(index)
    },
    [clearValidationError],
  )

  const duplicateQuestion = useCallback((index: number) => {
    const source = questionsRef.current.at(index)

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

    setQuestionsState((prev) => {
      const next = [...prev]
      next.splice(index + 1, 0, copy)

      return next
    })
    setValidationErrors((prev) => remapErrorsOnDuplicate(prev, index))
    setRawCurrentIndex(index + 1)
    setScrollRequest((prev) => ({
      index: index + 1,
      token: (prev?.token ?? 0) + 1,
    }))
  }, [])

  const removeQuestion = useCallback((index: number) => {
    const currentList = questionsRef.current
    const removed = currentList.at(index)

    if (removed) {
      typeDraftsRef.current.delete(removed.id)
    }

    const nextLength = Math.max(0, currentList.length - 1)

    setQuestionsState((prev) => prev.filter((_, i) => i !== index))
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
  }, [])

  const reorderQuestions = useCallback((from: number, to: number) => {
    if (from === to) {
      return
    }

    setQuestionsState((prev) => {
      if (from < 0 || from >= prev.length || to < 0 || to >= prev.length) {
        return prev
      }

      const next = [...prev]
      const [moved] = next.splice(from, 1)
      next.splice(to, 0, moved)

      return next
    })
    setValidationErrors((prev) => remapErrorsOnReorder(prev, from, to))
    setRawCurrentIndex(to)
  }, [])

  const updateQuestion = useCallback(
    (index: number, updates: QuestionPatch) => {
      setQuestionsState((prev) =>
        prev.map((q, i) => {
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
        }),
      )
      clearValidationError(index)
    },
    [clearValidationError],
  )

  const applyTimingsToAll = useCallback((cooldown: number, time: number) => {
    setQuestionsState((prev) =>
      prev.map((q) => ({
        ...q,
        cooldown,
        time,
      })),
    )
  }, [])

  const registerSaveHandler = useCallback((handler: (() => void) | null) => {
    saveHandlerRef.current = handler
  }, [])

  const triggerSave = useCallback(() => {
    saveHandlerRef.current?.()
  }, [])

  return (
    <QuizzEditorContext.Provider
      value={{
        quizzId: initialData?.id ?? null,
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
      }}
    >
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

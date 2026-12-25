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
  useContext,
  useState,
  useMemo,
  useRef,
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

interface QuizzEditorContextType {
  quizzId: string | null
  subject: string
  setSubject: (_subject: string) => void
  questions: QuestionWithId[]
  currentIndex: number
  currentQuestion: QuestionWithId
  setCurrentIndex: (_index: number) => void
  addQuestion: (_type?: QuestionType) => void
  changeQuestionType: (_index: number, _nextType: QuestionType) => void
  duplicateQuestion: (_index: number) => void
  removeQuestion: (_index: number) => void
  reorderQuestions: (_from: number, _to: number) => void
  updateQuestion: (_index: number, _updates: QuestionPatch) => void
  setQuestions: (_questions: QuestionWithId[]) => void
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
  const [subject, setSubject] = useState(
    initialData?.subject ?? "Untitled Quiz",
  )
  const [questions, setQuestions] = useState<QuestionWithId[]>(
    initialData
      ? initialData.questions.map(toQuestionWithId)
      : [createDefaultQuestion()],
  )
  const [currentIndex, setCurrentIndex] = useState(0)
  const currentQuestion = questions[clampIndex(currentIndex, questions)]
  const [hasSaved, setHasSaved] = useState(false)
  const typeDraftsRef = useRef<Map<string, QuestionTypeDrafts>>(new Map())

  // Track the initial normalized state to determine if the editor is dirty
  const initialNormalizedSubject = useMemo(() => {
    return initialData?.subject ?? "Untitled Quiz"
  }, [initialData])

  const initialNormalizedQuestions = useMemo(() => {
    const sourceQuestions: Question[] = initialData
      ? initialData.questions
      : [
          {
            type: QUESTION_TYPES.SENTENCE,
            prompt: "",
            scrambledChunks: ["", ""],
            correctChunks: ["", ""],
            correctSentence: "",
            cooldown: 5,
            time: 30,
          },
        ]

    return sourceQuestions.map(normalizeQuestion)
  }, [initialData])

  const isDirty = useMemo(() => {
    if (subject !== initialNormalizedSubject) return true
    if (questions.length !== initialNormalizedQuestions.length) return true

    for (let i = 0; i < questions.length; i++) {
      if (
        JSON.stringify(normalizeQuestion(questions[i])) !==
        JSON.stringify(initialNormalizedQuestions[i])
      ) {
        return true
      }
    }

    return false
  }, [subject, initialNormalizedSubject, questions, initialNormalizedQuestions])

  const addQuestion = (type?: QuestionType) => {
    const active = questions[clampIndex(currentIndex, questions)]
    const nextType =
      type ?? (active ? getQuestionType(active) : QUESTION_TYPES.SENTENCE)
    const nextIndex = questions.length

    setQuestions((prev) => [...prev, createDefaultQuestion(nextType)])
    setCurrentIndex(nextIndex)
  }

  const changeQuestionType = (index: number, nextType: QuestionType) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== index) return q

        const { question, drafts } = switchQuestionType(
          q,
          nextType,
          typeDraftsRef.current.get(q.id),
        )

        typeDraftsRef.current.set(q.id, drafts)

        return question
      }),
    )
  }

  const duplicateQuestion = (index: number) => {
    const newId = uuid()

    setQuestions((prev) => {
      const source = prev[index]
      const clonedDrafts = cloneQuestionDrafts(
        typeDraftsRef.current.get(source.id),
      )

      if (clonedDrafts) {
        typeDraftsRef.current.set(newId, clonedDrafts)
      }

      const copy = {
        ...JSON.parse(JSON.stringify(source)),
        id: newId,
      }
      const next = [...prev]
      next.splice(index + 1, 0, copy)

      return next
    })
    setCurrentIndex(index + 1)
  }

  const removeQuestion = (index: number) => {
    const next = questions.filter((_, i) => i !== index)

    setQuestions((prev) => {
      const removed = prev[index]

      if (removed) {
        typeDraftsRef.current.delete(removed.id)
      }

      return prev.filter((_, i) => i !== index)
    })
    setCurrentIndex((current) => {
      if (current < index) {
        return current
      }
      if (current > index) {
        return current - 1
      }

      return clampIndex(current, next)
    })
  }

  const reorderQuestions = (from: number, to: number) => {
    setQuestions((prev) => {
      const next = [...prev]
      const [moved] = next.splice(from, 1)
      next.splice(to, 0, moved)

      return next
    })
    setCurrentIndex(to)
  }

  const updateQuestion = (index: number, updates: QuestionPatch) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== index) return q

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
  }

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
        addQuestion,
        changeQuestionType,
        duplicateQuestion,
        removeQuestion,
        reorderQuestions,
        updateQuestion,
        setQuestions,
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

import type {
  GameResult,
  PlayerAnswerRecord,
  QuestionResult,
  PracticeRoundResult,
} from "@razzia/common/types/game"
import {
  evaluateQuestionAnswer,
  isSentenceQuestion,
} from "@razzia/common/utils/questions"
import {
  createContext,
  useContext,
  useState,
  type PropsWithChildren,
} from "react"

export const isPlayerAnswerPresent = (
  question: QuestionResult,
  pa: PlayerAnswerRecord,
): boolean =>
  isSentenceQuestion(question)
    ? pa.submittedSentence !== null
    : (pa.answerIds != null && pa.answerIds.length > 0) ||
      pa.submittedSentence !== null

export const isPlayerAnswerCorrect = (
  question: QuestionResult,
  pa: PlayerAnswerRecord,
): boolean => {
  if (!isPlayerAnswerPresent(question, pa)) {
    return false
  }

  if (typeof pa.correct === "boolean") {
    return pa.correct
  }

  return evaluateQuestionAnswer(question, {
    submittedSentence: pa.submittedSentence ?? undefined,
    answerIds: pa.answerIds ?? undefined,
  }).correct
}

interface ResultModalContextType {
  result: GameResult
  questionResult?: QuestionResult
  roundResult?: PracticeRoundResult
  questionIndex: number
  total: number
  totalPlayers: number
  answeredCount: number
  correctCount: number
  correctPct: number
  getPlayerPoints: (name: string) => number
  goNext: () => void
  goPrev: () => void
  onClose: () => void
}

const ResultModalContext = createContext<ResultModalContextType | null>(null)

type Props = PropsWithChildren<{
  result: GameResult
  onClose: () => void
}>

export const ResultModalProvider = ({ children, result, onClose }: Props) => {
  const [questionIndex, setQuestionIndex] = useState(0)

  const isPractice = result.mode === "practice"
  const total = isPractice
    ? (result.rounds?.length ?? 0)
    : result.questions.length
  const totalPlayers = result.players.length

  const questionResult = !isPractice
    ? result.questions[questionIndex]
    : undefined
  const roundResult = isPractice ? result.rounds?.[questionIndex] : undefined

  const answeredCount = questionResult
    ? questionResult.playerAnswers.filter((pa) =>
        isPlayerAnswerPresent(questionResult, pa),
      ).length
    : 0

  const correctCount = questionResult
    ? questionResult.playerAnswers.filter((pa) =>
        isPlayerAnswerCorrect(questionResult, pa),
      ).length
    : 0

  const correctPct =
    totalPlayers > 0 ? Math.round((correctCount / totalPlayers) * 100) : 0

  const getPlayerPoints = (name: string) =>
    result.players.find((p) => p.username === name)?.points ?? 0

  const goNext = () => setQuestionIndex((i) => Math.min(i + 1, total - 1))

  const goPrev = () => setQuestionIndex((i) => Math.max(i - 1, 0))

  return (
    <ResultModalContext.Provider
      value={{
        result,
        questionResult,
        roundResult,
        questionIndex,
        total,
        totalPlayers,
        answeredCount,
        correctCount,
        correctPct,
        getPlayerPoints,
        goNext,
        goPrev,
        onClose,
      }}
    >
      {children}
    </ResultModalContext.Provider>
  )
}

export const useResultModal = () => {
  const ctx = useContext(ResultModalContext)

  if (!ctx) {
    throw new Error("useResultModal must be used inside ResultModalProvider")
  }

  return ctx
}

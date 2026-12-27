import type {
  GameResult,
  PlayerAnswerRecord,
  PracticeRoundResult,
  QuestionResult,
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
): boolean => {
  if (isSentenceQuestion(question)) {
    return Boolean(pa.submittedSentence?.trim())
  }

  return (
    (pa.answerIds !== null &&
      pa.answerIds !== undefined &&
      pa.answerIds.length > 0) ||
    Boolean(pa.submittedSentence?.trim())
  )
}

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
  questionTotalPlayers: number
  answeredCount: number
  correctCount: number
  correctPct: number
  getPlayerPoints: (_name: string) => number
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
  const [indexState, setIndexState] = useState<{
    resultId: string
    index: number
  }>({ resultId: result.id, index: 0 })

  const isPractice = result.mode === "practice"
  const total = isPractice
    ? (result.rounds?.length ?? 0)
    : result.questions.length
  const rawIndex = indexState.resultId === result.id ? indexState.index : 0
  const questionIndex = total > 0 ? Math.min(rawIndex, total - 1) : 0
  const totalPlayers = result.players.length

  const questionResult = !isPractice
    ? result.questions.at(questionIndex)
    : undefined
  const roundResult = isPractice ? result.rounds?.at(questionIndex) : undefined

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

  const questionTotalPlayers = questionResult
    ? questionResult.playerAnswers.length || totalPlayers
    : totalPlayers

  const correctPct =
    questionTotalPlayers > 0
      ? Math.min(100, Math.round((correctCount / questionTotalPlayers) * 100))
      : 0

  const getPlayerPoints = (name: string) =>
    result.players.find((p) => p.username === name)?.points ?? 0

  const goNext = () => {
    setIndexState((prev) => {
      const current = prev.resultId === result.id ? prev.index : 0
      const nextIndex = total > 0 ? Math.min(current + 1, total - 1) : 0

      return { resultId: result.id, index: nextIndex }
    })
  }

  const goPrev = () => {
    setIndexState((prev) => {
      const current = prev.resultId === result.id ? prev.index : 0

      return { resultId: result.id, index: Math.max(current - 1, 0) }
    })
  }

  return (
    <ResultModalContext.Provider
      value={{
        result,
        questionResult,
        roundResult,
        questionIndex,
        total,
        totalPlayers,
        questionTotalPlayers,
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

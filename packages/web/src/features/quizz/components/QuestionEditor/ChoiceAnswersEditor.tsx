import { MAX_ANSWERS, MIN_ANSWERS } from "@razzia/common/constants"
import type { ChoiceQuestion } from "@razzia/common/types/game"
import { isSingleQuestion } from "@razzia/common/utils/questions"
import {
  ANSWERS_COLORS,
  ANSWERS_LABELS,
} from "@razzia/web/features/game/utils/constants"
import { useQuizzEditor } from "@razzia/web/features/quizz/contexts/quizz-editor-context"
import clsx from "clsx"
import { AlertTriangle, Check, Minus, Plus } from "lucide-react"
import { useTranslation } from "react-i18next"

interface Props {
  question: ChoiceQuestion
}

const ChoiceAnswersEditor = ({ question }: Props) => {
  const { currentIndex, updateQuestion } = useQuizzEditor()
  const { t } = useTranslation()
  const isSingle = isSingleQuestion(question)

  const handleAnswerChange = (index: number, value: string) => {
    const nextAnswers = [...question.answers]
    nextAnswers[index] = value
    updateQuestion(currentIndex, { answers: nextAnswers })
  }

  const handleToggleSolution = (index: number) => {
    if (isSingle) {
      updateQuestion(currentIndex, { solutions: [index] })

      return
    }

    const exists = question.solutions.includes(index)
    const nextSolutions = exists
      ? question.solutions.filter((sol) => sol !== index)
      : [...question.solutions, index].sort((a, b) => a - b)

    updateQuestion(currentIndex, { solutions: nextSolutions })
  }

  const handleAddChoice = () => {
    if (question.answers.length >= MAX_ANSWERS) {
      return
    }

    updateQuestion(currentIndex, {
      answers: [...question.answers, ""],
    })
  }

  const handleRemoveChoice = () => {
    if (question.answers.length <= MIN_ANSWERS) {
      return
    }

    const nextAnswers = question.answers.slice(0, -1)
    const filteredSolutions = question.solutions.filter(
      (sol) => sol < nextAnswers.length,
    )
    const nextSolutions =
      isSingle && filteredSolutions.length === 0 ? [0] : filteredSolutions

    updateQuestion(currentIndex, {
      answers: nextAnswers,
      solutions: nextSolutions,
    })
  }

  return (
    <div className="z-10 flex flex-col gap-3">
      {/* Header bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex flex-col">
          <label className="text-sm font-semibold text-white drop-shadow-md">
            {t("quizz:choice.answersLabel")} ({question.answers.length})
          </label>
          <span className="text-xs text-white/80 drop-shadow-sm">
            {isSingle
              ? t("quizz:choice.selectOneHint")
              : t("quizz:choice.selectMultipleHint")}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleRemoveChoice}
            disabled={question.answers.length <= MIN_ANSWERS}
            title={t("quizz:choice.removeChoice")}
            aria-label={t("quizz:choice.removeChoice")}
            className="flex size-7 items-center justify-center rounded-lg bg-gray-200 text-gray-600 transition-colors hover:bg-gray-300 disabled:opacity-40"
          >
            <Minus className="size-4" />
          </button>
          <button
            type="button"
            onClick={handleAddChoice}
            disabled={question.answers.length >= MAX_ANSWERS}
            title={t("quizz:choice.addChoice")}
            aria-label={t("quizz:choice.addChoice")}
            className="flex size-7 items-center justify-center rounded-lg bg-gray-200 text-gray-600 transition-colors hover:bg-gray-300 disabled:opacity-40"
          >
            <Plus className="size-4" />
          </button>
        </div>
      </div>

      {/* Choice Grid */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {question.answers.map((answer, i) => {
          const isSelected = question.solutions.includes(i)
          const label = ANSWERS_LABELS[i] ?? String.fromCharCode(65 + i)

          return (
            <div
              key={i}
              className={clsx(
                "flex items-center gap-3 rounded-xl px-4 py-3.5 transition-all",
                ANSWERS_COLORS[i % ANSWERS_COLORS.length],
                isSelected ? "shadow-md ring-3 ring-emerald-400" : "shadow-sm",
              )}
            >
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-black/20 text-sm font-black text-white">
                {label}
              </span>

              <input
                type="text"
                className="min-w-0 flex-1 bg-transparent text-base font-semibold text-white placeholder-white/65 outline-none"
                placeholder={t("quizz:choice.answerPlaceholder", { label })}
                value={answer}
                onChange={(e) => handleAnswerChange(i, e.target.value)}
              />

              <button
                type="button"
                onClick={() => handleToggleSolution(i)}
                aria-pressed={isSelected}
                aria-label={t("quizz:choice.markCorrect")}
                title={t("quizz:choice.markCorrect")}
                className={clsx(
                  "flex size-8 shrink-0 cursor-pointer items-center justify-center border-2 transition-all active:scale-95",
                  isSingle ? "rounded-full" : "rounded-md",
                  isSelected
                    ? "border-white bg-emerald-500 text-white shadow-sm"
                    : "border-white/75 bg-black/15 text-transparent hover:border-white hover:bg-black/25",
                )}
              >
                <Check className="size-4 stroke-[3]" />
              </button>
            </div>
          )
        })}
      </div>

      {question.solutions.length === 0 && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-400/40 bg-amber-500/20 p-3 text-amber-100 backdrop-blur-sm">
          <AlertTriangle className="mt-0.5 size-5 shrink-0 text-amber-300" />
          <p className="text-sm leading-relaxed font-medium">
            {t("quizz:choice.noSolutionWarning")}
          </p>
        </div>
      )}
    </div>
  )
}

export default ChoiceAnswersEditor

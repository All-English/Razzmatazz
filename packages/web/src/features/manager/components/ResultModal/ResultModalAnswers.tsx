import {
  MEDIA_TYPES,
  NO_TIME_LIMIT,
  QUESTION_TYPES,
  SCORING_MODES,
} from "@razzia/common/constants"
import type { QuestionMedia } from "@razzia/common/types/game"
import {
  countChoiceResponses,
  getQuestionType,
  isChoiceQuestion,
  isMultiQuestion,
} from "@razzia/common/utils/questions"
import {
  ANSWERS_COLORS,
  ANSWERS_LABELS,
} from "@razzia/web/features/game/utils/constants"
import { useResultModal } from "@razzia/web/features/manager/contexts/result-modal-context"
import clsx from "clsx"
import { Check, Clock, ImageOff, Music, Trophy, Video, X } from "lucide-react"
import { useTranslation } from "react-i18next"

const MediaPreview = ({ media }: { media?: QuestionMedia }) => {
  if (media?.type === MEDIA_TYPES.IMAGE) {
    return (
      <img
        src={media.url}
        alt=""
        className="h-16 w-auto rounded-md object-contain md:h-full"
      />
    )
  }

  if (media?.type === MEDIA_TYPES.VIDEO) {
    return (
      <div className="flex h-16 w-24 items-center justify-center rounded-lg bg-gray-200 md:h-38 md:w-full">
        <Video className="size-6 text-gray-400 md:size-10" />
      </div>
    )
  }

  if (media?.type === MEDIA_TYPES.AUDIO) {
    return (
      <div className="flex h-16 w-24 items-center justify-center rounded-lg bg-gray-200 md:h-38 md:w-full">
        <Music className="size-6 text-gray-400 md:size-10" />
      </div>
    )
  }

  return (
    <div className="flex h-16 w-24 items-center justify-center rounded-lg bg-gray-200 md:h-38 md:w-full">
      <ImageOff className="size-6 text-gray-400 md:size-10" />
    </div>
  )
}

const ResultModalAnswers = () => {
  const {
    result,
    questionResult,
    roundResult,
    totalPlayers,
    questionTotalPlayers,
    answeredCount,
    correctCount,
  } = useResultModal()
  const { t } = useTranslation()

  if (result.mode === "practice") {
    if (!roundResult) {
      return null
    }

    const completedCount = roundResult.playerResults.length
    const roundTotalPlayers = Math.max(totalPlayers, completedCount)

    return (
      <div className="flex flex-col border-b border-gray-100 md:flex-row">
        <div className="flex shrink-0 flex-row items-center gap-4 border-b border-gray-100 bg-gray-50 p-4 md:w-66 md:flex-col md:justify-center md:border-r md:border-b-0">
          <div className="flex h-16 w-24 items-center justify-center rounded-lg bg-gray-200 md:h-38 md:w-full">
            <Trophy className="size-6 text-amber-500 md:size-10" />
          </div>
        </div>

        <div className="flex min-w-0 flex-1 flex-col justify-center gap-3 overflow-hidden px-4 py-3 md:px-5 md:py-4">
          <p className="text-xl font-bold text-gray-800">
            {t("game:roundLabel", { round: roundResult.round })}
          </p>
          <div className="flex gap-4 text-sm text-gray-600">
            <span>
              {t("manager:result.playerCount", { count: completedCount })}
              {t("manager:result.paginationOf")}
              {roundTotalPlayers}
            </span>
          </div>
        </div>
      </div>
    )
  }

  if (!questionResult) {
    return null
  }

  const noAnswerCount = Math.max(0, questionTotalPlayers - answeredCount)
  const incorrectCount = Math.max(0, answeredCount - correctCount)
  const questionType = getQuestionType(questionResult)
  const choiceCounts = isChoiceQuestion(questionResult)
    ? countChoiceResponses(
        questionResult.playerAnswers
          .filter((pa) => pa.answerIds && pa.answerIds.length > 0)
          .map((pa, idx) => ({
            playerId: `${pa.playerName}-${idx}`,
            answerIds: pa.answerIds ?? undefined,
            points: pa.points ?? 0,
          })),
      )
    : {}

  return (
    <div className="flex flex-col border-b border-gray-100 md:flex-row">
      <div className="flex shrink-0 flex-row items-center gap-4 border-b border-gray-100 bg-gray-50 p-4 md:w-66 md:flex-col md:justify-center md:border-r md:border-b-0">
        <MediaPreview media={questionResult.media} />
        <div className="flex items-center gap-1.5 text-xs text-gray-500">
          <Clock className="size-3.5" />
          <span>
            {questionResult.time === NO_TIME_LIMIT
              ? "∞"
              : `${questionResult.time}${t("manager:result.timeLimitSuffix")}`}
          </span>
        </div>
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-3 overflow-hidden px-4 py-3 md:px-5 md:py-4">
        {/* Prompt & Type Badge */}
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-base font-semibold text-gray-800">
            {questionResult.prompt}
          </p>
          {isChoiceQuestion(questionResult) && (
            <span
              className={clsx(
                "rounded-full px-2 py-0.5 text-[11px] font-semibold",
                questionType === QUESTION_TYPES.MULTI
                  ? "bg-emerald-50 text-emerald-700"
                  : "bg-sky-50 text-sky-700",
              )}
            >
              {t(`game:questionTypes.${questionType}`)}
            </span>
          )}
          {isMultiQuestion(questionResult) && (
            <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-600">
              {t(
                `quizz:scoringMode.${questionResult.options?.scoringMode ?? SCORING_MODES.BALANCED}`,
              )}
            </span>
          )}
        </div>

        {isChoiceQuestion(questionResult) ? (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {questionResult.answers.map((answer, i) => {
              const isSolution = questionResult.solutions.includes(i)
              const picks = choiceCounts[i] ?? 0
              const label = ANSWERS_LABELS[i] ?? String.fromCharCode(65 + i)

              return (
                <div
                  key={i}
                  className={clsx(
                    "flex items-center gap-2.5 rounded-lg border px-3 py-2",
                    isSolution
                      ? "border-emerald-300 bg-emerald-50"
                      : "border-gray-200 bg-gray-50",
                  )}
                >
                  <span
                    className={clsx(
                      "flex size-6 shrink-0 items-center justify-center rounded-md text-xs font-bold",
                      ANSWERS_COLORS[i % ANSWERS_COLORS.length],
                    )}
                  >
                    {label}
                  </span>
                  <span
                    className={clsx(
                      "min-w-0 flex-1 truncate text-sm font-medium",
                      isSolution ? "text-emerald-800" : "text-gray-700",
                    )}
                    title={answer}
                  >
                    {answer}
                  </span>
                  {isSolution && (
                    <Check className="size-4 shrink-0 text-emerald-600" />
                  )}
                  <span
                    className={clsx(
                      "shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums",
                      isSolution
                        ? "bg-emerald-200/70 text-emerald-800"
                        : "bg-gray-200 text-gray-600",
                    )}
                  >
                    {picks}
                  </span>
                </div>
              )
            })}
          </div>
        ) : (
          <>
            {/* Correct Sentence */}
            <div className="rounded-lg bg-emerald-50 px-3 py-2">
              <p className="text-sm font-bold text-emerald-700">
                ✅ {questionResult.correctSentence}
              </p>
            </div>

            {/* Scrambled Chunks */}
            <div className="flex flex-wrap gap-1">
              {questionResult.scrambledChunks.map((chunk, i) => (
                <span
                  key={i}
                  className="rounded bg-gray-200 px-2 py-0.5 text-xs font-medium text-gray-600"
                >
                  {chunk}
                </span>
              ))}
            </div>
          </>
        )}

        {/* Summary */}
        <div className="flex gap-4 text-sm">
          <span className="flex items-center gap-1 text-green-600">
            <Check className="size-3.5" />
            {correctCount} {t("manager:result.table.correct")}
          </span>
          <span className="flex items-center gap-1 text-red-500">
            <X className="size-3.5" />
            {incorrectCount} {t("manager:result.table.incorrect")}
          </span>
          {noAnswerCount > 0 && (
            <span className="text-gray-400">
              {noAnswerCount} {t("manager:result.noAnswer")}
            </span>
          )}
        </div>
      </div>
    </div>
  )
}

export default ResultModalAnswers

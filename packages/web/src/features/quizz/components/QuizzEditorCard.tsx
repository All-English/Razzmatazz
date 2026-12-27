import { MEDIA_TYPES, QUESTION_TYPES } from "@razzia/common/constants"
import type { QuestionMedia } from "@razzia/common/types/game"
import {
  getQuestionType,
  hasSentenceMismatch,
  isChoiceQuestion,
} from "@razzia/common/utils/questions"
import AlertDialog from "@razzia/web/components/AlertDialog"
import { type QuestionWithId } from "@razzia/web/features/quizz/contexts/quizz-editor-context"
import clsx from "clsx"
import {
  AlertCircle,
  AlertTriangle,
  Check,
  Copy,
  Music,
  Trash2,
  Video,
} from "lucide-react"
import { memo } from "react"
import { useTranslation } from "react-i18next"
import { twMerge } from "tailwind-merge"

const CHUNK_MINI_COLORS = [
  "bg-[#E69F00]",
  "bg-[#56B4E9]",
  "bg-[#3DBFA0]",
  "bg-[#CC79A7]",
]

const TYPE_BADGE_STYLES = {
  [QUESTION_TYPES.SENTENCE]: "bg-indigo-50 text-indigo-600",
  [QUESTION_TYPES.SINGLE]: "bg-sky-50 text-sky-600",
  [QUESTION_TYPES.MULTI]: "bg-emerald-50 text-emerald-700",
} as const

const TYPE_BADGE_LABEL_KEYS = {
  [QUESTION_TYPES.SENTENCE]: "quizz:questionType.shortSentence",
  [QUESTION_TYPES.SINGLE]: "quizz:questionType.shortSingle",
  [QUESTION_TYPES.MULTI]: "quizz:questionType.shortMulti",
} as const

const SlideMedia = ({ media }: { media?: QuestionMedia }) => {
  if (media?.type === MEDIA_TYPES.IMAGE) {
    return (
      <img
        src={media.url}
        alt=""
        className="mx-auto max-h-14 w-auto rounded-md"
      />
    )
  }

  if (media?.type === MEDIA_TYPES.VIDEO) {
    return <Video className="mx-auto size-10 text-gray-400" />
  }

  if (media?.type === MEDIA_TYPES.AUDIO) {
    return <Music className="mx-auto size-10 text-gray-400" />
  }

  return null
}

interface Props {
  question: QuestionWithId
  index: number
  isActive: boolean
  canDelete: boolean
  validationError?: string
  onSelect: (_index: number) => void
  onDelete: (_index: number) => void
  onDuplicate: (_index: number) => void
}

const QuizzEditorCard = memo(
  ({
    question,
    index,
    isActive,
    canDelete,
    validationError,
    onSelect,
    onDelete,
    onDuplicate,
  }: Props) => {
    const { t } = useTranslation()
    const questionType = getQuestionType(question)
    const isMismatched = hasSentenceMismatch(question)
    const hasValidationError = Boolean(validationError)

    return (
      <div
        onClick={() => onSelect(index)}
        className={twMerge(
          clsx(
            "group relative flex h-36 cursor-pointer flex-col justify-between gap-1 rounded-lg border-2 border-gray-200 bg-white px-6 py-2 transition-shadow",
            {
              "border-indigo-600":
                isActive && !isMismatched && !hasValidationError,
              "border-amber-400 bg-amber-50/20":
                isMismatched && !hasValidationError && !isActive,
              "border-amber-500 bg-amber-50/20":
                isMismatched && !hasValidationError && isActive,
              "border-red-500 bg-red-50/30 ring-2 ring-red-400/50":
                hasValidationError && !isActive,
              "border-red-600 bg-red-50/25 ring-2 ring-red-500/60":
                hasValidationError && isActive,
            },
          ),
        )}
      >
        <div className="absolute top-2 left-2 flex items-center gap-1">
          <span className="text-xs font-semibold text-gray-400">
            {index + 1}
          </span>
          <span
            className={clsx(
              "rounded px-1.5 py-0.5 text-[10px] leading-none font-bold",
              TYPE_BADGE_STYLES[questionType],
            )}
          >
            {t(TYPE_BADGE_LABEL_KEYS[questionType])}
          </span>
          {isMismatched && (
            <span
              title={t("quizz:mismatchWarning")}
              aria-label={t("quizz:mismatchWarning")}
              className="inline-flex items-center"
            >
              <AlertTriangle className="size-3.5 text-amber-500" />
            </span>
          )}
          {hasValidationError && (
            <span
              title={validationError}
              aria-label={validationError}
              className="inline-flex items-center gap-0.5 rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] leading-none font-bold text-white shadow-xs"
            >
              <AlertCircle className="size-3 shrink-0" />
            </span>
          )}
        </div>
        <p className="mt-3 truncate text-center text-xs font-semibold text-gray-700">
          {question.prompt || t("quizz:noQuestionYet")}
        </p>

        <SlideMedia media={question.media} />

        {/* Answer indicator */}
        {isChoiceQuestion(question) ? (
          <div className="grid grid-cols-2 gap-1">
            {question.answers.map((_, i) => {
              const isSolution = question.solutions.includes(i)

              return (
                <div
                  key={i}
                  className={clsx(
                    "relative flex h-3.5 items-center justify-end rounded-sm px-1",
                    CHUNK_MINI_COLORS[i % CHUNK_MINI_COLORS.length],
                  )}
                >
                  {isSolution && (
                    <span className="flex size-2.5 items-center justify-center rounded-full bg-emerald-500 text-white shadow-xs">
                      <Check className="size-2 stroke-[4]" />
                    </span>
                  )}
                </div>
              )
            })}
          </div>
        ) : (
          <div className="flex flex-wrap justify-center gap-1">
            {question.scrambledChunks.slice(0, 4).map((_, i) => (
              <div
                key={i}
                className={`h-3 flex-1 rounded-sm ${CHUNK_MINI_COLORS[i % CHUNK_MINI_COLORS.length]}`}
              />
            ))}
            {question.scrambledChunks.length > 4 && (
              <span className="text-[10px] text-gray-400">
                +{question.scrambledChunks.length - 4}
              </span>
            )}
          </div>
        )}

        <div className="absolute top-1.5 right-1.5 flex gap-1 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onDuplicate(index)
            }}
            title={t("quizz:question.duplicateQuestion", "Duplicate Question")}
            aria-label={t(
              "quizz:question.duplicateQuestion",
              "Duplicate Question",
            )}
            className="rounded-sm bg-white p-1 text-gray-400 hover:bg-indigo-50 hover:text-indigo-600"
          >
            <Copy className="size-3.5" />
          </button>

          {canDelete && (
            <AlertDialog
              trigger={
                <button
                  type="button"
                  onClick={(e) => e.stopPropagation()}
                  aria-label={t("quizz:question.deleteQuestion")}
                  className="rounded-sm bg-white p-1 text-gray-400 hover:bg-red-50 hover:text-red-500"
                >
                  <Trash2 className="size-3.5" />
                </button>
              }
              title={t("quizz:question.deleteQuestion")}
              description={t("quizz:question.deleteQuestionConfirm")}
              confirmLabel={t("common:delete")}
              onConfirm={() => onDelete(index)}
            />
          )}
        </div>
      </div>
    )
  },
)

QuizzEditorCard.displayName = "QuizzEditorCard"

export default QuizzEditorCard

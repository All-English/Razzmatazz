import * as Switch from "@radix-ui/react-switch"
import {
  NO_TIME_LIMIT,
  QUESTION_TYPES,
  SCORING_MODES,
} from "@razzia/common/constants"
import type { QuestionType, ScoringMode } from "@razzia/common/types/game"
import {
  getQuestionType,
  isMultiQuestion,
} from "@razzia/common/utils/questions"
import ConfigField from "@razzia/web/features/quizz/components/QuestionEditor/QuestionEditorConfig/ConfigField"
import ConfigNumberInput from "@razzia/web/features/quizz/components/QuestionEditor/QuestionEditorConfig/ConfigNumberInput"
import ConfigSection from "@razzia/web/features/quizz/components/QuestionEditor/QuestionEditorConfig/ConfigSection"
import { useQuizzEditor } from "@razzia/web/features/quizz/contexts/quizz-editor-context"
import clsx from "clsx"
import {
  AlignLeft,
  CheckCheck,
  CheckSquare,
  CircleDot,
  Clock,
  Timer,
} from "lucide-react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

const DEFAULT_TIME = 20
const MAX_COOLDOWN = 60
const MAX_ANSWER_TIME = 600

const QUESTION_TYPE_OPTIONS: Array<{
  value: QuestionType
  labelKey: string
  icon: typeof AlignLeft
}> = [
  {
    value: QUESTION_TYPES.SENTENCE,
    labelKey: "quizz:questionType.sentence",
    icon: AlignLeft,
  },
  {
    value: QUESTION_TYPES.SINGLE,
    labelKey: "quizz:questionType.single",
    icon: CircleDot,
  },
  {
    value: QUESTION_TYPES.MULTI,
    labelKey: "quizz:questionType.multi",
    icon: CheckSquare,
  },
]

const SCORING_MODE_OPTIONS: Array<{
  value: ScoringMode
  labelKey: string
  hintKey: string
}> = [
  {
    value: SCORING_MODES.STRICT,
    labelKey: "quizz:scoringMode.strict",
    hintKey: "quizz:scoringMode.strictHint",
  },
  {
    value: SCORING_MODES.BALANCED,
    labelKey: "quizz:scoringMode.balanced",
    hintKey: "quizz:scoringMode.balancedHint",
  },
  {
    value: SCORING_MODES.LENIENT,
    labelKey: "quizz:scoringMode.lenient",
    hintKey: "quizz:scoringMode.lenientHint",
  },
]

const QuestionEditorConfig = () => {
  const {
    questions,
    currentQuestion,
    currentIndex,
    updateQuestion,
    applyTimingsToAll,
    changeQuestionType,
  } = useQuizzEditor()
  const { t } = useTranslation()
  const questionType = getQuestionType(currentQuestion)
  const isTimeLimitEnabled = currentQuestion.time !== NO_TIME_LIMIT
  const currentScoringMode: ScoringMode = isMultiQuestion(currentQuestion)
    ? (currentQuestion.options?.scoringMode ?? SCORING_MODES.BALANCED)
    : SCORING_MODES.BALANCED

  const handleUpdateQuestion =
    (key: "cooldown" | "time") => (value: number) => {
      updateQuestion(currentIndex, { [key]: value })
    }

  const handleToggleTimeLimit = (checked: boolean) => {
    updateQuestion(currentIndex, {
      time: checked ? DEFAULT_TIME : NO_TIME_LIMIT,
    })
  }

  const handleApplyTimingsToAll = () => {
    applyTimingsToAll(currentQuestion.cooldown, currentQuestion.time)
    toast.success(
      t("quizz:question.config.appliedTimingsToAll", {
        count: questions.length,
      }),
    )
  }

  const handleChangeScoringMode = (scoringMode: ScoringMode) => {
    updateQuestion(currentIndex, {
      options: { scoringMode },
    })
  }

  return (
    <aside className="z-10 m-3 flex max-h-[calc(100%-1.5rem)] w-68 shrink-0 flex-col gap-6 self-start overflow-auto rounded-xl bg-white p-4 shadow-sm">
      <ConfigSection title={t("quizz:questionType.label")}>
        <div className="flex flex-col gap-2">
          {QUESTION_TYPE_OPTIONS.map(({ value, labelKey, icon: Icon }) => {
            const isSelected = questionType === value

            return (
              <button
                key={value}
                type="button"
                onClick={() => changeQuestionType(currentIndex, value)}
                aria-pressed={isSelected}
                className={clsx(
                  "flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-left text-sm font-semibold transition-colors",
                  isSelected
                    ? "border-indigo-500 bg-indigo-50 text-indigo-700"
                    : "border-gray-200 bg-white text-gray-600 hover:border-gray-300 hover:bg-gray-50",
                )}
              >
                <Icon className="size-4 shrink-0" />
                <span>{t(labelKey)}</span>
              </button>
            )
          })}
        </div>
      </ConfigSection>

      {questionType === QUESTION_TYPES.MULTI && (
        <ConfigSection title={t("quizz:scoringMode.label")}>
          <div className="flex flex-col gap-2">
            {SCORING_MODE_OPTIONS.map(({ value, labelKey, hintKey }) => {
              const isSelected = currentScoringMode === value

              return (
                <button
                  key={value}
                  type="button"
                  onClick={() => handleChangeScoringMode(value)}
                  aria-pressed={isSelected}
                  className={clsx(
                    "flex cursor-pointer flex-col gap-0.5 rounded-lg border px-3 py-2 text-left transition-colors",
                    isSelected
                      ? "border-emerald-500 bg-emerald-50 text-emerald-800"
                      : "border-gray-200 bg-white text-gray-700 hover:border-gray-300 hover:bg-gray-50",
                  )}
                >
                  <span className="text-sm font-semibold">{t(labelKey)}</span>
                  <span
                    className={clsx(
                      "text-xs leading-snug",
                      isSelected ? "text-emerald-700/80" : "text-gray-400",
                    )}
                  >
                    {t(hintKey)}
                  </span>
                </button>
              )
            })}
          </div>
        </ConfigSection>
      )}

      <ConfigSection title={t("quizz:question.config.timings")}>
        <ConfigField>
          <ConfigField.Label
            icon={<Clock className="size-4" />}
            label={t("quizz:question.config.questionDisplay")}
          />
          <ConfigNumberInput
            key={`${currentQuestion.id}-cooldown`}
            value={currentQuestion.cooldown}
            min={3}
            max={MAX_COOLDOWN}
            onChange={handleUpdateQuestion("cooldown")}
          />
          <ConfigField.Description>
            {t("quizz:question.config.questionDisplayHint")}
          </ConfigField.Description>
        </ConfigField>

        <ConfigField>
          <ConfigField.Label
            icon={<Timer className="size-4" />}
            label={t("quizz:question.config.answerTime")}
            unit={isTimeLimitEnabled ? "sec" : ""}
            action={
              <Switch.Root
                checked={isTimeLimitEnabled}
                onCheckedChange={handleToggleTimeLimit}
                className="data-[state=checked]:bg-primary focus-visible:outline-primary relative h-5 w-9 cursor-pointer rounded-full bg-gray-200 transition-colors focus-visible:outline-2"
              >
                <Switch.Thumb className="block size-4 translate-x-0.5 rounded-full bg-white shadow-sm transition-transform data-[state=checked]:translate-x-4.5" />
              </Switch.Root>
            }
          />
          {isTimeLimitEnabled && (
            <ConfigNumberInput
              key={`${currentQuestion.id}-time`}
              value={currentQuestion.time}
              min={5}
              max={MAX_ANSWER_TIME}
              onChange={handleUpdateQuestion("time")}
            />
          )}
          <ConfigField.Description>
            {isTimeLimitEnabled
              ? t("quizz:question.config.answerTimeHint")
              : t("quizz:question.config.noTimeLimitHint")}
          </ConfigField.Description>
        </ConfigField>

        <button
          type="button"
          onClick={handleApplyTimingsToAll}
          disabled={questions.length <= 1}
          className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-xs font-semibold text-gray-700 transition-colors hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 disabled:cursor-not-allowed disabled:opacity-45"
        >
          <CheckCheck className="size-3.5 shrink-0" />
          <span>{t("quizz:question.config.applyToAll")}</span>
        </button>
      </ConfigSection>
    </aside>
  )
}

export default QuestionEditorConfig

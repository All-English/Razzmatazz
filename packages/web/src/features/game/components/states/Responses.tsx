import { QUESTION_TYPES } from "@razzia/common/constants"
import type { ManagerStatusDataMap } from "@razzia/common/types/game/status"
import QuestionMedia from "@razzia/web/components/QuestionMedia"
import AnswerButton from "@razzia/web/features/game/components/AnswerButton"
import { useAudioStore } from "@razzia/web/features/game/stores/audio"
import {
  ANSWERS_COLORS,
  ANSWERS_LABELS,
  SFX,
} from "@razzia/web/features/game/utils/constants"
import clsx from "clsx"
import { Check, CheckSquare, CircleDot, X } from "lucide-react"
import { motion } from "motion/react"
import { useEffect, useRef } from "react"
import { useTranslation } from "react-i18next"
import useSound from "use-sound"

interface Props {
  data: ManagerStatusDataMap["SHOW_RESPONSES"]
}

const Responses = ({
  data: {
    questionType = QUESTION_TYPES.SENTENCE,
    prompt,
    correctSentence = "",
    scrambledChunks = [],
    answers = [],
    solutions = [],
    responses = {},
    media,
    correctCount,
    totalCount,
  },
}: Props) => {
  const { t } = useTranslation()

  const [sfxResults, { duration }] = useSound(SFX.RESULTS_SOUND, {
    volume: 0.2,
    onload: () => {
      useAudioStore.getState().syncHowler()
    },
  })
  const playedKeyRef = useRef<string | null>(null)
  const responseKey = `${prompt}:${correctCount}:${totalCount}`

  useEffect(() => {
    if (duration === null || playedKeyRef.current === responseKey) {
      return
    }

    playedKeyRef.current = responseKey
    useAudioStore.getState().syncHowler()
    sfxResults()
  }, [duration, sfxResults, responseKey])

  const incorrectCount = Math.max(0, totalCount - correctCount)
  const correctPct =
    totalCount > 0
      ? Math.min(
          100,
          Math.max(0, Math.round((correctCount / totalCount) * 100)),
        )
      : 0
  const incorrectPct = 100 - correctPct

  const isChoice =
    questionType === QUESTION_TYPES.SINGLE ||
    questionType === QUESTION_TYPES.MULTI
  const isMulti = questionType === QUESTION_TYPES.MULTI

  if (isChoice) {
    const maxCount = Math.max(
      1,
      ...answers.map((_, index) => responses[index] ?? 0),
    )

    return (
      <div className="flex h-full flex-1 flex-col justify-between">
        <div className="mx-auto inline-flex h-full w-full max-w-7xl flex-1 flex-col items-center justify-center gap-6 px-4 py-6 md:gap-8">
          <div
            className={clsx(
              "inline-flex items-center gap-2 rounded-full border px-4 py-1.5 text-xs font-black tracking-widest uppercase shadow-md backdrop-blur-md md:text-sm",
              isMulti
                ? "border-sky-300/45 bg-sky-500/25 text-sky-100"
                : "border-white/25 bg-white/10 text-white/90",
            )}
          >
            {isMulti ? (
              <CheckSquare className="size-4 shrink-0" />
            ) : (
              <CircleDot className="size-4 shrink-0" />
            )}
            <span>
              {isMulti
                ? t("game:questionTypes.multi", "Multi-Select")
                : t("game:questionTypes.single", "Multiple Choice")}
            </span>
          </div>

          {/* Prompt */}
          <h2 className="max-w-4xl text-center text-2xl leading-tight font-black break-words text-white drop-shadow-2xl md:text-4xl lg:text-5xl">
            {prompt}
          </h2>

          <QuestionMedia media={media} alt={prompt} autoPlay={false} />

          {/* Animated A/B/C/D Distribution Bar Chart */}
          <div className="w-full max-w-4xl rounded-3xl border border-white/10 bg-black/35 px-4 pt-6 pb-5 shadow-2xl backdrop-blur-xl sm:px-8">
            <div className="flex items-end justify-center gap-4 sm:gap-8 md:gap-12">
              {answers.map((_, index) => {
                const count = responses[index] ?? 0
                const isCorrect = solutions.includes(index)
                const label =
                  ANSWERS_LABELS[index] ?? String.fromCharCode(65 + index)
                const targetHeightPct =
                  count > 0 ? Math.max(10, (count / maxCount) * 100) : 0

                return (
                  <div
                    key={index}
                    className="flex max-w-36 min-w-0 flex-1 flex-col items-center gap-2"
                  >
                    <div className="flex min-h-8 items-center justify-center gap-1.5">
                      {isCorrect && (
                        <span
                          className="flex size-6 items-center justify-center rounded-full bg-emerald-500 text-white shadow-md md:size-7"
                          aria-hidden="true"
                        >
                          <Check className="size-4 stroke-[3.5]" />
                        </span>
                      )}
                      <span className="text-xl font-black text-white tabular-nums drop-shadow md:text-3xl">
                        {count}
                      </span>
                    </div>

                    <div className="flex h-36 w-full items-end rounded-t-xl bg-white/5 sm:h-44 md:h-52">
                      <motion.div
                        initial={{ height: "4px" }}
                        animate={{
                          height: count > 0 ? `${targetHeightPct}%` : "6px",
                        }}
                        transition={{
                          type: "spring",
                          stiffness: 180,
                          damping: 22,
                          delay: index * 0.06,
                        }}
                        className={clsx(
                          "w-full rounded-t-xl shadow-lg",
                          ANSWERS_COLORS[index % ANSWERS_COLORS.length],
                          isCorrect ? "ring-2 ring-emerald-300" : "opacity-60",
                        )}
                      />
                    </div>

                    <span
                      className={clsx(
                        "flex size-8 items-center justify-center rounded-lg text-sm font-black shadow-md md:size-10 md:text-lg",
                        ANSWERS_COLORS[index % ANSWERS_COLORS.length],
                        !isCorrect && "opacity-60",
                      )}
                    >
                      {label}
                    </span>
                  </div>
                )
              })}
            </div>
          </div>

          {/* Choice Reveal Cards */}
          <div className="grid w-full max-w-5xl grid-cols-1 gap-3 sm:grid-cols-2 md:gap-4">
            {answers.map((answer, index) => {
              const isCorrect = solutions.includes(index)

              return (
                <AnswerButton
                  key={index}
                  label={
                    ANSWERS_LABELS[index] ?? String.fromCharCode(65 + index)
                  }
                  large
                  correct={isCorrect}
                  disabled
                  className={clsx(
                    "cursor-default",
                    ANSWERS_COLORS[index % ANSWERS_COLORS.length],
                    isCorrect
                      ? "shadow-2xl ring-4 ring-emerald-300"
                      : "opacity-50",
                  )}
                >
                  {answer}
                </AnswerButton>
              )
            })}
          </div>

          {/* Compact Summary Footer */}
          <div className="flex flex-wrap items-center justify-center gap-4 rounded-2xl border border-white/10 bg-black/35 px-6 py-3 text-lg font-black text-white shadow-xl backdrop-blur-md md:gap-6 md:text-2xl">
            <div className="flex items-center gap-2">
              <div className="flex size-8 items-center justify-center rounded-full bg-emerald-500 shadow md:size-9">
                <Check className="size-5 stroke-[3] text-white" />
              </div>
              <span className="tabular-nums">{correctCount}</span>
            </div>
            <span className="text-white/30">/</span>
            <span className="text-base font-bold tracking-widest text-white/75 uppercase tabular-nums md:text-lg">
              {totalCount} {t("game:totalSubmissions")}
            </span>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="flex h-full flex-1 flex-col justify-between">
      <div className="mx-auto inline-flex h-full w-full max-w-7xl flex-1 flex-col items-center justify-center gap-10 px-4">
        {/* Prompt */}
        <h2 className="text-center text-2xl leading-tight font-black text-white drop-shadow-2xl md:text-4xl lg:text-5xl">
          {prompt}
        </h2>

        <QuestionMedia media={media} alt={prompt} autoPlay={false} />

        {/* Correct Sentence Card */}
        <div className="rounded-[2.5rem] border-4 border-emerald-400/50 bg-emerald-500 p-1 shadow-2xl backdrop-blur-xl">
          <div className="rounded-[2.2rem] bg-black/10 px-12 py-8">
            <p className="text-center text-3xl font-black tracking-tight text-white drop-shadow-md md:text-5xl lg:text-6xl">
              {correctSentence}
            </p>
          </div>
        </div>

        {/* Scrambled Chunks (reference) */}
        <div className="flex flex-wrap items-center justify-center gap-3">
          {scrambledChunks.map((chunk, i) => (
            <span
              key={i}
              className="rounded-2xl border border-white/5 bg-white/10 px-6 py-3 text-lg font-black text-white/50 backdrop-blur-md"
            >
              {chunk}
            </span>
          ))}
        </div>

        {/* Results Stats */}
        <div className="mt-6 w-full max-w-3xl">
          <div className="mb-4 flex justify-between px-2 text-2xl font-black text-white md:text-4xl">
            <div className="flex items-center gap-4">
              <div className="flex size-10 items-center justify-center rounded-full bg-emerald-500 shadow-lg md:size-14">
                <Check className="size-6 text-white md:size-10" />
              </div>
              <span>{correctCount}</span>
            </div>
            <div className="flex items-center gap-4">
              <span>{incorrectCount}</span>
              <div className="flex size-10 items-center justify-center rounded-full bg-red-500 shadow-lg md:size-14">
                <X className="size-6 text-white md:size-10" />
              </div>
            </div>
          </div>

          <div className="flex h-12 w-full overflow-hidden rounded-full border border-white/5 bg-black/40 p-1 shadow-inner">
            {correctCount > 0 && (
              <div
                className={clsx(
                  "flex items-center justify-center bg-emerald-500 text-xl font-black text-white transition-all duration-700 md:text-2xl",
                  incorrectCount === 0 ? "rounded-full" : "rounded-l-full",
                )}
                style={{
                  width: `${correctPct}%`,
                  borderRight:
                    incorrectCount > 0 ? "4px solid rgba(0,0,0,0.2)" : "none",
                }}
              >
                {correctPct >= 12 ? `${correctPct}%` : null}
              </div>
            )}
            {incorrectCount > 0 && (
              <div
                className={clsx(
                  "flex items-center justify-center bg-red-500 text-xl font-black text-white transition-all duration-700 md:text-2xl",
                  correctCount === 0 ? "rounded-full" : "rounded-r-full",
                )}
                style={{ width: `${incorrectPct}%` }}
              >
                {incorrectPct >= 12 ? `${incorrectPct}%` : null}
              </div>
            )}
          </div>
          <p className="mt-4 text-center text-lg font-bold tracking-widest text-white/40 uppercase">
            {totalCount} {t("game:totalSubmissions")}
          </p>
        </div>
      </div>
    </div>
  )
}

export default Responses

import { QUESTION_TYPES } from "@razzia/common/constants"
import type { CommonStatusDataMap } from "@razzia/common/types/game/status"
import QuestionMedia from "@razzia/web/components/QuestionMedia"
import { useAudioStore } from "@razzia/web/features/game/stores/audio"
import { SFX } from "@razzia/web/features/game/utils/constants"
import clsx from "clsx"
import { CheckSquare, CircleDot } from "lucide-react"
import { useEffect, useRef } from "react"
import { useTranslation } from "react-i18next"
import useSound from "use-sound"

interface Props {
  data: CommonStatusDataMap["SHOW_QUESTION"]
  manager?: boolean
}

const CHUNK_PREVIEW_COLORS = [
  "bg-[#B45309]/90",
  "bg-[#0369A1]/90",
  "bg-[#0F766E]/90",
  "bg-[#BE185D]/90",
  "bg-[#7E22CE]/90",
  "bg-[#B91C1C]/90",
  "bg-[#15803D]/90",
  "bg-[#A16207]/90",
]

const Question = ({
  data: {
    questionType = QUESTION_TYPES.SENTENCE,
    prompt,
    scrambledChunks = [],
    media,
    cooldown,
  },
  manager,
}: Props) => {
  const { t } = useTranslation()
  const [sfxShow, { duration }] = useSound(SFX.SHOW_SOUND, {
    volume: 0.5,
    onload: () => {
      useAudioStore.getState().syncHowler()
    },
  })
  const playedKeyRef = useRef<string | null>(null)
  const questionKey = `${questionType}:${prompt}:${cooldown}`

  useEffect(() => {
    if (duration === null || playedKeyRef.current === questionKey) {
      return
    }

    playedKeyRef.current = questionKey
    useAudioStore.getState().syncHowler()
    sfxShow()
  }, [duration, sfxShow, questionKey])

  const isChoice =
    questionType === QUESTION_TYPES.SINGLE ||
    questionType === QUESTION_TYPES.MULTI
  const isMulti = questionType === QUESTION_TYPES.MULTI

  return (
    <section className="relative mx-auto flex h-full w-full max-w-7xl flex-1 flex-col items-center px-6">
      <div className="flex flex-1 flex-col items-center justify-center gap-10">
        {isChoice && (
          <div
            className={clsx(
              "anim-show inline-flex items-center gap-2 rounded-full border px-4 py-1.5 text-xs font-black tracking-widest uppercase shadow-lg backdrop-blur-md md:text-sm",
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
        )}

        {/* Prompt */}
        <h2 className="anim-show text-center text-3xl leading-tight font-black break-words text-white drop-shadow-[0_10px_10px_rgba(0,0,0,0.5)] md:text-4xl lg:text-5xl">
          {prompt}
        </h2>

        <QuestionMedia media={media} alt={prompt} autoPlay={Boolean(manager)} />

        {/* Scrambled chunks preview (sentence questions only) */}
        {questionType === QUESTION_TYPES.SENTENCE &&
          scrambledChunks.length > 0 && (
            <div className="flex flex-wrap items-center justify-center gap-4">
              {scrambledChunks.map((chunk, i) => (
                <span
                  key={i}
                  className={`anim-show rounded-2xl border-b-4 border-black/20 px-6 py-4 text-lg font-black text-white shadow-2xl md:text-2xl lg:text-4xl ${CHUNK_PREVIEW_COLORS[i % CHUNK_PREVIEW_COLORS.length]}`}
                  style={{ animationDelay: `${i * 0.1}s` }}
                >
                  {chunk}
                </span>
              ))}
            </div>
          )}
      </div>

      <div className="mb-20 w-full px-4">
        <div
          className="bg-primary h-6 rounded-full border-2 border-white/20 shadow-lg"
          style={{ animation: `progressBar ${cooldown}s linear forwards` }}
        ></div>
      </div>
    </section>
  )
}

export default Question

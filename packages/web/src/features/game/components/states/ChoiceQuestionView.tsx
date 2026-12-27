import {
  EVENTS,
  MEDIA_TYPES,
  NO_TIME_LIMIT,
  PRACTICE_MODE_TIME,
  QUESTION_TYPES,
} from "@razzia/common/constants"
import type {
  QuestionMediaType,
  RacePenaltyMode,
} from "@razzia/common/types/game"
import type { CommonStatusDataMap } from "@razzia/common/types/game/status"
import QuestionMedia from "@razzia/web/components/QuestionMedia"
import AnswerButton from "@razzia/web/features/game/components/AnswerButton"
import {
  useEvent,
  useSocket,
} from "@razzia/web/features/game/contexts/socket-context"
import { useAudioStore } from "@razzia/web/features/game/stores/audio"
import { usePlayerStore } from "@razzia/web/features/game/stores/player"
import {
  ANSWERS_COLORS,
  ANSWERS_LABELS,
  SFX,
} from "@razzia/web/features/game/utils/constants"
import clsx from "clsx"
import {
  Check,
  CheckSquare,
  CircleDot,
  Flag,
  RotateCcw,
  Trophy,
  Zap,
} from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import useSound from "use-sound"

interface Props {
  data: CommonStatusDataMap["BUILD_SENTENCE"]
  manager?: boolean
}

const DISABLED_MUSIC_MEDIA: QuestionMediaType[] = [
  MEDIA_TYPES.AUDIO,
  MEDIA_TYPES.VIDEO,
]

interface RaceProgressHeaderProps {
  progress: number
  goal: number
  rank?: number
  totalPlayers?: number
  penaltyMode?: RacePenaltyMode
  round?: number
}

export const RaceProgressHeader = ({
  progress,
  goal,
  rank,
  totalPlayers,
  penaltyMode,
  round,
}: RaceProgressHeaderProps) => {
  const { t } = useTranslation()
  const isFastMode = penaltyMode === "keep"
  const pct = goal > 0 ? Math.min(100, Math.max(0, (progress / goal) * 100)) : 0

  return (
    <div className="flex w-full max-w-4xl flex-col gap-2 rounded-2xl border border-white/15 bg-black/45 px-4 py-2.5 shadow-lg backdrop-blur-md">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {round !== undefined && (
            <span className="inline-flex items-center gap-1 rounded-full border border-white/20 bg-white/10 px-2.5 py-0.5 text-xs font-black tracking-wide text-white/90 uppercase">
              <Flag className="size-3.5 shrink-0" />
              <span>{t("game:race.roundBadge", { round })}</span>
            </span>
          )}
          {penaltyMode !== undefined && (
            <span
              className={clsx(
                "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-black tracking-wide uppercase",
                isFastMode
                  ? "border-sky-300/40 bg-sky-500/20 text-sky-200"
                  : "border-rose-300/40 bg-rose-500/20 text-rose-200",
              )}
            >
              {isFastMode ? (
                <Zap className="size-3.5 shrink-0" />
              ) : (
                <RotateCcw className="size-3.5 shrink-0" />
              )}
              <span>
                {isFastMode
                  ? t("game:race.fastMode")
                  : t("game:race.classicMode")}
              </span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-2.5">
          <span className="text-sm font-black text-white tabular-nums">
            {t("game:race.progressBanner", { progress, goal })}
          </span>
          {rank !== undefined && rank > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-300/40 bg-amber-500/20 px-2.5 py-0.5 text-xs font-black text-amber-200 tabular-nums">
              <Trophy className="size-3.5 shrink-0 text-amber-300" />
              <span>
                #{rank}
                {totalPlayers !== undefined && totalPlayers > 0 && (
                  <span className="text-amber-100/70"> / {totalPlayers}</span>
                )}
              </span>
            </span>
          )}
        </div>
      </div>

      <div className="h-2 w-full overflow-hidden rounded-full bg-white/15">
        <div
          className={clsx(
            "h-full rounded-full transition-all duration-300",
            isFastMode
              ? "bg-gradient-to-r from-sky-400 to-emerald-400"
              : "bg-gradient-to-r from-amber-400 to-rose-400",
          )}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  )
}

const ChoiceQuestionViewInner = ({
  data: {
    questionType,
    prompt,
    answers = [],
    media,
    time,
    totalPlayer,
    questionIndex,
    sprintMode,
    raceMode,
    raceProgress,
    raceGoal,
    raceRank,
    raceTotalPlayers,
    racePenaltyMode,
    raceRound,
    raceCardId,
  },
  manager,
}: Props) => {
  const { socket } = useSocket()
  const { player, gameId } = usePlayerStore()
  const { t } = useTranslation()

  const isMulti = questionType === QUESTION_TYPES.MULTI
  const isRaceMode = Boolean(raceMode)
  const isPracticeMode = !isRaceMode && time === PRACTICE_MODE_TIME
  const isSprintMode = !isRaceMode && Boolean(sprintMode)
  const isSelfPacedRetry = !isRaceMode && (isPracticeMode || isSprintMode)

  const [cooldown, setCooldown] = useState(time)
  const [totalAnswer, setTotalAnswer] = useState(0)
  const [selected, setSelected] = useState<number[]>([])
  const [submitted, setSubmitted] = useState(false)
  const [isShaking, setIsShaking] = useState(false)
  const [showWrongFeedback, setShowWrongFeedback] = useState(false)
  const [wrongFeedbackMsg, setWrongFeedbackMsg] = useState("")

  const submittedRef = useRef(false)
  const wrongFeedbackRef = useRef(false)
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    wrongFeedbackRef.current = showWrongFeedback
  }, [showWrongFeedback])

  const clearResetTimer = useCallback(() => {
    if (resetTimerRef.current !== null) {
      clearTimeout(resetTimerRef.current)
      resetTimerRef.current = null
    }
  }, [])

  useEffect(() => clearResetTimer, [clearResetTimer])

  const syncHowlerOnLoad = () => {
    useAudioStore.getState().syncHowler()
  }

  const [sfxPop] = useSound(SFX.ANSWERS.SOUND, {
    volume: 0.1,
    onload: syncHowlerOnLoad,
  })
  const [playMusic, { stop: stopMusic }] = useSound(SFX.ANSWERS.MUSIC, {
    volume: 0.2,
    interrupt: true,
    loop: true,
    onload: syncHowlerOnLoad,
  })

  useEffect(() => {
    if (!manager) {
      return
    }

    if (DISABLED_MUSIC_MEDIA.includes(media?.type)) {
      return
    }

    playMusic()
  }, [playMusic, manager, media?.type])

  const stopMusicRef = useRef(stopMusic)
  useEffect(() => {
    stopMusicRef.current = stopMusic
  }, [stopMusic])

  useEffect(
    () => () => {
      stopMusicRef.current()
    },
    [],
  )

  useEvent(EVENTS.GAME.COOLDOWN, (sec) => {
    setCooldown(sec)
  })

  useEvent(EVENTS.GAME.PLAYER_ANSWER, (count) => {
    setTotalAnswer(count)

    if (manager) {
      sfxPop()
    }
  })

  const triggerWrongFeedback = useCallback(() => {
    const list = t("game:wrongMessages", {
      returnObjects: true,
    }) as unknown as string[]

    if (Array.isArray(list) && list.length > 0) {
      const idx = Math.floor(Math.random() * list.length)
      setWrongFeedbackMsg(list[idx])
    } else {
      setWrongFeedbackMsg(t("game:practiceTryAgain"))
    }

    setShowWrongFeedback(true)
    setIsShaking(true)

    if (
      typeof window !== "undefined" &&
      typeof navigator.vibrate === "function"
    ) {
      navigator.vibrate(200)
    }

    clearResetTimer()
    resetTimerRef.current = setTimeout(
      () => {
        resetTimerRef.current = null
        submittedRef.current = false
        setSelected([])
        setShowWrongFeedback(false)
        setIsShaking(false)
        setSubmitted(false)
      },
      isSprintMode ? 1500 : 3000,
    )
  }, [t, clearResetTimer, isSprintMode])

  useEvent(EVENTS.GAME.PRACTICE_WRONG, () => {
    if (manager || isRaceMode || wrongFeedbackRef.current) {
      return
    }

    triggerWrongFeedback()
  })

  const emitAnswer = useCallback(
    (answerIds: number[]) => {
      if (!player || !gameId) {
        return
      }

      if (isRaceMode) {
        socket.emit(EVENTS.RACE.SUBMIT, {
          gameId,
          data: {
            questionIndex,
            ...(raceCardId !== undefined ? { cardId: raceCardId } : {}),
            answerIds,
          },
        })
      } else if (isSprintMode) {
        socket.emit(EVENTS.SPRINT.SUBMIT, {
          gameId,
          data: { questionIndex, answerIds },
        })
      } else if (isPracticeMode) {
        socket.emit(EVENTS.PLAYER.PRACTICE_SUBMIT, {
          gameId,
          data: { questionIndex, answerIds },
        })
      } else {
        socket.emit(EVENTS.PLAYER.SUBMIT_ANSWER, {
          gameId,
          data: { answerIds },
        })
      }
    },
    [
      player,
      gameId,
      isRaceMode,
      isSprintMode,
      isPracticeMode,
      socket,
      questionIndex,
      raceCardId,
    ],
  )

  const handleSingleSelect = useCallback(
    (index: number) => {
      if (submittedRef.current || submitted || !player || !gameId) {
        return
      }

      submittedRef.current = true
      setSelected([index])
      setSubmitted(true)
      sfxPop()
      emitAnswer([index])
    },
    [submitted, player, gameId, sfxPop, emitAnswer],
  )

  const handleToggleMulti = useCallback(
    (index: number) => {
      if (submittedRef.current || submitted) {
        return
      }

      sfxPop()
      setSelected((prev) =>
        prev.includes(index)
          ? prev.filter((item) => item !== index)
          : [...prev, index],
      )
    },
    [submitted, sfxPop],
  )

  const handleConfirmMulti = useCallback(() => {
    if (
      submittedRef.current ||
      submitted ||
      selected.length === 0 ||
      !player ||
      !gameId
    ) {
      return
    }

    submittedRef.current = true
    setSubmitted(true)
    sfxPop()
    emitAnswer(selected)
  }, [submitted, selected, player, gameId, sfxPop, emitAnswer])

  const hasTimeLimit = time !== NO_TIME_LIMIT && time >= 0

  return (
    <div className="flex h-full flex-1 flex-col justify-between overflow-hidden">
      {/* Manager HUD at Top */}
      {manager && !isSelfPacedRetry && !isRaceMode && (
        <div className="mx-auto flex w-full max-w-5xl items-start justify-between gap-4 px-4 pt-6 md:gap-6 md:px-6 md:pt-8">
          {/* Timer */}
          <div className="flex min-w-0 flex-1 flex-col items-center rounded-2xl border border-white/10 bg-black/40 px-3 py-4 shadow-2xl backdrop-blur-xl transition-all md:min-w-[240px] md:rounded-3xl md:p-8">
            <span className="mb-1 text-xs font-black tracking-wider text-white/50 uppercase md:mb-2 md:text-xl md:tracking-[0.2em]">
              {t("game:hud.time")}
            </span>
            <span className="text-5xl leading-none font-black text-white tabular-nums drop-shadow-md md:text-8xl">
              {hasTimeLimit ? cooldown : "∞"}
            </span>
          </div>

          {/* Submissions */}
          <div className="flex min-w-0 flex-1 flex-col items-center rounded-2xl border border-white/10 bg-black/40 px-3 py-4 shadow-2xl backdrop-blur-xl transition-all md:min-w-[240px] md:rounded-3xl md:p-8">
            <span className="mb-1 text-xs font-black tracking-wider text-white/50 uppercase md:mb-2 md:text-xl md:tracking-[0.2em]">
              {t("game:hud.answers")}
            </span>
            <div className="flex items-baseline gap-1 md:gap-3">
              <span className="text-5xl leading-none font-black text-white tabular-nums drop-shadow-md md:text-8xl">
                {totalAnswer}
              </span>
              <span className="text-xl font-black tracking-tight text-white/30 md:text-4xl">
                / {totalPlayer}
              </span>
            </div>
          </div>
        </div>
      )}

      <div
        className={clsx(
          "mx-auto inline-flex h-full w-full max-w-7xl flex-1 flex-col items-center justify-center px-4",
          isRaceMode ? "gap-4 py-4 md:gap-5" : "gap-6 py-6 md:gap-8",
        )}
      >
        {isRaceMode && !manager && raceGoal !== undefined && (
          <RaceProgressHeader
            progress={raceProgress ?? 0}
            goal={raceGoal}
            rank={raceRank}
            totalPlayers={raceTotalPlayers}
            penaltyMode={racePenaltyMode}
            round={raceRound}
          />
        )}

        {/* Badges */}
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          {isSprintMode && (
            <div className="inline-flex items-center gap-1.5 rounded-full border border-amber-300/40 bg-amber-500/20 px-4 py-1.5 text-xs font-black tracking-widest text-amber-200 uppercase shadow-md backdrop-blur-md">
              <Zap className="size-3.5 fill-amber-200 text-amber-200" />
              <span>{t("game:sprint.badge", "Sprint Mode")}</span>
            </div>
          )}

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
                ? t("game:selectAllThatApply", "Select all that apply")
                : t("game:selectOneAnswer", "Select one answer")}
            </span>
          </div>
        </div>

        {/* Prompt Card */}
        <div className="flex w-full max-w-4xl flex-col items-center justify-center rounded-[2rem] border border-white/15 bg-black/40 px-6 py-5 shadow-xl backdrop-blur-md transition-all md:px-10 md:py-7">
          <h2 className="text-center text-3xl leading-tight font-black break-words text-white drop-shadow-md md:text-4xl lg:text-5xl">
            {prompt}
          </h2>
        </div>

        <QuestionMedia media={media} alt={prompt} autoPlay={Boolean(manager)} />

        {/* Manager (Projector) View */}
        {manager && (
          <div className="grid w-full max-w-5xl grid-cols-1 gap-4 sm:grid-cols-2 md:gap-5">
            {answers.map((answer, index) => (
              <AnswerButton
                key={index}
                label={ANSWERS_LABELS[index] ?? String.fromCharCode(65 + index)}
                large
                disabled
                className={clsx(
                  "cursor-default shadow-xl",
                  ANSWERS_COLORS[index % ANSWERS_COLORS.length],
                )}
              >
                {answer}
              </AnswerButton>
            ))}
          </div>
        )}

        {/* Player Interactive View */}
        {!manager && (
          <div className="flex w-full max-w-4xl flex-col gap-4 md:gap-5">
            {/* Compact timer & answer count (hidden in practice, sprint, and race modes) */}
            {!isSelfPacedRetry && !isRaceMode && time < 9000 && (
              <div className="flex w-full justify-between gap-2 text-lg font-bold text-white">
                {time >= 0 ? (
                  <div className="flex flex-col items-center rounded-xl border border-white/10 bg-black/40 px-4 py-1 backdrop-blur-sm">
                    <span className="translate-y-0.5 text-xs tracking-wider text-white/70 uppercase">
                      {t("game:hud.time")}
                    </span>
                    <span className="tabular-nums">{cooldown}</span>
                  </div>
                ) : (
                  <div />
                )}
                <div className="flex flex-col items-center rounded-xl border border-white/10 bg-black/40 px-4 py-1 backdrop-blur-sm">
                  <span className="translate-y-0.5 text-xs tracking-wider text-white/70 uppercase">
                    {t("game:hud.answers")}
                  </span>
                  <span className="tabular-nums">
                    {totalAnswer}/{totalPlayer}
                  </span>
                </div>
              </div>
            )}

            {/* Answer Choice Buttons */}
            <div
              className={clsx(
                "grid w-full grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4",
                isShaking && "animate-shake",
              )}
            >
              {answers.map((answer, index) => {
                const isSelected = selected.includes(index)
                const singleSelected =
                  submitted && isSelected ? true : undefined
                const buttonSelected = isMulti ? isSelected : singleSelected

                return (
                  <AnswerButton
                    key={index}
                    label={
                      ANSWERS_LABELS[index] ?? String.fromCharCode(65 + index)
                    }
                    large
                    disabled={submitted}
                    selected={buttonSelected}
                    onClick={() =>
                      isMulti
                        ? handleToggleMulti(index)
                        : handleSingleSelect(index)
                    }
                    className={clsx(
                      "shadow-xl",
                      showWrongFeedback && isSelected
                        ? "bg-red-500 text-white"
                        : ANSWERS_COLORS[index % ANSWERS_COLORS.length],
                      !submitted &&
                        "cursor-pointer hover:brightness-110 active:scale-[0.98]",
                      submitted &&
                        !isSelected &&
                        "cursor-not-allowed opacity-45 grayscale-[0.25]",
                      submitted && isSelected && "cursor-not-allowed",
                    )}
                  >
                    {answer}
                  </AnswerButton>
                )
              })}
            </div>

            {/* Wrong Feedback (Practice / Sprint / Easy Mode retries) */}
            {showWrongFeedback && (
              <p className="text-center text-lg font-bold tracking-wide text-red-300 drop-shadow-md">
                {wrongFeedbackMsg}
              </p>
            )}

            {/* Confirm Button for Multi-Select */}
            {isMulti && !submitted && (
              <button
                type="button"
                onClick={handleConfirmMulti}
                disabled={selected.length === 0 || submitted}
                className={clsx(
                  "flex w-full items-center justify-center gap-2.5 rounded-2xl border-b-4 border-black/20 px-6 py-4 text-xl font-black text-white shadow-xl transition-all",
                  selected.length > 0
                    ? "bg-primary cursor-pointer hover:brightness-110 active:scale-[0.98]"
                    : "cursor-not-allowed bg-white/15 text-white/45 shadow-none",
                )}
              >
                <Check className="size-6 stroke-[3]" />
                <span>{t("game:confirm", "Confirm")}</span>
                {selected.length > 0 && (
                  <span className="rounded-full bg-black/25 px-2.5 py-0.5 text-sm font-black tabular-nums">
                    {selected.length}
                  </span>
                )}
              </button>
            )}

            {/* Waiting message in versus mode after submitting */}
            {submitted && !isSelfPacedRetry && !isRaceMode && (
              <div className="w-full">
                <div className="w-full rounded-2xl border border-white/15 bg-white/20 px-6 py-4 text-center text-lg font-bold text-white backdrop-blur-sm">
                  {t("game:waitingForAnswers")}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

const ChoiceQuestionView = (props: Props) => {
  const cardKey = `${props.data.questionIndex}:${props.data.raceCardId ?? "none"}`

  return <ChoiceQuestionViewInner key={cardKey} {...props} />
}

export default ChoiceQuestionView

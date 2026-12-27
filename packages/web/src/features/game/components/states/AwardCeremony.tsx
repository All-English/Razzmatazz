import type { QuizPlayerStat, SessionAward } from "@razzia/common/types/game"
import AvatarCharacter from "@razzia/web/components/AvatarCharacter"
import AwardBadgeIcon from "@razzia/web/components/AwardBadgeIcon"
import { useAudioStore } from "@razzia/web/features/game/stores/audio"
import { SFX } from "@razzia/web/features/game/utils/constants"
import useScreenSize from "@razzia/web/hooks/useScreenSize"
import clsx from "clsx"
import { ArrowRight, Award, RotateCcw, Sparkles, Trophy } from "lucide-react"
import { AnimatePresence, motion } from "motion/react"
import {
  type KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import ReactConfetti from "react-confetti"
import { useTranslation } from "react-i18next"
import useSound from "use-sound"

export interface AwardCeremonyProps {
  subject: string
  awards: SessionAward[]
  quizStats?: QuizPlayerStat[]
  onComplete?: () => void
  embedded?: boolean
}

const getAccuracyPct = (stat: QuizPlayerStat) => {
  const total = stat.correctCount + stat.wrongCount

  return total > 0 ? Math.round((stat.correctCount / total) * 100) : 0
}

const isInteractiveOrModalTarget = (target: EventTarget | null) => {
  if (
    typeof document !== "undefined" &&
    document.querySelector('[role="dialog"], [role="alertdialog"]')
  ) {
    return true
  }

  if (!(target instanceof HTMLElement)) {
    return false
  }

  const tag = target.tagName

  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    tag === "BUTTON" ||
    tag === "A" ||
    target.isContentEditable ||
    target.closest(
      'button, a, input, textarea, select, [contenteditable="true"], [role="dialog"], [role="alertdialog"]',
    ) !== null
  )
}

const syncHowlerOnLoad = () => {
  useAudioStore.getState().syncHowler()
}

const AwardCeremony = ({
  subject,
  awards,
  quizStats,
  onComplete,
  embedded = false,
}: AwardCeremonyProps) => {
  const { t } = useTranslation()
  const { width: screenWidth, height: screenHeight } = useScreenSize()
  const containerRef = useRef<HTMLDivElement>(null)
  const [containerSize, setContainerSize] = useState({
    width: 640,
    height: 420,
  })
  const [ceremonyState, setCeremonyState] = useState<{
    awardsRef: SessionAward[]
    step: number
    replayCount: number
  }>({ awardsRef: awards, step: 0, replayCount: 0 })
  const completedForRef = useRef<SessionAward[] | null>(null)
  const onCompleteRef = useRef(onComplete)

  const step = ceremonyState.awardsRef === awards ? ceremonyState.step : 0
  const replayCount =
    ceremonyState.awardsRef === awards ? ceremonyState.replayCount : 0

  useEffect(() => {
    onCompleteRef.current = onComplete
  })

  const [sfxRoll, { stop: stopRoll, duration: rollDuration }] = useSound(
    SFX.PODIUM.SNARE_ROLL,
    {
      volume: 0.1,
      onload: syncHowlerOnLoad,
    },
  )
  const [sfxSecond, { duration: secondDuration }] = useSound(
    SFX.PODIUM.SECOND,
    {
      volume: 0.12,
      onload: syncHowlerOnLoad,
    },
  )
  const [sfxFirst, { duration: firstDuration }] = useSound(SFX.PODIUM.FIRST, {
    volume: 0.14,
    onload: syncHowlerOnLoad,
  })

  const sfxRef = useRef({ sfxRoll, stopRoll, sfxSecond, sfxFirst })

  useEffect(() => {
    sfxRef.current = { sfxRoll, stopRoll, sfxSecond, sfxFirst }
  })

  useEffect(
    () => () => {
      sfxRef.current.stopRoll()
    },
    [],
  )

  useEffect(() => {
    if (!embedded) {
      return undefined
    }

    const node = containerRef.current

    if (!node || typeof ResizeObserver === "undefined") {
      return undefined
    }

    const updateSize = () => {
      setContainerSize({
        width: Math.max(1, Math.round(node.clientWidth)),
        height: Math.max(1, Math.round(node.clientHeight)),
      })
    }

    updateSize()

    const observer = new ResizeObserver(updateSize)
    observer.observe(node)

    return () => observer.disconnect()
  }, [embedded])

  const isSummary = awards.length === 0 || step >= awards.length
  const currentAward = !isSummary ? awards[step] : undefined
  const playedStepKeyRef = useRef<string | null>(null)
  const soundStepKey = `${replayCount}:${awards.length}:${isSummary ? "summary" : step}`

  // Play reveal sound effects once per ceremony step as soon as its audio loads
  useEffect(() => {
    if (awards.length === 0 || playedStepKeyRef.current === soundStepKey) {
      return undefined
    }

    if (isSummary) {
      if (firstDuration === null) {
        return undefined
      }

      playedStepKeyRef.current = soundStepKey
      sfxRef.current.stopRoll()
      syncHowlerOnLoad()
      sfxRef.current.sfxFirst()

      return undefined
    }

    const award = awards[step]

    if (award.source === "quiz") {
      if (rollDuration === null || firstDuration === null) {
        return undefined
      }

      playedStepKeyRef.current = soundStepKey
      sfxRef.current.stopRoll()
      syncHowlerOnLoad()
      sfxRef.current.sfxRoll()

      const timer = setTimeout(() => {
        sfxRef.current.stopRoll()
        syncHowlerOnLoad()
        sfxRef.current.sfxFirst()
      }, 450)

      return () => {
        clearTimeout(timer)
        sfxRef.current.stopRoll()
      }
    }

    if (secondDuration === null) {
      return undefined
    }

    playedStepKeyRef.current = soundStepKey
    sfxRef.current.stopRoll()
    syncHowlerOnLoad()
    sfxRef.current.sfxSecond()

    return undefined
  }, [
    step,
    isSummary,
    awards,
    soundStepKey,
    rollDuration,
    secondDuration,
    firstDuration,
  ])

  useEffect(() => {
    if (isSummary && completedForRef.current !== awards) {
      completedForRef.current = awards
      onCompleteRef.current?.()
    }
  }, [isSummary, awards])

  const handleAdvance = useCallback(() => {
    setCeremonyState((prev) => {
      const currentStep = prev.awardsRef === awards ? prev.step : 0
      const currentReplay = prev.awardsRef === awards ? prev.replayCount : 0

      if (currentStep >= awards.length) {
        return {
          awardsRef: awards,
          step: currentStep,
          replayCount: currentReplay,
        }
      }

      return {
        awardsRef: awards,
        step: currentStep + 1,
        replayCount: currentReplay,
      }
    })
  }, [awards])

  const handleReplay = () => {
    completedForRef.current = null
    playedStepKeyRef.current = null
    setCeremonyState((prev) => ({
      awardsRef: awards,
      step: 0,
      replayCount: (prev.awardsRef === awards ? prev.replayCount : 0) + 1,
    }))
  }

  // Global keyboard advance only when full-screen and still revealing awards
  useEffect(() => {
    if (embedded || isSummary) {
      return undefined
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) {
        return
      }

      if (event.code !== "Space" && event.code !== "ArrowRight") {
        return
      }

      if (isInteractiveOrModalTarget(event.target)) {
        return
      }

      event.preventDefault()
      handleAdvance()
    }

    window.addEventListener("keydown", handleKeyDown)

    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [embedded, isSummary, handleAdvance])

  const handleEmbeddedKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!embedded || isSummary) {
      return
    }

    if (event.metaKey || event.ctrlKey || event.altKey) {
      return
    }

    if (event.code !== "Space" && event.code !== "ArrowRight") {
      return
    }

    if (isInteractiveOrModalTarget(event.target)) {
      return
    }

    event.preventDefault()
    handleAdvance()
  }

  const sortedStats = useMemo(() => {
    if (!quizStats || quizStats.length === 0) {
      return []
    }

    return [...quizStats].sort((a, b) => {
      if (b.points !== a.points) {
        return b.points - a.points
      }

      return b.correctCount - a.correctCount
    })
  }, [quizStats])

  const quizAwards = useMemo(
    () => awards.filter((a) => a.source === "quiz"),
    [awards],
  )
  const minigameAwards = useMemo(
    () => awards.filter((a) => a.source === "minigame"),
    [awards],
  )

  const confettiWidth = embedded ? containerSize.width : screenWidth
  const confettiHeight = embedded ? containerSize.height : screenHeight

  return (
    <div
      ref={containerRef}
      tabIndex={embedded ? -1 : undefined}
      onKeyDown={handleEmbeddedKeyDown}
      className={clsx(
        "relative flex w-full flex-col items-center justify-center overflow-hidden text-white focus:outline-none",
        embedded
          ? "min-h-[380px] rounded-2xl border border-white/15 bg-slate-950/90 p-5"
          : "mx-auto max-w-6xl flex-1 px-4 py-6",
      )}
    >
      {/* Confetti layer */}
      <div
        className={clsx(
          "pointer-events-none z-0 overflow-hidden",
          embedded ? "absolute inset-0" : "fixed inset-0",
        )}
      >
        <ReactConfetti
          key={isSummary ? "summary" : `award-${step}`}
          width={confettiWidth}
          height={confettiHeight}
          recycle={false}
          numberOfPieces={isSummary ? 220 : 120}
          gravity={0.18}
        />
      </div>

      <div className="relative z-10 flex w-full flex-col items-center gap-5">
        <div className="text-center">
          <p className="inline-flex items-center gap-1.5 rounded-full border border-amber-300/30 bg-amber-500/15 px-3 py-1 text-xs font-black tracking-widest text-amber-200 uppercase">
            <Sparkles className="size-3.5" />
            {t("game:awards.ceremonyTitle", "Award Ceremony")}
          </p>
          <h2
            className={clsx(
              "mt-2 font-black drop-shadow-lg",
              embedded ? "text-2xl" : "text-3xl md:text-5xl",
            )}
          >
            {subject}
          </h2>
        </div>

        <AnimatePresence mode="wait">
          {!isSummary && currentAward ? (
            <motion.div
              key={currentAward.id}
              initial={{ opacity: 0, scale: 0.85, y: 24 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.92, y: -16 }}
              transition={{ type: "spring", stiffness: 260, damping: 22 }}
              onClick={handleAdvance}
              className={clsx(
                "flex w-full max-w-2xl cursor-pointer flex-col items-center gap-5 rounded-3xl border p-8 text-center shadow-2xl backdrop-blur-xl transition-transform hover:scale-[1.01]",
                currentAward.source === "quiz"
                  ? "border-amber-300/50 bg-gradient-to-b from-amber-500/25 to-black/60"
                  : "border-white/20 bg-black/50",
              )}
            >
              <div className="flex flex-wrap items-center justify-center gap-2">
                <span className="rounded-full bg-white/10 px-3 py-1 text-xs font-bold tracking-wider text-white/80 uppercase">
                  {t("game:awards.progress", {
                    defaultValue: "Award {{current}} of {{total}}",
                    current: step + 1,
                    total: awards.length,
                  })}
                </span>
                <span
                  className={clsx(
                    "rounded-full px-3 py-1 text-xs font-black tracking-wider uppercase",
                    currentAward.source === "quiz"
                      ? "bg-amber-400 text-slate-950"
                      : "bg-sky-500/30 text-sky-100",
                  )}
                >
                  {currentAward.source === "quiz"
                    ? t("game:awards.quizSource", "Quiz Award")
                    : (currentAward.gameName ??
                      t("game:awards.minigameSource", "Mini-Game"))}
                </span>
              </div>

              <motion.div
                animate={{ scale: [1, 1.14, 1] }}
                transition={{ duration: 0.8 }}
                className={clsx(
                  "leading-none drop-shadow-2xl",
                  embedded ? "text-6xl" : "text-7xl md:text-8xl",
                )}
                aria-hidden="true"
              >
                <AwardBadgeIcon
                  icon={currentAward.icon}
                  imgClassName={
                    embedded
                      ? "h-24 w-24 drop-shadow-2xl"
                      : "h-32 w-32 drop-shadow-2xl md:h-40 md:w-40"
                  }
                />
              </motion.div>

              <div className="space-y-1">
                <h3
                  className={clsx(
                    "font-black text-white drop-shadow-md",
                    embedded ? "text-2xl" : "text-3xl md:text-5xl",
                  )}
                >
                  {currentAward.title}
                </h3>
                {currentAward.subtitle && (
                  <p className="text-sm font-medium text-white/75 md:text-base">
                    {currentAward.subtitle}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                {currentAward.winners.map((winner) => (
                  <div
                    key={`${currentAward.id}-${winner.clientId}`}
                    className="flex items-center gap-3 rounded-2xl border border-white/25 bg-white/15 px-5 py-3 shadow-lg"
                  >
                    <AvatarCharacter
                      avatar={winner.avatar}
                      accessory={winner.accessory}
                      size={embedded ? 48 : 64}
                      pose="celebrate"
                    />
                    <span className="text-xl font-black text-white md:text-2xl">
                      {winner.username}
                    </span>
                    <span className="rounded-full bg-amber-400/25 px-3 py-0.5 text-sm font-extrabold text-amber-200">
                      {winner.valueLabel}
                    </span>
                  </div>
                ))}
              </div>

              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation()
                  handleAdvance()
                }}
                className="mt-2 flex cursor-pointer items-center gap-2 rounded-2xl bg-white px-7 py-3 text-base font-black text-slate-950 shadow-xl transition-all hover:bg-slate-100 active:scale-95"
              >
                <span>
                  {step + 1 < awards.length
                    ? t("game:awards.nextAward", "Next Award")
                    : t("game:awards.viewSummary", "View Summary")}
                </span>
                <ArrowRight className="size-4" />
              </button>

              {!embedded && (
                <p className="text-xs font-medium text-white/45">
                  {t(
                    "game:awards.advanceHint",
                    "Click or press Space to reveal the next award",
                  )}
                </p>
              )}
            </motion.div>
          ) : (
            <motion.div
              key="award-summary"
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35 }}
              className="flex w-full flex-col gap-5 rounded-3xl border border-white/15 bg-black/50 p-5 shadow-2xl backdrop-blur-xl md:p-7"
            >
              {/* Quiz Champion Highlight */}
              {quizAwards.length > 0 && (
                <div className="space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-black tracking-widest text-amber-300 uppercase">
                    <Trophy className="size-4" />
                    <span>
                      {t("game:awards.quizChampion", "Quiz Champion")}
                    </span>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {quizAwards.map((award) => (
                      <div
                        key={award.id}
                        className="flex flex-col gap-2 rounded-2xl border border-amber-300/40 bg-gradient-to-r from-amber-500/20 to-orange-500/10 p-4"
                      >
                        <div className="flex items-center gap-3">
                          <AwardBadgeIcon
                            icon={award.icon}
                            className="text-4xl"
                            imgClassName="h-12 w-12 shrink-0"
                          />
                          <div className="min-w-0">
                            <h3 className="truncate text-xl font-black text-white">
                              {award.title}
                            </h3>
                            {award.subtitle && (
                              <p className="text-xs text-amber-100/80">
                                {award.subtitle}
                              </p>
                            )}
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {award.winners.map((winner) => (
                            <span
                              key={`${award.id}-${winner.clientId}`}
                              className="inline-flex items-center gap-1.5 rounded-full bg-amber-400/25 py-0.5 pr-3 pl-1 text-sm font-black text-amber-100"
                            >
                              <AvatarCharacter
                                avatar={winner.avatar}
                                accessory={winner.accessory}
                                size={24}
                                animated={false}
                              />
                              <span>{winner.username}</span>
                              <span className="text-xs text-amber-200/90">
                                {winner.valueLabel}
                              </span>
                            </span>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* All Mini-Game Awards */}
              {minigameAwards.length > 0 && (
                <div className="space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-black tracking-widest text-sky-300 uppercase">
                    <Award className="size-4" />
                    <span>{t("game:awards.allAwards", "All Awards")}</span>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {minigameAwards.map((award) => (
                      <div
                        key={award.id}
                        className="flex flex-col gap-2 rounded-2xl border border-white/15 bg-white/5 p-4"
                      >
                        <div className="flex items-start gap-2.5">
                          <AwardBadgeIcon
                            icon={award.icon}
                            className="text-3xl leading-none"
                            imgClassName="h-11 w-11 shrink-0"
                          />
                          <div className="min-w-0">
                            <p className="truncate text-base font-black text-white">
                              {award.title}
                            </p>
                            {award.gameName && (
                              <p className="truncate text-[11px] font-semibold tracking-wider text-sky-300/90 uppercase">
                                {award.gameName}
                              </p>
                            )}
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {award.winners.map((winner) => (
                            <span
                              key={`${award.id}-${winner.clientId}`}
                              className="inline-flex items-center gap-1 rounded-full bg-white/15 py-0.5 pr-2.5 pl-1 text-xs font-bold text-white"
                            >
                              <AvatarCharacter
                                avatar={winner.avatar}
                                accessory={winner.accessory}
                                size={20}
                                animated={false}
                              />
                              <span>{winner.username}</span>
                              <span className="text-amber-200">
                                {winner.valueLabel}
                              </span>
                            </span>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Per-Player Quiz Stats Table */}
              {sortedStats.length > 0 && (
                <div className="space-y-2.5">
                  <h4 className="text-xs font-black tracking-widest text-white/60 uppercase">
                    {t("game:awards.quizStatsTitle", "Quiz Performance")}
                  </h4>
                  <div className="max-h-64 overflow-x-auto overflow-y-auto rounded-2xl border border-white/10 bg-black/30">
                    <table className="w-full min-w-[420px] text-left text-sm">
                      <thead className="sticky top-0 bg-slate-900/95 text-xs font-bold tracking-wider text-white/60 uppercase">
                        <tr>
                          <th className="px-4 py-2.5">
                            {t("manager:result.table.player", "Player")}
                          </th>
                          <th className="px-3 py-2.5 text-right">
                            {t("game:awards.right", "Right")}
                          </th>
                          <th className="px-3 py-2.5 text-right">
                            {t("game:awards.wrong", "Wrong")}
                          </th>
                          <th className="px-3 py-2.5 text-right">
                            {t("game:awards.accuracy", "Accuracy")}
                          </th>
                          <th className="px-4 py-2.5 text-right">
                            {t("manager:result.table.points", "Points")}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/10">
                        {sortedStats.map((stat) => (
                          <tr key={stat.clientId} className="hover:bg-white/5">
                            <td className="px-4 py-2.5 font-bold text-white">
                              {stat.username}
                            </td>
                            <td className="px-3 py-2.5 text-right font-semibold text-emerald-300 tabular-nums">
                              {stat.correctCount}
                            </td>
                            <td className="px-3 py-2.5 text-right font-semibold text-rose-300 tabular-nums">
                              {stat.wrongCount}
                            </td>
                            <td className="px-3 py-2.5 text-right font-bold text-amber-200 tabular-nums">
                              {getAccuracyPct(stat)}%
                            </td>
                            <td className="px-4 py-2.5 text-right font-black text-white tabular-nums">
                              {stat.points}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {awards.length > 0 && (
                <div className="flex justify-center pt-1">
                  <button
                    type="button"
                    onClick={handleReplay}
                    className="flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-4 py-2 text-xs font-bold text-white transition-all hover:bg-white/20 active:scale-95"
                  >
                    <RotateCcw className="size-3.5" />
                    {t("game:awards.replay", "Replay Ceremony")}
                  </button>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  )
}

export default AwardCeremony

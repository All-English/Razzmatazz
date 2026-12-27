import { EVENTS } from "@razzia/common/constants"
import type { ManagerStatusDataMap } from "@razzia/common/types/game/status"
import {
  useEvent,
  useSocket,
} from "@razzia/web/features/game/contexts/socket-context"
import { useAudioStore } from "@razzia/web/features/game/stores/audio"
import { useManagerStore } from "@razzia/web/features/game/stores/manager"
import { SFX } from "@razzia/web/features/game/utils/constants"
import clsx from "clsx"
import {
  CheckCircle2,
  RotateCcw,
  SkipForward,
  Sparkles,
  Timer,
} from "lucide-react"
import { AnimatePresence, motion } from "motion/react"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import useSound from "use-sound"

interface Props {
  data: ManagerStatusDataMap["SPRINT_PROGRESS"]
}

const SprintProgress = ({ data }: Props) => {
  const { t } = useTranslation()
  const { socket } = useSocket()
  const { gameId } = useManagerStore()
  const [live, setLive] = useState<{
    base: Props["data"]
    value: Props["data"]
  } | null>(null)
  const [skipState, setSkipState] = useState<{
    round: number
    skipping: boolean
  }>({ round: data.roundNumber, skipping: false })

  useEvent(EVENTS.SPRINT.PROGRESS, (updated) => {
    setLive({ base: data, value: updated })
  })

  const progress = live?.base === data ? live.value : data

  const {
    roundNumber,
    totalRounds,
    current,
    goal,
    remainingSec,
    status,
    recentSolver,
  } = progress

  const isSkipping =
    skipState.round === roundNumber ? skipState.skipping : false

  useEvent(EVENTS.GAME.ERROR_MESSAGE, () => {
    setSkipState({ round: roundNumber, skipping: false })
  })

  const safeGoal = Math.max(1, goal)
  const pct = Math.min(100, Math.round((current / safeGoal) * 100))
  const isActive = status === "active"
  const isUrgent = isActive && remainingSec <= 10
  const isUnlocked = status === "unlocked"
  const isFailed = status === "failed"

  const syncHowlerOnLoad = () => {
    useAudioStore.getState().syncHowler()
  }

  const [sfxPop] = useSound(SFX.ANSWERS.SOUND, {
    volume: 0.1,
    onload: syncHowlerOnLoad,
  })
  const [sfxUnlocked] = useSound(SFX.RESULTS_SOUND, {
    volume: 0.25,
    onload: syncHowlerOnLoad,
  })
  const [playMusic, { stop: stopMusic }] = useSound(SFX.ANSWERS.MUSIC, {
    volume: 0.2,
    interrupt: true,
    loop: true,
    onload: syncHowlerOnLoad,
  })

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

  useEffect(() => {
    if (isActive) {
      useAudioStore.getState().syncHowler()
      playMusic()
    } else {
      stopMusicRef.current()
    }
  }, [isActive, playMusic])

  const prevCurrentRef = useRef(current)
  useEffect(() => {
    if (current > prevCurrentRef.current && status === "active") {
      sfxPop()
    }

    prevCurrentRef.current = current
  }, [current, status, sfxPop])

  const prevStatusRef = useRef(status)
  useEffect(() => {
    if (status === "unlocked" && prevStatusRef.current !== "unlocked") {
      sfxUnlocked()
    }

    prevStatusRef.current = status
  }, [status, sfxUnlocked])

  const roundLabel =
    totalRounds > 0
      ? t("game:sprint.roundOf", {
          defaultValue: "Round {{round}} / {{total}}",
          round: roundNumber,
          total: totalRounds,
        })
      : t("game:sprint.roundOnly", {
          defaultValue: "Round {{round}}",
          round: roundNumber,
        })

  const handleSkipToMinigame = () => {
    if (!gameId || !isActive || isSkipping) {
      return
    }

    setSkipState({ round: roundNumber, skipping: true })
    socket.emit(EVENTS.SPRINT.SKIP_TO_MINIGAME, { gameId })
  }

  return (
    <section className="mx-auto flex w-full max-w-5xl flex-1 flex-col items-center justify-center gap-6 px-4 py-6">
      <div className="flex w-full flex-col items-center gap-6 rounded-3xl border border-white/15 bg-black/45 p-6 text-white shadow-2xl backdrop-blur-xl md:p-10">
        {/* Top Row: Title & Round Badge */}
        <div className="flex w-full flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="text-3xl" aria-hidden="true">
              ⚡
            </span>
            <h1 className="text-2xl font-black tracking-tight md:text-4xl">
              {t("game:sprint.title", "Class-Goal Sprint")}
            </h1>
          </div>

          <span className="rounded-full border border-white/15 bg-white/10 px-4 py-1.5 text-sm font-black tracking-wider text-amber-200 uppercase">
            {roundLabel}
          </span>
        </div>

        {/* Big Countdown Timer */}
        <div className="flex flex-col items-center gap-1 py-2">
          <div className="flex items-center gap-2 text-xs font-black tracking-[0.2em] text-white/60 uppercase md:text-sm">
            <Timer className="size-4" />
            <span>{t("game:hud.time", "Time")}</span>
          </div>
          <span
            className={clsx(
              "text-7xl leading-none font-black tabular-nums drop-shadow-lg transition-colors md:text-9xl",
              isUnlocked && "text-emerald-300",
              isFailed && "text-rose-400",
              !isUnlocked &&
                !isFailed &&
                isUrgent &&
                "animate-pulse text-amber-300",
              !isUnlocked && !isFailed && !isUrgent && "text-white",
            )}
          >
            {Math.max(0, Math.ceil(remainingSec))}
          </span>
        </div>

        {/* Animated Progress Bar */}
        <div className="w-full space-y-3">
          <div className="flex items-baseline justify-between px-1">
            <span className="text-sm font-bold tracking-wider text-white/70 uppercase">
              {t("game:sprint.goalProgress", "Class Goal")}
            </span>
            <span className="text-2xl font-black tabular-nums md:text-4xl">
              {current}{" "}
              <span className="text-lg font-bold text-white/40 md:text-2xl">
                / {goal}
              </span>
            </span>
          </div>

          <div className="relative h-8 w-full overflow-hidden rounded-full border border-white/10 bg-white/10 p-1 shadow-inner md:h-10">
            <motion.div
              className={clsx(
                "h-full rounded-full transition-colors duration-300",
                isUnlocked && "bg-gradient-to-r from-emerald-400 to-teal-300",
                isFailed && "bg-gradient-to-r from-rose-500 to-orange-400",
                !isUnlocked &&
                  !isFailed &&
                  "to-primary bg-gradient-to-r from-amber-400 via-orange-400",
              )}
              initial={false}
              animate={{ width: `${pct}%` }}
              transition={{ type: "spring", stiffness: 220, damping: 24 }}
            />
            <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm font-black text-white drop-shadow">
              {pct}%
            </span>
          </div>
        </div>

        {/* Recent Solver Pill Toast */}
        <div className="min-h-10">
          <AnimatePresence mode="wait">
            {recentSolver && status === "active" && (
              <motion.div
                key={`${recentSolver}-${current}`}
                initial={{ opacity: 0, y: 10, scale: 0.92 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -8, scale: 0.95 }}
                transition={{ duration: 0.25 }}
                className="flex items-center gap-2 rounded-full border border-emerald-400/40 bg-emerald-500/20 px-5 py-2 text-sm font-bold text-emerald-100 shadow-lg md:text-base"
              >
                <CheckCircle2 className="size-4 text-emerald-300" />
                <span>
                  {t("game:sprint.recentSolver", {
                    defaultValue: "{{username}} solved one!",
                    username: recentSolver,
                  })}
                </span>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Status Banners */}
        <AnimatePresence>
          {isUnlocked && (
            <motion.div
              key="unlocked-banner"
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
              className="flex w-full items-center justify-center gap-3 rounded-2xl border border-emerald-300/40 bg-emerald-500/25 px-6 py-4 text-center shadow-xl"
            >
              <Sparkles className="size-7 text-amber-300" />
              <p className="text-xl font-black text-white md:text-2xl">
                {t(
                  "game:sprint.unlockedBanner",
                  "Goal Unlocked! Launching Mini-Game!",
                )}
              </p>
            </motion.div>
          )}

          {isFailed && (
            <motion.div
              key="failed-banner"
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
              className="flex w-full items-center justify-center gap-3 rounded-2xl border border-rose-300/40 bg-rose-500/25 px-6 py-4 text-center shadow-xl"
            >
              <RotateCcw className="size-6 text-rose-200" />
              <p className="text-lg font-black text-white md:text-xl">
                {progress.endingSession
                  ? t(
                      "game:sprint.failedEndingBanner",
                      "Time's up! Wrapping up the game…",
                    )
                  : t(
                      "game:sprint.failedBanner",
                      "Time's up! Resetting for another try…",
                    )}
              </p>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Explicit Teacher Skip Action */}
        <div className="pt-2">
          <button
            type="button"
            disabled={!isActive || isSkipping}
            onClick={handleSkipToMinigame}
            className="flex cursor-pointer items-center gap-2 rounded-xl border border-white/20 bg-white/15 px-6 py-3 text-sm font-black text-white shadow-lg transition-all hover:bg-white/25 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 md:text-base"
          >
            <SkipForward className="size-4" />
            {t("game:sprint.skipToMinigame", "Skip to Mini-Game")}
          </button>
        </div>
      </div>
    </section>
  )
}

export default SprintProgress

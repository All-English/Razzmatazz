import { EVENTS } from "@razzia/common/constants"
import type { CommonStatusDataMap } from "@razzia/common/types/game/status"
import { preloadClientMinigame } from "@razzia/minigames/client-registry"
import AwardBadgeIcon from "@razzia/web/components/AwardBadgeIcon"
import Loader from "@razzia/web/components/Loader"
import {
  useEvent,
  useSocket,
} from "@razzia/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzia/web/features/game/stores/manager"
import clsx from "clsx"
import { motion } from "motion/react"
import { useCallback, useEffect, useState } from "react"
import { useTranslation } from "react-i18next"

interface Props {
  data: CommonStatusDataMap["MINIGAME_INTRO"]
  manager?: boolean
}

const MinigameIntro = ({
  data: {
    minigameId,
    name,
    icon,
    description,
    roundNumber,
    countdownSec,
    tutorial,
  },
  manager,
}: Props) => {
  const { t } = useTranslation()
  const { socket } = useSocket()
  const { gameId } = useManagerStore()
  const introKey = `${minigameId}-${roundNumber}-${countdownSec}`
  const initialSec = Math.max(0, countdownSec)
  const hasTutorial = Boolean(tutorial && tutorial.length > 0)
  const [tick, setTick] = useState({ key: introKey, value: initialSec })
  const [slideState, setSlideState] = useState({
    key: introKey,
    stepIndex: 0,
    starting: false,
  })
  const stepIndex = slideState.key === introKey ? slideState.stepIndex : 0
  const isStarting = slideState.key === introKey ? slideState.starting : false

  useEffect(() => {
    void preloadClientMinigame(minigameId)
  }, [minigameId])

  useEvent(EVENTS.GAME.ERROR_MESSAGE, () => {
    setSlideState((prev) => ({
      key: introKey,
      stepIndex: prev.key === introKey ? prev.stepIndex : 0,
      starting: false,
    }))
  })

  const handleStartFromTutorial = useCallback(() => {
    if (!gameId || isStarting) {
      return
    }

    setSlideState((prev) => ({
      key: introKey,
      stepIndex: prev.key === introKey ? prev.stepIndex : 0,
      starting: true,
    }))
    socket.emit(EVENTS.MINIGAME.CONTINUE, { gameId })
  }, [gameId, introKey, isStarting, socket])

  const setStep = useCallback(
    (nextIndex: number) => {
      const total = tutorial?.length ?? 0

      if (total <= 0) {
        return
      }

      const clamped = Math.max(0, Math.min(total - 1, nextIndex))

      setSlideState({
        key: introKey,
        stepIndex: clamped,
        starting: false,
      })
    },
    [introKey, tutorial],
  )

  useEffect(() => {
    if (!manager || !hasTutorial || isStarting) {
      return undefined
    }

    const total = tutorial?.length ?? 0

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) {
        return
      }

      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) {
        return
      }

      const target = event.target as HTMLElement | null

      if (
        target?.closest(
          'button, a, input, textarea, select, [contenteditable="true"], [role="dialog"], [role="alertdialog"]',
        )
      ) {
        return
      }

      if (event.code === "ArrowLeft") {
        event.preventDefault()
        setStep(stepIndex - 1)
      } else if (
        event.code === "ArrowRight" ||
        event.code === "Space" ||
        event.code === "Enter"
      ) {
        event.preventDefault()

        if (stepIndex < total - 1) {
          setStep(stepIndex + 1)
        } else {
          handleStartFromTutorial()
        }
      }
    }

    window.addEventListener("keydown", handleKeyDown)

    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [
    handleStartFromTutorial,
    hasTutorial,
    isStarting,
    manager,
    setStep,
    stepIndex,
    tutorial,
  ])

  useEffect(() => {
    if (hasTutorial || initialSec <= 0) {
      return undefined
    }

    let current = initialSec

    const interval = setInterval(() => {
      current = Math.max(0, current - 1)
      setTick({ key: introKey, value: current })

      if (current <= 0) {
        clearInterval(interval)
      }
    }, 1000)

    return () => clearInterval(interval)
  }, [hasTutorial, introKey, initialSec])

  if (hasTutorial && tutorial) {
    if (manager) {
      const safeIndex = Math.max(0, Math.min(tutorial.length - 1, stepIndex))
      const currentStep = tutorial[safeIndex]
      const isFirst = safeIndex === 0
      const isLast = safeIndex === tutorial.length - 1

      return (
        <section className="mx-auto flex w-full max-w-4xl flex-1 flex-col items-center justify-center px-4 py-6">
          <motion.div
            key={`${introKey}-tutorial`}
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ type: "spring", stiffness: 260, damping: 24 }}
            className="flex w-full flex-col gap-4 rounded-3xl bg-white p-6 text-slate-900 shadow-2xl sm:p-8"
          >
            <div className="flex items-center justify-between text-sm font-bold text-slate-500">
              <span>{t("game:minigameTutorialHeading", "How to play")}</span>
              <span className="tabular-nums">
                {safeIndex + 1}/{tutorial.length}
              </span>
            </div>

            <h1 className="text-left text-2xl leading-tight font-black text-slate-900 sm:text-3xl">
              {currentStep.text}
            </h1>

            <div className="aspect-video w-full overflow-hidden rounded-2xl border border-slate-200 bg-slate-100">
              <img
                src={currentStep.image}
                alt={currentStep.text}
                className="h-full w-full object-cover"
              />
            </div>

            <div className="mt-1 flex flex-col items-center gap-3">
              <div className="flex items-center justify-center gap-3">
                <button
                  type="button"
                  disabled={isFirst || isStarting}
                  onClick={() => setStep(safeIndex - 1)}
                  className={clsx(
                    "min-w-32 rounded-lg px-6 py-2.5 text-base font-bold transition-colors",
                    isFirst || isStarting
                      ? "cursor-not-allowed bg-slate-200 text-slate-400"
                      : "cursor-pointer bg-slate-200 text-slate-800 hover:bg-slate-300",
                  )}
                >
                  {t("game:minigameTutorialPrevious", "Previous")}
                </button>

                <button
                  type="button"
                  disabled={isStarting}
                  onClick={() => {
                    if (isLast) {
                      handleStartFromTutorial()
                    } else {
                      setStep(safeIndex + 1)
                    }
                  }}
                  className="min-w-32 cursor-pointer rounded-lg bg-blue-600 px-6 py-2.5 text-base font-bold text-white shadow-sm transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isLast
                    ? t("game:minigameTutorialStart", "Start Game")
                    : t("game:minigameTutorialNext", "Next")}
                </button>
              </div>

              <button
                type="button"
                disabled={isStarting}
                onClick={handleStartFromTutorial}
                className="cursor-pointer text-sm font-bold text-slate-700 transition-colors hover:text-slate-950 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {t("game:minigameTutorialSkip", "Skip tutorial")}
              </button>
            </div>
          </motion.div>
        </section>
      )
    }

    return (
      <section className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center px-4 py-8 text-center">
        <motion.div
          key={`${minigameId}-${roundNumber}`}
          initial={{ opacity: 0, scale: 0.9, y: 16 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ type: "spring", stiffness: 260, damping: 20 }}
          className="flex w-full flex-col items-center gap-6 rounded-3xl border border-white/15 bg-black/45 p-10 text-white shadow-2xl backdrop-blur-xl md:p-14"
        >
          <h1 className="text-4xl font-black tracking-tight text-white drop-shadow-md md:text-6xl">
            {t("game:minigameTutorialGetReady", "Get Ready!")}
          </h1>

          <Loader
            className="h-16 w-16 text-amber-300 md:h-20 md:w-20"
            label={t("common:loading")}
          />

          <p className="text-xl font-bold text-white/85 md:text-2xl">
            {t("common:loading")}
          </p>
        </motion.div>
      </section>
    )
  }

  const remaining = tick.key === introKey ? tick.value : initialSec

  return (
    <section className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center px-4 py-8 text-center">
      <motion.div
        key={`${minigameId}-${roundNumber}`}
        initial={{ opacity: 0, scale: 0.9, y: 16 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: "spring", stiffness: 260, damping: 20 }}
        className="flex w-full flex-col items-center gap-5 rounded-3xl border border-white/15 bg-black/45 p-8 text-white shadow-2xl backdrop-blur-xl md:p-12"
      >
        <span className="rounded-full bg-amber-400/20 px-4 py-1 text-xs font-black tracking-widest text-amber-300 uppercase">
          {t("game:minigameRoundBadge", {
            defaultValue: "Mini-Game Round {{round}}",
            round: roundNumber,
          })}
        </span>

        {icon && (
          <motion.div
            animate={{ scale: [1, 1.12, 1], rotate: [0, -4, 4, 0] }}
            transition={{ duration: 1.6, repeat: Infinity, repeatDelay: 0.4 }}
            className="text-7xl drop-shadow-lg md:text-8xl"
            aria-hidden="true"
          >
            <AwardBadgeIcon
              icon={icon}
              className="text-7xl md:text-8xl"
              imgClassName="h-24 w-24 md:h-28 md:w-28"
            />
          </motion.div>
        )}

        <h1 className="text-4xl font-black tracking-tight text-white drop-shadow-md md:text-6xl">
          {name}
        </h1>

        {description && (
          <p className="max-w-xl text-base font-medium text-white/80 md:text-xl">
            {description}
          </p>
        )}

        <div className="mt-2 flex flex-col items-center gap-1">
          <span className="text-xs font-bold tracking-[0.2em] text-white/50 uppercase">
            {t("game:minigameStartingIn", "Starting in")}
          </span>
          <motion.span
            key={remaining}
            initial={{ scale: 1.35, opacity: 0.6 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ duration: 0.25 }}
            className="text-6xl leading-none font-black text-amber-300 tabular-nums drop-shadow-lg md:text-7xl"
          >
            {remaining}
          </motion.span>
        </div>
      </motion.div>
    </section>
  )
}

export default MinigameIntro

import type { CommonStatusDataMap } from "@razzia/common/types/game/status"
import { preloadClientMinigame } from "@razzia/minigames/client-registry"
import { motion } from "motion/react"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"

interface Props {
  data: CommonStatusDataMap["MINIGAME_INTRO"]
  manager?: boolean
}

const MinigameIntro = ({
  data: { minigameId, name, icon, description, roundNumber, countdownSec },
}: Props) => {
  const { t } = useTranslation()
  const introKey = `${minigameId}-${roundNumber}-${countdownSec}`
  const initialSec = Math.max(0, countdownSec)
  const [tick, setTick] = useState({ key: introKey, value: initialSec })

  useEffect(() => {
    void preloadClientMinigame(minigameId)
  }, [minigameId])

  useEffect(() => {
    if (initialSec <= 0) {
      return undefined
    }

    const interval = setInterval(() => {
      setTick((prev) => {
        const current = prev.key === introKey ? prev.value : initialSec

        return {
          key: introKey,
          value: current > 0 ? current - 1 : 0,
        }
      })
    }, 1000)

    return () => clearInterval(interval)
  }, [introKey, initialSec])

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

        <motion.div
          animate={{ scale: [1, 1.12, 1], rotate: [0, -4, 4, 0] }}
          transition={{ duration: 1.6, repeat: Infinity, repeatDelay: 0.4 }}
          className="text-7xl drop-shadow-lg md:text-8xl"
          aria-hidden="true"
        >
          {icon}
        </motion.div>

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

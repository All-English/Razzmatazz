import { EVENTS } from "@razzia/common/constants"
import type { ManagerStatusDataMap } from "@razzia/common/types/game/status"
import AvatarCharacter from "@razzia/web/components/AvatarCharacter"
import Fire from "@razzia/web/features/game/components/icons/Fire"
import {
  useEvent,
  useSocket,
} from "@razzia/web/features/game/contexts/socket-context"
import { useGameModeStore } from "@razzia/web/features/game/stores/gameMode"
import { useManagerStore } from "@razzia/web/features/game/stores/manager"
import { Gamepad2 } from "lucide-react"
import { AnimatePresence, motion, useSpring, useTransform } from "motion/react"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"

interface Props {
  data: ManagerStatusDataMap["SHOW_LEADERBOARD"]
}

const AnimatedPoints = ({ from, to }: { from: number; to: number }) => {
  const spring = useSpring(from, { stiffness: 1000, damping: 30 })
  const display = useTransform(spring, (value) => Math.round(value))
  const [displayValue, setDisplayValue] = useState(from)

  useEffect(() => {
    spring.set(to)
    const unsubscribe = display.on("change", (latest) => {
      setDisplayValue(latest)
    })

    return unsubscribe
  }, [to, spring, display])

  return <span className="drop-shadow-md">{displayValue}</span>
}

const StreakBadge = ({ streak }: { streak: number }) => (
  <AnimatePresence>
    {streak >= 2 && (
      <motion.div
        key="streak"
        initial={{ opacity: 0, scale: 0.5, x: -10 }}
        animate={{ opacity: 1, scale: 1, x: 0 }}
        exit={{ opacity: 0, scale: 0.5, x: -10 }}
        transition={{ type: "spring", stiffness: 400, damping: 20 }}
        className="ml-2 flex items-center gap-1 rounded-full bg-amber-700 p-1"
      >
        <Fire className="size-7" />
      </motion.div>
    )}
  </AnimatePresence>
)

const Leaderboard = ({ data: { oldLeaderboard, leaderboard } }: Props) => {
  const [animState, setAnimState] = useState<{
    source: typeof leaderboard
    animated: boolean
  }>({ source: leaderboard, animated: false })
  const [launchState, setLaunchState] = useState<{
    source: typeof leaderboard
    launching: boolean
  }>({ source: leaderboard, launching: false })
  const { socket } = useSocket()
  const { gameId } = useManagerStore()
  const { minigameOptions } = useGameModeStore()
  const { t } = useTranslation()
  const hasMinigameMode =
    minigameOptions !== null && minigameOptions.selection !== "none"

  const isAnimating =
    animState.source === leaderboard ? animState.animated : false
  const displayedLeaderboard = isAnimating ? leaderboard : oldLeaderboard
  const isLaunching =
    launchState.source === leaderboard ? launchState.launching : false

  useEvent(EVENTS.GAME.ERROR_MESSAGE, () => {
    setLaunchState({ source: leaderboard, launching: false })
  })

  const handleLaunchMinigameNow = () => {
    if (!gameId || isLaunching) {
      return
    }

    setLaunchState({ source: leaderboard, launching: true })
    socket.emit(EVENTS.MINIGAME.LAUNCH_NOW, { gameId })
  }

  useEffect(() => {
    const timer = setTimeout(() => {
      setAnimState({ source: leaderboard, animated: true })
    }, 1600)

    return () => {
      clearTimeout(timer)
    }
  }, [oldLeaderboard, leaderboard])

  return (
    <section className="relative mx-auto flex w-full max-w-4xl flex-1 flex-col items-center justify-center px-2">
      <h2 className="mb-6 text-5xl font-bold text-white drop-shadow-md">
        {t("game:leaderboard")}
      </h2>
      <div className="flex w-full flex-col gap-2">
        <AnimatePresence mode="popLayout">
          {displayedLeaderboard.map(
            ({ id, username, points, streak, avatar, accessory }) => (
              <motion.div
                key={id}
                layout
                initial={{ opacity: 0, y: 50 }}
                animate={{
                  opacity: 1,
                  y: 0,
                }}
                exit={{
                  opacity: 0,
                  y: 50,
                  transition: { duration: 0.2 },
                }}
                transition={{
                  layout: {
                    type: "spring",
                    stiffness: 350,
                    damping: 25,
                  },
                }}
                className="bg-primary flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-3xl font-bold text-white"
              >
                <span className="flex items-center gap-3 drop-shadow-md">
                  <AvatarCharacter
                    avatar={avatar}
                    accessory={accessory}
                    size={42}
                    animated={false}
                  />
                  {username}
                  <StreakBadge streak={streak} />
                </span>
                {isAnimating ? (
                  <AnimatedPoints
                    from={oldLeaderboard.find((u) => u.id === id)?.points ?? 0}
                    to={leaderboard.find((u) => u.id === id)?.points ?? 0}
                  />
                ) : (
                  <span className="drop-shadow-md">{points}</span>
                )}
              </motion.div>
            ),
          )}
        </AnimatePresence>
      </div>

      {hasMinigameMode && (
        <button
          type="button"
          disabled={isLaunching}
          onClick={handleLaunchMinigameNow}
          className="mt-6 flex cursor-pointer items-center gap-2 rounded-xl border border-amber-300/35 bg-amber-500/20 px-5 py-2.5 text-sm font-black text-amber-100 shadow-lg backdrop-blur-md transition-all hover:bg-amber-500/30 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Gamepad2 className="size-4" />
          <span>{t("game:launchMinigameNow", "Play Mini-Game Now")}</span>
        </button>
      )}
    </section>
  )
}

export default Leaderboard

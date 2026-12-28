import { EVENTS } from "@razzia/common/constants"
import type { RacePlayerProgress } from "@razzia/common/types/game"
import type { ManagerStatusDataMap } from "@razzia/common/types/game/status"
import AlertDialog from "@razzia/web/components/AlertDialog"
import AvatarCharacter from "@razzia/web/components/AvatarCharacter"
import {
  useEvent,
  useSocket,
} from "@razzia/web/features/game/contexts/socket-context"
import { useAudioStore } from "@razzia/web/features/game/stores/audio"
import { useManagerStore } from "@razzia/web/features/game/stores/manager"
import { SFX } from "@razzia/web/features/game/utils/constants"
import clsx from "clsx"
import {
  ArrowLeftRight,
  Flag,
  RotateCcw,
  Timer,
  Trophy,
  Zap,
} from "lucide-react"
import { motion } from "motion/react"
import { memo, useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import useSound from "use-sound"

interface Props {
  data: ManagerStatusDataMap["RACE_PROGRESS"]
}

type LaneFlashKind = "correct" | "reset" | "finished"

interface LaneFlashState {
  kind: LaneFlashKind
  token: number
}

const FLASH_DURATION_MS: Record<LaneFlashKind, number> = {
  correct: 650,
  reset: 1050,
  finished: 1400,
}

const formatElapsedTime = (ms: number): string => {
  const safeSeconds = Math.max(0, Math.floor(ms / 1000))
  const minutes = Math.floor(safeSeconds / 60)
  const seconds = safeSeconds % 60

  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`
}

const formatFinishTime = (ms: number | null): string => {
  if (ms === null || !Number.isFinite(ms) || ms < 0) {
    return "—"
  }

  const totalTenths = Math.round(ms / 100)
  const tenths = totalTenths % 10
  const totalSeconds = Math.floor(totalTenths / 10)
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60

  if (minutes > 0) {
    return `${minutes}:${String(seconds).padStart(2, "0")}.${tenths}`
  }

  return `${seconds}.${tenths}s`
}

const getRankBadgeClass = (rank: number, disconnected: boolean): string => {
  if (disconnected) {
    return "border-white/20 bg-slate-800/70 text-white/50"
  }

  if (rank === 1) {
    return "border-amber-300/80 bg-amber-400 text-slate-950 shadow-amber-400/30 shadow-md"
  }

  if (rank === 2) {
    return "border-slate-200/80 bg-slate-300 text-slate-950"
  }

  if (rank === 3) {
    return "border-orange-300/70 bg-amber-700 text-amber-50"
  }

  return "border-white/15 bg-white/10 text-white/90"
}

const getAvatarPose = (
  player: RacePlayerProgress,
  flashKind?: LaneFlashKind,
) => {
  if (player.finishRank !== null) {
    return "celebrate" as const
  }

  if (!player.connected) {
    return "idle" as const
  }

  if (flashKind === "reset") {
    return "stumble" as const
  }

  return "run" as const
}

const getLaneSurfaceClass = (
  isFinished: boolean,
  isAway: boolean,
  flashKind?: LaneFlashKind,
): string => {
  if (flashKind === "reset") {
    return "border-rose-400 bg-rose-500/20 ring-2 ring-rose-400/80"
  }

  if (flashKind === "finished") {
    return "border-amber-300 bg-amber-400/20 ring-2 ring-amber-300/80"
  }

  if (flashKind === "correct") {
    return "border-emerald-400/80 bg-emerald-500/15 ring-2 ring-emerald-400/60"
  }

  if (isFinished) {
    return "border-amber-300/45 bg-amber-400/10"
  }

  if (isAway) {
    return "border-dashed border-white/25 bg-white/5 opacity-60"
  }

  return "border-white/10 bg-white/10"
}

const getProgressBarClass = (
  isFinished: boolean,
  isAway: boolean,
  flashKind?: LaneFlashKind,
): string => {
  if (flashKind === "reset") {
    return "bg-gradient-to-r from-rose-500 to-red-400"
  }

  if (isFinished) {
    return "bg-gradient-to-r from-amber-400 via-yellow-300 to-emerald-400"
  }

  if (isAway) {
    return "bg-slate-500/70"
  }

  return "bg-gradient-to-r from-amber-500 via-orange-400 to-amber-300"
}

const RaceElapsedTimer = memo(({ startedAt }: { startedAt: number }) => {
  const [elapsedSec, setElapsedSec] = useState(() =>
    Math.max(0, Math.floor((Date.now() - startedAt) / 1000)),
  )

  useEffect(() => {
    const updateElapsed = () => {
      const nextSec = Math.max(0, Math.floor((Date.now() - startedAt) / 1000))
      setElapsedSec((prev) => (prev === nextSec ? prev : nextSec))
    }

    updateElapsed()
    const interval = setInterval(updateElapsed, 500)

    return () => clearInterval(interval)
  }, [startedAt])

  return (
    <div className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3.5 py-1.5 text-sm font-black text-white tabular-nums">
      <Timer className="size-4 shrink-0 text-white/75" />
      <span>{formatElapsedTime(elapsedSec * 1000)}</span>
    </div>
  )
})

RaceElapsedTimer.displayName = "RaceElapsedTimer"

interface RaceLaneRowProps {
  player: RacePlayerProgress
  index: number
  safeGoal: number
  isCompact: boolean
  avatarSize: number
  flashKind?: LaneFlashKind
  awayLabel: string
  resetBannerLabel: string
  finishedBadgeLabel: string
}

const RaceLaneRow = memo(
  ({
    player,
    index,
    safeGoal,
    isCompact,
    avatarSize,
    flashKind,
    awayLabel,
    resetBannerLabel,
    finishedBadgeLabel,
  }: RaceLaneRowProps) => {
    const playerGoal = Math.max(1, player.goal || safeGoal)
    const pct = Math.max(0, Math.min(100, (player.progress / playerGoal) * 100))
    const isFinished = player.finishRank !== null
    const isAway = !player.connected
    const displayRank = player.finishRank ?? index + 1

    return (
      <motion.div
        layout="position"
        transition={{ type: "spring", stiffness: 300, damping: 30 }}
        className={clsx(
          "flex items-center gap-3 rounded-2xl border transition-colors duration-200",
          isCompact ? "px-3 py-1.5" : "px-4 py-2.5",
          getLaneSurfaceClass(isFinished, isAway, flashKind),
        )}
      >
        {/* Rank Badge */}
        <div
          className={clsx(
            "flex shrink-0 items-center justify-center rounded-xl border font-black tabular-nums",
            isCompact ? "size-7 text-xs" : "size-10 text-base",
            getRankBadgeClass(displayRank, isAway),
          )}
        >
          {displayRank}
        </div>

        {/* Player Name */}
        <div
          className={clsx(
            "flex shrink-0 items-center gap-1.5 overflow-hidden",
            isCompact ? "w-28 md:w-36" : "w-32 md:w-44",
          )}
        >
          <span
            className={clsx(
              "truncate font-extrabold text-white drop-shadow-sm",
              isCompact ? "text-sm" : "text-base md:text-lg",
            )}
            title={player.username}
          >
            {player.username}
          </span>
          {isAway && (
            <span className="shrink-0 rounded-full border border-amber-300/40 bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-black tracking-wide text-amber-200 uppercase">
              {awayLabel}
            </span>
          )}
        </div>

        {/* Track Lane */}
        <div
          className={clsx(
            "relative flex min-w-0 flex-1 items-center overflow-hidden rounded-full border border-white/10 bg-slate-950/65",
            isCompact ? "h-8" : "h-12",
          )}
        >
          {/* Subtle Lane Stripes */}
          <div
            className="pointer-events-none absolute inset-x-0 top-1/2 h-px -translate-y-1/2 border-t border-dashed border-white/15"
            aria-hidden="true"
          />

          {/* Checkered Finish Line */}
          <div
            className={clsx(
              "pointer-events-none absolute inset-y-0 right-0 z-10 flex items-center",
              isCompact ? "w-3" : "w-4",
            )}
            style={{
              backgroundImage:
                "conic-gradient(#ffffff 25%, #0f172a 0 50%, #ffffff 0 75%, #0f172a 0)",
              backgroundSize: "8px 8px",
            }}
            aria-hidden="true"
          />

          {/* Progress Bar Fill */}
          <div
            className={clsx(
              "absolute top-1 bottom-1 left-0 rounded-r-full transition-all duration-300 ease-out",
              getProgressBarClass(isFinished, isAway, flashKind),
            )}
            style={{
              width: isCompact
                ? `calc(16px + (100% - 44px) * ${pct / 100})`
                : `calc(24px + (100% - 60px) * ${pct / 100})`,
            }}
          />

          {/* Padded Runner Track Area */}
          <div
            className={clsx(
              "h-full w-full",
              isCompact ? "pr-7 pl-4" : "pr-9 pl-6",
            )}
          >
            <div className="relative h-full w-full">
              {/* Runner Avatar */}
              <div
                className="pointer-events-none absolute top-1/2 z-20 -translate-x-1/2 -translate-y-1/2 transition-[left] duration-300 ease-out"
                style={{ left: `${pct}%` }}
              >
                <AvatarCharacter
                  avatar={player.avatar}
                  accessory={player.accessory}
                  size={avatarSize}
                  pose={getAvatarPose(player, flashKind)}
                />
              </div>
            </div>
          </div>

          {/* Wipeout Reset Pill Overlay */}
          {flashKind === "reset" && (
            <span className="pointer-events-none absolute left-1/2 z-30 -translate-x-1/2 animate-bounce rounded-full border border-rose-200 bg-rose-600 px-2.5 py-0.5 text-[11px] font-black tracking-wide text-white uppercase shadow-lg">
              {resetBannerLabel}
            </span>
          )}
        </div>

        {/* Progress / Finish Time Badge */}
        <div
          className={clsx(
            "flex shrink-0 flex-col items-end justify-center",
            isCompact ? "w-20" : "w-28",
          )}
        >
          {isFinished ? (
            <div className="flex flex-col items-end leading-tight">
              <span
                className={clsx(
                  "inline-flex items-center gap-1 rounded-full border border-emerald-300/60 bg-emerald-500/25 px-2 py-0.5 font-black text-emerald-100 uppercase",
                  isCompact ? "text-[10px]" : "text-[11px]",
                )}
              >
                <Flag className="size-3 shrink-0" />
                <span>{finishedBadgeLabel}</span>
              </span>
              <span
                className={clsx(
                  "font-black text-amber-200 tabular-nums",
                  isCompact ? "text-xs" : "text-sm",
                )}
              >
                {formatFinishTime(player.finishTimeMs)}
              </span>
            </div>
          ) : (
            <span
              className={clsx(
                "rounded-xl border border-white/10 bg-black/35 px-2.5 py-1 font-black text-white tabular-nums",
                isCompact ? "text-xs" : "text-sm md:text-base",
              )}
            >
              {player.progress} / {playerGoal}
            </span>
          )}
        </div>
      </motion.div>
    )
  },
)

RaceLaneRow.displayName = "RaceLaneRow"

const RaceProgress = ({ data }: Props) => {
  const { t } = useTranslation()
  const { socket } = useSocket()
  const { gameId } = useManagerStore()
  const [live, setLive] = useState<{
    base: Props["data"]
    value: Props["data"]
  } | null>(null)
  const [showEndConfirm, setShowEndConfirm] = useState(false)
  const [flashes, setFlashes] = useState<Map<string, LaneFlashState>>(
    () => new Map(),
  )

  const seenSeqRef = useRef<Map<string, number>>(new Map())
  const seededBaseRef = useRef<Props["data"] | null>(null)
  const flashTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(
    new Map(),
  )
  const flashTokenRef = useRef(0)

  const progress = live?.base === data ? live.value : data

  const {
    subject,
    raceRound,
    goal,
    penaltyMode,
    direction,
    winnerTarget,
    winnersFilled,
    startedAt,
    players,
  } = progress

  const [playMusic, { stop: stopMusic }] = useSound(SFX.ANSWERS.MUSIC, {
    volume: 0.2,
    interrupt: true,
    loop: true,
    onload: () => {
      useAudioStore.getState().syncHowler()
    },
  })

  useEffect(() => {
    useAudioStore.getState().syncHowler()
    playMusic()
  }, [playMusic])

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
    const timers = flashTimersRef.current

    return () => {
      for (const timer of timers.values()) {
        clearTimeout(timer)
      }

      timers.clear()
    }
  }, [])

  const triggerLaneFlash = (clientId: string, kind: LaneFlashKind) => {
    const existing = flashTimersRef.current.get(clientId)

    if (existing !== undefined) {
      clearTimeout(existing)
    }

    flashTokenRef.current += 1
    const token = flashTokenRef.current

    setFlashes((prev) => {
      const next = new Map(prev)
      next.set(clientId, { kind, token })

      return next
    })

    const timer = setTimeout(() => {
      setFlashes((prev) => {
        if (prev.get(clientId)?.token !== token) {
          return prev
        }

        const next = new Map(prev)
        next.delete(clientId)

        return next
      })
      flashTimersRef.current.delete(clientId)
    }, FLASH_DURATION_MS[kind])

    flashTimersRef.current.set(clientId, timer)
  }

  useEvent(EVENTS.RACE.PROGRESS, (updated) => {
    if (seededBaseRef.current !== data) {
      seededBaseRef.current = data
      seenSeqRef.current = new Map()

      for (const p of data.players) {
        if (p.lastEventSeq !== undefined) {
          seenSeqRef.current.set(p.clientId, p.lastEventSeq)
        }
      }
    }

    for (const p of updated.players) {
      const { lastEvent, lastEventSeq } = p

      if (lastEventSeq === undefined) {
        continue
      }

      const prevSeq = seenSeqRef.current.get(p.clientId)

      if (prevSeq !== lastEventSeq) {
        seenSeqRef.current.set(p.clientId, lastEventSeq)

        if (
          lastEvent === "reset" ||
          lastEvent === "correct" ||
          lastEvent === "finished"
        ) {
          triggerLaneFlash(p.clientId, lastEvent)
        }
      }
    }

    setLive({ base: data, value: updated })
  })

  useEffect(() => {
    if (seededBaseRef.current !== data) {
      seededBaseRef.current = data
      seenSeqRef.current = new Map()

      for (const p of data.players) {
        if (p.lastEventSeq !== undefined) {
          seenSeqRef.current.set(p.clientId, p.lastEventSeq)
        }
      }
    }
  }, [data])

  const handleConfirmEndRace = () => {
    setShowEndConfirm(false)

    if (gameId) {
      socket.emit(EVENTS.MANAGER.END_GAME_EARLY, { gameId })
    }
  }

  const isCompact = players.length > 10
  const avatarSize = isCompact ? 32 : 44
  const safeGoal = Math.max(1, goal)
  const awayLabel = t("game:awayBadge", "Away")
  const resetBannerLabel = t("game:race.resetBanner")
  const finishedBadgeLabel = t("game:race.finishedBadge")

  return (
    <section className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-4 px-4 pt-2 pb-16 md:px-6">
      {/* Header Bar */}
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/15 bg-black/45 px-5 py-3.5 text-white shadow-xl backdrop-blur-xl">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-amber-300/60 bg-amber-400/20 px-3.5 py-1 text-sm font-black tracking-wide text-amber-200 uppercase">
            <Flag className="size-4 shrink-0" />
            <span>{t("game:race.roundBadge", { round: raceRound })}</span>
          </span>

          <h1 className="truncate text-xl font-black tracking-tight text-white md:text-2xl">
            {subject}
          </h1>

          <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-bold tracking-wider text-white/90 uppercase">
            {penaltyMode === "reset" ? (
              <>
                <RotateCcw className="size-3.5 shrink-0 text-rose-300" />
                <span>{t("game:race.classicMode")}</span>
              </>
            ) : (
              <>
                <Zap className="size-3.5 shrink-0 text-emerald-300" />
                <span>{t("game:race.fastMode")}</span>
              </>
            )}
          </span>

          {direction === "reversed" && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-sky-300/40 bg-sky-500/20 px-3 py-1 text-xs font-bold tracking-wider text-sky-100 uppercase">
              <ArrowLeftRight className="size-3.5 shrink-0" />
              <span>{t("game:race.directionReversed")}</span>
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center gap-2 rounded-xl border border-amber-300/35 bg-amber-400/15 px-3.5 py-1.5 text-sm font-black text-amber-100 tabular-nums">
            <Trophy className="size-4 shrink-0 text-amber-300" />
            <span>
              {t("game:race.winnersProgress", {
                filled: winnersFilled,
                target: winnerTarget,
              })}
            </span>
          </div>

          <RaceElapsedTimer startedAt={startedAt} />

          <button
            type="button"
            onClick={() => setShowEndConfirm(true)}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-rose-300/45 bg-rose-500/85 px-4 py-1.5 text-sm font-black text-white shadow-md transition-all hover:bg-rose-500 active:scale-95"
          >
            <Flag className="size-4 shrink-0" />
            <span>{t("game:race.endRace")}</span>
          </button>
        </div>
      </header>

      {/* Race Track */}
      <div
        className={clsx(
          "flex w-full flex-1 flex-col rounded-3xl border border-white/15 bg-black/45 p-3 shadow-2xl backdrop-blur-xl md:p-5",
          isCompact &&
            "max-h-[calc(100dvh-210px)] overflow-y-auto",
        )}
      >
        <div
          className={clsx(
            "flex w-full flex-col",
            isCompact ? "gap-1.5" : "gap-2.5",
          )}
        >
          {players.map((player, index) => (
            <RaceLaneRow
              key={player.clientId}
              player={player}
              index={index}
              safeGoal={safeGoal}
              isCompact={isCompact}
              avatarSize={avatarSize}
              flashKind={flashes.get(player.clientId)?.kind}
              awayLabel={awayLabel}
              resetBannerLabel={resetBannerLabel}
              finishedBadgeLabel={finishedBadgeLabel}
            />
          ))}

          {players.length === 0 && (
            <div className="flex items-center justify-center py-16 text-center text-lg font-bold text-white/60">
              {t("game:waitingForPlayers")}
            </div>
          )}
        </div>
      </div>

      <AlertDialog
        open={showEndConfirm}
        onOpenChange={setShowEndConfirm}
        title={t("game:race.endRace")}
        description={t("game:endEarlyConfirm")}
        confirmLabel={t("game:endEarlyYes")}
        onConfirm={handleConfirmEndRace}
      />
    </section>
  )
}

export default RaceProgress

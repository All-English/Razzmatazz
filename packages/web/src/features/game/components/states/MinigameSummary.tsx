import { EVENTS } from "@razzia/common/constants"
import type {
  MinigameAward,
  MinigameAwardWinner,
  MinigameLeaderboardEntry,
} from "@razzia/common/types/game"
import type { CommonStatusDataMap } from "@razzia/common/types/game/status"
import { getClientMinigame } from "@razzia/minigames/client-registry"
import AwardBadgeIcon from "@razzia/web/components/AwardBadgeIcon"
import {
  useEvent,
  useSocket,
} from "@razzia/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzia/web/features/game/stores/manager"
import { usePlayerStore } from "@razzia/web/features/game/stores/player"
import clsx from "clsx"
import { motion } from "motion/react"
import { useCallback, useEffect, useState } from "react"
import { useTranslation } from "react-i18next"

const TOP_LEADERBOARD_COUNT = 5

interface Props {
  data: CommonStatusDataMap["MINIGAME_SUMMARY"]
  manager?: boolean
}

const getRankStyle = (rank: number) => {
  if (rank === 1) {
    return "border-amber-400/50 bg-amber-500/20 text-amber-100"
  }

  if (rank === 2) {
    return "border-slate-300/40 bg-slate-300/15 text-slate-100"
  }

  if (rank === 3) {
    return "border-orange-400/40 bg-orange-500/15 text-orange-100"
  }

  return "border-white/10 bg-white/5 text-white/90"
}

const isMatchingWinner = (
  winner: MinigameAwardWinner,
  clientId: string,
  username?: string,
) =>
  winner.clientId === clientId ||
  (username !== undefined && winner.username === username)

const isMatchingEntry = (
  entry: MinigameLeaderboardEntry,
  clientId: string,
  username?: string,
) =>
  entry.clientId === clientId ||
  (username !== undefined && entry.username === username)

const findMatchingWinner = (
  winners: MinigameAward["winners"],
  clientId: string,
  username?: string,
) => winners.find((winner) => isMatchingWinner(winner, clientId, username))

const MinigameSummary = ({
  data: { minigameId, name, roundNumber, result },
  manager,
}: Props) => {
  const { t } = useTranslation()
  const { socket, clientId } = useSocket()
  const { gameId } = useManagerStore()
  const { player } = usePlayerStore()
  const [showAllLeaderboard, setShowAllLeaderboard] = useState(false)
  const summaryKey = `${minigameId}:${roundNumber}`
  const [continueState, setContinueState] = useState<{
    key: string
    continuing: boolean
  }>({ key: summaryKey, continuing: false })
  const isContinuing =
    continueState.key === summaryKey ? continueState.continuing : false
  const plugin = getClientMinigame(minigameId)
  const leaderboard = result.leaderboard ?? []
  const { awards } = result
  const isPlayerView = !manager
  const myUsername = player?.username

  const myAwards = isPlayerView
    ? awards.filter(
        (award) =>
          findMatchingWinner(award.winners, clientId, myUsername) !== undefined,
      )
    : []
  const myEntry = isPlayerView
    ? leaderboard.find((entry) => isMatchingEntry(entry, clientId, myUsername))
    : undefined

  useEvent(EVENTS.GAME.ERROR_MESSAGE, () => {
    setContinueState({ key: summaryKey, continuing: false })
  })

  const handleContinue = useCallback(() => {
    if (!gameId || isContinuing) {
      return
    }

    setContinueState({ key: summaryKey, continuing: true })
    socket.emit(EVENTS.MINIGAME.CONTINUE, { gameId })
  }, [gameId, isContinuing, summaryKey, socket])

  useEffect(() => {
    if (!manager || isContinuing) {
      return undefined
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) {
        return
      }

      if (
        event.code !== "Space" &&
        event.code !== "ArrowRight" &&
        event.code !== "ArrowDown"
      ) {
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

      event.preventDefault()
      handleContinue()
    }

    window.addEventListener("keydown", handleKeyDown)

    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [manager, isContinuing, handleContinue])

  if (isPlayerView) {
    return (
      <section className="mx-auto flex w-full max-w-lg flex-1 flex-col items-center justify-center px-4 py-6">
        <motion.div
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35 }}
          className="flex w-full flex-col items-center gap-6 rounded-3xl border border-white/15 bg-black/50 p-6 text-white shadow-2xl backdrop-blur-xl sm:p-8"
        >
          <h1 className="flex items-center justify-center gap-2.5 text-center text-2xl font-black drop-shadow-md sm:text-3xl">
            <AwardBadgeIcon
              icon={plugin?.manifest.icon}
              imgClassName="h-9 w-9 shrink-0"
            />
            <span>{result.summaryTitle ?? name}</span>
          </h1>

          {myEntry && (
            <div className="flex w-full flex-col items-center gap-4">
              <div
                className={clsx(
                  "flex min-w-36 items-center justify-center rounded-3xl border-2 px-8 py-4 shadow-xl",
                  getRankStyle(myEntry.rank),
                )}
              >
                <span className="text-6xl leading-none font-black tabular-nums sm:text-7xl">
                  #{myEntry.rank}
                </span>
              </div>
              <p className="text-center text-2xl font-black text-white tabular-nums sm:text-3xl">
                {myEntry.scoreLabel ?? myEntry.score}
              </p>
            </div>
          )}

          {myAwards.length > 0 && (
            <div className="flex w-full flex-col gap-3">
              <div className="text-center text-sm font-black tracking-widest text-amber-200 uppercase">
                <span>{t("game:minigameYourAwards", "Your Awards")}</span>
              </div>
              <div className="flex flex-col gap-3">
                {myAwards.map((award) => {
                  const myWinner = findMatchingWinner(
                    award.winners,
                    clientId,
                    myUsername,
                  )

                  return (
                    <div
                      key={`mine-${award.id}`}
                      className="flex items-center justify-between gap-3 rounded-2xl border border-amber-300/40 bg-amber-500/15 p-4 shadow-lg"
                    >
                      <div className="flex min-w-0 items-center gap-3.5">
                        <AwardBadgeIcon
                          icon={award.icon}
                          className="shrink-0 text-5xl leading-none drop-shadow-md"
                          imgClassName="h-16 w-16 shrink-0 drop-shadow-md"
                        />
                        <div className="min-w-0">
                          <p className="text-xl leading-tight font-black text-white sm:text-2xl">
                            {award.title}
                          </p>
                          {award.subtitle && (
                            <p className="mt-0.5 text-sm font-medium text-white/85 sm:text-base">
                              {award.subtitle}
                            </p>
                          )}
                        </div>
                      </div>
                      {myWinner && (
                        <span className="shrink-0 rounded-full border border-cyan-300/45 bg-cyan-400/20 px-3.5 py-1.5 text-sm font-black text-cyan-100 sm:text-base">
                          {myWinner.valueLabel}
                        </span>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {!myEntry && myAwards.length === 0 && (
            <p className="animate-pulse text-center text-base font-semibold text-white/75">
              {t("game:waitingForHost")}
            </p>
          )}
        </motion.div>
      </section>
    )
  }

  const hasBothColumns = awards.length > 0 && leaderboard.length > 0
  const hasMoreThanTop = leaderboard.length > TOP_LEADERBOARD_COUNT
  const visibleLeaderboard = showAllLeaderboard
    ? leaderboard
    : leaderboard.slice(0, TOP_LEADERBOARD_COUNT)

  return (
    <section className="mx-auto flex w-full max-w-7xl flex-1 flex-col items-center justify-center gap-5 px-4 py-4 md:px-6">
      <motion.div
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35 }}
        className="flex w-full flex-col gap-6 rounded-3xl border border-white/15 bg-black/50 p-6 text-white shadow-2xl backdrop-blur-xl md:p-8"
      >
        {/* Header */}
        <div className="flex flex-col items-center gap-2 text-center">
          <span className="rounded-full bg-white/10 px-4 py-1 text-sm font-black tracking-widest text-amber-200 uppercase">
            {t("game:minigameRoundBadge", {
              defaultValue: "Mini-Game Round {{round}}",
              round: roundNumber,
            })}
          </span>
          <h1 className="flex items-center gap-3 text-4xl font-black drop-shadow-md md:text-5xl">
            <AwardBadgeIcon
              icon={plugin?.manifest.icon}
              imgClassName="h-12 w-12 shrink-0"
            />
            <span>{result.summaryTitle ?? name}</span>
          </h1>
        </div>

        {/* Main 2-Column Content */}
        <div
          className={clsx(
            "grid items-start gap-6",
            hasBothColumns && "lg:grid-cols-12",
          )}
        >
          {/* Awards */}
          {awards.length > 0 && (
            <div
              className={clsx("space-y-3", hasBothColumns && "lg:col-span-7")}
            >
              <div className="text-sm font-black tracking-widest text-amber-300 uppercase">
                <span>{t("game:minigameAwards", "Round Awards")}</span>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                {awards.map((award) => (
                  <div
                    key={award.id}
                    className="flex flex-col gap-3 rounded-2xl border border-amber-300/30 bg-amber-500/12 p-5"
                  >
                    <div className="flex items-center gap-3.5">
                      <AwardBadgeIcon
                        icon={award.icon}
                        className="shrink-0 text-5xl leading-none"
                        imgClassName="h-16 w-16 shrink-0"
                      />
                      <div className="min-w-0">
                        <h3 className="text-2xl leading-tight font-black text-white">
                          {award.title}
                        </h3>
                        {award.subtitle && (
                          <p className="mt-0.5 text-base font-semibold text-white/85">
                            {award.subtitle}
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2 pt-1">
                      {award.winners.map((winner) => (
                        <span
                          key={`${award.id}-${winner.clientId}`}
                          className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3.5 py-1.5 text-base font-bold text-white"
                        >
                          <span>{winner.username}</span>
                          <span className="font-black text-amber-200">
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

          {/* Leaderboard */}
          {leaderboard.length > 0 && (
            <div
              className={clsx("space-y-3", hasBothColumns && "lg:col-span-5")}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="text-sm font-black tracking-widest text-white/75 uppercase">
                  <span>{t("game:leaderboard", "Leaderboard")}</span>
                </div>
                {hasMoreThanTop && (
                  <button
                    type="button"
                    onClick={() => setShowAllLeaderboard((prev) => !prev)}
                    className="cursor-pointer rounded-full border border-white/20 bg-white/10 px-3.5 py-1 text-xs font-bold text-white/90 transition hover:bg-white/20"
                  >
                    {showAllLeaderboard
                      ? t("game:minigameShowTop5", "Show Top 5")
                      : t("game:minigameShowAll", {
                          defaultValue: "Show All ({{count}})",
                          count: leaderboard.length,
                        })}
                  </button>
                )}
              </div>
              <div
                className={clsx(
                  "flex flex-col gap-2.5",
                  showAllLeaderboard && "max-h-[420px] overflow-y-auto pr-1",
                )}
              >
                {visibleLeaderboard.map((entry) => (
                  <div
                    key={`${entry.playerId}-${entry.rank}`}
                    className={clsx(
                      "flex items-center justify-between gap-3 rounded-2xl border px-4 py-3.5",
                      getRankStyle(entry.rank),
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="w-10 shrink-0 text-center text-2xl font-black tabular-nums">
                        #{entry.rank}
                      </span>
                      <span className="truncate text-xl font-black">
                        {entry.username}
                      </span>
                      {entry.teamId && (
                        <span className="hidden rounded-full bg-black/25 px-2.5 py-0.5 text-xs font-bold text-white/85 sm:inline">
                          {entry.teamId}
                        </span>
                      )}
                    </div>
                    <span className="shrink-0 text-right text-lg font-black text-white/95 tabular-nums">
                      {entry.scoreLabel ?? entry.score}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Continue */}
        <div className="flex justify-center pt-2">
          <button
            type="button"
            disabled={isContinuing}
            onClick={handleContinue}
            className="flex cursor-pointer items-center gap-2 rounded-2xl bg-white px-10 py-4 text-xl font-black text-slate-950 shadow-xl transition-all hover:bg-slate-100 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <span>{t("game:minigameContinue", "Continue")}</span>
          </button>
        </div>
      </motion.div>
    </section>
  )
}

export default MinigameSummary

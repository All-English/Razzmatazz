import { EVENTS } from "@razzia/common/constants"
import type {
  MinigameAward,
  MinigameAwardWinner,
  MinigameLeaderboardEntry,
} from "@razzia/common/types/game"
import type { CommonStatusDataMap } from "@razzia/common/types/game/status"
import { getClientMinigame } from "@razzia/minigames/client-registry"
import AwardBadgeIcon from "@razzia/web/components/AwardBadgeIcon"
import { useSocket } from "@razzia/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzia/web/features/game/stores/manager"
import { usePlayerStore } from "@razzia/web/features/game/stores/player"
import clsx from "clsx"
import { motion } from "motion/react"
import { useTranslation } from "react-i18next"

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

  const handleContinue = () => {
    if (!gameId) {
      return
    }

    socket.emit(EVENTS.MINIGAME.CONTINUE, { gameId })
  }

  return (
    <section className="mx-auto flex w-full max-w-4xl flex-1 flex-col items-center justify-center gap-6 px-4 py-6">
      <motion.div
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35 }}
        className="flex w-full flex-col gap-6 rounded-3xl border border-white/15 bg-black/45 p-6 text-white shadow-2xl backdrop-blur-xl md:p-8"
      >
        {/* Header */}
        <div className="flex flex-col items-center gap-2 text-center">
          <span className="rounded-full bg-white/10 px-4 py-1 text-xs font-black tracking-widest text-amber-200 uppercase">
            {t("game:minigameRoundBadge", {
              defaultValue: "Mini-Game Round {{round}}",
              round: roundNumber,
            })}
          </span>
          <h1 className="flex items-center gap-2 text-3xl font-black drop-shadow-md md:text-4xl">
            <AwardBadgeIcon
              icon={plugin?.manifest.icon}
              imgClassName="h-10 w-10 shrink-0"
            />
            <span>{result.summaryTitle ?? name}</span>
          </h1>
        </div>

        {/* Personal Spotlight (Student Screen Only) */}
        {isPlayerView && myAwards.length > 0 && (
          <div className="space-y-3 rounded-2xl border border-cyan-300/50 bg-gradient-to-br from-amber-500/20 via-amber-400/10 to-cyan-500/20 p-4 shadow-[0_0_28px_rgba(34,211,238,0.18)] ring-1 ring-amber-300/40 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-black tracking-widest text-amber-200 uppercase">
                <span>{t("game:minigameYourAwards", "Your Awards")}</span>
              </div>
              {myEntry && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-cyan-300/50 bg-cyan-400/20 px-3 py-1 text-xs font-black text-cyan-100 tabular-nums">
                  <span>{t("game:minigameYourRank", "Your Rank")}</span>
                  <span>#{myEntry.rank}</span>
                </span>
              )}
            </div>
            <div
              className={clsx(
                "grid gap-2.5",
                myAwards.length > 1 && "sm:grid-cols-2",
              )}
            >
              {myAwards.map((award) => {
                const myWinner = findMatchingWinner(
                  award.winners,
                  clientId,
                  myUsername,
                )

                return (
                  <div
                    key={`mine-${award.id}`}
                    className="flex items-center justify-between gap-3 rounded-xl border border-amber-200/30 bg-black/35 px-3.5 py-3 shadow-inner"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <AwardBadgeIcon
                        icon={award.icon}
                        className="shrink-0 text-4xl leading-none drop-shadow-md"
                        imgClassName="h-12 w-12 shrink-0 drop-shadow-md"
                      />
                      <div className="min-w-0">
                        <p className="truncate text-base font-black text-white">
                          {award.title}
                        </p>
                        {award.subtitle && (
                          <p className="text-xs text-white/75">
                            {award.subtitle}
                          </p>
                        )}
                      </div>
                    </div>
                    {myWinner && (
                      <span className="shrink-0 rounded-full border border-cyan-300/40 bg-cyan-400/20 px-2.5 py-1 text-xs font-black text-cyan-100">
                        {myWinner.valueLabel}
                      </span>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {isPlayerView && myAwards.length === 0 && myEntry && (
          <div className="flex flex-wrap items-center justify-center gap-3 rounded-2xl border border-cyan-300/35 bg-cyan-500/10 px-4 py-3 text-white shadow-lg">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-cyan-400/20 px-3 py-1 text-xs font-black tracking-wider text-cyan-100 uppercase tabular-nums ring-1 ring-cyan-300/50">
              <span>{t("game:minigameYourRank", "Your Rank")}</span>
              <span>#{myEntry.rank}</span>
            </span>
            <span className="text-base font-black text-white tabular-nums">
              {myEntry.scoreLabel ?? myEntry.score}
            </span>
          </div>
        )}

        {/* Awards */}
        {awards.length > 0 && (
          <div className="space-y-3">
            <div className="text-xs font-black tracking-widest text-amber-300 uppercase">
              <span>{t("game:minigameAwards", "Round Awards")}</span>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {awards.map((award) => (
                <div
                  key={award.id}
                  className="flex flex-col gap-2 rounded-2xl border border-amber-300/25 bg-amber-500/10 p-4"
                >
                  <div className="flex items-center gap-3">
                    <AwardBadgeIcon
                      icon={award.icon}
                      className="shrink-0 text-3xl leading-none"
                      imgClassName="h-12 w-12 shrink-0"
                    />
                    <div className="min-w-0">
                      <h3 className="truncate text-lg font-black text-white">
                        {award.title}
                      </h3>
                      {award.subtitle && (
                        <p className="text-xs text-white/70">
                          {award.subtitle}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {award.winners.map((winner) => {
                      const isMe =
                        isPlayerView &&
                        isMatchingWinner(winner, clientId, myUsername)

                      return (
                        <span
                          key={`${award.id}-${winner.clientId}`}
                          className={clsx(
                            "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold text-white",
                            isMe
                              ? "bg-cyan-400/25 ring-1 ring-cyan-300/70"
                              : "bg-white/15",
                          )}
                        >
                          <span>{winner.username}</span>
                          <span className="text-amber-200">
                            {winner.valueLabel}
                          </span>
                        </span>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Leaderboard */}
        {leaderboard.length > 0 && (
          <div className="space-y-3">
            <div className="text-xs font-black tracking-widest text-white/60 uppercase">
              <span>{t("game:leaderboard", "Leaderboard")}</span>
            </div>
            <div className="flex max-h-72 flex-col gap-2 overflow-y-auto pr-1">
              {leaderboard.map((entry) => {
                const isMe =
                  isPlayerView && isMatchingEntry(entry, clientId, myUsername)

                return (
                  <div
                    key={`${entry.playerId}-${entry.rank}`}
                    className={clsx(
                      "flex items-center justify-between rounded-xl border px-4 py-2.5",
                      getRankStyle(entry.rank),
                      isMe && "ring-2 ring-cyan-300/75",
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="w-7 text-center text-lg font-black tabular-nums">
                        #{entry.rank}
                      </span>
                      <span className="truncate text-base font-bold">
                        {entry.username}
                      </span>
                      {entry.teamId && (
                        <span className="hidden rounded-full bg-black/25 px-2 py-0.5 text-[11px] font-semibold text-white/80 sm:inline">
                          {entry.teamId}
                        </span>
                      )}
                    </div>
                    <span className="shrink-0 text-base font-black tabular-nums">
                      {entry.scoreLabel ?? entry.score}
                    </span>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {/* Continue / Waiting */}
        <div className="flex justify-center pt-2">
          {manager ? (
            <button
              type="button"
              onClick={handleContinue}
              className="flex cursor-pointer items-center gap-2 rounded-2xl bg-white px-8 py-3.5 text-lg font-black text-slate-950 shadow-xl transition-all hover:bg-slate-100 active:scale-95"
            >
              <span>{t("game:minigameContinue", "Continue")}</span>
            </button>
          ) : (
            <p className="animate-pulse text-sm font-semibold text-white/70">
              {t("game:waitingForHost", "Waiting for the host…")}
            </p>
          )}
        </div>
      </motion.div>
    </section>
  )
}

export default MinigameSummary

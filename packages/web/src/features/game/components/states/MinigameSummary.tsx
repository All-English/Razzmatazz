import { EVENTS } from "@razzia/common/constants"
import type { CommonStatusDataMap } from "@razzia/common/types/game/status"
import { getClientMinigame } from "@razzia/minigames/client-registry"
import { useSocket } from "@razzia/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzia/web/features/game/stores/manager"
import clsx from "clsx"
import { ArrowRight, Award, Trophy } from "lucide-react"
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

const MinigameSummary = ({
  data: { minigameId, name, roundNumber, result },
  manager,
}: Props) => {
  const { t } = useTranslation()
  const { socket } = useSocket()
  const { gameId } = useManagerStore()
  const plugin = getClientMinigame(minigameId)
  const leaderboard = result.leaderboard ?? []
  const { awards } = result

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
            {plugin?.manifest.icon && (
              <span aria-hidden="true">{plugin.manifest.icon}</span>
            )}
            <span>{result.summaryTitle ?? name}</span>
          </h1>
        </div>

        {/* Awards */}
        {awards.length > 0 && (
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-xs font-black tracking-widest text-amber-300 uppercase">
              <Award className="size-4" />
              <span>{t("game:minigameAwards", "Round Awards")}</span>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {awards.map((award) => (
                <div
                  key={award.id}
                  className="flex flex-col gap-2 rounded-2xl border border-amber-300/25 bg-amber-500/10 p-4"
                >
                  <div className="flex items-start gap-3">
                    <span className="text-3xl leading-none" aria-hidden="true">
                      {award.icon}
                    </span>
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
                    {award.winners.map((winner) => (
                      <span
                        key={`${award.id}-${winner.clientId}`}
                        className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-bold text-white"
                      >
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

        {/* Leaderboard */}
        {leaderboard.length > 0 && (
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-xs font-black tracking-widest text-white/60 uppercase">
              <Trophy className="size-4" />
              <span>{t("game:leaderboard", "Leaderboard")}</span>
            </div>
            <div className="flex max-h-72 flex-col gap-2 overflow-y-auto pr-1">
              {leaderboard.map((entry) => (
                <div
                  key={`${entry.playerId}-${entry.rank}`}
                  className={clsx(
                    "flex items-center justify-between rounded-xl border px-4 py-2.5",
                    getRankStyle(entry.rank),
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
              ))}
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
              <ArrowRight className="size-5" />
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

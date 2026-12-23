import type {
  LobbyPollOption,
  LobbyPollState,
} from "@razzia/common/types/game"
import clsx from "clsx"
import { BarChart3, Check, X } from "lucide-react"
import { useTranslation } from "react-i18next"

interface LobbyPollResultsCardProps {
  poll: LobbyPollState
  onApplyWinner: (_winner: LobbyPollOption) => void
  onClosePoll: () => void
}

const LobbyPollResultsCard = ({
  poll,
  onApplyWinner,
  onClosePoll,
}: LobbyPollResultsCardProps) => {
  const { t } = useTranslation()

  const maxVotes = poll.options.reduce(
    (best, option) => (option.votes > best ? option.votes : best),
    0,
  )
  const winner =
    poll.totalVotes > 0
      ? poll.options.find((option) => option.votes === maxVotes)
      : undefined

  return (
    <div className="mb-4 w-full rounded-2xl border border-amber-300/30 bg-slate-950/65 p-4 text-white shadow-xl backdrop-blur-md">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <BarChart3 className="size-5 shrink-0 text-amber-300" />
          <h3 className="truncate text-base font-black text-white md:text-lg">
            {poll.title}
          </h3>
          <span className="shrink-0 rounded-full border border-emerald-400/30 bg-emerald-500/15 px-2.5 py-0.5 text-xs font-bold text-emerald-200 tabular-nums">
            {t("game:lobby.pollVotesCount", {
              defaultValue: "{{votes}} / {{total}} voted",
              votes: poll.totalVotes,
              total: poll.totalPlayers,
            })}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!winner}
            onClick={() => {
              if (winner) {
                onApplyWinner(winner)
              }
            }}
            className={clsx(
              "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-black transition-all",
              winner
                ? "cursor-pointer bg-emerald-500 text-white shadow hover:bg-emerald-400 active:scale-95"
                : "cursor-not-allowed bg-white/10 text-white/35",
            )}
          >
            <Check className="size-3.5" />
            <span>{t("game:lobby.applyWinner", "Apply Winner")}</span>
          </button>

          <button
            type="button"
            onClick={onClosePoll}
            className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-bold text-white/90 transition-colors hover:bg-white/20"
          >
            <X className="size-3.5" />
            <span>{t("game:lobby.closePoll", "Close Poll")}</span>
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        {poll.options.map((option) => {
          const pct =
            poll.totalVotes > 0
              ? Math.round((option.votes / poll.totalVotes) * 100)
              : 0
          const isLeader = maxVotes > 0 && option.votes === maxVotes

          return (
            <div
              key={option.id}
              className={clsx(
                "relative overflow-hidden rounded-xl border px-3.5 py-2",
                isLeader
                  ? "border-amber-400/50 bg-white/5"
                  : "border-white/10 bg-white/5",
              )}
            >
              <div
                className={clsx(
                  "pointer-events-none absolute inset-y-0 left-0 transition-all duration-300",
                  isLeader ? "bg-amber-400/30" : "bg-primary/25",
                )}
                style={{ width: `${pct}%` }}
              />
              <div className="relative flex items-center justify-between gap-3 text-sm font-bold">
                <span className="truncate text-white">{option.label}</span>
                <span className="shrink-0 text-xs font-black text-white/90 tabular-nums md:text-sm">
                  {option.votes} ({pct}%)
                </span>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

export default LobbyPollResultsCard

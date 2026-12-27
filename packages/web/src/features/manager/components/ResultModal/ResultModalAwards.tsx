import type { GameResult, QuizPlayerStat } from "@razzia/common/types/game"
import AwardBadgeIcon from "@razzia/web/components/AwardBadgeIcon"
import { Award, Trophy } from "lucide-react"
import { useMemo } from "react"
import { useTranslation } from "react-i18next"

interface Props {
  result: GameResult
}

const getAccuracyPct = (stat: QuizPlayerStat) => {
  const total = stat.correctCount + stat.wrongCount

  return total > 0 ? Math.round((stat.correctCount / total) * 100) : 0
}

const ResultModalAwards = ({ result }: Props) => {
  const { t } = useTranslation()
  const awards = result.awards ?? []

  const sortedStats = useMemo(() => {
    const stats = result.quizStats ?? []

    return [...stats].sort((a, b) => {
      if (b.points !== a.points) {
        return b.points - a.points
      }

      return b.correctCount - a.correctCount
    })
  }, [result.quizStats])

  return (
    <div className="space-y-5 p-5">
      {awards.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold tracking-wider text-amber-600 uppercase">
            <Award className="size-4" />
            <span>{t("manager:result.awards.title", "Awards")}</span>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {awards.map((award) => {
              const isQuiz = award.source === "quiz"

              return (
                <div
                  key={award.id}
                  className={
                    isQuiz
                      ? "rounded-xl border border-amber-300 bg-amber-50 p-3.5"
                      : "rounded-xl border border-gray-200 bg-gray-50 p-3.5"
                  }
                >
                  <div className="flex items-start gap-2.5">
                    <AwardBadgeIcon
                      icon={award.icon}
                      className="text-2xl leading-none"
                      imgClassName="size-8 shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold text-gray-900">
                        {award.title}
                      </p>
                      <p className="truncate text-[11px] font-medium text-gray-500">
                        {isQuiz
                          ? t("manager:result.awards.quizSource", "Quiz Award")
                          : (award.gameName ??
                            t(
                              "manager:result.awards.minigameSource",
                              "Mini-Game",
                            ))}
                      </p>
                    </div>
                  </div>
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {award.winners.map((winner) => (
                      <span
                        key={`${award.id}-${winner.clientId}`}
                        className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold text-gray-800 shadow-xs ring-1 ring-gray-200"
                      >
                        <span>{winner.username}</span>
                        <span className="text-amber-700">
                          {winner.valueLabel}
                        </span>
                      </span>
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {sortedStats.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold tracking-wider text-gray-500 uppercase">
            <Trophy className="size-4 text-amber-500" />
            <span>
              {t("manager:result.awards.quizStats", "Quiz Accuracy Breakdown")}
            </span>
          </div>

          <div className="overflow-x-auto rounded-xl border border-gray-200">
            <table className="w-full min-w-[400px] text-sm">
              <thead>
                <tr className="border-b border-gray-200 bg-gray-50 text-left text-xs font-semibold tracking-wide text-gray-500 uppercase">
                  <th className="px-4 py-2.5">
                    {t("manager:result.table.player", "Player")}
                  </th>
                  <th className="px-3 py-2.5 text-right">
                    {t("manager:result.awards.right", "Right")}
                  </th>
                  <th className="px-3 py-2.5 text-right">
                    {t("manager:result.awards.wrong", "Wrong")}
                  </th>
                  <th className="px-3 py-2.5 text-right">
                    {t("manager:result.awards.accuracy", "Accuracy")}
                  </th>
                  <th className="px-4 py-2.5 text-right">
                    {t("manager:result.table.points", "Points")}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {sortedStats.map((stat) => (
                  <tr key={stat.clientId} className="hover:bg-gray-50">
                    <td className="px-4 py-2.5 font-medium text-gray-900">
                      {stat.username}
                    </td>
                    <td className="px-3 py-2.5 text-right font-semibold text-emerald-600 tabular-nums">
                      {stat.correctCount}
                    </td>
                    <td className="px-3 py-2.5 text-right font-semibold text-rose-500 tabular-nums">
                      {stat.wrongCount}
                    </td>
                    <td className="px-3 py-2.5 text-right font-semibold text-amber-700 tabular-nums">
                      {getAccuracyPct(stat)}%
                    </td>
                    <td className="px-4 py-2.5 text-right font-bold text-gray-900 tabular-nums">
                      {stat.points}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}

export default ResultModalAwards

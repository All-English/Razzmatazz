import {
  formatChoiceAnswerSummary,
  isChoiceQuestion,
} from "@razzia/common/utils/questions"
import { TEAM_PRESETS } from "@razzia/common/utils/teams"
import clsx from "clsx"
import {
  isPlayerAnswerCorrect,
  isPlayerAnswerPresent,
  useResultModal,
} from "@razzia/web/features/manager/contexts/result-modal-context"
import { Check, X } from "lucide-react"
import { useTranslation } from "react-i18next"

const formatTime = (totalSeconds: number) => {
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60

  if (minutes > 0) {
    return `${minutes}m ${seconds}s`
  }

  return `${seconds}s`
}

const ResultModalTable = () => {
  const { result, questionResult, roundResult, getPlayerPoints } =
    useResultModal()
  const { t } = useTranslation()

  if (result.mode === "practice") {
    const roundResults = roundResult?.playerResults ?? []
    const seenNames = new Set(roundResults.map((pr) => pr.playerName))
    const remainingPlayers = result.players.filter(
      (p) => !seenNames.has(p.username),
    )

    return (
      <table className="w-full min-w-[380px] text-sm">
        <thead className="sticky top-0 shadow-sm">
          <tr className="border-b border-gray-200 bg-gray-50 text-left text-xs font-semibold tracking-wide text-gray-500 uppercase">
            <th className="px-5 py-2.5">{t("manager:result.table.player")}</th>
            <th className="px-4 py-2.5">{t("manager:result.table.time")}</th>
            <th className="px-4 py-2.5 text-right">
              {t("manager:result.table.points")}
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100">
          {roundResults.map((pr, i) => (
            <tr
              key={`round-${pr.playerName}-${i}`}
              className="hover:bg-gray-50"
            >
              <td className="px-5 py-2.5 font-medium">{pr.playerName}</td>
              <td className="px-4 py-2.5">
                <span className="text-xs font-medium text-gray-700">
                  {formatTime(pr.time)}
                </span>
              </td>
              <td className="px-4 py-2.5 text-right font-semibold text-gray-700">
                <span>{pr.score} pts</span>
              </td>
            </tr>
          ))}
          {remainingPlayers.map((p, i) => (
            <tr key={`rest-${p.username}-${i}`} className="hover:bg-gray-50">
              <td className="px-5 py-2.5 font-medium">{p.username}</td>
              <td className="px-4 py-2.5">
                <span className="text-xs font-medium text-gray-400">—</span>
              </td>
              <td className="px-4 py-2.5 text-right font-normal text-gray-400">
                —
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    )
  }

  return (
    <table className="w-full min-w-[500px] text-sm">
      <thead className="sticky top-0 shadow-sm">
        <tr className="border-b border-gray-200 bg-gray-50 text-left text-xs font-semibold tracking-wide text-gray-500 uppercase">
          <th className="px-5 py-2.5">{t("manager:result.table.player")}</th>
          <th className="px-4 py-2.5">{t("manager:result.table.answered")}</th>
          <th className="px-4 py-2.5">
            {t("manager:result.table.correctIncorrect")}
          </th>
          <th className="px-4 py-2.5 text-right">
            {t("manager:result.table.points")}
          </th>
        </tr>
      </thead>
      <tbody className="divide-y divide-gray-100">
        {questionResult?.playerAnswers.map((pa, i) => {
          const isAnswered = isPlayerAnswerPresent(questionResult, pa)
          const isCorrect = isPlayerAnswerCorrect(questionResult, pa)
          const displayAnswer = isChoiceQuestion(questionResult)
            ? (formatChoiceAnswerSummary(
                questionResult.answers,
                pa.answerIds,
              ) ?? pa.submittedSentence)
            : pa.submittedSentence
          const rowPoints =
            typeof pa.points === "number"
              ? pa.points
              : getPlayerPoints(pa.playerName)
          const playerTeamId = result.players.find(
            (p) => p.username === pa.playerName,
          )?.teamId
          const teamPreset = playerTeamId ? TEAM_PRESETS[playerTeamId] : null

          let statusCell = <span className="text-xs text-gray-400">—</span>

          if (isAnswered && isCorrect) {
            statusCell = (
              <span className="flex items-center gap-1 text-green-600">
                <Check className="size-3.5" />{" "}
                {t("manager:result.table.correct")}
              </span>
            )
          } else if (isAnswered) {
            statusCell = (
              <span className="flex items-center gap-1 text-red-500">
                <X className="size-3.5" /> {t("manager:result.table.incorrect")}
              </span>
            )
          }

          return (
            <tr key={`${pa.playerName}-${i}`} className="hover:bg-gray-50">
              <td className="px-5 py-2.5 font-medium">
                <span className="inline-flex items-center gap-2">
                  {teamPreset && (
                    <span
                      className={clsx(
                        "size-2.5 shrink-0 rounded-full",
                        teamPreset.dotClass,
                      )}
                      title={t(teamPreset.labelKey, teamPreset.defaultLabel)}
                    />
                  )}
                  <span>{pa.playerName}</span>
                </span>
              </td>
              <td className="px-4 py-2.5">
                {isAnswered && displayAnswer ? (
                  <span
                    className="block max-w-[200px] truncate text-xs text-gray-700"
                    title={displayAnswer}
                  >
                    {displayAnswer}
                  </span>
                ) : (
                  <span className="text-xs text-gray-400">—</span>
                )}
              </td>
              <td className="px-4 py-2.5">{statusCell}</td>
              <td className="px-4 py-2.5 text-right font-semibold text-gray-700">
                {rowPoints}
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

export default ResultModalTable

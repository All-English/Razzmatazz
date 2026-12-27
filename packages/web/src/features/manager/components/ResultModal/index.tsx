import type { GameResult } from "@razzia/common/types/game"
import { TEAM_PRESETS } from "@razzia/common/utils/teams"
import ResultModalAnswers from "@razzia/web/features/manager/components/ResultModal/ResultModalAnswers"
import ResultModalAwards from "@razzia/web/features/manager/components/ResultModal/ResultModalAwards"
import ResultModalHeader from "@razzia/web/features/manager/components/ResultModal/ResultModalHeader"
import ResultModalStats from "@razzia/web/features/manager/components/ResultModal/ResultModalStats"
import ResultModalTable from "@razzia/web/features/manager/components/ResultModal/ResultModalTable"
import { ResultModalProvider } from "@razzia/web/features/manager/contexts/result-modal-context"
import clsx from "clsx"
import { Award, Flag, ListChecks } from "lucide-react"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"

interface Props {
  result: GameResult
  onClose: () => void
}

type ModalTab = "details" | "awards"

const ResultModal = ({ result, onClose }: Props) => {
  const { t } = useTranslation()
  const hasAwardsOrStats =
    (result.awards?.length ?? 0) > 0 || (result.quizStats?.length ?? 0) > 0
  const [tabState, setTabState] = useState<{
    resultId: string
    tab: ModalTab
  }>({ resultId: result.id, tab: "details" })
  const activeTab: ModalTab =
    tabState.resultId === result.id ? tabState.tab : "details"

  const setActiveTab = (tab: ModalTab) => {
    setTabState({ resultId: result.id, tab })
  }

  useEffect(() => {
    document.body.style.overflow = "hidden"

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose()
      }
    }

    window.addEventListener("keydown", handleKeyDown)

    return () => {
      document.body.style.overflow = ""
      window.removeEventListener("keydown", handleKeyDown)
    }
  }, [onClose])

  const showAwardsTab = hasAwardsOrStats && activeTab === "awards"
  const totalDetails =
    result.mode === "practice"
      ? (result.rounds?.length ?? 0)
      : result.questions.length

  let content = (
    <>
      {result.teams && result.teams.length > 0 && (
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-gray-200 bg-gray-50 px-5 py-2.5">
          {result.teams.map((team, idx) => {
            const preset = TEAM_PRESETS[team.teamId]

            return (
              <span
                key={team.teamId}
                className="inline-flex items-center gap-1.5 rounded-full border border-gray-200 bg-white px-3 py-1 text-xs font-bold text-gray-800 shadow-xs"
              >
                <span className={clsx("size-2.5 rounded-full", preset.dotClass)} />
                <span>
                  #{idx + 1} {t(preset.labelKey, preset.defaultLabel)}
                </span>
                <span className="font-black text-gray-900 tabular-nums">
                  {team.points}
                </span>
              </span>
            )
          })}
        </div>
      )}
      <ResultModalAnswers />
      <ResultModalStats />
      <div className="min-h-0 flex-1 overflow-x-auto overflow-y-auto">
        <ResultModalTable />
      </div>
    </>
  )

  if (showAwardsTab) {
    content = (
      <div className="min-h-0 flex-1 overflow-y-auto">
        <ResultModalAwards result={result} />
      </div>
    )
  } else if (totalDetails === 0) {
    content = (
      <div className="flex flex-1 flex-col items-center justify-center px-6 py-14 text-center">
        <p className="text-sm font-medium text-gray-500">
          {t("manager:result.noData")}
        </p>
      </div>
    )
  }

  return (
    <div
      className="fixed inset-0 z-60 flex items-end justify-center bg-black/50 p-4 sm:items-center"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={result.subject}
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl sm:rounded-xl"
      >
        <ResultModalProvider result={result} onClose={onClose}>
          <ResultModalHeader showPagination={!showAwardsTab} />

          {result.mode === "race" && (
            <div className="flex shrink-0 items-center gap-2 border-b border-amber-200 bg-amber-50 px-5 py-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold tracking-wider text-amber-800 uppercase ring-1 ring-amber-300/70">
                <Flag className="size-3 shrink-0" />
                <span>{t("game:raceMode", "Race")}</span>
              </span>
            </div>
          )}

          {hasAwardsOrStats && (
            <div className="flex shrink-0 gap-1 border-b border-gray-200 bg-gray-50 px-5 py-2">
              <button
                type="button"
                onClick={() => setActiveTab("details")}
                className={clsx(
                  "flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors",
                  activeTab === "details"
                    ? "bg-white text-gray-900 shadow-xs ring-1 ring-gray-200"
                    : "text-gray-500 hover:text-gray-700",
                )}
              >
                <ListChecks className="size-3.5" />
                <span>
                  {result.mode === "practice"
                    ? t("manager:result.tabs.rounds", "Rounds")
                    : t("manager:result.tabs.questions", "Questions")}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab("awards")}
                className={clsx(
                  "flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors",
                  activeTab === "awards"
                    ? "bg-amber-100 text-amber-900 shadow-xs ring-1 ring-amber-300"
                    : "text-gray-500 hover:text-gray-700",
                )}
              >
                <Award className="size-3.5" />
                <span>
                  {t("manager:result.tabs.awardsAndStats", "Awards & Stats")}
                </span>
              </button>
            </div>
          )}

          {content}
        </ResultModalProvider>
      </div>
    </div>
  )
}

export default ResultModal

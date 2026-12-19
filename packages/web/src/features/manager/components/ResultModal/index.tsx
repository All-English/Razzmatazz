import type { GameResult } from "@razzia/common/types/game"
import ResultModalAnswers from "@razzia/web/features/manager/components/ResultModal/ResultModalAnswers"
import ResultModalAwards from "@razzia/web/features/manager/components/ResultModal/ResultModalAwards"
import ResultModalHeader from "@razzia/web/features/manager/components/ResultModal/ResultModalHeader"
import ResultModalStats from "@razzia/web/features/manager/components/ResultModal/ResultModalStats"
import ResultModalTable from "@razzia/web/features/manager/components/ResultModal/ResultModalTable"
import { ResultModalProvider } from "@razzia/web/features/manager/contexts/result-modal-context"
import clsx from "clsx"
import { Award, ListChecks } from "lucide-react"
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

    return () => {
      document.body.style.overflow = ""
    }
  }, [])

  const showAwardsTab = hasAwardsOrStats && activeTab === "awards"

  return (
    <div className="fixed inset-0 z-60 flex items-end justify-center bg-black/50 p-4 sm:items-center">
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl sm:rounded-xl">
        <ResultModalProvider result={result} onClose={onClose}>
          <ResultModalHeader />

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

          {showAwardsTab ? (
            <div className="min-h-0 flex-1 overflow-y-auto">
              <ResultModalAwards result={result} />
            </div>
          ) : (
            <>
              <ResultModalAnswers />
              <ResultModalStats />
              <div className="min-h-0 flex-1 overflow-x-auto overflow-y-auto">
                <ResultModalTable />
              </div>
            </>
          )}
        </ResultModalProvider>
      </div>
    </div>
  )
}

export default ResultModal

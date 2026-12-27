import type { GameResult } from "@razzia/common/types/game"
import AlertDialog from "@razzia/web/components/AlertDialog"
import ResultModal from "@razzia/web/features/manager/components/ResultModal"
import { useConfig } from "@razzia/web/features/manager/contexts/config-context"
import { useManagerApi } from "@razzia/web/features/manager/contexts/manager-api-context"
import clsx from "clsx"
import { Calendar, Loader2, Trash2, Trophy, Users } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

const formatDate = (iso: string) => {
  const d = new Date(iso)

  return `${d.toLocaleDateString(undefined, {
    day: "2-digit",
    month: "short",
    year: "numeric",
  })} · ${d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
}

const ReportsPanel = () => {
  const { getResult, deleteResult } = useManagerApi()
  const { results } = useConfig()
  const [selectedResult, setSelectedResult] = useState<GameResult | null>(null)
  const [loadingResultId, setLoadingResultId] = useState<string | null>(null)
  const openRequestSeqRef = useRef(0)
  const isMountedRef = useRef(true)
  const { t } = useTranslation()

  useEffect(
    () => () => {
      isMountedRef.current = false
    },
    [],
  )

  const handleOpen = (id: string) => () => {
    openRequestSeqRef.current += 1
    const requestSeq = openRequestSeqRef.current
    setLoadingResultId(id)

    void getResult(id)
      .then(
        (data) => {
          if (
            !isMountedRef.current ||
            openRequestSeqRef.current !== requestSeq
          ) {
            return
          }

          setSelectedResult(data)
        },
        (err: unknown) => {
          if (
            !isMountedRef.current ||
            openRequestSeqRef.current !== requestSeq
          ) {
            return
          }

          toast.error(
            t(err instanceof Error ? err.message : "errors:game.notFound"),
          )
        },
      )
      .finally(() => {
        if (isMountedRef.current && openRequestSeqRef.current === requestSeq) {
          setLoadingResultId(null)
        }
      })
  }

  const handleDelete = (id: string) => () => {
    void deleteResult(id).then(
      () => {
        toast.success(t("manager:result.deleted"))
      },
      (err: unknown) => {
        toast.error(
          t(err instanceof Error ? err.message : "errors:invalidRequest"),
        )
      },
    )
  }

  return (
    <div className="flex h-full flex-1 flex-col overflow-y-auto bg-white p-4 select-none sm:p-8 dark:bg-zinc-950">
      {/* Header */}
      <div className="mb-6 flex items-center justify-between border-b border-gray-100 pb-4 dark:border-zinc-800">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-zinc-100">
            {t("manager:nav.reports")}
          </h1>
          <p className="text-sm text-gray-500 dark:text-zinc-400">
            {t("manager:result.available", { count: results.length })}
          </p>
        </div>
      </div>

      {/* Reports Grid/List */}
      <div className="flex-1 space-y-3">
        {results.map((r) => {
          const isLoading = loadingResultId === r.id

          return (
            <div
              key={r.id}
              className="group hover:border-primary/20 dark:hover:border-primary/30 hover:bg-primary/5 dark:hover:bg-primary/10 flex w-full items-start justify-between gap-3 rounded-xl border border-gray-200 bg-gray-50/30 px-4 py-4 transition-all duration-200 hover:shadow-xs sm:items-center sm:px-6 dark:border-zinc-800 dark:bg-zinc-900/20"
            >
              <button
                type="button"
                className="min-w-0 flex-1 text-left"
                onClick={handleOpen(r.id)}
              >
                {/* Subject + Mode Badge */}
                <div className="flex flex-wrap items-center gap-2">
                  <p className="group-hover:text-primary font-semibold text-gray-900 transition-colors dark:text-zinc-300">
                    {r.subject}
                  </p>
                  {r.mode && (
                    <span
                      className={clsx(
                        "inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold tracking-wider uppercase",
                        r.mode === "race"
                          ? "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200"
                          : "bg-gray-100 text-gray-600 dark:bg-zinc-800 dark:text-zinc-300",
                      )}
                    >
                      {(() => {
                        if (r.mode === "practice") {
                          return t("manager:result.practiceMode")
                        }

                        if (r.mode === "race") {
                          return t("game:raceMode", "Race")
                        }

                        return t("manager:result.liveMode")
                      })()}
                    </span>
                  )}
                </div>
                {/* Date + Players */}
                <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs text-gray-500 dark:text-zinc-500">
                  <span className="flex items-center gap-1">
                    <Calendar className="size-3.5 shrink-0" />
                    {formatDate(r.date)}
                  </span>
                  <span className="flex items-center gap-1">
                    <Users className="size-3.5 shrink-0" />
                    {t("manager:result.playerCount", { count: r.playerCount })}
                  </span>
                </div>
              </button>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  disabled={isLoading}
                  onClick={handleOpen(r.id)}
                  className="flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 shadow-xs transition-all hover:bg-gray-50 hover:text-gray-900 disabled:opacity-60 sm:px-3.5 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                >
                  {isLoading ? (
                    <Loader2 className="text-primary size-3.5 shrink-0 animate-spin" />
                  ) : (
                    <Trophy className="text-primary size-3.5 shrink-0" />
                  )}
                  <span className="hidden sm:inline">
                    {t("manager:result.viewResults")}
                  </span>
                </button>
                <AlertDialog
                  trigger={
                    <button
                      type="button"
                      aria-label={t("manager:result.delete")}
                      className="rounded-lg p-2 text-gray-400 transition-colors hover:bg-red-50 hover:text-red-500 dark:text-zinc-500 dark:hover:bg-red-950/20 dark:hover:text-red-400"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  }
                  title={t("manager:result.delete")}
                  description={t("manager:result.deleteConfirm", {
                    name: r.subject,
                  })}
                  confirmLabel={t("common:delete")}
                  onConfirm={handleDelete(r.id)}
                />
              </div>
            </div>
          )
        })}

        {results.length === 0 && (
          <div className="flex flex-col items-center justify-center py-20 text-center">
            <Trophy className="size-12 stroke-[1.5] text-gray-300 dark:text-zinc-700" />
            <p className="mt-3 text-sm font-medium text-gray-500 dark:text-zinc-400">
              {t("manager:result.none")}
            </p>
            <p className="mt-1 text-xs text-gray-400 dark:text-zinc-500">
              {t("manager:result.noneHint")}
            </p>
          </div>
        )}
      </div>

      {selectedResult && (
        <ResultModal
          result={selectedResult}
          onClose={() => setSelectedResult(null)}
        />
      )}
    </div>
  )
}

export default ReportsPanel

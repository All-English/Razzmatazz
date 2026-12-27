import AlertDialog from "@razzia/web/components/AlertDialog"
import { useConfig } from "@razzia/web/features/manager/contexts/config-context"
import { useManagerApi } from "@razzia/web/features/manager/contexts/manager-api-context"
import { Calendar, Trash2, Undo2, X } from "lucide-react"
import { useMemo, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

const formatDate = (isoString?: string) => {
  if (!isoString) {
    return "-"
  }

  const d = new Date(isoString)

  return `${d.toLocaleDateString(undefined, {
    day: "2-digit",
    month: "short",
    year: "numeric",
  })} · ${d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
}

interface Props {
  onSelectFolder: (_folder: string) => void
}

const TrashPanel = ({ onSelectFolder }: Props) => {
  const { trash, folders } = useConfig()
  const { restoreQuizzes, permanentDeleteQuizzes } = useManagerApi()
  const { t } = useTranslation()

  const [selectedIds, setSelectedIds] = useState<string[]>([])

  const visibleIds = useMemo(() => new Set(trash.map((q) => q.id)), [trash])
  const visibleSelectedIds = useMemo(
    () => selectedIds.filter((id) => visibleIds.has(id)),
    [selectedIds, visibleIds],
  )

  // Selection helpers
  const handleSelectAll = (checked: boolean) => {
    if (checked) {
      setSelectedIds(trash.map((q) => q.id))
    } else {
      setSelectedIds([])
    }
  }

  const handleSelectOne = (id: string, checked: boolean) => {
    if (checked) {
      setSelectedIds((prev) => (prev.includes(id) ? prev : [...prev, id]))
    } else {
      setSelectedIds((prev) => prev.filter((item) => item !== id))
    }
  }

  // Row actions
  const handleRestore = (id: string) => {
    void restoreQuizzes([id]).then(
      () => {
        toast.success(t("manager:trash.restored"))
        setSelectedIds((prev) => prev.filter((item) => item !== id))
      },
      (err: unknown) => {
        toast.error(
          t(err instanceof Error ? err.message : "errors:quizz.failedToUpdate"),
        )
      },
    )
  }

  const handlePermanentDelete = (id: string) => {
    void permanentDeleteQuizzes([id]).then(
      () => {
        toast.success(t("manager:quizz.deleted"))
        setSelectedIds((prev) => prev.filter((item) => item !== id))
      },
      (err: unknown) => {
        toast.error(
          t(err instanceof Error ? err.message : "errors:quizz.failedToDelete"),
        )
      },
    )
  }

  // Bulk actions
  const handleBulkRestore = () => {
    const ids = [...visibleSelectedIds]

    if (ids.length === 0) {
      return
    }

    void restoreQuizzes(ids).then(
      () => {
        toast.success(t("manager:trash.restored"))
        setSelectedIds([])
      },
      (err: unknown) => {
        toast.error(
          t(err instanceof Error ? err.message : "errors:quizz.failedToUpdate"),
        )
      },
    )
  }

  const handleBulkPermanentDelete = () => {
    const ids = [...visibleSelectedIds]

    if (ids.length === 0) {
      return
    }

    void permanentDeleteQuizzes(ids).then(
      () => {
        toast.success(t("manager:quizz.deleted"))
        setSelectedIds([])
      },
      (err: unknown) => {
        toast.error(
          t(err instanceof Error ? err.message : "errors:quizz.failedToDelete"),
        )
      },
    )
  }

  const isAllSelected =
    trash.length > 0 && visibleSelectedIds.length === trash.length

  return (
    <div className="relative flex h-full flex-1 flex-col overflow-y-auto bg-gray-50 p-4 select-none sm:p-8 dark:bg-zinc-900">
      {/* Folder Dropdown for tablet/mobile (visible only below lg: 1024px) */}
      <div className="mb-6 flex flex-col gap-3 rounded-xl border border-gray-200 bg-white p-4 shadow-xs sm:flex-row sm:items-center lg:hidden dark:border-zinc-800 dark:bg-zinc-950">
        <label className="text-xs font-bold tracking-wider text-gray-500 uppercase dark:text-zinc-400">
          {t("manager:nav.library")}:
        </label>
        <select
          value="trash"
          onChange={(e) => onSelectFolder(e.target.value)}
          className="focus:border-primary focus:ring-primary w-full rounded-lg border border-gray-200 bg-gray-50/50 px-3 py-2 text-sm font-semibold text-gray-700 outline-none focus:ring-1 sm:w-64 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
        >
          <option value="all" className="dark:bg-zinc-900">
            📁 {t("manager:sidebar.allQuizzes")}
          </option>
          <option value="favorites" className="dark:bg-zinc-900">
            ❤️ {t("manager:sidebar.favorites")}
          </option>
          {[...folders]
            .sort((a, b) =>
              a.localeCompare(b, undefined, {
                sensitivity: "base",
                numeric: true,
              }),
            )
            .map((f) => (
              <option key={f} value={f} className="dark:bg-zinc-900">
                📁 {f}
              </option>
            ))}
          <option value="trash" className="dark:bg-zinc-900">
            🗑️ {t("manager:sidebar.trash")}
          </option>
        </select>
      </div>

      {/* Header */}
      <div className="mb-6 border-b border-gray-200 pb-5 dark:border-zinc-800">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-zinc-100">
          {t("manager:trash.title")}
        </h1>
        <p className="mt-2 inline-block rounded-lg border border-amber-100 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-600 dark:border-amber-900/30 dark:bg-amber-950/20 dark:text-amber-400">
          ⚠️ {t("manager:trash.autoDeleteNotice")}
        </p>
      </div>

      {/* Trash Table */}
      <div className="min-w-full overflow-x-auto rounded-xl border border-gray-200 bg-white shadow-xs dark:border-zinc-800 dark:bg-zinc-950">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-gray-200 bg-gray-100/70 text-xs font-semibold tracking-wider text-gray-500 uppercase dark:border-zinc-800 dark:bg-zinc-900/50 dark:text-zinc-400">
              <th className="w-12 px-4 py-3">
                <input
                  type="checkbox"
                  checked={isAllSelected}
                  onChange={(e) => handleSelectAll(e.target.checked)}
                  className="text-primary focus:ring-primary size-4 rounded-sm border-gray-300 bg-white dark:border-zinc-700 dark:bg-zinc-900"
                />
              </th>
              <th className="px-4 py-3">{t("manager:quizz.title")}</th>
              <th className="hidden w-32 px-4 py-3 sm:table-cell">
                {t("manager:quizz.questions")}
              </th>
              <th className="hidden w-52 px-4 py-3 sm:table-cell">
                <div className="flex items-center gap-1">
                  <Calendar className="size-3.5" />
                  <span>{t("manager:trash.deletedOn")}</span>
                </div>
              </th>
              <th className="w-44 px-4 py-3 text-right">
                {t("manager:quizz.actions")}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 dark:divide-zinc-800">
            {trash.map((q) => {
              const isChecked = visibleSelectedIds.includes(q.id)

              return (
                <tr
                  key={q.id}
                  className={`group transition-colors hover:bg-gray-100/70 dark:hover:bg-zinc-900/40 ${
                    isChecked ? "bg-red-50/20 dark:bg-red-950/10" : ""
                  }`}
                >
                  <td className="px-4 py-3.5">
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={(e) => handleSelectOne(q.id, e.target.checked)}
                      className="text-primary focus:ring-primary size-4 rounded-sm border-gray-300 bg-white dark:border-zinc-700 dark:bg-zinc-900"
                    />
                  </td>
                  <td className="max-w-[300px] truncate px-4 py-3.5 font-medium text-gray-900 dark:text-zinc-300">
                    {q.subject}
                  </td>
                  <td className="hidden px-4 py-3.5 text-gray-500 sm:table-cell dark:text-zinc-400">
                    <span className="inline-flex items-center rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-semibold text-gray-600 dark:bg-zinc-800 dark:text-zinc-300">
                      {q.questionCount ?? 0}
                    </span>
                  </td>
                  <td className="hidden px-4 py-3.5 text-xs text-gray-400 sm:table-cell dark:text-zinc-500">
                    {formatDate(q.deletedAt)}
                  </td>
                  <td className="px-4 py-3.5 text-right">
                    <div className="flex items-center justify-end gap-1.5">
                      {/* Restore */}
                      <button
                        type="button"
                        onClick={() => handleRestore(q.id)}
                        className="flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-gray-700 shadow-xs transition-all hover:bg-gray-50 hover:text-gray-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                      >
                        <Undo2 className="text-primary size-3.5" />
                        <span>{t("manager:trash.restore")}</span>
                      </button>

                      {/* Permanent Delete */}
                      <AlertDialog
                        trigger={
                          <button
                            type="button"
                            className="rounded-lg border border-gray-200 bg-white p-1.5 text-red-500 shadow-xs transition-colors hover:border-red-200 hover:bg-red-50 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-zinc-700 dark:hover:bg-red-950/20"
                            title={t("manager:trash.permanentDelete")}
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        }
                        title={t("manager:trash.permanentDelete")}
                        description={t("manager:trash.permanentDeleteConfirm", {
                          name: q.subject,
                        })}
                        confirmLabel={t("manager:trash.permanentDelete")}
                        onConfirm={() => handlePermanentDelete(q.id)}
                      />
                    </div>
                  </td>
                </tr>
              )
            })}

            {trash.length === 0 && (
              <tr>
                <td
                  colSpan={5}
                  className="py-12 text-center text-gray-500 italic"
                >
                  {t("manager:quizz.none")}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Bulk actions bar for Trash */}
      {visibleSelectedIds.length > 0 && (
        <div className="bg-secondary animate-fade-in fixed bottom-6 left-1/2 z-40 flex -translate-x-1/2 items-center gap-6 rounded-full border border-gray-200 px-6 py-3 text-white shadow-2xl select-none dark:border-zinc-800">
          <div className="flex items-center gap-2 border-r border-white/10 pr-6">
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="rounded-full p-1 text-gray-400 transition-colors hover:bg-white/10 hover:text-white"
            >
              <X className="size-4" />
            </button>
            <span className="text-sm font-semibold tracking-wide">
              {t("manager:quizz.selectedCount", {
                count: visibleSelectedIds.length,
              })}
            </span>
          </div>

          <div className="flex items-center gap-3">
            {/* Restore selected */}
            <button
              type="button"
              onClick={handleBulkRestore}
              className="flex items-center gap-2 rounded-full bg-white/10 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-white/15"
            >
              <Undo2 className="size-4" />
              <span>{t("manager:trash.restore")}</span>
            </button>

            {/* Permanent delete selected */}
            <AlertDialog
              trigger={
                <button
                  type="button"
                  className="flex items-center gap-2 rounded-full bg-red-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-red-500"
                  title={t("manager:trash.permanentDelete")}
                >
                  <Trash2 className="size-4" />
                  <span>{t("manager:trash.permanentDelete")}</span>
                </button>
              }
              title={t("manager:trash.permanentDelete")}
              description={t("manager:trash.permanentDeleteConfirm", {
                name: t("manager:quizz.selectedCount", {
                  count: visibleSelectedIds.length,
                }),
              })}
              confirmLabel={t("manager:trash.permanentDelete")}
              onConfirm={handleBulkPermanentDelete}
            />
          </div>
        </div>
      )}
    </div>
  )
}

export default TrashPanel

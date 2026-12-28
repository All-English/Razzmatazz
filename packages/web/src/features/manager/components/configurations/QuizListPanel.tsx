import { EVENTS, QUESTION_TYPES } from "@razzia/common/constants"
import { hasSentenceMismatch } from "@razzia/common/utils/questions"
import { quizzValidator } from "@razzia/common/validators/quizz"
import Button from "@razzia/web/components/Button"
import {
  useEvent,
  useSocket,
} from "@razzia/web/features/game/contexts/socket-context"
import { useConfig } from "@razzia/web/features/manager/contexts/config-context"
import { useManagerApi } from "@razzia/web/features/manager/contexts/manager-api-context"
import {
  deriveCorrectChunks,
  isValidChunksOrder,
} from "@razzia/web/features/quizz/utils/chunks"
import type { Question, SentenceQuestion } from "@razzia/common/types/game"
import AlertDialog from "@razzia/web/components/AlertDialog"
import QuizKebabMenu from "@razzia/web/features/manager/components/configurations/QuizKebabMenu"
import MoveToFolderModal from "@razzia/web/features/manager/components/configurations/MoveToFolderModal"
import BulkActionBar from "@razzia/web/features/manager/components/configurations/BulkActionBar"
import { useNavigate } from "@tanstack/react-router"
import {
  Calendar,
  Folder,
  Hash,
  Pencil,
  Plus,
  Rocket,
  Search,
  Star,
  Upload,
} from "lucide-react"
import type { TFunction } from "i18next"
import {
  type ChangeEvent,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"

const QUIZ_PAGE_SIZE = 50
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

interface Props {
  selectedFolder: string
  onSelectFolder: (_folder: string) => void
}

const sanitizeExportFilename = (subject: string): string => {
  const withoutControls = Array.from(subject, (ch) =>
    ch.charCodeAt(0) < 32 ? "_" : ch,
  ).join("")
  const cleaned = withoutControls.replace(/[<>:"/\\|?*]+/gu, "_").trim()

  return cleaned || "quiz"
}

const formatRelativeTime = (isoString: string | undefined, t: TFunction) => {
  if (!isoString) {
    return "-"
  }

  const date = new Date(isoString)
  const now = new Date()
  const diffMs = now.getTime() - date.getTime()
  const diffMins = Math.floor(diffMs / (1000 * 60))
  const diffHours = Math.floor(diffMs / (1000 * 60 * 60))
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24))

  if (diffMins < 1) {
    return t("manager:quizz.relativeTime.justNow", "Just now")
  }

  if (diffMins < 60) {
    return t("manager:quizz.relativeTime.minsAgo", "{{count}}m ago", {
      count: diffMins,
    })
  }

  if (diffHours < 24) {
    return t("manager:quizz.relativeTime.hoursAgo", "{{count}}h ago", {
      count: diffHours,
    })
  }

  if (diffDays === 1) {
    return t("manager:quizz.relativeTime.yesterday", "Yesterday")
  }

  if (diffDays < 30) {
    return t("manager:quizz.relativeTime.daysAgo", "{{count}}d ago", {
      count: diffDays,
    })
  }

  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  })
}

const QuizListPanel = ({ selectedFolder, onSelectFolder }: Props) => {
  const { quizz, folders } = useConfig()
  const { socket, isConnected } = useSocket()
  const {
    mode,
    socketAuthenticated,
    getQuiz,
    saveQuiz,
    moveQuizzes,
    toggleFavorite,
    softDeleteQuizzes,
    duplicateQuiz,
    combineQuizzes,
  } = useManagerApi()
  const navigate = useNavigate()
  const { t } = useTranslation()

  const fileInputRef = useRef<HTMLInputElement>(null)
  const pendingMismatchedSubjects = useRef<string[]>([])
  const localSaveInFlightRef = useRef(0)

  // Search & Selection State (keyed by folder so switching folders clears selection without setState-in-effect)
  const [searchQuery, setSearchQuery] = useState("")
  const [selection, setSelection] = useState<{
    folder: string
    ids: string[]
  }>({ folder: selectedFolder, ids: [] })

  const selectedIds = useMemo(
    () => (selection.folder === selectedFolder ? selection.ids : []),
    [selection, selectedFolder],
  )

  const setSelectedIds = (next: string[] | ((_prev: string[]) => string[])) => {
    setSelection((prev) => {
      const current = prev.folder === selectedFolder ? prev.ids : []
      const updated = typeof next === "function" ? next(current) : next

      return { folder: selectedFolder, ids: updated }
    })
  }

  // Modals state
  const [moveModalOpen, setMoveModalOpen] = useState(false)
  const [bulkMoveModalOpen, setBulkMoveModalOpen] = useState(false)
  const [activeMoveQuizId, setActiveMoveQuizId] = useState<string | null>(null)
  const [quizzToDelete, setQuizzToDelete] = useState<string | null>(null)
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false)

  // Redirect to mismatched quiz once saved and loaded
  useEffect(() => {
    if (pendingMismatchedSubjects.current.length === 0) {
      return
    }

    const match = quizz.find((q) =>
      pendingMismatchedSubjects.current.includes(
        q.subject.toLowerCase().trim(),
      ),
    )

    if (match) {
      const matchSubject = match.subject.toLowerCase().trim()
      pendingMismatchedSubjects.current =
        pendingMismatchedSubjects.current.filter((s) => s !== matchSubject)

      navigate({
        to: "/manager/quizz/$quizzId",
        params: { quizzId: match.id },
      })
    }
  }, [quizz, navigate])

  useEvent(EVENTS.QUIZZ.ERROR, (message) => {
    if (mode !== "local" || localSaveInFlightRef.current > 0) {
      return
    }

    toast.error(t(message))
  })

  const deferredSearchQuery = useDeferredValue(searchQuery)
  const filterKey = `${selectedFolder}\0${deferredSearchQuery}`
  const [pagination, setPagination] = useState<{
    key: string
    limit: number
  }>(() => ({ key: filterKey, limit: QUIZ_PAGE_SIZE }))
  const visibleLimit =
    pagination.key === filterKey ? pagination.limit : QUIZ_PAGE_SIZE

  // Filter quizzes based on selected folder and search query
  const filteredQuizzes = useMemo(() => {
    const query = deferredSearchQuery.trim().toLowerCase()
    const filtered = quizz.filter((q) => {
      // 1. Folder filter
      if (selectedFolder === "favorites") {
        if (!q.favorite) {
          return false
        }
      } else if (selectedFolder !== "all") {
        if (q.folder !== selectedFolder) {
          return false
        }
      }

      // 2. Search query filter
      if (query) {
        return q.subject.toLowerCase().includes(query)
      }

      return true
    })

    // Sort "All Quizzes" by last modified instead of title
    if (selectedFolder === "all") {
      filtered.sort((a, b) => {
        const aTime = a.lastModified ? new Date(a.lastModified).getTime() : 0
        const bTime = b.lastModified ? new Date(b.lastModified).getTime() : 0

        return bTime - aTime
      })
    }

    return filtered
  }, [quizz, selectedFolder, deferredSearchQuery])

  const displayedQuizzes = useMemo(
    () =>
      filteredQuizzes.length > visibleLimit
        ? filteredQuizzes.slice(0, visibleLimit)
        : filteredQuizzes,
    [filteredQuizzes, visibleLimit],
  )

  const visibleIds = useMemo(
    () => new Set(filteredQuizzes.map((q) => q.id)),
    [filteredQuizzes],
  )
  const visibleSelectedIds = useMemo(
    () => selectedIds.filter((id) => visibleIds.has(id)),
    [selectedIds, visibleIds],
  )
  const visibleSelectedIdSet = useMemo(
    () => new Set(visibleSelectedIds),
    [visibleSelectedIds],
  )

  // Multi-select helpers
  const handleSelectAll = (checked: boolean) => {
    if (checked) {
      setSelectedIds(filteredQuizzes.map((q) => q.id))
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

  // Row operations
  const handleHostGame = (id: string) => {
    if (!isConnected || !socketAuthenticated) {
      toast.error(t("errors:manager.hostOffline"))

      return
    }

    const q = quizz.find((item) => item.id === id)

    if (q?.hasMismatch) {
      toast.error(t("manager:quizz.hasMismatchError"))

      return
    }

    socket.emit(EVENTS.GAME.CREATE, id)
  }

  const handleToggleFavorite = (id: string) => {
    void toggleFavorite([id]).catch((err: unknown) => {
      toast.error(
        t(err instanceof Error ? err.message : "errors:quizz.failedToUpdate"),
      )
    })
  }

  const handleDuplicate = (id: string) => {
    void duplicateQuiz(id).then(
      () => {
        toast.success(t("manager:quizz.duplicated"))
      },
      (err: unknown) => {
        toast.error(
          t(err instanceof Error ? err.message : "errors:quizz.failedToSave"),
        )
      },
    )
  }

  const handleExport = (id: string) => {
    void getQuiz(id).then(
      (data) => {
        const { id: _id, ...quizzData } = data
        const blob = new Blob([JSON.stringify(quizzData, null, 2)], {
          type: "application/json",
        })
        const url = URL.createObjectURL(blob)
        const a = document.createElement("a")

        a.href = url
        a.download = `${sanitizeExportFilename(data.subject)}.json`
        document.body.appendChild(a)
        a.click()
        document.body.removeChild(a)

        window.setTimeout(() => {
          URL.revokeObjectURL(url)
        }, 1000)
      },
      (err: unknown) => {
        toast.error(
          t(err instanceof Error ? err.message : "errors:quizz.notFound"),
        )
      },
    )
  }

  const handleMoveSingle = (folder: string) => {
    if (activeMoveQuizId) {
      const targetId = activeMoveQuizId
      setActiveMoveQuizId(null)
      void moveQuizzes([targetId], folder).then(
        () => {
          toast.success(
            folder
              ? t("manager:quizz.movedToFolder", { folder })
              : t("manager:quizz.movedToRoot"),
          )
        },
        (err: unknown) => {
          toast.error(
            t(
              err instanceof Error
                ? err.message
                : "errors:quizz.failedToUpdate",
            ),
          )
        },
      )
    }
  }

  const handleSoftDelete = (id: string) => {
    void softDeleteQuizzes([id]).then(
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

  // Bulk operations
  const handleBulkMove = (folder: string) => {
    const ids = [...visibleSelectedIds]

    if (ids.length === 0) {
      return
    }

    void moveQuizzes(ids, folder).then(
      () => {
        setSelectedIds([])
        toast.success(
          folder
            ? t("manager:quizz.movedToFolder", { folder })
            : t("manager:quizz.movedToRoot"),
        )
      },
      (err: unknown) => {
        toast.error(
          t(err instanceof Error ? err.message : "errors:quizz.failedToUpdate"),
        )
      },
    )
  }

  const handleBulkFavorite = () => {
    const ids = [...visibleSelectedIds]

    if (ids.length === 0) {
      return
    }

    void toggleFavorite(ids).then(
      () => {
        setSelectedIds([])
      },
      (err: unknown) => {
        toast.error(
          t(err instanceof Error ? err.message : "errors:quizz.failedToUpdate"),
        )
      },
    )
  }

  const handleBulkDuplicate = () => {
    const ids = [...visibleSelectedIds]

    if (ids.length === 0) {
      return
    }

    void (async () => {
      try {
        for (const id of ids) {
          // eslint-disable-next-line no-await-in-loop
          await duplicateQuiz(id)
        }

        setSelectedIds([])
        toast.success(t("manager:quizz.duplicated"))
      } catch (err: unknown) {
        toast.error(
          t(err instanceof Error ? err.message : "errors:quizz.failedToSave"),
        )
      }
    })()
  }

  const handleBulkSoftDelete = () => {
    const ids = [...visibleSelectedIds]

    if (ids.length === 0) {
      return
    }

    void softDeleteQuizzes(ids).then(
      () => {
        setSelectedIds([])
        toast.success(t("manager:quizz.deleted"))
      },
      (err: unknown) => {
        toast.error(
          t(err instanceof Error ? err.message : "errors:quizz.failedToDelete"),
        )
      },
    )
  }

  const handleBulkCombine = (subject: string) => {
    const ids = [...visibleSelectedIds]

    if (ids.length === 0) {
      return
    }

    const activeFolder =
      selectedFolder !== "all" &&
      selectedFolder !== "favorites" &&
      selectedFolder !== "trash"
        ? selectedFolder
        : undefined

    void combineQuizzes({
      ids,
      subject,
      folder: activeFolder,
    }).then(
      () => {
        setSelectedIds([])
        toast.success(t("manager:quizz.combined"))
      },
      (err: unknown) => {
        toast.error(
          t(err instanceof Error ? err.message : "errors:quizz.failedToSave"),
        )
      },
    )
  }

  // JSON Import (serialized sequentially so concurrent saves never collide)
  const handleImport = async (e: ChangeEvent<HTMLInputElement>) => {
    const { files } = e.target

    if (!files || files.length === 0) {
      return
    }

    const fileList = Array.from(files)
    e.target.value = ""

    const activeFolder =
      selectedFolder !== "all" &&
      selectedFolder !== "favorites" &&
      selectedFolder !== "trash"
        ? selectedFolder
        : undefined

    // Read, parse, heal, and validate all files concurrently before submitting saves sequentially
    const prepared = await Promise.all(
      fileList.map(async (file) => {
        try {
          const text = await file.text()
          const parsed = JSON.parse(text) as {
            questions?: unknown[]
            subject?: string
          }

          // Auto-heal correctChunks & scramble correct-order chunks for sentence questions
          if (parsed.questions && Array.isArray(parsed.questions)) {
            parsed.questions = parsed.questions.map((rawQ) => {
              if (!rawQ || typeof rawQ !== "object") {
                return rawQ
              }

              const candidate = rawQ as Partial<Question>

              if (
                (candidate.type ?? QUESTION_TYPES.SENTENCE) !==
                QUESTION_TYPES.SENTENCE
              ) {
                return rawQ
              }

              const q = rawQ as Partial<SentenceQuestion>

              if (
                typeof q.correctSentence !== "string" ||
                !Array.isArray(q.scrambledChunks) ||
                !q.scrambledChunks.every((c) => typeof c === "string")
              ) {
                return q
              }

              let nextScrambled = [...q.scrambledChunks]
              let nextCorrect =
                Array.isArray(q.correctChunks) &&
                q.correctChunks.every((c) => typeof c === "string")
                  ? q.correctChunks
                  : undefined

              if (isValidChunksOrder(q.correctSentence, nextScrambled)) {
                const shuffle = (arr: string[]) => {
                  const next = [...arr]
                  for (let i = next.length - 1; i > 0; i -= 1) {
                    const j = Math.floor(Math.random() * (i + 1))
                    const temp = next[i]
                    next[i] = next[j]
                    next[j] = temp
                  }

                  return next
                }

                let attempts = 0
                let shuffled = shuffle(nextScrambled)

                while (
                  attempts < 10 &&
                  isValidChunksOrder(q.correctSentence, shuffled)
                ) {
                  shuffled = shuffle(nextScrambled)
                  attempts += 1
                }

                nextScrambled = shuffled
                nextCorrect = deriveCorrectChunks(
                  q.correctSentence,
                  nextScrambled,
                )
              } else if (
                !nextCorrect ||
                !isValidChunksOrder(q.correctSentence, nextCorrect) ||
                nextCorrect.length !== nextScrambled.length
              ) {
                const healed = deriveCorrectChunks(
                  q.correctSentence,
                  nextScrambled,
                )

                if (healed.length > 0) {
                  nextCorrect = healed
                }
              }

              return {
                ...q,
                scrambledChunks: nextScrambled,
                correctChunks: nextCorrect,
              }
            })
          }

          const result = quizzValidator.safeParse(parsed)

          if (!result.success) {
            return {
              kind: "validationError" as const,
              fileName: file.name,
              messages: result.error.issues.map((i) => t(i.message)),
            }
          }

          const mismatchedIndices: number[] = []
          result.data.questions.forEach((q, index) => {
            if (hasSentenceMismatch(q)) {
              mismatchedIndices.push(index + 1)
            }
          })

          return {
            kind: "ok" as const,
            data: result.data,
            mismatchedIndices,
          }
        } catch {
          return {
            kind: "parseError" as const,
            fileName: file.name,
          }
        }
      }),
    )

    for (const item of prepared) {
      if (item.kind === "parseError") {
        toast.error(`${t("quizz:importInvalidJson")}: ${item.fileName}`)

        continue
      }

      if (item.kind === "validationError") {
        toast.error(`${item.fileName}: ${item.messages.join(", ")}`)

        continue
      }

      const normalizedSubject = item.data.subject.toLowerCase().trim()

      if (item.mismatchedIndices.length > 0 && fileList.length === 1) {
        pendingMismatchedSubjects.current.push(normalizedSubject)
      }

      localSaveInFlightRef.current += 1

      try {
        // oxlint-disable-next-line eslint/no-await-in-loop
        await saveQuiz({
          ...item.data,
          folder: activeFolder,
        })

        if (item.mismatchedIndices.length > 0) {
          setTimeout(() => {
            toast.error(
              t("quizz:importMismatchWarning", {
                subject: item.data.subject,
                questions: item.mismatchedIndices.join(", "),
              }),
              { duration: 6000 },
            )
          }, 500)
        }
      } catch (err: unknown) {
        pendingMismatchedSubjects.current =
          pendingMismatchedSubjects.current.filter(
            (s) => s !== normalizedSubject,
          )
        toast.error(
          t(err instanceof Error ? err.message : "errors:quizz.failedToSave"),
        )
      } finally {
        localSaveInFlightRef.current = Math.max(
          0,
          localSaveInFlightRef.current - 1,
        )
      }
    }
  }

  const isAllSelected =
    filteredQuizzes.length > 0 &&
    visibleSelectedIds.length === filteredQuizzes.length

  return (
    <div className="relative flex h-full flex-1 flex-col overflow-y-auto bg-gray-50 p-4 select-none sm:p-8 dark:bg-zinc-900">
      {/* Folder Dropdown for tablet/mobile (visible only below lg: 1024px) */}
      <div className="mb-6 flex flex-col gap-3 rounded-xl border border-gray-200 bg-white p-4 shadow-xs sm:flex-row sm:items-center lg:hidden dark:border-zinc-800 dark:bg-zinc-950">
        <label className="text-xs font-bold tracking-wider text-gray-500 uppercase dark:text-zinc-400">
          {t("manager:nav.library")}:
        </label>
        <select
          value={selectedFolder}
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

      {/* Top Action Bar */}
      <div className="mb-6 flex flex-col justify-between gap-4 border-b border-gray-100 pb-5 md:flex-row md:items-center dark:border-zinc-800">
        {/* Search */}
        <div className="relative w-full max-w-sm">
          <Search className="absolute top-2.5 left-3 size-4.5 text-gray-400 dark:text-zinc-500" />
          <input
            type="text"
            placeholder={t("manager:quizz.search")}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="focus:border-primary focus:ring-primary w-full rounded-lg border border-gray-200 bg-gray-50/50 py-2 pr-4 pl-10 text-sm text-gray-900 outline-none placeholder:text-gray-400 focus:ring-1 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100 dark:placeholder:text-zinc-500"
          />
        </div>

        {/* Buttons */}
        <div className="flex items-center gap-2">
          <Button
            onClick={() => {
              const activeFolder =
                selectedFolder !== "all" &&
                selectedFolder !== "favorites" &&
                selectedFolder !== "trash"
                  ? selectedFolder
                  : undefined
              navigate({
                to: "/manager/quizz",
                search: activeFolder ? { folder: activeFolder } : undefined,
              })
            }}
            className="flex items-center gap-1.5 px-4 py-2 text-sm font-semibold whitespace-nowrap"
          >
            <Plus className="size-4 shrink-0" />
            <span className="whitespace-nowrap">
              {t("manager:quizz.create")}
            </span>
          </Button>

          <Button
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1.5 border border-gray-200 bg-gray-100 px-4 py-2 text-sm font-semibold whitespace-nowrap text-gray-700 hover:bg-gray-200 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
            title={t("manager:quizz.import")}
          >
            <Upload className="size-4 shrink-0" />
            <span className="whitespace-nowrap">
              {t("manager:quizz.importShort")}
            </span>
          </Button>

          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".json"
            className="hidden"
            onChange={(e) => {
              void handleImport(e)
            }}
          />
        </div>
      </div>

      {/* Quiz Table */}
      <div className="min-h-[320px] min-w-full overflow-x-auto rounded-xl border border-gray-200 bg-white shadow-xs dark:border-zinc-800 dark:bg-zinc-950">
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
                <div className="flex items-center gap-1">
                  <Hash className="size-3.5" />
                  <span>{t("manager:quizz.questions")}</span>
                </div>
              </th>
              <th className="hidden w-48 px-4 py-3 sm:table-cell">
                <div className="flex items-center gap-1">
                  <Calendar className="size-3.5" />
                  <span>{t("manager:quizz.lastModified")}</span>
                </div>
              </th>
              <th className="w-16 px-4 py-3 text-right"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 dark:divide-zinc-800">
            {displayedQuizzes.map((q) => {
              const isChecked = visibleSelectedIdSet.has(q.id)

              return (
                <tr
                  key={q.id}
                  className={`group transition-colors hover:bg-gray-100/70 dark:hover:bg-zinc-900/40 ${
                    isChecked ? "bg-primary/5 dark:bg-primary/10" : ""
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
                  <td className="px-4 py-3.5 font-medium text-gray-900 dark:text-zinc-300">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="max-w-[300px] truncate md:max-w-[400px]">
                        {q.subject}
                      </span>
                      {q.favorite && (
                        <Star className="fill-primary text-primary size-4 shrink-0" />
                      )}
                      {q.folder &&
                        (selectedFolder === "all" ||
                          selectedFolder === "favorites") && (
                          <span
                            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-gray-200 bg-gray-100 px-2 py-0.5 text-[10px] font-medium text-gray-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
                            title={t(
                              "manager:quizz.folderTagTooltip",
                              "In folder: {{folder}}",
                              { folder: q.folder },
                            )}
                          >
                            <Folder className="size-3 text-gray-400 dark:text-zinc-500" />
                            <span>{q.folder}</span>
                          </span>
                        )}
                      {q.hasMismatch && (
                        <span
                          className="inline-flex shrink-0 items-center gap-1 rounded-full border border-rose-100 bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-600 dark:border-rose-900/30 dark:bg-rose-950/20 dark:text-rose-400"
                          title={t("manager:quizz.mismatchTooltip")}
                        >
                          ⚠️ {t("manager:quizz.mismatchBadge")}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="hidden px-4 py-3.5 text-gray-500 sm:table-cell dark:text-zinc-400">
                    <span className="inline-flex items-center rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-semibold text-gray-600 dark:bg-zinc-800 dark:text-zinc-300">
                      {q.questionCount ?? 0}
                    </span>
                  </td>
                  <td className="hidden w-48 px-4 py-3.5 text-xs text-gray-500 sm:table-cell dark:text-zinc-400">
                    <div className="flex h-[30px] items-center group-hover:hidden">
                      {formatRelativeTime(q.lastModified, t)}
                    </div>
                    <div className="hidden h-[30px] items-center gap-1.5 group-hover:flex">
                      {/* Host */}
                      <button
                        onClick={() => handleHostGame(q.id)}
                        className="bg-primary hover:bg-primary/95 flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap text-white shadow-xs"
                      >
                        <Rocket className="size-3.5" />
                        <span>{t("manager:quizz.host")}</span>
                      </button>

                      {/* Edit */}
                      <button
                        onClick={() =>
                          navigate({
                            to: "/manager/quizz/$quizzId",
                            params: { quizzId: q.id },
                          })
                        }
                        className="flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-gray-700 shadow-xs transition-colors hover:bg-gray-50 hover:text-gray-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                        title={t("manager:quizz.edit")}
                      >
                        <Pencil className="size-3.5" />
                        <span>{t("manager:quizz.edit")}</span>
                      </button>
                    </div>
                  </td>
                  <td className="w-16 px-4 py-3.5 text-right">
                    <div className="flex items-center justify-end">
                      {/* Kebab Dropdown Options */}
                      <QuizKebabMenu
                        isFavorite={Boolean(q.favorite)}
                        onFavorite={() => handleToggleFavorite(q.id)}
                        onDuplicate={() => handleDuplicate(q.id)}
                        onMove={() => {
                          setActiveMoveQuizId(q.id)
                          setMoveModalOpen(true)
                        }}
                        onDelete={() => setQuizzToDelete(q.id)}
                        onHost={() => handleHostGame(q.id)}
                        onEdit={() =>
                          navigate({
                            to: "/manager/quizz/$quizzId",
                            params: { quizzId: q.id },
                          })
                        }
                        onExport={() => handleExport(q.id)}
                      />
                    </div>
                  </td>
                </tr>
              )
            })}

            {filteredQuizzes.length > displayedQuizzes.length && (
              <tr>
                <td colSpan={5} className="px-4 py-3 text-center">
                  <button
                    type="button"
                    onClick={() =>
                      setPagination({
                        key: filterKey,
                        limit: visibleLimit + QUIZ_PAGE_SIZE,
                      })
                    }
                    className="rounded-lg border border-gray-200 bg-white px-4 py-1.5 text-xs font-semibold text-gray-700 shadow-xs transition-colors hover:bg-gray-50 hover:text-gray-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
                  >
                    {t("common:showMore", "Show more")} (
                    {filteredQuizzes.length - displayedQuizzes.length})
                  </button>
                </td>
              </tr>
            )}

            {filteredQuizzes.length === 0 && (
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

      {/* Move To Folder Modal (Single Quiz) */}
      <MoveToFolderModal
        isOpen={moveModalOpen}
        onClose={() => {
          setMoveModalOpen(false)
          setActiveMoveQuizId(null)
        }}
        onMove={handleMoveSingle}
      />

      {/* Move To Folder Modal (Bulk Quizzes) */}
      <MoveToFolderModal
        isOpen={bulkMoveModalOpen}
        onClose={() => setBulkMoveModalOpen(false)}
        onMove={handleBulkMove}
      />

      {/* Bulk Action Bar */}
      <BulkActionBar
        selectedCount={visibleSelectedIds.length}
        onClear={() => setSelectedIds([])}
        onMove={() => setBulkMoveModalOpen(true)}
        onFavorite={handleBulkFavorite}
        onDuplicate={handleBulkDuplicate}
        onCombine={handleBulkCombine}
        onDelete={() => setBulkDeleteOpen(true)}
      />

      {quizzToDelete && (
        <AlertDialog
          open={Boolean(quizzToDelete)}
          onOpenChange={(open) => {
            if (!open) {
              setQuizzToDelete(null)
            }
          }}
          title={t("manager:quizz.delete")}
          description={t("manager:quizz.deleteConfirm", {
            name: quizz.find((q) => q.id === quizzToDelete)?.subject ?? "",
          })}
          confirmLabel={t("common:delete")}
          onConfirm={() => {
            handleSoftDelete(quizzToDelete)
            setQuizzToDelete(null)
          }}
        />
      )}

      {bulkDeleteOpen && (
        <AlertDialog
          open={bulkDeleteOpen}
          onOpenChange={setBulkDeleteOpen}
          title={t("manager:quizz.delete")}
          description={t("manager:quizz.deleteConfirm", {
            name: t("manager:quizz.selectedCount", {
              count: visibleSelectedIds.length,
            }),
          })}
          confirmLabel={t("common:delete")}
          onConfirm={() => {
            handleBulkSoftDelete()
            setBulkDeleteOpen(false)
          }}
        />
      )}
    </div>
  )
}

export default QuizListPanel

import * as AlertDialog from "@radix-ui/react-alert-dialog"
import { QUESTION_TYPES } from "@razzia/common/constants"
import type { Question, SentenceQuestion } from "@razzia/common/types/game"
import { quizzValidator } from "@razzia/common/validators/quizz"
import type { QuestionWithId } from "@razzia/web/features/quizz/contexts/quizz-editor-context"
import {
  deriveCorrectChunks,
  isValidChunksOrder,
} from "@razzia/web/features/quizz/utils/chunks"
import { Upload, X } from "lucide-react"
import { type ChangeEvent, type DragEvent, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { v7 as uuid } from "uuid"

export type BulkImportMode = "replace" | "append"

interface Props {
  hasExistingContent?: boolean
  onImport: (
    _subject: string,
    _questions: QuestionWithId[],
    _mode: BulkImportMode,
  ) => void
}

const shuffleStrings = (arr: string[]) => {
  const next = [...arr]

  for (let i = next.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    const temp = next[i]
    next[i] = next[j]
    next[j] = temp
  }

  return next
}

const healSentenceQuestion = (rawQ: unknown): unknown => {
  if (!rawQ || typeof rawQ !== "object") {
    return rawQ
  }

  const candidate = rawQ as Partial<Question>

  if ((candidate.type ?? QUESTION_TYPES.SENTENCE) !== QUESTION_TYPES.SENTENCE) {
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
    let attempts = 0
    let shuffled = shuffleStrings(nextScrambled)

    while (attempts < 10 && isValidChunksOrder(q.correctSentence, shuffled)) {
      shuffled = shuffleStrings(nextScrambled)
      attempts += 1
    }

    nextScrambled = shuffled
    nextCorrect = deriveCorrectChunks(q.correctSentence, nextScrambled)
  } else if (
    !nextCorrect ||
    !isValidChunksOrder(q.correctSentence, nextCorrect) ||
    nextCorrect.length !== nextScrambled.length
  ) {
    const healed = deriveCorrectChunks(q.correctSentence, nextScrambled)

    if (healed.length > 0) {
      nextCorrect = healed
    }
  }

  return {
    ...q,
    scrambledChunks: nextScrambled,
    correctChunks: nextCorrect,
  }
}

const BulkImportModal = ({ hasExistingContent = false, onImport }: Props) => {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [isDragOver, setIsDragOver] = useState(false)
  const [importMode, setImportMode] = useState<BulkImportMode>("replace")
  const [preview, setPreview] = useState<{
    fileCount: number
    totalQuestions: number
  } | null>(null)
  const [parsedData, setParsedData] = useState<{
    subject: string
    questions: QuestionWithId[]
  } | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const resetModalState = () => {
    setPreview(null)
    setParsedData(null)
    setError(null)
    setIsDragOver(false)
    setImportMode("replace")
  }

  const processFiles = async (files: FileList | File[]) => {
    setError(null)
    setPreview(null)
    setParsedData(null)

    const fileList = Array.from(files)

    if (fileList.length === 0) {
      return
    }

    const allQuestions: QuestionWithId[] = []
    let firstSubject = ""

    for (const file of fileList) {
      try {
        // eslint-disable-next-line no-await-in-loop
        const text = await file.text()
        const parsed = JSON.parse(text) as {
          questions?: unknown[]
          subject?: string
        }

        // Auto-heal correctChunks & scramble correct-order chunks for sentence questions
        if (parsed.questions && Array.isArray(parsed.questions)) {
          parsed.questions = parsed.questions.map(healSentenceQuestion)
        }

        const result = quizzValidator.safeParse(parsed)

        if (!result.success) {
          setError(
            `${file.name}: ${result.error.issues.map((i) => t(i.message)).join(", ")}`,
          )

          return
        }

        if (!firstSubject) {
          firstSubject = result.data.subject
        }

        const questions: QuestionWithId[] = result.data.questions.map((q) => ({
          ...q,
          id: uuid(),
        }))

        allQuestions.push(...questions)
      } catch {
        setError(`${t("quizz:importInvalidJson")} (${file.name})`)

        return
      }
    }

    if (allQuestions.length > 0) {
      setParsedData({ subject: firstSubject, questions: allQuestions })
      setPreview({
        fileCount: fileList.length,
        totalQuestions: allQuestions.length,
      })
    }
  }

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const { files } = e.target

    if (files && files.length > 0) {
      void processFiles(files)
    }

    e.target.value = ""
  }

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.stopPropagation()

    if (!isDragOver) {
      setIsDragOver(true)
    }
  }

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragOver(false)
  }

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragOver(false)

    const { files } = e.dataTransfer

    if (files.length > 0) {
      void processFiles(files)
    }
  }

  const handleImport = () => {
    if (!parsedData) {
      return
    }

    onImport(
      parsedData.subject,
      parsedData.questions,
      hasExistingContent ? importMode : "replace",
    )
    setOpen(false)
    resetModalState()
  }

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen)

    if (!nextOpen) {
      resetModalState()
    }
  }

  return (
    <AlertDialog.Root open={open} onOpenChange={handleOpenChange}>
      <AlertDialog.Trigger asChild>
        <button
          type="button"
          className="flex items-center gap-1.5 rounded-xl bg-blue-500 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-600"
        >
          <Upload className="size-4" />
          {t("quizz:bulkImport")}
        </button>
      </AlertDialog.Trigger>

      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-50 bg-black/60" />
        <AlertDialog.Content className="fixed top-1/2 left-1/2 z-50 w-full max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-white p-6 shadow-xl">
          <div className="mb-4 flex items-center justify-between">
            <AlertDialog.Title className="text-lg font-bold text-gray-800">
              {t("quizz:bulkImportTitle")}
            </AlertDialog.Title>
            <AlertDialog.Cancel asChild>
              <button
                type="button"
                aria-label={t("common:close")}
                className="rounded-full p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600"
              >
                <X className="size-5" />
              </button>
            </AlertDialog.Cancel>
          </div>

          <AlertDialog.Description className="mb-4 text-sm text-gray-500">
            {t("quizz:bulkImportDescription")}
          </AlertDialog.Description>

          {/* File Upload Area */}
          <div
            role="button"
            tabIndex={0}
            onClick={() => fileInputRef.current?.click()}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault()
                fileInputRef.current?.click()
              }
            }}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            className={`mb-4 cursor-pointer rounded-xl border-2 border-dashed p-8 text-center transition-colors ${
              isDragOver
                ? "border-blue-500 bg-blue-50"
                : "border-gray-300 hover:border-blue-400 hover:bg-blue-50"
            }`}
          >
            <Upload className="mx-auto mb-2 size-8 text-gray-400" />
            <p className="text-sm font-medium text-gray-600">
              {t("quizz:clickToUpload")}
            </p>
            <p className="mt-1 text-xs text-gray-400">.json</p>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".json"
              onChange={handleFileChange}
              className="hidden"
            />
          </div>

          {/* Error */}
          {error && (
            <div className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-600">
              {error}
            </div>
          )}

          {/* Preview & Replace/Append Mode */}
          {preview && (
            <div className="mb-4 space-y-3">
              <div className="rounded-lg bg-emerald-50 p-3">
                <p className="font-semibold text-emerald-700">
                  ✅ {preview.fileCount} {t("quizz:filesReady")}
                </p>
                <p className="text-sm text-emerald-600">
                  {preview.totalQuestions} {t("quizz:questionsFound")}
                </p>
              </div>

              {hasExistingContent && (
                <div className="rounded-xl border border-gray-200 bg-gray-50 p-3">
                  <p className="mb-2 text-xs font-semibold tracking-wider text-gray-500 uppercase">
                    {t("quizz:bulkImportModeLabel")}
                  </p>
                  <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-gray-200/70 p-1">
                    <button
                      type="button"
                      onClick={() => setImportMode("replace")}
                      className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                        importMode === "replace"
                          ? "bg-white text-gray-900 shadow-xs"
                          : "text-gray-600 hover:text-gray-900"
                      }`}
                    >
                      {t("quizz:bulkImportReplace")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setImportMode("append")}
                      className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                        importMode === "append"
                          ? "bg-white text-gray-900 shadow-xs"
                          : "text-gray-600 hover:text-gray-900"
                      }`}
                    >
                      {t("quizz:bulkImportAppend")}
                    </button>
                  </div>
                  {importMode === "replace" && (
                    <p className="mt-2 text-xs text-amber-700">
                      {t("quizz:bulkImportReplaceWarning")}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Actions */}
          <div className="flex justify-end gap-2">
            <AlertDialog.Cancel asChild>
              <button
                type="button"
                className="rounded-xl bg-gray-200 px-4 py-2 text-sm font-semibold text-gray-600 hover:bg-gray-300"
              >
                {t("common:cancel")}
              </button>
            </AlertDialog.Cancel>
            <button
              type="button"
              onClick={handleImport}
              disabled={!parsedData}
              className="rounded-xl bg-blue-500 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-600 disabled:opacity-40"
            >
              {t("quizz:importButton")}
            </button>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  )
}

export default BulkImportModal

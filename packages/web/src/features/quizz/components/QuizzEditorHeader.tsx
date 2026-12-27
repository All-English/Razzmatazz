import {
  hasSentenceMismatch,
  isSentenceQuestion,
} from "@razzia/common/utils/questions"
import { quizzValidator } from "@razzia/common/validators/quizz"
import Button from "@razzia/web/components/Button"
import Input from "@razzia/web/components/Input"
import { useManagerApi } from "@razzia/web/features/manager/contexts/manager-api-context"
import BulkImportModal, {
  type BulkImportMode,
} from "@razzia/web/features/quizz/components/BulkImportModal"
import StoryImportModal from "@razzia/web/features/quizz/components/StoryImportModal"
import {
  useQuizzEditor,
  type QuestionWithId,
} from "@razzia/web/features/quizz/contexts/quizz-editor-context"
import { useNavigate, useSearch } from "@tanstack/react-router"
import { type ChangeEvent, useEffect, useRef, useState } from "react"
import AlertDialog from "@razzia/web/components/AlertDialog"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

const QuizzEditorHeader = () => {
  const {
    quizzId,
    subject,
    setSubject,
    questions,
    setQuestions,
    setCurrentIndex,
    focusQuestion,
    setValidationErrors,
    registerSaveHandler,
    hasSaved,
    setHasSaved,
  } = useQuizzEditor()
  const { saveQuiz, updateQuiz } = useManagerApi()
  const navigate = useNavigate()
  const { t } = useTranslation()
  const search = useSearch({ strict: false })
  const { folder } = search

  const [showMismatchDialog, setShowMismatchDialog] = useState(false)
  const [mismatchedQuestionsList, setMismatchedQuestionsList] = useState("")
  const [isSaving, setIsSaving] = useState(false)

  const handleChangeSubject = (e: ChangeEvent<HTMLInputElement>) => {
    setSubject(e.target.value)
  }

  const executeSave = async () => {
    if (isSaving) {
      return
    }

    setIsSaving(true)

    try {
      if (quizzId) {
        await updateQuiz({ id: quizzId, subject, questions })
        toast.success(t("quizz:quizzUpdated"))
      } else {
        await saveQuiz({ subject, questions, folder })
        toast.success(t("quizz:quizzSaved"))
      }

      setHasSaved(true)
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "errors:quizz.failedToSave"
      toast.error(t(message))
    } finally {
      setIsSaving(false)
    }
  }

  const handleSave = () => {
    if (isSaving) {
      return
    }

    const sanitizedQuestions = questions.map(({ id: _id, ...q }) => {
      const trimmedUrl = q.media?.url.trim()
      const validMedia =
        q.media?.type && trimmedUrl
          ? { type: q.media.type, url: trimmedUrl }
          : undefined

      return {
        ...q,
        media: validMedia,
      }
    })

    const validationResult = quizzValidator.safeParse({
      subject,
      questions: sanitizedQuestions,
    })

    if (!validationResult.success) {
      const nextErrors: Record<number, string> = {}
      let firstFailingIndex: number | null = null
      let firstNonQuestionMessage: string | null = null

      for (const issue of validationResult.error.issues) {
        if (
          issue.path[0] === "questions" &&
          typeof issue.path[1] === "number"
        ) {
          const [, questionIdx] = issue.path

          if (!(questionIdx in nextErrors)) {
            const targetQuestion = questions.at(questionIdx)
            const isCorrectChunksMismatch =
              issue.path[2] === "correctChunks" &&
              targetQuestion !== undefined &&
              hasSentenceMismatch(targetQuestion)

            nextErrors[questionIdx] = isCorrectChunksMismatch
              ? t("errors:quizz.invalidChunksOrder")
              : t(issue.message)
          }

          if (firstFailingIndex === null || questionIdx < firstFailingIndex) {
            firstFailingIndex = questionIdx
          }
        } else {
          firstNonQuestionMessage ??= t(issue.message)
        }
      }

      setValidationErrors(nextErrors)

      if (firstFailingIndex !== null) {
        focusQuestion(firstFailingIndex)
        toast.error(
          t("quizz:validationQuestionError", {
            number: firstFailingIndex + 1,
            message: nextErrors[firstFailingIndex],
          }),
          { duration: 5000 },
        )
      } else if (firstNonQuestionMessage) {
        toast.error(firstNonQuestionMessage)
      }

      return
    }

    setValidationErrors({})

    const mismatchedIndices: number[] = []
    questions.forEach((q, index) => {
      if (hasSentenceMismatch(q)) {
        mismatchedIndices.push(index + 1)
      }
    })

    if (mismatchedIndices.length > 0) {
      setMismatchedQuestionsList(mismatchedIndices.join(", "))
      setShowMismatchDialog(true)

      return
    }

    void executeSave()
  }

  const handleSaveRef = useRef(handleSave)

  useEffect(() => {
    handleSaveRef.current = handleSave
  })

  useEffect(() => {
    registerSaveHandler(() => handleSaveRef.current())

    return () => {
      registerSaveHandler(null)
    }
  }, [registerSaveHandler])

  const hasExistingContent =
    questions.length > 1 ||
    (questions.length === 1 &&
      (questions[0].prompt.trim() !== "" ||
        (isSentenceQuestion(questions[0])
          ? questions[0].correctSentence.trim() !== ""
          : questions[0].answers.some((a) => a.trim() !== ""))))

  const handleBulkImport = (
    importedSubject: string,
    importedQuestions: QuestionWithId[],
    mode: BulkImportMode,
  ) => {
    if (mode === "append" && hasExistingContent) {
      const startIndex = questions.length
      setQuestions([...questions, ...importedQuestions])
      focusQuestion(startIndex)
    } else {
      setSubject(importedSubject)
      setQuestions(importedQuestions)
      setCurrentIndex(0)
    }

    const mismatchedIndices: number[] = []
    importedQuestions.forEach((q, index) => {
      if (hasSentenceMismatch(q)) {
        mismatchedIndices.push(index + 1)
      }
    })

    toast.success(
      `${t("quizz:importedQuestions")}: ${importedQuestions.length}`,
    )

    if (mismatchedIndices.length > 0) {
      setTimeout(() => {
        toast.error(
          t("quizz:importMismatchWarning", {
            subject: importedSubject,
            questions: mismatchedIndices.join(", "),
          }),
          { duration: 6000 },
        )
      }, 500)
    }
  }

  const handleStoryImport = (newQuestions: QuestionWithId[]) => {
    const [first] = questions

    if (
      questions.length === 1 &&
      isSentenceQuestion(first) &&
      !first.correctSentence.trim() &&
      !first.prompt.trim()
    ) {
      setQuestions(newQuestions)
      setCurrentIndex(0)
    } else {
      const startIndex = questions.length
      setQuestions([...questions, ...newQuestions])
      focusQuestion(startIndex)
    }

    toast.success(`${t("quizz:importedQuestions")}: ${newQuestions.length}`)
  }

  const handleExport = () => {
    const exportQuestions = questions.map(({ id: _id, ...q }) => q)
    const data = {
      subject,
      questions: exportQuestions,
    }
    const blob = new Blob([JSON.stringify(data, null, 2)], {
      type: "application/json",
    })
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.href = url
    const safeSubject =
      subject.toLowerCase().replace(/[^a-z0-9]+/gu, "-") || "quizz"
    link.download = `${safeSubject}.json`
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    window.setTimeout(() => {
      URL.revokeObjectURL(url)
    }, 1000)
  }

  useEffect(() => {
    if (hasSaved) {
      navigate({ to: "/manager/config" })
    }
  }, [hasSaved, navigate])

  return (
    <header className="z-20 flex h-14 items-center justify-between gap-4 bg-white px-4 shadow-sm">
      <div className="flex items-center gap-6">
        <Input
          variant="sm"
          className="w-64"
          value={subject}
          onChange={handleChangeSubject}
          placeholder={t("quizz:titleQuizzPlaceholder")}
        />
      </div>

      <div className="flex gap-2">
        <StoryImportModal onImport={handleStoryImport} />
        <BulkImportModal
          hasExistingContent={hasExistingContent}
          onImport={handleBulkImport}
        />
        <Button
          className="bg-gray-200 px-4 py-2 text-base font-semibold text-gray-600"
          onClick={handleExport}
        >
          {t("quizz:exportQuizz")}
        </Button>
        <Button
          className="bg-gray-200 px-4 py-2 text-base font-semibold text-gray-600"
          onClick={() => navigate({ to: "/manager" })}
        >
          {t("common:exit")}
        </Button>
        <Button
          className="bg-primary px-4 py-2 text-base"
          disabled={isSaving}
          onClick={handleSave}
        >
          {t("common:save")}
        </Button>
      </div>

      <AlertDialog
        open={showMismatchDialog}
        onOpenChange={setShowMismatchDialog}
        title={t("quizz:saveMismatchTitle", "Mismatched Chunks Warning")}
        description={t("quizz:saveMismatchConfirm", {
          questions: mismatchedQuestionsList,
        })}
        confirmLabel={t("common:saveAnyway", "Save Anyway")}
        onConfirm={() => {
          setShowMismatchDialog(false)
          void executeSave()
        }}
      />
    </header>
  )
}

export default QuizzEditorHeader

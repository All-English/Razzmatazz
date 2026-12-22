import Button from "@razzia/web/components/Button"
import Input from "@razzia/web/components/Input"
import { useManagerApi } from "@razzia/web/features/manager/contexts/manager-api-context"
import BulkImportModal from "@razzia/web/features/quizz/components/BulkImportModal"
import StoryImportModal from "@razzia/web/features/quizz/components/StoryImportModal"
import {
  useQuizzEditor,
  type QuestionWithId,
} from "@razzia/web/features/quizz/contexts/quizz-editor-context"
import { isDerivationSuccessful } from "@razzia/web/features/quizz/utils/chunks"
import { useNavigate, useSearch } from "@tanstack/react-router"
import { type ChangeEvent, useEffect, useState } from "react"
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
    hasSaved,
    setHasSaved,
  } = useQuizzEditor()
  const { saveQuiz, updateQuiz } = useManagerApi()
  const navigate = useNavigate()
  const { t } = useTranslation()
  const search = useSearch({ strict: false }) as { folder?: string }
  const folder = search.folder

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
    const mismatchedIndices: number[] = []
    questions.forEach((q, index) => {
      if (
        q.correctSentence.trim() !== "" &&
        !isDerivationSuccessful(q.correctSentence, q.scrambledChunks)
      ) {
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

  const handleBulkImport = (
    importedSubject: string,
    importedQuestions: QuestionWithId[],
  ) => {
    setSubject(importedSubject)
    setQuestions(importedQuestions)

    const mismatchedIndices: number[] = []
    importedQuestions.forEach((q, index) => {
      if (
        q.correctSentence.trim() !== "" &&
        !isDerivationSuccessful(q.correctSentence, q.scrambledChunks)
      ) {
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
    if (
      questions.length === 1 &&
      !questions[0].correctSentence.trim() &&
      !questions[0].prompt.trim()
    ) {
      setQuestions(newQuestions)
    } else {
      setQuestions([...questions, ...newQuestions])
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
    URL.revokeObjectURL(url)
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
        <BulkImportModal onImport={handleBulkImport} />
        <Button
          className="text-md bg-gray-200 px-4 py-2 font-semibold text-gray-600"
          onClick={handleExport}
        >
          {t("quizz:exportQuizz")}
        </Button>
        <Button
          className="text-md bg-gray-200 px-4 py-2 font-semibold text-gray-600"
          onClick={() => navigate({ to: "/manager" })}
        >
          {t("common:exit")}
        </Button>
        <Button
          className="bg-primary text-md px-4 py-2"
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

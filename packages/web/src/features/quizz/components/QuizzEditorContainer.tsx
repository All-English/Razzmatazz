import QuestionEditor from "@razzia/web/features/quizz/components/QuestionEditor"
import QuizzEditorHeader from "@razzia/web/features/quizz/components/QuizzEditorHeader"
import QuizzEditorSidebar from "@razzia/web/features/quizz/components/QuizzEditorSidebar"
import { useQuizzEditor } from "@razzia/web/features/quizz/contexts/quizz-editor-context"
import AlertDialog from "@razzia/web/components/AlertDialog"
import { useBlocker } from "@tanstack/react-router"
import { useEffect, useCallback } from "react"
import { useTranslation } from "react-i18next"

const QuizzEditorContainer = () => {
  const {
    isDirty,
    hasSaved,
    currentIndex,
    questions,
    focusQuestion,
    triggerSave,
  } = useQuizzEditor()
  const { t } = useTranslation()

  // Intercept in-app route transitions (Exit button, NavRail clicks)
  const blocker = useBlocker({
    shouldBlockFn: useCallback(() => true, []),
    withResolver: true,
    disabled: !isDirty || hasSaved,
  })

  // Intercept browser window close/refresh events
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isDirty && !hasSaved) {
        e.preventDefault()
        e.returnValue = "" // Modern browsers will display their native confirmation dialog
      }
    }
    window.addEventListener("beforeunload", handleBeforeUnload)
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload)
    }
  }, [isDirty, hasSaved])

  // Editor keyboard shortcuts (Cmd/Ctrl+S to save, Alt+ArrowUp/Down to switch slides)
  useEffect(() => {
    const isModalOpen = () =>
      document.querySelector('[role="dialog"], [role="alertdialog"]') !== null

    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault()
        if (!isModalOpen()) {
          triggerSave()
        }
        return
      }

      if (
        e.altKey &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.shiftKey &&
        (e.key === "ArrowUp" || e.key === "ArrowDown")
      ) {
        if (isModalOpen()) {
          return
        }

        e.preventDefault()
        if (e.key === "ArrowUp") {
          focusQuestion(Math.max(0, currentIndex - 1))
        } else {
          focusQuestion(Math.min(questions.length - 1, currentIndex + 1))
        }
      }
    }

    window.addEventListener("keydown", handleKeyDown)
    return () => {
      window.removeEventListener("keydown", handleKeyDown)
    }
  }, [currentIndex, questions.length, focusQuestion, triggerSave])

  return (
    <div className="relative flex h-svh flex-col bg-gray-50">
      <QuizzEditorHeader />
      <div className="flex flex-1 overflow-hidden">
        <QuizzEditorSidebar />
        <QuestionEditor />
      </div>

      <AlertDialog
        open={blocker.status === "blocked"}
        onOpenChange={(open) => {
          if (!open) {
            blocker.reset?.()
          }
        }}
        title={t("quizz:unsavedChangesTitle", "Unsaved Changes")}
        description={t("quizz:unsavedChangesConfirm")}
        confirmLabel={t("common:leave", "Leave")}
        onConfirm={() => blocker.proceed?.()}
      />
    </div>
  )
}

export default QuizzEditorContainer

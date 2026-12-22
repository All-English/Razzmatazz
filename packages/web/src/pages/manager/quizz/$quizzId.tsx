import type { QuizzWithId } from "@razzia/common/types/game"
import Loader from "@razzia/web/components/Loader"
import { useManagerApi } from "@razzia/web/features/manager/contexts/manager-api-context"
import QuizzEditorContainer from "@razzia/web/features/quizz/components/QuizzEditorContainer"
import { QuizzEditorProvider } from "@razzia/web/features/quizz/contexts/quizz-editor-context"
import { createFileRoute, useNavigate } from "@tanstack/react-router"
import { useEffect, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

const QuizzEditPage = () => {
  const { quizzId } = Route.useParams()
  const { getQuiz } = useManagerApi()
  const navigate = useNavigate()
  const { t } = useTranslation()
  const [quizz, setQuizz] = useState<QuizzWithId | null>(null)

  useEffect(() => {
    let cancelled = false

    const loadQuiz = async () => {
      try {
        const data = await getQuiz(quizzId)

        if (!cancelled) {
          setQuizz(data)
        }
      } catch (err: unknown) {
        if (!cancelled) {
          const message =
            err instanceof Error ? err.message : "errors:quizz.notFound"
          toast.error(t(message))
          navigate({ to: "/manager/config" })
        }
      }
    }

    void loadQuiz()

    return () => {
      cancelled = true
    }
  }, [getQuiz, quizzId, navigate, t])

  if (!quizz || quizz.id !== quizzId) {
    return (
      <div className="flex h-svh items-center justify-center bg-gray-50">
        <Loader className="text-background max-h-23" />
      </div>
    )
  }

  return (
    <QuizzEditorProvider initialData={quizz}>
      <QuizzEditorContainer />
    </QuizzEditorProvider>
  )
}

export const Route = createFileRoute("/manager/quizz/$quizzId")({
  component: QuizzEditPage,
})

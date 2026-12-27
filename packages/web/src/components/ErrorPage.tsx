import Background from "@razzia/web/components/Background"
import Button from "@razzia/web/components/Button"
import Card from "@razzia/web/components/Card"
import { useRouter } from "@tanstack/react-router"
import { CircleX } from "lucide-react"
import { useTranslation } from "react-i18next"

const getErrorMessage = (error: unknown): string => {
  if (error instanceof Error) {
    return error.message
  }

  if (typeof error === "string") {
    return error
  }

  return ""
}

const ErrorPage = ({ error }: { error: unknown }) => {
  const { t } = useTranslation()
  const router = useRouter()
  const message = getErrorMessage(error)

  return (
    <Background>
      <Card className="max-w-md gap-4 text-center">
        <CircleX className="mx-auto size-12 text-red-500" />
        <div className="flex flex-col gap-1">
          <h1 className="text-xl font-bold text-gray-800">
            {t("errors:route.title")}
          </h1>
          <p className="text-sm text-gray-500">
            {t("errors:route.description")}
          </p>
        </div>
        {message && (
          <pre className="max-h-60 overflow-auto rounded-md bg-gray-200 px-3 py-2 text-left font-mono text-sm wrap-break-word text-gray-800 select-text">
            {message}
          </pre>
        )}
        <Button onClick={() => router.navigate({ to: "/" })}>
          {t("errors:route.back")}
        </Button>
      </Card>
    </Background>
  )
}

export default ErrorPage

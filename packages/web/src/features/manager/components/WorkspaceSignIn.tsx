import Button from "@razzia/web/components/Button"
import Card from "@razzia/web/components/Card"
import Input from "@razzia/web/components/Input"
import { useManagerApi } from "@razzia/web/features/manager/contexts/manager-api-context"
import { Link } from "@tanstack/react-router"
import { type KeyboardEvent, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

const WorkspaceSignIn = () => {
  const { signInWithWorkspace } = useManagerApi()
  const { t } = useTranslation()
  const [syncCode, setSyncCode] = useState("")
  const [pin, setPin] = useState("")
  const [isPending, setIsPending] = useState(false)

  const handleSubmit = async () => {
    if (isPending) {
      return
    }

    const trimmedCode = syncCode.trim()

    if (!trimmedCode) {
      toast.error(t("errors:manager.invalidSyncCode"))

      return
    }

    setIsPending(true)

    try {
      const result = await signInWithWorkspace(trimmedCode, pin.trim())

      if (!result.ok) {
        toast.error(t(result.errorKey, result.message ?? result.errorKey))
      }
    } finally {
      setIsPending(false)
    }
  }

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Enter") {
      void handleSubmit()
    }
  }

  return (
    <div className="flex w-full max-w-80 flex-col items-center">
      <Card>
        <div className="mb-3 text-center">
          <h1 className="text-lg font-bold text-gray-900">
            {t("manager:workspace.title")}
          </h1>
          <p className="mt-1 text-xs text-gray-500">
            {t("manager:workspace.subtitle")}
          </p>
        </div>

        <label className="mb-1 block text-xs font-semibold text-gray-600">
          {t("manager:workspace.syncCodeLabel")}
        </label>
        <Input
          type="text"
          autoComplete="username"
          value={syncCode}
          disabled={isPending}
          onChange={(e) => setSyncCode(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={t("manager:workspace.syncCodePlaceholder")}
        />

        <label className="mt-3 mb-1 block text-xs font-semibold text-gray-600">
          {t("manager:workspace.pinLabel")}
        </label>
        <Input
          type="password"
          inputMode="numeric"
          maxLength={4}
          autoComplete="current-password"
          value={pin}
          disabled={isPending}
          onChange={(e) => setPin(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={t("manager:workspace.pinPlaceholder")}
        />

        <Button
          className="mt-4"
          disabled={isPending}
          onClick={() => void handleSubmit()}
        >
          {isPending
            ? t("manager:workspace.signingIn")
            : t("manager:workspace.signIn")}
        </Button>
      </Card>

      <Link
        to="/"
        className="mt-6 text-sm font-bold text-white/50 underline underline-offset-4 transition-colors hover:text-white/80"
      >
        {t("manager:enterGamePin", "Enter Game PIN Code")}
      </Link>
    </div>
  )
}

export default WorkspaceSignIn

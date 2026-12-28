import { EVENTS } from "@razzia/common/constants"
import Button from "@razzia/web/components/Button"
import Card from "@razzia/web/components/Card"
import Input from "@razzia/web/components/Input"
import {
  useEvent,
  useSocket,
} from "@razzia/web/features/game/contexts/socket-context"
import { Link } from "@tanstack/react-router"
import { type SyntheticEvent, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

interface Props {
  onSubmit: (_password: string) => void
}

const ManagerPassword = ({ onSubmit }: Props) => {
  const [password, setPassword] = useState("")
  const [isPending, setIsPending] = useState(false)
  const { isConnected } = useSocket()
  const { t } = useTranslation()

  const handleSubmit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault()

    if (isPending || !isConnected) {
      return
    }

    if (!password.trim()) {
      return
    }

    setIsPending(true)
    onSubmit(password)
  }

  useEvent(EVENTS.MANAGER.ERROR_MESSAGE, (message) => {
    setIsPending(false)
    toast.error(t(message))
  })

  useEvent(EVENTS.MANAGER.CONFIG, () => {
    setIsPending(false)
  })

  const canSubmit = isConnected && !isPending && password.trim().length > 0

  return (
    <div className="flex w-full max-w-80 flex-col items-center">
      <Card>
        <form className="flex w-full flex-col" onSubmit={handleSubmit}>
          <Input
            type="password"
            autoComplete="current-password"
            value={password}
            disabled={!isConnected || isPending}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={t("manager:passwordPlaceholder")}
          />
          <Button type="submit" className="mt-4" disabled={!canSubmit}>
            {t("common:submit")}
          </Button>
        </form>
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

export default ManagerPassword

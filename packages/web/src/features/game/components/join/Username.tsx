import { EVENTS } from "@razzia/common/constants"
import { STATUS } from "@razzia/common/types/game/status"
import Button from "@razzia/web/components/Button"
import Card from "@razzia/web/components/Card"
import Input from "@razzia/web/components/Input"
import {
  useEvent,
  useSocket,
} from "@razzia/web/features/game/contexts/socket-context"
import { usePlayerStore } from "@razzia/web/features/game/stores/player"
import {
  RECONNECT_TOKEN_STORAGE_KEY,
  safeLocalStorageRemove,
  safeLocalStorageSet,
} from "@razzia/web/lib/storage"

import { useNavigate } from "@tanstack/react-router"
import { ArrowLeft } from "lucide-react"
import { type KeyboardEvent, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

const MAX_USERNAME_LENGTH = 20

const Username = () => {
  const { socket } = useSocket()
  const { gameId, login, setStatus, reset } = usePlayerStore()
  const navigate = useNavigate()
  const [username, setUsername] = useState("")
  const [isSubmitting, setIsSubmitting] = useState(false)
  const submittedUsernameRef = useRef("")
  const { t } = useTranslation()

  const trimmedUsername = username.trim()

  const handleLogin = () => {
    if (!gameId || !trimmedUsername || isSubmitting) {
      return
    }

    submittedUsernameRef.current = trimmedUsername
    setIsSubmitting(true)
    socket.emit(EVENTS.PLAYER.LOGIN, {
      gameId,
      data: { username: trimmedUsername },
    })
  }

  const handleChangePin = () => {
    reset()
    navigate({ to: "/", search: { pin: undefined }, replace: true })
  }

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Enter") {
      handleLogin()
    }
  }

  useEvent(EVENTS.GAME.ERROR_MESSAGE, () => {
    setIsSubmitting(false)
  })

  useEvent(EVENTS.GAME.RESET, () => {
    setIsSubmitting(false)
  })

  useEvent(EVENTS.GAME.SUCCESS_JOIN, (payload) => {
    const joinedGameId = typeof payload === "string" ? payload : payload.gameId
    const reconnectToken =
      typeof payload === "string" ? undefined : payload.reconnectToken

    if (reconnectToken) {
      safeLocalStorageSet(RECONNECT_TOKEN_STORAGE_KEY, reconnectToken)
    } else {
      safeLocalStorageRemove(RECONNECT_TOKEN_STORAGE_KEY)
    }

    setIsSubmitting(false)
    setStatus(STATUS.WAIT, { text: "game:waitingForPlayers" })
    login(submittedUsernameRef.current || username.trim())

    navigate({ to: "/party/$gameId", params: { gameId: joinedGameId } })
  })

  return (
    <Card>
      <Input
        className="text-center"
        value={username}
        maxLength={MAX_USERNAME_LENGTH}
        onChange={(e) => setUsername(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder={t("game:usernamePlaceholder")}
        autoFocus
      />
      <Button
        className="mt-4"
        disabled={!trimmedUsername || isSubmitting}
        onClick={handleLogin}
      >
        {t("common:submit")}
      </Button>
      <button
        type="button"
        onClick={handleChangePin}
        className="mt-3 inline-flex cursor-pointer items-center justify-center gap-1.5 text-sm font-semibold text-gray-500 transition-colors hover:text-gray-800"
      >
        <ArrowLeft className="size-4" />
        <span>{t("game:changePin", "Change PIN")}</span>
      </button>
    </Card>
  )
}

export default Username

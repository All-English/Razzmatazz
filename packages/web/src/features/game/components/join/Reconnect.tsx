import { EVENTS } from "@razzia/common/constants"
import Button from "@razzia/web/components/Button"
import Card from "@razzia/web/components/Card"
import {
  useEvent,
  useSocket,
} from "@razzia/web/features/game/contexts/socket-context"
import { usePlayerStore } from "@razzia/web/features/game/stores/player"
import { useQuestionStore } from "@razzia/web/features/game/stores/question"
import {
  GAME_PIN_STORAGE_KEY,
  RECONNECT_TOKEN_STORAGE_KEY,
  safeLocalStorageGet,
  safeLocalStorageRemove,
  safeLocalStorageSet,
} from "@razzia/web/lib/storage"
import { useNavigate } from "@tanstack/react-router"
import { X } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

const Reconnect = () => {
  const { isConnected, socket } = useSocket()
  const {
    setGameId,
    setInviteCode,
    setPlayer,
    setStatus,
    setLobbyPoll,
    setPracticeMinigameId,
  } = usePlayerStore()
  const { setQuestionStates } = useQuestionStore()
  const navigate = useNavigate()
  const { t } = useTranslation()
  const [savedPin, setSavedPin] = useState(() =>
    safeLocalStorageGet(GAME_PIN_STORAGE_KEY),
  )
  const [isChecking, setIsChecking] = useState(() =>
    Boolean(safeLocalStorageGet(GAME_PIN_STORAGE_KEY)),
  )
  const hasCheckedRef = useRef(false)

  useEffect(() => {
    if (!isConnected || hasCheckedRef.current || !savedPin) {
      return
    }

    hasCheckedRef.current = true
    socket.emit(EVENTS.PLAYER.CHECK_PIN, savedPin)
  }, [isConnected, savedPin, socket])

  useEvent(EVENTS.PLAYER.CHECK_PIN_RESULT, ({ valid }) => {
    setIsChecking(false)

    if (!valid) {
      safeLocalStorageRemove(GAME_PIN_STORAGE_KEY)
      safeLocalStorageRemove(RECONNECT_TOKEN_STORAGE_KEY)
      setSavedPin(null)
    }
  })

  const handleReconnect = () => {
    if (savedPin) {
      socket.emit(EVENTS.PLAYER.JOIN, savedPin)
    }
  }

  const handleDismiss = () => {
    safeLocalStorageRemove(GAME_PIN_STORAGE_KEY)
    safeLocalStorageRemove(RECONNECT_TOKEN_STORAGE_KEY)
    setSavedPin(null)
  }

  useEvent(
    EVENTS.PLAYER.SUCCESS_RECONNECT,
    ({
      gameId,
      inviteCode,
      status,
      player,
      currentQuestion,
      lobbyPoll,
      practiceMinigameId,
      practiceRound,
      reconnectToken,
    }) => {
      if (reconnectToken) {
        safeLocalStorageSet(RECONNECT_TOKEN_STORAGE_KEY, reconnectToken)
      }

      setGameId(gameId)
      setInviteCode(inviteCode)
      setStatus(status.name, status.data)
      setPlayer({
        ...player,
        ...(practiceRound !== undefined ? { practiceRound } : {}),
      })
      setQuestionStates(currentQuestion)
      setLobbyPoll(lobbyPoll ?? null)
      setPracticeMinigameId(practiceMinigameId ?? null)
      navigate({ to: "/party/$gameId", params: { gameId } })
    },
  )

  if (!savedPin || isChecking) {
    return null
  }

  return (
    <Card className="relative mt-4 gap-3 border border-gray-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
      <button
        type="button"
        aria-label={t("common:close", "Close")}
        className="absolute top-3 right-3 opacity-40 hover:opacity-100"
        onClick={handleDismiss}
      >
        <X className="size-6 text-gray-500 dark:text-zinc-400" />
      </button>
      <p className="font-semibold text-gray-900 dark:text-zinc-100">
        {t("game:reconnectTitle")}
      </p>
      <Button onClick={handleReconnect}>{t("game:reconnect")}</Button>
    </Card>
  )
}

export default Reconnect

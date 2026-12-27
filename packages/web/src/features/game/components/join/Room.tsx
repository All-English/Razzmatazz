import { EVENTS } from "@razzia/common/constants"
import Button from "@razzia/web/components/Button"
import Card from "@razzia/web/components/Card"
import PinInput from "@razzia/web/components/PinInput"
import {
  useEvent,
  useSocket,
} from "@razzia/web/features/game/contexts/socket-context"
import { usePlayerStore } from "@razzia/web/features/game/stores/player"
import {
  GAME_PIN_STORAGE_KEY,
  safeLocalStorageSet,
} from "@razzia/web/lib/storage"
import { useSearch, useNavigate } from "@tanstack/react-router"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

const Room = () => {
  const { socket, isConnected } = useSocket()
  const { join, setInviteCode } = usePlayerStore()
  const navigate = useNavigate()
  const [invitation, setInvitation] = useState("")
  const [isJoining, setIsJoining] = useState(false)
  const { pin } = useSearch({ from: "/(auth)/" })
  const normalizedUrlPin = pin?.replace(/\s/gu, "") ?? ""
  const lastAutoJoinedPinRef = useRef<string | null>(null)
  const { t } = useTranslation()

  const cleanedInvitation = invitation.replace(/\s/gu, "")

  const handleJoin = () => {
    if (!cleanedInvitation || isJoining) {
      return
    }

    if (normalizedUrlPin && cleanedInvitation !== normalizedUrlPin) {
      navigate({ to: "/", search: { pin: undefined }, replace: true })
    }

    setIsJoining(true)
    socket.emit(EVENTS.PLAYER.JOIN, cleanedInvitation)
  }

  useEvent(EVENTS.GAME.ERROR_MESSAGE, () => {
    setIsJoining(false)

    if (normalizedUrlPin && !invitation) {
      setInvitation(normalizedUrlPin)
    }
  })

  useEvent(EVENTS.GAME.RESET, () => {
    setIsJoining(false)
  })

  useEvent(EVENTS.GAME.SUCCESS_ROOM, (data) => {
    setIsJoining(false)
    const gameId = typeof data === "string" ? data : data.gameId
    const isRegistered = typeof data === "string" ? false : data.isRegistered
    const pinToSave = cleanedInvitation || normalizedUrlPin

    if (pinToSave) {
      safeLocalStorageSet(GAME_PIN_STORAGE_KEY, pinToSave)
    }

    if (normalizedUrlPin && pinToSave && pinToSave !== normalizedUrlPin) {
      navigate({ to: "/", search: { pin: undefined }, replace: true })
    }

    setInviteCode(pinToSave || "")

    if (isRegistered) {
      navigate({ to: "/party/$gameId", params: { gameId } })
    } else {
      join(gameId)
    }
  })

  useEffect(() => {
    if (
      !isConnected ||
      !normalizedUrlPin ||
      lastAutoJoinedPinRef.current === normalizedUrlPin
    ) {
      return
    }

    socket.emit(EVENTS.PLAYER.JOIN, normalizedUrlPin)
    lastAutoJoinedPinRef.current = normalizedUrlPin
  }, [normalizedUrlPin, isConnected, socket])

  return (
    <Card>
      <p className="mb-2 text-lg font-semibold">{t("game:pinLabel")}</p>
      <PinInput
        value={invitation}
        onChange={setInvitation}
        onEnter={handleJoin}
      />
      <Button
        className="mt-4"
        disabled={!cleanedInvitation || isJoining}
        onClick={handleJoin}
      >
        {t("common:submit")}
      </Button>
    </Card>
  )
}

export default Room

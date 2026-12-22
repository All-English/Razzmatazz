import { EVENTS } from "@razzia/common/constants"
import { STATUS } from "@razzia/common/types/game/status"
import Background from "@razzia/web/components/Background"
import Loader from "@razzia/web/components/Loader"
import {
  useEvent,
  useSocket,
} from "@razzia/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzia/web/features/game/stores/manager"
import Configurations from "@razzia/web/features/manager/components/configurations"
import { useManagerApi } from "@razzia/web/features/manager/contexts/manager-api-context"
import { createFileRoute, Navigate, useNavigate } from "@tanstack/react-router"
import { useEffect, useRef } from "react"

const ManagerConfigPage = () => {
  const { socket, isConnected, hasConnected } = useSocket()
  const { mode, authStatus, config } = useManagerApi()
  const { setGameId, setStatus, setInviteCode, setActiveQuizzId, reset } =
    useManagerStore()
  const navigate = useNavigate()
  const wasDisconnectedRef = useRef(false)

  useEffect(() => {
    if (mode !== "local") {
      return
    }

    if (!isConnected) {
      wasDisconnectedRef.current = true

      return
    }

    if (wasDisconnectedRef.current) {
      wasDisconnectedRef.current = false

      if (config) {
        socket.emit(EVENTS.MANAGER.GET_CONFIG)
      }
    }
  }, [mode, isConnected, config, socket])

  useEvent(EVENTS.MANAGER.UNAUTHORIZED, () => {
    if (mode !== "local") {
      return
    }

    reset()
    navigate({ to: "/manager" })
  })

  useEvent(EVENTS.MANAGER.GAME_CREATED, ({ gameId, inviteCode, quizzId }) => {
    setGameId(gameId)
    setInviteCode(inviteCode)
    setActiveQuizzId(quizzId)
    setStatus(STATUS.SHOW_ROOM, {
      text: "game:waitingForPlayers",
      inviteCode,
    })
    navigate({ to: "/party/manager/$gameId", params: { gameId } })
  })

  if (mode === "convex") {
    if (authStatus === "loading") {
      return (
        <Background>
          <Loader className="h-23" />
        </Background>
      )
    }

    if (authStatus === "unauthenticated") {
      return <Navigate to="/manager" />
    }

    if (!config) {
      return (
        <Background>
          <Loader className="h-23" />
        </Background>
      )
    }

    return <Configurations data={config} />
  }

  if (!isConnected && !hasConnected) {
    return (
      <Background>
        <Loader className="h-23" />
      </Background>
    )
  }

  if (!config) {
    return <Navigate to="/manager" />
  }

  return <Configurations data={config} />
}

export const Route = createFileRoute("/manager/config")({
  component: ManagerConfigPage,
})

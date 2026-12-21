import { EVENTS } from "@razzia/common/constants"
import Background from "@razzia/web/components/Background"
import Loader from "@razzia/web/components/Loader"
import {
  useEvent,
  useSocket,
} from "@razzia/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzia/web/features/game/stores/manager"
import { SandboxWorkspace } from "@razzia/web/features/sandbox"
import { createFileRoute, Navigate, useNavigate } from "@tanstack/react-router"
import { useEffect, useRef } from "react"

const ManagerSandboxPage = () => {
  const { socket, isConnected, hasConnected } = useSocket()
  const { config, setConfig, reset } = useManagerStore()
  const navigate = useNavigate()
  const wasDisconnectedRef = useRef(false)

  useEffect(() => {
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
  }, [isConnected, config, socket])

  useEvent(EVENTS.MANAGER.CONFIG, (data) => {
    setConfig(data)
  })

  useEvent(EVENTS.MANAGER.UNAUTHORIZED, () => {
    reset()
    navigate({ to: "/manager" })
  })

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

  return <SandboxWorkspace />
}

export const Route = createFileRoute("/manager/sandbox")({
  component: ManagerSandboxPage,
})

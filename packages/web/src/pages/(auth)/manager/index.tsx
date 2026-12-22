import { EVENTS } from "@razzia/common/constants"
import Background from "@razzia/web/components/Background"
import Loader from "@razzia/web/components/Loader"
import {
  useEvent,
  useSocket,
} from "@razzia/web/features/game/contexts/socket-context"
import ManagerPassword from "@razzia/web/features/manager/components/ManagerPassword"
import WorkspaceSignIn from "@razzia/web/features/manager/components/WorkspaceSignIn"
import { useManagerApi } from "@razzia/web/features/manager/contexts/manager-api-context"
import { createFileRoute, Navigate, useNavigate } from "@tanstack/react-router"
import { useEffect } from "react"

const LocalManagerAuthPage = () => {
  const navigate = useNavigate()
  const { socket, isConnected } = useSocket()
  const { signInWithPassword } = useManagerApi()

  useEffect(() => {
    if (!isConnected) {
      return
    }

    socket.emit(EVENTS.MANAGER.GET_CONFIG)
  }, [isConnected, socket])

  useEvent(EVENTS.MANAGER.CONFIG, () => {
    navigate({ to: "/manager/config" })
  })

  return <ManagerPassword onSubmit={signInWithPassword} />
}

const ConvexManagerAuthPage = () => {
  const { authStatus } = useManagerApi()

  if (authStatus === "loading") {
    return (
      <Background>
        <Loader className="h-23" />
      </Background>
    )
  }

  if (authStatus === "authenticated") {
    return <Navigate to="/manager/config" />
  }

  return <WorkspaceSignIn />
}

const ManagerAuthPage = () => {
  const { mode } = useManagerApi()

  return mode === "convex" ? (
    <ConvexManagerAuthPage />
  ) : (
    <LocalManagerAuthPage />
  )
}

export const Route = createFileRoute("/(auth)/manager/")({
  component: ManagerAuthPage,
})

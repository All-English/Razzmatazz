import { EVENTS } from "@razzia/common/constants"
import Background from "@razzia/web/components/Background"
import Button from "@razzia/web/components/Button"
import Loader from "@razzia/web/components/Loader"
import {
  useEvent,
  useSocket,
} from "@razzia/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzia/web/features/game/stores/manager"
import { useManagerApi } from "@razzia/web/features/manager/contexts/manager-api-context"
import { SandboxWorkspace } from "@razzia/web/features/sandbox"
import { createFileRoute, Navigate, useNavigate } from "@tanstack/react-router"
import { WifiOff } from "lucide-react"
import { useEffect, useRef } from "react"
import { useTranslation } from "react-i18next"

const ManagerSandboxPage = () => {
  const { socket, isConnected, hasConnected } = useSocket()
  const { mode, authStatus, config, socketAuthenticated } = useManagerApi()
  const { reset } = useManagerStore()
  const navigate = useNavigate()
  const { t } = useTranslation()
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

    if (!isConnected || !socketAuthenticated) {
      return (
        <Background>
          <div className="mx-4 flex w-full max-w-md flex-col items-center rounded-2xl border border-white/15 bg-zinc-900/90 p-8 text-center text-white shadow-2xl backdrop-blur-md">
            <WifiOff className="mb-4 size-10 text-amber-400" />
            <h1 className="text-xl font-bold">
              {t("manager:sandbox.offlineTitle")}
            </h1>
            <p className="mt-2 text-sm text-white/75">
              {t("manager:sandbox.offlineDesc")}
            </p>
            <Button
              className="mt-6"
              onClick={() => navigate({ to: "/manager/config" })}
            >
              {t("common:goBack")}
            </Button>
          </div>
        </Background>
      )
    }

    if (!config) {
      return (
        <Background>
          <Loader className="h-23" />
        </Background>
      )
    }

    return <SandboxWorkspace />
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

  return <SandboxWorkspace />
}

export const Route = createFileRoute("/manager/sandbox")({
  component: ManagerSandboxPage,
})

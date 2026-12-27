import { EVENTS } from "@razzia/common/constants"
import Button from "@razzia/web/components/Button"
import Loader from "@razzia/web/components/Loader"
import {
  useEvent,
  useSocket,
} from "@razzia/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzia/web/features/game/stores/manager"
import { useManagerApi } from "@razzia/web/features/manager/contexts/manager-api-context"
import {
  createFileRoute,
  Navigate,
  Outlet,
  useNavigate,
} from "@tanstack/react-router"
import { Tablet } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

export const Route = createFileRoute("/manager/quizz")({
  component: RouteComponent,
})

function RouteComponent() {
  const { socket, isConnected } = useSocket()
  const { mode, authStatus, config } = useManagerApi()
  const { reset } = useManagerStore()
  const navigate = useNavigate()
  const { t } = useTranslation()
  const wasDisconnectedRef = useRef(false)

  const [isUnsupportedScreen, setIsUnsupportedScreen] = useState(
    () => typeof window !== "undefined" && window.innerWidth < 1024,
  )

  useEffect(() => {
    const checkScreen = () => {
      setIsUnsupportedScreen(window.innerWidth < 1024)
    }

    checkScreen()
    window.addEventListener("resize", checkScreen)

    return () => window.removeEventListener("resize", checkScreen)
  }, [])

  useEffect(() => {
    if (mode !== "local") {
      return
    }

    if (isConnected && !config) {
      socket.emit(EVENTS.MANAGER.GET_CONFIG)
    }
  }, [mode, isConnected, config, socket])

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

  if (mode === "convex" && authStatus === "unauthenticated") {
    return <Navigate to="/manager" />
  }

  if (authStatus === "loading" || !config) {
    return (
      <div className="flex h-svh items-center justify-center bg-gray-50">
        <Loader className="text-primary max-h-23" />
      </div>
    )
  }

  return (
    <>
      <Outlet />
      {isUnsupportedScreen && (
        <div className="fixed inset-0 z-50 flex h-svh w-screen flex-col items-center justify-center bg-gray-50 px-6 text-center select-none">
          <div className="flex w-full max-w-md flex-col items-center justify-center rounded-3xl border border-gray-200 bg-white p-8 shadow-xl">
            <div className="bg-primary/10 text-primary mb-6 flex size-16 animate-bounce items-center justify-center rounded-2xl">
              <Tablet className="size-8" />
            </div>
            <h1 className="text-xl leading-snug font-bold text-gray-900">
              {t("manager:editor.unsupportedScreenTitle")}
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-gray-500">
              {t("manager:editor.unsupportedScreenDesc")}
            </p>
            <Button
              onClick={() => navigate({ to: "/manager/config" })}
              className="bg-primary hover:bg-primary/95 mt-6 w-full px-5 py-3 text-sm font-semibold text-white shadow-md"
            >
              {t("common:goBack")}
            </Button>
          </div>
        </div>
      )}
    </>
  )
}

import Background from "@razzia/web/components/Background"
import Button from "@razzia/web/components/Button"
import LanguageSwitcher from "@razzia/web/components/LanguageSwitcher"
import Loader from "@razzia/web/components/Loader"
import { useSocket } from "@razzia/web/features/game/contexts/socket-context"
import { IS_CONVEX_MODE } from "@razzia/web/lib/backend-mode"
import { createFileRoute, Outlet, useLocation } from "@tanstack/react-router"
import { RefreshCw } from "lucide-react"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import { z } from "zod"

const SLOW_CONNECT_MS = 6000

const searchSchema = z.object({
  pin: z.coerce.string().optional(),
})

const AuthLayout = () => {
  const { isConnected, hasConnected, reconnect } = useSocket()
  const { t } = useTranslation()
  const location = useLocation()
  const isManagerRoute =
    location.pathname === "/manager" ||
    location.pathname.startsWith("/manager/")
  const showFooter = isManagerRoute
  const shouldBlockConnection =
    !isConnected && !hasConnected && !(IS_CONVEX_MODE && isManagerRoute)

  const [slowConnectAttempt, setSlowConnectAttempt] = useState<number | null>(
    null,
  )
  const [retryCount, setRetryCount] = useState(0)

  useEffect(() => {
    if (!shouldBlockConnection) {
      return undefined
    }

    const timer = window.setTimeout(() => {
      setSlowConnectAttempt(retryCount)
    }, SLOW_CONNECT_MS)

    return () => window.clearTimeout(timer)
  }, [shouldBlockConnection, retryCount])

  const isSlowConnect =
    shouldBlockConnection && slowConnectAttempt === retryCount

  if (shouldBlockConnection) {
    return (
      <Background showFooter={showFooter}>
        <div className="flex flex-col items-center px-4 text-center">
          <Loader className="h-23" />
          <h2 className="mt-2 text-center text-2xl font-bold text-white drop-shadow-lg md:text-3xl">
            {t("common:connecting")}
          </h2>
          {isSlowConnect && (
            <div className="mt-4 flex max-w-sm flex-col items-center gap-3 rounded-2xl border border-white/15 bg-black/35 px-5 py-4 text-white shadow-xl backdrop-blur-md">
              <p className="text-sm font-medium text-white/85">
                {t(
                  "game:connectSlowHint",
                  "Taking longer than usual to connect to the game server. It may still be waking up.",
                )}
              </p>
              <Button
                type="button"
                size="sm"
                className="px-4 py-2 text-sm font-bold"
                onClick={() => {
                  setRetryCount((count) => count + 1)
                  reconnect()
                }}
              >
                <RefreshCw className="size-4" />
                <span>{t("game:retryConnection", "Retry Connection")}</span>
              </Button>
            </div>
          )}
        </div>
      </Background>
    )
  }

  return (
    <Background showFooter={showFooter}>
      <div className="absolute top-4 right-4">
        <LanguageSwitcher />
      </div>
      <Outlet />
    </Background>
  )
}

export const Route = createFileRoute("/(auth)")({
  component: AuthLayout,
  validateSearch: searchSchema,
})

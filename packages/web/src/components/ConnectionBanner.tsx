import { useSocket } from "@razzia/web/features/game/contexts/socket-context"
import { WifiOff } from "lucide-react"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"

const RECONNECT_BANNER_DELAY_MS = 1000

const ConnectionBanner = () => {
  const { isConnected, hasConnected } = useSocket()
  const { t } = useTranslation()
  const [delayedOffline, setDelayedOffline] = useState(false)

  useEffect(() => {
    if (!hasConnected || isConnected) {
      return
    }

    const timer = window.setTimeout(() => {
      setDelayedOffline(true)
    }, RECONNECT_BANNER_DELAY_MS)

    return () => {
      window.clearTimeout(timer)
      setDelayedOffline(false)
    }
  }, [hasConnected, isConnected])

  if (!hasConnected || isConnected || !delayedOffline) {
    return null
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed top-3 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full border border-amber-400/40 bg-zinc-900/90 px-4 py-1.5 text-xs font-semibold text-amber-200 shadow-lg backdrop-blur-md"
    >
      <WifiOff className="size-3.5 shrink-0" />
      <span>{t("common:reconnecting")}</span>
    </div>
  )
}

export default ConnectionBanner

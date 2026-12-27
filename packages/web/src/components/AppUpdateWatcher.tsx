import { useSocket } from "@razzia/web/features/game/contexts/socket-context"
import {
  clearReloadGuardIfCurrent,
  fetchRemoteBuildId,
  hasNewBuild,
  isSafeToAutoReload,
  MIN_CHECK_INTERVAL_MS,
  POLL_INTERVAL_MS,
  triggerReloadForBuild,
} from "@razzia/web/lib/auto-update"
import { useLocation } from "@tanstack/react-router"
import clsx from "clsx"
import { RefreshCw, X } from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

const ProdAppUpdateWatcher = () => {
  const { pathname } = useLocation()
  const { isConnected, hasConnected } = useSocket()
  const { t } = useTranslation()
  const [pendingBuildId, setPendingBuildId] = useState<string | null>(null)
  const [dismissedBuildId, setDismissedBuildId] = useState<string | null>(null)
  const lastCheckAtRef = useRef(0)
  const inFlightRef = useRef(false)
  const wasDisconnectedRef = useRef(false)
  const pathnameRef = useRef(pathname)

  useEffect(() => {
    pathnameRef.current = pathname
  }, [pathname])

  useEffect(() => {
    // oxlint-disable-next-line no-undef
    clearReloadGuardIfCurrent(__BUILD_ID__)
  }, [])

  const checkForUpdate = useCallback(async (force = false) => {
    if (inFlightRef.current) {
      return
    }

    const now = Date.now()

    if (!force && now - lastCheckAtRef.current < MIN_CHECK_INTERVAL_MS) {
      return
    }

    lastCheckAtRef.current = now
    inFlightRef.current = true

    try {
      const remoteBuildId = await fetchRemoteBuildId()

      // oxlint-disable-next-line no-undef
      if (!remoteBuildId || !hasNewBuild(__BUILD_ID__, remoteBuildId)) {
        return
      }

      if (isSafeToAutoReload(pathnameRef.current)) {
        if (triggerReloadForBuild(remoteBuildId)) {
          return
        }
      }

      setPendingBuildId(remoteBuildId)
    } finally {
      inFlightRef.current = false
    }
  }, [])

  useEffect(() => {
    if (!hasConnected) {
      return
    }

    if (!isConnected) {
      wasDisconnectedRef.current = true

      return
    }

    if (wasDisconnectedRef.current) {
      wasDisconnectedRef.current = false
      void checkForUpdate(true)
    }
  }, [hasConnected, isConnected, checkForUpdate])

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void checkForUpdate()
      }
    }

    const handleFocus = () => {
      void checkForUpdate()
    }

    const handlePreloadError = () => {
      void checkForUpdate(true)
    }

    document.addEventListener("visibilitychange", handleVisibilityChange)
    window.addEventListener("focus", handleFocus)
    window.addEventListener("vite:preloadError", handlePreloadError)

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void checkForUpdate()
      }
    }, POLL_INTERVAL_MS)

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange)
      window.removeEventListener("focus", handleFocus)
      window.removeEventListener("vite:preloadError", handlePreloadError)
      window.clearInterval(intervalId)
    }
  }, [checkForUpdate])

  useEffect(() => {
    if (pendingBuildId && isSafeToAutoReload(pathname)) {
      triggerReloadForBuild(pendingBuildId)
    }
  }, [pendingBuildId, pathname])

  if (!pendingBuildId || dismissedBuildId === pendingBuildId) {
    return null
  }

  const isPartyRoute = pathname === "/party" || pathname.startsWith("/party/")

  return (
    <div
      role="status"
      aria-live="polite"
      className={clsx(
        "fixed right-3 z-50 flex items-center gap-2 rounded-full border border-amber-400/40 bg-zinc-900/90 py-1.5 pr-2 pl-4 text-xs font-semibold text-amber-200 shadow-lg backdrop-blur-md",
        isPartyRoute ? "bottom-16" : "bottom-3",
      )}
    >
      <RefreshCw className="size-3.5 shrink-0" />
      <span>{t("common:updateAvailable")}</span>
      <button
        type="button"
        onClick={() => {
          triggerReloadForBuild(pendingBuildId, true)
        }}
        className="cursor-pointer rounded-full bg-amber-400 px-2.5 py-0.5 text-xs font-bold text-zinc-950 transition-colors hover:bg-amber-300"
      >
        {t("common:updateNow")}
      </button>
      <button
        type="button"
        onClick={() => setDismissedBuildId(pendingBuildId)}
        aria-label={t("common:close", "Close")}
        className="flex size-5 cursor-pointer items-center justify-center rounded-full text-amber-200/70 transition-colors hover:bg-white/10 hover:text-amber-100"
      >
        <X className="size-3.5" />
      </button>
    </div>
  )
}

const AppUpdateWatcher = () => {
  if (import.meta.env.DEV) {
    return null
  }

  return <ProdAppUpdateWatcher />
}

export default AppUpdateWatcher

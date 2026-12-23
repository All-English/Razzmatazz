export const RELOAD_GUARD_KEY = "razzia_reloaded_build_id"

export const MIN_CHECK_INTERVAL_MS = 10_000

export const POLL_INTERVAL_MS = 60_000

const QUIZ_EDITOR_ROUTE_PATTERN = /^\/manager\/quizz\/.+/

export const isSafeToAutoReload = (pathname: string): boolean => {
  if (pathname === "/party" || pathname.startsWith("/party/")) {
    return false
  }

  if (QUIZ_EDITOR_ROUTE_PATTERN.test(pathname)) {
    return false
  }

  return true
}

export const parseRemoteBuildId = (payload: unknown): string | null => {
  if (typeof payload !== "object" || payload === null) {
    return null
  }

  const record = payload as { buildId?: unknown }

  if (typeof record.buildId !== "string") {
    return null
  }

  const trimmed = record.buildId.trim()

  return trimmed.length > 0 ? trimmed : null
}

export const hasNewBuild = (
  currentBuildId: string,
  remoteBuildId: string | null,
): boolean =>
  Boolean(currentBuildId && remoteBuildId && remoteBuildId !== currentBuildId)

export const shouldSkipReloadForGuard = (
  guardBuildId: string | null,
  remoteBuildId: string,
): boolean => guardBuildId === remoteBuildId

export const fetchRemoteBuildId = async (
  fetchImpl: typeof fetch = fetch,
): Promise<string | null> => {
  try {
    const response = await fetchImpl(`/version.json?t=${Date.now()}`, {
      cache: "no-store",
      headers: { "cache-control": "no-cache" },
    })

    if (!response.ok) {
      return null
    }

    const payload: unknown = await response.json()

    return parseRemoteBuildId(payload)
  } catch {
    return null
  }
}

export const clearReloadGuardIfCurrent = (currentBuildId: string): void => {
  try {
    if (window.sessionStorage.getItem(RELOAD_GUARD_KEY) === currentBuildId) {
      window.sessionStorage.removeItem(RELOAD_GUARD_KEY)
    }
  } catch {
    // Ignore storage errors in restricted browsers.
  }
}

export const triggerReloadForBuild = (remoteBuildId: string): boolean => {
  try {
    const guardBuildId = window.sessionStorage.getItem(RELOAD_GUARD_KEY)

    if (shouldSkipReloadForGuard(guardBuildId, remoteBuildId)) {
      return false
    }

    window.sessionStorage.setItem(RELOAD_GUARD_KEY, remoteBuildId)
  } catch {
    // Proceed with reload even when sessionStorage is unavailable.
  }

  window.location.reload()

  return true
}

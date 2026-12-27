export const RELOAD_GUARD_KEY = "razzia_reloaded_build_id"

export const MIN_CHECK_INTERVAL_MS = 10_000

export const POLL_INTERVAL_MS = 60_000

export const isSafeToAutoReload = (pathname: string): boolean => {
  if (pathname === "/party" || pathname.startsWith("/party/")) {
    return false
  }

  if (pathname === "/manager/quizz" || pathname.startsWith("/manager/quizz/")) {
    return false
  }

  if (
    pathname === "/manager/sandbox" ||
    pathname.startsWith("/manager/sandbox/")
  ) {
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

export const triggerReloadForBuild = (
  remoteBuildId: string,
  force = false,
): boolean => {
  if (force) {
    try {
      window.sessionStorage.setItem(RELOAD_GUARD_KEY, remoteBuildId)
    } catch {
      // Manual refresh bypasses storage guard even in restricted browsers.
    }

    window.location.reload()

    return true
  }

  try {
    const guardBuildId = window.sessionStorage.getItem(RELOAD_GUARD_KEY)

    if (shouldSkipReloadForGuard(guardBuildId, remoteBuildId)) {
      return false
    }

    window.sessionStorage.setItem(RELOAD_GUARD_KEY, remoteBuildId)
  } catch {
    // Do not auto-reload when sessionStorage throws; fall back to manual banner.
    return false
  }

  window.location.reload()

  return true
}

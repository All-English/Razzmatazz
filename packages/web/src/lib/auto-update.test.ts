import { afterEach, describe, expect, it, vi } from "vitest"
import {
  clearReloadGuardIfCurrent,
  fetchRemoteBuildId,
  hasNewBuild,
  isSafeToAutoReload,
  parseRemoteBuildId,
  RELOAD_GUARD_KEY,
  shouldSkipReloadForGuard,
  triggerReloadForBuild,
} from "./auto-update"

describe("isSafeToAutoReload", () => {
  it("allows idle and launcher routes", () => {
    expect(isSafeToAutoReload("/")).toBe(true)
    expect(isSafeToAutoReload("/manager")).toBe(true)
    expect(isSafeToAutoReload("/manager/config")).toBe(true)
  })

  it("blocks active party, quiz editor, and sandbox routes", () => {
    expect(isSafeToAutoReload("/party")).toBe(false)
    expect(isSafeToAutoReload("/party/room1")).toBe(false)
    expect(isSafeToAutoReload("/party/manager/room1")).toBe(false)
    expect(isSafeToAutoReload("/manager/quizz")).toBe(false)
    expect(isSafeToAutoReload("/manager/quizz/")).toBe(false)
    expect(isSafeToAutoReload("/manager/quizz/abc123")).toBe(false)
    expect(isSafeToAutoReload("/manager/sandbox")).toBe(false)
    expect(isSafeToAutoReload("/manager/sandbox/")).toBe(false)
    expect(isSafeToAutoReload("/manager/sandbox/test")).toBe(false)
  })
})

describe("parseRemoteBuildId", () => {
  it("returns trimmed buildId for valid payloads", () => {
    expect(parseRemoteBuildId({ buildId: "1.1.0-abc-1234" })).toBe(
      "1.1.0-abc-1234",
    )
    expect(parseRemoteBuildId({ buildId: "  1.1.0-xyz  " })).toBe("1.1.0-xyz")
  })

  it("returns null for invalid payloads", () => {
    expect(parseRemoteBuildId({ buildId: "" })).toBeNull()
    expect(parseRemoteBuildId({ buildId: "   " })).toBeNull()
    expect(parseRemoteBuildId({ version: "1.1.0" })).toBeNull()
    expect(parseRemoteBuildId({ buildId: 123 })).toBeNull()
    expect(parseRemoteBuildId("1.1.0-abc")).toBeNull()
    expect(parseRemoteBuildId(null)).toBeNull()
  })
})

describe("hasNewBuild", () => {
  it("detects when remote build differs from current build", () => {
    expect(hasNewBuild("build-a", "build-b")).toBe(true)
    expect(hasNewBuild("build-a", "build-a")).toBe(false)
    expect(hasNewBuild("build-a", null)).toBe(false)
    expect(hasNewBuild("", "build-b")).toBe(false)
  })
})

describe("shouldSkipReloadForGuard", () => {
  it("skips reload only when guard matches remote buildId", () => {
    expect(shouldSkipReloadForGuard("build-b", "build-b")).toBe(true)
    expect(shouldSkipReloadForGuard("build-a", "build-b")).toBe(false)
    expect(shouldSkipReloadForGuard(null, "build-b")).toBe(false)
  })
})

describe("fetchRemoteBuildId", () => {
  it("returns parsed buildId on 200 valid JSON", async () => {
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ buildId: "1.1.0-new", version: "1.1.0" }),
    } as Response)

    const result = await fetchRemoteBuildId(mockFetch)

    expect(result).toBe("1.1.0-new")
    expect(mockFetch).toHaveBeenCalledTimes(1)
  })

  it("returns null on invalid JSON, HTTP error, or network rejection", async () => {
    const invalidJsonFetch = vi.fn<typeof fetch>().mockResolvedValue({
      ok: true,
      json: () => Promise.reject(new Error("Invalid JSON")),
    } as unknown as Response)
    const serverErrorFetch = vi.fn<typeof fetch>().mockResolvedValue({
      ok: false,
      status: 500,
    } as Response)
    const networkErrorFetch = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new Error("Offline"))

    expect(await fetchRemoteBuildId(invalidJsonFetch)).toBeNull()
    expect(await fetchRemoteBuildId(serverErrorFetch)).toBeNull()
    expect(await fetchRemoteBuildId(networkErrorFetch)).toBeNull()
  })
})

describe("triggerReloadForBuild", () => {
  const originalWindow: (Window & typeof globalThis) | undefined =
    typeof window === "undefined" ? undefined : window

  afterEach(() => {
    vi.restoreAllMocks()

    if (originalWindow === undefined) {
      // @ts-expect-error restore undefined window in node test environment
      delete globalThis.window
    } else {
      globalThis.window = originalWindow
    }
  })

  const mockBrowserWindow = (storageImpl: {
    getItem: (key: string) => string | null
    setItem: (key: string, value: string) => void
    removeItem?: (key: string) => void
  }) => {
    const reload = vi.fn()
    globalThis.window = {
      sessionStorage: storageImpl,
      location: { reload },
    } as unknown as Window & typeof globalThis

    return { reload }
  }

  it("reloads and stores the guard on a new build", () => {
    const store = new Map<string, string>()
    const { reload } = mockBrowserWindow({
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => {
        store.set(k, v)
      },
    })

    expect(triggerReloadForBuild("build-2")).toBe(true)
    expect(store.get(RELOAD_GUARD_KEY)).toBe("build-2")
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it("skips auto-reload when the reload guard matches", () => {
    const store = new Map<string, string>([[RELOAD_GUARD_KEY, "build-2"]])
    const { reload } = mockBrowserWindow({
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => {
        store.set(k, v)
      },
    })

    expect(triggerReloadForBuild("build-2")).toBe(false)
    expect(reload).not.toHaveBeenCalled()
  })

  it("returns false without reloading when sessionStorage throws during auto-reload", () => {
    const { reload } = mockBrowserWindow({
      getItem: () => {
        throw new Error("SecurityError")
      },
      setItem: () => {
        throw new Error("SecurityError")
      },
    })

    expect(triggerReloadForBuild("build-2")).toBe(false)
    expect(reload).not.toHaveBeenCalled()
  })

  it("returns false without reloading when sessionStorage.setItem throws during auto-reload", () => {
    const { reload } = mockBrowserWindow({
      getItem: () => null,
      setItem: () => {
        throw new Error("QuotaExceededError")
      },
    })

    expect(triggerReloadForBuild("build-2")).toBe(false)
    expect(reload).not.toHaveBeenCalled()
  })

  it("always reloads when force=true even if guard matches or sessionStorage throws", () => {
    const store = new Map<string, string>([[RELOAD_GUARD_KEY, "build-2"]])
    const { reload: reloadGuarded } = mockBrowserWindow({
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => {
        store.set(k, v)
      },
    })

    expect(triggerReloadForBuild("build-2", true)).toBe(true)
    expect(reloadGuarded).toHaveBeenCalledTimes(1)

    const { reload: reloadThrowing } = mockBrowserWindow({
      getItem: () => {
        throw new Error("SecurityError")
      },
      setItem: () => {
        throw new Error("SecurityError")
      },
    })

    expect(triggerReloadForBuild("build-2", true)).toBe(true)
    expect(reloadThrowing).toHaveBeenCalledTimes(1)
  })

  it("clears the reload guard when it matches the current build", () => {
    const store = new Map<string, string>([[RELOAD_GUARD_KEY, "build-2"]])
    mockBrowserWindow({
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => {
        store.set(k, v)
      },
      removeItem: (k) => {
        store.delete(k)
      },
    })

    clearReloadGuardIfCurrent("build-1")
    expect(store.get(RELOAD_GUARD_KEY)).toBe("build-2")

    clearReloadGuardIfCurrent("build-2")
    expect(store.has(RELOAD_GUARD_KEY)).toBe(false)
  })
})

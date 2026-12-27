import { afterEach, describe, expect, it, vi } from "vitest"
import {
  safeLocalStorageGet,
  safeLocalStorageRemove,
  safeLocalStorageSet,
} from "./storage"

describe("safeLocalStorage helpers", () => {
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

  it("returns safe defaults when window is unavailable", () => {
    // @ts-expect-error simulate SSR/Node environment without window
    delete globalThis.window

    expect(safeLocalStorageGet("k")).toBeNull()
    expect(safeLocalStorageSet("k", "v")).toBe(false)
    expect(safeLocalStorageRemove("k")).toBe(false)
  })

  it("reads, writes, and removes keys normally", () => {
    const map = new Map<string, string>()

    globalThis.window = {
      localStorage: {
        getItem: (key: string) => map.get(key) ?? null,
        setItem: (key: string, value: string) => {
          map.set(key, value)
        },
        removeItem: (key: string) => {
          map.delete(key)
        },
      },
    } as unknown as Window & typeof globalThis

    expect(safeLocalStorageSet("token", "abc")).toBe(true)
    expect(safeLocalStorageGet("token")).toBe("abc")
    expect(safeLocalStorageRemove("token")).toBe(true)
    expect(safeLocalStorageGet("token")).toBeNull()
  })

  it("swallows storage errors gracefully", () => {
    globalThis.window = {
      localStorage: {
        getItem: () => {
          throw new Error("SecurityError")
        },
        setItem: () => {
          throw new Error("QuotaExceededError")
        },
        removeItem: () => {
          throw new Error("SecurityError")
        },
      },
    } as unknown as Window & typeof globalThis

    expect(safeLocalStorageGet("token")).toBeNull()
    expect(safeLocalStorageSet("token", "abc")).toBe(false)
    expect(safeLocalStorageRemove("token")).toBe(false)
  })
})

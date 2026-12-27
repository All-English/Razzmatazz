import { describe, expect, it } from "vitest"
import {
  clearSharedSyncCredentials,
  readSharedSyncCredentials,
  shouldUseCookieDomain,
  writeSharedSyncCredentials,
  type CookieIO,
  type StorageLike,
} from "@razzia/web/features/auth/shared-sync-cookie"

const createMemoryStorage = (initial?: Record<string, string>): StorageLike => {
  const map = new Map<string, string>(Object.entries(initial ?? {}))

  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value)
    },
    removeItem: (key) => {
      map.delete(key)
    },
  }
}

const createMemoryCookieIO = (
  initial = "",
): CookieIO & { writes: string[] } => {
  let current = initial
  const writes: string[] = []

  return {
    writes,
    getCookieString: () => current,
    setCookieString: (cookie) => {
      writes.push(cookie)
      const [pair, ...attrs] = cookie.split(";").map((part) => part.trim())
      const eqIndex = pair.indexOf("=")
      const name = pair.slice(0, eqIndex)
      const value = pair.slice(eqIndex + 1)
      const isExpired = attrs.some((attr) => attr.toLowerCase() === "max-age=0")

      const existing = current
        .split(";")
        .map((part) => part.trim())
        .filter((part) => part.length > 0 && !part.startsWith(`${name}=`))

      if (!isExpired) {
        existing.push(`${name}=${value}`)
      }

      current = existing.join("; ")
    },
  }
}

describe("shared-sync-cookie", () => {
  it("matches cookie domain only for exact host or subdomain suffix", () => {
    expect(shouldUseCookieDomain("example.com", "example.com")).toBe(true)
    expect(shouldUseCookieDomain("example.com", "quiz.example.com")).toBe(true)
    expect(shouldUseCookieDomain(".example.com", "a.b.example.com")).toBe(true)
    expect(shouldUseCookieDomain("example.com", "evil-example.com")).toBe(false)
    expect(shouldUseCookieDomain("example.com", "localhost")).toBe(false)
    expect(shouldUseCookieDomain("", "quiz.example.com")).toBe(false)
  })

  it("reads cookie first and reconciles it into localStorage", () => {
    const cookieName = "razzmatazz_sync"
    const cookiePayload = JSON.stringify({
      sCode: "COOKIE-CODE",
      sPin: "1234",
      siblingKey: "keep-me",
    })
    const cookieIO = createMemoryCookieIO(
      `${cookieName}=${encodeURIComponent(cookiePayload)}`,
    )
    const storage = createMemoryStorage({
      [cookieName]: JSON.stringify({ sCode: "OLD-CODE" }),
    })

    const creds = readSharedSyncCredentials(cookieName, storage, cookieIO)

    expect(creds).toEqual({ syncCode: "COOKIE-CODE", pin: "1234" })
    expect(JSON.parse(storage.getItem(cookieName) ?? "{}")).toEqual({
      sCode: "COOKIE-CODE",
      sPin: "1234",
      siblingKey: "keep-me",
    })
  })

  it("falls back to localStorage when cookie is absent or lacks sCode", () => {
    const cookieName = "razzmatazz_sync"
    const cookieIO = createMemoryCookieIO(
      `${cookieName}=${encodeURIComponent(JSON.stringify({ theme: "dark" }))}`,
    )
    const storage = createMemoryStorage({
      [cookieName]: JSON.stringify({ sCode: "LOCAL-CODE" }),
    })

    expect(readSharedSyncCredentials(cookieName, storage, cookieIO)).toEqual({
      syncCode: "LOCAL-CODE",
    })
  })

  it("preserves sibling keys and sets domain/Secure attributes appropriately", () => {
    const cookieName = "razzmatazz_sync"
    const existingCookie = JSON.stringify({
      sCode: "OLD",
      sPin: "9999",
      companionFlag: true,
      nested: { a: 1 },
    })
    const cookieIO = createMemoryCookieIO(
      `${cookieName}=${encodeURIComponent(existingCookie)}`,
    )
    const storage = createMemoryStorage({
      [cookieName]: JSON.stringify({ localOnly: "yes" }),
    })

    writeSharedSyncCredentials({
      syncCode: "NEW-CODE",
      pin: "",
      cookieName,
      cookieDomain: ".example.com",
      hostname: "quiz.example.com",
      isHttps: true,
      storage,
      cookieIO,
    })

    expect(cookieIO.writes).toHaveLength(2)
    expect(cookieIO.writes[0]).toContain("max-age=0")
    expect(cookieIO.writes[0]).not.toContain("domain=")
    expect(cookieIO.writes[1]).toContain("path=/")
    expect(cookieIO.writes[1]).toContain("SameSite=Lax")
    expect(cookieIO.writes[1]).toContain("max-age=31536000")
    expect(cookieIO.writes[1]).toContain("domain=example.com")
    expect(cookieIO.writes[1]).toContain("Secure")

    const stored = JSON.parse(storage.getItem(cookieName) ?? "{}") as Record<
      string,
      unknown
    >

    expect(stored).toEqual({
      localOnly: "yes",
      companionFlag: true,
      nested: { a: 1 },
      sCode: "NEW-CODE",
    })
    expect("sPin" in stored).toBe(false)
  })

  it("omits domain when hostname does not match and omits Secure on HTTP", () => {
    const cookieName = "razzmatazz_sync"
    const cookieIO = createMemoryCookieIO()
    const storage = createMemoryStorage()

    writeSharedSyncCredentials({
      syncCode: "DEV-CODE",
      pin: "4321",
      cookieName,
      cookieDomain: "example.com",
      hostname: "localhost",
      isHttps: false,
      storage,
      cookieIO,
    })

    expect(cookieIO.writes).toHaveLength(1)
    expect(cookieIO.writes[0]).not.toContain("domain=")
    expect(cookieIO.writes[0]).not.toContain("Secure")
    expect(readSharedSyncCredentials(cookieName, storage, cookieIO)).toEqual({
      syncCode: "DEV-CODE",
      pin: "4321",
    })
  })

  it("clears both host-only and matching-domain cookies plus localStorage", () => {
    const cookieName = "razzmatazz_sync"
    const cookieIO = createMemoryCookieIO(
      `${cookieName}=${encodeURIComponent(JSON.stringify({ sCode: "ABC" }))}`,
    )
    const storage = createMemoryStorage({
      [cookieName]: JSON.stringify({ sCode: "ABC" }),
    })

    clearSharedSyncCredentials({
      cookieName,
      cookieDomain: "example.com",
      hostname: "quiz.example.com",
      isHttps: true,
      storage,
      cookieIO,
    })

    expect(cookieIO.writes).toHaveLength(2)
    expect(cookieIO.writes[0]).toContain("max-age=0")
    expect(cookieIO.writes[0]).not.toContain("domain=")
    expect(cookieIO.writes[1]).toContain("max-age=0")
    expect(cookieIO.writes[1]).toContain("domain=example.com")
    expect(storage.getItem(cookieName)).toBeNull()
    expect(readSharedSyncCredentials(cookieName, storage, cookieIO)).toBeNull()
  })

  it("iterates duplicate same-named cookies until valid credentials parse", () => {
    const cookieName = "razzmatazz_sync"
    const validPayload = JSON.stringify({ sCode: "VALID-DOMAIN", sPin: "4567" })
    const cookieIO = createMemoryCookieIO(
      [
        `${cookieName}=corrupt-json`,
        `${cookieName}=${encodeURIComponent(JSON.stringify({ theme: "dark" }))}`,
        `${cookieName}=${encodeURIComponent(validPayload)}`,
      ].join("; "),
    )
    const storage = createMemoryStorage()

    expect(readSharedSyncCredentials(cookieName, storage, cookieIO)).toEqual({
      syncCode: "VALID-DOMAIN",
      pin: "4567",
    })
  })

  it("does not resurrect localStorage credentials after cross-subdomain sign-out", () => {
    const cookieName = "razzmatazz_sync"
    const cookieIO = createMemoryCookieIO("")
    const storage = createMemoryStorage({
      [cookieName]: JSON.stringify({ sCode: "STALE-LOCAL", sPin: "1111" }),
    })

    const result = readSharedSyncCredentials(cookieName, storage, {
      cookieIO,
      cookieDomain: "example.com",
      hostname: "quiz.example.com",
    })

    expect(result).toBeNull()
    expect(storage.getItem(cookieName)).toBeNull()
  })
})

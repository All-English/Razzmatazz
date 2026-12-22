export interface SharedSyncCredentials {
  syncCode: string
  pin?: string
}

export interface StorageLike {
  getItem: (_key: string) => string | null
  setItem: (_key: string, _value: string) => void
  removeItem: (_key: string) => void
}

export interface CookieIO {
  getCookieString: () => string
  setCookieString: (_cookie: string) => void
}

export interface WriteSharedSyncOptions {
  syncCode: string
  pin?: string
  cookieName: string
  cookieDomain?: string
  hostname?: string
  isHttps?: boolean
  storage?: StorageLike | null
  cookieIO?: CookieIO | null
}

export interface ClearSharedSyncOptions {
  cookieName: string
  cookieDomain?: string
  hostname?: string
  isHttps?: boolean
  storage?: StorageLike | null
  cookieIO?: CookieIO | null
}

const MAX_AGE_ONE_YEAR_SEC = 31536000

const getDefaultStorage = (): StorageLike | null => {
  if (typeof window === "undefined") {
    return null
  }

  try {
    return window.localStorage
  } catch {
    return null
  }
}

const getDefaultCookieIO = (): CookieIO | null => {
  if (typeof document === "undefined") {
    return null
  }

  return {
    getCookieString: () => document.cookie,
    setCookieString: (cookie) => {
      document.cookie = cookie
    },
  }
}

export const normalizeCookieDomain = (cookieDomain: string): string =>
  cookieDomain.trim().replace(/^\./u, "").toLowerCase()

export const shouldUseCookieDomain = (
  cookieDomain: string,
  hostname: string,
): boolean => {
  const domain = normalizeCookieDomain(cookieDomain)
  const host = hostname.trim().toLowerCase()

  if (!domain || !host) {
    return false
  }

  return host === domain || host.endsWith(`.${domain}`)
}

const parseJsonObject = (
  raw: string | null,
): Record<string, unknown> | null => {
  if (!raw) {
    return null
  }

  try {
    const parsed: unknown = JSON.parse(raw)

    if (
      typeof parsed === "object" &&
      parsed !== null &&
      !Array.isArray(parsed)
    ) {
      return { ...(parsed as Record<string, unknown>) }
    }

    return null
  } catch {
    return null
  }
}

const readCookieRawValue = (
  cookieString: string,
  cookieName: string,
): string | null => {
  if (!cookieString || !cookieName) {
    return null
  }

  const entries = cookieString.split(";")

  for (const entry of entries) {
    const trimmed = entry.trim()
    const eqIndex = trimmed.indexOf("=")

    if (eqIndex <= 0) {
      continue
    }

    const name = trimmed.slice(0, eqIndex)

    if (name === cookieName) {
      return trimmed.slice(eqIndex + 1)
    }
  }

  return null
}

const readCookieObject = (
  cookieName: string,
  cookieIO: CookieIO | null,
): Record<string, unknown> | null => {
  if (!cookieIO) {
    return null
  }

  const rawValue = readCookieRawValue(cookieIO.getCookieString(), cookieName)

  if (!rawValue) {
    return null
  }

  try {
    const decoded = decodeURIComponent(rawValue)
    const parsedDecoded = parseJsonObject(decoded)

    if (parsedDecoded) {
      return parsedDecoded
    }
  } catch {
    // Fall back to parsing raw cookie value directly
  }

  return parseJsonObject(rawValue)
}

const readStorageObject = (
  cookieName: string,
  storage: StorageLike | null,
): Record<string, unknown> | null => {
  if (!storage) {
    return null
  }

  try {
    return parseJsonObject(storage.getItem(cookieName))
  } catch {
    return null
  }
}

const safeSetStorageItem = (
  storage: StorageLike | null,
  key: string,
  value: string,
): void => {
  if (!storage) {
    return
  }

  try {
    storage.setItem(key, value)
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
}

const safeRemoveStorageItem = (
  storage: StorageLike | null,
  key: string,
): void => {
  if (!storage) {
    return
  }

  try {
    storage.removeItem(key)
  } catch {
    // Ignore storage restrictions
  }
}

const extractCredentials = (
  obj: Record<string, unknown> | null,
): SharedSyncCredentials | null => {
  if (!obj) {
    return null
  }

  const rawCode = obj.sCode

  if (typeof rawCode !== "string") {
    return null
  }

  const syncCode = rawCode.trim()

  if (!syncCode) {
    return null
  }

  const rawPin = obj.sPin
  const pin =
    typeof rawPin === "string" && rawPin.trim().length > 0
      ? rawPin.trim()
      : undefined

  return pin ? { syncCode, pin } : { syncCode }
}

export const readSharedSyncCredentials = (
  cookieName: string,
  storage: StorageLike | null = getDefaultStorage(),
  cookieIO: CookieIO | null = getDefaultCookieIO(),
): SharedSyncCredentials | null => {
  const cookieObj = readCookieObject(cookieName, cookieIO)
  const cookieCreds = extractCredentials(cookieObj)

  if (cookieCreds && cookieObj) {
    const serialized = JSON.stringify(cookieObj)

    try {
      if (storage && storage.getItem(cookieName) !== serialized) {
        storage.setItem(cookieName, serialized)
      }
    } catch {
      // Ignore storage restrictions
    }

    return cookieCreds
  }

  const storageObj = readStorageObject(cookieName, storage)

  return extractCredentials(storageObj)
}

export const writeSharedSyncCredentials = ({
  syncCode,
  pin,
  cookieName,
  cookieDomain = "",
  hostname = typeof window !== "undefined" ? window.location.hostname : "",
  isHttps = typeof window !== "undefined"
    ? window.location.protocol === "https:"
    : false,
  storage = getDefaultStorage(),
  cookieIO = getDefaultCookieIO(),
}: WriteSharedSyncOptions): void => {
  const storageObj = readStorageObject(cookieName, storage) ?? {}
  const cookieObj = readCookieObject(cookieName, cookieIO) ?? {}
  const nextPayload: Record<string, unknown> = {
    ...storageObj,
    ...cookieObj,
    sCode: syncCode.trim(),
  }

  const cleanPin = pin?.trim() ?? ""

  if (cleanPin.length > 0) {
    nextPayload.sPin = cleanPin
  } else {
    delete nextPayload.sPin
  }

  const serialized = JSON.stringify(nextPayload)

  if (cookieIO) {
    const parts = [
      `${cookieName}=${encodeURIComponent(serialized)}`,
      "path=/",
      "SameSite=Lax",
      `max-age=${MAX_AGE_ONE_YEAR_SEC}`,
    ]

    if (shouldUseCookieDomain(cookieDomain, hostname)) {
      parts.push(`domain=${normalizeCookieDomain(cookieDomain)}`)
    }

    if (isHttps) {
      parts.push("Secure")
    }

    cookieIO.setCookieString(parts.join("; "))
  }

  safeSetStorageItem(storage, cookieName, serialized)
}

export const clearSharedSyncCredentials = ({
  cookieName,
  cookieDomain = "",
  hostname = typeof window !== "undefined" ? window.location.hostname : "",
  isHttps = typeof window !== "undefined"
    ? window.location.protocol === "https:"
    : false,
  storage = getDefaultStorage(),
  cookieIO = getDefaultCookieIO(),
}: ClearSharedSyncOptions): void => {
  if (cookieIO) {
    const baseParts = [`${cookieName}=`, "path=/", "SameSite=Lax", "max-age=0"]

    if (isHttps) {
      baseParts.push("Secure")
    }

    cookieIO.setCookieString(baseParts.join("; "))

    if (shouldUseCookieDomain(cookieDomain, hostname)) {
      cookieIO.setCookieString(
        [...baseParts, `domain=${normalizeCookieDomain(cookieDomain)}`].join(
          "; ",
        ),
      )
    }
  }

  safeRemoveStorageItem(storage, cookieName)
}

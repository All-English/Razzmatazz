export const GAME_PIN_STORAGE_KEY = "game_pin"

export const RECONNECT_TOKEN_STORAGE_KEY = "game_reconnect_token"

export const CLIENT_ID_STORAGE_KEY = "client_id"

export const safeLocalStorageGet = (key: string): string | null => {
  if (typeof window === "undefined") {
    return null
  }

  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

export const safeLocalStorageSet = (key: string, value: string): boolean => {
  if (typeof window === "undefined") {
    return false
  }

  try {
    window.localStorage.setItem(key, value)

    return true
  } catch {
    return false
  }
}

export const safeLocalStorageRemove = (key: string): boolean => {
  if (typeof window === "undefined") {
    return false
  }

  try {
    window.localStorage.removeItem(key)

    return true
  } catch {
    return false
  }
}

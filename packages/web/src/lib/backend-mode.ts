import { ConvexReactClient } from "convex/react"

const readTrimmedEnv = (
  value: string | undefined,
  fallback: string,
): string => {
  const trimmed = value?.trim() ?? ""

  return trimmed.length > 0 ? trimmed : fallback
}

export const CONVEX_URL = readTrimmedEnv(import.meta.env.VITE_CONVEX_URL, "")
export const IS_CONVEX_MODE = CONVEX_URL.length > 0
export const SOCKET_URL = readTrimmedEnv(import.meta.env.VITE_SOCKET_URL, "/")
export const SYNC_COOKIE_NAME = readTrimmedEnv(
  import.meta.env.VITE_SYNC_COOKIE_NAME,
  "razzmatazz_sync",
)
export const SYNC_COOKIE_DOMAIN = readTrimmedEnv(
  import.meta.env.VITE_SYNC_COOKIE_DOMAIN,
  "",
)

let convexClient: ConvexReactClient | null = null

export const getConvexClient = (): ConvexReactClient => {
  if (!IS_CONVEX_MODE) {
    throw new Error("Convex client requested while VITE_CONVEX_URL is not set.")
  }

  if (!convexClient) {
    convexClient = new ConvexReactClient(CONVEX_URL)
  }

  return convexClient
}

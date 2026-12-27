export const isLoopbackHostname = (hostname: string): boolean => {
  const lower = hostname.toLowerCase()

  return (
    lower === "localhost" ||
    lower === "127.0.0.1" ||
    lower === "[::1]" ||
    lower === "::1"
  )
}

export interface ResolveJoinOriginInput {
  windowOrigin: string
  publicJoinUrl?: string
  lanIp?: string
}

export interface ResolvedJoinOrigin {
  joinOrigin: string
  isLocalhost: boolean
}

export const resolveJoinOrigin = ({
  windowOrigin,
  publicJoinUrl,
  lanIp,
}: ResolveJoinOriginInput): ResolvedJoinOrigin => {
  if (!windowOrigin) {
    return { joinOrigin: "", isLocalhost: false }
  }

  let parsedWindow: URL | null = null

  try {
    parsedWindow = new URL(windowOrigin)
  } catch {
    return { joinOrigin: windowOrigin, isLocalhost: false }
  }

  if (!isLoopbackHostname(parsedWindow.hostname)) {
    return { joinOrigin: windowOrigin, isLocalhost: false }
  }

  if (publicJoinUrl) {
    try {
      const parsedPublic = new URL(publicJoinUrl)

      if (
        parsedPublic.protocol === "http:" ||
        parsedPublic.protocol === "https:"
      ) {
        return {
          joinOrigin: parsedPublic.origin,
          isLocalhost: isLoopbackHostname(parsedPublic.hostname),
        }
      }
    } catch {
      // Ignore invalid publicJoinUrl and fall through to lanIp
    }
  }

  const trimmedLanIp = lanIp?.trim()

  if (trimmedLanIp && !isLoopbackHostname(trimmedLanIp)) {
    const portSuffix = parsedWindow.port ? `:${parsedWindow.port}` : ""
    const host =
      trimmedLanIp.includes(":") && !trimmedLanIp.startsWith("[")
        ? `[${trimmedLanIp}]`
        : trimmedLanIp

    return {
      joinOrigin: `${parsedWindow.protocol}//${host}${portSuffix}`,
      isLocalhost: false,
    }
  }

  return { joinOrigin: windowOrigin, isLocalhost: true }
}

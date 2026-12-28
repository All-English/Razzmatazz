import type { JoinUrlInfo } from "@razzia/common/types/game"
import fs from "fs"
import os from "os"

const VIRTUAL_INTERFACE_PREFIXES = [
  "docker",
  "br-",
  "veth",
  "virbr",
  "utun",
  "tun",
  "tap",
  "lo",
  "vmnet",
  "awdl",
  "llw",
  "bridge",
]

const isLoopbackHost = (host: string): boolean => {
  const lower = host.toLowerCase()

  return (
    lower === "localhost" ||
    lower === "127.0.0.1" ||
    lower === "::1" ||
    lower === "[::1]"
  )
}

const isVirtualInterface = (name: string): boolean => {
  const lower = name.toLowerCase()

  return VIRTUAL_INTERFACE_PREFIXES.some((prefix) => lower.startsWith(prefix))
}

const isPrivate172Range = (address: string): boolean => {
  const parts = address.split(".")

  if (parts.length !== 4 || parts[0] !== "172") {
    return false
  }

  const secondOctet = Number(parts[1])

  return Number.isInteger(secondOctet) && secondOctet >= 16 && secondOctet <= 31
}

const getAddressPriority = (
  address: string,
  virtualInterface: boolean,
): number => {
  const base = virtualInterface ? 10 : 0

  if (address.startsWith("192.168.")) {
    return base + 1
  }

  if (address.startsWith("10.")) {
    return base + 2
  }

  if (isPrivate172Range(address)) {
    return base + 3
  }

  return base + 4
}

export const normalizePublicJoinUrl = (
  raw: string | undefined,
): string | undefined => {
  const trimmed = raw?.trim()

  if (!trimmed) {
    return undefined
  }

  try {
    const parsed = new URL(trimmed)

    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return undefined
    }

    return parsed.origin
  } catch {
    return undefined
  }
}

export const normalizeLanIp = (
  raw: string | undefined,
): string | undefined => {
  const trimmed = raw?.trim()

  if (!trimmed || /\s/.test(trimmed) || isLoopbackHost(trimmed)) {
    return undefined
  }

  return trimmed
}

export const detectLanIpv4 = (
  interfaces: NodeJS.Dict<os.NetworkInterfaceInfo[]>,
  isDockerContainer = false,
): string | undefined => {
  let bestAddress: string | undefined = undefined
  let bestPriority = Number.POSITIVE_INFINITY

  for (const [name, entries] of Object.entries(interfaces)) {
    if (!entries) {
      continue
    }

    const virtualInterface = isVirtualInterface(name)

    for (const info of entries) {
      const isIpv4 = info.family === "IPv4"

      if (!isIpv4 || info.internal) {
        continue
      }

      const { address } = info

      if (
        !address ||
        address.startsWith("127.") ||
        address.startsWith("169.254.")
      ) {
        continue
      }

      // Skip Docker bridge 172.16.0.0/12 addresses when running inside a container
      if (isDockerContainer && isPrivate172Range(address)) {
        continue
      }

      const priority = getAddressPriority(address, virtualInterface)

      if (priority < bestPriority) {
        bestPriority = priority
        bestAddress = address
      }
    }
  }

  return bestAddress
}

const IS_DOCKER_CONTAINER = fs.existsSync("/.dockerenv")
const LAN_IP_CACHE_TTL_MS = 30_000

let cachedLanIp: { value: string | undefined; expiresAt: number } | null = null

export const getServerJoinUrlInfo = (
  env: NodeJS.ProcessEnv = process.env,
): JoinUrlInfo => {
  const publicJoinUrl = normalizePublicJoinUrl(env.PUBLIC_JOIN_URL)
  const explicitLanIp = normalizeLanIp(env.LAN_IP)
  let lanIp = explicitLanIp

  if (!lanIp) {
    if (env === process.env) {
      const now = Date.now()

      if (cachedLanIp && now < cachedLanIp.expiresAt) {
        lanIp = cachedLanIp.value
      } else {
        lanIp = detectLanIpv4(os.networkInterfaces(), IS_DOCKER_CONTAINER)
        cachedLanIp = { value: lanIp, expiresAt: now + LAN_IP_CACHE_TTL_MS }
      }
    } else {
      lanIp = detectLanIpv4(os.networkInterfaces(), IS_DOCKER_CONTAINER)
    }
  }

  return {
    ...(publicJoinUrl ? { publicJoinUrl } : {}),
    ...(lanIp ? { lanIp } : {}),
  }
}

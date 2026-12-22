const LOCAL_ORIGIN_PATTERN = /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/i

const stripTrailingSlashes = (value: string): string =>
  value.trim().replace(/\/+$/u, "")

const escapeRegExp = (value: string): string =>
  value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")

const wildcardPatternToRegExp = (pattern: string): RegExp => {
  const escaped = escapeRegExp(pattern).replace(/\\\*/gu, "[^/?#:@]+")

  return new RegExp(`^${escaped}$`, "i")
}

export const parseAllowedOrigins = (raw?: string): string[] => {
  if (!raw) {
    return []
  }

  return raw
    .split(",")
    .map(stripTrailingSlashes)
    .filter((entry) => entry.length > 0)
}

export const isOriginAllowed = (
  origin: string | undefined,
  allowedPatterns: string[],
): boolean => {
  if (!origin) {
    return true
  }

  const normalizedOrigin = stripTrailingSlashes(origin)

  if (!normalizedOrigin) {
    return true
  }

  if (LOCAL_ORIGIN_PATTERN.test(normalizedOrigin)) {
    return true
  }

  const lowerOrigin = normalizedOrigin.toLowerCase()

  return allowedPatterns.some((rawPattern) => {
    const pattern = stripTrailingSlashes(rawPattern)

    if (!pattern) {
      return false
    }

    if (!pattern.includes("*")) {
      return lowerOrigin === pattern.toLowerCase()
    }

    return wildcardPatternToRegExp(pattern).test(normalizedOrigin)
  })
}

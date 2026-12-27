import { EVENTS } from "@razzia/common/constants"
import type { Socket } from "@razzia/common/types/game/socket"
import type Game from "@razzia/socket/services/game"
import Registry from "@razzia/socket/services/registry"
import crypto from "crypto"
import { customAlphabet } from "nanoid"

const generateLowercaseShortId = customAlphabet(
  "0123456789abcdefghijklmnopqrstuvwxyz",
  8,
)

export const withGame = (
  gameId: string | undefined,
  socket: Socket,
  callback: (_game: Game) => void | Promise<void>,
): void => {
  if (!gameId) {
    socket.emit(EVENTS.GAME.RESET, "errors:game.notFound")

    return
  }

  const registry = Registry.getInstance()
  const game = registry.getGameById(gameId)

  if (!game) {
    socket.emit(EVENTS.GAME.RESET, "errors:game.notFound")

    return
  }

  void callback(game)
}

export const createInviteCode = (length = 4): string => {
  if (length <= 0) {
    return ""
  }

  if (length === 4) {
    return crypto.randomInt(0, 10_000).toString().padStart(4, "0")
  }

  if (length <= 9) {
    return crypto
      .randomInt(0, 10 ** length)
      .toString()
      .padStart(length, "0")
  }

  let result = ""

  for (let i = 0; i < length; i += 1) {
    result += crypto.randomInt(0, 10).toString()
  }

  return result
}

export const normalizeFilename = (subject: string): string => {
  const slug = subject
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/gu, "")
    .toLowerCase()
    .trim()
    .replace(/\s+/gu, "-")
    .replace(/[^a-z0-9-]/gu, "")
    .slice(0, 10)
    .replace(/^-+/gu, "")

  const prefix = slug.length > 0 ? slug : "quiz"
  const shortId = generateLowercaseShortId()

  return `${prefix}-${shortId}`
}

const MAX_POINTS = 1000

export const orderToPoint = (index: number, totalPlayers: number): number => {
  if (totalPlayers <= 1) {
    return MAX_POINTS
  }

  return Math.round(
    MAX_POINTS - (index / (totalPlayers - 1)) * (MAX_POINTS / 2),
  )
}

export const timeToPoint = (startTime: number, seconds: number): number => {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return 0
  }

  let points = MAX_POINTS

  const actualTime = Date.now()
  const timePassedSeconds = Math.max(0, (actualTime - startTime) / 1000)

  points -= (MAX_POINTS / seconds) * timePassedSeconds
  points = Math.min(MAX_POINTS, Math.max(0, points))

  return points
}

export const extractValidClientId = (auth: unknown): string | null => {
  if (!auth || typeof auth !== "object" || !("clientId" in auth)) {
    return null
  }

  const rawClientId = (auth as { clientId?: unknown }).clientId

  if (typeof rawClientId !== "string") {
    return null
  }

  const trimmed = rawClientId.trim()

  return trimmed.length > 0 ? trimmed : null
}

export const validateSocketClientId = (
  socket: { handshake: { auth?: Record<string, unknown> } },
  next: (_err?: Error) => void,
): void => {
  const clientId = extractValidClientId(socket.handshake.auth)

  if (!clientId) {
    next(new Error("Invalid clientId"))

    return
  }

  if (socket.handshake.auth) {
    socket.handshake.auth.clientId = clientId
  }

  next()
}

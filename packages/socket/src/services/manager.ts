import { EVENTS } from "@razzia/common/constants"
import type { Socket } from "@razzia/common/types/game/socket"
import type { SocketContext } from "@razzia/socket/handlers/types"
import {
  getFolders,
  getQuizzMeta,
  getResultsMeta,
  getTrashMeta,
} from "@razzia/socket/services/config"
import type { ConvexManagerCreds } from "@razzia/socket/services/convex"
import Registry from "@razzia/socket/services/registry"
import { extractValidClientId } from "@razzia/socket/utils/game"

export const SESSION_TTL_MS = 24 * 60 * 60 * 1000

const SESSION_SWEEP_INTERVAL_MS = 15 * 60 * 1000

export type ManagerSession =
  { mode: "local" } | { mode: "convex"; creds: ConvexManagerCreds }

interface StoredManagerSession {
  session: ManagerSession
  lastActivityAt: number
}

type AckCallback = (_res: { ok: false; error: string }) => void

const getClientId = (socket: SocketContext["socket"]): string | null =>
  extractValidClientId(socket.handshake.auth)

const findTrailingAck = (args: unknown[]): AckCallback | undefined => {
  if (args.length === 0) {
    return undefined
  }

  const last = args[args.length - 1]

  return typeof last === "function" ? (last as AckCallback) : undefined
}

class Manager {
  private readonly sessions = new Map<string, StoredManagerSession>()
  private sweepTimer: ReturnType<typeof setInterval> | null = null

  constructor() {
    this.startSweep()
  }

  isLogged(socket: Socket): boolean {
    const clientId = getClientId(socket)

    if (!clientId) {
      return false
    }

    return this.getSessionByClientId(clientId) !== undefined
  }

  login(socket: Socket, session: ManagerSession = { mode: "local" }): void {
    const clientId = getClientId(socket)

    if (!clientId) {
      return
    }

    this.sessions.set(clientId, {
      session,
      lastActivityAt: Date.now(),
    })
  }

  logout(socket: Socket): void {
    const clientId = getClientId(socket)

    if (!clientId) {
      return
    }

    this.sessions.delete(clientId)
  }

  getSession(socket: Socket): ManagerSession | undefined {
    const clientId = getClientId(socket)

    if (!clientId) {
      return undefined
    }

    return this.getSessionByClientId(clientId)
  }

  getSessionByClientId(
    clientId: string,
    now = Date.now(),
  ): ManagerSession | undefined {
    const stored = this.sessions.get(clientId)

    if (!stored) {
      return undefined
    }

    if (now - stored.lastActivityAt > SESSION_TTL_MS) {
      this.sessions.delete(clientId)

      return undefined
    }

    stored.lastActivityAt = now

    return stored.session
  }

  sweepExpiredSessions(now = Date.now()): void {
    for (const [clientId, stored] of this.sessions.entries()) {
      if (now - stored.lastActivityAt > SESSION_TTL_MS) {
        this.sessions.delete(clientId)
      }
    }
  }

  stopSweep(): void {
    if (this.sweepTimer !== null) {
      clearInterval(this.sweepTimer)
      this.sweepTimer = null
    }
  }

  // oxlint-disable-next-line class-methods-use-this
  getActiveGameId(clientId: string): string | undefined {
    const activeGame = Registry.getInstance()
      .getAllGames()
      .find((g) => g.manager.clientId === clientId)

    return activeGame?.gameId
  }

  withAuth<T extends unknown[]>(
    socket: Socket,
    handler: (..._args: T) => void | Promise<void>,
    errorEvent:
      | typeof EVENTS.MANAGER.ERROR_MESSAGE
      | typeof EVENTS.GAME.ERROR_MESSAGE = EVENTS.MANAGER.ERROR_MESSAGE,
  ) {
    return (...args: T) => {
      const ack = findTrailingAck(args)

      if (!this.isLogged(socket)) {
        socket.emit(EVENTS.MANAGER.UNAUTHORIZED)
        ack?.({ ok: false, error: "errors:manager.unauthorized" })

        return
      }

      try {
        const result = handler(...args)

        if (result instanceof Promise) {
          result.catch((error: unknown) => {
            console.error(
              "Unhandled error in authenticated socket handler:",
              error,
            )
            socket.emit(errorEvent, "errors:manager.failedToReadConfig")
            ack?.({ ok: false, error: "errors:manager.failedToReadConfig" })
          })
        }
      } catch (error) {
        console.error("Error in authenticated socket handler:", error)
        socket.emit(errorEvent, "errors:manager.failedToReadConfig")
        ack?.({ ok: false, error: "errors:manager.failedToReadConfig" })
      }
    }
  }

  private startSweep(): void {
    this.sweepTimer = setInterval(() => {
      this.sweepExpiredSessions()
    }, SESSION_SWEEP_INTERVAL_MS)
    this.sweepTimer.unref()
  }
}

const manager = new Manager()

export const emitConfig = (socket: SocketContext["socket"]) => {
  const clientId = getClientId(socket)

  socket.emit(EVENTS.MANAGER.CONFIG, {
    quizz: getQuizzMeta(),
    results: getResultsMeta(),
    folders: getFolders(),
    trash: getTrashMeta(),
    activeGameId: clientId ? manager.getActiveGameId(clientId) : undefined,
  })
}

export const emitActiveGame = (socket: SocketContext["socket"]) => {
  const clientId = getClientId(socket)

  socket.emit(EVENTS.MANAGER.ACTIVE_GAME, {
    activeGameId: clientId ? (manager.getActiveGameId(clientId) ?? null) : null,
  })
}

export default manager

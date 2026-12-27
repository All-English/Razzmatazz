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

export type ManagerSession =
  { mode: "local" } | { mode: "convex"; creds: ConvexManagerCreds }

const getClientId = (socket: SocketContext["socket"]): string | null =>
  extractValidClientId(socket.handshake.auth)

class Manager {
  private sessions = new Map<string, ManagerSession>()

  isLogged(socket: Socket): boolean {
    const clientId = getClientId(socket)

    return clientId !== null && this.sessions.has(clientId)
  }

  login(socket: Socket, session: ManagerSession = { mode: "local" }): void {
    const clientId = getClientId(socket)

    if (!clientId) {
      return
    }

    this.sessions.set(clientId, session)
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

    return this.sessions.get(clientId)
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
    return (..._args: T) => {
      if (!this.isLogged(socket)) {
        socket.emit(EVENTS.MANAGER.UNAUTHORIZED)

        return
      }

      try {
        const result = handler(..._args)

        if (result instanceof Promise) {
          result.catch((error: unknown) => {
            console.error(
              "Unhandled error in authenticated socket handler:",
              error,
            )
            socket.emit(errorEvent, "errors:manager.failedToReadConfig")
          })
        }
      } catch (error) {
        console.error("Error in authenticated socket handler:", error)
        socket.emit(errorEvent, "errors:manager.failedToReadConfig")
      }
    }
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

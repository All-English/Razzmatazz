import { EVENTS } from "@razzia/common/constants"
import type { Server } from "@razzia/common/types/game/socket"
import {
  clientEventValidators,
  type ValidatedClientEvent,
} from "@razzia/common/validators/socket"
import { gameSocketHandlers } from "@razzia/socket/handlers/game"
import { managerSocketHandlers } from "@razzia/socket/handlers/manager"
import { quizzSocketHandlers } from "@razzia/socket/handlers/quizz"
import { resultsSocketHandlers } from "@razzia/socket/handlers/results"
import { sandboxSocketHandlers } from "@razzia/socket/handlers/sandbox"
import type { SocketHandler } from "@razzia/socket/handlers/types"
import { initConfig, purgeExpiredTrash } from "@razzia/socket/services/config"
import Registry from "@razzia/socket/services/registry"
import SandboxService from "@razzia/socket/services/sandbox"
import { Server as ServerIO } from "socket.io"

const WS_PORT = 3001

const io: Server = new ServerIO({
  path: "/ws",
  pingInterval: 25_000,
  pingTimeout: 60_000,
})
initConfig()
purgeExpiredTrash()

// Run trash purge every hour
setInterval(
  () => {
    try {
      purgeExpiredTrash()
    } catch (error) {
      console.error("Failed to run periodic trash purge:", error)
    }
  },
  60 * 60 * 1000,
)

console.log(`Socket server running on port ${WS_PORT}`)
io.listen(WS_PORT)

const socketHandlers: SocketHandler[] = [
  managerSocketHandlers,
  quizzSocketHandlers,
  gameSocketHandlers,
  resultsSocketHandlers,
  sandboxSocketHandlers,
]

io.on("connection", (socket) => {
  console.log(
    `A user connected: socketId: ${socket.id}, clientId: ${socket.handshake.auth.clientId}`,
  )

  socket.use((packet, next) => {
    const [eventName] = packet
    const payload: unknown = packet[1]

    if (
      typeof eventName !== "string" ||
      !Object.hasOwn(clientEventValidators, eventName)
    ) {
      next()

      return
    }

    const validator = clientEventValidators[eventName as ValidatedClientEvent]
    const result = validator.safeParse(payload)

    if (!result.success) {
      if (
        eventName.startsWith("manager:") ||
        eventName.startsWith("sandbox:")
      ) {
        socket.emit(EVENTS.MANAGER.ERROR_MESSAGE, "errors:invalidRequest")
      } else if (eventName.startsWith("quizz:")) {
        socket.emit(EVENTS.QUIZZ.ERROR, "errors:invalidRequest")
      } else {
        socket.emit(EVENTS.GAME.ERROR_MESSAGE, "errors:invalidRequest")
      }

      return
    }

    if (packet.length > 1) {
      packet[1] = result.data
    }

    next()
  })

  socketHandlers.forEach((handler) => {
    handler({ io, socket })
  })
})

process.on("uncaughtException", (error) => {
  console.error("Uncaught exception:", error)
})

process.on("unhandledRejection", (reason) => {
  console.error("Unhandled rejection:", reason)
})

process.on("SIGINT", () => {
  SandboxService.getInstance().destroyAll()
  Registry.getInstance().cleanup()
  process.exit(0)
})

process.on("SIGTERM", () => {
  SandboxService.getInstance().destroyAll()
  Registry.getInstance().cleanup()
  process.exit(0)
})

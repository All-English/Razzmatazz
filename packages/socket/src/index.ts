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
import { isConvexMode } from "@razzia/socket/services/convex"
import Registry from "@razzia/socket/services/registry"
import SandboxService from "@razzia/socket/services/sandbox"
import { isOriginAllowed, parseAllowedOrigins } from "@razzia/socket/utils/cors"
import { validateSocketClientId } from "@razzia/socket/utils/game"
import http from "http"
import { Server as ServerIO } from "socket.io"

const WS_PORT = Number(process.env.PORT) || 3001
const convexMode = isConvexMode()
const modeLabel = convexMode ? "convex" : "local"
const allowedOrigins = parseAllowedOrigins(process.env.ALLOWED_ORIGINS)

const httpServer = http.createServer((req, res) => {
  const method = req.method ?? "GET"
  const [pathname] = (req.url ?? "/").split("?")

  if ((method === "GET" || method === "HEAD") && pathname === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" })
    res.end(
      method === "HEAD"
        ? undefined
        : JSON.stringify({ ok: true, mode: modeLabel }),
    )

    return
  }

  if ((method === "GET" || method === "HEAD") && pathname === "/") {
    res.writeHead(200, { "Content-Type": "application/json" })
    res.end(
      method === "HEAD"
        ? undefined
        : JSON.stringify({
            ok: true,
            service: "razzmatazz-socket",
            mode: modeLabel,
          }),
    )

    return
  }

  res.writeHead(404)
  res.end()
})

const io: Server = new ServerIO(httpServer, {
  path: "/ws",
  pingInterval: 25_000,
  pingTimeout: 60_000,
  cors: {
    origin: (origin, callback) => {
      callback(null, isOriginAllowed(origin, allowedOrigins))
    },
    credentials: true,
  },
})

let trashPurgeTimer: ReturnType<typeof setInterval> | null = null

if (!convexMode) {
  initConfig()
  purgeExpiredTrash()

  // Run trash purge every hour
  trashPurgeTimer = setInterval(
    () => {
      try {
        purgeExpiredTrash()
      } catch (error) {
        console.error("Failed to run periodic trash purge:", error)
      }
    },
    60 * 60 * 1000,
  )
}

const socketHandlers: SocketHandler[] = convexMode
  ? [managerSocketHandlers, gameSocketHandlers, sandboxSocketHandlers]
  : [
      managerSocketHandlers,
      quizzSocketHandlers,
      gameSocketHandlers,
      resultsSocketHandlers,
      sandboxSocketHandlers,
    ]

io.use((socket, next) => {
  validateSocketClientId(socket, next)
})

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

httpServer.listen(WS_PORT, "0.0.0.0", () => {
  console.log(`Socket server running on port ${WS_PORT} (mode: ${modeLabel})`)
})

let shuttingDown = false

const shutdown = () => {
  if (shuttingDown) {
    return
  }

  shuttingDown = true

  if (trashPurgeTimer) {
    clearInterval(trashPurgeTimer)
    trashPurgeTimer = null
  }

  SandboxService.getInstance().destroyAll()
  Registry.getInstance().cleanup()

  const forceExitTimer = setTimeout(() => {
    process.exit(0)
  }, 5000)
  forceExitTimer.unref()

  void io.close(() => {
    clearTimeout(forceExitTimer)
    process.exit(0)
  })
}

process.on("uncaughtException", (error) => {
  console.error("Uncaught exception:", error)
})

process.on("unhandledRejection", (reason) => {
  console.error("Unhandled rejection:", reason)
})

process.on("SIGINT", shutdown)
process.on("SIGTERM", shutdown)

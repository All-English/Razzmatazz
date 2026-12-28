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
import { drainPendingSaves, isConvexMode } from "@razzia/socket/services/convex"
import manager from "@razzia/socket/services/manager"
import Registry from "@razzia/socket/services/registry"
import SandboxService from "@razzia/socket/services/sandbox"
import { isOriginAllowed, parseAllowedOrigins } from "@razzia/socket/utils/cors"
import { validateSocketClientId } from "@razzia/socket/utils/game"
import http from "http"
import { Server as ServerIO } from "socket.io"

const MANAGER_ROUTED_EVENTS = new Set<string>([
  EVENTS.MINIGAME.HOST_ACTION,
  EVENTS.MINIGAME.SKIP,
  EVENTS.MINIGAME.CONTINUE,
  EVENTS.MINIGAME.LAUNCH_NOW,
  EVENTS.SPRINT.SKIP_TO_MINIGAME,
])

const isManagerRoutedEvent = (eventName: string): boolean =>
  eventName.startsWith("manager:") ||
  eventName.startsWith("sandbox:") ||
  eventName.startsWith("results:") ||
  MANAGER_ROUTED_EVENTS.has(eventName)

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

// Keep HTTP keep-alive above typical reverse-proxy idle timeouts to avoid
// premature connection resets on Socket.IO HTTP long-polling requests.
httpServer.keepAliveTimeout = 65_000
httpServer.headersTimeout = 66_000

const io: Server = new ServerIO(httpServer, {
  path: "/ws",
  transports: ["websocket", "polling"],
  pingInterval: 15_000,
  pingTimeout: 30_000,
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
  const clientId = String(socket.handshake.auth.clientId)
  console.log(
    `A user connected: socketId: ${socket.id}, clientId: ${clientId}, transport: ${socket.conn.transport.name}`,
  )

  socket.conn.once("upgrade", (transport: { name: string }) => {
    console.log(
      `Socket transport upgraded: socketId: ${socket.id}, clientId: ${clientId}, transport: ${transport.name}`,
    )
  })

  socket.on("disconnect", (reason) => {
    console.log(
      `A user disconnected: socketId: ${socket.id}, clientId: ${clientId}, reason: ${reason}, transport: ${socket.conn.transport.name}`,
    )
  })

  socket.use((packet, next) => {
    const [eventName] = packet
    const lastItem: unknown =
      packet.length > 1 ? packet[packet.length - 1] : undefined
    const ack =
      typeof lastItem === "function"
        ? (lastItem as (_res: { ok: false; error: string }) => void)
        : undefined
    const hasPayload = packet.length > (ack ? 2 : 1)
    const payload: unknown = hasPayload ? packet[1] : undefined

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
      if (isManagerRoutedEvent(eventName)) {
        socket.emit(EVENTS.MANAGER.ERROR_MESSAGE, "errors:invalidRequest")
      } else if (eventName.startsWith("quizz:")) {
        socket.emit(EVENTS.QUIZZ.ERROR, "errors:invalidRequest")
      } else {
        socket.emit(EVENTS.GAME.ERROR_MESSAGE, "errors:invalidRequest")
      }

      ack?.({ ok: false, error: "errors:invalidRequest" })

      return
    }

    if (hasPayload) {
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

const shutdown = (exitCode = 0) => {
  if (shuttingDown) {
    return
  }

  shuttingDown = true

  if (trashPurgeTimer) {
    clearInterval(trashPurgeTimer)
    trashPurgeTimer = null
  }

  manager.stopSweep()
  SandboxService.getInstance().destroyAll()
  Registry.getInstance().cleanup()

  const forceExitTimer = setTimeout(() => {
    process.exit(exitCode)
  }, 5000)
  forceExitTimer.unref()

  void drainPendingSaves(4_000).finally(() => {
    void io.close(() => {
      clearTimeout(forceExitTimer)
      process.exit(exitCode)
    })
  })
}

process.on("uncaughtException", (error) => {
  console.error("Uncaught exception:", error)
  shutdown(1)
})

process.on("unhandledRejection", (reason) => {
  console.error("Unhandled rejection:", reason)
})

process.on("SIGINT", () => {
  shutdown(0)
})

process.on("SIGTERM", () => {
  shutdown(0)
})

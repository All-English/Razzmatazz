import { EVENTS } from "@razzia/common/constants"
import type { WorkspaceAuthErrorCode } from "@razzia/common/convex/api"
import type { SocketContext } from "@razzia/socket/handlers/types"
import {
  createFolder,
  deleteFolder,
  getGameConfig,
  renameFolder,
} from "@razzia/socket/services/config"
import {
  type ConvexManagerCreds,
  isConvexMode,
  verifyWorkspaceAuth,
} from "@razzia/socket/services/convex"
import manager, { emitConfig } from "@razzia/socket/services/manager"
import {
  getSocketRateLimitKey,
  managerAuthRateLimiter,
} from "@razzia/socket/utils/rate-limit"
import crypto from "crypto"

const safeCompare = (a: string, b: string): boolean => {
  try {
    const hashA = crypto.createHash("sha256").update(a).digest()
    const hashB = crypto.createHash("sha256").update(b).digest()

    return crypto.timingSafeEqual(hashA, hashB)
  } catch {
    return false
  }
}

const WORKSPACE_AUTH_ERROR_KEYS: Record<WorkspaceAuthErrorCode, string> = {
  INVALID_PIN: "errors:manager.invalidWorkspacePin",
  NOT_FOUND: "errors:manager.workspaceNotFound",
  FORBIDDEN_ORIGIN: "errors:manager.forbiddenOrigin",
  INVALID_CODE: "errors:manager.invalidSyncCode",
  INVALID_CREDENTIALS: "errors:auth.invalidCredentials",
  RATE_LIMITED: "errors:auth.rateLimited",
}

export const managerSocketHandlers = ({ socket }: SocketContext) => {
  const clientId = socket.handshake.auth.clientId as string
  const convexMode = isConvexMode()
  let authSeq = 0
  let inFlightAuth = false

  socket.on("disconnect", () => {
    authSeq += 1
    inFlightAuth = false
  })

  socket.on(EVENTS.MANAGER.LOGOUT, () => {
    authSeq += 1
    manager.logout(socket)
  })

  socket.on(EVENTS.MANAGER.AUTH, (payload) => {
    const rateLimitKey = getSocketRateLimitKey(socket)
    const rateDecision = managerAuthRateLimiter.consume(rateLimitKey)

    if (!rateDecision.allowed) {
      socket.emit(EVENTS.MANAGER.ERROR_MESSAGE, "errors:auth.rateLimited")

      return
    }

    if (convexMode) {
      if (inFlightAuth) {
        socket.emit(EVENTS.MANAGER.ERROR_MESSAGE, "errors:auth.rateLimited")

        return
      }

      const rawPayload: unknown = payload

      if (
        rawPayload === null ||
        typeof rawPayload !== "object" ||
        !("syncCode" in rawPayload) ||
        typeof rawPayload.syncCode !== "string"
      ) {
        socket.emit(EVENTS.MANAGER.ERROR_MESSAGE, "errors:invalidRequest")

        return
      }

      const { origin } = socket.handshake.headers
      const pin =
        "pin" in rawPayload && typeof rawPayload.pin === "string"
          ? rawPayload.pin
          : undefined
      const creds: ConvexManagerCreds = {
        syncCode: rawPayload.syncCode,
        ...(pin ? { pin } : {}),
        ...(origin ? { origin } : {}),
      }

      authSeq += 1
      const currentAuthSeq = authSeq
      inFlightAuth = true

      const handleConvexAuth = async () => {
        try {
          const res = await verifyWorkspaceAuth(creds)

          if (currentAuthSeq !== authSeq) {
            return
          }

          if (!res.ok) {
            socket.emit(
              EVENTS.MANAGER.ERROR_MESSAGE,
              WORKSPACE_AUTH_ERROR_KEYS[res.errorCode],
            )

            return
          }

          managerAuthRateLimiter.clearKey(rateLimitKey)
          manager.login(socket, {
            mode: "convex",
            creds: { ...creds, syncCode: res.normalizedCode },
          })

          const activeGameId = manager.getActiveGameId(clientId)

          socket.emit(
            EVENTS.MANAGER.AUTH_SUCCESS,
            activeGameId ? { activeGameId } : {},
          )
        } catch (error) {
          if (currentAuthSeq !== authSeq) {
            return
          }

          console.error("Failed to verify workspace:", error)
          socket.emit(
            EVENTS.MANAGER.ERROR_MESSAGE,
            "errors:manager.failedToVerifyWorkspace",
          )
        } finally {
          if (currentAuthSeq === authSeq) {
            inFlightAuth = false
          }
        }
      }

      void handleConvexAuth()

      return
    }

    if (typeof payload !== "string") {
      socket.emit(EVENTS.MANAGER.ERROR_MESSAGE, "errors:invalidRequest")

      return
    }

    try {
      const config = getGameConfig()

      if (safeCompare(config.managerPassword, "PASSWORD")) {
        socket.emit(
          EVENTS.MANAGER.ERROR_MESSAGE,
          "errors:manager.passwordNotConfigured",
        )

        return
      }

      if (!safeCompare(payload, config.managerPassword)) {
        socket.emit(
          EVENTS.MANAGER.ERROR_MESSAGE,
          "errors:manager.invalidPassword",
        )

        return
      }

      managerAuthRateLimiter.clearKey(rateLimitKey)
      manager.login(socket)
      emitConfig(socket)
    } catch (error) {
      console.error("Failed to read game config:", error)
      socket.emit(
        EVENTS.MANAGER.ERROR_MESSAGE,
        "errors:manager.failedToReadConfig",
      )
    }
  })

  if (convexMode) {
    return
  }

  socket.on(
    EVENTS.MANAGER.GET_CONFIG,
    manager.withAuth(socket, () => {
      emitConfig(socket)
    }),
  )

  socket.on(
    EVENTS.MANAGER.CREATE_FOLDER,
    manager.withAuth(socket, (name, ack) => {
      try {
        createFolder(name)
        emitConfig(socket)
        ack?.({ ok: true })
      } catch (error) {
        console.error("Failed to create folder:", error)
        socket.emit(
          EVENTS.MANAGER.ERROR_MESSAGE,
          "errors:manager.failedToCreateFolder",
        )
        ack?.({ ok: false, error: "errors:manager.failedToCreateFolder" })
      }
    }),
  )

  socket.on(
    EVENTS.MANAGER.DELETE_FOLDER,
    manager.withAuth(socket, (name, ack) => {
      try {
        deleteFolder(name)
        emitConfig(socket)
        ack?.({ ok: true })
      } catch (error) {
        console.error("Failed to delete folder:", error)
        socket.emit(
          EVENTS.MANAGER.ERROR_MESSAGE,
          "errors:manager.failedToDeleteFolder",
        )
        ack?.({ ok: false, error: "errors:manager.failedToDeleteFolder" })
      }
    }),
  )

  socket.on(
    EVENTS.MANAGER.RENAME_FOLDER,
    manager.withAuth(socket, ({ oldName, newName }, ack) => {
      try {
        renameFolder(oldName, newName)
        emitConfig(socket)
        ack?.({ ok: true })
      } catch (error) {
        console.error("Failed to rename folder:", error)
        socket.emit(
          EVENTS.MANAGER.ERROR_MESSAGE,
          "errors:manager.failedToRenameFolder",
        )
        ack?.({ ok: false, error: "errors:manager.failedToRenameFolder" })
      }
    }),
  )
}

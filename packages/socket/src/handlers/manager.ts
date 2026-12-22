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
  isConvexMode,
  verifyWorkspace,
  type ConvexManagerCreds,
} from "@razzia/socket/services/convex"
import manager, { emitConfig } from "@razzia/socket/services/manager"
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
}

export const managerSocketHandlers = ({ socket }: SocketContext) => {
  const clientId = socket.handshake.auth.clientId as string
  const convexMode = isConvexMode()

  socket.on(EVENTS.MANAGER.LOGOUT, () => {
    manager.logout(socket)
  })

  socket.on(EVENTS.MANAGER.AUTH, (payload) => {
    if (convexMode) {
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

      const handleConvexAuth = async () => {
        try {
          const res = await verifyWorkspace(creds)

          if (!res.ok) {
            socket.emit(
              EVENTS.MANAGER.ERROR_MESSAGE,
              WORKSPACE_AUTH_ERROR_KEYS[res.errorCode],
            )

            return
          }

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
          console.error("Failed to verify workspace:", error)
          socket.emit(
            EVENTS.MANAGER.ERROR_MESSAGE,
            "errors:manager.failedToVerifyWorkspace",
          )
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

      manager.login(socket)
      emitConfig(socket)
    } catch (error) {
      console.error("Failed to read game config:", error)
      socket.emit(EVENTS.MANAGER.ERROR_MESSAGE, "errors:failedToReadConfig")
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
    manager.withAuth(socket, (name) => {
      try {
        createFolder(name)
        emitConfig(socket)
      } catch (error) {
        console.error("Failed to create folder:", error)
        socket.emit(
          EVENTS.MANAGER.ERROR_MESSAGE,
          "errors:manager.failedToCreateFolder",
        )
      }
    }),
  )

  socket.on(
    EVENTS.MANAGER.DELETE_FOLDER,
    manager.withAuth(socket, (name) => {
      try {
        deleteFolder(name)
        emitConfig(socket)
      } catch (error) {
        console.error("Failed to delete folder:", error)
        socket.emit(
          EVENTS.MANAGER.ERROR_MESSAGE,
          "errors:manager.failedToDeleteFolder",
        )
      }
    }),
  )

  socket.on(
    EVENTS.MANAGER.RENAME_FOLDER,
    manager.withAuth(socket, ({ oldName, newName }) => {
      try {
        renameFolder(oldName, newName)
        emitConfig(socket)
      } catch (error) {
        console.error("Failed to rename folder:", error)
        socket.emit(
          EVENTS.MANAGER.ERROR_MESSAGE,
          "errors:manager.failedToRenameFolder",
        )
      }
    }),
  )
}

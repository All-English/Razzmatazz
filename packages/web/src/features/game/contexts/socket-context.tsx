import type {
  ClientToServerEvents,
  ServerToClientEvents,
} from "@razzia/common/types/game/socket"
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react"
import { SOCKET_URL } from "@razzia/web/lib/backend-mode"
import {
  CLIENT_ID_STORAGE_KEY,
  safeLocalStorageGet,
  safeLocalStorageSet,
} from "@razzia/web/lib/storage"
import { io, Socket } from "socket.io-client"
import { v7 as uuid } from "uuid"

type TypedSocket = Socket<ServerToClientEvents, ClientToServerEvents>

interface SocketContextValue {
  socket: TypedSocket
  isConnected: boolean
  hasConnected: boolean
  clientId: string
  connect: () => void
  disconnect: () => void
  reconnect: () => void
}

const getClientId = (): string => {
  const stored = safeLocalStorageGet(CLIENT_ID_STORAGE_KEY)

  if (stored) {
    return stored
  }

  const newId = uuid()
  safeLocalStorageSet(CLIENT_ID_STORAGE_KEY, newId)

  return newId
}

const clientId = getClientId()

export const socketClient: TypedSocket = io(SOCKET_URL, {
  path: "/ws",
  transports: ["websocket", "polling"],
  autoConnect: false,
  closeOnBeforeunload: true,
  reconnection: true,
  reconnectionAttempts: Infinity,
  reconnectionDelay: 300,
  reconnectionDelayMax: 3000,
  randomizationFactor: 0.3,
  auth: { clientId },
})

const SocketContext = createContext<SocketContextValue>({
  socket: socketClient,
  isConnected: false,
  hasConnected: false,
  clientId,
  connect: () => {
    /* Empty */
  },
  disconnect: () => {
    /* Empty */
  },
  reconnect: () => {
    /* Empty */
  },
})

const getSocketEngine = ():
  { readyState?: string; transport?: { name?: string } } | undefined =>
  (
    socketClient.io as unknown as {
      engine?: { readyState?: string; transport?: { name?: string } }
    }
  ).engine

export const SocketProvider = ({ children }: { children: React.ReactNode }) => {
  const [isConnected, setIsConnected] = useState(socketClient.connected)
  const [hasConnected, setHasConnected] = useState(socketClient.connected)
  const shouldStayConnectedRef = useRef(false)

  useEffect(() => {
    const handleConnect = () => {
      shouldStayConnectedRef.current = true
      setIsConnected(true)
      setHasConnected(true)
    }

    const handleDisconnect = (reason: Socket.DisconnectReason) => {
      const transport = getSocketEngine()?.transport?.name ?? "unknown"
      console.warn(
        `Socket disconnected (reason: ${reason}, transport: ${transport})`,
      )
      setIsConnected(false)
    }

    const handleConnectError = (err: Error) => {
      const transport = getSocketEngine()?.transport?.name ?? "unknown"
      console.error(
        `Connection error (transport: ${transport}): ${err.message}`,
      )
    }

    const reconnectIfNeeded = () => {
      if (!shouldStayConnectedRef.current || socketClient.connected) {
        return
      }

      if (!socketClient.active) {
        socketClient.connect()

        return
      }

      const readyState = getSocketEngine()?.readyState

      if (readyState !== "open" && readyState !== "opening") {
        socketClient.io.open()
      }
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        reconnectIfNeeded()
      }
    }

    const handleOnline = () => {
      reconnectIfNeeded()
    }

    socketClient.on("connect", handleConnect)
    socketClient.on("disconnect", handleDisconnect)
    socketClient.on("connect_error", handleConnectError)
    document.addEventListener("visibilitychange", handleVisibilityChange)
    window.addEventListener("online", handleOnline)

    if (socketClient.connected) {
      handleConnect()
    }

    return () => {
      socketClient.off("connect", handleConnect)
      socketClient.off("disconnect", handleDisconnect)
      socketClient.off("connect_error", handleConnectError)
      document.removeEventListener("visibilitychange", handleVisibilityChange)
      window.removeEventListener("online", handleOnline)
    }
  }, [])

  const connect = useCallback(() => {
    shouldStayConnectedRef.current = true

    if (!socketClient.connected) {
      socketClient.connect()
    }
  }, [])

  const disconnect = useCallback(() => {
    shouldStayConnectedRef.current = false

    if (socketClient.connected) {
      socketClient.disconnect()
    }
  }, [])

  const reconnect = useCallback(() => {
    shouldStayConnectedRef.current = true
    socketClient.disconnect()
    socketClient.connect()
  }, [])

  return (
    <SocketContext.Provider
      value={{
        socket: socketClient,
        isConnected,
        hasConnected,
        clientId,
        connect,
        disconnect,
        reconnect,
      }}
    >
      {children}
    </SocketContext.Provider>
  )
}

export const useSocket = () => useContext(SocketContext)

interface GenericEventEmitter {
  on: (event: string, listener: (...args: unknown[]) => void) => void
  off: (event: string, listener: (...args: unknown[]) => void) => void
}

export const useEvent = <E extends keyof ServerToClientEvents>(
  event: E,
  callback: ServerToClientEvents[E],
) => {
  const { socket } = useSocket()
  const callbackRef = useRef(callback)

  useEffect(() => {
    callbackRef.current = callback
  })

  useEffect(() => {
    const emitter = socket as unknown as GenericEventEmitter
    const handler = (...args: unknown[]) => {
      ;(callbackRef.current as (...params: unknown[]) => void)(...args)
    }

    emitter.on(event, handler)

    return () => {
      emitter.off(event, handler)
    }
  }, [socket, event])
}

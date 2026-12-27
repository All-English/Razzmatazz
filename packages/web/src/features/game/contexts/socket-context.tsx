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
  autoConnect: false,
  closeOnBeforeunload: true,
  reconnection: true,
  reconnectionAttempts: Infinity,
  reconnectionDelay: 1000,
  reconnectionDelayMax: 5000,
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

export const SocketProvider = ({ children }: { children: React.ReactNode }) => {
  const [isConnected, setIsConnected] = useState(socketClient.connected)
  const [hasConnected, setHasConnected] = useState(socketClient.connected)

  useEffect(() => {
    const handleConnect = () => {
      setIsConnected(true)
      setHasConnected(true)
    }

    const handleDisconnect = () => {
      setIsConnected(false)
    }

    const handleConnectError = (err: Error) => {
      console.error("Connection error:", err.message)
    }

    socketClient.on("connect", handleConnect)
    socketClient.on("disconnect", handleDisconnect)
    socketClient.on("connect_error", handleConnectError)

    if (socketClient.connected) {
      handleConnect()
    }

    return () => {
      socketClient.off("connect", handleConnect)
      socketClient.off("disconnect", handleDisconnect)
      socketClient.off("connect_error", handleConnectError)
      socketClient.disconnect()
    }
  }, [])

  const connect = useCallback(() => {
    if (!socketClient.connected) {
      socketClient.connect()
    }
  }, [])

  const disconnect = useCallback(() => {
    if (socketClient.connected) {
      socketClient.disconnect()
    }
  }, [])

  const reconnect = useCallback(() => {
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

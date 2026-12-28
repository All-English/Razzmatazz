import type { MinigameEventHandler } from "@razzia/minigames/sdk/client-types"
import { EVENTS } from "@razzia/common/constants"
import {
  socketClient,
  useSocket,
} from "@razzia/web/features/game/contexts/socket-context"
import { useEffect, useMemo, useState } from "react"

export interface MinigameEventPacket {
  minigameId: string
  event: string
  payload: unknown
  targetPlayerId?: string
}

type BridgeDispatcher = (_packet: MinigameEventPacket) => boolean

interface MinigameEventSocketLike {
  on: (
    _event: typeof EVENTS.MINIGAME.EVENT,
    _listener: (_packet: MinigameEventPacket) => void,
  ) => unknown
}

export const MAX_BUFFERED_PACKETS_PER_MINIGAME = 64

const MAX_BUFFERED_MINIGAMES = 8

const packetBuffers = new Map<string, MinigameEventPacket[]>()
const bufferedTimeLeft = new Map<string, number>()
const activeBridges = new Map<string, Set<BridgeDispatcher>>()
const installedSockets = new WeakSet()

const extractTimeLeft = (payload: unknown): number | null => {
  if (typeof payload !== "object" || payload === null) {
    return null
  }

  if (!("timeLeft" in payload)) {
    return null
  }

  const candidate = payload.timeLeft

  return typeof candidate === "number" && Number.isFinite(candidate)
    ? candidate
    : null
}

const bufferPacket = (packet: MinigameEventPacket): void => {
  let queue = packetBuffers.get(packet.minigameId)

  if (!queue) {
    if (packetBuffers.size >= MAX_BUFFERED_MINIGAMES) {
      const oldestKey = packetBuffers.keys().next().value

      if (oldestKey !== undefined) {
        packetBuffers.delete(oldestKey)
        bufferedTimeLeft.delete(oldestKey)
      }
    }

    queue = []
    packetBuffers.set(packet.minigameId, queue)
  }

  queue.push(packet)

  if (queue.length > MAX_BUFFERED_PACKETS_PER_MINIGAME) {
    queue.shift()
  }
}

const isSandboxRoute = (): boolean => {
  if (typeof window === "undefined") {
    return false
  }

  const { pathname } = window.location

  return (
    pathname === "/manager/sandbox" || pathname.startsWith("/manager/sandbox/")
  )
}

export const handleIncomingMinigamePacket = (
  packet: MinigameEventPacket,
): void => {
  if (!packet.minigameId || isSandboxRoute()) {
    return
  }

  const nextTimeLeft = extractTimeLeft(packet.payload)

  if (nextTimeLeft !== null) {
    bufferedTimeLeft.set(packet.minigameId, nextTimeLeft)
  }

  const bridges = activeBridges.get(packet.minigameId)
  let handled = false

  if (bridges && bridges.size > 0) {
    for (const dispatch of [...bridges]) {
      if (dispatch(packet)) {
        handled = true
      }
    }
  }

  if (!handled) {
    bufferPacket(packet)
  }
}

export function installMinigamePacketBuffer(
  socket: MinigameEventSocketLike = socketClient,
): void {
  if (installedSockets.has(socket)) {
    return
  }

  installedSockets.add(socket)
  socket.on(EVENTS.MINIGAME.EVENT, handleIncomingMinigamePacket)
}

export function clearMinigamePacketBuffer(minigameId?: string): void {
  if (minigameId) {
    packetBuffers.delete(minigameId)
    bufferedTimeLeft.delete(minigameId)

    return
  }

  packetBuffers.clear()
  bufferedTimeLeft.clear()
}

export function getBufferedMinigameTimeLeft(minigameId: string): number | null {
  if (!minigameId) {
    return null
  }

  return bufferedTimeLeft.get(minigameId) ?? null
}

export function createMinigameBridgeController(
  minigameId: string,
  onTimeLeft?: (_timeLeft: number) => void,
) {
  const listeners = new Map<string, Set<MinigameEventHandler>>()

  const dispatch: BridgeDispatcher = (packet) => {
    const nextTimeLeft = extractTimeLeft(packet.payload)

    if (nextTimeLeft !== null) {
      onTimeLeft?.(nextTimeLeft)
    }

    const handlers = listeners.get(packet.event)

    if (!handlers || handlers.size === 0) {
      return false
    }

    for (const handler of [...handlers]) {
      try {
        handler(packet.payload)
      } catch (err) {
        console.error(
          `[minigame:${minigameId}] Handler error for "${packet.event}":`,
          err,
        )
      }
    }

    return true
  }

  const attach = () => {
    if (!minigameId) {
      return () => {
        /* Empty */
      }
    }

    let set = activeBridges.get(minigameId)

    if (!set) {
      set = new Set<BridgeDispatcher>()
      activeBridges.set(minigameId, set)
    }

    set.add(dispatch)

    return () => {
      const current = activeBridges.get(minigameId)

      if (!current) {
        return
      }

      current.delete(dispatch)

      if (current.size === 0) {
        activeBridges.delete(minigameId)
      }
    }
  }

  const onEvent = (event: string, handler: MinigameEventHandler) => {
    if (!minigameId) {
      return () => {
        /* Empty */
      }
    }

    let handlers = listeners.get(event)

    if (!handlers) {
      handlers = new Set<MinigameEventHandler>()
      listeners.set(event, handlers)
    }

    handlers.add(handler)

    let drainCancelled = false
    const pending = packetBuffers.get(minigameId)

    if (pending && pending.length > 0) {
      const matched = pending.filter((packet) => packet.event === event)

      if (matched.length > 0) {
        const matchedSet = new Set(matched)

        for (const packet of matched) {
          try {
            handler(packet.payload)
          } catch (err) {
            console.error(
              `[minigame:${minigameId}] Replay error for "${event}":`,
              err,
            )
          }
        }

        // Defer draining by a microtask so React StrictMode's synchronous
        // double-mount (which cancels via unsubscribe) still replays once on mount 2.
        queueMicrotask(() => {
          if (drainCancelled) {
            return
          }

          const currentQueue = packetBuffers.get(minigameId)

          if (!currentQueue) {
            return
          }

          const remaining = currentQueue.filter((p) => !matchedSet.has(p))

          if (remaining.length > 0) {
            packetBuffers.set(minigameId, remaining)
          } else {
            packetBuffers.delete(minigameId)
          }
        })
      }
    }

    return () => {
      drainCancelled = true
      const current = listeners.get(event)

      if (!current) {
        return
      }

      current.delete(handler)

      if (current.size === 0) {
        listeners.delete(event)
      }
    }
  }

  return { attach, onEvent }
}

if (typeof window !== "undefined") {
  installMinigamePacketBuffer(socketClient)
}

const quantizeTimeLeft = (value: number): number =>
  Math.max(0, Math.ceil(value))

export function useMinigameBridge(minigameId: string) {
  const { socket } = useSocket()
  const [timeState, setTimeState] = useState<{
    id: string
    value: number | null
  }>(() => {
    const buffered = getBufferedMinigameTimeLeft(minigameId)

    return {
      id: minigameId,
      value: buffered !== null ? quantizeTimeLeft(buffered) : null,
    }
  })

  const controller = useMemo(
    () =>
      createMinigameBridgeController(minigameId, (nextTime) => {
        const nextSec = quantizeTimeLeft(nextTime)

        setTimeState((prev) =>
          prev.id === minigameId && prev.value === nextSec
            ? prev
            : { id: minigameId, value: nextSec },
        )
      }),
    [minigameId],
  )

  useEffect(() => {
    installMinigamePacketBuffer(socket)

    return controller.attach()
  }, [socket, controller])

  let timeLeft: number | null = null

  if (timeState.id === minigameId) {
    timeLeft = timeState.value
  } else {
    const buffered = getBufferedMinigameTimeLeft(minigameId)
    timeLeft = buffered !== null ? quantizeTimeLeft(buffered) : null
  }

  return { onEvent: controller.onEvent, timeLeft }
}

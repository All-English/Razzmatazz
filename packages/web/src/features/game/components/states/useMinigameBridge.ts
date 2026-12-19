import type { MinigameEventHandler } from "@razzia/minigames/sdk/client-types"
import { EVENTS } from "@razzia/common/constants"
import { useEvent } from "@razzia/web/features/game/contexts/socket-context"
import { useCallback, useRef, useState } from "react"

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

export function useMinigameBridge(minigameId: string) {
  const listenersRef = useRef(new Map<string, Set<MinigameEventHandler>>())
  const [timeState, setTimeState] = useState<{
    id: string
    value: number | null
  }>({ id: minigameId, value: null })

  useEvent(EVENTS.MINIGAME.EVENT, (packet) => {
    if (packet.minigameId !== minigameId) {
      return
    }

    const nextTimeLeft = extractTimeLeft(packet.payload)

    if (nextTimeLeft !== null) {
      setTimeState({ id: minigameId, value: nextTimeLeft })
    }

    const handlers = listenersRef.current.get(packet.event)

    if (!handlers) {
      return
    }

    for (const handler of handlers) {
      handler(packet.payload)
    }
  })

  const onEvent = useCallback(
    (event: string, handler: MinigameEventHandler) => {
      const map = listenersRef.current
      let handlers = map.get(event)

      if (!handlers) {
        handlers = new Set<MinigameEventHandler>()
        map.set(event, handlers)
      }

      handlers.add(handler)

      return () => {
        const current = map.get(event)

        if (!current) {
          return
        }

        current.delete(handler)

        if (current.size === 0) {
          map.delete(event)
        }
      }
    },
    [],
  )

  const timeLeft = timeState.id === minigameId ? timeState.value : null

  return { onEvent, timeLeft }
}

import type { MinigameEventHandler } from "@razzia/minigames/sdk/client-types"
import { useCallback, useRef } from "react"

type EventSubscribe = (
  _event: string,
  _handler: MinigameEventHandler,
) => () => void

const notifyEventSet = (
  eventMap: Map<string, Set<MinigameEventHandler>> | undefined,
  event: string,
  payload: unknown,
): void => {
  const handlers = eventMap?.get(event)

  if (!handlers) {
    return
  }

  for (const handler of handlers) {
    handler(payload)
  }
}

const addListener = (
  eventMap: Map<string, Set<MinigameEventHandler>>,
  event: string,
  handler: MinigameEventHandler,
): (() => void) => {
  let set = eventMap.get(event)

  if (!set) {
    set = new Set<MinigameEventHandler>()
    eventMap.set(event, set)
  }

  set.add(handler)

  return () => {
    const current = eventMap.get(event)

    if (!current) {
      return
    }

    current.delete(handler)

    if (current.size === 0) {
      eventMap.delete(event)
    }
  }
}

export const useMinigameEventBus = () => {
  const generalListenersRef = useRef<Map<string, Set<MinigameEventHandler>>>(
    new Map(),
  )
  const playerListenersRef = useRef<
    Map<string, Map<string, Set<MinigameEventHandler>>>
  >(new Map())
  const playerCacheRef = useRef<Map<string, Map<string, unknown>>>(new Map())
  const playerSubscribersRef = useRef<Map<string, EventSubscribe>>(new Map())

  const dispatch = useCallback(
    (event: string, payload: unknown, targetPlayerId?: string) => {
      if (targetPlayerId !== undefined) {
        let cachedEvents = playerCacheRef.current.get(targetPlayerId)

        if (!cachedEvents) {
          cachedEvents = new Map<string, unknown>()
          playerCacheRef.current.set(targetPlayerId, cachedEvents)
        }

        if (payload === null || payload === undefined) {
          cachedEvents.delete(event)
        } else {
          cachedEvents.set(event, payload)
        }

        notifyEventSet(
          playerListenersRef.current.get(targetPlayerId),
          event,
          payload,
        )

        return
      }

      notifyEventSet(generalListenersRef.current, event, payload)

      for (const playerMap of playerListenersRef.current.values()) {
        notifyEventSet(playerMap, event, payload)
      }
    },
    [],
  )

  const onEvent = useCallback<EventSubscribe>(
    (event, handler) => addListener(generalListenersRef.current, event, handler),
    [],
  )

  const onPlayerEvent = useCallback((playerId: string): EventSubscribe => {
    const existing = playerSubscribersRef.current.get(playerId)

    if (existing) {
      return existing
    }

    const subscribe: EventSubscribe = (event, handler) => {
      let playerMap = playerListenersRef.current.get(playerId)

      if (!playerMap) {
        playerMap = new Map<string, Set<MinigameEventHandler>>()
        playerListenersRef.current.set(playerId, playerMap)
      }

      const unsub = addListener(playerMap, event, handler)
      const cachedEvents = playerCacheRef.current.get(playerId)

      // Replay cached non-null bot offers so switching bots in Sandbox preserves pending pickers.
      if (cachedEvents?.has(event)) {
        const cachedPayload = cachedEvents.get(event)

        if (cachedPayload !== null && cachedPayload !== undefined) {
          handler(cachedPayload)
        }
      }

      return unsub
    }

    playerSubscribersRef.current.set(playerId, subscribe)

    return subscribe
  }, [])

  const clear = useCallback(() => {
    generalListenersRef.current.clear()
    playerListenersRef.current.clear()
    playerCacheRef.current.clear()
  }, [])

  return { dispatch, onEvent, onPlayerEvent, clear }
}

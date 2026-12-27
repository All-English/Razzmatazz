import type { MinigameEventHandler } from "@razzia/minigames/sdk/client-types"
import { useState } from "react"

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

  for (const handler of [...handlers]) {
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

export const createMinigameEventBus = () => {
  const generalListeners = new Map<string, Set<MinigameEventHandler>>()
  const playerListeners = new Map<
    string,
    Map<string, Set<MinigameEventHandler>>
  >()
  const broadcastCache = new Map<string, unknown>()
  const playerCache = new Map<string, Map<string, unknown>>()
  const playerSubscribers = new Map<string, EventSubscribe>()

  const dispatch = (
    event: string,
    payload: unknown,
    targetPlayerId?: string,
  ) => {
    if (targetPlayerId !== undefined) {
      let cachedEvents = playerCache.get(targetPlayerId)

      if (!cachedEvents) {
        cachedEvents = new Map<string, unknown>()
        playerCache.set(targetPlayerId, cachedEvents)
      }

      if (payload === null || payload === undefined) {
        cachedEvents.delete(event)
      } else {
        cachedEvents.set(event, payload)
      }

      notifyEventSet(playerListeners.get(targetPlayerId), event, payload)

      return
    }

    if (payload === null || payload === undefined) {
      broadcastCache.delete(event)
    } else {
      broadcastCache.set(event, payload)
    }

    notifyEventSet(generalListeners, event, payload)

    for (const playerMap of playerListeners.values()) {
      notifyEventSet(playerMap, event, payload)
    }
  }

  const onEvent: EventSubscribe = (event, handler) => {
    const unsub = addListener(generalListeners, event, handler)

    if (broadcastCache.has(event)) {
      const cachedPayload = broadcastCache.get(event)

      if (cachedPayload !== null && cachedPayload !== undefined) {
        handler(cachedPayload)
      }
    }

    return unsub
  }

  const onPlayerEvent = (playerId: string): EventSubscribe => {
    const existing = playerSubscribers.get(playerId)

    if (existing) {
      return existing
    }

    const subscribe: EventSubscribe = (event, handler) => {
      let playerMap = playerListeners.get(playerId)

      if (!playerMap) {
        playerMap = new Map<string, Set<MinigameEventHandler>>()
        playerListeners.set(playerId, playerMap)
      }

      const unsub = addListener(playerMap, event, handler)
      const cachedPlayerEvents = playerCache.get(playerId)

      // Replay cached per-bot events (e.g. pending pickers) or latest broadcast state when switching bots or toggling Split View.
      if (cachedPlayerEvents?.has(event)) {
        const cachedPayload = cachedPlayerEvents.get(event)

        if (cachedPayload !== null && cachedPayload !== undefined) {
          handler(cachedPayload)
        }
      } else if (broadcastCache.has(event)) {
        const cachedBroadcast = broadcastCache.get(event)

        if (cachedBroadcast !== null && cachedBroadcast !== undefined) {
          handler(cachedBroadcast)
        }
      }

      return unsub
    }

    playerSubscribers.set(playerId, subscribe)

    return subscribe
  }

  const clearCaches = () => {
    broadcastCache.clear()
    playerCache.clear()
  }

  const evictPlayer = (playerId: string) => {
    playerListeners.delete(playerId)
    playerCache.delete(playerId)
    playerSubscribers.delete(playerId)
  }

  const clear = () => {
    generalListeners.clear()
    playerListeners.clear()
    broadcastCache.clear()
    playerCache.clear()
    playerSubscribers.clear()
  }

  return { dispatch, onEvent, onPlayerEvent, clearCaches, evictPlayer, clear }
}

export const useMinigameEventBus = () => {
  const [bus] = useState(createMinigameEventBus)

  return bus
}

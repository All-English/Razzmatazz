import type { MinigameEventHandler } from "@razzia/minigames/sdk/client-types"
import { useCallback, useRef } from "react"

export const useMinigameEventBus = () => {
  const listenersRef = useRef<Map<string, Set<MinigameEventHandler>>>(new Map())

  const dispatch = useCallback((event: string, payload: unknown) => {
    const handlers = listenersRef.current.get(event)

    if (!handlers) {
      return
    }

    for (const handler of handlers) {
      handler(payload)
    }
  }, [])

  const onEvent = useCallback(
    (event: string, handler: MinigameEventHandler) => {
      const map = listenersRef.current
      let set = map.get(event)

      if (!set) {
        set = new Set<MinigameEventHandler>()
        map.set(event, set)
      }

      set.add(handler)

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

  const clear = useCallback(() => {
    listenersRef.current.clear()
  }, [])

  return { dispatch, onEvent, clear }
}

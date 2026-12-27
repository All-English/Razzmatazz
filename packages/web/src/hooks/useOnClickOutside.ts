import { type RefObject, useEffect, useRef } from "react"

type EventType =
  "mousedown" | "mouseup" | "touchstart" | "touchend" | "focusin" | "focusout"

interface Options {
  ref: RefObject<HTMLElement | null> | Array<RefObject<HTMLElement | null>>
  handler: (_event: MouseEvent | TouchEvent | FocusEvent) => void
  eventType?: EventType
  eventListenerOptions?: AddEventListenerOptions
}

const DEFAULT_LISTENER_OPTIONS: AddEventListenerOptions = {}

export const useOnClickOutside = <T extends HTMLElement = HTMLElement>({
  ref,
  handler,
  eventType = "mousedown",
  eventListenerOptions = DEFAULT_LISTENER_OPTIONS,
}: Options & { ref: RefObject<T | null> | Array<RefObject<T | null>> }) => {
  const handlerRef = useRef(handler)

  useEffect(() => {
    handlerRef.current = handler
  })

  useEffect(() => {
    const listener = (event: MouseEvent | TouchEvent | FocusEvent) => {
      const target = event.target as Node | null

      if (!target?.isConnected) {
        return
      }

      const refs = Array.isArray(ref) ? ref : [ref]
      const activeElements = refs
        .map((candidate) => candidate.current)
        .filter((element): element is T => element !== null)

      if (activeElements.length === 0) {
        return
      }

      const isOutside = activeElements.every(
        (element) => !element.contains(target),
      )

      if (isOutside) {
        handlerRef.current(event)
      }
    }

    document.addEventListener(
      eventType,
      listener as EventListener,
      eventListenerOptions,
    )

    return () => {
      document.removeEventListener(
        eventType,
        listener as EventListener,
        eventListenerOptions,
      )
    }
  }, [ref, eventType, eventListenerOptions])
}

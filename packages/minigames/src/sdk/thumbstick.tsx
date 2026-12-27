import {
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react"

export type ThumbstickAxis = "both" | "horizontal" | "vertical"

export interface ThumbstickVector {
  dx: number
  dy: number
}

export interface ThumbstickVisual {
  active: boolean
  dx: number
  dy: number
}

export interface UseVirtualThumbstickOptions {
  containerRef: RefObject<HTMLElement | null>
  onMove: (vector: ThumbstickVector) => void
  enabled?: boolean
  axis?: ThumbstickAxis
}

export interface VirtualThumbstickOverlayProps {
  visual: ThumbstickVisual
  hasMoved?: boolean
  hint?: string
}

export const THUMBSTICK_DRAG_RADIUS = 42

export const THUMBSTICK_LEASH_MULTIPLIER = 1.35

export const THUMBSTICK_NUB_OFFSET = 26

export const THUMBSTICK_DEADZONE = 0.08

export const THUMBSTICK_THROTTLE_MS = 67

export const applyThumbstickAxis = (
  vec: ThumbstickVector,
  axis: ThumbstickAxis,
): ThumbstickVector => {
  if (axis === "horizontal") {
    return { dx: vec.dx, dy: 0 }
  }

  if (axis === "vertical") {
    return { dx: 0, dy: vec.dy }
  }

  return vec
}

export const normalizeThumbstickVector = (
  dx: number,
  dy: number,
): ThumbstickVector => {
  const len = Math.hypot(dx, dy)

  if (len <= 0.001) {
    return { dx: 0, dy: 0 }
  }

  if (len > 1) {
    return { dx: dx / len, dy: dy / len }
  }

  return { dx, dy }
}

export const applyThumbstickDeadzone = (
  rawDx: number,
  rawDy: number,
  axis: ThumbstickAxis = "both",
): ThumbstickVector => {
  const constrained = applyThumbstickAxis({ dx: rawDx, dy: rawDy }, axis)

  if (Math.hypot(constrained.dx, constrained.dy) < THUMBSTICK_DEADZONE) {
    return { dx: 0, dy: 0 }
  }

  return normalizeThumbstickVector(constrained.dx, constrained.dy)
}

export const shouldEmitThumbstickMove = (
  last: { dx: number; dy: number; timeMs: number },
  next: ThumbstickVector,
  nowMs: number,
): boolean => {
  const isStop = next.dx === 0 && next.dy === 0
  const wasStop = last.dx === 0 && last.dy === 0

  if (isStop && wasStop) {
    return false
  }

  if (isStop || wasStop) {
    return true
  }

  const delta = Math.hypot(next.dx - last.dx, next.dy - last.dy)

  if (delta > 0.35) {
    return true
  }

  const lastLen = Math.hypot(last.dx, last.dy)
  const nextLen = Math.hypot(next.dx, next.dy)
  const dot =
    lastLen > 0.001 && nextLen > 0.001
      ? (last.dx * next.dx + last.dy * next.dy) / (lastLen * nextLen)
      : 1

  if (dot < 0.75) {
    return true
  }

  return nowMs - last.timeMs >= THUMBSTICK_THROTTLE_MS
}

export const mapThumbstickKey = (key: string): string | null => {
  const lower = key.toLowerCase()

  if (
    lower === "arrowup" ||
    lower === "arrowdown" ||
    lower === "arrowleft" ||
    lower === "arrowright" ||
    lower === "w" ||
    lower === "a" ||
    lower === "s" ||
    lower === "d"
  ) {
    return lower
  }

  return null
}

export const readThumbstickKeys = (
  keys: Set<string>,
  axis: ThumbstickAxis = "both",
): ThumbstickVector => {
  let dx = 0
  let dy = 0

  if (keys.has("arrowleft") || keys.has("a")) {
    dx -= 1
  }

  if (keys.has("arrowright") || keys.has("d")) {
    dx += 1
  }

  if (keys.has("arrowup") || keys.has("w")) {
    dy -= 1
  }

  if (keys.has("arrowdown") || keys.has("s")) {
    dy += 1
  }

  const constrained = applyThumbstickAxis({ dx, dy }, axis)

  return normalizeThumbstickVector(constrained.dx, constrained.dy)
}

const isEditableTarget = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) {
    return false
  }

  const { tagName } = target

  return (
    tagName === "INPUT" ||
    tagName === "TEXTAREA" ||
    tagName === "SELECT" ||
    target.isContentEditable
  )
}

const isInsideButton = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest("button") !== null

export const useVirtualThumbstick = (options: UseVirtualThumbstickOptions) => {
  const { containerRef, onMove, enabled = true, axis = "both" } = options
  const onMoveRef = useRef(onMove)
  const pointerIdRef = useRef<number | null>(null)
  const dragOriginRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 })
  const keysRef = useRef<Set<string>>(new Set())
  const hasMovedRef = useRef(false)
  const lastSentRef = useRef<{ dx: number; dy: number; timeMs: number }>({
    dx: 0,
    dy: 0,
    timeMs: -Infinity,
  })
  const [visual, setVisual] = useState<ThumbstickVisual>({
    active: false,
    dx: 0,
    dy: 0,
  })
  const [hasMoved, setHasMoved] = useState(false)

  useEffect(() => {
    onMoveRef.current = onMove
  }, [onMove])

  const markMoved = useCallback(() => {
    if (!hasMovedRef.current) {
      hasMovedRef.current = true
      setHasMoved(true)
    }
  }, [])

  const emitVector = useCallback((next: ThumbstickVector, force = false) => {
    const now = performance.now()

    if (force || shouldEmitThumbstickMove(lastSentRef.current, next, now)) {
      lastSentRef.current = { dx: next.dx, dy: next.dy, timeMs: now }
      onMoveRef.current(next)
    }
  }, [])

  const applyDragPoint = useCallback(
    (clientX: number, clientY: number) => {
      let deltaX = clientX - dragOriginRef.current.x
      let deltaY = clientY - dragOriginRef.current.y
      const dist = Math.hypot(deltaX, deltaY)
      const leash = THUMBSTICK_DRAG_RADIUS * THUMBSTICK_LEASH_MULTIPLIER

      if (dist > leash) {
        const pull = leash / dist

        dragOriginRef.current = {
          x: clientX - deltaX * pull,
          y: clientY - deltaY * pull,
        }
        deltaX *= pull
        deltaY *= pull
      }

      const vec = applyThumbstickDeadzone(
        deltaX / THUMBSTICK_DRAG_RADIUS,
        deltaY / THUMBSTICK_DRAG_RADIUS,
        axis,
      )

      if (vec.dx !== 0 || vec.dy !== 0) {
        markMoved()
      }

      setVisual({ active: true, dx: vec.dx, dy: vec.dy })
      emitVector(vec)
    },
    [axis, emitVector, markMoved],
  )

  const reset = useCallback(() => {
    pointerIdRef.current = null
    keysRef.current.clear()
    setVisual({ active: false, dx: 0, dy: 0 })

    if (lastSentRef.current.dx !== 0 || lastSentRef.current.dy !== 0) {
      emitVector({ dx: 0, dy: 0 }, true)
    }
  }, [emitVector])

  useEffect(() => {
    if (!enabled) {
      reset()
    }
  }, [enabled, reset])

  useEffect(
    () => () => {
      if (lastSentRef.current.dx !== 0 || lastSentRef.current.dy !== 0) {
        onMoveRef.current({ dx: 0, dy: 0 })
        lastSentRef.current = { dx: 0, dy: 0, timeMs: performance.now() }
      }
    },
    [],
  )

  useEffect(() => {
    const container = containerRef.current

    if (!container || typeof window === "undefined") {
      return undefined
    }

    const handleTouchStart = (event: TouchEvent) => {
      if (event.touches.length > 1) {
        event.preventDefault()
      }
    }

    const handleTouchMove = (event: TouchEvent) => {
      if (!enabled || isInsideButton(event.target)) {
        return
      }

      event.preventDefault()
    }

    const handleGesture = (event: Event) => {
      event.preventDefault()
    }

    container.addEventListener("touchstart", handleTouchStart, {
      passive: false,
    })
    container.addEventListener("touchmove", handleTouchMove, { passive: false })
    container.addEventListener("gesturestart", handleGesture, { passive: false })
    container.addEventListener("gesturechange", handleGesture, {
      passive: false,
    })

    return () => {
      container.removeEventListener("touchstart", handleTouchStart)
      container.removeEventListener("touchmove", handleTouchMove)
      container.removeEventListener("gesturestart", handleGesture)
      container.removeEventListener("gesturechange", handleGesture)
    }
  }, [containerRef, enabled])

  useEffect(() => {
    if (!enabled || typeof window === "undefined") {
      return undefined
    }

    const syncKeys = () => {
      if (pointerIdRef.current !== null) {
        return
      }

      const vec = readThumbstickKeys(keysRef.current, axis)

      if (vec.dx !== 0 || vec.dy !== 0) {
        markMoved()
      }

      setVisual({
        active: vec.dx !== 0 || vec.dy !== 0,
        dx: vec.dx,
        dy: vec.dy,
      })
      emitVector(vec)
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (isEditableTarget(event.target)) {
        return
      }

      const mapped = mapThumbstickKey(event.key)

      if (!mapped) {
        return
      }

      if (mapped.startsWith("arrow")) {
        event.preventDefault()
      }

      if (event.repeat) {
        return
      }

      if (!keysRef.current.has(mapped)) {
        keysRef.current.add(mapped)
        syncKeys()
      }
    }

    const handleKeyUp = (event: KeyboardEvent) => {
      const mapped = mapThumbstickKey(event.key)

      if (!mapped) {
        return
      }

      if (keysRef.current.delete(mapped)) {
        syncKeys()
      }
    }

    const handleWindowPointerMove = (event: globalThis.PointerEvent) => {
      if (pointerIdRef.current !== event.pointerId) {
        return
      }

      applyDragPoint(event.clientX, event.clientY)
    }

    const handleWindowPointerEnd = (event: globalThis.PointerEvent) => {
      if (pointerIdRef.current !== event.pointerId) {
        return
      }

      pointerIdRef.current = null
      setVisual({ active: false, dx: 0, dy: 0 })
      emitVector({ dx: 0, dy: 0 }, true)
    }

    window.addEventListener("keydown", handleKeyDown)
    window.addEventListener("keyup", handleKeyUp)
    window.addEventListener("blur", reset)
    window.addEventListener("pointermove", handleWindowPointerMove)
    window.addEventListener("pointerup", handleWindowPointerEnd)
    window.addEventListener("pointercancel", handleWindowPointerEnd)

    return () => {
      window.removeEventListener("keydown", handleKeyDown)
      window.removeEventListener("keyup", handleKeyUp)
      window.removeEventListener("blur", reset)
      window.removeEventListener("pointermove", handleWindowPointerMove)
      window.removeEventListener("pointerup", handleWindowPointerEnd)
      window.removeEventListener("pointercancel", handleWindowPointerEnd)
    }
  }, [applyDragPoint, axis, enabled, emitVector, markMoved, reset])

  const handlePointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (
      !enabled ||
      isInsideButton(event.target) ||
      (event.pointerType === "mouse" && event.button !== 0)
    ) {
      return
    }

    event.preventDefault()

    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // Ignore pointer capture errors in synthetic test environments.
    }

    pointerIdRef.current = event.pointerId
    dragOriginRef.current = { x: event.clientX, y: event.clientY }
    setVisual({ active: true, dx: 0, dy: 0 })
  }

  const handlePointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    if (pointerIdRef.current !== event.pointerId) {
      return
    }

    event.preventDefault()
    applyDragPoint(event.clientX, event.clientY)
  }

  const handlePointerEnd = (event: ReactPointerEvent<HTMLElement>) => {
    if (pointerIdRef.current !== event.pointerId) {
      return
    }

    pointerIdRef.current = null
    setVisual({ active: false, dx: 0, dy: 0 })
    emitVector({ dx: 0, dy: 0 }, true)
  }

  return {
    visual,
    hasMoved,
    reset,
    handlers: {
      onPointerDown: handlePointerDown,
      onPointerMove: handlePointerMove,
      onPointerUp: handlePointerEnd,
      onPointerCancel: handlePointerEnd,
    },
  }
}

export const VirtualThumbstickOverlay = ({
  visual,
  hasMoved = false,
  hint = "Drag anywhere to move",
}: VirtualThumbstickOverlayProps) => {
  const mag = Math.hypot(visual.dx, visual.dy)
  const isMoving = mag > THUMBSTICK_DEADZONE
  const angleDeg = isMoving
    ? (Math.atan2(visual.dy, visual.dx) * 180) / Math.PI
    : 0
  const scaleX = isMoving ? 1 + mag * 0.16 : 1
  const scaleY = isMoving ? 1 - mag * 0.08 : 1

  return (
    <div className="pointer-events-none absolute bottom-4 left-1/2 z-20 flex -translate-x-1/2 flex-col items-center gap-1.5">
      <div className="relative flex h-24 w-24 items-center justify-center">
        <span className="absolute top-1.5 h-1.5 w-0.5 rounded-full bg-white/35" />
        <span className="absolute bottom-1.5 h-1.5 w-0.5 rounded-full bg-white/35" />
        <span className="absolute left-1.5 h-0.5 w-1.5 rounded-full bg-white/35" />
        <span className="absolute right-1.5 h-0.5 w-1.5 rounded-full bg-white/35" />
        <div
          className={`absolute inset-0 rounded-full border-2 bg-slate-950/25 backdrop-blur-[2px] transition-transform duration-75 ${
            isMoving
              ? "border-r-[3px] border-cyan-200/35 border-r-cyan-300 shadow-[8px_0_16px_-4px_rgba(34,211,238,0.8)]"
              : "border-white/30"
          }`}
          style={{
            transform: `rotate(${angleDeg}deg) scaleX(${scaleX}) scaleY(${scaleY})`,
          }}
        />
        <div
          className={`h-11 w-11 rounded-full border-2 transition-colors ${
            visual.active
              ? "border-cyan-200 bg-cyan-400/90 shadow-[0_0_20px_rgba(34,211,238,0.75)]"
              : "border-amber-200/70 bg-white/30 shadow-md backdrop-blur-[2px]"
          }`}
          style={{
            transform: `translate(${visual.dx * THUMBSTICK_NUB_OFFSET}px, ${visual.dy * THUMBSTICK_NUB_OFFSET}px)`,
          }}
        />
      </div>

      {hint && (
        <span
          className={`rounded-full bg-slate-950/55 px-2.5 py-0.5 text-[11px] font-bold tracking-wide text-white/85 backdrop-blur-[2px] transition-opacity duration-300 ${
            hasMoved ? "opacity-0" : "opacity-100"
          }`}
        >
          {hint}
        </span>
      )}
    </div>
  )
}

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
  originX?: number | null
  originY?: number | null
  sizePx?: number
}

export interface DpadArmHighlights {
  up: boolean
  down: boolean
  left: boolean
  right: boolean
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

export const THUMBSTICK_BASE_SIZE = 112

export const THUMBSTICK_MIN_SIZE = 72

export const THUMBSTICK_MAX_SIZE = 112

export const THUMBSTICK_CONTAINER_SCALE = 0.18

export const THUMBSTICK_DRAG_RADIUS = 42

export const THUMBSTICK_LEASH_MULTIPLIER = 1.35

export const THUMBSTICK_NUB_OFFSET = 24

export const THUMBSTICK_DEADZONE = 0.08

export const THUMBSTICK_THROTTLE_MS = 67

export const DPAD_ARM_THRESHOLD = 0.25

export const DPAD_EDGE_MARGIN = 56

export interface ThumbstickMetrics {
  sizePx: number
  edgeMargin: number
  dragRadius: number
}

export const computeThumbstickMetrics = (
  width: number,
  height: number,
): ThumbstickMetrics => {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    return {
      sizePx: THUMBSTICK_BASE_SIZE,
      edgeMargin: DPAD_EDGE_MARGIN,
      dragRadius: THUMBSTICK_DRAG_RADIUS,
    }
  }

  const minDim = Math.min(width, height)
  const sizePx = Math.min(
    THUMBSTICK_MAX_SIZE,
    Math.max(
      THUMBSTICK_MIN_SIZE,
      Math.round(minDim * THUMBSTICK_CONTAINER_SCALE),
    ),
  )
  const scale = sizePx / THUMBSTICK_BASE_SIZE

  return {
    sizePx,
    edgeMargin: sizePx / 2,
    dragRadius: Math.max(1, Math.round(THUMBSTICK_DRAG_RADIUS * scale)),
  }
}

const getElementLayoutAndScale = (el: HTMLElement, rect: DOMRect) => {
  const width = el.clientWidth > 0 ? el.clientWidth : rect.width
  const height = el.clientHeight > 0 ? el.clientHeight : rect.height
  const scaleX = width > 0 && rect.width > 0 ? rect.width / width : 1
  const scaleY = height > 0 && rect.height > 0 ? rect.height / height : 1

  return { width, height, scaleX, scaleY }
}

const ARROW_NEUTRAL_FILL = "#475569"

const ARROW_ACTIVE_FILL = "#6d4aff"

export const getDpadArmHighlights = (
  dx: number,
  dy: number,
): DpadArmHighlights => ({
  up: dy <= -DPAD_ARM_THRESHOLD,
  down: dy >= DPAD_ARM_THRESHOLD,
  left: dx <= -DPAD_ARM_THRESHOLD,
  right: dx >= DPAD_ARM_THRESHOLD,
})

export const clampDpadOrigin = (point: {
  x: number
  y: number
  width: number
  height: number
  edgeMargin?: number
}): { x: number; y: number } => {
  const { x, y, width, height, edgeMargin = DPAD_EDGE_MARGIN } = point

  const clampedX =
    width <= edgeMargin * 2
      ? width / 2
      : Math.min(width - edgeMargin, Math.max(edgeMargin, x))
  const clampedY =
    height <= edgeMargin * 2
      ? height / 2
      : Math.min(height - edgeMargin, Math.max(edgeMargin, y))

  return { x: clampedX, y: clampedY }
}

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
  const touchOriginRef = useRef<{ x: number | null; y: number | null }>({
    x: null,
    y: null,
  })
  const keysRef = useRef<Set<string>>(new Set())
  const hasMovedRef = useRef(false)
  const metricsRef = useRef<ThumbstickMetrics>(computeThumbstickMetrics(0, 0))
  const scaleRef = useRef<{ x: number; y: number }>({ x: 1, y: 1 })
  const lastSentRef = useRef<{ dx: number; dy: number; timeMs: number }>({
    dx: 0,
    dy: 0,
    timeMs: -Infinity,
  })
  const [visual, setVisual] = useState<ThumbstickVisual>({
    active: false,
    dx: 0,
    dy: 0,
    originX: null,
    originY: null,
    sizePx: THUMBSTICK_BASE_SIZE,
  })
  const [hasMoved, setHasMoved] = useState(false)

  useEffect(() => {
    onMoveRef.current = onMove
  }, [onMove])

  useEffect(() => {
    const container = containerRef.current

    if (!container || typeof window === "undefined") {
      return undefined
    }

    const syncMetrics = () => {
      const rect = container.getBoundingClientRect()
      const { width, height, scaleX, scaleY } = getElementLayoutAndScale(
        container,
        rect,
      )
      scaleRef.current = { x: scaleX, y: scaleY }
      const next = computeThumbstickMetrics(width, height)

      if (
        next.sizePx === metricsRef.current.sizePx &&
        next.edgeMargin === metricsRef.current.edgeMargin &&
        next.dragRadius === metricsRef.current.dragRadius
      ) {
        return
      }

      metricsRef.current = next
      setVisual((prev) =>
        prev.sizePx === next.sizePx ? prev : { ...prev, sizePx: next.sizePx },
      )
    }

    syncMetrics()

    if (typeof ResizeObserver === "undefined") {
      return undefined
    }

    const observer = new ResizeObserver(syncMetrics)
    observer.observe(container)

    return () => {
      observer.disconnect()
    }
  }, [containerRef])

  const markMoved = useCallback(() => {
    if (!hasMovedRef.current) {
      hasMovedRef.current = true
      setHasMoved(true)
    }
  }, [])

  const resolveContainerOrigin = useCallback(
    (
      clientX: number,
      clientY: number,
    ): { x: number | null; y: number | null } => {
      const container = containerRef.current
      const rect = container?.getBoundingClientRect()

      if (!container || !rect || rect.width <= 0 || rect.height <= 0) {
        return { x: null, y: null }
      }

      const { width, height, scaleX, scaleY } = getElementLayoutAndScale(
        container,
        rect,
      )
      scaleRef.current = { x: scaleX, y: scaleY }
      const metrics = computeThumbstickMetrics(width, height)
      metricsRef.current = metrics

      return clampDpadOrigin({
        x: (clientX - rect.left) / scaleX,
        y: (clientY - rect.top) / scaleY,
        width,
        height,
        edgeMargin: metrics.edgeMargin,
      })
    },
    [containerRef],
  )

  const emitVector = useCallback((next: ThumbstickVector, force = false) => {
    const now = performance.now()

    if (force || shouldEmitThumbstickMove(lastSentRef.current, next, now)) {
      lastSentRef.current = { dx: next.dx, dy: next.dy, timeMs: now }
      onMoveRef.current(next)
    }
  }, [])

  const applyDragPoint = useCallback(
    (clientX: number, clientY: number) => {
      // Keep the joystick base anchored where the player first touched until release.
      const deltaX = (clientX - dragOriginRef.current.x) / scaleRef.current.x
      const deltaY = (clientY - dragOriginRef.current.y) / scaleRef.current.y
      const { dragRadius, sizePx } = metricsRef.current
      const vec = applyThumbstickDeadzone(
        deltaX / dragRadius,
        deltaY / dragRadius,
        axis,
      )

      if (vec.dx !== 0 || vec.dy !== 0) {
        markMoved()
      }

      setVisual({
        active: true,
        dx: vec.dx,
        dy: vec.dy,
        originX: touchOriginRef.current.x,
        originY: touchOriginRef.current.y,
        sizePx,
      })
      emitVector(vec)
    },
    [axis, emitVector, markMoved],
  )

  const reset = useCallback(() => {
    pointerIdRef.current = null
    touchOriginRef.current = { x: null, y: null }
    keysRef.current.clear()
    setVisual({
      active: false,
      dx: 0,
      dy: 0,
      originX: null,
      originY: null,
      sizePx: metricsRef.current.sizePx,
    })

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
    container.addEventListener("gesturestart", handleGesture, {
      passive: false,
    })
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
        originX: null,
        originY: null,
        sizePx: metricsRef.current.sizePx,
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
      touchOriginRef.current = { x: null, y: null }
      setVisual({
        active: false,
        dx: 0,
        dy: 0,
        originX: null,
        originY: null,
        sizePx: metricsRef.current.sizePx,
      })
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
    const origin = resolveContainerOrigin(event.clientX, event.clientY)

    touchOriginRef.current = origin
    setVisual({
      active: true,
      dx: 0,
      dy: 0,
      originX: origin.x,
      originY: origin.y,
      sizePx: metricsRef.current.sizePx,
    })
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
    touchOriginRef.current = { x: null, y: null }
    setVisual({
      active: false,
      dx: 0,
      dy: 0,
      originX: null,
      originY: null,
      sizePx: metricsRef.current.sizePx,
    })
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
  const isFloating =
    visual.active &&
    typeof visual.originX === "number" &&
    typeof visual.originY === "number"
  const sizePx = visual.sizePx ?? THUMBSTICK_BASE_SIZE
  const arms = getDpadArmHighlights(visual.dx, visual.dy)
  const idlePositionClass =
    sizePx < 92
      ? "bottom-2.5 left-1/2 -translate-x-1/2"
      : "bottom-4 left-1/2 -translate-x-1/2"
  const positionClass = isFloating ? "" : idlePositionClass
  const showHint = Boolean(hint) && !hasMoved && !isFloating
  const knobX = visual.dx * THUMBSTICK_NUB_OFFSET
  const knobY = visual.dy * THUMBSTICK_NUB_OFFSET

  return (
    <div
      style={
        isFloating
          ? {
              left: visual.originX ?? 0,
              top: visual.originY ?? 0,
              transform: "translate(-50%, -50%)",
            }
          : undefined
      }
      className={`pointer-events-none absolute z-20 flex flex-col items-center gap-1.5 opacity-40 ${positionClass}`}
    >
      <svg
        viewBox="0 0 112 112"
        aria-hidden="true"
        style={{ width: sizePx, height: sizePx }}
        className="overflow-visible drop-shadow-[0_6px_14px_rgba(0,0,0,0.3)]"
      >
        {/* Recessed translucent dark socket */}
        <circle cx="56" cy="56" r="31" fill="rgba(71, 85, 105, 0.72)" />
        <circle cx="56" cy="56" r="24" fill="rgba(51, 65, 85, 0.82)" />

        {/* Frosted translucent white outer ring */}
        <circle
          cx="56"
          cy="56"
          r="42"
          fill="none"
          stroke="rgba(255, 255, 255, 0.95)"
          strokeWidth="22"
        />

        {/* Cardinal directional triangles inside the outer ring */}
        <polygon
          points="56,9 50,18 62,18"
          strokeLinejoin="round"
          fill={arms.up ? ARROW_ACTIVE_FILL : ARROW_NEUTRAL_FILL}
        />
        <polygon
          points="56,103 50,94 62,94"
          strokeLinejoin="round"
          fill={arms.down ? ARROW_ACTIVE_FILL : ARROW_NEUTRAL_FILL}
        />
        <polygon
          points="9,56 18,50 18,62"
          strokeLinejoin="round"
          fill={arms.left ? ARROW_ACTIVE_FILL : ARROW_NEUTRAL_FILL}
        />
        <polygon
          points="103,56 94,50 94,62"
          strokeLinejoin="round"
          fill={arms.right ? ARROW_ACTIVE_FILL : ARROW_NEUTRAL_FILL}
        />

        {/* Translucent purple joystick knob */}
        <g style={{ transform: `translate(${knobX}px, ${knobY}px)` }}>
          <circle
            cx="56"
            cy="56"
            r="23"
            fill="rgba(116, 86, 245, 0.96)"
            stroke="rgba(233, 226, 255, 0.98)"
            strokeWidth="2.5"
          />
          <circle
            cx="56"
            cy="56"
            r="15.5"
            fill="rgba(99, 66, 238, 0.92)"
            stroke="rgba(255, 255, 255, 0.7)"
            strokeWidth="1.75"
          />
          <path
            d="M 45 48 A 13 13 0 0 1 60 43"
            fill="none"
            stroke="rgba(255, 255, 255, 0.75)"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </g>
      </svg>

      {showHint && (
        <span className="rounded-full bg-slate-950/55 px-2.5 py-0.5 text-[11px] font-bold tracking-wide text-white/85 backdrop-blur-[2px]">
          {hint}
        </span>
      )}
    </div>
  )
}

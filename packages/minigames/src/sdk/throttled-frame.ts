import { useEffect, useRef, useState } from "react"

export const DEFAULT_HUD_FRAME_INTERVAL_MS = 250

export interface ThrottledFrameSchedulerOptions<T> {
  intervalMs?: number
  getPhase?: (_frame: T) => unknown
  now?: () => number
  onCommit: (_frame: T) => void
}

export interface ThrottledFrameScheduler<T> {
  push: (_frame: T) => void
  cancel: () => void
}

export const createThrottledFrameScheduler = <T>(
  options: ThrottledFrameSchedulerOptions<T>,
): ThrottledFrameScheduler<T> => {
  const intervalMs = options.intervalMs ?? DEFAULT_HUD_FRAME_INTERVAL_MS
  const nowFn = options.now ?? (() => performance.now())
  let hasCommitted = false
  let lastCommittedAt = 0
  let lastPhase: unknown = undefined
  let pendingFrame: { value: T } | null = null
  let flushTimer: ReturnType<typeof setTimeout> | null = null

  const clearTimer = () => {
    if (flushTimer !== null) {
      clearTimeout(flushTimer)
      flushTimer = null
    }
  }

  const commit = (frame: T, timestamp: number) => {
    clearTimer()
    pendingFrame = null
    hasCommitted = true
    lastCommittedAt = timestamp
    lastPhase = options.getPhase ? options.getPhase(frame) : undefined
    options.onCommit(frame)
  }

  const push = (frame: T) => {
    const now = nowFn()
    const nextPhase = options.getPhase ? options.getPhase(frame) : undefined
    const phaseChanged = hasCommitted && nextPhase !== lastPhase
    const elapsed = now - lastCommittedAt

    if (!hasCommitted || phaseChanged || elapsed >= intervalMs) {
      commit(frame, now)

      return
    }

    pendingFrame = { value: frame }
    flushTimer ??= setTimeout(
      () => {
        flushTimer = null

        if (pendingFrame !== null) {
          commit(pendingFrame.value, nowFn())
        }
      },
      Math.max(0, intervalMs - elapsed),
    )
  }

  const cancel = () => {
    clearTimer()
    pendingFrame = null
  }

  return { push, cancel }
}

export interface UseThrottledFrameOptions<T> {
  onEvent: (
    _event: string,
    _handler: (_payload: unknown) => void,
  ) => () => void
  event?: string
  isFrame: (_payload: unknown) => _payload is T
  onFrame?: (_frame: T) => void
  getPhase?: (_frame: T) => unknown
  intervalMs?: number
}

export const useThrottledFrame = <T>(
  options: UseThrottledFrameOptions<T>,
): T | null => {
  const {
    onEvent,
    event = "frame",
    isFrame,
    onFrame,
    getPhase,
    intervalMs = DEFAULT_HUD_FRAME_INTERVAL_MS,
  } = options
  const [frame, setFrame] = useState<T | null>(null)
  const isFrameRef = useRef(isFrame)
  const onFrameRef = useRef(onFrame)
  const getPhaseRef = useRef(getPhase)

  useEffect(() => {
    isFrameRef.current = isFrame
  }, [isFrame])

  useEffect(() => {
    onFrameRef.current = onFrame
  }, [onFrame])

  useEffect(() => {
    getPhaseRef.current = getPhase
  }, [getPhase])

  useEffect(() => {
    const scheduler = createThrottledFrameScheduler<T>({
      intervalMs,
      getPhase: (next) => getPhaseRef.current?.(next),
      onCommit: (next) => {
        setFrame(next)
      },
    })

    const off = onEvent(event, (payload) => {
      if (!isFrameRef.current(payload)) {
        return
      }

      onFrameRef.current?.(payload)
      scheduler.push(payload)
    })

    return () => {
      scheduler.cancel()
      off()
    }
  }, [onEvent, event, intervalMs])

  return frame
}

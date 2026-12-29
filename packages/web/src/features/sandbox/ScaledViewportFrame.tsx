import clsx from "clsx"
import {
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react"

export type TabletDensityId = "1.5x" | "2x" | "1x"

export interface TabletDensityPreset {
  id: TabletDensityId
  label: string
  logicalWidth: number
  logicalHeight: number
  physicalLabel: string
}

export const TABLET_DENSITY_PRESETS: Record<
  TabletDensityId,
  TabletDensityPreset
> = {
  "1.5x": {
    id: "1.5x",
    label: "1.5×",
    logicalWidth: 1280,
    logicalHeight: 800,
    physicalLabel: "1920×1200",
  },
  "2x": {
    id: "2x",
    label: "2×",
    logicalWidth: 960,
    logicalHeight: 600,
    physicalLabel: "1920×1200",
  },
  "1x": {
    id: "1x",
    label: "1×",
    logicalWidth: 1920,
    logicalHeight: 1200,
    physicalLabel: "1920×1200",
  },
}

export const TABLET_DENSITY_ORDER: readonly TabletDensityId[] = [
  "1.5x",
  "2x",
  "1x",
]

export const PROJECTOR_VIEWPORT = {
  width: 1920,
  height: 1080,
} as const

export const PHONE_VIEWPORT = {
  width: 390,
  height: 694,
} as const

export type DeviceChrome = "projector" | "tablet" | "phone"

const CHROME_ALLOWANCE: Record<DeviceChrome, { x: number; y: number }> = {
  projector: { x: 10, y: 10 },
  tablet: { x: 26, y: 12 },
  phone: { x: 16, y: 28 },
}

export interface FittedViewport {
  scale: number
  renderedWidth: number
  renderedHeight: number
}

export interface ComputeFittedViewportOptions {
  availableWidth: number
  availableHeight: number
  logicalWidth: number
  logicalHeight: number
}

export const computeFittedViewport = ({
  availableWidth,
  availableHeight,
  logicalWidth,
  logicalHeight,
}: ComputeFittedViewportOptions): FittedViewport => {
  if (
    availableWidth <= 0 ||
    availableHeight <= 0 ||
    logicalWidth <= 0 ||
    logicalHeight <= 0
  ) {
    return { scale: 0, renderedWidth: 0, renderedHeight: 0 }
  }

  const scale = Math.min(
    availableWidth / logicalWidth,
    availableHeight / logicalHeight,
  )

  return {
    scale,
    renderedWidth: Math.max(1, Math.floor(logicalWidth * scale)),
    renderedHeight: Math.max(1, Math.floor(logicalHeight * scale)),
  }
}

interface ScaledViewportFrameProps {
  logicalWidth: number
  logicalHeight: number
  chrome: DeviceChrome
  scrollable?: boolean
  onScaleChange?: (_scale: number) => void
  className?: string
  children: ReactNode
}

export const ScaledViewportFrame = ({
  logicalWidth,
  logicalHeight,
  chrome,
  scrollable = false,
  onScaleChange,
  className,
  children,
}: ScaledViewportFrameProps) => {
  const outerRef = useRef<HTMLDivElement>(null)
  const lastReportedScaleRef = useRef<number>(-1)
  const [size, setSize] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  })

  useLayoutEffect(() => {
    const el = outerRef.current

    if (!el) {
      return undefined
    }

    const measure = () => {
      const nextWidth = el.clientWidth
      const nextHeight = el.clientHeight

      setSize((prev) =>
        prev.width === nextWidth && prev.height === nextHeight
          ? prev
          : { width: nextWidth, height: nextHeight },
      )
    }

    measure()

    if (typeof ResizeObserver === "undefined") {
      return undefined
    }

    const observer = new ResizeObserver(measure)
    observer.observe(el)

    return () => {
      observer.disconnect()
    }
  }, [])

  const allowance = CHROME_ALLOWANCE[chrome]
  const fitted = computeFittedViewport({
    availableWidth: Math.max(0, size.width - allowance.x),
    availableHeight: Math.max(0, size.height - allowance.y),
    logicalWidth,
    logicalHeight,
  })

  useEffect(() => {
    if (!onScaleChange) {
      return
    }

    const rounded = Math.round(fitted.scale * 1000) / 1000

    if (rounded !== lastReportedScaleRef.current) {
      lastReportedScaleRef.current = rounded
      onScaleChange(fitted.scale)
    }
  }, [fitted.scale, onScaleChange])

  const hasSpace = fitted.renderedWidth > 0 && fitted.renderedHeight > 0

  const stageStyle = {
    width: logicalWidth,
    height: logicalHeight,
    transform: hasSpace ? `scale(${fitted.scale})` : "scale(0.01)",
    transformOrigin: "top left",
  } as const

  const stageNode = (
    <div
      style={stageStyle}
      className={clsx(
        "flex flex-col [&>*]:max-h-full",
        scrollable ? "overflow-y-auto" : "overflow-hidden",
      )}
    >
      {children}
    </div>
  )

  const clipStyle = hasSpace
    ? { width: fitted.renderedWidth, height: fitted.renderedHeight }
    : { width: 1, height: 1 }

  const renderBezel = () => {
    if (chrome === "phone") {
      return (
        <div
          className={clsx(
            "flex shrink-0 flex-col rounded-[22px] border border-zinc-700/90 bg-zinc-950 px-1.5 pt-2.5 pb-1.5 shadow-[0_12px_32px_rgba(0,0,0,0.6)] ring-1 ring-white/10",
            !hasSpace && "invisible",
          )}
        >
          <div
            aria-hidden="true"
            className="mx-auto mb-1.5 h-1 w-10 rounded-full bg-zinc-700/80"
          />
          <div
            style={clipStyle}
            className="relative overflow-hidden rounded-[14px] border border-white/10 bg-zinc-900"
          >
            {stageNode}
          </div>
        </div>
      )
    }

    if (chrome === "tablet") {
      return (
        <div
          className={clsx(
            "flex shrink-0 items-center gap-1.5 rounded-[18px] border border-zinc-700/90 bg-zinc-950 px-2 py-1 shadow-[0_12px_32px_rgba(0,0,0,0.6)] ring-1 ring-white/10",
            !hasSpace && "invisible",
          )}
        >
          <div
            aria-hidden="true"
            className="h-1.5 w-1.5 shrink-0 rounded-full bg-zinc-700/90"
          />
          <div
            style={clipStyle}
            className="relative overflow-hidden rounded-[10px] border border-white/10 bg-zinc-900"
          >
            {stageNode}
          </div>
          <div
            aria-hidden="true"
            className="h-8 w-0.5 shrink-0 rounded-full bg-zinc-700/80"
          />
        </div>
      )
    }

    return (
      <div
        className={clsx(
          "flex shrink-0 flex-col rounded-xl border border-zinc-700/90 bg-zinc-950 p-1 shadow-[0_12px_36px_rgba(0,0,0,0.6)] ring-1 ring-white/10",
          !hasSpace && "invisible",
        )}
      >
        <div
          style={clipStyle}
          className="relative overflow-hidden rounded-lg border border-white/10 bg-zinc-900"
        >
          {stageNode}
        </div>
      </div>
    )
  }

  return (
    <div
      ref={outerRef}
      className={clsx(
        "flex min-h-0 min-w-0 flex-1 items-center justify-center overflow-hidden",
        className,
      )}
    >
      {renderBezel()}
    </div>
  )
}

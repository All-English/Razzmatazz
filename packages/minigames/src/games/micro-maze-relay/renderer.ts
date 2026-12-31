import { drawAvatar, preloadAvatarAssets } from "../../sdk/client-types"
import {
  getGateOtherCell,
  hasWall,
  type GridCell,
  type MazeStage,
} from "./maze"
import {
  getRunnerColor,
  SPRITE_PATHS,
  type FacingDir,
  type PlayerFrameState,
} from "./shared"

const INK_COLOR = "#1E293B"
const LAWN_BASE = "#7BE495"
const LAWN_STRIPE = "#67D986"
const TILE_LIGHT = "#FEF3C7"
const TILE_WARM = "#FDE68A"
const TILE_GROUT = "#E7C66C"
const HEDGE_SHADOW = "rgba(20, 83, 45, 0.24)"
const HEDGE_DARK = "#15803D"
const HEDGE_TOP = "#22C55E"
const HEDGE_HIGHLIGHT = "#4ADE80"
const STONE_PATH = "#FDE68A"
const STONE_BORDER = "#D97706"

const BLOSSOM_COLORS = ["#FDE047", "#FDA4AF", "#FFFFFF", "#FDBA74"] as const
const CONFETTI_COLORS = [
  "#FACC15",
  "#38BDF8",
  "#34D399",
  "#FB7185",
  "#A78BFA",
  "#F8FAFC",
] as const

export const MAX_STAGE_AVATARS = 10

export const MAX_COURTYARD_AVATARS = 8

export interface CullBounds {
  minX: number
  maxX: number
  minY: number
  maxY: number
}

export interface FxParticle {
  x: number
  y: number
  vx: number
  vy: number
  size: number
  age: number
  maxAge: number
  color: string
  shape: "circle" | "spark"
}

export interface ConfettiPiece {
  x: number
  y: number
  vx: number
  vy: number
  w: number
  h: number
  rot: number
  spin: number
  color: string
}

export interface StageBoxLayout {
  index: number
  x: number
  y: number
  w: number
  h: number
  cellSize: number
  row: number
}

export interface CourtyardLayout {
  x: number
  y: number
  w: number
  h: number
  cx: number
  cy: number
  radius: number
  fountainRadius: number
}

export interface HostRelayLayout {
  width: number
  height: number
  stages: StageBoxLayout[]
  courtyard: CourtyardLayout
}

export interface RunnerTrailPoint {
  stageIndex: number
  x: number
  y: number
  age: number
}

export interface DrawStageDynamicOptions {
  ctx: CanvasRenderingContext2D
  stage: MazeStage
  cellSize: number
  timeSec: number
  unlockedGate: boolean
  keyPicked: boolean
  hasKey?: boolean
  isFinalStage?: boolean
  usedPads?: ReadonlySet<number>
  cullBounds?: CullBounds
}

export interface DrawPlayerRunnerOptions {
  ctx: CanvasRenderingContext2D
  avatarId?: string
  accessoryId?: string
  username: string
  x: number
  y: number
  size: number
  facing: FacingDir
  moving: boolean
  boosted: boolean
  stumble?: boolean
  hasKey: boolean
  timeSec: number
  colorIndex: number
  labelPosition?: "top" | "bottom"
  showLabel?: boolean
}

export interface RenderRunnerState extends PlayerFrameState {
  renderX: number
  renderY: number
}

export interface DrawHostWorldOptions {
  ctx: CanvasRenderingContext2D
  layout: HostRelayLayout
  stages: readonly MazeStage[]
  players: readonly RenderRunnerState[]
  trails: Map<string, RunnerTrailPoint[]>
  particles: readonly FxParticle[]
  confetti: readonly ConfettiPiece[]
  serverTimeMs: number
  timeSec: number
  phase: "countdown" | "racing" | "wrapping"
}

const spriteCache = new Map<string, HTMLImageElement>()

const hashCell = (seed: number, x: number, y: number): number => {
  let n = Math.imul(seed + 17, 374761393) + Math.imul(x + 11, 668265263)
  n += Math.imul(y + 23, 2147483647)
  n = (n ^ (n >>> 13)) >>> 0
  n = Math.imul(n, 1274126177) >>> 0

  return ((n ^ (n >>> 16)) >>> 0) / 4294967296
}

export const getOrLoadSprite = (url: string): HTMLImageElement | null => {
  if (typeof Image === "undefined") {
    return null
  }

  const existing = spriteCache.get(url)

  if (existing !== undefined) {
    return existing.complete && existing.naturalWidth > 0 ? existing : null
  }

  const img = new Image()
  img.decoding = "async"
  img.src = url
  spriteCache.set(url, img)

  return img.complete && img.naturalWidth > 0 ? img : null
}

export const preloadMazeAssets = (
  avatarIds?: string[],
  accessoryIds?: string[],
): void => {
  preloadAvatarAssets(avatarIds, accessoryIds)
  getOrLoadSprite(SPRITE_PATHS.goldenKey)
  getOrLoadSprite(SPRITE_PATHS.padlockGate)
  getOrLoadSprite(SPRITE_PATHS.speedPad)
  getOrLoadSprite(SPRITE_PATHS.courtyardTrophy)
  getOrLoadSprite(SPRITE_PATHS.lightningBoots)
  getOrLoadSprite(SPRITE_PATHS.compassStar)
}

const drawRoundedRect = (
  ctx: CanvasRenderingContext2D,
  rect: { x: number; y: number; w: number; h: number; r: number },
): void => {
  const { x, y, w, h } = rect
  const r = Math.min(rect.r, w * 0.5, h * 0.5)

  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.lineTo(x + w - r, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + r)
  ctx.lineTo(x + w, y + h - r)
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
  ctx.lineTo(x + r, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - r)
  ctx.lineTo(x, y + r)
  ctx.quadraticCurveTo(x, y, x + r, y)
  ctx.closePath()
}

interface IconDrawSpec {
  cx: number
  cy: number
  size: number
}

const drawKeyFallback = (
  ctx: CanvasRenderingContext2D,
  spec: IconDrawSpec,
): void => {
  const { cx, cy, size } = spec
  const r = size * 0.24

  ctx.save()
  ctx.translate(cx, cy)
  ctx.rotate(-0.45)
  ctx.lineJoin = "round"
  ctx.lineCap = "round"
  ctx.strokeStyle = INK_COLOR
  ctx.lineWidth = Math.max(1.8, size * 0.09)

  // Shaft and teeth
  ctx.fillStyle = "#FACC15"
  ctx.beginPath()
  ctx.rect(-size * 0.02, -size * 0.07, size * 0.36, size * 0.14)
  ctx.fill()
  ctx.stroke()

  ctx.fillRect(size * 0.17, size * 0.05, size * 0.08, size * 0.13)
  ctx.strokeRect(size * 0.17, size * 0.05, size * 0.08, size * 0.13)
  ctx.fillRect(size * 0.27, size * 0.05, size * 0.07, size * 0.1)
  ctx.strokeRect(size * 0.27, size * 0.05, size * 0.07, size * 0.1)

  // Bow ring
  ctx.beginPath()
  ctx.arc(-size * 0.14, 0, r, 0, Math.PI * 2)
  ctx.fillStyle = "#FDE047"
  ctx.fill()
  ctx.stroke()

  // Inner emerald gem
  ctx.beginPath()
  ctx.arc(-size * 0.14, 0, r * 0.45, 0, Math.PI * 2)
  ctx.fillStyle = "#10B981"
  ctx.fill()
  ctx.restore()
}

const drawSpeedPadFallback = (
  ctx: CanvasRenderingContext2D,
  spec: IconDrawSpec,
): void => {
  const { cx, cy, size } = spec
  const half = size * 0.4

  ctx.save()
  ctx.translate(cx, cy)
  drawRoundedRect(ctx, {
    x: -half,
    y: -half * 0.85,
    w: half * 2,
    h: half * 1.7,
    r: size * 0.16,
  })
  ctx.fillStyle = "#06B6D4"
  ctx.fill()
  ctx.lineWidth = Math.max(1.6, size * 0.07)
  ctx.strokeStyle = INK_COLOR
  ctx.stroke()

  // Double gold chevrons
  ctx.strokeStyle = "#FEF08A"
  ctx.lineWidth = Math.max(2, size * 0.1)
  ctx.lineCap = "round"
  ctx.lineJoin = "round"

  for (const ox of [-size * 0.12, size * 0.1]) {
    ctx.beginPath()
    ctx.moveTo(ox - size * 0.1, -size * 0.16)
    ctx.lineTo(ox + size * 0.06, 0)
    ctx.lineTo(ox - size * 0.1, size * 0.16)
    ctx.stroke()
  }

  ctx.restore()
}

const drawPadlockFallback = (
  ctx: CanvasRenderingContext2D,
  spec: IconDrawSpec,
): void => {
  const { cx, cy, size } = spec
  const bodyW = size * 0.56
  const bodyH = size * 0.42

  ctx.save()
  ctx.translate(cx, cy)
  ctx.lineWidth = Math.max(1.6, size * 0.09)
  ctx.strokeStyle = INK_COLOR

  // Shackle
  ctx.beginPath()
  ctx.arc(0, -bodyH * 0.25, bodyW * 0.3, Math.PI, 0)
  ctx.strokeStyle = "#CBD5E1"
  ctx.lineWidth = Math.max(2.6, size * 0.13)
  ctx.stroke()
  ctx.strokeStyle = INK_COLOR
  ctx.lineWidth = Math.max(1.2, size * 0.06)
  ctx.stroke()

  // Body
  drawRoundedRect(ctx, {
    x: -bodyW * 0.5,
    y: -bodyH * 0.25,
    w: bodyW,
    h: bodyH,
    r: size * 0.1,
  })
  ctx.fillStyle = "#F59E0B"
  ctx.fill()
  ctx.lineWidth = Math.max(1.6, size * 0.08)
  ctx.stroke()

  ctx.beginPath()
  ctx.arc(0, -bodyH * 0.03, size * 0.07, 0, Math.PI * 2)
  ctx.fillStyle = INK_COLOR
  ctx.fill()
  ctx.restore()
}

const drawTrophyFallback = (
  ctx: CanvasRenderingContext2D,
  spec: IconDrawSpec,
): void => {
  const { cx, cy, size } = spec
  ctx.save()
  ctx.translate(cx, cy)
  ctx.strokeStyle = INK_COLOR
  ctx.lineWidth = Math.max(1.8, size * 0.06)
  ctx.lineJoin = "round"

  // Base
  ctx.fillStyle = "#92400E"
  drawRoundedRect(ctx, {
    x: -size * 0.26,
    y: size * 0.25,
    w: size * 0.52,
    h: size * 0.13,
    r: size * 0.04,
  })
  ctx.fill()
  ctx.stroke()

  // Stem
  ctx.fillStyle = "#F59E0B"
  ctx.fillRect(-size * 0.09, size * 0.06, size * 0.18, size * 0.2)
  ctx.strokeRect(-size * 0.09, size * 0.06, size * 0.18, size * 0.2)

  // Cup
  ctx.beginPath()
  ctx.moveTo(-size * 0.28, -size * 0.28)
  ctx.lineTo(size * 0.28, -size * 0.28)
  ctx.quadraticCurveTo(size * 0.26, size * 0.1, 0, size * 0.1)
  ctx.quadraticCurveTo(-size * 0.26, size * 0.1, -size * 0.28, -size * 0.28)
  ctx.closePath()
  ctx.fillStyle = "#FACC15"
  ctx.fill()
  ctx.stroke()
  ctx.restore()
}

const drawSpriteOrFallback = (
  ctx: CanvasRenderingContext2D,
  spec: { url: string; cx: number; cy: number; size: number },
  fallback: () => void,
): void => {
  const img = getOrLoadSprite(spec.url)

  if (img !== null) {
    ctx.drawImage(
      img,
      spec.cx - spec.size * 0.5,
      spec.cy - spec.size * 0.5,
      spec.size,
      spec.size,
    )

    return
  }

  fallback()
}

export const drawLawnPattern = (
  ctx: CanvasRenderingContext2D,
  spec: { width: number; height: number; stripeWidth: number },
): void => {
  const { width, height, stripeWidth } = spec
  ctx.fillStyle = LAWN_BASE
  ctx.fillRect(0, 0, width, height)

  ctx.fillStyle = LAWN_STRIPE

  const step = Math.max(18, stripeWidth)

  for (let x = 0; x < width + height; x += step * 2) {
    ctx.beginPath()
    ctx.moveTo(x, 0)
    ctx.lineTo(x + step, 0)
    ctx.lineTo(x + step - height * 0.35, height)
    ctx.lineTo(x - height * 0.35, height)
    ctx.closePath()
    ctx.fill()
  }
}

interface HedgeSegment {
  x: number
  y: number
  w: number
  h: number
  seed: number
}

const collectHedgeSegments = (
  stage: MazeStage,
  metrics: { cellSize: number; padX: number; padY: number },
): HedgeSegment[] => {
  const { cellSize, padX, padY } = metrics
  const thick = Math.max(4, cellSize * 0.22)
  const halfT = thick * 0.5
  const segments: HedgeSegment[] = []

  // Merge contiguous horizontal wall edges into smooth unbroken hedge bars
  for (let y = 0; y <= stage.height; y += 1) {
    let runStart = -1

    for (let x = 0; x <= stage.width; x += 1) {
      let hasEdge = false

      if (x < stage.width) {
        const isGate =
          stage.gateEdge !== null &&
          ((stage.gateEdge.dir === "S" &&
            stage.gateEdge.x === x &&
            stage.gateEdge.y + 1 === y) ||
            (stage.gateEdge.dir === "N" &&
              stage.gateEdge.x === x &&
              stage.gateEdge.y === y))

        if (!isGate) {
          hasEdge =
            y === stage.height
              ? hasWall(stage, { x, y: stage.height - 1 }, "S")
              : hasWall(stage, { x, y }, "N")
        }
      }

      if (hasEdge && runStart === -1) {
        runStart = x
      } else if (!hasEdge && runStart !== -1) {
        const span = x - runStart

        segments.push({
          x: padX + runStart * cellSize - halfT,
          y: padY + y * cellSize - halfT,
          w: span * cellSize + thick,
          h: thick,
          seed: stage.index * 97 + runStart * 13 + y * 31,
        })
        runStart = -1
      }
    }
  }

  // Merge contiguous vertical wall edges into smooth unbroken hedge bars
  for (let x = 0; x <= stage.width; x += 1) {
    let runStart = -1

    for (let y = 0; y <= stage.height; y += 1) {
      let hasEdge = false

      if (y < stage.height) {
        const isGate =
          stage.gateEdge !== null &&
          ((stage.gateEdge.dir === "E" &&
            stage.gateEdge.x + 1 === x &&
            stage.gateEdge.y === y) ||
            (stage.gateEdge.dir === "W" &&
              stage.gateEdge.x === x &&
              stage.gateEdge.y === y))
        const isEntryNotch = x === 0 && y === stage.start.y
        const isExitNotch = x === stage.width && y === stage.exit.y

        if (!isGate && !isEntryNotch && !isExitNotch) {
          hasEdge =
            x === stage.width
              ? hasWall(stage, { x: stage.width - 1, y }, "E")
              : hasWall(stage, { x, y }, "W")
        }
      }

      if (hasEdge && runStart === -1) {
        runStart = y
      } else if (!hasEdge && runStart !== -1) {
        const span = y - runStart

        segments.push({
          x: padX + x * cellSize - halfT,
          y: padY + runStart * cellSize - halfT,
          w: thick,
          h: span * cellSize + thick,
          seed: stage.index * 131 + x * 19 + runStart * 43,
        })
        runStart = -1
      }
    }
  }

  return segments
}

const drawStageFloorAndHedges = (
  ctx: CanvasRenderingContext2D,
  stage: MazeStage,
  metrics: { padX: number; padY: number; cellSize: number },
): void => {
  const { padX, padY, cellSize } = metrics
  const mazeW = stage.width * cellSize
  const mazeH = stage.height * cellSize
  const shadowOff = Math.max(2, cellSize * 0.08)

  // Sandstone plinth under the maze
  drawRoundedRect(ctx, {
    x: padX - shadowOff,
    y: padY - shadowOff * 0.5,
    w: mazeW + shadowOff * 2,
    h: mazeH + shadowOff * 2,
    r: Math.max(6, cellSize * 0.2),
  })
  ctx.fillStyle = "rgba(15, 23, 42, 0.2)"
  ctx.fill()

  drawRoundedRect(ctx, {
    x: padX - cellSize * 0.08,
    y: padY - cellSize * 0.08,
    w: mazeW + cellSize * 0.16,
    h: mazeH + cellSize * 0.16,
    r: Math.max(6, cellSize * 0.16),
  })
  ctx.fillStyle = "#D97706"
  ctx.fill()
  ctx.lineWidth = Math.max(1.5, cellSize * 0.045)
  ctx.strokeStyle = INK_COLOR
  ctx.stroke()

  // Alternating warm sandstone tiles
  for (let y = 0; y < stage.height; y += 1) {
    for (let x = 0; x < stage.width; x += 1) {
      ctx.fillStyle = (x + y) % 2 === 0 ? TILE_LIGHT : TILE_WARM
      ctx.fillRect(padX + x * cellSize, padY + y * cellSize, cellSize, cellSize)
    }
  }

  // Batched mortar grout lines
  ctx.beginPath()

  for (let x = 1; x < stage.width; x += 1) {
    const px = padX + x * cellSize

    ctx.moveTo(px, padY)
    ctx.lineTo(px, padY + mazeH)
  }

  for (let y = 1; y < stage.height; y += 1) {
    const py = padY + y * cellSize

    ctx.moveTo(padX, py)
    ctx.lineTo(padX + mazeW, py)
  }

  ctx.strokeStyle = TILE_GROUT
  ctx.lineWidth = Math.max(1, cellSize * 0.028)
  ctx.stroke()

  // Start mat (emerald/cream checkered threshold)
  const sx = padX + stage.start.x * cellSize
  const sy = padY + stage.start.y * cellSize
  const sq = cellSize * 0.22

  for (let r = 0; r < 3; r += 1) {
    for (let c = 0; c < 3; c += 1) {
      ctx.fillStyle = (r + c) % 2 === 0 ? "#86EFAC" : "#ECFDF5"
      ctx.fillRect(
        sx + cellSize * 0.17 + c * sq,
        sy + cellSize * 0.17 + r * sq,
        sq,
        sq,
      )
    }
  }

  ctx.strokeStyle = "#15803D"
  ctx.lineWidth = Math.max(1.2, cellSize * 0.035)
  ctx.strokeRect(
    sx + cellSize * 0.17,
    sy + cellSize * 0.17,
    sq * 3,
    sq * 3,
  )

  // Golden exit stone plinth
  const ex = padX + (stage.exit.x + 0.5) * cellSize
  const ey = padY + (stage.exit.y + 0.5) * cellSize

  ctx.beginPath()
  ctx.arc(ex, ey, cellSize * 0.36, 0, Math.PI * 2)
  ctx.fillStyle = "rgba(250, 204, 21, 0.35)"
  ctx.fill()
  ctx.beginPath()
  ctx.arc(ex, ey, cellSize * 0.24, 0, Math.PI * 2)
  ctx.fillStyle = "#FACC15"
  ctx.fill()
  ctx.lineWidth = Math.max(1.4, cellSize * 0.04)
  ctx.strokeStyle = "#B45309"
  ctx.stroke()

  // Hedge walls: pass 1 ground shadow, pass 2 dark base, pass 3 sunlit canopy + ink outline
  const hedges = collectHedgeSegments(stage, { cellSize, padX, padY })
  const inkW = Math.max(1.4, cellSize * 0.045)
  const depthY = Math.max(2.5, cellSize * 0.1)

  ctx.fillStyle = HEDGE_SHADOW

  for (const seg of hedges) {
    drawRoundedRect(ctx, {
      x: seg.x + depthY * 0.55,
      y: seg.y + depthY * 0.9,
      w: seg.w,
      h: seg.h,
      r: Math.min(seg.w, seg.h) * 0.4,
    })
    ctx.fill()
  }

  for (const seg of hedges) {
    drawRoundedRect(ctx, {
      x: seg.x,
      y: seg.y,
      w: seg.w,
      h: seg.h + depthY * 0.35,
      r: Math.min(seg.w, seg.h) * 0.42,
    })
    ctx.fillStyle = HEDGE_DARK
    ctx.fill()
    ctx.lineWidth = inkW
    ctx.strokeStyle = INK_COLOR
    ctx.stroke()
  }

  for (const seg of hedges) {
    const r = Math.min(seg.w, seg.h) * 0.4

    drawRoundedRect(ctx, {
      x: seg.x + inkW * 0.2,
      y: seg.y - depthY * 0.22,
      w: Math.max(2, seg.w - inkW * 0.4),
      h: Math.max(2, seg.h - depthY * 0.18),
      r,
    })
    ctx.fillStyle = HEDGE_TOP
    ctx.fill()

    // Sunlit lime crown highlight stripe
    ctx.fillStyle = HEDGE_HIGHLIGHT

    if (seg.w >= seg.h) {
      drawRoundedRect(ctx, {
        x: seg.x + seg.h * 0.28,
        y: seg.y - depthY * 0.12,
        w: Math.max(2, seg.w - seg.h * 0.56),
        h: Math.max(2, seg.h * 0.34),
        r: seg.h * 0.18,
      })
      ctx.fill()
    } else {
      drawRoundedRect(ctx, {
        x: seg.x + seg.w * 0.2,
        y: seg.y + seg.w * 0.18 - depthY * 0.2,
        w: Math.max(2, seg.w * 0.34),
        h: Math.max(2, seg.h - seg.w * 0.5),
        r: seg.w * 0.18,
      })
      ctx.fill()
    }

    // Scatter deterministic garden blossoms along merged hedge bars
    if (cellSize >= 26) {
      const lengthPx = Math.max(seg.w, seg.h)
      const flowerCount = Math.min(3, Math.floor(lengthPx / (cellSize * 2.1)))

      for (let f = 0; f < flowerCount; f += 1) {
        if (hashCell(seg.seed + f * 29, 1, 2) > 0.55) {
          const t = (f + 0.35 + hashCell(seg.seed + f * 17, 3, 4) * 0.3) / Math.max(1, flowerCount)
          const fx = seg.w >= seg.h ? seg.x + seg.w * t : seg.x + seg.w * (0.3 + hashCell(seg.seed + f, 5, 6) * 0.4)
          const fy = seg.w >= seg.h ? seg.y + seg.h * (0.25 + hashCell(seg.seed + f, 5, 6) * 0.35) : seg.y + seg.h * t
          const color =
            BLOSSOM_COLORS[
              Math.floor(hashCell(seg.seed + f * 7, 7, 8) * BLOSSOM_COLORS.length)
            ]

          ctx.beginPath()
          ctx.arc(fx, fy - depthY * 0.18, Math.max(1.8, cellSize * 0.05), 0, Math.PI * 2)
          ctx.fillStyle = color
          ctx.fill()
        }
      }
    }
  }

  // Paint matching sandstone thresholds over entry/exit openings so plinth border doesn't block doorways
  const entryThresholdY = padY + stage.start.y * cellSize
  const exitThresholdY = padY + stage.exit.y * cellSize
  const threshDepth = Math.max(6, cellSize * 0.28)

  ctx.fillStyle = TILE_LIGHT
  ctx.fillRect(padX - threshDepth * 0.45, entryThresholdY + cellSize * 0.08, threshDepth, cellSize * 0.84)
  ctx.fillRect(padX + mazeW - threshDepth * 0.55, exitThresholdY + cellSize * 0.08, threshDepth, cellSize * 0.84)

  // Golden exit doorway pillars drawn ABOVE hedges so they stand out crisply
  const doorX = padX + mazeW - cellSize * 0.06
  const doorTop = padY + stage.exit.y * cellSize
  const pillarSize = Math.max(6, cellSize * 0.2)

  ctx.fillStyle = "#F59E0B"
  ctx.strokeStyle = INK_COLOR
  ctx.lineWidth = Math.max(1.4, cellSize * 0.04)

  drawRoundedRect(ctx, {
    x: doorX - pillarSize * 0.2,
    y: doorTop - pillarSize * 0.45,
    w: pillarSize,
    h: pillarSize,
    r: pillarSize * 0.25,
  })
  ctx.fill()
  ctx.stroke()

  drawRoundedRect(ctx, {
    x: doorX - pillarSize * 0.2,
    y: doorTop + cellSize - pillarSize * 0.55,
    w: pillarSize,
    h: pillarSize,
    r: pillarSize * 0.25,
  })
  ctx.fill()
  ctx.stroke()

  // Small green topiary posts framing left entry
  const startPostX = padX - cellSize * 0.04
  const startPostY = padY + (stage.start.y + 0.5) * cellSize

  ctx.beginPath()
  ctx.arc(startPostX, startPostY - cellSize * 0.46, Math.max(3, cellSize * 0.09), 0, Math.PI * 2)
  ctx.fillStyle = "#4ADE80"
  ctx.fill()
  ctx.lineWidth = Math.max(1.2, cellSize * 0.035)
  ctx.strokeStyle = INK_COLOR
  ctx.stroke()

  ctx.beginPath()
  ctx.arc(startPostX, startPostY + cellSize * 0.46, Math.max(3, cellSize * 0.09), 0, Math.PI * 2)
  ctx.fillStyle = "#4ADE80"
  ctx.fill()
  ctx.stroke()
}

export const buildStageBackdropCanvas = (
  stage: MazeStage,
  cellSize: number,
  dpr: number,
): HTMLCanvasElement => {
  const pad = Math.ceil(cellSize * 0.45)
  const cssW = Math.ceil(stage.width * cellSize + pad * 2)
  const cssH = Math.ceil(stage.height * cellSize + pad * 2)
  const canvas = document.createElement("canvas")

  canvas.width = Math.max(1, Math.round(cssW * dpr))
  canvas.height = Math.max(1, Math.round(cssH * dpr))

  const ctx = canvas.getContext("2d")

  if (!ctx) {
    return canvas
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  drawStageFloorAndHedges(ctx, stage, { padX: pad, padY: pad, cellSize })

  return canvas
}

const isCellInCull = (
  cell: GridCell,
  cullBounds?: CullBounds,
): boolean => {
  if (!cullBounds) {
    return true
  }

  return (
    cell.x + 1 >= cullBounds.minX &&
    cell.x <= cullBounds.maxX &&
    cell.y + 1 >= cullBounds.minY &&
    cell.y <= cullBounds.maxY
  )
}

export const drawStageDynamicItems = (opts: DrawStageDynamicOptions): void => {
  const {
    ctx,
    stage,
    cellSize,
    timeSec,
    unlockedGate,
    keyPicked,
    hasKey = false,
    isFinalStage = false,
    usedPads,
    cullBounds,
  } = opts

  // Speed pads (glowing chevron flagstones; dimmed once consumed)
  for (let i = 0; i < stage.speedPads.length; i += 1) {
    const pad = stage.speedPads[i]

    if (!isCellInCull(pad, cullBounds)) {
      continue
    }

    const spent = usedPads?.has(i) ?? false
    const cx = (pad.x + 0.5) * cellSize
    const cy = (pad.y + 0.5) * cellSize
    const pulse = spent ? 0.94 : 1 + Math.sin(timeSec * 5.2 + pad.x + pad.y) * 0.08

    if (!spent) {
      ctx.beginPath()
      ctx.arc(cx, cy, cellSize * 0.4 * pulse, 0, Math.PI * 2)
      ctx.fillStyle = "rgba(6, 182, 212, 0.24)"
      ctx.fill()
    }

    ctx.save()

    if (spent) {
      ctx.globalAlpha = 0.4
    }

    drawSpriteOrFallback(
      ctx,
      { url: SPRITE_PATHS.speedPad, cx, cy, size: cellSize * 0.78 * pulse },
      () => drawSpeedPadFallback(ctx, { cx, cy, size: cellSize * 0.78 * pulse }),
    )
    ctx.restore()
  }

  // Exit glowing golden beacon ring + unmistakable EXIT / FINISH cue
  if (isCellInCull(stage.exit, cullBounds)) {
    const ex = (stage.exit.x + 0.5) * cellSize
    const ey = (stage.exit.y + 0.5) * cellSize
    const ringScale = 0.34 + ((timeSec * 0.9) % 1) * 0.24
    const ringAlpha = Math.max(0, 0.58 * (1 - ((timeSec * 0.9) % 1)))

    ctx.beginPath()
    ctx.arc(ex, ey, cellSize * ringScale, 0, Math.PI * 2)
    ctx.strokeStyle = isFinalStage
      ? `rgba(16, 185, 129, ${ringAlpha.toFixed(2)})`
      : `rgba(250, 204, 21, ${ringAlpha.toFixed(2)})`
    ctx.lineWidth = Math.max(2, cellSize * 0.07)
    ctx.stroke()

    if (isFinalStage && cellSize >= 30) {
      drawSpriteOrFallback(
        ctx,
        {
          url: SPRITE_PATHS.courtyardTrophy,
          cx: ex,
          cy: ey - Math.sin(timeSec * 4) * cellSize * 0.04,
          size: cellSize * 0.62,
        },
        () => drawTrophyFallback(ctx, { cx: ex, cy: ey, size: cellSize * 0.55 }),
      )
    } else if (cellSize >= 38) {
      // Crisp micro EXIT badge on tablet views so 8-year-olds spot the goal instantly
      const label = isFinalStage ? "FINISH" : "EXIT"
      const badgeW = cellSize * 0.66
      const badgeH = Math.max(15, cellSize * 0.24)

      drawRoundedRect(ctx, {
        x: ex - badgeW * 0.5,
        y: ey - badgeH * 0.5,
        w: badgeW,
        h: badgeH,
        r: badgeH * 0.5,
      })
      ctx.fillStyle = INK_COLOR
      ctx.fill()
      ctx.lineWidth = 1.6
      ctx.strokeStyle = "#FACC15"
      ctx.stroke()
      ctx.fillStyle = "#FDE047"
      ctx.font = `900 ${Math.max(9, Math.round(cellSize * 0.15))}px system-ui, sans-serif`
      ctx.textAlign = "center"
      ctx.textBaseline = "middle"
      ctx.fillText(label, ex, ey + 0.5)
    }

    // Subtle right-pointing chevron at exit opening
    const bob = Math.sin(timeSec * 5.5) * cellSize * 0.05
    const ax = (stage.exit.x + 0.96) * cellSize + bob

    ctx.beginPath()
    ctx.moveTo(ax - cellSize * 0.1, ey - cellSize * 0.14)
    ctx.lineTo(ax + cellSize * 0.08, ey)
    ctx.lineTo(ax - cellSize * 0.1, ey + cellSize * 0.14)
    ctx.strokeStyle = "#B45309"
    ctx.lineWidth = Math.max(2.2, cellSize * 0.07)
    ctx.lineCap = "round"
    ctx.lineJoin = "round"
    ctx.stroke()
  }

  // Shortcut padlock gate edge
  if (stage.gateEdge !== null) {
    const gate = stage.gateEdge
    const other = getGateOtherCell(gate)

    if (isCellInCull(gate, cullBounds) || isCellInCull(other, cullBounds)) {
      const gx = ((gate.x + other.x) * 0.5 + 0.5) * cellSize
      const gy = ((gate.y + other.y) * 0.5 + 0.5) * cellSize
      const isVerticalEdge = gate.dir === "E" || gate.dir === "W"

      if (unlockedGate) {
        // Open golden gate posts
        ctx.fillStyle = "#FACC15"
        ctx.strokeStyle = INK_COLOR
        ctx.lineWidth = Math.max(1.2, cellSize * 0.035)
        const postR = Math.max(3, cellSize * 0.09)

        if (isVerticalEdge) {
          ctx.beginPath()
          ctx.arc(gx, gy - cellSize * 0.36, postR, 0, Math.PI * 2)
          ctx.fill()
          ctx.stroke()
          ctx.beginPath()
          ctx.arc(gx, gy + cellSize * 0.36, postR, 0, Math.PI * 2)
          ctx.fill()
          ctx.stroke()
        } else {
          ctx.beginPath()
          ctx.arc(gx - cellSize * 0.36, gy, postR, 0, Math.PI * 2)
          ctx.fill()
          ctx.stroke()
          ctx.beginPath()
          ctx.arc(gx + cellSize * 0.36, gy, postR, 0, Math.PI * 2)
          ctx.fill()
          ctx.stroke()
        }
      } else {
        // High-contrast glow framing the padlock gate; pulses brighter emerald-gold once carrying key
        const pulseAmt = hasKey
          ? 0.38 + Math.sin(timeSec * 9) * 0.08
          : 0.34 + Math.sin(timeSec * 4) * 0.03
        const badgeSize = cellSize * (hasKey ? 0.78 : 0.72)

        ctx.beginPath()
        ctx.arc(gx, gy, cellSize * pulseAmt, 0, Math.PI * 2)
        ctx.fillStyle = hasKey
          ? "rgba(52, 211, 153, 0.85)"
          : "rgba(254, 243, 199, 0.78)"
        ctx.fill()
        ctx.lineWidth = Math.max(1.5, cellSize * (hasKey ? 0.06 : 0.045))
        ctx.strokeStyle = hasKey ? "#065F46" : "#B45309"
        ctx.stroke()

        // Short iron threshold bar confined cleanly within the gate gap
        const barLen = cellSize * 0.58
        const barThick = Math.max(3, cellSize * 0.11)

        drawRoundedRect(ctx, {
          x: isVerticalEdge ? gx - barThick * 0.5 : gx - barLen * 0.5,
          y: isVerticalEdge ? gy - barLen * 0.5 : gy - barThick * 0.5,
          w: isVerticalEdge ? barThick : barLen,
          h: isVerticalEdge ? barLen : barThick,
          r: barThick * 0.4,
        })
        ctx.fillStyle = "#334155"
        ctx.fill()

        drawSpriteOrFallback(
          ctx,
          { url: SPRITE_PATHS.padlockGate, cx: gx, cy: gy, size: badgeSize },
          () => drawPadlockFallback(ctx, { cx: gx, cy: gy, size: badgeSize * 0.88 }),
        )
      }
    }
  }

  // Golden key pickup
  if (stage.keyCell !== null && !keyPicked && isCellInCull(stage.keyCell, cullBounds)) {
    const kx = (stage.keyCell.x + 0.5) * cellSize
    const ky = (stage.keyCell.y + 0.5) * cellSize
    const bobY = Math.sin(timeSec * 4.2) * cellSize * 0.07
    const glowScale = 0.32 + Math.sin(timeSec * 3.5) * 0.05

    ctx.beginPath()
    ctx.arc(kx, ky, cellSize * glowScale, 0, Math.PI * 2)
    ctx.fillStyle = "rgba(250, 204, 21, 0.34)"
    ctx.fill()

    drawSpriteOrFallback(
      ctx,
      {
        url: SPRITE_PATHS.goldenKey,
        cx: kx,
        cy: ky + bobY,
        size: cellSize * 0.72,
      },
      () => drawKeyFallback(ctx, { cx: kx, cy: ky + bobY, size: cellSize * 0.68 }),
    )
  }
}

export const drawPlayerRunner = (opts: DrawPlayerRunnerOptions): void => {
  const {
    ctx,
    avatarId,
    accessoryId,
    username,
    x,
    y,
    size,
    facing,
    moving,
    boosted,
    stumble = false,
    hasKey,
    timeSec,
    colorIndex,
    labelPosition = "top",
    showLabel = true,
  } = opts
  const teamColor = getRunnerColor(colorIndex)

  // Translucent boost aura ring + directional speed streaks (no shadowBlur!)
  if (boosted) {
    const pulse = 1 + Math.sin(timeSec * 18) * 0.08

    if (moving) {
      ctx.save()
      ctx.strokeStyle = "#22D3EE"
      ctx.lineCap = "round"
      ctx.lineWidth = Math.max(2, size * 0.055)

      for (const oy of [-0.24, 0, 0.24]) {
        const len = size * (0.28 + ((Math.sin(timeSec * 22 + oy * 10) + 1) * 0.1))
        const sx = x - facing * size * 0.28

        ctx.beginPath()
        ctx.moveTo(sx, y + oy * size)
        ctx.lineTo(sx - facing * len, y + oy * size)
        ctx.stroke()
      }

      ctx.restore()
    }

    ctx.beginPath()
    ctx.arc(x, y, size * 0.5 * pulse, 0, Math.PI * 2)
    ctx.fillStyle = "rgba(6, 182, 212, 0.25)"
    ctx.fill()
    ctx.lineWidth = Math.max(2, size * 0.06)
    ctx.strokeStyle = "#22D3EE"
    ctx.stroke()
  }

  let pose: "stumble" | "run" | "idle" = "idle"

  if (stumble) {
    pose = "stumble"
  } else if (moving) {
    pose = "run"
  }

  drawAvatar(ctx, {
    avatarId,
    accessoryId,
    x,
    y,
    size,
    pose,
    outfit: "explorer",
    outfitColor: teamColor,
    facing,
    timeSec,
    label: showLabel ? username : undefined,
    labelPosition,
    showShadow: true,
    showDust: moving,
  })

  // Tiny floating key badge next to runner when carrying a golden key
  if (hasKey) {
    const kx = x + size * 0.34 * facing
    const ky = y - size * 0.22 + Math.sin(timeSec * 6) * 2

    drawSpriteOrFallback(
      ctx,
      { url: SPRITE_PATHS.goldenKey, cx: kx, cy: ky, size: size * 0.44 },
      () => drawKeyFallback(ctx, { cx: kx, cy: ky, size: size * 0.4 }),
    )
  }
}

export const drawParticles = (
  ctx: CanvasRenderingContext2D,
  particles: readonly FxParticle[],
): void => {
  for (const p of particles) {
    const life = Math.max(0, 1 - p.age / p.maxAge)

    if (life <= 0) {
      continue
    }

    ctx.save()
    ctx.globalAlpha = life
    ctx.fillStyle = p.color

    if (p.shape === "spark") {
      ctx.translate(p.x, p.y)
      ctx.rotate(Math.PI * 0.25)
      const s = p.size * (0.6 + life * 0.6)

      ctx.fillRect(-s * 0.5, -s * 0.5, s, s)
    } else {
      ctx.beginPath()
      ctx.arc(p.x, p.y, Math.max(1, p.size * life), 0, Math.PI * 2)
      ctx.fill()
    }

    ctx.restore()
  }
}

export const computeHostRelayLayout = (
  stages: readonly MazeStage[],
  viewWidth: number,
  viewHeight: number,
): HostRelayLayout => {
  const width = Math.max(320, viewWidth)
  const height = Math.max(220, viewHeight)
  const count = stages.length

  if (count === 0) {
    return {
      width,
      height,
      stages: [],
      courtyard: {
        x: width * 0.25,
        y: height * 0.2,
        w: width * 0.5,
        h: height * 0.6,
        cx: width * 0.5,
        cy: height * 0.5,
        radius: Math.min(width, height) * 0.25,
        fountainRadius: Math.min(width, height) * 0.08,
      },
    }
  }

  const useTwoRows = count >= 4
  const padX = Math.max(22, width * 0.028)
  const padY = Math.max(30, height * 0.055)
  const colGap = Math.max(28, width * 0.036)
  // Wide horizontal gutter gives Row 0 -> Row 1 connector & Row 1 stage pills generous room.
  const rowGap = Math.max(66, height * 0.115)

  const topCount = useTwoRows ? Math.ceil(count / 2) : count
  const row0Stages = stages.slice(0, topCount)
  const row1Stages = useTwoRows ? stages.slice(topCount) : []
  const courtyardCellsW = 7
  const courtyardCellsH = 7

  const row0CellsW = row0Stages.reduce((acc, s) => acc + s.width, 0)
  const row0CellsH = Math.max(...row0Stages.map((s) => s.height))
  const row0Gaps = Math.max(0, row0Stages.length - 1)

  const row1CellsW =
    row1Stages.reduce((acc, s) => acc + s.width, 0) + courtyardCellsW
  const row1CellsH = Math.max(
    courtyardCellsH,
    ...row1Stages.map((s) => s.height),
  )
  const row1Gaps = row1Stages.length

  let cellSize = 24

  if (useTwoRows) {
    const cellFromRow0W = (width - padX * 2 - row0Gaps * colGap) / row0CellsW
    const cellFromRow1W = (width - padX * 2 - row1Gaps * colGap) / row1CellsW
    const cellFromH = (height - padY * 2 - rowGap) / (row0CellsH + row1CellsH)

    cellSize = Math.max(10, Math.min(cellFromRow0W, cellFromRow1W, cellFromH))
  } else {
    const totalCellsW = row0CellsW + courtyardCellsW
    const totalGaps = row0Stages.length
    const cellFromW = (width - padX * 2 - totalGaps * colGap) / totalCellsW
    const cellFromH = (height - padY * 2) / Math.max(row0CellsH, courtyardCellsH)

    cellSize = Math.max(12, Math.min(cellFromW, cellFromH))
  }

  const stageBoxes: StageBoxLayout[] = []

  const row0PixelW = row0CellsW * cellSize + row0Gaps * colGap
  const row0H = row0CellsH * cellSize
  const row1PixelW = row1CellsW * cellSize + row1Gaps * colGap
  const row1H = row1CellsH * cellSize
  const totalH = useTwoRows ? row0H + rowGap + row1H : row0H
  const startY = Math.max(padY, (height - totalH) * 0.5)

  let cursorX = (width - (useTwoRows ? row0PixelW : row0CellsW * cellSize + courtyardCellsW * cellSize + row0Stages.length * colGap)) * 0.5

  for (const stage of row0Stages) {
    const sw = stage.width * cellSize
    const sh = stage.height * cellSize

    stageBoxes.push({
      index: stage.index,
      x: cursorX,
      y: startY + (row0H - sh) * 0.5,
      w: sw,
      h: sh,
      cellSize,
      row: 0,
    })
    cursorX += sw + colGap
  }

  let courtyard: CourtyardLayout = {
    x: 0,
    y: 0,
    w: courtyardCellsW * cellSize,
    h: courtyardCellsH * cellSize,
    cx: 0,
    cy: 0,
    radius: 0,
    fountainRadius: 0,
  }

  if (useTwoRows) {
    const row1Y = startY + row0H + rowGap
    let r1x = (width - row1PixelW) * 0.5

    for (const stage of row1Stages) {
      const sw = stage.width * cellSize
      const sh = stage.height * cellSize

      stageBoxes.push({
        index: stage.index,
        x: r1x,
        y: row1Y + (row1H - sh) * 0.5,
        w: sw,
        h: sh,
        cellSize,
        row: 1,
      })
      r1x += sw + colGap
    }

    const cw = courtyardCellsW * cellSize
    const ch = courtyardCellsH * cellSize

    courtyard = {
      x: r1x,
      y: row1Y + (row1H - ch) * 0.5,
      w: cw,
      h: ch,
      cx: r1x + cw * 0.5,
      cy: row1Y + row1H * 0.5,
      radius: Math.min(cw, ch) * 0.46,
      fountainRadius: Math.min(cw, ch) * 0.16,
    }
  } else {
    const cw = courtyardCellsW * cellSize
    const ch = courtyardCellsH * cellSize

    courtyard = {
      x: cursorX,
      y: startY + (row0H - ch) * 0.5,
      w: cw,
      h: ch,
      cx: cursorX + cw * 0.5,
      cy: startY + row0H * 0.5,
      radius: Math.min(cw, ch) * 0.46,
      fountainRadius: Math.min(cw, ch) * 0.16,
    }
  }

  return { width, height, stages: stageBoxes, courtyard }
}

const drawConnectorBridge = (
  ctx: CanvasRenderingContext2D,
  spec: {
    from: { x: number; y: number }
    to: { x: number; y: number }
    rowWrap: boolean
    gutterY?: number
  },
): void => {
  const { from, to, rowWrap, gutterY } = spec
  ctx.save()
  ctx.lineCap = "round"
  ctx.lineJoin = "round"

  const drawPath = () => {
    ctx.beginPath()
    ctx.moveTo(from.x, from.y)

    if (rowWrap && gutterY !== undefined) {
      const rightTurnX = from.x + 22
      const leftTurnX = to.x - 22

      ctx.lineTo(rightTurnX, from.y)
      ctx.lineTo(rightTurnX, gutterY)
      ctx.lineTo(leftTurnX, gutterY)
      ctx.lineTo(leftTurnX, to.y)
      ctx.lineTo(to.x, to.y)
    } else {
      // Orthogonal Z-path cleanly centered inside the inter-stage gap
      const midX = (from.x + to.x) * 0.5

      ctx.lineTo(midX, from.y)
      ctx.lineTo(midX, to.y)
      ctx.lineTo(to.x, to.y)
    }
  }

  drawPath()
  ctx.strokeStyle = INK_COLOR
  ctx.lineWidth = 14
  ctx.stroke()

  drawPath()
  ctx.strokeStyle = STONE_BORDER
  ctx.lineWidth = 10
  ctx.stroke()

  drawPath()
  ctx.strokeStyle = STONE_PATH
  ctx.lineWidth = 7
  ctx.stroke()

  ctx.restore()
}

const drawCourtyardStatic = (
  ctx: CanvasRenderingContext2D,
  courtyard: CourtyardLayout,
): void => {
  const { cx, cy, radius, fountainRadius } = courtyard

  // Shadow under circular sandstone plaza
  ctx.beginPath()
  ctx.arc(cx + 3, cy + 5, radius + 4, 0, Math.PI * 2)
  ctx.fillStyle = "rgba(15, 23, 42, 0.2)"
  ctx.fill()

  // Outer emerald laurel hedge border
  ctx.beginPath()
  ctx.arc(cx, cy, radius + 6, 0, Math.PI * 2)
  ctx.fillStyle = HEDGE_DARK
  ctx.fill()
  ctx.lineWidth = 3
  ctx.strokeStyle = INK_COLOR
  ctx.stroke()

  // Inner sandstone plaza ring
  ctx.beginPath()
  ctx.arc(cx, cy, radius - 2, 0, Math.PI * 2)
  ctx.fillStyle = TILE_LIGHT
  ctx.fill()
  ctx.lineWidth = 2
  ctx.strokeStyle = STONE_BORDER
  ctx.stroke()

  // Radial paving lines
  ctx.beginPath()

  for (let i = 0; i < 8; i += 1) {
    const angle = (Math.PI * 2 * i) / 8

    ctx.moveTo(
      cx + Math.cos(angle) * (fountainRadius + 6),
      cy + Math.sin(angle) * (fountainRadius + 6),
    )
    ctx.lineTo(
      cx + Math.cos(angle) * (radius - 2),
      cy + Math.sin(angle) * (radius - 2),
    )
  }

  ctx.strokeStyle = TILE_GROUT
  ctx.lineWidth = 1.5
  ctx.stroke()

  // Crisp ink-outlined checkered finish threshold aligned to the incoming bridge
  const threshW = 14
  const threshH = Math.max(36, radius * 0.34)
  const threshX = cx - radius - threshW * 0.55
  const threshY = cy - threshH * 0.5
  const sqH = threshH / 4
  const sqW = threshW / 2

  ctx.save()
  drawRoundedRect(ctx, {
    x: threshX - 2,
    y: threshY - 2,
    w: threshW + 4,
    h: threshH + 4,
    r: 4,
  })
  ctx.fillStyle = INK_COLOR
  ctx.fill()

  for (let r = 0; r < 4; r += 1) {
    for (let c = 0; c < 2; c += 1) {
      ctx.fillStyle = (r + c) % 2 === 0 ? INK_COLOR : "#FFFFFF"
      ctx.fillRect(threshX + c * sqW, threshY + r * sqH, sqW, sqH)
    }
  }

  ctx.restore()

  // Fountain stone basin
  ctx.beginPath()
  ctx.arc(cx, cy, fountainRadius + 4, 0, Math.PI * 2)
  ctx.fillStyle = "#CBD5E1"
  ctx.fill()
  ctx.lineWidth = 2.5
  ctx.strokeStyle = INK_COLOR
  ctx.stroke()

  ctx.beginPath()
  ctx.arc(cx, cy, fountainRadius, 0, Math.PI * 2)
  ctx.fillStyle = "#0EA5E9"
  ctx.fill()
}

export const buildHostRelayBackdropCanvas = (
  stages: readonly MazeStage[],
  layout: HostRelayLayout,
  dpr: number,
): HTMLCanvasElement => {
  const canvas = document.createElement("canvas")

  canvas.width = Math.max(1, Math.round(layout.width * dpr))
  canvas.height = Math.max(1, Math.round(layout.height * dpr))

  const ctx = canvas.getContext("2d")

  if (!ctx) {
    return canvas
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  drawLawnPattern(ctx, {
    width: layout.width,
    height: layout.height,
    stripeWidth: 44,
  })

  // Draw stone relay paths connecting stage exits -> next stage entries -> Winner's Courtyard
  const row0Boxes = layout.stages.filter((b) => b.row === 0)
  const row1Boxes = layout.stages.filter((b) => b.row === 1)
  const row0Bottom =
    row0Boxes.length > 0 ? Math.max(...row0Boxes.map((b) => b.y + b.h)) : 0
  const row1PillTop =
    row1Boxes.length > 0
      ? Math.min(
          layout.courtyard.cy - layout.courtyard.radius - 38,
          ...row1Boxes.map((b) => b.y - 32),
        )
      : row0Bottom + 40
  const gutterY = (row0Bottom + row1PillTop) * 0.5

  for (let i = 0; i < layout.stages.length; i += 1) {
    const box = layout.stages[i]
    const stage = stages[i]
    const exitPt = {
      x: box.x + box.w,
      y: box.y + (stage.exit.y + 0.5) * box.cellSize,
    }

    if (i + 1 < layout.stages.length) {
      const nextBox = layout.stages[i + 1]
      const nextStage = stages[i + 1]
      const entryPt = {
        x: nextBox.x,
        y: nextBox.y + (nextStage.start.y + 0.5) * nextBox.cellSize,
      }

      drawConnectorBridge(ctx, {
        from: exitPt,
        to: entryPt,
        rowWrap: box.row !== nextBox.row,
        gutterY,
      })
    } else {
      const finishPt = {
        x: layout.courtyard.cx - layout.courtyard.radius,
        y: layout.courtyard.cy,
      }

      drawConnectorBridge(ctx, { from: exitPt, to: finishPt, rowWrap: false })
    }
  }

  // Draw each static stage maze + crisp back-of-room readable stage pill
  for (let i = 0; i < layout.stages.length; i += 1) {
    const box = layout.stages[i]
    const stage = stages[i]

    drawStageFloorAndHedges(ctx, stage, {
      padX: box.x,
      padY: box.y,
      cellSize: box.cellSize,
    })

    const labelText = `S${i + 1}`
    ctx.font = "900 14px system-ui, sans-serif"
    const pillW = Math.max(36, ctx.measureText(labelText).width + 16)
    const pillH = 24
    const pillX = box.x + 2
    const pillY = Math.max(4, box.y - pillH - 6)

    drawRoundedRect(ctx, { x: pillX, y: pillY, w: pillW, h: pillH, r: 12 })
    ctx.fillStyle = INK_COLOR
    ctx.fill()
    ctx.lineWidth = 2
    ctx.strokeStyle = "#FDE047"
    ctx.stroke()
    ctx.fillStyle = "#FDE047"
    ctx.textAlign = "center"
    ctx.textBaseline = "middle"
    ctx.fillText(labelText, pillX + pillW * 0.5, pillY + pillH * 0.5 + 0.5)
  }

  drawCourtyardStatic(ctx, layout.courtyard)

  // Finish banner label centered cleanly above the courtyard
  ctx.font = "900 14px system-ui, sans-serif"
  const cLabel = "WINNER'S COURTYARD"
  const cW = ctx.measureText(cLabel).width + 24
  const cH = 26
  const cX = layout.courtyard.cx - cW * 0.5
  const cY = Math.max(4, layout.courtyard.cy - layout.courtyard.radius - cH - 12)

  drawRoundedRect(ctx, { x: cX, y: cY, w: cW, h: cH, r: 13 })
  ctx.fillStyle = "#FACC15"
  ctx.fill()
  ctx.lineWidth = 2.5
  ctx.strokeStyle = INK_COLOR
  ctx.stroke()
  ctx.fillStyle = INK_COLOR
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  ctx.fillText(cLabel, layout.courtyard.cx, cY + cH * 0.5 + 0.5)

  return canvas
}

const drawOverflowBadge = (
  ctx: CanvasRenderingContext2D,
  spec: { x: number; y: number; count: number },
): void => {
  const { x, y, count } = spec
  const text = `+${count}`

  ctx.save()
  ctx.font = "900 12px system-ui, sans-serif"
  const w = Math.max(30, ctx.measureText(text).width + 12)
  const h = 20

  drawRoundedRect(ctx, { x: x - w, y: y - h * 0.5, w, h, r: 10 })
  ctx.fillStyle = INK_COLOR
  ctx.fill()
  ctx.strokeStyle = "#FDE047"
  ctx.lineWidth = 1.8
  ctx.stroke()
  ctx.fillStyle = "#FFFFFF"
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  ctx.fillText(text, x - w * 0.5, y + 0.5)
  ctx.restore()
}

export const spawnBurst = (
  list: FxParticle[],
  origin: { x: number; y: number; color: string; speedScale?: number },
  count: number,
): void => {
  const remaining = Math.max(0, 140 - list.length)
  const actual = Math.min(count, remaining)
  const scale = origin.speedScale ?? 1

  for (let i = 0; i < actual; i += 1) {
    const angle = (Math.PI * 2 * i) / Math.max(1, actual) + Math.random() * 0.5
    const speed = (45 + Math.random() * 95) * scale

    list.push({
      x: origin.x,
      y: origin.y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 18 * scale,
      size: 3 + Math.random() * 4,
      age: 0,
      maxAge: 0.36 + Math.random() * 0.25,
      color: origin.color,
      shape: i % 2 === 0 ? "spark" : "circle",
    })
  }
}

export interface ConfettiOptions {
  width: number
  height: number
  count?: number
  immediateBand?: boolean
}

export const spawnCelebrationConfetti = (
  opts: ConfettiOptions,
): ConfettiPiece[] => {
  const { width, height, count = 90, immediateBand = false } = opts
  const out: ConfettiPiece[] = []

  for (let i = 0; i < count; i += 1) {
    const startY = immediateBand
      ? Math.random() * height * 0.65
      : -Math.random() * height * 0.45

    out.push({
      x: Math.random() * width,
      y: startY,
      vx: (Math.random() - 0.5) * 110,
      vy: 85 + Math.random() * 145,
      w: 7 + Math.random() * 6,
      h: 4 + Math.random() * 5,
      rot: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 7,
      color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
    })
  }

  return out
}

export const stepTrails = (
  trails: Map<string, RunnerTrailPoint[]>,
  dtSec: number,
  maxAge = 0.72,
): void => {
  for (const [id, pts] of trails.entries()) {
    const kept: RunnerTrailPoint[] = []

    for (const pt of pts) {
      const nextAge = pt.age + dtSec

      if (nextAge < maxAge) {
        kept.push({ ...pt, age: nextAge })
      }
    }

    if (kept.length === 0) {
      trails.delete(id)
    } else {
      trails.set(id, kept)
    }
  }
}

export const stepParticles = (
  list: FxParticle[],
  dtSec: number,
  gravity = 110,
): FxParticle[] => {
  const kept: FxParticle[] = []

  for (const p of list) {
    const nextAge = p.age + dtSec

    if (nextAge < p.maxAge) {
      kept.push({
        ...p,
        x: p.x + p.vx * dtSec,
        y: p.y + p.vy * dtSec,
        vy: p.vy + gravity * dtSec,
        age: nextAge,
      })
    }
  }

  return kept
}

export const stepConfetti = (
  list: ConfettiPiece[],
  dtSec: number,
  height: number,
): ConfettiPiece[] =>
  list.map((c) => {
    const nextY = c.y + c.vy * dtSec

    return {
      ...c,
      x: c.x + c.vx * dtSec,
      y: nextY > height + 18 ? -14 : nextY,
      rot: c.rot + c.spin * dtSec,
    }
  })

export const drawHostDynamicWorld = (opts: DrawHostWorldOptions): void => {
  const {
    ctx,
    layout,
    stages,
    players,
    trails,
    particles,
    confetti,
    serverTimeMs,
    timeSec,
    phase,
  } = opts

  // Group players by stage or finished courtyard
  const stageBuckets = new Map<number, RenderRunnerState[]>()
  const finishedPlayers: RenderRunnerState[] = []
  const unlockedByStage = new Set<number>()

  for (const player of players) {
    if (player.finishTimeMs !== null || player.stageIndex >= stages.length) {
      finishedPlayers.push(player)

      continue
    }

    if (player.gateUnlocked) {
      unlockedByStage.add(player.stageIndex)
    }

    const list = stageBuckets.get(player.stageIndex)

    if (list) {
      list.push(player)
    } else {
      stageBuckets.set(player.stageIndex, [player])
    }
  }

  // Draw dynamic stage pickups (always show keys so newcomers see the maze objective)
  for (let i = 0; i < layout.stages.length; i += 1) {
    const box = layout.stages[i]
    const stage = stages[i]
    const bucket = stageBuckets.get(i) ?? []
    const visible = bucket.slice(0, MAX_STAGE_AVATARS)

    ctx.save()
    ctx.translate(box.x, box.y)
    drawStageDynamicItems({
      ctx,
      stage,
      cellSize: box.cellSize,
      timeSec,
      unlockedGate: unlockedByStage.has(i),
      keyPicked: bucket.length > 0 && bucket.every((p) => p.hasKey || p.gateUnlocked),
      isFinalStage: i === stages.length - 1,
    })

    // Subtle decaying movement trails ONLY for the capped visible slice
    for (const player of visible) {
      const pts = trails.get(player.clientId)

      if (!pts || pts.length < 2) {
        continue
      }

      const color = getRunnerColor(player.colorIndex)

      for (let t = 1; t < pts.length; t += 1) {
        const prev = pts[t - 1]
        const curr = pts[t]

        if (prev.stageIndex !== i || curr.stageIndex !== i) {
          continue
        }

        const life = Math.max(0, 1 - curr.age / 0.72)

        if (life <= 0.05) {
          continue
        }

        ctx.save()
        ctx.globalAlpha = life * 0.42
        ctx.strokeStyle = color
        ctx.lineWidth = Math.max(1.6, box.cellSize * 0.14 * life)
        ctx.lineCap = "round"
        ctx.beginPath()
        ctx.moveTo(prev.x * box.cellSize, prev.y * box.cellSize)
        ctx.lineTo(curr.x * box.cellSize, curr.y * box.cellSize)
        ctx.stroke()
        ctx.restore()
      }
    }

    // Group co-located runners so stacked start-cell avatars fan out cleanly
    const cellGroups = new Map<string, RenderRunnerState[]>()

    for (const p of visible) {
      const cellKey = `${Math.floor(p.renderX)}:${Math.floor(p.renderY)}`
      const grp = cellGroups.get(cellKey)

      if (grp) {
        grp.push(p)
      } else {
        cellGroups.set(cellKey, [p])
      }
    }

    // Draw capped avatars sorted front-to-back by Y
    visible.sort((a, b) => a.renderY - b.renderY)
    const avatarSize = Math.max(24, box.cellSize * 1.12)

    for (const p of visible) {
      const cellKey = `${Math.floor(p.renderX)}:${Math.floor(p.renderY)}`
      const grp = cellGroups.get(cellKey) ?? [p]
      const grpSize = grp.length
      const grpIdx = grp.indexOf(p)
      let spreadX = 0
      let spreadY = 0

      if (grpSize > 1) {
        const angle = (Math.PI * 2 * grpIdx) / grpSize
        const radius = box.cellSize * Math.min(0.24, 0.11 + grpSize * 0.02)

        spreadX = Math.cos(angle) * radius
        spreadY = Math.sin(angle) * radius
      }

      const showLabel = grpSize <= 2
      const labelPosition = "bottom" as const

      drawPlayerRunner({
        ctx,
        avatarId: p.avatar,
        accessoryId: p.accessory,
        username: p.username,
        x: p.renderX * box.cellSize + spreadX,
        y: p.renderY * box.cellSize + spreadY,
        size: avatarSize,
        facing: p.facing,
        moving: phase === "racing" && p.moving,
        boosted: p.boostUntilMs > serverTimeMs,
        hasKey: p.hasKey,
        timeSec,
        colorIndex: p.colorIndex,
        labelPosition,
        showLabel,
      })
    }

    ctx.restore()

    if (bucket.length > MAX_STAGE_AVATARS) {
      drawOverflowBadge(ctx, {
        x: box.x + box.w - 4,
        y: box.y - 12,
        count: bucket.length - MAX_STAGE_AVATARS,
      })
    }
  }

  // Animated courtyard fountain ripples + centerpiece trophy
  const { cx, cy, radius, fountainRadius } = layout.courtyard
  const ripple = (timeSec * 0.8) % 1

  ctx.beginPath()
  ctx.arc(cx, cy, fountainRadius * (0.28 + ripple * 0.65), 0, Math.PI * 2)
  ctx.strokeStyle = `rgba(224, 242, 254, ${(0.85 * (1 - ripple)).toFixed(2)})`
  ctx.lineWidth = 2.2
  ctx.stroke()

  drawSpriteOrFallback(
    ctx,
    {
      url: SPRITE_PATHS.courtyardTrophy,
      cx,
      cy: cy - Math.sin(timeSec * 3) * 2,
      size: fountainRadius * 1.28,
    },
    () => drawTrophyFallback(ctx, { cx, cy, size: fountainRadius * 1.15 }),
  )

  // Finished runners celebrating in a ring offset away from the 12-o'clock pill & 9-o'clock gate
  finishedPlayers.sort(
    (a, b) => (a.finishRank ?? 999) - (b.finishRank ?? 999),
  )
  const visibleFinishers = finishedPlayers.slice(0, MAX_COURTYARD_AVATARS)
  const orbitR = (fountainRadius + radius) * 0.48
  const baseAngle = Math.PI * 0.08

  for (let i = 0; i < visibleFinishers.length; i += 1) {
    const p = visibleFinishers[i]
    const angle =
      baseAngle + (Math.PI * 2 * i) / Math.max(1, visibleFinishers.length)
    const fx = cx + Math.cos(angle) * orbitR
    const fy = cy + Math.sin(angle) * orbitR
    const nearBottomRim = Math.sin(angle) > 0.72

    drawAvatar(ctx, {
      avatarId: p.avatar,
      accessoryId: p.accessory,
      x: fx,
      y: fy,
      size: Math.max(24, radius * 0.34),
      pose: "celebrate",
      outfit: "explorer",
      outfitColor: getRunnerColor(p.colorIndex),
      timeSec,
      label: p.username,
      labelPosition: nearBottomRim ? "top" : "bottom",
      showShadow: true,
    })
  }

  if (finishedPlayers.length > MAX_COURTYARD_AVATARS) {
    drawOverflowBadge(ctx, {
      x: cx + radius,
      y: cy - radius + 12,
      count: finishedPlayers.length - MAX_COURTYARD_AVATARS,
    })
  }

  drawParticles(ctx, particles)

  for (const c of confetti) {
    ctx.save()
    ctx.translate(c.x, c.y)
    ctx.rotate(c.rot)
    ctx.fillStyle = c.color
    ctx.fillRect(-c.w * 0.5, -c.h * 0.5, c.w, c.h)
    ctx.restore()
  }
}

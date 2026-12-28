import {
  ACCESSORY_SVG_PAD,
  BUILTIN_ACCESSORIES,
  BUILTIN_AVATARS,
  type AvatarOutfit,
  type AvatarPose,
  type AvatarTorsoStyle,
  type ResolvedOutfitPalette,
  getAccessoryDataUrl,
  getAccessoryPlacement,
  getAvatarById,
  getAvatarOutfitPalette,
} from "@razzia/common/avatars"
import {
  resolveSharedOutfit,
  type AvatarHandTransform,
  type AvatarOutfitDrawContext,
  type AvatarTorsoRect,
  type CustomAvatarOutfit,
  type CustomOutfitRenderHooks,
  type DrawAvatarOutfit,
} from "./outfits"

export type { AvatarOutfit, DrawAvatarOutfit }

export interface DrawAvatarOptions {
  avatarId?: string
  accessoryId?: string
  x: number
  y: number
  size: number
  pose?: AvatarPose
  timeSec?: number
  facing?: 1 | -1
  label?: string
  tintRingColor?: string
  showLimbs?: boolean
  outfit?: DrawAvatarOutfit
  outfitColor?: string
  customOutfit?: CustomAvatarOutfit
  showShadow?: boolean
  showDust?: boolean
  labelPosition?: "top" | "bottom"
}

interface EffectiveOutfit {
  baseOutfit: AvatarOutfit
  torsoStyle: AvatarTorsoStyle
  palette: ResolvedOutfitPalette
  render?: CustomOutfitRenderHooks
}

const DEFAULT_TORSO_BY_BASE: Record<AvatarOutfit, AvatarTorsoStyle> = {
  casual: "hoodie",
  spacesuit: "chest-pack",
  sporty: "stripe",
}

const getTorsoRect = (size: number): AvatarTorsoRect => ({
  cx: 0,
  cy: size * 0.17,
  width: size * 0.36,
  height: size * 0.25,
  topY: size * 0.045,
  bottomY: size * 0.295,
})

const resolveEffectiveOutfit = (opts: DrawAvatarOptions): EffectiveOutfit => {
  const shared = opts.customOutfit ? null : resolveSharedOutfit(opts.outfit)
  const spec = opts.customOutfit ?? shared

  if (spec) {
    const baseOutfit = spec.base ?? "casual"
    const torsoStyle = spec.torsoStyle ?? DEFAULT_TORSO_BY_BASE[baseOutfit]
    const shouldOverrideTrim =
      opts.outfitColor !== undefined &&
      (shared !== null || spec.colors?.trim === undefined)
    const customColors = shouldOverrideTrim
      ? { ...spec.colors, trim: opts.outfitColor }
      : spec.colors

    return {
      baseOutfit,
      torsoStyle,
      palette: getAvatarOutfitPalette({
        avatarId: opts.avatarId,
        outfit: baseOutfit,
        outfitColor: opts.outfitColor,
        customColors,
      }),
      render: spec.render,
    }
  }

  const baseOutfit: AvatarOutfit =
    opts.outfit === "spacesuit" || opts.outfit === "sporty"
      ? opts.outfit
      : "casual"

  return {
    baseOutfit,
    torsoStyle: DEFAULT_TORSO_BY_BASE[baseOutfit],
    palette: getAvatarOutfitPalette({
      avatarId: opts.avatarId,
      outfit: baseOutfit,
      outfitColor: opts.outfitColor,
    }),
  }
}

const OUTLINE_FALLBACK = "#334155"
const imageCache = new Map<string, HTMLImageElement>()

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value))

const getOrLoadImage = (url: string): HTMLImageElement | null => {
  if (!url || typeof Image === "undefined") {
    return null
  }

  const existing = imageCache.get(url)

  if (existing) {
    return existing.complete && existing.naturalWidth > 0 ? existing : null
  }

  const img = new Image()
  img.decoding = "async"
  img.src = url
  imageCache.set(url, img)

  return img.complete && img.naturalWidth > 0 ? img : null
}

export const preloadAvatarAssets = (
  avatarIds?: string[],
  accessoryIds?: string[],
): void => {
  if (typeof Image === "undefined") {
    return
  }

  const targets =
    avatarIds && avatarIds.length > 0
      ? avatarIds.map((id) => getAvatarById(id).imageUrl)
      : BUILTIN_AVATARS.map((item) => item.imageUrl)

  for (const url of targets) {
    getOrLoadImage(url)
  }

  const accIds =
    accessoryIds && accessoryIds.length > 0
      ? accessoryIds
      : BUILTIN_ACCESSORIES.map((item) => item.id)

  for (const id of accIds) {
    const dataUrl = getAccessoryDataUrl(id)

    if (dataUrl) {
      getOrLoadImage(dataUrl)
    }
  }
}

interface JointAngles {
  upper: number
  lower: number
}

interface RigPose {
  bobY: number
  lean: number
  scaleX: number
  scaleY: number
  frontLeg: JointAngles
  backLeg: JointAngles
  frontArm: JointAngles
  backArm: JointAngles
  showStars: boolean
}

const computeRunLeg = (phase: number): JointAngles => {
  const hip = Math.sin(phase) * 0.68 + 0.08
  const kneeBend = clamp(
    0.72 - 0.38 * Math.sin(phase) + 0.32 * Math.cos(phase),
    0.16,
    1.45,
  )

  return {
    upper: hip,
    lower: hip - kneeBend,
  }
}

const computeRunArmFront = (phase: number): JointAngles => {
  const swing = Math.sin(phase)
  const shoulder = 0.62 + swing * 0.44
  const elbowBend = 1.05 + swing * 0.28

  return {
    upper: shoulder,
    lower: shoulder + elbowBend,
  }
}

const computeRunArmBack = (phase: number): JointAngles => {
  const swing = Math.sin(phase)
  const shoulder = -0.78 - swing * 0.44
  const elbowBend = 0.64 - swing * 0.18

  return {
    upper: shoulder,
    lower: shoulder + elbowBend,
  }
}

const computeRigPose = (pose: AvatarPose, timeSec: number): RigPose => {
  switch (pose) {
    case "run": {
      const phase = timeSec * 12.2
      const bounce = Math.abs(Math.sin(phase))

      return {
        bobY: -bounce * 0.06,
        lean: 0.09,
        scaleX: 1,
        scaleY: 1,
        frontLeg: computeRunLeg(phase),
        backLeg: computeRunLeg(phase + Math.PI),
        frontArm: computeRunArmFront(phase + Math.PI),
        backArm: computeRunArmBack(phase + Math.PI),
        showStars: false,
      }
    }

    case "jump": {
      return {
        bobY: -0.085,
        lean: 0.05,
        scaleX: 0.96,
        scaleY: 1.04,
        frontLeg: { upper: 0.72, lower: -0.16 },
        backLeg: { upper: -0.26, lower: -1.25 },
        frontArm: { upper: 1.25, lower: 2.15 },
        backArm: { upper: -1.35, lower: -0.75 },
        showStars: false,
      }
    }

    case "duck": {
      return {
        bobY: 0.12,
        lean: 0.12,
        scaleX: 1.13,
        scaleY: 0.78,
        frontLeg: { upper: 0.86, lower: -0.72 },
        backLeg: { upper: -0.38, lower: -1.15 },
        frontArm: { upper: 0.25, lower: 1.22 },
        backArm: { upper: -1.0, lower: -0.4 },
        showStars: false,
      }
    }

    case "stumble": {
      const wobble = Math.sin(timeSec * 20)

      return {
        bobY: Math.abs(wobble) * 0.036,
        lean: -0.12 + wobble * 0.16,
        scaleX: 1,
        scaleY: 1,
        frontLeg: { upper: 0.4 + wobble * 0.32, lower: -0.5 },
        backLeg: { upper: -0.4 - wobble * 0.28, lower: -0.95 },
        frontArm: { upper: 0.95 + wobble * 0.48, lower: 1.95 + wobble * 0.34 },
        backArm: { upper: -1.25 - wobble * 0.48, lower: -1.85 },
        showStars: true,
      }
    }

    case "celebrate": {
      const hop = Math.abs(Math.sin(timeSec * 8.4))
      const wave = Math.sin(timeSec * 12.5)

      return {
        bobY: -hop * 0.095,
        lean: wave * 0.04,
        scaleX: 1 + (1 - hop) * 0.035,
        scaleY: 1 + hop * 0.035,
        frontLeg: { upper: 0.04, lower: 0 },
        backLeg: { upper: -0.04, lower: 0 },
        frontArm: { upper: 0, lower: 0 },
        backArm: { upper: 0, lower: 0 },
        showStars: false,
      }
    }

    case "idle": {
      const breath = Math.sin(timeSec * 3.0)

      return {
        bobY: breath * 0.014,
        lean: 0,
        scaleX: 1 + breath * 0.012,
        scaleY: 1 - breath * 0.014,
        frontLeg: { upper: 0, lower: 0 },
        backLeg: { upper: 0, lower: 0 },
        frontArm: { upper: 0, lower: 0 },
        backArm: { upper: 0, lower: 0 },
        showStars: false,
      }
    }
  }
}

const drawGroundShadow = (
  ctx: CanvasRenderingContext2D,
  options: { size: number; bobY: number },
): void => {
  const { size, bobY } = options
  const lift = Math.max(0, -bobY)
  const scale = Math.max(0.58, 1 - lift * 2.0)

  ctx.save()
  ctx.beginPath()
  ctx.ellipse(
    0,
    size * 0.468,
    size * 0.22 * scale,
    size * 0.044 * scale,
    0,
    0,
    Math.PI * 2,
  )
  ctx.fillStyle = "rgba(15, 23, 42, 0.22)"
  ctx.fill()
  ctx.restore()
}

const drawDustPuffs = (
  ctx: CanvasRenderingContext2D,
  options: { size: number; timeSec: number; facing: 1 | -1 },
): void => {
  const { size, timeSec, facing } = options

  ctx.save()
  ctx.scale(facing, 1)

  for (let i = 0; i < 3; i += 1) {
    const cycle = (timeSec * 2.8 + i / 3) % 1
    const px = -size * (0.14 + cycle * 0.32)
    const py = size * (0.43 - Math.sin(cycle * Math.PI) * 0.06 - i * 0.012)
    const radius = size * (0.04 + cycle * 0.052)
    const alpha = (1 - cycle) * 0.44

    ctx.beginPath()
    ctx.arc(px, py, radius, 0, Math.PI * 2)
    ctx.fillStyle = `rgba(241, 245, 249, ${alpha.toFixed(3)})`
    ctx.fill()
  }

  ctx.restore()
}

const drawHeadAndAccessory = (
  ctx: CanvasRenderingContext2D,
  options: {
    avatarId?: string
    accessoryId?: string
    headSize: number
    headCenterY: number
    size: number
    tintRingColor?: string
  },
): void => {
  const {
    avatarId,
    accessoryId,
    headSize,
    headCenterY,
    size,
    tintRingColor,
  } = options
  const avatar = getAvatarById(avatarId)
  const headRadius = headSize * 0.42

  if (tintRingColor) {
    ctx.beginPath()
    ctx.arc(0, headCenterY, headRadius * 1.18, 0, Math.PI * 2)
    ctx.fillStyle = tintRingColor
    ctx.fill()
  }

  const headImg = getOrLoadImage(avatar.imageUrl)

  if (headImg) {
    ctx.drawImage(
      headImg,
      -headSize / 2,
      headCenterY - headSize / 2,
      headSize,
      headSize,
    )
  } else {
    ctx.beginPath()
    ctx.arc(0, headCenterY, headRadius, 0, Math.PI * 2)
    ctx.fillStyle = avatar.bodyColor
    ctx.fill()
    ctx.lineWidth = Math.max(1.8, size * 0.028)
    ctx.strokeStyle = OUTLINE_FALLBACK
    ctx.stroke()
  }

  const accUrl = getAccessoryDataUrl(accessoryId)
  const placement = getAccessoryPlacement(avatar.id, accessoryId)

  if (accUrl && placement) {
    const accImg = getOrLoadImage(accUrl)

    if (accImg) {
      const unit = headSize / 128
      const originX = -headSize / 2
      const originY = headCenterY - headSize / 2
      const pad = ACCESSORY_SVG_PAD * unit
      const drawSpan = (128 + ACCESSORY_SVG_PAD * 2) * unit

      ctx.save()
      ctx.translate(
        originX + placement.anchorX * unit,
        originY + placement.anchorY * unit,
      )
      ctx.scale(placement.scaleX, placement.scaleY)
      ctx.translate(-placement.baseX * unit, -placement.baseY * unit)
      ctx.drawImage(accImg, -pad, -pad, drawSpan, drawSpan)
      ctx.restore()
    }
  }
}

const drawNeckConnector = (
  ctx: CanvasRenderingContext2D,
  options: { size: number; palette: ResolvedOutfitPalette },
): void => {
  const { size, palette } = options
  const nw = size * 0.095
  const nh = size * 0.12

  ctx.save()
  ctx.beginPath()
  ctx.roundRect(-nw / 2, -size * 0.015, nw, nh, nw * 0.48)
  ctx.fillStyle = palette.handFill
  ctx.fill()
  ctx.fillStyle = palette.handShade
  ctx.globalAlpha = 0.34
  ctx.beginPath()
  ctx.roundRect(-nw / 2, -size * 0.015, nw, nh * 0.56, nw * 0.42)
  ctx.fill()
  ctx.restore()
}

const drawLowTopSneaker = (
  ctx: CanvasRenderingContext2D,
  options: {
    x: number
    y: number
    angle: number
    size: number
    strokeW: number
    palette: ResolvedOutfitPalette
    flipX?: 1 | -1
  },
): void => {
  const { x, y, angle, size, strokeW, palette, flipX = 1 } = options
  const w = size * 0.14
  const h = size * 0.078

  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(angle)
  ctx.scale(flipX, 1)

  // Clean rounded low-top sneaker silhouette
  ctx.beginPath()
  ctx.moveTo(-w * 0.46, -h * 0.55)
  ctx.quadraticCurveTo(w * 0.05, -h * 0.62, w * 0.34, -h * 0.32)
  ctx.quadraticCurveTo(w * 0.66, -h * 0.12, w * 0.68, h * 0.25)
  ctx.lineTo(w * 0.66, h * 0.46)
  ctx.lineTo(-w * 0.48, h * 0.46)
  ctx.quadraticCurveTo(-w * 0.58, h * 0.14, -w * 0.46, -h * 0.55)
  ctx.closePath()
  ctx.fillStyle = palette.shoeFill
  ctx.fill()

  // Soft crisp white midsole
  ctx.save()
  ctx.clip()
  ctx.fillStyle = palette.shoeSole
  ctx.fillRect(-w * 0.6, h * 0.18, w * 1.4, h * 0.36)
  ctx.fillStyle = "rgba(255,255,255,0.4)"
  ctx.beginPath()
  ctx.ellipse(-w * 0.05, -h * 0.22, w * 0.28, h * 0.16, -0.2, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()

  ctx.lineWidth = strokeW
  ctx.lineJoin = "round"
  ctx.strokeStyle = palette.shoeStroke
  ctx.stroke()

  // Two clean white lace ticks
  ctx.beginPath()
  ctx.lineWidth = Math.max(1.1, strokeW * 0.62)
  ctx.lineCap = "round"
  ctx.strokeStyle = "#FFFFFF"
  ctx.moveTo(w * 0.08, -h * 0.26)
  ctx.lineTo(w * 0.24, -h * 0.14)
  ctx.moveTo(w * 0.18, -h * 0.04)
  ctx.lineTo(w * 0.36, h * 0.06)
  ctx.stroke()

  ctx.restore()
}

const drawSpacesuitChestPack = (
  ctx: CanvasRenderingContext2D,
  options: {
    cx: number
    cy: number
    size: number
    strokeW: number
    palette: ResolvedOutfitPalette
  },
): void => {
  const { cx, cy, size, strokeW, palette } = options
  const pw = size * 0.15
  const ph = size * 0.098

  ctx.save()
  ctx.beginPath()
  ctx.roundRect(cx - pw / 2, cy - ph / 2, pw, ph, size * 0.022)
  ctx.fillStyle = "#E2E8F0"
  ctx.fill()
  ctx.lineWidth = Math.max(1.2, strokeW * 0.78)
  ctx.strokeStyle = palette.shirtStroke
  ctx.stroke()

  const pad = size * 0.015
  const panelW = (pw - pad * 3) * 0.44
  const panelH = ph - pad * 2
  ctx.fillStyle = palette.trimColor
  ctx.beginPath()
  ctx.roundRect(cx - pw / 2 + pad, cy - ph / 2 + pad, panelW, panelH, 2.5)
  ctx.fill()

  const rx = cx + pad * 0.3
  const bw = (pw - pad * 3) * 0.22
  const bh = (panelH - pad * 0.45) * 0.5
  ctx.fillStyle = palette.trimColor
  ctx.fillRect(rx, cy - ph / 2 + pad, bw, bh)
  ctx.fillStyle = "#38BDF8"
  ctx.fillRect(rx + bw + pad * 0.4, cy - ph / 2 + pad, bw, bh)
  ctx.fillStyle = "#94A3B8"
  ctx.fillRect(rx, cy - ph / 2 + pad + bh + pad * 0.45, bw, bh)
  ctx.fillStyle = "#FACC15"
  ctx.fillRect(
    rx + bw + pad * 0.4,
    cy - ph / 2 + pad + bh + pad * 0.45,
    bw,
    bh,
  )
  ctx.restore()
}

const tracePearTorsoPath = (
  ctx: CanvasRenderingContext2D,
  size: number,
): void => {
  const topY = size * 0.045
  const botY = size * 0.295
  const topW = size * 0.145
  const midW = size * 0.175
  const botW = size * 0.162

  ctx.beginPath()
  ctx.moveTo(-topW * 0.68, topY)
  ctx.bezierCurveTo(
    -topW * 1.15,
    topY + size * 0.012,
    -midW,
    topY + size * 0.075,
    -botW,
    botY - size * 0.04,
  )
  ctx.quadraticCurveTo(-botW, botY, -botW + size * 0.04, botY)
  ctx.lineTo(botW - size * 0.04, botY)
  ctx.quadraticCurveTo(botW, botY, botW, botY - size * 0.04)
  ctx.bezierCurveTo(
    midW,
    topY + size * 0.075,
    topW * 1.15,
    topY + size * 0.012,
    topW * 0.68,
    topY,
  )
  ctx.closePath()
}

const drawApronTorsoDetails = (
  ctx: CanvasRenderingContext2D,
  options: {
    size: number
    palette: ResolvedOutfitPalette
    strokeW: number
    isFront: boolean
  },
): void => {
  const { size, palette, strokeW, isFront } = options

  // Neck strap curving under the chin collar
  ctx.beginPath()
  ctx.moveTo(isFront ? -size * 0.068 : -size * 0.035, size * 0.048)
  ctx.lineTo(isFront ? -size * 0.068 : -size * 0.01, size * 0.145)
  ctx.moveTo(isFront ? size * 0.068 : size * 0.075, size * 0.048)
  ctx.lineTo(isFront ? size * 0.068 : size * 0.088, size * 0.145)
  ctx.strokeStyle = palette.trimColor
  ctx.lineWidth = Math.max(2, strokeW * 1.65)
  ctx.lineCap = "round"
  ctx.stroke()

  // Contrasting waist tie band wrapping the torso
  ctx.fillStyle = palette.trimShade
  ctx.fillRect(-size * 0.2, size * 0.195, size * 0.4, size * 0.032)

  // Main apron bib and skirt panel
  const bibLeft = isFront ? -size * 0.115 : -size * 0.055
  const bibRight = isFront ? size * 0.115 : size * 0.165
  const bibTop = size * 0.125
  const bibBot = size * 0.3

  ctx.beginPath()
  ctx.moveTo(bibLeft + size * 0.012, bibTop)
  ctx.lineTo(bibRight - size * 0.012, bibTop)
  ctx.quadraticCurveTo(bibRight, bibTop, bibRight, bibTop + size * 0.016)
  ctx.lineTo(bibRight + size * 0.02, bibBot)
  ctx.lineTo(bibLeft - (isFront ? size * 0.02 : 0), bibBot)
  ctx.lineTo(bibLeft, bibTop + size * 0.016)
  ctx.quadraticCurveTo(
    bibLeft,
    bibTop,
    bibLeft + size * 0.012,
    bibTop,
  )
  ctx.closePath()
  ctx.fillStyle = palette.trimColor
  ctx.fill()
  ctx.lineWidth = Math.max(1.1, strokeW * 0.72)
  ctx.strokeStyle = palette.trimShade
  ctx.stroke()

  // Subtle front pocket detail
  const px = isFront ? 0 : size * 0.058
  ctx.beginPath()
  ctx.roundRect(
    px - size * 0.048,
    size * 0.228,
    size * 0.096,
    size * 0.042,
    size * 0.01,
  )
  ctx.fillStyle = palette.trimShade
  ctx.globalAlpha = 0.42
  ctx.fill()
  ctx.globalAlpha = 1
}

const drawOverallsTorsoDetails = (
  ctx: CanvasRenderingContext2D,
  options: {
    size: number
    palette: ResolvedOutfitPalette
    strokeW: number
    isFront: boolean
  },
): void => {
  const { size, palette, strokeW, isFront } = options

  // Lower overalls waist panel matching pants color
  ctx.fillStyle = palette.pantsFill
  ctx.fillRect(-size * 0.2, size * 0.195, size * 0.4, size * 0.11)

  // Vertical shoulder straps
  const straps = isFront ? [-size * 0.072, size * 0.072] : [-size * 0.032, size * 0.068]
  const strapW = size * 0.04

  for (const sx of straps) {
    ctx.fillStyle = palette.pantsFill
    ctx.fillRect(sx - strapW / 2, size * 0.045, strapW, size * 0.115)
    ctx.strokeStyle = palette.pantsStroke
    ctx.lineWidth = Math.max(1, strokeW * 0.65)
    ctx.strokeRect(sx - strapW / 2, size * 0.045, strapW, size * 0.115)
  }

  // Front bib flap
  const bibLeft = isFront ? -size * 0.095 : -size * 0.045
  const bibW = isFront ? size * 0.19 : size * 0.145
  ctx.beginPath()
  ctx.roundRect(bibLeft, size * 0.125, bibW, size * 0.095, size * 0.018)
  ctx.fillStyle = palette.pantsFill
  ctx.fill()
  ctx.strokeStyle = palette.pantsStroke
  ctx.lineWidth = Math.max(1.1, strokeW * 0.72)
  ctx.stroke()

  // Bib pocket & tiny round brass/accent buttons
  ctx.beginPath()
  ctx.roundRect(
    bibLeft + bibW * 0.26,
    size * 0.155,
    bibW * 0.48,
    size * 0.042,
    size * 0.008,
  )
  ctx.fillStyle = palette.pantsShade
  ctx.globalAlpha = 0.55
  ctx.fill()
  ctx.globalAlpha = 1

  for (const sx of straps) {
    ctx.beginPath()
    ctx.arc(sx, size * 0.14, size * 0.015, 0, Math.PI * 2)
    ctx.fillStyle = palette.trimColor
    ctx.fill()
    ctx.strokeStyle = palette.trimShade
    ctx.lineWidth = Math.max(0.8, strokeW * 0.5)
    ctx.stroke()
  }
}

const drawBeltTorsoDetails = (
  ctx: CanvasRenderingContext2D,
  options: {
    size: number
    palette: ResolvedOutfitPalette
    strokeW: number
    isFront: boolean
  },
): void => {
  const { size, palette, strokeW, isFront } = options

  // Tailored neckline seam on front view
  if (isFront) {
    ctx.beginPath()
    ctx.moveTo(-size * 0.062, size * 0.05)
    ctx.quadraticCurveTo(0, size * 0.092, size * 0.062, size * 0.05)
    ctx.strokeStyle = palette.shirtStroke
    ctx.lineWidth = Math.max(1.1, strokeW * 0.78)
    ctx.lineCap = "round"
    ctx.stroke()
  }

  // Waist belt strap
  ctx.fillStyle = palette.trimColor
  ctx.fillRect(-size * 0.2, size * 0.205, size * 0.4, size * 0.042)
  ctx.fillStyle = palette.trimShade
  ctx.fillRect(-size * 0.2, size * 0.236, size * 0.4, size * 0.012)

  // Rounded center buckle
  const bx = isFront ? 0 : size * 0.048
  const bw = size * 0.072
  const bh = size * 0.056
  ctx.beginPath()
  ctx.roundRect(bx - bw / 2, size * 0.226 - bh / 2, bw, bh, size * 0.014)
  ctx.fillStyle = "#FDE68A"
  ctx.fill()
  ctx.lineWidth = Math.max(1.1, strokeW * 0.75)
  ctx.strokeStyle = palette.pantsStroke
  ctx.stroke()

  ctx.beginPath()
  ctx.roundRect(
    bx - bw * 0.24,
    size * 0.226 - bh * 0.24,
    bw * 0.48,
    bh * 0.48,
    size * 0.006,
  )
  ctx.fillStyle = palette.trimColor
  ctx.fill()
}

const drawCurvedTorso = (
  ctx: CanvasRenderingContext2D,
  options: {
    size: number
    torsoStyle: AvatarTorsoStyle
    palette: ResolvedOutfitPalette
    strokeW: number
    isFront: boolean
  },
): void => {
  const { size, torsoStyle, palette, strokeW, isFront } = options

  ctx.save()
  tracePearTorsoPath(ctx, size)
  ctx.fillStyle = palette.shirtFill
  ctx.fill()

  ctx.save()
  ctx.clip()

  // Soft top-left highlight & bottom crescent shade
  ctx.beginPath()
  ctx.ellipse(
    -size * 0.06,
    size * 0.11,
    size * 0.11,
    size * 0.08,
    0,
    0,
    Math.PI * 2,
  )
  ctx.fillStyle = palette.shirtHighlight
  ctx.globalAlpha = 0.36
  ctx.fill()
  ctx.globalAlpha = 1

  ctx.beginPath()
  ctx.ellipse(
    size * 0.01,
    size * 0.3,
    size * 0.22,
    size * 0.075,
    0,
    0,
    Math.PI * 2,
  )
  ctx.fillStyle = palette.shirtShade
  ctx.globalAlpha = 0.48
  ctx.fill()
  ctx.globalAlpha = 1

  if (torsoStyle === "hoodie") {
    // Cozy raglan shoulder panels
    ctx.fillStyle = palette.sleeveFill
    ctx.beginPath()
    ctx.moveTo(-size * 0.2, size * 0.15)
    ctx.quadraticCurveTo(
      -size * 0.18,
      size * 0.04,
      -size * 0.06,
      size * 0.04,
    )
    ctx.lineTo(-size * 0.08, size * 0.16)
    ctx.closePath()
    ctx.fill()

    ctx.beginPath()
    ctx.moveTo(size * 0.2, size * 0.15)
    ctx.quadraticCurveTo(size * 0.18, size * 0.04, size * 0.06, size * 0.04)
    ctx.lineTo(size * 0.08, size * 0.16)
    ctx.closePath()
    ctx.fill()

    // Ribbed bottom hem
    ctx.fillStyle = palette.sleeveFill
    ctx.fillRect(-size * 0.2, size * 0.258, size * 0.4, size * 0.05)

    // Subtle pocket & hoodie collar line on front
    if (isFront) {
      ctx.beginPath()
      ctx.moveTo(-size * 0.07, size * 0.055)
      ctx.quadraticCurveTo(0, size * 0.1, size * 0.07, size * 0.055)
      ctx.strokeStyle = palette.trimColor
      ctx.lineWidth = Math.max(1.4, strokeW * 1.05)
      ctx.lineCap = "round"
      ctx.stroke()

      ctx.beginPath()
      ctx.moveTo(-size * 0.08, size * 0.205)
      ctx.quadraticCurveTo(0, size * 0.195, size * 0.08, size * 0.205)
      ctx.lineTo(size * 0.095, size * 0.254)
      ctx.quadraticCurveTo(0, size * 0.268, -size * 0.095, size * 0.254)
      ctx.closePath()
      ctx.fillStyle = palette.shirtShade
      ctx.globalAlpha = 0.48
      ctx.fill()
      ctx.globalAlpha = 1
      ctx.strokeStyle = palette.shirtStroke
      ctx.lineWidth = Math.max(1, strokeW * 0.6)
      ctx.stroke()
    }
  } else if (torsoStyle === "chest-pack") {
    ctx.fillStyle = palette.trimColor
    ctx.fillRect(-size * 0.2, size * 0.228, size * 0.4, size * 0.036)
  } else if (torsoStyle === "stripe") {
    ctx.fillStyle = palette.trimColor
    ctx.globalAlpha = 0.9
    ctx.fillRect(-size * 0.2, size * 0.14, size * 0.4, size * 0.052)
    ctx.globalAlpha = 1
    ctx.fillStyle = palette.shirtShade
    ctx.fillRect(-size * 0.2, size * 0.262, size * 0.4, size * 0.04)

    if (isFront) {
      ctx.beginPath()
      ctx.moveTo(-size * 0.065, size * 0.048)
      ctx.lineTo(0, size * 0.105)
      ctx.lineTo(size * 0.065, size * 0.048)
      ctx.strokeStyle = "#FFFFFF"
      ctx.lineWidth = Math.max(1.6, strokeW * 1.1)
      ctx.lineCap = "round"
      ctx.lineJoin = "round"
      ctx.stroke()
    }
  } else if (torsoStyle === "apron") {
    drawApronTorsoDetails(ctx, { size, palette, strokeW, isFront })
  } else if (torsoStyle === "overalls") {
    drawOverallsTorsoDetails(ctx, { size, palette, strokeW, isFront })
  } else if (torsoStyle === "belt") {
    drawBeltTorsoDetails(ctx, { size, palette, strokeW, isFront })
  }

  // Soft cast shadow from chin onto the collar
  ctx.beginPath()
  ctx.ellipse(0, size * 0.05, size * 0.14, size * 0.058, 0, 0, Math.PI * 2)
  ctx.fillStyle = "rgba(15, 23, 42, 0.15)"
  ctx.fill()

  ctx.restore()

  // Soft hue-tinted final torso outline
  tracePearTorsoPath(ctx, size)
  ctx.lineWidth = strokeW
  ctx.lineJoin = "round"
  ctx.strokeStyle = palette.shirtStroke
  ctx.stroke()

  if (torsoStyle === "chest-pack") {
    drawSpacesuitChestPack(ctx, {
      cx: isFront ? 0 : size * 0.02,
      cy: size * 0.168,
      size,
      strokeW,
      palette,
    })
  }

  ctx.restore()
}

const drawChibiHand = (
  ctx: CanvasRenderingContext2D,
  options: {
    x: number
    y: number
    angle: number
    size: number
    strokeW: number
    isBack: boolean
    palette: ResolvedOutfitPalette
  },
): void => {
  const { x, y, angle, size, strokeW, isBack, palette } = options
  const r = size * 0.052

  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(angle)

  ctx.beginPath()
  ctx.ellipse(0, 0, r * 1.04, r * 0.9, 0, 0, Math.PI * 2)
  ctx.fillStyle = isBack ? palette.handShade : palette.handFill
  ctx.fill()
  ctx.lineWidth = Math.max(1.2, strokeW * 0.9)
  ctx.strokeStyle = palette.handStroke
  ctx.stroke()

  // Cute small thumb bump
  ctx.beginPath()
  ctx.ellipse(
    r * 0.35,
    -r * 0.62,
    r * 0.48,
    r * 0.34,
    -0.4,
    0,
    Math.PI * 2,
  )
  ctx.fillStyle = isBack ? palette.handShade : palette.handFill
  ctx.fill()
  ctx.lineWidth = Math.max(1.1, strokeW * 0.78)
  ctx.strokeStyle = palette.handStroke
  ctx.stroke()

  // Soft top highlight
  if (!isBack) {
    ctx.beginPath()
    ctx.ellipse(-r * 0.22, -r * 0.24, r * 0.38, r * 0.22, -0.2, 0, Math.PI * 2)
    ctx.fillStyle = palette.handHighlight
    ctx.globalAlpha = 0.48
    ctx.fill()
    ctx.globalAlpha = 1
  }

  ctx.restore()
}

const drawFrontFacingLegs = (
  ctx: CanvasRenderingContext2D,
  options: {
    size: number
    outfit: AvatarOutfit
    palette: ResolvedOutfitPalette
    strokeW: number
    legLift: number
  },
): void => {
  const { size, outfit, palette, strokeW, legLift } = options
  const yShift = legLift * size
  const legW = size * 0.114
  const leftX = -size * 0.132
  const rightX = size * 0.018
  const topY = size * 0.265 + yShift

  ctx.save()

  if (outfit === "sporty") {
    const shortH = size * 0.088
    const calfH = size * 0.068

    for (const lx of [leftX, rightX]) {
      // Athletic shorts leg
      ctx.beginPath()
      ctx.roundRect(lx, topY, legW, shortH, size * 0.022)
      ctx.fillStyle = palette.pantsFill
      ctx.fill()
      ctx.lineWidth = strokeW
      ctx.strokeStyle = palette.pantsStroke
      ctx.stroke()

      // Character-colored lower leg
      ctx.beginPath()
      ctx.roundRect(
        lx + legW * 0.2,
        topY + shortH - size * 0.014,
        legW * 0.6,
        calfH,
        size * 0.02,
      )
      ctx.fillStyle = palette.handFill
      ctx.fill()
      ctx.lineWidth = Math.max(1.2, strokeW * 0.85)
      ctx.strokeStyle = palette.handStroke
      ctx.stroke()

      // Crisp white athletic sock band
      ctx.beginPath()
      ctx.roundRect(
        lx + legW * 0.18,
        topY + shortH + calfH * 0.42,
        legW * 0.64,
        size * 0.036,
        size * 0.012,
      )
      ctx.fillStyle = palette.sockFill
      ctx.fill()
      ctx.lineWidth = Math.max(1, strokeW * 0.7)
      ctx.strokeStyle = palette.pantsStroke
      ctx.stroke()
    }
  } else {
    const legH = size * 0.146

    for (const lx of [leftX, rightX]) {
      // Natural upright tapered joggers / suit legs
      ctx.beginPath()
      ctx.roundRect(lx, topY, legW, legH, size * 0.028)
      ctx.fillStyle = palette.pantsFill
      ctx.fill()
      ctx.lineWidth = strokeW
      ctx.strokeStyle = palette.pantsStroke
      ctx.stroke()

      // Clean cuff band at ankle
      ctx.beginPath()
      ctx.roundRect(
        lx + size * 0.004,
        topY + legH - size * 0.03,
        legW - size * 0.008,
        size * 0.03,
        size * 0.012,
      )
      ctx.fillStyle = palette.pantsShade
      ctx.fill()
      ctx.lineWidth = Math.max(1, strokeW * 0.75)
      ctx.strokeStyle = palette.pantsStroke
      ctx.stroke()
    }
  }

  // Clean front-facing low-top sneakers gently angled outward
  drawLowTopSneaker(ctx, {
    x: leftX + legW * 0.46,
    y: size * 0.43 + yShift,
    angle: -0.04,
    size,
    strokeW,
    palette,
    flipX: -1,
  })

  drawLowTopSneaker(ctx, {
    x: rightX + legW * 0.54,
    y: size * 0.43 + yShift,
    angle: 0.04,
    size,
    strokeW,
    palette,
    flipX: 1,
  })

  ctx.restore()
}

interface ComputedArmGeometry {
  sx: number
  sy: number
  cx: number
  cy: number
  wx: number
  wy: number
  hand: AvatarHandTransform
}

const computeFrontArmGeometry = (options: {
  side: -1 | 1
  pose: AvatarPose
  timeSec: number
  size: number
}): ComputedArmGeometry => {
  const { side, pose, timeSec, size } = options
  const isCelebrate = pose === "celebrate"
  const sway = isCelebrate
    ? Math.sin(timeSec * 12.5) * 0.018
    : Math.sin(timeSec * 3.0) * 0.008

  const sx = side * size * 0.145
  const sy = size * 0.095
  const cx = side * size * (isCelebrate ? 0.225 : 0.205)
  const cy = size * (isCelebrate ? 0.025 + sway : 0.155 + sway)
  const wx = side * size * (isCelebrate ? 0.26 : 0.22)
  const wy = size * (isCelebrate ? -0.065 + sway : 0.245 + sway)
  const handOffsetY = isCelebrate ? -size * 0.044 : size * 0.042
  const handAngle = isCelebrate ? side * -0.45 : side * 0.28

  return {
    sx,
    sy,
    cx,
    cy,
    wx,
    wy,
    hand: {
      x: wx + side * size * (isCelebrate ? 0.016 : 0.008),
      y: wy + handOffsetY,
      angle: handAngle,
    },
  }
}

const drawFrontFacingArm = (
  ctx: CanvasRenderingContext2D,
  options: {
    side: -1 | 1
    pose: AvatarPose
    timeSec: number
    size: number
    palette: ResolvedOutfitPalette
    strokeW: number
  },
): AvatarHandTransform => {
  const { side, pose, timeSec, size, palette, strokeW } = options
  const geom = computeFrontArmGeometry({ side, pose, timeSec, size })
  const armThick = size * 0.072

  ctx.save()
  ctx.lineCap = "round"
  ctx.lineJoin = "round"

  // Soft darker-hue outline
  ctx.beginPath()
  ctx.moveTo(geom.sx, geom.sy)
  ctx.quadraticCurveTo(geom.cx, geom.cy, geom.wx, geom.wy)
  ctx.strokeStyle = palette.sleeveStroke
  ctx.lineWidth = armThick + strokeW * 1.6
  ctx.stroke()

  // Sleeve fill
  ctx.strokeStyle = palette.sleeveFill
  ctx.lineWidth = armThick
  ctx.stroke()

  // Small wrist cuff dot/band
  ctx.beginPath()
  ctx.arc(geom.wx, geom.wy, armThick * 0.48, 0, Math.PI * 2)
  ctx.fillStyle = palette.trimColor
  ctx.fill()
  ctx.lineWidth = Math.max(1, strokeW * 0.72)
  ctx.strokeStyle = palette.sleeveStroke
  ctx.stroke()

  drawChibiHand(ctx, {
    x: geom.hand.x,
    y: geom.hand.y,
    angle: geom.hand.angle,
    size,
    strokeW,
    isBack: false,
    palette,
  })

  ctx.restore()

  return geom.hand
}

const drawCurvedSideLeg = (
  ctx: CanvasRenderingContext2D,
  options: {
    hipX: number
    hipY: number
    angles: JointAngles
    size: number
    isBack: boolean
    palette: ResolvedOutfitPalette
    outfit: AvatarOutfit
    strokeW: number
  },
): void => {
  const { hipX, hipY, angles, size, isBack, palette, outfit, strokeW } = options
  const thighLen = size * 0.112
  const shinLen = size * 0.112
  const thickness = size * 0.088

  const kneeX = hipX + Math.sin(angles.upper) * thighLen
  const kneeY = hipY + Math.cos(angles.upper) * thighLen
  const ankleX = kneeX + Math.sin(angles.lower) * shinLen
  const ankleY = kneeY + Math.cos(angles.lower) * shinLen

  const midX = (hipX + kneeX + ankleX) / 3
  const midY = (hipY + kneeY + ankleY) / 3
  const ctrlX = kneeX + (kneeX - midX) * 0.5
  const ctrlY = kneeY + (kneeY - midY) * 0.5

  ctx.save()
  ctx.lineCap = "round"
  ctx.lineJoin = "round"

  if (outfit === "sporty") {
    // Upper athletic shorts segment
    ctx.beginPath()
    ctx.moveTo(hipX, hipY)
    ctx.lineTo(kneeX, kneeY)
    ctx.strokeStyle = palette.pantsStroke
    ctx.lineWidth = thickness + strokeW * 1.6
    ctx.stroke()
    ctx.strokeStyle = isBack ? palette.pantsShade : palette.pantsFill
    ctx.lineWidth = thickness
    ctx.stroke()

    // Character-colored curved lower leg
    ctx.beginPath()
    ctx.moveTo(kneeX, kneeY)
    ctx.lineTo(ankleX, ankleY)
    ctx.strokeStyle = palette.handStroke
    ctx.lineWidth = thickness * 0.72 + strokeW * 1.4
    ctx.stroke()
    ctx.strokeStyle = isBack ? palette.handShade : palette.handFill
    ctx.lineWidth = thickness * 0.72
    ctx.stroke()

    // Crisp white athletic sock cuff right above sneaker
    const sockX = kneeX + (ankleX - kneeX) * 0.58
    const sockY = kneeY + (ankleY - kneeY) * 0.58
    ctx.beginPath()
    ctx.moveTo(sockX, sockY)
    ctx.lineTo(ankleX, ankleY)
    ctx.strokeStyle = palette.pantsStroke
    ctx.lineWidth = thickness * 0.76 + strokeW * 1.1
    ctx.stroke()
    ctx.strokeStyle = palette.sockFill
    ctx.lineWidth = thickness * 0.76
    ctx.stroke()
  } else {
    // Single organic quadratic curve for joggers / suit legs
    ctx.beginPath()
    ctx.moveTo(hipX, hipY)
    ctx.quadraticCurveTo(ctrlX, ctrlY, ankleX, ankleY)
    ctx.strokeStyle = palette.pantsStroke
    ctx.lineWidth = thickness + strokeW * 1.6
    ctx.stroke()
    ctx.strokeStyle = isBack ? palette.pantsShade : palette.pantsFill
    ctx.lineWidth = thickness
    ctx.stroke()

    if (outfit === "spacesuit") {
      ctx.beginPath()
      ctx.arc(kneeX, kneeY, thickness * 0.28, 0, Math.PI * 2)
      ctx.fillStyle = palette.trimColor
      ctx.fill()
    }
  }

  const bootAngle = clamp(-angles.lower * 0.28, -0.35, 0.45)
  drawLowTopSneaker(ctx, {
    x: ankleX,
    y: ankleY + size * 0.012,
    angle: bootAngle,
    size,
    strokeW,
    palette,
  })

  ctx.restore()
}

const computeSideArmGeometry = (options: {
  shoulderX: number
  shoulderY: number
  angles: JointAngles
  size: number
}): ComputedArmGeometry => {
  const { shoulderX, shoulderY, angles, size } = options
  const upperLen = size * 0.095
  const foreLen = size * 0.095

  const elbowX = shoulderX + Math.sin(angles.upper) * upperLen
  const elbowY = shoulderY + Math.cos(angles.upper) * upperLen
  const wristX = elbowX + Math.sin(angles.lower) * foreLen
  const wristY = elbowY + Math.cos(angles.lower) * foreLen
  const fistAngle = Math.atan2(wristY - elbowY, wristX - elbowX)

  return {
    sx: shoulderX,
    sy: shoulderY,
    cx: elbowX,
    cy: elbowY,
    wx: wristX,
    wy: wristY,
    hand: { x: wristX, y: wristY, angle: fistAngle },
  }
}

const drawCurvedSideArm = (
  ctx: CanvasRenderingContext2D,
  options: {
    shoulderX: number
    shoulderY: number
    angles: JointAngles
    size: number
    isBack: boolean
    palette: ResolvedOutfitPalette
    strokeW: number
  },
): AvatarHandTransform => {
  const { shoulderX, shoulderY, angles, size, isBack, palette, strokeW } =
    options
  const geom = computeSideArmGeometry({ shoulderX, shoulderY, angles, size })
  const thickness = size * 0.072

  ctx.save()
  ctx.lineCap = "round"
  ctx.lineJoin = "round"

  ctx.beginPath()
  ctx.moveTo(geom.sx, geom.sy)
  ctx.quadraticCurveTo(geom.cx, geom.cy, geom.wx, geom.wy)
  ctx.strokeStyle = palette.sleeveStroke
  ctx.lineWidth = thickness + strokeW * 1.6
  ctx.stroke()

  ctx.strokeStyle = isBack ? palette.sleeveShade : palette.sleeveFill
  ctx.lineWidth = thickness
  ctx.stroke()

  // Clean cuff band near wrist
  ctx.beginPath()
  ctx.arc(geom.wx, geom.wy, thickness * 0.48, 0, Math.PI * 2)
  ctx.fillStyle = palette.trimColor
  ctx.fill()
  ctx.lineWidth = Math.max(1, strokeW * 0.72)
  ctx.strokeStyle = palette.sleeveStroke
  ctx.stroke()

  drawChibiHand(ctx, {
    x: geom.hand.x,
    y: geom.hand.y,
    angle: geom.hand.angle,
    size,
    strokeW,
    isBack,
    palette,
  })

  ctx.restore()

  return geom.hand
}

const drawStumbleStars = (
  ctx: CanvasRenderingContext2D,
  options: { headRadius: number; headCenterY: number; timeSec: number },
): void => {
  const { headRadius, headCenterY, timeSec } = options

  ctx.save()
  ctx.translate(0, headCenterY - headRadius * 1.24)

  for (let i = 0; i < 3; i += 1) {
    const phase = timeSec * 5 + (i * Math.PI * 2) / 3
    const sx = Math.cos(phase) * headRadius * 1.04
    const sy = Math.sin(phase) * headRadius * 0.22
    const r = Math.max(3, headRadius * 0.15)

    ctx.beginPath()
    ctx.arc(sx, sy, r, 0, Math.PI * 2)
    ctx.fillStyle = i % 2 === 0 ? "#FACC15" : "#FDE047"
    ctx.fill()
    ctx.lineWidth = 1.4
    ctx.strokeStyle = "#854D0E"
    ctx.stroke()
  }

  ctx.restore()
}

const drawNametag = (
  ctx: CanvasRenderingContext2D,
  options: {
    label: string
    x: number
    y: number
    size: number
    position: "top" | "bottom"
  },
): void => {
  const { label, x, y, size, position } = options
  ctx.save()

  if (position === "top") {
    const fontSize = Math.max(12, Math.round(size * 0.19))
    ctx.font = `900 ${fontSize}px system-ui, -apple-system, "Segoe UI", sans-serif`
    ctx.textAlign = "center"
    ctx.textBaseline = "bottom"
    ctx.lineJoin = "round"
    ctx.lineWidth = Math.max(3.5, fontSize * 0.24)
    ctx.strokeStyle = "rgba(30, 41, 59, 0.78)"
    ctx.strokeText(label, x, y)
    ctx.fillStyle = "#FFFFFF"
    ctx.fillText(label, x, y)
    ctx.restore()

    return
  }

  ctx.font = "700 12px system-ui, -apple-system, sans-serif"
  const textWidth = ctx.measureText(label).width
  const padX = 8
  const boxW = textWidth + padX * 2
  const boxH = 20
  const rx = x - boxW / 2
  const ry = y - boxH / 2
  const radius = boxH / 2

  ctx.beginPath()
  ctx.roundRect(rx, ry, boxW, boxH, radius)
  ctx.fillStyle = "rgba(15, 23, 42, 0.82)"
  ctx.fill()
  ctx.lineWidth = 1.5
  ctx.strokeStyle = "rgba(255, 255, 255, 0.28)"
  ctx.stroke()

  ctx.fillStyle = "#FFFFFF"
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  ctx.fillText(label, x, y + 0.5)
  ctx.restore()
}

const invokeOutfitHook = (
  hook: ((info: AvatarOutfitDrawContext) => void) | undefined,
  info: AvatarOutfitDrawContext,
): void => {
  if (!hook) {
    return
  }

  info.ctx.save()
  hook(info)
  info.ctx.restore()
}

const drawFrontFacingCharacter = (
  ctx: CanvasRenderingContext2D,
  opts: DrawAvatarOptions,
): void => {
  const {
    avatarId,
    accessoryId,
    size,
    pose = "idle",
    timeSec = 0,
    facing = 1,
    tintRingColor,
  } = opts
  const { baseOutfit, torsoStyle, palette, render } =
    resolveEffectiveOutfit(opts)
  const motion = computeRigPose(pose, timeSec)
  const shouldShowShadow = opts.showShadow ?? true
  const strokeW = Math.max(1.4, size * 0.019)
  const headCenterY = -size * 0.142

  if (shouldShowShadow) {
    drawGroundShadow(ctx, { size, bobY: motion.bobY })
  }

  // Front-facing view stays upright (no horizontal flip) for clean symmetry
  ctx.translate(0, motion.bobY * size)
  ctx.scale(motion.scaleX, motion.scaleY)
  ctx.rotate(motion.lean)

  const backArmGeom = computeFrontArmGeometry({
    side: -1,
    pose,
    timeSec,
    size,
  })
  const frontArmGeom = computeFrontArmGeometry({
    side: 1,
    pose,
    timeSec,
    size,
  })
  const outfitInfo: AvatarOutfitDrawContext = {
    ctx,
    size,
    strokeW,
    view: "front",
    pose,
    facing,
    timeSec,
    palette,
    torso: getTorsoRect(size),
    headCenterY,
    frontHand: frontArmGeom.hand,
    backHand: backArmGeom.hand,
  }

  invokeOutfitHook(render?.behindBody, outfitInfo)

  const legLift = pose === "celebrate" ? -0.015 : 0
  drawNeckConnector(ctx, { size, palette })
  drawFrontFacingArm(ctx, {
    side: -1,
    pose,
    timeSec,
    size,
    palette,
    strokeW,
  })
  drawFrontFacingArm(ctx, {
    side: 1,
    pose,
    timeSec,
    size,
    palette,
    strokeW,
  })
  drawFrontFacingLegs(ctx, {
    size,
    outfit: baseOutfit,
    palette,
    strokeW,
    legLift,
  })
  drawCurvedTorso(ctx, {
    size,
    torsoStyle,
    palette,
    strokeW,
    isFront: true,
  })

  invokeOutfitHook(render?.torsoOverlay, outfitInfo)

  drawHeadAndAccessory(ctx, {
    avatarId,
    accessoryId,
    headSize: size * 0.64,
    headCenterY,
    size,
    tintRingColor,
  })

  invokeOutfitHook(render?.inFront, outfitInfo)
}

const drawSideProfileCharacter = (
  ctx: CanvasRenderingContext2D,
  opts: DrawAvatarOptions,
): void => {
  const {
    avatarId,
    accessoryId,
    size,
    pose = "run",
    timeSec = 0,
    facing = 1,
    tintRingColor,
  } = opts
  const { baseOutfit, torsoStyle, palette, render } =
    resolveEffectiveOutfit(opts)
  const motion = computeRigPose(pose, timeSec)
  const shouldShowShadow = opts.showShadow ?? true
  const shouldShowDust = opts.showDust ?? pose === "run"
  const strokeW = Math.max(1.4, size * 0.019)

  if (shouldShowShadow) {
    drawGroundShadow(ctx, { size, bobY: motion.bobY })
  }

  if (shouldShowDust) {
    drawDustPuffs(ctx, { size, timeSec, facing })
  }

  ctx.translate(0, motion.bobY * size)
  ctx.scale(facing * motion.scaleX, motion.scaleY)
  ctx.rotate(motion.lean)

  const headSize = size * 0.64
  const headCenterY = -size * 0.142
  const headRadius = headSize * 0.42

  const backArmGeom = computeSideArmGeometry({
    shoulderX: -size * 0.125,
    shoulderY: size * 0.09,
    angles: motion.backArm,
    size,
  })
  const frontArmGeom = computeSideArmGeometry({
    shoulderX: size * 0.135,
    shoulderY: size * 0.1,
    angles: motion.frontArm,
    size,
  })
  const outfitInfo: AvatarOutfitDrawContext = {
    ctx,
    size,
    strokeW,
    view: "side",
    pose,
    facing,
    timeSec,
    palette,
    torso: getTorsoRect(size),
    headCenterY,
    frontHand: frontArmGeom.hand,
    backHand: backArmGeom.hand,
  }

  invokeOutfitHook(render?.behindBody, outfitInfo)

  // Back arm & both curved legs behind torso
  drawCurvedSideArm(ctx, {
    shoulderX: -size * 0.125,
    shoulderY: size * 0.09,
    angles: motion.backArm,
    size,
    isBack: true,
    palette,
    strokeW,
  })
  drawCurvedSideLeg(ctx, {
    hipX: size * 0.044,
    hipY: size * 0.25,
    angles: motion.backLeg,
    size,
    isBack: true,
    palette,
    outfit: baseOutfit,
    strokeW,
  })
  drawCurvedSideLeg(ctx, {
    hipX: -size * 0.044,
    hipY: size * 0.25,
    angles: motion.frontLeg,
    size,
    isBack: false,
    palette,
    outfit: baseOutfit,
    strokeW,
  })

  drawNeckConnector(ctx, { size, palette })
  drawCurvedTorso(ctx, {
    size,
    torsoStyle,
    palette,
    strokeW,
    isFront: false,
  })

  invokeOutfitHook(render?.torsoOverlay, outfitInfo)

  drawHeadAndAccessory(ctx, {
    avatarId,
    accessoryId,
    headSize,
    headCenterY,
    size,
    tintRingColor,
  })

  // Front arm pumping cleanly outside torso edge
  drawCurvedSideArm(ctx, {
    shoulderX: size * 0.135,
    shoulderY: size * 0.1,
    angles: motion.frontArm,
    size,
    isBack: false,
    palette,
    strokeW,
  })

  invokeOutfitHook(render?.inFront, outfitInfo)

  if (motion.showStars) {
    drawStumbleStars(ctx, { headRadius, headCenterY, timeSec })
  }
}

export const drawAvatar = (
  ctx: CanvasRenderingContext2D,
  opts: DrawAvatarOptions,
): void => {
  const pose = opts.pose ?? "idle"
  const shouldShowBody = opts.showLimbs ?? pose !== "idle"
  const labelPosition =
    opts.labelPosition ?? (shouldShowBody ? "top" : "bottom")

  ctx.save()
  ctx.translate(opts.x, opts.y)

  if (!shouldShowBody) {
    drawHeadAndAccessory(ctx, {
      avatarId: opts.avatarId,
      accessoryId: opts.accessoryId,
      headSize: opts.size * 0.86,
      headCenterY: 0,
      size: opts.size,
      tintRingColor: opts.tintRingColor,
    })
  } else if (pose === "idle" || pose === "celebrate") {
    drawFrontFacingCharacter(ctx, opts)
  } else {
    drawSideProfileCharacter(ctx, opts)
  }

  ctx.restore()

  if (opts.label) {
    const labelY =
      labelPosition === "top"
        ? opts.y - opts.size * 0.58
        : opts.y + opts.size * 0.62
    drawNametag(ctx, {
      label: opts.label,
      x: opts.x,
      y: labelY,
      size: opts.size,
      position: labelPosition,
    })
  }
}

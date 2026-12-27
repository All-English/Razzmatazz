import {
  ACCESSORY_SVG_PAD,
  BUILTIN_ACCESSORIES,
  BUILTIN_AVATARS,
  type AvatarPose,
  getAccessoryDataUrl,
  getAccessoryPlacement,
  getAvatarById,
} from "@razzia/common/avatars"

export type AvatarOutfit = "spacesuit" | "sporty"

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
  outfit?: AvatarOutfit
  outfitColor?: string
  showShadow?: boolean
  showDust?: boolean
  labelPosition?: "top" | "bottom"
}

const OUTLINE_COLOR = "#1E293B"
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
  const hip = Math.sin(phase) * 0.72 + 0.1
  const kneeBend = clamp(
    0.78 - 0.42 * Math.sin(phase) + 0.36 * Math.cos(phase),
    0.18,
    1.55,
  )

  return {
    upper: hip,
    lower: hip - kneeBend,
  }
}

const computeRunArmFront = (phase: number): JointAngles => {
  const swing = Math.sin(phase)
  const shoulder = 0.72 + swing * 0.48
  const elbowBend = 1.2 + swing * 0.32

  return {
    upper: shoulder,
    lower: shoulder + elbowBend,
  }
}

const computeRunArmBack = (phase: number): JointAngles => {
  const swing = Math.sin(phase)
  const shoulder = -0.85 - swing * 0.48
  const elbowBend = 0.72 - swing * 0.2

  return {
    upper: shoulder,
    lower: shoulder + elbowBend,
  }
}

const computeRigPose = (pose: AvatarPose, timeSec: number): RigPose => {
  switch (pose) {
    case "run": {
      const phase = timeSec * 12.5
      const bounce = Math.abs(Math.sin(phase))

      return {
        bobY: -bounce * 0.068,
        lean: 0.1,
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
        bobY: -0.09,
        lean: 0.06,
        scaleX: 0.96,
        scaleY: 1.05,
        frontLeg: { upper: 0.78, lower: -0.18 },
        backLeg: { upper: -0.28, lower: -1.35 },
        frontArm: { upper: 1.35, lower: 2.35 },
        backArm: { upper: -1.45, lower: -0.85 },
        showStars: false,
      }
    }

    case "duck": {
      return {
        bobY: 0.14,
        lean: 0.14,
        scaleX: 1.16,
        scaleY: 0.76,
        frontLeg: { upper: 0.92, lower: -0.78 },
        backLeg: { upper: -0.42, lower: -1.25 },
        frontArm: { upper: 0.28, lower: 1.35 },
        backArm: { upper: -1.1, lower: -0.45 },
        showStars: false,
      }
    }

    case "stumble": {
      const wobble = Math.sin(timeSec * 20)

      return {
        bobY: Math.abs(wobble) * 0.04,
        lean: -0.14 + wobble * 0.18,
        scaleX: 1,
        scaleY: 1,
        frontLeg: { upper: 0.45 + wobble * 0.35, lower: -0.55 },
        backLeg: { upper: -0.45 - wobble * 0.3, lower: -1.05 },
        frontArm: { upper: 1.05 + wobble * 0.55, lower: 2.1 + wobble * 0.4 },
        backArm: { upper: -1.35 - wobble * 0.55, lower: -2.05 },
        showStars: true,
      }
    }

    case "celebrate": {
      const hop = Math.abs(Math.sin(timeSec * 9))
      const wave = Math.sin(timeSec * 14)

      return {
        bobY: -hop * 0.13,
        lean: wave * 0.06,
        scaleX: 1 + (1 - hop) * 0.04,
        scaleY: 1 + hop * 0.04,
        frontLeg: { upper: 0.42 * hop + 0.12, lower: -0.22 * hop },
        backLeg: { upper: -0.42 * hop - 0.12, lower: -0.25 * hop },
        frontArm: { upper: 1.7 + wave * 0.25, lower: 2.55 + wave * 0.28 },
        backArm: { upper: -1.7 - wave * 0.25, lower: -2.55 - wave * 0.28 },
        showStars: false,
      }
    }

    case "idle": {
      const breath = Math.sin(timeSec * 3.2)

      return {
        bobY: breath * 0.025,
        lean: 0,
        scaleX: 1,
        scaleY: 1 - breath * 0.015,
        frontLeg: { upper: 0.08, lower: -0.02 },
        backLeg: { upper: -0.08, lower: 0.02 },
        frontArm: { upper: 0.28 + breath * 0.08, lower: 0.65 },
        backArm: { upper: -0.28 - breath * 0.08, lower: -0.15 },
        showStars: false,
      }
    }
  }
}

interface Palette {
  suitFill: string
  suitShade: string
  backSuitFill: string
  trimColor: string
  gloveFill: string
  gloveShade: string
  bootFill: string
  bootSole: string
  shortsFill: string
}

const getOutfitPalette = (
  opts: DrawAvatarOptions,
  bodyColor: string,
  accentColor: string,
): Palette => {
  const outfit = opts.outfit ?? "spacesuit"

  if (outfit === "sporty") {
    const jersey = opts.outfitColor ?? bodyColor

    return {
      suitFill: jersey,
      suitShade: "rgba(15, 23, 42, 0.16)",
      backSuitFill: jersey,
      trimColor: accentColor,
      gloveFill: "#F8FAFC",
      gloveShade: "#CBD5E1",
      bootFill: accentColor,
      bootSole: "#F8FAFC",
      shortsFill: "#475569",
    }
  }

  const trim = opts.outfitColor ?? accentColor

  return {
    suitFill: "#F8FAFC",
    suitShade: "#CBD5E1",
    backSuitFill: "#E2E8F0",
    trimColor: trim,
    gloveFill: "#FFFFFF",
    gloveShade: "#CBD5E1",
    bootFill: trim,
    bootSole: "#F8FAFC",
    shortsFill: "#F8FAFC",
  }
}

const drawGroundShadow = (
  ctx: CanvasRenderingContext2D,
  options: { size: number; bobY: number; lean: number },
): void => {
  const { size, bobY } = options
  const lift = Math.max(0, -bobY)
  const scale = Math.max(0.55, 1 - lift * 2.1)

  ctx.save()
  ctx.beginPath()
  ctx.ellipse(
    size * 0.01,
    size * 0.48,
    size * 0.25 * scale,
    size * 0.055 * scale,
    0,
    0,
    Math.PI * 2,
  )
  ctx.fillStyle = "rgba(15, 23, 42, 0.26)"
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
    const cycle = (timeSec * 2.9 + i / 3) % 1
    const px = -size * (0.15 + cycle * 0.36)
    const py = size * (0.43 - Math.sin(cycle * Math.PI) * 0.07 - i * 0.014)
    const radius = size * (0.048 + cycle * 0.062)
    const alpha = (1 - cycle) * 0.54

    ctx.beginPath()
    ctx.arc(px, py, radius, 0, Math.PI * 2)
    ctx.fillStyle = `rgba(241, 245, 249, ${alpha.toFixed(3)})`
    ctx.fill()
  }

  ctx.restore()
}

const drawBoot = (
  ctx: CanvasRenderingContext2D,
  options: {
    x: number
    y: number
    angle: number
    size: number
    strokeW: number
    fill: string
    sole: string
  },
): void => {
  const { x, y, angle, size, strokeW, fill, sole } = options
  const w = size * 0.145
  const h = size * 0.082

  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(angle)

  // Rounded boot upper with slight forward toe
  ctx.beginPath()
  ctx.moveTo(-w * 0.48, -h * 0.55)
  ctx.lineTo(w * 0.15, -h * 0.55)
  ctx.quadraticCurveTo(w * 0.72, -h * 0.48, w * 0.72, h * 0.12)
  ctx.lineTo(w * 0.68, h * 0.48)
  ctx.lineTo(-w * 0.46, h * 0.48)
  ctx.quadraticCurveTo(-w * 0.58, h * 0.12, -w * 0.48, -h * 0.55)
  ctx.closePath()
  ctx.fillStyle = fill
  ctx.fill()
  ctx.lineWidth = strokeW
  ctx.lineJoin = "round"
  ctx.strokeStyle = OUTLINE_COLOR
  ctx.stroke()

  // Contrast sole stripe along bottom of boot
  ctx.beginPath()
  ctx.roundRect(-w * 0.44, h * 0.2, w * 1.1, h * 0.26, h * 0.1)
  ctx.fillStyle = sole
  ctx.fill()

  // Cute ankle cuff highlight
  ctx.beginPath()
  ctx.roundRect(-w * 0.36, -h * 0.45, w * 0.5, h * 0.22, h * 0.1)
  ctx.fillStyle = "rgba(255, 255, 255, 0.35)"
  ctx.fill()

  ctx.restore()
}

const drawJointedLeg = (
  ctx: CanvasRenderingContext2D,
  options: {
    hipX: number
    hipY: number
    angles: JointAngles
    size: number
    isBack: boolean
    palette: Palette
    outfit: AvatarOutfit
  },
): void => {
  const { hipX, hipY, angles, size, isBack, palette, outfit } = options
  const thighLen = size * 0.14
  const shinLen = size * 0.14
  const thickness = size * 0.088
  const strokeW = Math.max(1.5, size * 0.022)

  const kneeX = hipX + Math.sin(angles.upper) * thighLen
  const kneeY = hipY + Math.cos(angles.upper) * thighLen
  const ankleX = kneeX + Math.sin(angles.lower) * shinLen
  const ankleY = kneeY + Math.cos(angles.lower) * shinLen

  let legColor = palette.suitFill

  if (outfit === "sporty") {
    legColor = palette.shortsFill
  } else if (isBack) {
    legColor = palette.backSuitFill
  }

  ctx.save()
  ctx.lineCap = "round"
  ctx.lineJoin = "round"

  // Outer dark cartoon stroke
  ctx.beginPath()
  ctx.moveTo(hipX, hipY)
  ctx.lineTo(kneeX, kneeY)
  ctx.lineTo(ankleX, ankleY)
  ctx.strokeStyle = OUTLINE_COLOR
  ctx.lineWidth = thickness + strokeW * 2
  ctx.stroke()

  // Inner suit or leg fill
  ctx.strokeStyle = legColor
  ctx.lineWidth = thickness
  ctx.stroke()

  // Sporty knee/sock band vs spacesuit knee pad
  if (outfit === "spacesuit") {
    ctx.beginPath()
    ctx.arc(kneeX, kneeY, thickness * 0.34, 0, Math.PI * 2)
    ctx.fillStyle = palette.trimColor
    ctx.fill()
  } else {
    ctx.beginPath()
    ctx.moveTo(kneeX, kneeY)
    ctx.lineTo(ankleX, ankleY)
    ctx.strokeStyle = "#FDE68A"
    ctx.lineWidth = thickness * 0.72
    ctx.stroke()
  }

  // Boot anchored at the ankle, tilted with the shin
  const bootAngle = clamp(-angles.lower * 0.42, -0.5, 0.72)
  drawBoot(ctx, {
    x: ankleX,
    y: ankleY + size * 0.012,
    angle: bootAngle,
    size,
    strokeW,
    fill: palette.bootFill,
    sole: palette.bootSole,
  })

  ctx.restore()
}

const drawCartoonFist = (
  ctx: CanvasRenderingContext2D,
  options: {
    x: number
    y: number
    angle: number
    size: number
    strokeW: number
    fill: string
    shade: string
  },
): void => {
  const { x, y, angle, size, strokeW, fill, shade } = options
  const r = size * 0.086

  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(angle)

  // Wrist cuff puff
  ctx.beginPath()
  ctx.roundRect(-r * 0.95, -r * 0.56, r * 0.58, r * 1.12, r * 0.28)
  ctx.fillStyle = shade
  ctx.fill()
  ctx.lineWidth = strokeW
  ctx.strokeStyle = OUTLINE_COLOR
  ctx.stroke()

  // Main puffy rounded fist silhouette
  ctx.beginPath()
  ctx.ellipse(r * 0.05, 0, r * 0.98, r * 0.86, 0, 0, Math.PI * 2)
  ctx.fillStyle = fill
  ctx.fill()
  ctx.lineWidth = strokeW
  ctx.strokeStyle = OUTLINE_COLOR
  ctx.stroke()

  // Subtle lower glove shading
  ctx.beginPath()
  ctx.ellipse(r * 0.05, r * 0.22, r * 0.72, r * 0.46, 0, 0, Math.PI)
  ctx.fillStyle = shade
  ctx.fill()

  // Curved finger creases
  ctx.beginPath()
  ctx.lineWidth = Math.max(1.1, strokeW * 0.62)
  ctx.lineCap = "round"
  ctx.strokeStyle = OUTLINE_COLOR
  ctx.moveTo(r * 0.16, -r * 0.48)
  ctx.quadraticCurveTo(r * 0.36, -r * 0.18, r * 0.16, r * 0.06)
  ctx.moveTo(r * 0.42, -r * 0.34)
  ctx.quadraticCurveTo(r * 0.58, -r * 0.08, r * 0.4, r * 0.16)
  ctx.stroke()

  // Cute curled thumb bump
  ctx.beginPath()
  ctx.ellipse(-r * 0.12, -r * 0.48, r * 0.42, r * 0.3, -0.35, 0, Math.PI * 2)
  ctx.fillStyle = fill
  ctx.fill()
  ctx.lineWidth = Math.max(1.2, strokeW * 0.75)
  ctx.strokeStyle = OUTLINE_COLOR
  ctx.stroke()

  ctx.restore()
}

const drawJointedArm = (
  ctx: CanvasRenderingContext2D,
  options: {
    shoulderX: number
    shoulderY: number
    angles: JointAngles
    size: number
    isBack: boolean
    palette: Palette
  },
): void => {
  const { shoulderX, shoulderY, angles, size, isBack, palette } = options
  const upperLen = size * 0.11
  const foreLen = size * 0.105
  const thickness = size * 0.082
  const strokeW = Math.max(1.5, size * 0.022)

  const elbowX = shoulderX + Math.sin(angles.upper) * upperLen
  const elbowY = shoulderY + Math.cos(angles.upper) * upperLen
  const wristX = elbowX + Math.sin(angles.lower) * foreLen
  const wristY = elbowY + Math.cos(angles.lower) * foreLen

  ctx.save()
  ctx.lineCap = "round"
  ctx.lineJoin = "round"

  // Outer dark cartoon outline
  ctx.beginPath()
  ctx.moveTo(shoulderX, shoulderY)
  ctx.lineTo(elbowX, elbowY)
  ctx.lineTo(wristX, wristY)
  ctx.strokeStyle = OUTLINE_COLOR
  ctx.lineWidth = thickness + strokeW * 2
  ctx.stroke()

  // Inner sleeve fill
  ctx.strokeStyle = isBack ? palette.backSuitFill : palette.suitFill
  ctx.lineWidth = thickness
  ctx.stroke()

  // Cuff stripe near wrist
  const cuffX = elbowX + (wristX - elbowX) * 0.78
  const cuffY = elbowY + (wristY - elbowY) * 0.78
  ctx.beginPath()
  ctx.moveTo(cuffX, cuffY)
  ctx.lineTo(wristX, wristY)
  ctx.strokeStyle = palette.trimColor
  ctx.lineWidth = thickness * 0.96
  ctx.stroke()

  // Puffy gloved fist pointing along forearm
  const fistAngle = Math.atan2(wristY - elbowY, wristX - elbowX)
  drawCartoonFist(ctx, {
    x: wristX,
    y: wristY,
    angle: fistAngle,
    size,
    strokeW,
    fill: isBack ? palette.gloveShade : palette.gloveFill,
    shade: palette.gloveShade,
  })

  ctx.restore()
}

const drawSpacesuitChestPack = (
  ctx: CanvasRenderingContext2D,
  options: {
    cx: number
    cy: number
    size: number
    strokeW: number
    trimColor: string
  },
): void => {
  const { cx, cy, size, strokeW, trimColor } = options
  const pw = size * 0.145
  const ph = size * 0.105
  const depth = size * 0.032

  // 3D side extrusion on left edge
  ctx.beginPath()
  ctx.roundRect(
    cx - pw / 2 - depth,
    cy - ph / 2 + depth * 0.25,
    depth + 2,
    ph,
    size * 0.015,
  )
  ctx.fillStyle = "#94A3B8"
  ctx.fill()
  ctx.lineWidth = Math.max(1.2, strokeW * 0.78)
  ctx.strokeStyle = OUTLINE_COLOR
  ctx.stroke()

  // Front face of chest box
  ctx.beginPath()
  ctx.roundRect(cx - pw / 2, cy - ph / 2, pw, ph, size * 0.018)
  ctx.fillStyle = "#E2E8F0"
  ctx.fill()
  ctx.lineWidth = Math.max(1.2, strokeW * 0.8)
  ctx.strokeStyle = OUTLINE_COLOR
  ctx.stroke()

  // Mini glowing panel + 2x2 buttons
  const pad = size * 0.014
  const btnW = (pw - pad * 3) * 0.45
  const btnH = ph - pad * 2
  ctx.fillStyle = trimColor
  ctx.beginPath()
  ctx.roundRect(cx - pw / 2 + pad, cy - ph / 2 + pad, btnW, btnH, 2)
  ctx.fill()

  const rightX = cx + pad * 0.35
  const tinyW = (pw - pad * 3) * 0.22
  const tinyH = (btnH - pad * 0.5) * 0.5
  ctx.fillStyle = trimColor
  ctx.fillRect(rightX, cy - ph / 2 + pad, tinyW, tinyH)
  ctx.fillRect(rightX + tinyW + pad * 0.4, cy - ph / 2 + pad, tinyW, tinyH)
  ctx.fillStyle = "#64748B"
  ctx.fillRect(rightX, cy - ph / 2 + pad + tinyH + pad * 0.5, tinyW, tinyH)
  ctx.fillStyle = "#FACC15"
  ctx.fillRect(
    rightX + tinyW + pad * 0.4,
    cy - ph / 2 + pad + tinyH + pad * 0.5,
    tinyW,
    tinyH,
  )
}

const drawTorso = (
  ctx: CanvasRenderingContext2D,
  options: { size: number; outfit: AvatarOutfit; palette: Palette },
): void => {
  const { size, outfit, palette } = options
  const strokeW = Math.max(1.6, size * 0.023)
  const cx = 0
  const cy = size * 0.135
  const tw = size * 0.36
  const th = size * 0.235

  ctx.save()

  // Main rounded chibi bean torso
  ctx.beginPath()
  ctx.roundRect(cx - tw / 2, cy - th / 2, tw, th, th * 0.44)
  ctx.fillStyle = palette.suitFill
  ctx.fill()

  // Clipped interior details (belt, shading, jersey stripe)
  ctx.save()
  ctx.clip()

  // Soft bottom crescent shade
  ctx.beginPath()
  ctx.ellipse(
    cx - tw * 0.08,
    cy + th * 0.45,
    tw * 0.72,
    th * 0.36,
    0,
    0,
    Math.PI * 2,
  )
  ctx.fillStyle = palette.suitShade
  ctx.fill()

  if (outfit === "spacesuit") {
    // Waist belt stripe
    ctx.fillStyle = palette.trimColor
    ctx.fillRect(cx - tw * 0.6, cy - th * 0.02, tw * 1.2, th * 0.15)
  } else {
    // Sporty jersey chest stripe + shorts lower band
    ctx.fillStyle = palette.trimColor
    ctx.fillRect(cx - tw * 0.6, cy - th * 0.14, tw * 1.2, th * 0.22)
    ctx.fillStyle = palette.shortsFill
    ctx.fillRect(cx - tw * 0.6, cy + th * 0.2, tw * 1.2, th * 0.4)
  }

  ctx.restore()

  // Crisp cartoon torso outline
  ctx.beginPath()
  ctx.roundRect(cx - tw / 2, cy - th / 2, tw, th, th * 0.44)
  ctx.lineWidth = strokeW
  ctx.strokeStyle = OUTLINE_COLOR
  ctx.stroke()

  // Front accessory detail
  if (outfit === "spacesuit") {
    drawSpacesuitChestPack(ctx, {
      cx: cx - size * 0.01,
      cy: cy + size * 0.012,
      size,
      strokeW,
      trimColor: palette.trimColor,
    })
  } else {
    // Simple collar U-ring on jersey
    ctx.beginPath()
    ctx.arc(cx + size * 0.02, cy - th * 0.46, size * 0.075, 0.2, Math.PI - 0.2)
    ctx.lineWidth = strokeW
    ctx.strokeStyle = "#FFFFFF"
    ctx.stroke()
  }

  ctx.restore()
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
    const sx = Math.cos(phase) * headRadius * 1.06
    const sy = Math.sin(phase) * headRadius * 0.22
    const r = Math.max(3, headRadius * 0.16)

    ctx.beginPath()
    ctx.arc(sx, sy, r, 0, Math.PI * 2)
    ctx.fillStyle = i % 2 === 0 ? "#FACC15" : "#FDE047"
    ctx.fill()
    ctx.lineWidth = 1.4
    ctx.strokeStyle = OUTLINE_COLOR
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

const drawCharacterBody = (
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
  const outfit = opts.outfit ?? "spacesuit"
  const avatar = getAvatarById(avatarId)
  const palette = getOutfitPalette(opts, avatar.bodyColor, avatar.accentColor)
  const motion = computeRigPose(pose, timeSec)
  const shouldShowBody = opts.showLimbs ?? pose !== "idle"
  const shouldShowShadow = opts.showShadow ?? shouldShowBody
  const shouldShowDust = opts.showDust ?? (shouldShowBody && pose === "run")

  // Fixed floor shadow & dust trail before body bob/lean
  if (shouldShowShadow) {
    drawGroundShadow(ctx, { size, bobY: motion.bobY, lean: motion.lean })
  }

  if (shouldShowDust) {
    drawDustPuffs(ctx, { size, timeSec, facing })
  }

  ctx.translate(0, motion.bobY * size)
  ctx.scale(facing * motion.scaleX, motion.scaleY)
  ctx.rotate(motion.lean)

  const headSize = shouldShowBody ? size * 0.68 : size * 0.86
  const headCenterY = shouldShowBody ? -size * 0.145 : 0
  const headRadius = headSize * 0.42

  // Optional ring highlight behind character
  if (tintRingColor) {
    ctx.beginPath()
    ctx.arc(0, headCenterY, headRadius * 1.18, 0, Math.PI * 2)
    ctx.fillStyle = tintRingColor
    ctx.fill()
  }

  // Layer 1: Back arm & both legs (emerge smoothly from beneath the torso)
  if (shouldShowBody) {
    drawJointedArm(ctx, {
      shoulderX: -size * 0.145,
      shoulderY: size * 0.085,
      angles: motion.backArm,
      size,
      isBack: true,
      palette,
    })
    drawJointedLeg(ctx, {
      hipX: size * 0.035,
      hipY: size * 0.215,
      angles: motion.backLeg,
      size,
      isBack: true,
      palette,
      outfit,
    })
    drawJointedLeg(ctx, {
      hipX: -size * 0.035,
      hipY: size * 0.215,
      angles: motion.frontLeg,
      size,
      isBack: false,
      palette,
      outfit,
    })
  }

  // Layer 2: Chibi outfit torso (cleanly overlaps hip joints)
  if (shouldShowBody) {
    drawTorso(ctx, { size, outfit, palette })
  }

  // Layer 3: Head PNG + crisp fallback circle while loading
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
    ctx.lineWidth = Math.max(2, size * 0.036)
    ctx.strokeStyle = OUTLINE_COLOR
    ctx.stroke()
  }

  // Layer 4: Accessory overlay aligned to the avatar's head anchor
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

  // Layer 5: Front arm & puffy fist pumping outside torso edge
  if (shouldShowBody) {
    drawJointedArm(ctx, {
      shoulderX: size * 0.16,
      shoulderY: size * 0.095,
      angles: motion.frontArm,
      size,
      isBack: false,
      palette,
    })
  }

  // Layer 6: Orbiting stars when stumbling
  if (motion.showStars) {
    drawStumbleStars(ctx, { headRadius, headCenterY, timeSec })
  }
}

export const drawAvatar = (
  ctx: CanvasRenderingContext2D,
  opts: DrawAvatarOptions,
): void => {
  const shouldShowBody = opts.showLimbs ?? (opts.pose ?? "idle") !== "idle"
  const labelPosition =
    opts.labelPosition ?? (shouldShowBody ? "top" : "bottom")

  ctx.save()
  ctx.translate(opts.x, opts.y)
  drawCharacterBody(ctx, opts)
  ctx.restore()

  if (opts.label) {
    const labelY =
      labelPosition === "top"
        ? opts.y - opts.size * 0.6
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

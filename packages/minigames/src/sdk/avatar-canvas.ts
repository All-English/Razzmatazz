import {
  BUILTIN_ACCESSORIES,
  BUILTIN_AVATARS,
  type AvatarPose,
  getAccessoryDataUrl,
  getAvatarById,
} from "@razzia/common/avatars"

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
}

const OUTLINE_COLOR = "#1E293B"
const imageCache = new Map<string, HTMLImageElement>()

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

interface LimbPose {
  bobY: number
  lean: number
  scaleX: number
  scaleY: number
  leftArmAngle: number
  rightArmAngle: number
  leftLegAngle: number
  rightLegAngle: number
  showStars: boolean
}

const computeLimbPose = (pose: AvatarPose, timeSec: number): LimbPose => {
  switch (pose) {
    case "run": {
      const stride = Math.sin(timeSec * 15)
      const bounce = Math.abs(stride)

      return {
        bobY: -bounce * 0.08,
        lean: 0.08,
        scaleX: 1,
        scaleY: 1,
        leftArmAngle: -stride * 0.95,
        rightArmAngle: stride * 0.95,
        leftLegAngle: stride * 0.95,
        rightLegAngle: -stride * 0.95,
        showStars: false,
      }
    }

    case "jump": {
      return {
        bobY: -0.1,
        lean: -0.05,
        scaleX: 0.96,
        scaleY: 1.04,
        leftArmAngle: -2.1,
        rightArmAngle: 2.1,
        leftLegAngle: -0.45,
        rightLegAngle: 0.55,
        showStars: false,
      }
    }

    case "duck": {
      return {
        bobY: 0.14,
        lean: 0.1,
        scaleX: 1.18,
        scaleY: 0.72,
        leftArmAngle: 0.7,
        rightArmAngle: -0.7,
        leftLegAngle: -0.6,
        rightLegAngle: 0.6,
        showStars: false,
      }
    }

    case "stumble": {
      const wobble = Math.sin(timeSec * 22)

      return {
        bobY: Math.abs(wobble) * 0.04,
        lean: wobble * 0.24,
        scaleX: 1,
        scaleY: 1,
        leftArmAngle: -1.6 + wobble * 0.7,
        rightArmAngle: 1.6 + wobble * 0.7,
        leftLegAngle: wobble * 0.5,
        rightLegAngle: -wobble * 0.5,
        showStars: true,
      }
    }

    case "celebrate": {
      const hop = Math.abs(Math.sin(timeSec * 9))
      const wave = Math.sin(timeSec * 14)

      return {
        bobY: -hop * 0.14,
        lean: wave * 0.06,
        scaleX: 1 + (1 - hop) * 0.04,
        scaleY: 1 + hop * 0.04,
        leftArmAngle: -2.35 + wave * 0.35,
        rightArmAngle: 2.35 - wave * 0.35,
        leftLegAngle: -0.25 * hop,
        rightLegAngle: 0.25 * hop,
        showStars: false,
      }
    }

    case "idle": {
      const breath = Math.sin(timeSec * 3.2)

      return {
        bobY: breath * 0.035,
        lean: 0,
        scaleX: 1,
        scaleY: 1 - breath * 0.02,
        leftArmAngle: -0.35 + breath * 0.12,
        rightArmAngle: 0.35 - breath * 0.12,
        leftLegAngle: -0.08,
        rightLegAngle: 0.08,
        showStars: false,
      }
    }
  }
}

const drawLimb = (
  ctx: CanvasRenderingContext2D,
  options: {
    startX: number
    startY: number
    angle: number
    length: number
    thickness: number
    limbColor: string
    tipColor: string
  },
): void => {
  const { startX, startY, angle, length, thickness, limbColor, tipColor } =
    options
  const endX = startX + Math.sin(angle) * length
  const endY = startY + Math.cos(angle) * length

  ctx.lineCap = "round"
  ctx.beginPath()
  ctx.moveTo(startX, startY)
  ctx.lineTo(endX, endY)
  ctx.strokeStyle = OUTLINE_COLOR
  ctx.lineWidth = thickness + 3.2
  ctx.stroke()

  ctx.strokeStyle = limbColor
  ctx.lineWidth = thickness
  ctx.stroke()

  ctx.beginPath()
  ctx.arc(endX, endY, thickness * 0.58, 0, Math.PI * 2)
  ctx.fillStyle = tipColor
  ctx.fill()
  ctx.lineWidth = 1.8
  ctx.strokeStyle = OUTLINE_COLOR
  ctx.stroke()
}

const drawStumbleStars = (
  ctx: CanvasRenderingContext2D,
  headRadius: number,
  timeSec: number,
): void => {
  ctx.save()
  ctx.translate(0, -headRadius * 1.15)
  for (let i = 0; i < 3; i += 1) {
    const phase = timeSec * 5 + (i * Math.PI * 2) / 3
    const sx = Math.cos(phase) * headRadius * 0.82
    const sy = Math.sin(phase) * headRadius * 0.22
    const r = Math.max(2.5, headRadius * 0.14)

    ctx.beginPath()
    ctx.arc(sx, sy, r, 0, Math.PI * 2)
    ctx.fillStyle = i % 2 === 0 ? "#FACC15" : "#FDE047"
    ctx.fill()
    ctx.lineWidth = 1.2
    ctx.strokeStyle = OUTLINE_COLOR
    ctx.stroke()
  }
  ctx.restore()
}

const drawNametag = (
  ctx: CanvasRenderingContext2D,
  options: { label: string; x: number; y: number },
): void => {
  const { label, x, y } = options
  ctx.save()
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
  const avatar = getAvatarById(avatarId)
  const motion = computeLimbPose(pose, timeSec)
  const headSize = size * 0.72
  const headRadius = headSize * 0.42
  const limbThickness = Math.max(3.5, size * 0.085)
  const armLength = size * 0.24
  const legLength = size * 0.26
  const shoulderY = headSize * 0.1
  const hipY = headSize * 0.3

  ctx.translate(0, motion.bobY * size)
  ctx.scale(facing * motion.scaleX, motion.scaleY)
  ctx.rotate(motion.lean)

  // Optional ring highlight behind character
  if (tintRingColor) {
    ctx.beginPath()
    ctx.arc(0, 0, headRadius * 1.18, 0, Math.PI * 2)
    ctx.fillStyle = tintRingColor
    ctx.fill()
  }

  // Back leg & back arm
  drawLimb(ctx, {
    startX: -headRadius * 0.42,
    startY: hipY,
    angle: motion.leftLegAngle,
    length: legLength,
    thickness: limbThickness,
    limbColor: avatar.bodyColor,
    tipColor: avatar.accentColor,
  })
  drawLimb(ctx, {
    startX: -headRadius * 0.78,
    startY: shoulderY,
    angle: motion.leftArmAngle - 0.55,
    length: armLength,
    thickness: limbThickness,
    limbColor: avatar.bodyColor,
    tipColor: avatar.accentColor,
  })

  // Head image (or crisp colored fallback circle while loading)
  const headImg = getOrLoadImage(avatar.imageUrl)

  if (headImg) {
    ctx.drawImage(headImg, -headSize / 2, -headSize / 2, headSize, headSize)
  } else {
    ctx.beginPath()
    ctx.arc(0, 0, headRadius, 0, Math.PI * 2)
    ctx.fillStyle = avatar.bodyColor
    ctx.fill()
    ctx.lineWidth = Math.max(2, size * 0.04)
    ctx.strokeStyle = OUTLINE_COLOR
    ctx.stroke()
  }

  // Front leg & front arm
  drawLimb(ctx, {
    startX: headRadius * 0.42,
    startY: hipY,
    angle: motion.rightLegAngle,
    length: legLength,
    thickness: limbThickness,
    limbColor: avatar.bodyColor,
    tipColor: avatar.accentColor,
  })
  drawLimb(ctx, {
    startX: headRadius * 0.78,
    startY: shoulderY,
    angle: motion.rightArmAngle + 0.55,
    length: armLength,
    thickness: limbThickness,
    limbColor: avatar.bodyColor,
    tipColor: avatar.accentColor,
  })

  // Accessory overlay aligned to normalized 128x128 head box
  const accUrl = getAccessoryDataUrl(accessoryId)

  if (accUrl) {
    const accImg = getOrLoadImage(accUrl)

    if (accImg) {
      ctx.drawImage(accImg, -headSize / 2, -headSize / 2, headSize, headSize)
    }
  }

  if (motion.showStars) {
    drawStumbleStars(ctx, headRadius, timeSec)
  }
}

export const drawAvatar = (
  ctx: CanvasRenderingContext2D,
  opts: DrawAvatarOptions,
): void => {
  ctx.save()
  ctx.translate(opts.x, opts.y - opts.size * 0.08)
  drawCharacterBody(ctx, opts)
  ctx.restore()

  if (opts.label) {
    drawNametag(ctx, {
      label: opts.label,
      x: opts.x,
      y: opts.y + opts.size * 0.62,
    })
  }
}

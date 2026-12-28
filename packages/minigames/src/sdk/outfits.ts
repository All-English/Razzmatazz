import type {
  AvatarOutfit,
  AvatarPose,
  AvatarTorsoStyle,
  CustomOutfitColors,
  ResolvedOutfitPalette,
} from "@razzia/common/avatars"

export interface AvatarHandTransform {
  x: number
  y: number
  angle: number
}

export interface AvatarTorsoRect {
  cx: number
  cy: number
  width: number
  height: number
  topY: number
  bottomY: number
}

export interface AvatarOutfitDrawContext {
  ctx: CanvasRenderingContext2D
  size: number
  strokeW: number
  view: "front" | "side"
  pose: AvatarPose
  facing: 1 | -1
  timeSec: number
  palette: ResolvedOutfitPalette
  torso: AvatarTorsoRect
  headCenterY: number
  frontHand: AvatarHandTransform
  backHand: AvatarHandTransform
}

export interface CustomOutfitRenderHooks {
  behindBody?: (info: AvatarOutfitDrawContext) => void
  torsoOverlay?: (info: AvatarOutfitDrawContext) => void
  inFront?: (info: AvatarOutfitDrawContext) => void
}

export interface CustomAvatarOutfit {
  base?: AvatarOutfit
  torsoStyle?: AvatarTorsoStyle
  colors?: CustomOutfitColors
  render?: CustomOutfitRenderHooks
}

const darkenCapeHex = (hex: string, amount: number): string => {
  const clean = hex.replace("#", "")

  if (clean.length !== 6) {
    return "#1E293B"
  }

  const r = parseInt(clean.slice(0, 2), 16)
  const g = parseInt(clean.slice(2, 4), 16)
  const b = parseInt(clean.slice(4, 6), 16)

  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
    return "#1E293B"
  }

  const mix = (channel: number, target: number) =>
    Math.min(255, Math.max(0, Math.round(channel + (target - channel) * amount)))
      .toString(16)
      .padStart(2, "0")

  return `#${mix(r, 30)}${mix(g, 27)}${mix(b, 75)}`
}

export const drawFlowingCape = (
  info: AvatarOutfitDrawContext,
  capeColor: string,
): void => {
  const { ctx, size, strokeW, view, pose, timeSec } = info
  const shadeColor = darkenCapeHex(capeColor, 0.22)
  const strokeColor = darkenCapeHex(capeColor, 0.44)
  const isMoving = pose === "run" || pose === "jump" || pose === "stumble"
  const flutter =
    Math.sin(timeSec * (isMoving ? 14 : 3.2)) * size * (isMoving ? 0.042 : 0.015)

  ctx.save()
  ctx.lineJoin = "round"
  ctx.lineCap = "round"

  if (view === "front") {
    const topY = size * 0.055
    const bottomY = size * 0.34 + flutter * 0.4
    const topHalf = size * 0.145
    const bottomHalf = size * 0.23 + Math.abs(flutter) * 0.3

    ctx.beginPath()
    ctx.moveTo(-topHalf, topY)
    ctx.quadraticCurveTo(-bottomHalf, size * 0.19, -bottomHalf, bottomY)
    ctx.quadraticCurveTo(0, bottomY + size * 0.04, bottomHalf, bottomY)
    ctx.quadraticCurveTo(bottomHalf, size * 0.19, topHalf, topY)
    ctx.closePath()
    ctx.fillStyle = capeColor
    ctx.fill()

    ctx.save()
    ctx.clip()
    ctx.fillStyle = shadeColor
    ctx.globalAlpha = 0.28
    ctx.fillRect(0, topY, bottomHalf * 1.2, bottomY - topY + size * 0.08)
    ctx.restore()

    ctx.lineWidth = strokeW
    ctx.strokeStyle = strokeColor
    ctx.stroke()
  } else {
    const topX = -size * 0.055
    const topY = size * 0.055
    const tailReach = isMoving ? 0.33 : 0.23
    const endX = -size * tailReach
    const endY = size * (isMoving ? 0.24 : 0.32) + flutter

    ctx.beginPath()
    ctx.moveTo(topX, topY)
    ctx.quadraticCurveTo(
      -size * (tailReach * 0.56),
      size * 0.08 - flutter * 0.45,
      endX,
      endY - size * 0.035,
    )
    ctx.quadraticCurveTo(
      endX - size * 0.025,
      endY + size * 0.025,
      endX + size * 0.05,
      endY + size * 0.045,
    )
    ctx.quadraticCurveTo(
      -size * 0.14,
      size * 0.22 + flutter * 0.3,
      topX - size * 0.05,
      size * 0.175,
    )
    ctx.closePath()
    ctx.fillStyle = capeColor
    ctx.fill()

    ctx.save()
    ctx.clip()
    ctx.fillStyle = shadeColor
    ctx.globalAlpha = 0.3
    ctx.fillRect(endX - size * 0.05, size * 0.165, size * 0.42, size * 0.2)
    ctx.restore()

    ctx.lineWidth = strokeW
    ctx.strokeStyle = strokeColor
    ctx.stroke()
  }

  ctx.restore()
}

export const SHARED_OUTFITS = {
  chef: {
    base: "casual",
    torsoStyle: "apron",
    colors: {
      shirt: "#FFFFFF",
      sleeves: "#F8FAFC",
      pants: "#334155",
      shoes: "#1E293B",
      trim: "#EF4444",
    },
  },
  miner: {
    base: "casual",
    torsoStyle: "overalls",
    colors: {
      shirt: "#F59E0B",
      sleeves: "#D97706",
      pants: "#2563EB",
      shoes: "#78350F",
      trim: "#FACC15",
    },
  },
  explorer: {
    base: "casual",
    torsoStyle: "belt",
    colors: {
      shirt: "#D6C5A3",
      sleeves: "#C4B18D",
      pants: "#4D6B48",
      shoes: "#78350F",
      trim: "#92400E",
    },
  },
  knight: {
    base: "casual",
    torsoStyle: "belt",
    colors: {
      shirt: "#CBD5E1",
      sleeves: "#94A3B8",
      pants: "#475569",
      shoes: "#334155",
      trim: "#2563EB",
    },
    render: {
      behindBody: (info) => {
        drawFlowingCape(info, "#2563EB")
      },
    },
  },
  hero: {
    base: "casual",
    torsoStyle: "belt",
    colors: {
      shirt: "#2563EB",
      sleeves: "#1D4ED8",
      pants: "#1E40AF",
      shoes: "#DC2626",
      trim: "#FACC15",
    },
    render: {
      behindBody: (info) => {
        drawFlowingCape(info, "#DC2626")
      },
    },
  },
  pirate: {
    base: "casual",
    torsoStyle: "belt",
    colors: {
      shirt: "#FEF3C7",
      sleeves: "#FDE68A",
      pants: "#1E293B",
      shoes: "#451A03",
      trim: "#DC2626",
    },
  },
} as const satisfies Record<string, CustomAvatarOutfit>

export type SharedOutfitId = keyof typeof SHARED_OUTFITS

export type DrawAvatarOutfit = AvatarOutfit | SharedOutfitId

export const resolveSharedOutfit = (
  outfit?: DrawAvatarOutfit,
): CustomAvatarOutfit | null => {
  if (!outfit || !Object.hasOwn(SHARED_OUTFITS, outfit)) {
    return null
  }

  return SHARED_OUTFITS[outfit as SharedOutfitId]
}

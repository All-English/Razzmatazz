import { type AvatarPose, getAvatarById } from "./catalog"

export type AvatarOutfit = "casual" | "spacesuit" | "sporty"

export type AvatarTorsoStyle =
  | "hoodie"
  | "stripe"
  | "chest-pack"
  | "apron"
  | "overalls"
  | "belt"
  | "none"

export interface CustomOutfitColors {
  shirt?: string
  sleeves?: string
  pants?: string
  shoes?: string
  shoeSole?: string
  trim?: string
  socks?: string
  hands?: string
}

export type AvatarBodyMode = "none" | "full" | "peek"

export interface ResolvedOutfitPalette {
  shirtFill: string
  shirtShade: string
  shirtHighlight: string
  shirtStroke: string
  sleeveFill: string
  sleeveShade: string
  sleeveStroke: string
  pantsFill: string
  pantsShade: string
  pantsStroke: string
  shoeFill: string
  shoeShade: string
  shoeStroke: string
  shoeSole: string
  handFill: string
  handShade: string
  handStroke: string
  handHighlight: string
  trimColor: string
  trimShade: string
  sockFill: string
  cardTint: string
  cardBorder: string
}

export interface FrontArmsSvgParts {
  leftArmSvg: string
  rightArmSvg: string
}

interface RgbColor {
  r: number
  g: number
  b: number
}

interface CasualPreset {
  id: string
  primaryHue: number
  shirtFill: string
  sleeveFill: string
  pantsFill: string
  shoeFill: string
  trimColor: string
  cardTint: string
  cardBorder: string
}

const CASUAL_PRESETS: readonly CasualPreset[] = [
  {
    id: "indigo-coral",
    primaryHue: 235,
    shirtFill: "#EEF2FF",
    sleeveFill: "#4F46E5",
    pantsFill: "#334155",
    shoeFill: "#F97316",
    trimColor: "#4338CA",
    cardTint: "#818CF8",
    cardBorder: "#C7D2FE",
  },
  {
    id: "teal-amber",
    primaryHue: 175,
    shirtFill: "#F0FDFA",
    sleeveFill: "#0D9488",
    pantsFill: "#1E293B",
    shoeFill: "#F59E0B",
    trimColor: "#0F766E",
    cardTint: "#5EEAD4",
    cardBorder: "#CCFBF1",
  },
  {
    id: "berry-sky",
    primaryHue: 330,
    shirtFill: "#FFF1F2",
    sleeveFill: "#DB2777",
    pantsFill: "#312E81",
    shoeFill: "#38BDF8",
    trimColor: "#BE185D",
    cardTint: "#F9A8D4",
    cardBorder: "#FCE7F3",
  },
  {
    id: "royal-tangerine",
    primaryHue: 215,
    shirtFill: "#F8FAFC",
    sleeveFill: "#2563EB",
    pantsFill: "#374151",
    shoeFill: "#FB923C",
    trimColor: "#1D4ED8",
    cardTint: "#93C5FD",
    cardBorder: "#DBEAFE",
  },
  {
    id: "emerald-gold",
    primaryHue: 155,
    shirtFill: "#ECFDF5",
    sleeveFill: "#059669",
    pantsFill: "#334155",
    shoeFill: "#EAB308",
    trimColor: "#047857",
    cardTint: "#6EE7B7",
    cardBorder: "#D1FAE5",
  },
  {
    id: "coral-teal",
    primaryHue: 12,
    shirtFill: "#FFF7ED",
    sleeveFill: "#EA580C",
    pantsFill: "#1E3A5F",
    shoeFill: "#14B8A6",
    trimColor: "#C2410C",
    cardTint: "#FDBA74",
    cardBorder: "#FFEDD5",
  },
  {
    id: "violet-mint",
    primaryHue: 268,
    shirtFill: "#F5F3FF",
    sleeveFill: "#7C3AED",
    pantsFill: "#334155",
    shoeFill: "#10B981",
    trimColor: "#6D28D9",
    cardTint: "#C4B5FD",
    cardBorder: "#EDE9FE",
  },
]

const clampByte = (value: number): number =>
  Math.min(255, Math.max(0, Math.round(value)))

const parseHex = (hex: string): RgbColor => {
  const clean = hex.replace("#", "")

  if (clean.length === 3) {
    return {
      r: parseInt(`${clean[0]}${clean[0]}`, 16),
      g: parseInt(`${clean[1]}${clean[1]}`, 16),
      b: parseInt(`${clean[2]}${clean[2]}`, 16),
    }
  }

  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16)
    const g = parseInt(clean.slice(2, 4), 16)
    const b = parseInt(clean.slice(4, 6), 16)

    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return { r, g, b }
    }
  }

  return { r: 100, g: 116, b: 139 }
}

const rgbToHex = (rgb: RgbColor): string => {
  const toHex = (value: number) => clampByte(value).toString(16).padStart(2, "0")

  return `#${toHex(rgb.r)}${toHex(rgb.g)}${toHex(rgb.b)}`
}

const mixHex = (hexA: string, hexB: string, ratio: number): string => {
  const a = parseHex(hexA)
  const b = parseHex(hexB)
  const t = Math.min(1, Math.max(0, ratio))

  return rgbToHex({
    r: a.r + (b.r - a.r) * t,
    g: a.g + (b.g - a.g) * t,
    b: a.b + (b.b - a.b) * t,
  })
}

const darkenHex = (hex: string, amount: number): string =>
  mixHex(hex, "#1E1B4B", amount)

const lightenHex = (hex: string, amount: number): string =>
  mixHex(hex, "#FFFFFF", amount)

const hexToHue = (hex: string): number => {
  const { r, g, b } = parseHex(hex)
  const rn = r / 255
  const gn = g / 255
  const bn = b / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  const delta = max - min

  if (delta === 0) {
    return 0
  }

  let hue = 0

  if (max === rn) {
    hue = ((gn - bn) / delta) % 6
  } else if (max === gn) {
    hue = (bn - rn) / delta + 2
  } else {
    hue = (rn - gn) / delta + 4
  }

  return (hue * 60 + 360) % 360
}

const hueDistance = (a: number, b: number): number => {
  const diff = Math.abs(a - b) % 360

  return diff > 180 ? 360 - diff : diff
}

const hashString = (input: string): number => {
  let hash = 0

  for (let i = 0; i < input.length; i += 1) {
    hash = (hash * 31 + input.charCodeAt(i)) >>> 0
  }

  return hash
}

const pickCasualPreset = (avatarId: string, bodyColor: string): CasualPreset => {
  const bodyHue = hexToHue(bodyColor)
  const nonClashing = CASUAL_PRESETS.filter(
    (preset) => hueDistance(preset.primaryHue, bodyHue) >= 48,
  )
  const pool = nonClashing.length > 0 ? nonClashing : CASUAL_PRESETS

  return pool[hashString(avatarId) % pool.length]
}

const applyCustomOutfitColors = (
  base: ResolvedOutfitPalette,
  custom: CustomOutfitColors,
): ResolvedOutfitPalette => {
  const next: ResolvedOutfitPalette = { ...base }

  if (custom.shirt) {
    next.shirtFill = custom.shirt
    next.shirtShade = darkenHex(custom.shirt, 0.2)
    next.shirtHighlight = lightenHex(custom.shirt, 0.28)
    next.shirtStroke = darkenHex(custom.shirt, 0.42)
  }

  if (custom.sleeves) {
    next.sleeveFill = custom.sleeves
    next.sleeveShade = darkenHex(custom.sleeves, 0.22)
    next.sleeveStroke = darkenHex(custom.sleeves, 0.44)
  }

  if (custom.pants) {
    next.pantsFill = custom.pants
    next.pantsShade = darkenHex(custom.pants, 0.22)
    next.pantsStroke = darkenHex(custom.pants, 0.44)
  }

  if (custom.shoes) {
    next.shoeFill = custom.shoes
    next.shoeShade = darkenHex(custom.shoes, 0.22)
    next.shoeStroke = darkenHex(custom.shoes, 0.44)
  }

  if (custom.shoeSole) {
    next.shoeSole = custom.shoeSole
  }

  if (custom.trim) {
    next.trimColor = custom.trim
    next.trimShade = darkenHex(custom.trim, 0.22)
  }

  if (custom.socks) {
    next.sockFill = custom.socks
  }

  if (custom.hands) {
    next.handFill = custom.hands
    next.handShade = darkenHex(custom.hands, 0.2)
    next.handStroke = darkenHex(custom.hands, 0.42)
    next.handHighlight = lightenHex(custom.hands, 0.26)
  }

  return next
}

const resolveBaseOutfitPalette = (options: {
  avatarId?: string
  outfit?: AvatarOutfit
  outfitColor?: string
}): ResolvedOutfitPalette => {
  const avatar = getAvatarById(options.avatarId)
  const outfit = options.outfit ?? "casual"
  const custom = options.outfitColor
  const preset = pickCasualPreset(avatar.id, avatar.bodyColor)

  if (outfit === "spacesuit") {
    const trim = custom ?? avatar.accentColor
    const suitBase = "#F8FAFC"

    return {
      shirtFill: suitBase,
      shirtShade: "#CBD5E1",
      shirtHighlight: "#FFFFFF",
      shirtStroke: "#64748B",
      sleeveFill: "#F1F5F9",
      sleeveShade: "#CBD5E1",
      sleeveStroke: "#64748B",
      pantsFill: "#E2E8F0",
      pantsShade: "#94A3B8",
      pantsStroke: "#64748B",
      shoeFill: trim,
      shoeShade: darkenHex(trim, 0.25),
      shoeStroke: darkenHex(trim, 0.42),
      shoeSole: "#FFFFFF",
      handFill: "#FFFFFF",
      handShade: "#CBD5E1",
      handStroke: "#64748B",
      handHighlight: "#FFFFFF",
      trimColor: trim,
      trimShade: darkenHex(trim, 0.22),
      sockFill: "#FFFFFF",
      cardTint: preset.cardTint,
      cardBorder: preset.cardBorder,
    }
  }

  if (outfit === "sporty") {
    const jersey = custom ?? preset.sleeveFill
    const handBase = avatar.bodyColor

    return {
      shirtFill: jersey,
      shirtShade: darkenHex(jersey, 0.2),
      shirtHighlight: lightenHex(jersey, 0.28),
      shirtStroke: darkenHex(jersey, 0.42),
      sleeveFill: darkenHex(jersey, 0.08),
      sleeveShade: darkenHex(jersey, 0.25),
      sleeveStroke: darkenHex(jersey, 0.44),
      pantsFill: "#334155",
      pantsShade: "#1E293B",
      pantsStroke: "#0F172A",
      shoeFill: preset.shoeFill,
      shoeShade: darkenHex(preset.shoeFill, 0.22),
      shoeStroke: darkenHex(preset.shoeFill, 0.44),
      shoeSole: "#FFFFFF",
      handFill: handBase,
      handShade: darkenHex(handBase, 0.2),
      handStroke: darkenHex(handBase, 0.44),
      handHighlight: lightenHex(handBase, 0.34),
      trimColor: "#F8FAFC",
      trimShade: "#CBD5E1",
      sockFill: "#F8FAFC",
      cardTint: preset.cardTint,
      cardBorder: preset.cardBorder,
    }
  }

  // Default "casual": cozy raglan hoodie / crewneck + tapered joggers + low-top sneakers
  const sleeveBase = custom ?? preset.sleeveFill
  const shirtBase = custom ? lightenHex(custom, 0.84) : preset.shirtFill
  const trimBase = custom ? darkenHex(custom, 0.14) : preset.trimColor
  const handBase = avatar.bodyColor

  return {
    shirtFill: shirtBase,
    shirtShade: darkenHex(shirtBase, 0.14),
    shirtHighlight: "#FFFFFF",
    shirtStroke: darkenHex(sleeveBase, 0.44),
    sleeveFill: sleeveBase,
    sleeveShade: darkenHex(sleeveBase, 0.22),
    sleeveStroke: darkenHex(sleeveBase, 0.44),
    pantsFill: preset.pantsFill,
    pantsShade: darkenHex(preset.pantsFill, 0.28),
    pantsStroke: darkenHex(preset.pantsFill, 0.48),
    shoeFill: preset.shoeFill,
    shoeShade: darkenHex(preset.shoeFill, 0.24),
    shoeStroke: darkenHex(preset.shoeFill, 0.45),
    shoeSole: "#FFFFFF",
    handFill: handBase,
    handShade: darkenHex(handBase, 0.22),
    handStroke: darkenHex(handBase, 0.45),
    handHighlight: lightenHex(handBase, 0.34),
    trimColor: trimBase,
    trimShade: darkenHex(trimBase, 0.22),
    sockFill: "#F8FAFC",
    cardTint: preset.cardTint,
    cardBorder: preset.cardBorder,
  }
}

export const getAvatarOutfitPalette = (options: {
  avatarId?: string
  outfit?: AvatarOutfit
  outfitColor?: string
  customColors?: CustomOutfitColors
}): ResolvedOutfitPalette => {
  const resolved = resolveBaseOutfitPalette(options)

  return options.customColors
    ? applyCustomOutfitColors(resolved, options.customColors)
    : resolved
}

const drawShoeSvg = (options: {
  cx: number
  topY: number
  flip: 1 | -1
  palette: ResolvedOutfitPalette
}): string => {
  const { cx, topY, flip, palette } = options
  const sx = flip
  const ox = cx

  return [
    `<g transform="translate(${ox} ${topY}) scale(${sx} 1)">`,
    `<path d="M-11 2 C-12 -3 -5 -6 2 -5 C9 -4 14 2 14 9 L14 12 C14 13.5 12.8 14.5 11.2 14.5 L-9.5 14.5 C-11.2 14.5 -12.2 13.2 -12 11.4 Z" fill="${palette.shoeFill}" stroke="${palette.shoeStroke}" stroke-width="2.6" stroke-linejoin="round"/>`,
    `<path d="M-10.5 9.6 L12.5 9.6 L12.5 12.2 C12.5 13 11.8 13.3 11 13.3 L-9.2 13.3 C-10 13.3 -10.5 12.8 -10.5 12 Z" fill="${palette.shoeSole}"/>`,
    `<path d="M2 -2.6 C6.5 -2.2 10.6 1 11.2 4.8 C7.5 3.6 3.5 1.8 0 0.2 Z" fill="${palette.shoeShade}" opacity="0.28"/>`,
    `<ellipse cx="-1.5" cy="-1.2" rx="4.6" ry="1.8" transform="rotate(-12 -1.5 -1.2)" fill="#FFFFFF" opacity="0.45"/>`,
    `<path d="M1.2 0.2 L4.6 1.2 M2.4 2.8 L6.2 3.8" stroke="#FFFFFF" stroke-width="1.9" stroke-linecap="round"/>`,
    `</g>`,
  ].join("")
}

const drawSpacesuitChestSvg = (palette: ResolvedOutfitPalette): string =>
  [
    `<rect x="65" y="114" width="30" height="17" rx="5" fill="#E2E8F0" stroke="${palette.shirtStroke}" stroke-width="2.2"/>`,
    `<rect x="69" y="118" width="11" height="9" rx="2.5" fill="${palette.trimColor}"/>`,
    `<rect x="83" y="118" width="4" height="4" rx="1" fill="${palette.trimColor}"/>`,
    `<rect x="88.5" y="118" width="4" height="4" rx="1" fill="#38BDF8"/>`,
    `<rect x="83" y="123" width="4" height="4" rx="1" fill="#94A3B8"/>`,
    `<rect x="88.5" y="123" width="4" height="4" rx="1" fill="#FACC15"/>`,
  ].join("")

export const getFrontBodyUnderlaySvg = (options: {
  palette: ResolvedOutfitPalette
  outfit: AvatarOutfit
  pose: AvatarPose
}): string => {
  const { palette, outfit, pose } = options
  const shadowScale = pose === "celebrate" ? 0.9 : 1
  const legLift = pose === "celebrate" ? -4 : 0

  const legsMarkup =
    outfit === "sporty"
      ? [
          // Natural upright athletic shorts + character-colored legs + crisp white socks
          `<g transform="translate(0 ${legLift})">`,
          `<path d="M55 138 L78 138 L77 153 C77 155 75 156 73 156 L57 156 C55 156 54 154.5 54 152.5 Z" fill="${palette.pantsFill}" stroke="${palette.pantsStroke}" stroke-width="2.6" stroke-linejoin="round"/>`,
          `<path d="M82 138 L105 138 L106 152.5 C106 154.5 105 156 103 156 L87 156 C85 156 83 155 83 153 Z" fill="${palette.pantsFill}" stroke="${palette.pantsStroke}" stroke-width="2.6" stroke-linejoin="round"/>`,
          // Natural character-colored lower legs
          `<rect x="59.5" y="153" width="12.5" height="12" rx="4.5" fill="${palette.handFill}" stroke="${palette.handStroke}" stroke-width="2.4"/>`,
          `<rect x="88" y="153" width="12.5" height="12" rx="4.5" fill="${palette.handFill}" stroke="${palette.handStroke}" stroke-width="2.4"/>`,
          // Crisp white athletic socks
          `<rect x="59" y="160" width="13.5" height="8" rx="2.5" fill="${palette.sockFill}" stroke="${palette.pantsStroke}" stroke-width="2"/>`,
          `<rect x="87.5" y="160" width="13.5" height="8" rx="2.5" fill="${palette.sockFill}" stroke="${palette.pantsStroke}" stroke-width="2"/>`,
          drawShoeSvg({ cx: 63.5, topY: 165.5, flip: -1, palette }),
          drawShoeSvg({ cx: 96.5, topY: 165.5, flip: 1, palette }),
          `</g>`,
        ].join("")
      : [
          // Natural hip-width tapered joggers / suit legs (no bow-legged U-arch)
          `<g transform="translate(0 ${legLift})">`,
          `<path d="M55 137 L77.5 137 L76 164 C76 166.5 74 168 71.5 168 L58.5 168 C56 168 54.5 166.5 54.5 164 Z" fill="${palette.pantsFill}" stroke="${palette.pantsStroke}" stroke-width="2.6" stroke-linejoin="round"/>`,
          `<path d="M82.5 137 L105 137 L105.5 164 C105.5 166.5 104 168 101.5 168 L88.5 168 C86 168 84 166.5 84 164 Z" fill="${palette.pantsFill}" stroke="${palette.pantsStroke}" stroke-width="2.6" stroke-linejoin="round"/>`,
          // Subtle inner leg shading
          `<path d="M69 138 L76.2 138 L74.8 164 L68.5 164 Z" fill="${palette.pantsShade}" opacity="0.32"/>`,
          `<path d="M83.8 138 L91 138 L91.5 164 L85.2 164 Z" fill="${palette.pantsShade}" opacity="0.32"/>`,
          // Clean jogger cuffs
          `<rect x="55" y="162" width="20.5" height="6" rx="2.5" fill="${palette.pantsShade}" stroke="${palette.pantsStroke}" stroke-width="2.2"/>`,
          `<rect x="84.5" y="162" width="20.5" height="6" rx="2.5" fill="${palette.pantsShade}" stroke="${palette.pantsStroke}" stroke-width="2.2"/>`,
          drawShoeSvg({ cx: 63.5, topY: 165.5, flip: -1, palette }),
          drawShoeSvg({ cx: 96.5, topY: 165.5, flip: 1, palette }),
          `</g>`,
        ].join("")

  let torsoDetails = ""

  if (outfit === "casual") {
    torsoDetails = [
      // Soft raglan shoulder panels
      `<path d="M47 116 C48 101 58 95 69 94 L66 116 Z" fill="${palette.sleeveFill}"/>`,
      `<path d="M113 116 C112 101 102 95 91 94 L94 116 Z" fill="${palette.sleeveFill}"/>`,
      // Cozy hoodie collar rib & subtle drawstrings
      `<path d="M67 96 Q80 105 93 96" fill="none" stroke="${palette.trimColor}" stroke-width="3.2" stroke-linecap="round"/>`,
      `<path d="M74 102 L73 113 M86 102 L87 113" stroke="${palette.trimColor}" stroke-width="2.2" stroke-linecap="round" opacity="0.8"/>`,
      `<circle cx="73" cy="113.5" r="1.5" fill="${palette.trimColor}"/>`,
      `<circle cx="87" cy="113.5" r="1.5" fill="${palette.trimColor}"/>`,
      // Subtle rounded kangaroo pocket
      `<path d="M65 126 Q80 124 95 126 L98 136 Q80 139 62 136 Z" fill="${palette.shirtShade}" opacity="0.55" stroke="${palette.shirtStroke}" stroke-width="1.6" stroke-linejoin="round"/>`,
      // Bottom ribbed hem
      `<rect x="51" y="137" width="58" height="7" rx="3.5" fill="${palette.sleeveFill}" stroke="${palette.shirtStroke}" stroke-width="2.2"/>`,
    ].join("")
  } else if (outfit === "spacesuit") {
    torsoDetails = [
      // Waist belt
      `<rect x="49" y="131" width="62" height="7" rx="3" fill="${palette.trimColor}" stroke="${palette.shirtStroke}" stroke-width="2"/>`,
      drawSpacesuitChestSvg(palette),
    ].join("")
  } else {
    torsoDetails = [
      // Athletic chest stripe & crisp V-collar
      `<rect x="46" y="114" width="68" height="10" fill="${palette.trimColor}" opacity="0.9"/>`,
      `<path d="M68 95 L80 106 L92 95" fill="none" stroke="#FFFFFF" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>`,
      `<rect x="51" y="137" width="58" height="6.5" rx="3" fill="${palette.shirtShade}" stroke="${palette.shirtStroke}" stroke-width="2"/>`,
    ].join("")
  }

  return [
    // Ground contact shadow
    `<ellipse cx="80" cy="182" rx="${34 * shadowScale}" ry="${6 * shadowScale}" fill="rgba(15, 23, 42, 0.2)"/>`,
    // Compact soft neck connector tucked cleanly behind chin
    `<rect x="73" y="84" width="14" height="19" rx="7" fill="${palette.handFill}"/>`,
    `<rect x="73" y="84" width="14" height="10" rx="6" fill="${palette.handShade}" opacity="0.35"/>`,
    // Legs + shoes behind torso hem
    legsMarkup,
    // Compact cozy pear/tapered torso
    `<path d="M64 95 C52 97 46 107 47 121 L49.5 137 C50 141.5 53.5 144 58 144 L102 144 C106.5 144 110 141.5 110.5 137 L113 121 C114 107 108 97 96 95 Z" fill="${palette.shirtFill}" stroke="${palette.shirtStroke}" stroke-width="2.8" stroke-linejoin="round"/>`,
    // Subtle top-left highlight & bottom shade inside torso silhouette
    `<clipPath id="razzia-torso-clip">`,
    `<path d="M64 95 C52 97 46 107 47 121 L49.5 137 C50 141.5 53.5 144 58 144 L102 144 C106.5 144 110 141.5 110.5 137 L113 121 C114 107 108 97 96 95 Z"/>`,
    `</clipPath>`,
    `<g clip-path="url(#razzia-torso-clip)">`,
    `<ellipse cx="66" cy="108" rx="18" ry="14" fill="${palette.shirtHighlight}" opacity="0.38"/>`,
    `<ellipse cx="82" cy="144" rx="38" ry="12" fill="${palette.shirtShade}" opacity="0.45"/>`,
    torsoDetails,
    // Soft cast shadow from chin onto the collar
    `<ellipse cx="80" cy="96" rx="26" ry="11" fill="rgba(15, 23, 42, 0.16)"/>`,
    `</g>`,
    // Crisp final torso outline on top of clipped details
    `<path d="M64 95 C52 97 46 107 47 121 L49.5 137 C50 141.5 53.5 144 58 144 L102 144 C106.5 144 110 141.5 110.5 137 L113 121 C114 107 108 97 96 95 Z" fill="none" stroke="${palette.shirtStroke}" stroke-width="2.8" stroke-linejoin="round"/>`,
  ].join("")
}

const buildChibiHandSvg = (options: {
  cx: number
  cy: number
  angleDeg: number
  palette: ResolvedOutfitPalette
}): string => {
  const { cx, cy, angleDeg, palette } = options

  return [
    `<g transform="translate(${cx} ${cy}) rotate(${angleDeg})">`,
    `<ellipse cx="0" cy="0" rx="8.4" ry="7.4" fill="${palette.handFill}" stroke="${palette.handStroke}" stroke-width="2.5"/>`,
    `<ellipse cx="5.2" cy="-3.4" rx="4.2" ry="3.1" transform="rotate(-25 5.2 -3.4)" fill="${palette.handFill}" stroke="${palette.handStroke}" stroke-width="2.1"/>`,
    `<ellipse cx="-2" cy="-2.2" rx="3.4" ry="2.1" fill="${palette.handHighlight}" opacity="0.5"/>`,
    `<path d="M-5.5 3.6 Q0 6.5 5.5 3.2" fill="none" stroke="${palette.handShade}" stroke-width="2.2" stroke-linecap="round" opacity="0.55"/>`,
    `</g>`,
  ].join("")
}

export const getFrontArmsSvg = (options: {
  palette: ResolvedOutfitPalette
  outfit: AvatarOutfit
  pose: AvatarPose
}): FrontArmsSvgParts => {
  const { palette, outfit, pose } = options
  const sleeveColor =
    outfit === "casual" ? palette.sleeveFill : palette.sleeveFill
  const cuffColor = outfit === "casual" ? palette.trimColor : palette.trimColor

  if (pose === "celebrate") {
    const leftArmSvg = [
      `<path d="M51 107 C40 100 32 88 28 74" fill="none" stroke="${palette.sleeveStroke}" stroke-width="19" stroke-linecap="round"/>`,
      `<path d="M51 107 C40 100 32 88 28 74" fill="none" stroke="${sleeveColor}" stroke-width="13.5" stroke-linecap="round"/>`,
      `<circle cx="29" cy="76" r="6.8" fill="${cuffColor}" stroke="${palette.sleeveStroke}" stroke-width="2"/>`,
      buildChibiHandSvg({ cx: 25, cy: 67, angleDeg: -28, palette }),
    ].join("")

    const rightArmSvg = [
      `<g transform="translate(160 0) scale(-1 1)">`,
      leftArmSvg,
      `</g>`,
    ].join("")

    return { leftArmSvg, rightArmSvg }
  }

  // Relaxed natural arms sloping smoothly beside torso
  const leftArmSvg = [
    `<path d="M51 106 C42 114 37 125 35 135" fill="none" stroke="${palette.sleeveStroke}" stroke-width="18.5" stroke-linecap="round"/>`,
    `<path d="M51 106 C42 114 37 125 35 135" fill="none" stroke="${sleeveColor}" stroke-width="13" stroke-linecap="round"/>`,
    `<path d="M49 109 C42 116 38.5 125 37 132" fill="none" stroke="${palette.shirtHighlight}" stroke-width="3" stroke-linecap="round" opacity="0.28"/>`,
    `<ellipse cx="35" cy="134" rx="7.6" ry="4.4" transform="rotate(14 35 134)" fill="${cuffColor}" stroke="${palette.sleeveStroke}" stroke-width="2"/>`,
    buildChibiHandSvg({ cx: 33.5, cy: 142.5, angleDeg: 16, palette }),
  ].join("")

  const rightArmSvg = [
    `<g transform="translate(160 0) scale(-1 1)">`,
    leftArmSvg,
    `</g>`,
  ].join("")

  return { leftArmSvg, rightArmSvg }
}

export const getPeekShouldersSvg = (options: {
  palette: ResolvedOutfitPalette
  outfit: AvatarOutfit
}): string => {
  const { palette, outfit } = options
  const shoulderFill =
    outfit === "spacesuit" ? palette.shirtFill : palette.sleeveFill

  return [
    // Soft neck connector tucked cleanly behind chin
    `<rect x="73" y="80" width="14" height="22" rx="7" fill="${palette.handFill}"/>`,
    `<rect x="73" y="80" width="14" height="11" rx="6" fill="${palette.handShade}" opacity="0.35"/>`,
    // Cozy rounded shoulders rising to peek over the modal edge
    `<path d="M36 122 C37 101 50 93 66 92 L94 92 C110 93 123 101 124 122 Z" fill="${shoulderFill}" stroke="${palette.sleeveStroke}" stroke-width="2.8" stroke-linejoin="round"/>`,
    `<path d="M62 93 C68 91 92 91 98 93 L103 122 L57 122 Z" fill="${palette.shirtFill}" opacity="${outfit === "casual" ? "1" : "0"}"/>`,
    `<path d="M66 94 Q80 104 94 94" fill="none" stroke="${palette.trimColor}" stroke-width="3.2" stroke-linecap="round"/>`,
    `<ellipse cx="80" cy="94" rx="28" ry="10" fill="rgba(15, 23, 42, 0.16)"/>`,
  ].join("")
}

const buildPeekHandMarkup = (
  cx: number,
  flip: 1 | -1,
  palette: ResolvedOutfitPalette,
): string =>
  [
    `<g transform="translate(${cx} 16) scale(${flip} 1)">`,
    // Soft contact shadow onto the top edge of the white modal card
    `<ellipse cx="0" cy="11" rx="13.5" ry="6" fill="rgba(15, 23, 42, 0.16)"/>`,
    // Proportional character-colored chibi hand resting over the top lip
    `<path d="M-12 6 C-13 -3 -7 -8 0 -8 C7 -8 13 -3 12 6 C12 11 8 13 0 13 C-8 13 -12 11 -12 6 Z" fill="${palette.handFill}" stroke="${palette.handStroke}" stroke-width="2.6" stroke-linejoin="round"/>`,
    // Soft top highlight & gentle finger creases
    `<ellipse cx="-3" cy="-2.5" rx="5.2" ry="2.6" fill="${palette.handHighlight}" opacity="0.52"/>`,
    `<path d="M-4.5 4.5 L-4.5 10.5 M0 5.5 L0 11.5 M4.5 4.5 L4.5 10.5" stroke="${palette.handStroke}" stroke-width="1.7" stroke-linecap="round" opacity="0.55"/>`,
    `</g>`,
  ].join("")

export const getPeekHandsSvg = (options: {
  palette: ResolvedOutfitPalette
}): string =>
  [
    buildPeekHandMarkup(36, 1, options.palette),
    buildPeekHandMarkup(124, -1, options.palette),
  ].join("")

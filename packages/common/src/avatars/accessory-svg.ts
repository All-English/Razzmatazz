import {
  DEFAULT_AVATAR_ANCHORS,
  getAccessoryById,
  getAvatarById,
} from "./catalog"

export const ACCESSORY_SVG_PAD = 16

export interface AccessoryPlacement {
  anchorX: number
  anchorY: number
  baseX: number
  baseY: number
  scaleX: number
  scaleY: number
}

const ACCESSORY_BASELINE = DEFAULT_AVATAR_ANCHORS

const ACCESSORY_SVG_INNER: Record<string, string> = {
  crown: [
    '<path d="M35 32 L31 12 L49 23 L64 6 L79 23 L97 12 L93 32 Z" fill="#FACC15" stroke="#1E293B" stroke-width="4" stroke-linejoin="round"/>',
    '<rect x="35" y="28" width="58" height="8" rx="3" fill="#EAB308" stroke="#1E293B" stroke-width="3.6"/>',
    '<circle cx="64" cy="18" r="3.4" fill="#EF4444" stroke="#1E293B" stroke-width="1.8"/>',
    '<circle cx="44" cy="24" r="2.6" fill="#38BDF8" stroke="#1E293B" stroke-width="1.6"/>',
    '<circle cx="84" cy="24" r="2.6" fill="#38BDF8" stroke="#1E293B" stroke-width="1.6"/>',
  ].join(""),

  "top-hat": [
    '<rect x="40" y="4" width="48" height="27" rx="5" fill="#1E293B" stroke="#0F172A" stroke-width="3.5"/>',
    '<rect x="42" y="22" width="44" height="7" fill="#EF4444"/>',
    '<rect x="46" y="7" width="8" height="14" rx="3" fill="#334155"/>',
    '<rect x="26" y="28" width="76" height="9" rx="4.5" fill="#1E293B" stroke="#0F172A" stroke-width="3.5"/>',
  ].join(""),

  "party-hat": [
    '<path d="M64 4 L40 34 Q64 39 88 34 Z" fill="#EC4899" stroke="#1E293B" stroke-width="4" stroke-linejoin="round"/>',
    '<path d="M51 20 Q64 25 77 20" fill="none" stroke="#FACC15" stroke-width="4" stroke-linecap="round"/>',
    '<path d="M45 28 Q64 33 83 28" fill="none" stroke="#38BDF8" stroke-width="3.5" stroke-linecap="round"/>',
    '<circle cx="64" cy="5" r="5.5" fill="#FACC15" stroke="#1E293B" stroke-width="3"/>',
  ].join(""),

  propeller: [
    '<path d="M36 33 C36 16 92 16 92 33 Z" fill="#3B82F6" stroke="#1E293B" stroke-width="4" stroke-linejoin="round"/>',
    '<path d="M52 33 C52 17 76 17 76 33 Z" fill="#FACC15" stroke="#1E293B" stroke-width="3.2" stroke-linejoin="round"/>',
    '<rect x="61" y="9" width="6" height="10" rx="2" fill="#94A3B8" stroke="#1E293B" stroke-width="2.6"/>',
    '<ellipse cx="47" cy="9" rx="17" ry="4.5" transform="rotate(-8 47 9)" fill="#EF4444" stroke="#1E293B" stroke-width="3.2"/>',
    '<ellipse cx="81" cy="9" rx="17" ry="4.5" transform="rotate(8 81 9)" fill="#EF4444" stroke="#1E293B" stroke-width="3.2"/>',
    '<circle cx="64" cy="9" r="4" fill="#FACC15" stroke="#1E293B" stroke-width="2.6"/>',
  ].join(""),

  "wizard-hat": [
    '<ellipse cx="64" cy="32" rx="41" ry="8" fill="#4C1D95" stroke="#1E293B" stroke-width="4"/>',
    '<path d="M40 31 L60 2 Q65 0 72 8 L88 31 Z" fill="#6D28D9" stroke="#1E293B" stroke-width="4" stroke-linejoin="round"/>',
    '<path d="M44 26 Q64 31 84 26" fill="none" stroke="#FACC15" stroke-width="4" stroke-linecap="round"/>',
    '<polygon points="64,11 66.2,16.2 72,16.5 67.4,20 68.8,25.2 64,22.2 59.2,25.2 60.6,20 56,16.5 61.8,16.2" fill="#FDE047"/>',
  ].join(""),

  viking: [
    '<path d="M35 28 C18 27 12 14 19 6 C23 15 29 19 39 19 Z" fill="#FEF3C7" stroke="#1E293B" stroke-width="4" stroke-linejoin="round"/>',
    '<path d="M93 28 C110 27 116 14 109 6 C105 15 99 19 89 19 Z" fill="#FEF3C7" stroke="#1E293B" stroke-width="4" stroke-linejoin="round"/>',
    '<path d="M32 34 C32 14 96 14 96 34 Z" fill="#94A3B8" stroke="#1E293B" stroke-width="4" stroke-linejoin="round"/>',
    '<rect x="30" y="29" width="68" height="9" rx="4" fill="#B45309" stroke="#1E293B" stroke-width="3.6"/>',
    '<circle cx="46" cy="33.5" r="2.2" fill="#FDE68A"/>',
    '<circle cx="64" cy="33.5" r="2.2" fill="#FDE68A"/>',
    '<circle cx="82" cy="33.5" r="2.2" fill="#FDE68A"/>',
  ].join(""),

  "chef-hat": [
    '<path d="M40 31 L40 20 C31 20 28 8 38 6 C41 -1 56 -1 64 5 C72 -1 87 -1 90 6 C100 8 97 20 88 20 L88 31 Z" fill="#FFFFFF" stroke="#1E293B" stroke-width="4" stroke-linejoin="round"/>',
    '<rect x="38" y="26" width="52" height="10" rx="3" fill="#F1F5F9" stroke="#1E293B" stroke-width="3.6"/>',
    '<line x1="54" y1="12" x2="54" y2="23" stroke="#CBD5E1" stroke-width="3" stroke-linecap="round"/>',
    '<line x1="74" y1="12" x2="74" y2="23" stroke="#CBD5E1" stroke-width="3" stroke-linecap="round"/>',
  ].join(""),

  headphones: [
    '<path d="M18 66 C18 14 110 14 110 66" fill="none" stroke="#1E293B" stroke-width="11" stroke-linecap="round"/>',
    '<path d="M18 66 C18 16 110 16 110 66" fill="none" stroke="#38BDF8" stroke-width="5.5" stroke-linecap="round"/>',
    '<rect x="8" y="51" width="17" height="30" rx="8" fill="#0EA5E9" stroke="#1E293B" stroke-width="4"/>',
    '<rect x="103" y="51" width="17" height="30" rx="8" fill="#0EA5E9" stroke="#1E293B" stroke-width="4"/>',
    '<rect x="12" y="57" width="6" height="18" rx="3" fill="#BAE6FD" opacity="0.8"/>',
    '<rect x="110" y="57" width="6" height="18" rx="3" fill="#BAE6FD" opacity="0.8"/>',
  ].join(""),

  shades: [
    '<rect x="24" y="49" width="80" height="7" rx="3.5" fill="#1E293B"/>',
    '<path d="M27 49 H59 V58 C59 66 52 69 43 69 C34 69 27 65 27 57 Z" fill="#0F172A" stroke="#1E293B" stroke-width="3.6" stroke-linejoin="round"/>',
    '<path d="M69 49 H101 V57 C101 65 94 69 85 69 C76 69 69 66 69 58 Z" fill="#0F172A" stroke="#1E293B" stroke-width="3.6" stroke-linejoin="round"/>',
    '<line x1="34" y1="62" x2="43" y2="53" stroke="#38BDF8" stroke-width="3" stroke-linecap="round" opacity="0.85"/>',
    '<line x1="76" y1="62" x2="85" y2="53" stroke="#38BDF8" stroke-width="3" stroke-linecap="round" opacity="0.85"/>',
  ].join(""),

  "nerd-glasses": [
    '<circle cx="44" cy="59" r="15" fill="#E0F2FE" fill-opacity="0.32" stroke="#1E293B" stroke-width="4.5"/>',
    '<circle cx="84" cy="59" r="15" fill="#E0F2FE" fill-opacity="0.32" stroke="#1E293B" stroke-width="4.5"/>',
    '<path d="M59 59 Q64 54 69 59" fill="none" stroke="#1E293B" stroke-width="4.5" stroke-linecap="round"/>',
    '<line x1="23" y1="56" x2="29" y2="58" stroke="#1E293B" stroke-width="4.2" stroke-linecap="round"/>',
    '<line x1="99" y1="58" x2="105" y2="56" stroke="#1E293B" stroke-width="4.2" stroke-linecap="round"/>',
    '<path d="M36 53 Q40 49 46 50" fill="none" stroke="#FFFFFF" stroke-width="2.6" stroke-linecap="round" opacity="0.8"/>',
    '<path d="M76 53 Q80 49 86 50" fill="none" stroke="#FFFFFF" stroke-width="2.6" stroke-linecap="round" opacity="0.8"/>',
  ].join(""),

  mustache: [
    '<path d="M64 78 C58 70 46 71 42 78 C39 83 33 83 32 77 C27 83 34 91 45 89 C53 88 59 84 64 81 C69 84 75 88 83 89 C94 91 101 83 96 77 C95 83 89 83 86 78 C82 71 70 70 64 78 Z" fill="#451A03" stroke="#1E293B" stroke-width="3.6" stroke-linejoin="round"/>',
  ].join(""),

  bowtie: [
    '<path d="M64 106 L40 96 C36 95 36 117 40 116 Z" fill="#EF4444" stroke="#1E293B" stroke-width="3.8" stroke-linejoin="round"/>',
    '<path d="M64 106 L88 96 C92 95 92 117 88 116 Z" fill="#EF4444" stroke="#1E293B" stroke-width="3.8" stroke-linejoin="round"/>',
    '<rect x="57" y="99" width="14" height="14" rx="4" fill="#DC2626" stroke="#1E293B" stroke-width="3.8"/>',
    '<circle cx="48" cy="106" r="2.2" fill="#FCA5A5" opacity="0.7"/>',
    '<circle cx="80" cy="106" r="2.2" fill="#FCA5A5" opacity="0.7"/>',
  ].join(""),

  halo: [
    '<ellipse cx="64" cy="11" rx="28" ry="6.5" fill="none" stroke="#1E293B" stroke-width="9"/>',
    '<ellipse cx="64" cy="11" rx="28" ry="6.5" fill="none" stroke="#FACC15" stroke-width="4.8"/>',
    '<ellipse cx="64" cy="10" rx="26" ry="5.2" fill="none" stroke="#FEF08A" stroke-width="1.8" opacity="0.9"/>',
  ].join(""),

  "star-boppers": [
    '<path d="M48 31 C45 23 40 20 38 15" fill="none" stroke="#1E293B" stroke-width="4" stroke-linecap="round"/>',
    '<path d="M80 31 C83 23 88 20 90 15" fill="none" stroke="#1E293B" stroke-width="4" stroke-linecap="round"/>',
    '<polygon points="36,3 39.2,9.8 46.5,10.6 41.2,15.6 42.6,22.8 36,19.2 29.4,22.8 30.8,15.6 25.5,10.6 32.8,9.8" fill="#FACC15" stroke="#1E293B" stroke-width="3" stroke-linejoin="round"/>',
    '<polygon points="92,3 95.2,9.8 102.5,10.6 97.2,15.6 98.6,22.8 92,19.2 85.4,22.8 86.8,15.6 81.5,10.6 88.8,9.8" fill="#F472B6" stroke="#1E293B" stroke-width="3" stroke-linejoin="round"/>',
  ].join(""),
}

export const getAccessoryPlacement = (
  avatarId?: string | null,
  accessoryId?: string | null,
): AccessoryPlacement | null => {
  if (
    !accessoryId ||
    accessoryId === "none" ||
    !Object.hasOwn(ACCESSORY_SVG_INNER, accessoryId)
  ) {
    return null
  }

  const avatar = getAvatarById(avatarId)
  const acc = getAccessoryById(accessoryId)
  const point = avatar.anchors[acc.anchor]
  const base = ACCESSORY_BASELINE[acc.anchor]
  const scaleX = point.scaleX ?? 1
  const scaleY = point.scaleY ?? scaleX

  return {
    anchorX: point.x,
    anchorY: point.y,
    baseX: base.x,
    baseY: base.y,
    scaleX,
    scaleY,
  }
}

export const getAccessorySvgInner = (
  accessoryId?: string | null,
  avatarId?: string | null,
): string => {
  if (
    !accessoryId ||
    accessoryId === "none" ||
    !Object.hasOwn(ACCESSORY_SVG_INNER, accessoryId)
  ) {
    return ""
  }

  const inner = ACCESSORY_SVG_INNER[accessoryId] ?? ""

  if (!inner || !avatarId) {
    return inner
  }

  const placement = getAccessoryPlacement(avatarId, accessoryId)

  if (!placement) {
    return inner
  }

  return `<g transform="translate(${placement.anchorX} ${placement.anchorY}) scale(${placement.scaleX} ${placement.scaleY}) translate(${-placement.baseX} ${-placement.baseY})">${inner}</g>`
}

const accessoryDataUrlCache = new Map<string, string>()

export const getAccessoryDataUrl = (accessoryId?: string | null): string => {
  if (!accessoryId || accessoryId === "none") {
    return ""
  }

  const cached = accessoryDataUrlCache.get(accessoryId)

  if (cached !== undefined) {
    return cached
  }

  const inner = getAccessorySvgInner(accessoryId)

  if (!inner) {
    return ""
  }

  const pad = ACCESSORY_SVG_PAD
  const span = 128 + pad * 2
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-pad} ${-pad} ${span} ${span}" width="${span}" height="${span}">${inner}</svg>`
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`

  accessoryDataUrlCache.set(accessoryId, url)

  return url
}

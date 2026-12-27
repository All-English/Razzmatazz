export type AvatarCategory = "alien" | "odd" | "classic"

export type AvatarPose =
  "idle" | "run" | "jump" | "duck" | "stumble" | "celebrate"

export interface AvatarAnchorPoint {
  x: number
  y: number
  scaleX?: number
  scaleY?: number
}

export type AccessoryAnchor = "top" | "eyes" | "lower" | "chin" | "sides"

export type AvatarAnchors = Record<AccessoryAnchor, AvatarAnchorPoint>

export const DEFAULT_AVATAR_ANCHORS: AvatarAnchors = {
  top: { x: 64, y: 32, scaleX: 1, scaleY: 1 },
  eyes: { x: 64, y: 59, scaleX: 1, scaleY: 1 },
  lower: { x: 64, y: 80, scaleX: 1, scaleY: 1 },
  chin: { x: 64, y: 106, scaleX: 1, scaleY: 1 },
  sides: { x: 64, y: 66, scaleX: 1, scaleY: 1 },
}

export interface AvatarDefinition {
  id: string
  name: string
  category: AvatarCategory
  imageUrl: string
  bodyColor: string
  accentColor: string
  anchors: AvatarAnchors
}

export interface AccessoryDefinition {
  id: string
  name: string
  anchor: AccessoryAnchor
}

export const DEFAULT_AVATAR_ID = "bloop"

export const DEFAULT_ACCESSORY_ID = "none"

export const BUILTIN_AVATARS: readonly AvatarDefinition[] = [
  // Aliens & bots
  {
    id: "bloop",
    name: "Bloop",
    category: "alien",
    imageUrl: "/avatars/bloop.png",
    bodyColor: "#84CC16",
    accentColor: "#BEF264",
    anchors: {
      top: { x: 64, y: 33, scaleX: 0.95 },
      eyes: { x: 64, y: 69, scaleX: 1.22, scaleY: 1.05 },
      lower: { x: 64, y: 81, scaleX: 0.92 },
      chin: { x: 64, y: 108, scaleX: 0.95 },
      sides: { x: 64, y: 66, scaleX: 1.24, scaleY: 0.95 },
    },
  },
  {
    id: "winky",
    name: "Winky",
    category: "alien",
    imageUrl: "/avatars/winky.png",
    bodyColor: "#A78BFA",
    accentColor: "#DDD6FE",
    anchors: {
      top: { x: 64, y: 24, scaleX: 0.96 },
      eyes: { x: 64, y: 55, scaleX: 0.92, scaleY: 1.0 },
      lower: { x: 64, y: 76, scaleX: 0.9 },
      chin: { x: 64, y: 103, scaleX: 0.92 },
      sides: { x: 64, y: 62, scaleX: 1.08, scaleY: 1.08 },
    },
  },
  {
    id: "zorp",
    name: "Zorp",
    category: "alien",
    imageUrl: "/avatars/zorp.png",
    bodyColor: "#06B6D4",
    accentColor: "#A5F3FC",
    anchors: {
      top: { x: 64, y: 34, scaleX: 0.92 },
      eyes: { x: 64, y: 69, scaleX: 1.05, scaleY: 1.02 },
      lower: { x: 64, y: 87, scaleX: 0.9 },
      chin: { x: 64, y: 109, scaleX: 0.92 },
      sides: { x: 64, y: 70, scaleX: 1.12, scaleY: 0.95 },
    },
  },
  {
    id: "squiggles",
    name: "Squiggles",
    category: "alien",
    imageUrl: "/avatars/squiggles.png",
    bodyColor: "#FB7185",
    accentColor: "#FECDD3",
    anchors: {
      top: { x: 64, y: 22, scaleX: 0.95 },
      eyes: { x: 64, y: 62, scaleX: 1.0, scaleY: 1.0 },
      lower: { x: 64, y: 71, scaleX: 0.88 },
      chin: { x: 64, y: 96, scaleX: 0.88 },
      sides: { x: 64, y: 58, scaleX: 1.04, scaleY: 1.0 },
    },
  },
  {
    id: "nova",
    name: "Nova",
    category: "alien",
    imageUrl: "/avatars/nova.png",
    bodyColor: "#FACC15",
    accentColor: "#FEF08A",
    anchors: {
      top: { x: 64, y: 24, scaleX: 0.78 },
      eyes: { x: 64, y: 63, scaleX: 0.8, scaleY: 0.88 },
      lower: { x: 64, y: 74, scaleX: 0.78 },
      chin: { x: 64, y: 100, scaleX: 0.85 },
      sides: { x: 64, y: 64, scaleX: 0.96, scaleY: 0.96 },
    },
  },
  {
    id: "beep",
    name: "Beep",
    category: "alien",
    imageUrl: "/avatars/beep.png",
    bodyColor: "#38BDF8",
    accentColor: "#F43F5E",
    anchors: {
      top: { x: 64, y: 46, scaleX: 0.95 },
      eyes: { x: 64, y: 77, scaleX: 0.92, scaleY: 0.92 },
      lower: { x: 64, y: 88, scaleX: 0.82 },
      chin: { x: 64, y: 111, scaleX: 0.9 },
      sides: { x: 64, y: 78, scaleX: 1.15, scaleY: 0.88 },
    },
  },
  {
    id: "blaze",
    name: "Blaze",
    category: "alien",
    imageUrl: "/avatars/blaze.png",
    bodyColor: "#DC2626",
    accentColor: "#FACC15",
    anchors: {
      top: { x: 65, y: 38, scaleX: 0.82 },
      eyes: { x: 67, y: 65, scaleX: 0.78, scaleY: 0.92 },
      lower: { x: 70, y: 82, scaleX: 0.84 },
      chin: { x: 68, y: 103, scaleX: 0.88 },
      sides: { x: 65, y: 64, scaleX: 0.96, scaleY: 0.78 },
    },
  },
  {
    id: "glitch",
    name: "Glitch",
    category: "alien",
    imageUrl: "/avatars/glitch.png",
    bodyColor: "#7C3AED",
    accentColor: "#4ADE80",
    anchors: {
      top: { x: 64, y: 18, scaleX: 0.94 },
      eyes: { x: 64, y: 71, scaleX: 0.9, scaleY: 0.94 },
      lower: { x: 64, y: 85, scaleX: 0.86 },
      chin: { x: 64, y: 109, scaleX: 0.92 },
      sides: { x: 64, y: 70, scaleX: 1.22, scaleY: 1.38 },
    },
  },
  // Odd animals
  {
    id: "paddles",
    name: "Paddles",
    category: "odd",
    imageUrl: "/avatars/paddles.png",
    bodyColor: "#14B8A6",
    accentColor: "#F59E0B",
    anchors: {
      top: { x: 64, y: 27, scaleX: 0.92 },
      eyes: { x: 64, y: 64, scaleX: 1.04, scaleY: 1.0 },
      lower: { x: 64, y: 74, scaleX: 0.94 },
      chin: { x: 64, y: 106, scaleX: 0.94 },
      sides: { x: 64, y: 66, scaleX: 1.12, scaleY: 1.12 },
    },
  },
  {
    id: "axo",
    name: "Axo",
    category: "odd",
    imageUrl: "/avatars/axo.png",
    bodyColor: "#F472B6",
    accentColor: "#EC4899",
    anchors: {
      top: { x: 64, y: 41, scaleX: 0.8 },
      eyes: { x: 64, y: 65, scaleX: 0.82, scaleY: 0.86 },
      lower: { x: 64, y: 76, scaleX: 0.74 },
      chin: { x: 64, y: 95, scaleX: 0.82 },
      sides: { x: 64, y: 66, scaleX: 0.86, scaleY: 0.72 },
    },
  },
  {
    id: "blobby",
    name: "Blobby",
    category: "odd",
    imageUrl: "/avatars/blobby.png",
    bodyColor: "#F9A8D4",
    accentColor: "#F472B6",
    anchors: {
      top: { x: 64, y: 24, scaleX: 0.92 },
      eyes: { x: 64, y: 62, scaleX: 1.08, scaleY: 0.96 },
      lower: { x: 64, y: 82, scaleX: 0.92 },
      chin: { x: 64, y: 105, scaleX: 0.95 },
      sides: { x: 64, y: 64, scaleX: 1.18, scaleY: 1.12 },
    },
  },
  {
    id: "coo",
    name: "Coo",
    category: "odd",
    imageUrl: "/avatars/coo.png",
    bodyColor: "#64748B",
    accentColor: "#F59E0B",
    anchors: {
      top: { x: 63, y: 25, scaleX: 0.9 },
      eyes: { x: 60, y: 66, scaleX: 1.02, scaleY: 1.0 },
      lower: { x: 59, y: 82, scaleX: 0.86 },
      chin: { x: 62, y: 110, scaleX: 0.92 },
      sides: { x: 63, y: 66, scaleX: 1.1, scaleY: 1.12 },
    },
  },
  {
    id: "mellow",
    name: "Mellow",
    category: "odd",
    imageUrl: "/avatars/mellow.png",
    bodyColor: "#D6B08C",
    accentColor: "#78350F",
    anchors: {
      top: { x: 64, y: 27, scaleX: 0.94 },
      eyes: { x: 64, y: 68, scaleX: 1.16, scaleY: 1.0 },
      lower: { x: 64, y: 81, scaleX: 0.92 },
      chin: { x: 64, y: 107, scaleX: 0.95 },
      sides: { x: 64, y: 68, scaleX: 1.24, scaleY: 1.14 },
    },
  },
  {
    id: "poke",
    name: "Poke",
    category: "odd",
    imageUrl: "/avatars/poke.png",
    bodyColor: "#818CF8",
    accentColor: "#FDE68A",
    anchors: {
      top: { x: 64, y: 37, scaleX: 0.92 },
      eyes: { x: 64, y: 70, scaleX: 1.16, scaleY: 1.02 },
      lower: { x: 64, y: 83, scaleX: 0.88 },
      chin: { x: 64, y: 110, scaleX: 0.95 },
      sides: { x: 64, y: 74, scaleX: 1.22, scaleY: 1.02 },
    },
  },
  {
    id: "ribbit",
    name: "Ribbit",
    category: "odd",
    imageUrl: "/avatars/ribbit.png",
    bodyColor: "#10B981",
    accentColor: "#A7F3D0",
    anchors: {
      top: { x: 64, y: 27, scaleX: 0.84 },
      eyes: { x: 64, y: 38, scaleX: 1.32, scaleY: 1.08 },
      lower: { x: 64, y: 69, scaleX: 0.96 },
      chin: { x: 64, y: 103, scaleX: 0.95 },
      sides: { x: 64, y: 66, scaleX: 1.24, scaleY: 1.12 },
    },
  },
  {
    id: "capy",
    name: "Capy",
    category: "odd",
    imageUrl: "/avatars/capy.png",
    bodyColor: "#B45309",
    accentColor: "#FB923C",
    anchors: {
      top: { x: 64, y: 33, scaleX: 0.92 },
      eyes: { x: 64, y: 64, scaleX: 1.18, scaleY: 0.96 },
      lower: { x: 64, y: 85, scaleX: 0.92 },
      chin: { x: 64, y: 110, scaleX: 0.94 },
      sides: { x: 64, y: 68, scaleX: 1.14, scaleY: 0.92 },
    },
  },
  {
    id: "jawsy",
    name: "Jawsy",
    category: "odd",
    imageUrl: "/avatars/jawsy.png",
    bodyColor: "#2563EB",
    accentColor: "#DBEAFE",
    anchors: {
      top: { x: 66, y: 32, scaleX: 0.9 },
      eyes: { x: 68, y: 57, scaleX: 0.84, scaleY: 0.96 },
      lower: { x: 74, y: 72, scaleX: 0.88 },
      chin: { x: 66, y: 108, scaleX: 0.94 },
      sides: { x: 65, y: 62, scaleX: 1.15, scaleY: 0.92 },
    },
  },
  {
    id: "spike",
    name: "Spike",
    category: "odd",
    imageUrl: "/avatars/spike.png",
    bodyColor: "#6366F1",
    accentColor: "#C7D2FE",
    anchors: {
      top: { x: 60, y: 44, scaleX: 0.88 },
      eyes: { x: 55, y: 76, scaleX: 0.88, scaleY: 0.94 },
      lower: { x: 56, y: 90, scaleX: 0.8 },
      chin: { x: 58, y: 110, scaleX: 0.88 },
      sides: { x: 63, y: 76, scaleX: 1.06, scaleY: 0.86 },
    },
  },
  // Fun classics & silly things
  {
    id: "foxy",
    name: "Foxy",
    category: "classic",
    imageUrl: "/avatars/foxy.png",
    bodyColor: "#F97316",
    accentColor: "#FED7AA",
    anchors: {
      top: { x: 64, y: 34, scaleX: 0.78 },
      eyes: { x: 65, y: 71, scaleX: 1.0, scaleY: 0.96 },
      lower: { x: 69, y: 91, scaleX: 0.84 },
      chin: { x: 66, y: 109, scaleX: 0.88 },
      sides: { x: 64, y: 72, scaleX: 1.12, scaleY: 1.05 },
    },
  },
  {
    id: "bamboo",
    name: "Bamboo",
    category: "classic",
    imageUrl: "/avatars/bamboo.png",
    bodyColor: "#1E293B",
    accentColor: "#F8FAFC",
    anchors: {
      top: { x: 64, y: 28, scaleX: 0.82 },
      eyes: { x: 64, y: 65, scaleX: 1.02, scaleY: 1.0 },
      lower: { x: 64, y: 83, scaleX: 0.88 },
      chin: { x: 64, y: 106, scaleX: 0.94 },
      sides: { x: 64, y: 66, scaleX: 1.16, scaleY: 1.08 },
    },
  },
  {
    id: "chomp",
    name: "Chomp",
    category: "classic",
    imageUrl: "/avatars/chomp.png",
    bodyColor: "#22C55E",
    accentColor: "#FACC15",
    anchors: {
      top: { x: 64, y: 29, scaleX: 0.84 },
      eyes: { x: 64, y: 63, scaleX: 1.16, scaleY: 1.0 },
      lower: { x: 64, y: 82, scaleX: 0.92 },
      chin: { x: 64, y: 111, scaleX: 0.94 },
      sides: { x: 64, y: 68, scaleX: 1.14, scaleY: 1.04 },
    },
  },
  {
    id: "mochi",
    name: "Mochi",
    category: "classic",
    imageUrl: "/avatars/mochi.png",
    bodyColor: "#FB923C",
    accentColor: "#FFEDD5",
    anchors: {
      top: { x: 64, y: 34, scaleX: 0.78 },
      eyes: { x: 64, y: 70, scaleX: 0.98, scaleY: 0.98 },
      lower: { x: 64, y: 84, scaleX: 0.84 },
      chin: { x: 64, y: 104, scaleX: 0.9 },
      sides: { x: 64, y: 70, scaleX: 1.08, scaleY: 1.0 },
    },
  },
  {
    id: "prickles",
    name: "Prickles",
    category: "classic",
    imageUrl: "/avatars/prickles.png",
    bodyColor: "#4ADE80",
    accentColor: "#EC4899",
    anchors: {
      top: { x: 64, y: 32, scaleX: 0.86 },
      eyes: { x: 64, y: 70, scaleX: 1.08, scaleY: 1.0 },
      lower: { x: 64, y: 84, scaleX: 0.88 },
      chin: { x: 64, y: 111, scaleX: 0.92 },
      sides: { x: 64, y: 72, scaleX: 1.12, scaleY: 1.0 },
    },
  },
  {
    id: "crumb",
    name: "Crumb",
    category: "classic",
    imageUrl: "/avatars/crumb.png",
    bodyColor: "#D97706",
    accentColor: "#FACC15",
    anchors: {
      top: { x: 64, y: 30, scaleX: 0.92 },
      eyes: { x: 64, y: 66, scaleX: 0.88, scaleY: 0.94 },
      lower: { x: 64, y: 79, scaleX: 0.84 },
      chin: { x: 64, y: 111, scaleX: 0.92 },
      sides: { x: 64, y: 68, scaleX: 1.1, scaleY: 0.96 },
    },
  },
  {
    id: "shinobi",
    name: "Shinobi",
    category: "classic",
    imageUrl: "/avatars/shinobi.png",
    bodyColor: "#312E81",
    accentColor: "#EF4444",
    anchors: {
      top: { x: 56, y: 25, scaleX: 0.88 },
      eyes: { x: 56, y: 69, scaleX: 0.88, scaleY: 0.94 },
      lower: { x: 56, y: 84, scaleX: 0.82 },
      chin: { x: 56, y: 106, scaleX: 0.88 },
      sides: { x: 56, y: 66, scaleX: 0.98, scaleY: 1.12 },
    },
  },
  {
    id: "timber",
    name: "Timber",
    category: "classic",
    imageUrl: "/avatars/timber.png",
    bodyColor: "#475569",
    accentColor: "#E2E8F0",
    anchors: {
      top: { x: 64, y: 36, scaleX: 0.76 },
      eyes: { x: 64, y: 72, scaleX: 0.96, scaleY: 0.96 },
      lower: { x: 64, y: 90, scaleX: 0.82 },
      chin: { x: 64, y: 111, scaleX: 0.88 },
      sides: { x: 64, y: 72, scaleX: 1.06, scaleY: 1.0 },
    },
  },
  {
    id: "slam",
    name: "Slam",
    category: "classic",
    imageUrl: "/avatars/slam.png",
    bodyColor: "#EA580C",
    accentColor: "#1E293B",
    anchors: {
      top: { x: 64, y: 18, scaleX: 0.96 },
      eyes: { x: 59, y: 63, scaleX: 0.98, scaleY: 1.0 },
      lower: { x: 58, y: 79, scaleX: 0.88 },
      chin: { x: 64, y: 111, scaleX: 0.95 },
      sides: { x: 64, y: 64, scaleX: 1.24, scaleY: 1.26 },
    },
  },
  {
    id: "slice",
    name: "Slice",
    category: "classic",
    imageUrl: "/avatars/slice.png",
    bodyColor: "#F59E0B",
    accentColor: "#EF4444",
    anchors: {
      top: { x: 64, y: 21, scaleX: 0.92 },
      eyes: { x: 64, y: 59, scaleX: 0.76, scaleY: 0.86 },
      lower: { x: 64, y: 72, scaleX: 0.72 },
      chin: { x: 64, y: 102, scaleX: 0.74 },
      sides: { x: 64, y: 54, scaleX: 0.98, scaleY: 0.92 },
    },
  },
]

export const BUILTIN_ACCESSORIES: readonly AccessoryDefinition[] = [
  { id: "none", name: "None", anchor: "top" },
  { id: "crown", name: "Crown", anchor: "top" },
  { id: "top-hat", name: "Top Hat", anchor: "top" },
  { id: "party-hat", name: "Party Hat", anchor: "top" },
  { id: "propeller", name: "Propeller", anchor: "top" },
  { id: "wizard-hat", name: "Wizard Hat", anchor: "top" },
  { id: "viking", name: "Viking", anchor: "top" },
  { id: "chef-hat", name: "Chef Hat", anchor: "top" },
  { id: "headphones", name: "Headphones", anchor: "sides" },
  { id: "shades", name: "Shades", anchor: "eyes" },
  { id: "nerd-glasses", name: "Glasses", anchor: "eyes" },
  { id: "mustache", name: "Mustache", anchor: "lower" },
  { id: "bowtie", name: "Bowtie", anchor: "chin" },
  { id: "halo", name: "Halo", anchor: "top" },
  { id: "star-boppers", name: "Boppers", anchor: "top" },
]

const AVATAR_MAP = new Map<string, AvatarDefinition>(
  BUILTIN_AVATARS.map((item) => [item.id, item]),
)

const ACCESSORY_MAP = new Map<string, AccessoryDefinition>(
  BUILTIN_ACCESSORIES.map((item) => [item.id, item]),
)

const DEFAULT_AVATAR = AVATAR_MAP.get(DEFAULT_AVATAR_ID) ?? BUILTIN_AVATARS[0]

const DEFAULT_ACCESSORY =
  ACCESSORY_MAP.get(DEFAULT_ACCESSORY_ID) ?? BUILTIN_ACCESSORIES[0]

export const isValidAvatarId = (id: unknown): id is string =>
  typeof id === "string" && AVATAR_MAP.has(id)

export const isValidAccessoryId = (id: unknown): id is string =>
  typeof id === "string" && ACCESSORY_MAP.has(id)

export const getAvatarById = (id?: string | null): AvatarDefinition => {
  if (id) {
    const found = AVATAR_MAP.get(id)

    if (found) {
      return found
    }
  }

  return DEFAULT_AVATAR
}

export const getAccessoryById = (id?: string | null): AccessoryDefinition => {
  if (id) {
    const found = ACCESSORY_MAP.get(id)

    if (found) {
      return found
    }
  }

  return DEFAULT_ACCESSORY
}

export const pickRandomAvatarId = (excludeIds?: Iterable<string>): string => {
  const excluded = new Set(excludeIds ?? [])
  const available = BUILTIN_AVATARS.filter((item) => !excluded.has(item.id))
  const pool = available.length > 0 ? available : BUILTIN_AVATARS
  const index = Math.floor(Math.random() * pool.length)

  return pool[index].id
}

export const pickRandomAccessoryId = (includeNone = true): string => {
  const pool = includeNone
    ? BUILTIN_ACCESSORIES
    : BUILTIN_ACCESSORIES.filter((item) => item.id !== DEFAULT_ACCESSORY_ID)
  const index = Math.floor(Math.random() * pool.length)

  return pool[index].id
}

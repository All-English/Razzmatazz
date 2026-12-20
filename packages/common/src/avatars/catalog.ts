export type AvatarCategory = "alien" | "odd" | "classic"

export type AvatarPose =
  | "idle"
  | "run"
  | "jump"
  | "duck"
  | "stumble"
  | "celebrate"

export interface AvatarDefinition {
  id: string
  name: string
  category: AvatarCategory
  imageUrl: string
  bodyColor: string
  accentColor: string
}

export type AccessoryAnchor = "top" | "eyes" | "lower" | "chin" | "sides"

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
  },
  {
    id: "winky",
    name: "Winky",
    category: "alien",
    imageUrl: "/avatars/winky.png",
    bodyColor: "#A78BFA",
    accentColor: "#DDD6FE",
  },
  {
    id: "zorp",
    name: "Zorp",
    category: "alien",
    imageUrl: "/avatars/zorp.png",
    bodyColor: "#06B6D4",
    accentColor: "#A5F3FC",
  },
  {
    id: "squiggles",
    name: "Squiggles",
    category: "alien",
    imageUrl: "/avatars/squiggles.png",
    bodyColor: "#FB7185",
    accentColor: "#FECDD3",
  },
  {
    id: "nova",
    name: "Nova",
    category: "alien",
    imageUrl: "/avatars/nova.png",
    bodyColor: "#FACC15",
    accentColor: "#FEF08A",
  },
  {
    id: "beep",
    name: "Beep",
    category: "alien",
    imageUrl: "/avatars/beep.png",
    bodyColor: "#38BDF8",
    accentColor: "#F43F5E",
  },
  // Odd animals
  {
    id: "paddles",
    name: "Paddles",
    category: "odd",
    imageUrl: "/avatars/paddles.png",
    bodyColor: "#14B8A6",
    accentColor: "#F59E0B",
  },
  {
    id: "axo",
    name: "Axo",
    category: "odd",
    imageUrl: "/avatars/axo.png",
    bodyColor: "#F472B6",
    accentColor: "#EC4899",
  },
  {
    id: "blobby",
    name: "Blobby",
    category: "odd",
    imageUrl: "/avatars/blobby.png",
    bodyColor: "#F9A8D4",
    accentColor: "#F472B6",
  },
  {
    id: "coo",
    name: "Coo",
    category: "odd",
    imageUrl: "/avatars/coo.png",
    bodyColor: "#64748B",
    accentColor: "#F59E0B",
  },
  {
    id: "mellow",
    name: "Mellow",
    category: "odd",
    imageUrl: "/avatars/mellow.png",
    bodyColor: "#D6B08C",
    accentColor: "#78350F",
  },
  {
    id: "poke",
    name: "Poke",
    category: "odd",
    imageUrl: "/avatars/poke.png",
    bodyColor: "#818CF8",
    accentColor: "#FDE68A",
  },
  {
    id: "ribbit",
    name: "Ribbit",
    category: "odd",
    imageUrl: "/avatars/ribbit.png",
    bodyColor: "#10B981",
    accentColor: "#A7F3D0",
  },
  {
    id: "capy",
    name: "Capy",
    category: "odd",
    imageUrl: "/avatars/capy.png",
    bodyColor: "#B45309",
    accentColor: "#FB923C",
  },
  // Fun classics & silly things
  {
    id: "foxy",
    name: "Foxy",
    category: "classic",
    imageUrl: "/avatars/foxy.png",
    bodyColor: "#F97316",
    accentColor: "#FED7AA",
  },
  {
    id: "bamboo",
    name: "Bamboo",
    category: "classic",
    imageUrl: "/avatars/bamboo.png",
    bodyColor: "#1E293B",
    accentColor: "#F8FAFC",
  },
  {
    id: "chomp",
    name: "Chomp",
    category: "classic",
    imageUrl: "/avatars/chomp.png",
    bodyColor: "#22C55E",
    accentColor: "#FACC15",
  },
  {
    id: "mochi",
    name: "Mochi",
    category: "classic",
    imageUrl: "/avatars/mochi.png",
    bodyColor: "#FB923C",
    accentColor: "#FFEDD5",
  },
  {
    id: "prickles",
    name: "Prickles",
    category: "classic",
    imageUrl: "/avatars/prickles.png",
    bodyColor: "#4ADE80",
    accentColor: "#EC4899",
  },
  {
    id: "crumb",
    name: "Crumb",
    category: "classic",
    imageUrl: "/avatars/crumb.png",
    bodyColor: "#D97706",
    accentColor: "#FACC15",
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

  return BUILTIN_AVATARS[0]
}

export const getAccessoryById = (id?: string | null): AccessoryDefinition => {
  if (id) {
    const found = ACCESSORY_MAP.get(id)

    if (found) {
      return found
    }
  }

  return BUILTIN_ACCESSORIES[0]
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

export type AquariumItemCategory = "decor" | "small" | "big"

export type AquariumMotionKind =
  | "sway"
  | "static"
  | "clam"
  | "swim"
  | "bob"
  | "crawl"
  | "glide"
  | "chest"

export type AquariumItemId =
  | "kelp"
  | "coral"
  | "anemone"
  | "rock-arch"
  | "pearl-clam"
  | "clownfish"
  | "blue-tang"
  | "sunburst-tang"
  | "pufferfish"
  | "seahorse"
  | "sand-crab"
  | "starfish"
  | "sea-turtle"
  | "manta-ray"
  | "whale-shark"
  | "octopus"
  | "treasure-chest"

export interface AquariumCatalogItem {
  id: AquariumItemId
  name: string
  category: AquariumItemCategory
  motion: AquariumMotionKind
  image: string
  tagline: string
  sizeFactor: number
  accent: string
}

export const SHARK_SPRITE_PATH = "/images/class-aquarium/friendly-shark.png"

export const AQUARIUM_BADGE_PATHS = {
  reefArchitect: "/images/class-aquarium/badge-reef-architect.png",
  marineBiologist: "/images/class-aquarium/badge-marine-biologist.png",
  oceanGuardian: "/images/class-aquarium/badge-ocean-guardian.png",
} as const

export const AQUARIUM_CATALOG: readonly AquariumCatalogItem[] = [
  {
    id: "kelp",
    name: "Kelp Tuft",
    category: "decor",
    motion: "sway",
    image: "/images/class-aquarium/kelp.png",
    tagline: "Tall leafy ribbons that sway with the tide",
    sizeFactor: 1.45,
    accent: "#22c55e",
  },
  {
    id: "coral",
    name: "Reef Coral",
    category: "decor",
    motion: "static",
    image: "/images/class-aquarium/coral.png",
    tagline: "Bright branching coral for a lively reef",
    sizeFactor: 0.92,
    accent: "#fb7185",
  },
  {
    id: "anemone",
    name: "Sea Anemone",
    category: "decor",
    motion: "sway",
    image: "/images/class-aquarium/anemone.png",
    tagline: "Waving neon petals that glow in the current",
    sizeFactor: 0.85,
    accent: "#e879f9",
  },
  {
    id: "rock-arch",
    name: "Mossy Rock Arch",
    category: "decor",
    motion: "static",
    image: "/images/class-aquarium/rock-arch.png",
    tagline: "A cozy swim-through cave for curious fish",
    sizeFactor: 1.15,
    accent: "#94a3b8",
  },
  {
    id: "pearl-clam",
    name: "Pearl Clam",
    category: "decor",
    motion: "clam",
    image: "/images/class-aquarium/pearl-clam.png",
    tagline: "Hides a shimmering pearl and puffs bubbles",
    sizeFactor: 0.82,
    accent: "#fde68a",
  },
  {
    id: "clownfish",
    name: "Clownfish",
    category: "small",
    motion: "swim",
    image: "/images/class-aquarium/clownfish.png",
    tagline: "Striped reef explorer full of energy",
    sizeFactor: 0.96,
    accent: "#fb923c",
  },
  {
    id: "blue-tang",
    name: "Blue Tang",
    category: "small",
    motion: "swim",
    image: "/images/class-aquarium/blue-tang.png",
    tagline: "Electric-blue swimmer with a sunny tail",
    sizeFactor: 1.0,
    accent: "#38bdf8",
  },
  {
    id: "sunburst-tang",
    name: "Sunburst Tang",
    category: "small",
    motion: "swim",
    image: "/images/class-aquarium/sunburst-tang.png",
    tagline: "Golden-orange fish that brightens every corner",
    sizeFactor: 1.0,
    accent: "#facc15",
  },
  {
    id: "pufferfish",
    name: "Golden Pufferfish",
    category: "small",
    motion: "swim",
    image: "/images/class-aquarium/pufferfish.png",
    tagline: "Round, cheerful swimmer with big curious eyes",
    sizeFactor: 0.92,
    accent: "#fbbf24",
  },
  {
    id: "seahorse",
    name: "Seahorse",
    category: "small",
    motion: "bob",
    image: "/images/class-aquarium/seahorse.png",
    tagline: "Drifts upright and bobs gently near kelp",
    sizeFactor: 0.88,
    accent: "#c084fc",
  },
  {
    id: "sand-crab",
    name: "Sand Crab",
    category: "small",
    motion: "crawl",
    image: "/images/class-aquarium/sand-crab.png",
    tagline: "Scuttles sideways across the warm sandbed",
    sizeFactor: 0.88,
    accent: "#f87171",
  },
  {
    id: "starfish",
    name: "Starfish",
    category: "small",
    motion: "crawl",
    image: "/images/class-aquarium/starfish.png",
    tagline: "Bright five-armed reef star exploring the sandbed",
    sizeFactor: 0.85,
    accent: "#fb7185",
  },
  {
    id: "sea-turtle",
    name: "Sea Turtle",
    category: "big",
    motion: "glide",
    image: "/images/class-aquarium/sea-turtle.png",
    tagline: "Graceful ocean voyager gliding across the reef",
    sizeFactor: 1.04,
    accent: "#34d399",
  },
  {
    id: "manta-ray",
    name: "Manta Ray",
    category: "big",
    motion: "glide",
    image: "/images/class-aquarium/manta-ray.png",
    tagline: "Soars smoothly on wide winged fins",
    sizeFactor: 1.14,
    accent: "#60a5fa",
  },
  {
    id: "whale-shark",
    name: "Whale Shark",
    category: "big",
    motion: "glide",
    image: "/images/class-aquarium/whale-shark.png",
    tagline: "Gentle spotted giant of the deep blue",
    sizeFactor: 1.24,
    accent: "#818cf8",
  },
  {
    id: "octopus",
    name: "Playful Octopus",
    category: "big",
    motion: "swim",
    image: "/images/class-aquarium/octopus.png",
    tagline: "Clever eight-armed friend cruising the tank",
    sizeFactor: 0.96,
    accent: "#f472b6",
  },
  {
    id: "treasure-chest",
    name: "Treasure Chest",
    category: "big",
    motion: "chest",
    image: "/images/class-aquarium/treasure-chest.png",
    tagline: "Sunken golden chest that releases bubble streams",
    sizeFactor: 1.05,
    accent: "#f59e0b",
  },
] as const

export const AQUARIUM_ITEMS_BY_ID: ReadonlyMap<string, AquariumCatalogItem> =
  new Map(AQUARIUM_CATALOG.map((item) => [item.id, item]))

export const AQUARIUM_ITEMS_BY_CATEGORY: Readonly<
  Record<AquariumItemCategory, readonly AquariumCatalogItem[]>
> = {
  decor: AQUARIUM_CATALOG.filter((item) => item.category === "decor"),
  small: AQUARIUM_CATALOG.filter((item) => item.category === "small"),
  big: AQUARIUM_CATALOG.filter((item) => item.category === "big"),
}

export const getAquariumItem = (id: string): AquariumCatalogItem | undefined =>
  AQUARIUM_ITEMS_BY_ID.get(id)

export const isAquariumItemId = (id: string): id is AquariumItemId =>
  AQUARIUM_ITEMS_BY_ID.has(id)

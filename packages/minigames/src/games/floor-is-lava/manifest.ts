import type { MinigameManifest } from "@razzia/common/types/game"

export const floorIsLavaManifest: MinigameManifest = {
  id: "floor-is-lava",
  name: "Floor Is Lava",
  description:
    "Race across crumbling volcanic arenas and survive three escalating rounds!",
  icon: "",
  kind: "intermission",
  supportsVersus: true,
  supportsPractice: false,
  minPlayers: 1,
  defaultDurationSec: 95,
  devOnly: false,
}

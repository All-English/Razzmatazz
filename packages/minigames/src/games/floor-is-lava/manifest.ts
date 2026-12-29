import type { MinigameManifest } from "@razzia/common/types/game"

export const floorIsLavaManifest: MinigameManifest = {
  id: "floor-is-lava",
  name: "Floor Is Lava",
  description:
    "Dodge melting volcanic tiles across escalating rounds and collect gems!",
  icon: "",
  kind: "persistent",
  supportsVersus: true,
  supportsPractice: false,
  minPlayers: 1,
  defaultDurationSec: 52,
  settings: [
    {
      id: "difficulty",
      label: "Difficulty",
      description:
        "Adjusts tile warning time, lava coverage, and edge forgiveness.",
      type: "select",
      options: [
        { value: "easy", label: "Easy" },
        { value: "normal", label: "Normal" },
        { value: "hard", label: "Hard" },
      ],
      defaultValue: "normal",
    },
  ],
  tutorial: [
    {
      text: "Drag anywhere on your screen to run across the stone tiles.",
      image: "/images/floor-is-lava/tutorial-1.webp",
    },
    {
      text: "Move off shaking orange tiles before they crack and shrink!",
      image: "/images/floor-is-lava/tutorial-2.webp",
    },
    {
      text: "Stay on safe stone tiles when the floor melts into glowing lava!",
      image: "/images/floor-is-lava/tutorial-3.webp",
    },
    {
      text: "Grab Ruby (+1) and Gold (+2) gems as each new arena heats up!",
      image: "/images/floor-is-lava/tutorial-4.webp",
    },
  ],
  devOnly: false,
}

import type { MinigameManifest } from "@razzia/common/types/game"

export const classAquariumManifest: MinigameManifest = {
  id: "class-aquarium",
  name: "Class Aquarium",
  description:
    "Fill a shared 3D-style class aquarium together as you practice — unlock plants, fish, and big ocean creatures!",
  icon: "",
  kind: "persistent",
  supportsVersus: false,
  supportsPractice: true,
  minPlayers: 1,
  devOnly: false,
  settings: [
    {
      id: "pickEvery",
      label: "Unlock Pace",
      description:
        "How many correct answers before a student picks a plant or fish.",
      type: "select",
      options: [
        { value: "2", label: "Every 2 right" },
        { value: "3", label: "Every 3 right" },
        { value: "5", label: "Every 5 right" },
      ],
      defaultValue: "3",
    },
    {
      id: "fillPace",
      label: "Water Fill Pace",
      description: "How fast the tank fills to 100% across the class.",
      type: "select",
      options: [
        { value: "fast", label: "Fast (0.7x)" },
        { value: "normal", label: "Normal (1.0x)" },
        { value: "relaxed", label: "Relaxed (1.4x)" },
      ],
      defaultValue: "normal",
    },
    {
      id: "sharkPatrol",
      label: "Friendly Shark Patrol",
      description:
        "A playful cartoon shark keeps crowded tanks tidy by gulping the oldest fish.",
      type: "boolean",
      defaultValue: true,
    },
  ],
  sandboxActions: [
    {
      id: "trigger-shark-patrol",
      label: "Trigger Shark Patrol",
    },
  ],
}

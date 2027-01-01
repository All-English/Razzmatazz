import type { MinigameManifest } from "@razzia/common/types/game"

export const microMazeRelayManifest: MinigameManifest = {
  id: "micro-maze-relay",
  name: "Micro-Maze Relay",
  description:
    "Race through a sunlit hedge garden labyrinth, unlock shortcut gates, and reach the Winner's Courtyard first.",
  icon: "",
  kind: "intermission",
  supportsVersus: true,
  supportsPractice: false,
  partyMixEligible: true,
  minPlayers: 1,
  defaultDurationSec: 55,
  settings: [
    {
      id: "stages",
      label: "Stages",
      type: "select",
      options: [
        { value: "3", label: "3 Stages" },
        { value: "5", label: "5 Stages" },
        { value: "7", label: "7 Stages" },
      ],
      defaultValue: "5",
    },
    {
      id: "difficulty",
      label: "Difficulty",
      type: "select",
      options: [
        { value: "easy", label: "Easy" },
        { value: "normal", label: "Normal" },
        { value: "hard", label: "Hard" },
      ],
      defaultValue: "normal",
    },
    {
      id: "duration",
      label: "Duration",
      type: "select",
      options: [
        { value: "45", label: "Quick 45s" },
        { value: "55", label: "Standard 55s" },
        { value: "65", label: "Extended 65s" },
      ],
      defaultValue: "55",
    },
    {
      id: "finishMode",
      label: "Finish Mode",
      type: "select",
      options: [
        { value: "full-clock", label: "Full Clock" },
        { value: "final-sprint", label: "Final Sprint (12s after 1st)" },
      ],
      defaultValue: "final-sprint",
    },
  ],
  sandboxActions: [
    { id: "toggle-bot-autopilot", label: "Toggle Bot Auto-Run" },
  ],
  tutorial: [
    {
      text: "Drag anywhere or use arrow keys to race through each sunlit hedge maze.",
      image: "/images/micro-maze-relay/tutorial-1.webp",
    },
    {
      text: "Grab Golden Keys for Shortcut Gates and step on Speed Pads for a burst.",
      image: "/images/micro-maze-relay/tutorial-2.webp",
    },
    {
      text: "Clear every stage to reach the Winner's Courtyard first and claim relay awards.",
      image: "/images/micro-maze-relay/tutorial-3.webp",
    },
  ],
  devOnly: false,
}

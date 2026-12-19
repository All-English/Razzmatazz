import type { MinigameManifest } from "@razzia/common/types/game"

export const templateManifest: MinigameManifest = {
  id: "_template",
  name: "Tap Relay",
  description:
    "Reference persistent team minigame for testing the SDK and sandbox.",
  icon: "🎯",
  kind: "persistent",
  supportsVersus: true,
  supportsPractice: true,
  minPlayers: 1,
  defaultDurationSec: 15,
  devOnly: true,
}

import type { MinigameManifest } from "@razzia/common/types/game"

// Include intermission games in Party Mix by default and exclude persistent ones unless overridden
export function isPartyMixEligible(
  manifest: MinigameManifest,
  playerCount?: number,
): boolean {
  if (!manifest.supportsVersus) {
    return false
  }

  const eligible = manifest.partyMixEligible ?? manifest.kind === "intermission"

  if (!eligible) {
    return false
  }

  if (
    typeof playerCount === "number" &&
    typeof manifest.minPlayers === "number" &&
    playerCount < manifest.minPlayers
  ) {
    return false
  }

  return true
}

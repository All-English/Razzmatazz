import type { MinigameManifest } from "@razzia/common/types/game"
import { templateClientPlugin } from "./games/_template/client"
import { classAquariumClientPlugin } from "./games/class-aquarium/client"
import { floorIsLavaClientPlugin } from "./games/floor-is-lava/client"
import { isPartyMixEligible } from "./sdk/party-mix"
import { resolveMinigameSettings } from "./sdk/settings"
import type { MinigameClientPlugin } from "./sdk/client-types"

const CLIENT_PLUGINS: MinigameClientPlugin[] = [
  templateClientPlugin,
  floorIsLavaClientPlugin,
  classAquariumClientPlugin,
]

const CLIENT_PLUGIN_MAP = new Map<string, MinigameClientPlugin>(
  CLIENT_PLUGINS.map((plugin) => [plugin.manifest.id, plugin]),
)

export function getClientMinigame(
  id: string,
): MinigameClientPlugin | undefined {
  return CLIENT_PLUGIN_MAP.get(id)
}

export { isPartyMixEligible, resolveMinigameSettings }

export function listClientMinigameManifests(
  includeDevOnly = false,
): MinigameManifest[] {
  return CLIENT_PLUGINS.map((plugin) => plugin.manifest).filter(
    (manifest) => includeDevOnly || !manifest.devOnly,
  )
}

import type { MinigameManifest } from "@razzia/common/types/game"
import { templateServerPlugin } from "./games/_template/server"
import { classAquariumServerPlugin } from "./games/class-aquarium/server"
import { floorIsLavaServerPlugin } from "./games/floor-is-lava/server"
import { microMazeRelayServerPlugin } from "./games/micro-maze-relay/server"
import { isPartyMixEligible } from "./sdk/party-mix"
import { resolveMinigameSettings } from "./sdk/settings"
import type { MinigameServerContext, MinigameServerPlugin } from "./sdk/types"

const eraseServerPlugin = <TSession>(
  plugin: MinigameServerPlugin<TSession>,
): MinigameServerPlugin<unknown> => ({
  manifest: plugin.manifest,
  createSessionState: () => plugin.createSessionState(),
  onRoundStart: (ctx) =>
    plugin.onRoundStart(ctx as MinigameServerContext<TSession>),
  onRoundEnd: plugin.onRoundEnd
    ? (ctx) => plugin.onRoundEnd?.(ctx as MinigameServerContext<TSession>)
    : undefined,
  onPlayerAction: plugin.onPlayerAction
    ? (ctx, player, action) =>
        plugin.onPlayerAction?.(
          ctx as MinigameServerContext<TSession>,
          player,
          action,
        )
    : undefined,
  onHostAction: plugin.onHostAction
    ? (ctx, action) =>
        plugin.onHostAction?.(ctx as MinigameServerContext<TSession>, action)
    : undefined,
  onPlayerJoin: plugin.onPlayerJoin
    ? (ctx, player) =>
        plugin.onPlayerJoin?.(ctx as MinigameServerContext<TSession>, player)
    : undefined,
  onPlayerLeave: plugin.onPlayerLeave
    ? (ctx, player) =>
        plugin.onPlayerLeave?.(ctx as MinigameServerContext<TSession>, player)
    : undefined,
  onPlayerReconnect: plugin.onPlayerReconnect
    ? (ctx, player) =>
        plugin.onPlayerReconnect?.(
          ctx as MinigameServerContext<TSession>,
          player,
        )
    : undefined,
  onHostReconnect: plugin.onHostReconnect
    ? (ctx) => plugin.onHostReconnect?.(ctx as MinigameServerContext<TSession>)
    : undefined,
  onPracticeStart: plugin.onPracticeStart
    ? (ctx) => plugin.onPracticeStart?.(ctx as MinigameServerContext<TSession>)
    : undefined,
  onPracticeAnswer: plugin.onPracticeAnswer
    ? (ctx, event) =>
        plugin.onPracticeAnswer?.(ctx as MinigameServerContext<TSession>, event)
    : undefined,
  getSessionAwards: plugin.getSessionAwards
    ? (sessionState, players) =>
        plugin.getSessionAwards?.(sessionState as TSession, players) ?? []
    : undefined,
})

const SERVER_PLUGINS: Array<MinigameServerPlugin<unknown>> = [
  eraseServerPlugin(templateServerPlugin),
  eraseServerPlugin(floorIsLavaServerPlugin),
  eraseServerPlugin(classAquariumServerPlugin),
  eraseServerPlugin(microMazeRelayServerPlugin),
]

const SERVER_PLUGIN_MAP = new Map<string, MinigameServerPlugin<unknown>>(
  SERVER_PLUGINS.map((plugin) => [plugin.manifest.id, plugin]),
)

export function getServerMinigame(
  id: string,
): MinigameServerPlugin<unknown> | undefined {
  return SERVER_PLUGIN_MAP.get(id)
}

export function listMinigameManifests(
  includeDevOnly = false,
): MinigameManifest[] {
  return SERVER_PLUGINS.map((plugin) => plugin.manifest).filter(
    (manifest) => includeDevOnly || !manifest.devOnly,
  )
}

export { isPartyMixEligible, resolveMinigameSettings }

export function getVersusMinigameIds(includeDevOnly = false): string[] {
  return listMinigameManifests(includeDevOnly)
    .filter((manifest) => manifest.supportsVersus)
    .map((manifest) => manifest.id)
}

export function getPartyMixMinigameIds(
  includeDevOnly = false,
  playerCount?: number,
): string[] {
  return listMinigameManifests(includeDevOnly)
    .filter((manifest) => isPartyMixEligible(manifest, playerCount))
    .map((manifest) => manifest.id)
}

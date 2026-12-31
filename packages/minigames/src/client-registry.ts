import type { MinigameManifest } from "@razzia/common/types/game"
import { createElement, lazy, Suspense, type ComponentType } from "react"
import { templateManifest } from "./games/_template/manifest"
import { classAquariumManifest } from "./games/class-aquarium/manifest"
import { floorIsLavaManifest } from "./games/floor-is-lava/manifest"
import { microMazeRelayManifest } from "./games/micro-maze-relay/manifest"
import type {
  MinigameClientPlugin,
  MinigameHostViewProps,
  MinigamePlayerViewProps,
  MinigamePracticeHostViewProps,
} from "./sdk/client-types"
import { isPartyMixEligible } from "./sdk/party-mix"
import { resolveMinigameSettings } from "./sdk/settings"

type MinigameViewKey =
  "HostView" | "PlayerView" | "PracticeHostView" | "PracticePlayerView"

interface ClientPluginEntry {
  manifest: MinigameManifest
  load: () => Promise<MinigameClientPlugin>
  hasPracticeHostView?: boolean
  hasPracticePlayerView?: boolean
}

interface ImportMetaWithEnv {
  env?: { DEV?: boolean }
}

interface GlobalWithProcess {
  process?: { env?: { NODE_ENV?: string } }
}

const CLIENT_PLUGIN_ENTRIES: ClientPluginEntry[] = [
  {
    manifest: floorIsLavaManifest,
    load: () =>
      import("./games/floor-is-lava/client").then(
        (m) => m.floorIsLavaClientPlugin,
      ),
  },
  {
    manifest: classAquariumManifest,
    load: () =>
      import("./games/class-aquarium/client").then(
        (m) => m.classAquariumClientPlugin,
      ),
    hasPracticeHostView: true,
    hasPracticePlayerView: true,
  },
  {
    manifest: microMazeRelayManifest,
    load: () =>
      import("./games/micro-maze-relay/client").then(
        (m) => m.microMazeRelayClientPlugin,
      ),
  },
]

if (
  (import.meta as unknown as ImportMetaWithEnv).env
    ? (import.meta as unknown as { env: { DEV?: boolean } }).env.DEV
    : (globalThis as unknown as GlobalWithProcess).process?.env?.NODE_ENV !==
      "production"
) {
  CLIENT_PLUGIN_ENTRIES.unshift({
    manifest: templateManifest,
    load: () =>
      import("./games/_template/client").then((m) => m.templateClientPlugin),
    hasPracticeHostView: true,
  })
}

const CLIENT_ENTRY_MAP = new Map<string, ClientPluginEntry>(
  CLIENT_PLUGIN_ENTRIES.map((entry) => [entry.manifest.id, entry]),
)

const loadedPluginPromises = new Map<string, Promise<MinigameClientPlugin>>()
const lazyPluginCache = new Map<string, MinigameClientPlugin>()

const MinigameLoadingFallback = ({ name }: { name: string }) =>
  createElement(
    "div",
    {
      className:
        "flex h-full min-h-40 w-full flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-white/80",
      role: "status",
      "aria-live": "polite",
    },
    createElement("div", {
      className:
        "size-8 animate-spin rounded-full border-3 border-white/20 border-t-amber-400",
      "aria-hidden": "true",
    }),
    createElement(
      "p",
      { className: "text-sm font-semibold tracking-wide text-white/80" },
      `Loading ${name}…`,
    ),
  )

const loadPluginFromEntry = (
  entry: ClientPluginEntry,
): Promise<MinigameClientPlugin> => {
  const { id } = entry.manifest
  const existing = loadedPluginPromises.get(id)

  if (existing) {
    return existing
  }

  const pending = entry.load().catch((error: unknown) => {
    loadedPluginPromises.delete(id)
    throw error
  })

  loadedPluginPromises.set(id, pending)

  return pending
}

function createLazyView<TProps extends object>(
  entry: ClientPluginEntry,
  viewKey: MinigameViewKey,
  showFallback: boolean,
): ComponentType<TProps> {
  const LazyComponent = lazy(async () => {
    const plugin = await loadPluginFromEntry(entry)
    const View = plugin[viewKey]

    if (!View) {
      throw new Error(
        `Mini-game "${entry.manifest.id}" does not export ${viewKey}`,
      )
    }

    return { default: View as ComponentType<TProps> }
  })

  const fallback = showFallback
    ? createElement(MinigameLoadingFallback, { name: entry.manifest.name })
    : null

  const WrappedView = (props: TProps) =>
    createElement(Suspense, { fallback }, createElement(LazyComponent, props))

  WrappedView.displayName = `LazyMinigame(${entry.manifest.id}:${viewKey})`

  return WrappedView
}

const createLazyClientPlugin = (
  entry: ClientPluginEntry,
): MinigameClientPlugin => ({
  manifest: entry.manifest,
  HostView: createLazyView<MinigameHostViewProps>(entry, "HostView", true),
  PlayerView: createLazyView<MinigamePlayerViewProps>(
    entry,
    "PlayerView",
    true,
  ),
  ...(entry.hasPracticeHostView
    ? {
        PracticeHostView: createLazyView<MinigamePracticeHostViewProps>(
          entry,
          "PracticeHostView",
          true,
        ),
      }
    : {}),
  ...(entry.hasPracticePlayerView
    ? {
        PracticePlayerView: createLazyView<MinigamePlayerViewProps>(
          entry,
          "PracticePlayerView",
          false,
        ),
      }
    : {}),
})

export function getClientMinigameManifest(
  id: string,
): MinigameManifest | undefined {
  return CLIENT_ENTRY_MAP.get(id)?.manifest
}

export function listClientMinigameManifests(
  includeDevOnly = false,
): MinigameManifest[] {
  return CLIENT_PLUGIN_ENTRIES.map((entry) => entry.manifest).filter(
    (manifest) => includeDevOnly || !manifest.devOnly,
  )
}

export function loadClientMinigame(
  id: string,
): Promise<MinigameClientPlugin | undefined> {
  const entry = CLIENT_ENTRY_MAP.get(id)

  if (!entry) {
    return Promise.resolve(undefined)
  }

  return loadPluginFromEntry(entry)
}

export function preloadClientMinigame(id: string): Promise<void> {
  return loadClientMinigame(id).then(
    () => undefined,
    () => undefined,
  )
}

export function getClientMinigame(
  id: string,
): MinigameClientPlugin | undefined {
  const cached = lazyPluginCache.get(id)

  if (cached) {
    return cached
  }

  const entry = CLIENT_ENTRY_MAP.get(id)

  if (!entry) {
    return undefined
  }

  const plugin = createLazyClientPlugin(entry)

  lazyPluginCache.set(id, plugin)

  return plugin
}

export { isPartyMixEligible, resolveMinigameSettings }

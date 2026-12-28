import type {
  MinigameManifest,
  MinigamePlayer,
} from "@razzia/common/types/game"
import type { ComponentType } from "react"

export type MinigameEventHandler = (payload: unknown) => void

export interface MinigameBaseViewProps {
  players: MinigamePlayer[]
  roundNumber: number
  timeLeft: number | null
  sendAction: (type: string, payload?: unknown) => void
  onEvent: (event: string, handler: MinigameEventHandler) => () => void
}

export type MinigameHostViewProps = MinigameBaseViewProps

export interface MinigamePlayerViewProps extends MinigameBaseViewProps {
  me: MinigamePlayer
}

export type MinigamePracticeHostViewProps = MinigameBaseViewProps

export interface MinigameClientPlugin {
  manifest: MinigameManifest
  HostView: ComponentType<MinigameHostViewProps>
  PlayerView: ComponentType<MinigamePlayerViewProps>
  PracticeHostView?: ComponentType<MinigamePracticeHostViewProps>
  PracticePlayerView?: ComponentType<MinigamePlayerViewProps>
}

export {
  drawAvatar,
  preloadAvatarAssets,
  type AvatarOutfit,
  type DrawAvatarOptions,
} from "./avatar-canvas"

export {
  useVirtualThumbstick,
  VirtualThumbstickOverlay,
  type DpadArmHighlights,
  type ThumbstickAxis,
  type ThumbstickVector,
  type ThumbstickVisual,
  type UseVirtualThumbstickOptions,
  type VirtualThumbstickOverlayProps,
} from "./thumbstick"

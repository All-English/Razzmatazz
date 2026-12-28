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

export type { AvatarTorsoStyle, CustomOutfitColors } from "@razzia/common/avatars"

export {
  drawAvatar,
  preloadAvatarAssets,
  type AvatarOutfit,
  type DrawAvatarOptions,
  type DrawAvatarOutfit,
} from "./avatar-canvas"

export {
  drawFlowingCape,
  resolveSharedOutfit,
  SHARED_OUTFITS,
  type AvatarHandTransform,
  type AvatarOutfitDrawContext,
  type AvatarTorsoRect,
  type CustomAvatarOutfit,
  type CustomOutfitRenderHooks,
  type SharedOutfitId,
} from "./outfits"

export {
  createThrottledFrameScheduler,
  DEFAULT_HUD_FRAME_INTERVAL_MS,
  useThrottledFrame,
  type ThrottledFrameScheduler,
  type ThrottledFrameSchedulerOptions,
  type UseThrottledFrameOptions,
} from "./throttled-frame"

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

export {
  BUILTIN_ACCESSORIES,
  BUILTIN_AVATARS,
  DEFAULT_ACCESSORY_ID,
  DEFAULT_AVATAR_ANCHORS,
  DEFAULT_AVATAR_ID,
  getAccessoryById,
  getAvatarById,
  isValidAccessoryId,
  isValidAvatarId,
  pickRandomAccessoryId,
  pickRandomAvatarId,
  type AccessoryAnchor,
  type AccessoryDefinition,
  type AvatarAnchorPoint,
  type AvatarAnchors,
  type AvatarCategory,
  type AvatarDefinition,
  type AvatarPose,
} from "./catalog"

export {
  ACCESSORY_SVG_PAD,
  getAccessoryDataUrl,
  getAccessoryPlacement,
  getAccessorySvgInner,
  type AccessoryPlacement,
} from "./accessory-svg"

export {
  getAvatarOutfitPalette,
  getFrontArmsSvg,
  getFrontBodyUnderlaySvg,
  getPeekHandsSvg,
  getPeekShouldersSvg,
  type AvatarBodyMode,
  type AvatarOutfit,
  type AvatarTorsoStyle,
  type CustomOutfitColors,
  type FrontArmsSvgParts,
  type ResolvedOutfitPalette,
} from "./body-svg"

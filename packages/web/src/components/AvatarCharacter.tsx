import {
  type AvatarBodyMode,
  type AvatarOutfit,
  type AvatarPose,
  getAccessorySvgInner,
  getAvatarById,
  getAvatarOutfitPalette,
  getFrontArmsSvg,
  getFrontBodyUnderlaySvg,
  getPeekHandsSvg,
  getPeekShouldersSvg,
} from "@razzia/common/avatars"
import clsx from "clsx"
import { useMemo } from "react"

export interface AvatarCharacterProps {
  avatar?: string
  accessory?: string
  size?: number
  pose?: AvatarPose
  bodyMode?: AvatarBodyMode
  outfit?: AvatarOutfit
  outfitColor?: string
  animated?: boolean
  className?: string
  alt?: string
}

export interface AvatarPeekHandsProps {
  avatar?: string
  outfit?: AvatarOutfit
  outfitColor?: string
  className?: string
}

const BODY_ANIM_CLASSES: Record<AvatarPose, string> = {
  idle: "avatar-pose-idle",
  run: "avatar-pose-run",
  jump: "avatar-pose-jump",
  duck: "avatar-pose-duck",
  stumble: "avatar-pose-stumble",
  celebrate: "avatar-pose-celebrate",
}

const FULL_BODY_ANIM_CLASSES: Record<AvatarPose, string> = {
  idle: "avatar-body-idle",
  run: "avatar-pose-run",
  jump: "avatar-pose-jump",
  duck: "avatar-pose-duck",
  stumble: "avatar-pose-stumble",
  celebrate: "avatar-body-celebrate",
}

export const AvatarPeekHands = ({
  avatar,
  outfit = "casual",
  outfitColor,
  className,
}: AvatarPeekHandsProps) => {
  const palette = useMemo(
    () =>
      getAvatarOutfitPalette({
        avatarId: avatar,
        outfit,
        outfitColor,
      }),
    [avatar, outfit, outfitColor],
  )
  const handsSvg = useMemo(() => getPeekHandsSvg({ palette }), [palette])

  return (
    <svg
      viewBox="0 0 160 40"
      className={clsx("pointer-events-none select-none", className)}
      aria-hidden="true"
      // Safe static internal SVG catalog markup (never user-supplied HTML)
      dangerouslySetInnerHTML={{ __html: handsSvg }}
    />
  )
}

export const AvatarCharacter = ({
  avatar,
  accessory,
  size = 56,
  pose = "idle",
  bodyMode = "none",
  outfit = "casual",
  outfitColor,
  animated = true,
  className,
  alt,
}: AvatarCharacterProps) => {
  const def = getAvatarById(avatar)
  const accessorySvg = useMemo(
    () => getAccessorySvgInner(accessory, def.id),
    [accessory, def.id],
  )
  const palette = useMemo(
    () =>
      bodyMode === "none"
        ? null
        : getAvatarOutfitPalette({
            avatarId: def.id,
            outfit,
            outfitColor,
          }),
    [bodyMode, def.id, outfit, outfitColor],
  )

  const bodyAssets = useMemo(() => {
    if (!palette) {
      return null
    }

    if (bodyMode === "full") {
      return {
        underlay: getFrontBodyUnderlaySvg({ palette, outfit, pose }),
        arms: getFrontArmsSvg({ palette, outfit, pose }),
      }
    }

    if (bodyMode === "peek") {
      return {
        shoulders: getPeekShouldersSvg({ palette, outfit }),
      }
    }

    return null
  }, [bodyMode, outfit, palette, pose])

  if (bodyMode === "full" && bodyAssets?.underlay) {
    const fullAnimClass = animated ? FULL_BODY_ANIM_CLASSES[pose] : ""
    let leftArmClass = ""
    let rightArmClass = ""

    if (animated) {
      if (pose === "celebrate") {
        leftArmClass = "avatar-arm-wave-left"
        rightArmClass = "avatar-arm-wave-right"
      } else {
        leftArmClass = "avatar-arm-sway-left"
        rightArmClass = "avatar-arm-sway-right"
      }
    }

    return (
      <div
        className={clsx(
          "relative inline-flex shrink-0 items-center justify-center select-none",
          className,
        )}
        style={{ width: size, height: size }}
      >
        <div
          className={clsx("relative h-full w-[83.333%]", fullAnimClass)}
        >
          {/* Left & right raglan arms tucked smoothly behind torso shoulders */}
          <svg
            viewBox="0 0 160 192"
            className={clsx(
              "pointer-events-none absolute inset-0 h-full w-full overflow-visible",
              leftArmClass,
            )}
            aria-hidden="true"
            // Safe static internal SVG catalog markup (never user-supplied HTML)
            dangerouslySetInnerHTML={{ __html: bodyAssets.arms.leftArmSvg }}
          />
          <svg
            viewBox="0 0 160 192"
            className={clsx(
              "pointer-events-none absolute inset-0 h-full w-full overflow-visible",
              rightArmClass,
            )}
            aria-hidden="true"
            // Safe static internal SVG catalog markup (never user-supplied HTML)
            dangerouslySetInnerHTML={{ __html: bodyAssets.arms.rightArmSvg }}
          />

          {/* Ground shadow, neck connector, legs, sneakers & raglan torso */}
          <svg
            viewBox="0 0 160 192"
            className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
            aria-hidden="true"
            // Safe static internal SVG catalog markup (never user-supplied HTML)
            dangerouslySetInnerHTML={{ __html: bodyAssets.underlay }}
          />

          {/* Head PNG + accessory nestled snugly onto collar */}
          <div className="pointer-events-none absolute top-[10%] left-[17.5%] h-[54.167%] w-[65%]">
            <img
              src={def.imageUrl}
              alt={alt ?? def.name}
              draggable={false}
              className="pointer-events-none absolute inset-0 h-full w-full object-contain"
            />
            {accessorySvg && (
              <svg
                viewBox="0 0 128 128"
                className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
                aria-hidden="true"
                // Safe static internal SVG catalog markup (never user-supplied HTML)
                dangerouslySetInnerHTML={{ __html: accessorySvg }}
              />
            )}
          </div>
        </div>
      </div>
    )
  }

  if (bodyMode === "peek" && bodyAssets?.shoulders) {
    const peekHeight = Math.round(size * 0.75)

    return (
      <div
        className={clsx(
          "relative inline-flex shrink-0 items-center justify-center select-none",
          className,
        )}
        style={{ width: size, height: peekHeight }}
      >
        <svg
          viewBox="0 0 160 120"
          className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
          aria-hidden="true"
          // Safe static internal SVG catalog markup (never user-supplied HTML)
          dangerouslySetInnerHTML={{ __html: bodyAssets.shoulders }}
        />

        <div className="pointer-events-none absolute top-[5%] left-[17.5%] h-[86.667%] w-[65%]">
          <img
            src={def.imageUrl}
            alt={alt ?? def.name}
            draggable={false}
            className="pointer-events-none absolute inset-0 h-full w-full object-contain"
          />
          {accessorySvg && (
            <svg
              viewBox="0 0 128 128"
              className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
              aria-hidden="true"
              // Safe static internal SVG catalog markup (never user-supplied HTML)
              dangerouslySetInnerHTML={{ __html: accessorySvg }}
            />
          )}
        </div>
      </div>
    )
  }

  const bodyAnimClass = animated ? BODY_ANIM_CLASSES[pose] : ""

  return (
    <div
      className={clsx(
        "relative inline-flex shrink-0 items-center justify-center select-none",
        className,
      )}
      style={{ width: size, height: size }}
    >
      <div className={clsx("relative h-full w-full", bodyAnimClass)}>
        {/* Character Head PNG */}
        <img
          src={def.imageUrl}
          alt={alt ?? def.name}
          draggable={false}
          className="pointer-events-none absolute inset-[6%] h-[88%] w-[88%] object-contain"
        />

        {/* Accessory Overlay SVG (aligned to the exact same head box) */}
        {accessorySvg && (
          <svg
            viewBox="0 0 128 128"
            className="pointer-events-none absolute inset-[6%] h-[88%] w-[88%] overflow-visible"
            aria-hidden="true"
            // Safe static internal SVG catalog markup (never user-supplied HTML)
            dangerouslySetInnerHTML={{ __html: accessorySvg }}
          />
        )}
      </div>
    </div>
  )
}

export default AvatarCharacter

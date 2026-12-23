import {
  type AvatarPose,
  getAccessorySvgInner,
  getAvatarById,
} from "@razzia/common/avatars"
import clsx from "clsx"
import { useMemo } from "react"

export interface AvatarCharacterProps {
  avatar?: string
  accessory?: string
  size?: number
  pose?: AvatarPose
  animated?: boolean
  className?: string
  alt?: string
}

const BODY_ANIM_CLASSES: Record<AvatarPose, string> = {
  idle: "avatar-pose-idle",
  run: "avatar-pose-run",
  jump: "avatar-pose-jump",
  duck: "avatar-pose-duck",
  stumble: "avatar-pose-stumble",
  celebrate: "avatar-pose-celebrate",
}

export const AvatarCharacter = ({
  avatar,
  accessory,
  size = 56,
  pose = "idle",
  animated = true,
  className,
  alt,
}: AvatarCharacterProps) => {
  const def = getAvatarById(avatar)
  const accessorySvg = useMemo(
    () => getAccessorySvgInner(accessory, def.id),
    [accessory, def.id],
  )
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

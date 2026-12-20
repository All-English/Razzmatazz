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
  showLimbs?: boolean
  className?: string
  alt?: string
}

const OUTLINE = "#1E293B"

const BODY_ANIM_CLASSES: Record<AvatarPose, string> = {
  idle: "avatar-pose-idle",
  run: "avatar-pose-run",
  jump: "avatar-pose-jump",
  duck: "avatar-pose-duck",
  stumble: "avatar-pose-stumble",
  celebrate: "avatar-pose-celebrate",
}

const LEFT_ARM_CLASSES: Partial<Record<AvatarPose, string>> = {
  idle: "avatar-arm-left-idle",
  run: "avatar-arm-left-run",
  celebrate: "avatar-arm-left-celebrate",
}

const RIGHT_ARM_CLASSES: Partial<Record<AvatarPose, string>> = {
  idle: "avatar-arm-right-idle",
  run: "avatar-arm-right-run",
  celebrate: "avatar-arm-right-celebrate",
}

export const AvatarCharacter = ({
  avatar,
  accessory,
  size = 56,
  pose = "idle",
  showLimbs = true,
  className,
  alt,
}: AvatarCharacterProps) => {
  const def = getAvatarById(avatar)
  const accessorySvg = useMemo(
    () => getAccessorySvgInner(accessory),
    [accessory],
  )

  const bodyAnimClass = showLimbs ? BODY_ANIM_CLASSES[pose] : ""
  const leftArmClass = showLimbs ? (LEFT_ARM_CLASSES[pose] ?? "") : ""
  const rightArmClass = showLimbs ? (RIGHT_ARM_CLASSES[pose] ?? "") : ""
  const leftLegClass = showLimbs && pose === "run" ? "avatar-leg-left-run" : ""
  const rightLegClass =
    showLimbs && pose === "run" ? "avatar-leg-right-run" : ""

  return (
    <div
      className={clsx(
        "relative inline-flex shrink-0 items-center justify-center select-none",
        className,
      )}
      style={{ width: size, height: size }}
    >
      <div className={clsx("relative h-full w-full", bodyAnimClass)}>
        {showLimbs && (
          <svg
            viewBox="0 0 128 128"
            className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
            aria-hidden="true"
          >
            {/* Left leg */}
            <g className={leftLegClass} style={{ transformOrigin: "49px 92px" }}>
              <line
                x1="49"
                y1="92"
                x2="45"
                y2="117"
                stroke={OUTLINE}
                strokeWidth="12"
                strokeLinecap="round"
              />
              <line
                x1="49"
                y1="92"
                x2="45"
                y2="117"
                stroke={def.bodyColor}
                strokeWidth="6.5"
                strokeLinecap="round"
              />
              <circle
                cx="45"
                cy="118"
                r="5.5"
                fill={def.accentColor}
                stroke={OUTLINE}
                strokeWidth="2.8"
              />
            </g>

            {/* Right leg */}
            <g
              className={rightLegClass}
              style={{ transformOrigin: "79px 92px" }}
            >
              <line
                x1="79"
                y1="92"
                x2="83"
                y2="117"
                stroke={OUTLINE}
                strokeWidth="12"
                strokeLinecap="round"
              />
              <line
                x1="79"
                y1="92"
                x2="83"
                y2="117"
                stroke={def.bodyColor}
                strokeWidth="6.5"
                strokeLinecap="round"
              />
              <circle
                cx="83"
                cy="118"
                r="5.5"
                fill={def.accentColor}
                stroke={OUTLINE}
                strokeWidth="2.8"
              />
            </g>

            {/* Left arm */}
            <g
              className={leftArmClass}
              style={{ transformOrigin: "28px 70px" }}
            >
              <line
                x1="28"
                y1="70"
                x2="12"
                y2={pose === "celebrate" || pose === "jump" ? "44" : "86"}
                stroke={OUTLINE}
                strokeWidth="12"
                strokeLinecap="round"
              />
              <line
                x1="28"
                y1="70"
                x2="12"
                y2={pose === "celebrate" || pose === "jump" ? "44" : "86"}
                stroke={def.bodyColor}
                strokeWidth="6.5"
                strokeLinecap="round"
              />
              <circle
                cx="12"
                cy={pose === "celebrate" || pose === "jump" ? "44" : "86"}
                r="5.5"
                fill={def.accentColor}
                stroke={OUTLINE}
                strokeWidth="2.8"
              />
            </g>

            {/* Right arm */}
            <g
              className={rightArmClass}
              style={{ transformOrigin: "100px 70px" }}
            >
              <line
                x1="100"
                y1="70"
                x2="116"
                y2={pose === "celebrate" || pose === "jump" ? "44" : "86"}
                stroke={OUTLINE}
                strokeWidth="12"
                strokeLinecap="round"
              />
              <line
                x1="100"
                y1="70"
                x2="116"
                y2={pose === "celebrate" || pose === "jump" ? "44" : "86"}
                stroke={def.bodyColor}
                strokeWidth="6.5"
                strokeLinecap="round"
              />
              <circle
                cx="116"
                cy={pose === "celebrate" || pose === "jump" ? "44" : "86"}
                r="5.5"
                fill={def.accentColor}
                stroke={OUTLINE}
                strokeWidth="2.8"
              />
            </g>
          </svg>
        )}

        {/* Character Head PNG */}
        <img
          src={def.imageUrl}
          alt={alt ?? def.name}
          draggable={false}
          className={clsx(
            "pointer-events-none absolute object-contain",
            showLimbs
              ? "top-[10%] left-[14%] h-[72%] w-[72%]"
              : "inset-[4%] h-[92%] w-[92%]",
          )}
        />

        {/* Accessory Overlay SVG (aligned to the exact same head box) */}
        {accessorySvg && (
          <svg
            viewBox="0 0 128 128"
            className={clsx(
              "pointer-events-none absolute overflow-visible",
              showLimbs
                ? "top-[10%] left-[14%] h-[72%] w-[72%]"
                : "inset-[4%] h-[92%] w-[92%]",
            )}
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

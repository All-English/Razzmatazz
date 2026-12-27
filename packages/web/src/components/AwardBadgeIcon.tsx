import clsx from "clsx"

interface AwardBadgeIconProps {
  icon?: string
  className?: string
  imgClassName?: string
}

const AwardBadgeIcon = ({
  icon,
  className,
  imgClassName,
}: AwardBadgeIconProps) => {
  if (!icon) {
    return null
  }

  if (icon.startsWith("/") && !icon.startsWith("//")) {
    return (
      <img
        src={icon}
        alt=""
        aria-hidden="true"
        className={clsx("object-contain", imgClassName ?? className)}
      />
    )
  }

  return (
    <span aria-hidden="true" className={className}>
      {icon}
    </span>
  )
}

export default AwardBadgeIcon

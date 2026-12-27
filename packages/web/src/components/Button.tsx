import clsx from "clsx"
import type { ButtonHTMLAttributes, PropsWithChildren } from "react"
import { twMerge } from "tailwind-merge"

type Size = "sm" | "md" | "lg"

type Props = ButtonHTMLAttributes<HTMLButtonElement> &
  PropsWithChildren & {
    size?: Size
    classNameContent?: string
  }

const sizeClasses: Record<Size, string> = {
  sm: "px-3 py-1 text-sm",
  md: "p-2 text-lg",
  lg: "px-5 py-3 text-xl",
}

const Button = ({
  children,
  className,
  classNameContent,
  size = "md",
  type = "button",
  ...otherProps
}: Props) => (
  <button
    type={type}
    className={twMerge(
      clsx(
        "bg-primary focus-visible:ring-primary rounded-lg font-semibold text-slate-950 hover:brightness-[1.05] focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none active:brightness-[0.95] disabled:pointer-events-none disabled:opacity-50",
        sizeClasses[size],
        className,
      ),
    )}
    {...otherProps}
  >
    <div
      className={twMerge(
        clsx("flex items-center justify-center gap-2", classNameContent),
      )}
    >
      {children}
    </div>
  </button>
)

export default Button

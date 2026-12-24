import clsx from "clsx"
import { Check, X } from "lucide-react"
import type { ButtonHTMLAttributes, PropsWithChildren } from "react"

type Props = PropsWithChildren &
  ButtonHTMLAttributes<HTMLButtonElement> & {
    label: string
    correct?: boolean
    selected?: boolean
    large?: boolean
  }

const AnswerButton = ({
  className,
  label,
  children,
  correct,
  selected,
  large = false,
  type = "button",
  ...otherProps
}: Props) => {
  const CorrectIcon = correct ? Check : X

  return (
    <button
      type={type}
      aria-pressed={selected !== undefined ? selected : undefined}
      className={clsx(
        "relative flex items-center gap-3 rounded-2xl border-b-4 border-black/20 text-left transition-all duration-150",
        large
          ? "min-h-[84px] px-5 py-6 sm:px-6 sm:py-7 md:min-h-[104px] md:px-7 md:py-8"
          : "px-4 py-5 md:py-6",
        selected &&
          correct === undefined &&
          "-translate-y-0.5 scale-[1.02] shadow-2xl ring-4 ring-white ring-offset-2 ring-offset-black/40 brightness-110",
        className,
      )}
      {...otherProps}
    >
      <span
        className={clsx(
          "flex shrink-0 items-center justify-center rounded-md bg-black/25 font-black",
          large
            ? "size-8 text-base sm:size-9 md:size-11 md:text-xl"
            : "size-6 text-sm sm:size-7 md:size-8 md:text-base",
        )}
      >
        {label}
      </span>
      <p
        className={clsx(
          "w-full min-w-0 flex-1 leading-snug font-extrabold break-words drop-shadow-md",
          large
            ? "text-base sm:text-xl md:text-2xl lg:text-3xl"
            : "text-sm md:text-lg",
        )}
      >
        {children}
      </p>
      {correct !== undefined && (
        <span
          className={clsx(
            "flex shrink-0 items-center justify-center rounded-full shadow-md",
            large ? "size-8 md:size-10" : "size-6 md:size-8",
            correct ? "bg-emerald-500 text-white" : "bg-rose-600 text-white",
          )}
          aria-hidden="true"
        >
          <CorrectIcon
            className={clsx(
              "stroke-[3.5]",
              large ? "size-5 md:size-6" : "size-4 md:size-5",
            )}
          />
        </span>
      )}
      {correct === undefined && selected === true && (
        <span
          className={clsx(
            "flex shrink-0 items-center justify-center rounded-full bg-white text-slate-900 shadow-lg",
            large ? "size-7 md:size-8" : "size-6 md:size-7",
          )}
          aria-hidden="true"
        >
          <Check
            className={clsx(
              "stroke-[3.5]",
              large ? "size-4 md:size-5" : "size-3.5 md:size-4",
            )}
          />
        </span>
      )}
      {correct === undefined && selected === false && (
        <span
          className={clsx(
            "shrink-0 rounded-full border-2 border-white/60 bg-black/15",
            large ? "size-7 md:size-8" : "size-6 md:size-7",
          )}
          aria-hidden="true"
        />
      )}
    </button>
  )
}

export default AnswerButton

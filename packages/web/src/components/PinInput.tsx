import clsx from "clsx"
import {
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type KeyboardEvent,
} from "react"
import { useTranslation } from "react-i18next"

interface Props {
  value: string
  onChange: (_value: string) => void
  onEnter?: () => void
  length?: number
  className?: string
}

const toSlots = (raw: string, length: number): string[] => {
  const cleaned = raw.replace(/\D/gu, "").slice(0, length)

  return Array.from({ length }, (_, i) => cleaned[i] ?? "")
}

const PinInput = ({
  value,
  onChange,
  onEnter,
  length = 4,
  className,
}: Props) => {
  const { t } = useTranslation()
  const refs = useRef<Array<HTMLInputElement | null>>([])
  const cleanedProp = value.replace(/\D/gu, "").slice(0, length)
  const [slotsState, setSlotsState] = useState<{
    syncedValue: string
    slots: string[]
  }>(() => ({
    syncedValue: cleanedProp,
    slots: toSlots(cleanedProp, length),
  }))

  const digits =
    slotsState.syncedValue === cleanedProp && slotsState.slots.length === length
      ? slotsState.slots
      : toSlots(cleanedProp, length)

  const focus = (index: number) => {
    refs.current[Math.max(0, Math.min(length - 1, index))]?.focus()
  }

  const commitSlots = (nextSlots: string[]) => {
    const nextValue = nextSlots.join("")
    setSlotsState({ syncedValue: nextValue, slots: nextSlots })
    onChange(nextValue)
  }

  const update = (index: number, char: string) => {
    const next = [...digits]
    next[index] = char
    commitSlots(next)
  }

  const handleKeyDown =
    (index: number) => (e: KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Enter" && onEnter) {
        onEnter()

        return
      }

      if (e.ctrlKey || e.metaKey || e.altKey) {
        return
      }

      if (e.key === "Backspace") {
        e.preventDefault()

        if (digits[index]) {
          update(index, "")
        } else if (index > 0) {
          update(index - 1, "")
          focus(index - 1)
        }

        return
      }

      if (e.key === "Delete") {
        e.preventDefault()

        if (digits[index]) {
          update(index, "")
        }

        return
      }

      if (e.key === "ArrowLeft") {
        e.preventDefault()
        focus(index - 1)

        return
      }

      if (e.key === "ArrowRight") {
        e.preventDefault()
        focus(index + 1)

        return
      }

      if (e.key >= "0" && e.key <= "9") {
        e.preventDefault()
        update(index, e.key)
        focus(index + 1)
      }
    }

  const handleChange =
    (index: number) => (e: ChangeEvent<HTMLInputElement>) => {
      const rawValue = e.target.value

      // Android IME Backspace often reports key="Unidentified" and clears via onChange("")
      if (rawValue === "") {
        if (digits[index]) {
          update(index, "")
        } else if (index > 0) {
          update(index - 1, "")
          focus(index - 1)
        }

        return
      }

      const numeric = rawValue.replace(/\D/gu, "")

      if (!numeric) {
        return
      }

      if (numeric.length > 1 && !digits[index]) {
        const next = [...digits]
        let cursor = index

        for (const digit of numeric) {
          if (cursor >= length) {
            break
          }

          next[cursor] = digit
          cursor += 1
        }

        commitSlots(next)
        focus(Math.min(cursor, length - 1))

        return
      }

      const char = numeric.slice(-1)
      update(index, char)
      focus(index + 1)
    }

  const handlePaste = (e: ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault()
    const pasted = e.clipboardData
      .getData("text")
      .replace(/\D/gu, "")
      .slice(0, length)
    const nextSlots = toSlots(pasted, length)
    commitSlots(nextSlots)
    focus(pasted.length < length ? pasted.length : length - 1)
  }

  return (
    <div className={clsx("flex gap-2", className)}>
      {digits.map((digit, i) => (
        <input
          key={i}
          ref={(el) => {
            refs.current[i] = el
          }}
          type="text"
          inputMode="numeric"
          autoComplete={i === 0 ? "one-time-code" : "off"}
          aria-label={t("game:pinDigitLabel", {
            defaultValue: "PIN digit {{number}} of {{total}}",
            number: i + 1,
            total: length,
          })}
          maxLength={1}
          value={digit}
          onChange={handleChange(i)}
          onKeyDown={handleKeyDown(i)}
          onPaste={handlePaste}
          onFocus={(e) => e.target.select()}
          onClick={(e) => (e.target as HTMLInputElement).select()}
          className="focus:border-primary w-10 flex-1 rounded-lg border-2 border-gray-300 p-2 text-center text-lg font-semibold outline-none"
        />
      ))}
    </div>
  )
}

export default PinInput

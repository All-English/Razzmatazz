import Input from "@razzia/web/components/Input"
import { useState } from "react"

interface Props {
  value: number
  min?: number
  max?: number
  onChange: (_value: number) => void
}

const ConfigNumberInput = ({ value, min, max, onChange }: Props) => {
  const [draft, setDraft] = useState<string | null>(null)

  const clampAndRound = (num: number) => {
    const rounded = Math.round(num)
    const lowerBounded = min !== undefined ? Math.max(min, rounded) : rounded

    return max !== undefined ? Math.min(max, lowerBounded) : lowerBounded
  }

  const handleChange = (raw: string) => {
    setDraft(raw)

    const trimmed = raw.trim()

    if (trimmed === "") {
      return
    }

    const num = Number(trimmed)

    if (!Number.isFinite(num) || !Number.isInteger(num)) {
      return
    }

    if (
      (min === undefined || num >= min) &&
      (max === undefined || num <= max)
    ) {
      onChange(num)
    }
  }

  const handleBlur = () => {
    if (draft === null) {
      return
    }

    const trimmed = draft.trim()
    const num = Number(trimmed)
    setDraft(null)

    if (trimmed === "" || !Number.isFinite(num)) {
      return
    }

    const finalValue = clampAndRound(num)

    if (finalValue !== value) {
      onChange(finalValue)
    }
  }

  return (
    <Input
      variant="sm"
      type="number"
      min={min}
      max={max}
      value={draft ?? String(value)}
      onChange={(e) => handleChange(e.target.value)}
      onBlur={handleBlur}
      className="w-full"
    />
  )
}

export default ConfigNumberInput

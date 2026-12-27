import type {
  MinigameManifest,
  MinigameSettingsValues,
  MinigameSettingValue,
} from "@razzia/common/types/game"
import { resolveMinigameSettings } from "@razzia/minigames/client-registry"
import clsx from "clsx"
import { SlidersHorizontal } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"

interface MinigameSettingsPanelProps {
  manifest: MinigameManifest
  values: MinigameSettingsValues
  onChange: (_settingId: string, _value: MinigameSettingValue) => void
}

const clampNumber = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value))

interface SettingNumberInputProps {
  value: number
  min: number
  max: number
  step?: number
  defaultValue: number
  onChange: (_value: number) => void
}

const SettingNumberInput = ({
  value,
  min,
  max,
  step,
  defaultValue,
  onChange,
}: SettingNumberInputProps) => {
  const [draft, setDraft] = useState<string | null>(null)
  const displayValue = draft ?? String(value)

  const commit = (raw: string) => {
    const trimmed = raw.trim()
    const parsed = trimmed === "" ? Number.NaN : Number(trimmed)
    const next = Number.isFinite(parsed)
      ? clampNumber(parsed, min, max)
      : defaultValue

    setDraft(null)
    onChange(next)
  }

  return (
    <input
      type="number"
      min={min}
      max={max}
      step={step ?? 1}
      value={displayValue}
      onFocus={() => setDraft(String(value))}
      onChange={(e) => {
        const raw = e.target.value
        setDraft(raw)

        const trimmed = raw.trim()

        if (trimmed !== "") {
          const parsed = Number(trimmed)

          if (Number.isFinite(parsed) && parsed >= min && parsed <= max) {
            onChange(parsed)
          }
        }
      }}
      onBlur={(e) => commit(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          commit(e.currentTarget.value)
        }
      }}
      className="focus:ring-primary w-18 rounded-lg border border-white/20 bg-white/10 p-1 text-center text-white focus:ring-1 focus:outline-none"
    />
  )
}

const MinigameSettingsPanel = ({
  manifest,
  values,
  onChange,
}: MinigameSettingsPanelProps) => {
  const { t } = useTranslation()
  const defs = manifest.settings

  if (!defs || defs.length === 0) {
    return null
  }

  const resolved = resolveMinigameSettings(manifest, values)

  return (
    <div className="animate-in fade-in slide-in-from-top-1 flex flex-col gap-3 rounded-xl border border-white/10 bg-black/25 p-3 duration-200">
      <div className="flex items-center gap-1.5 text-[10px] font-bold tracking-wider text-amber-200/90 uppercase">
        <SlidersHorizontal className="size-3.5 shrink-0" />
        <span className="truncate">
          {t("game:lobby.gameSettingsTitle", {
            defaultValue: "{{name}} Settings",
            name: manifest.name,
          })}
        </span>
      </div>

      <div className="flex flex-col gap-2.5">
        {defs.map((def) => {
          const current = resolved[def.id]

          if (def.type === "select") {
            const currentValue =
              typeof current === "string" ? current : def.defaultValue

            return (
              <div key={def.id} className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-white/90">
                  {def.label}
                </span>
                {def.options.length <= 3 ? (
                  <div
                    className="grid gap-1.5"
                    style={{
                      gridTemplateColumns: `repeat(${Math.max(1, def.options.length)}, minmax(0, 1fr))`,
                    }}
                  >
                    {def.options.map((opt) => {
                      const active = currentValue === opt.value

                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => onChange(def.id, opt.value)}
                          className={clsx(
                            "cursor-pointer truncate rounded-lg px-2 py-1.5 text-[11px] font-bold transition-all",
                            active
                              ? "bg-primary text-white shadow"
                              : "bg-white/10 text-white/75 hover:bg-white/15",
                          )}
                        >
                          {opt.label}
                        </button>
                      )
                    })}
                  </div>
                ) : (
                  <select
                    value={currentValue}
                    onChange={(e) => onChange(def.id, e.target.value)}
                    className="focus:border-primary focus:ring-primary w-full rounded-lg border border-white/20 bg-slate-900/70 px-2.5 py-1.5 text-xs font-semibold text-white focus:ring-1 focus:outline-none"
                  >
                    {def.options.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                )}
                {def.description && (
                  <p className="text-[11px] leading-snug text-white/55">
                    {def.description}
                  </p>
                )}
              </div>
            )
          }

          if (def.type === "boolean") {
            const checked =
              typeof current === "boolean" ? current : def.defaultValue

            return (
              <div key={def.id} className="flex flex-col gap-1">
                <label className="flex cursor-pointer items-center justify-between gap-3 text-xs font-semibold text-white/90 select-none">
                  <span>{def.label}</span>
                  <div className="relative shrink-0">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => onChange(def.id, e.target.checked)}
                      className="peer sr-only"
                    />
                    <div className="peer-checked:bg-primary peer-checked:border-primary h-5 w-9 rounded-full border border-white/20 bg-white/10 transition-all duration-200" />
                    <div className="absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white shadow transition-all duration-200 peer-checked:translate-x-4" />
                  </div>
                </label>
                {def.description && (
                  <p className="text-[11px] leading-snug text-white/55">
                    {def.description}
                  </p>
                )}
              </div>
            )
          }

          const numValue =
            typeof current === "number" ? current : def.defaultValue

          return (
            <div key={def.id} className="flex flex-col gap-1">
              <label className="flex items-center justify-between gap-2 text-xs font-semibold text-white/90">
                <span>{def.label}</span>
                <SettingNumberInput
                  value={numValue}
                  min={def.min}
                  max={def.max}
                  step={def.step}
                  defaultValue={def.defaultValue}
                  onChange={(next) => onChange(def.id, next)}
                />
              </label>
              {def.description && (
                <p className="text-[11px] leading-snug text-white/55">
                  {def.description}
                </p>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

export default MinigameSettingsPanel

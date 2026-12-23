import type {
  MinigameManifest,
  MinigameSettingsValues,
} from "@razzia/common/types/game"

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value))

export const resolveMinigameSettings = (
  manifest: MinigameManifest,
  raw?: MinigameSettingsValues,
): MinigameSettingsValues => {
  const resolved: MinigameSettingsValues = {}
  const defs = manifest.settings

  if (!defs || defs.length === 0) {
    return resolved
  }

  for (const def of defs) {
    const incoming = raw && Object.hasOwn(raw, def.id) ? raw[def.id] : undefined

    if (def.type === "select") {
      const isValid =
        typeof incoming === "string" &&
        def.options.some((opt) => opt.value === incoming)

      resolved[def.id] = isValid ? incoming : def.defaultValue
    } else if (def.type === "boolean") {
      resolved[def.id] =
        typeof incoming === "boolean" ? incoming : def.defaultValue
    } else if (
      typeof incoming === "number" &&
      Number.isFinite(incoming)
    ) {
      const clamped = clamp(incoming, def.min, def.max)

      if (def.step !== undefined && def.step > 0) {
        const snapped =
          def.min + Math.round((clamped - def.min) / def.step) * def.step

        resolved[def.id] = clamp(snapped, def.min, def.max)
      } else {
        resolved[def.id] = clamped
      }
    } else {
      resolved[def.id] = def.defaultValue
    }
  }

  return resolved
}

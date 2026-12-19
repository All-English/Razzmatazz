const TEAM_PALETTES = [
  "border-amber-400/40 bg-amber-500/20 text-amber-200",
  "border-teal-400/40 bg-teal-500/20 text-teal-200",
  "border-sky-400/40 bg-sky-500/20 text-sky-200",
  "border-fuchsia-400/40 bg-fuchsia-500/20 text-fuchsia-200",
  "border-rose-400/40 bg-rose-500/20 text-rose-200",
  "border-lime-400/40 bg-lime-500/20 text-lime-200",
] as const

export const getTeamBadgeClass = (teamId: string): string => {
  const lower = teamId.toLowerCase()

  if (
    lower.includes("amber") ||
    lower.includes("gold") ||
    lower.includes("yellow")
  ) {
    return TEAM_PALETTES[0]
  }

  if (
    lower.includes("teal") ||
    lower.includes("cyan") ||
    lower.includes("blue")
  ) {
    return TEAM_PALETTES[1]
  }

  let hash = 0

  for (let i = 0; i < teamId.length; i += 1) {
    hash = (hash * 31 + teamId.charCodeAt(i)) % TEAM_PALETTES.length
  }

  return TEAM_PALETTES[Math.abs(hash) % TEAM_PALETTES.length]
}

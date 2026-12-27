import type {
  Player,
  TeamConfig,
  TeamCount,
  TeamId,
  TeamScoringMode,
  TeamStanding,
} from "@razzia/common/types/game"

export const TEAM_IDS: readonly TeamId[] = [
  "red",
  "blue",
  "green",
  "gold",
] as const

export const DEFAULT_TEAM_CONFIG: TeamConfig = {
  enabled: false,
  teamCount: 2,
  assignment: "auto",
  scoring: "average",
}

export interface TeamPreset {
  id: TeamId
  labelKey: string
  defaultLabel: string
  colorHex: string
  bgClass: string
  borderClass: string
  badgeClass: string
  textClass: string
  dotClass: string
}

export const TEAM_PRESETS: Record<TeamId, TeamPreset> = {
  red: {
    id: "red",
    labelKey: "game:teams.red",
    defaultLabel: "Red Team",
    colorHex: "#f43f5e",
    bgClass: "bg-rose-500/20",
    borderClass: "border-rose-400/60",
    badgeClass: "bg-rose-500 text-white",
    textClass: "text-rose-200",
    dotClass: "bg-rose-500",
  },
  blue: {
    id: "blue",
    labelKey: "game:teams.blue",
    defaultLabel: "Blue Team",
    colorHex: "#0ea5e9",
    bgClass: "bg-sky-500/20",
    borderClass: "border-sky-400/60",
    badgeClass: "bg-sky-500 text-white",
    textClass: "text-sky-200",
    dotClass: "bg-sky-500",
  },
  green: {
    id: "green",
    labelKey: "game:teams.green",
    defaultLabel: "Green Team",
    colorHex: "#10b981",
    bgClass: "bg-emerald-500/20",
    borderClass: "border-emerald-400/60",
    badgeClass: "bg-emerald-500 text-white",
    textClass: "text-emerald-200",
    dotClass: "bg-emerald-500",
  },
  gold: {
    id: "gold",
    labelKey: "game:teams.gold",
    defaultLabel: "Gold Team",
    colorHex: "#fbbf24",
    bgClass: "bg-amber-400/20",
    borderClass: "border-amber-300/60",
    badgeClass: "bg-amber-400 text-slate-950",
    textClass: "text-amber-200",
    dotClass: "bg-amber-400",
  },
}

export const isTeamId = (value: unknown): value is TeamId =>
  typeof value === "string" && (TEAM_IDS as readonly string[]).includes(value)

export const getActiveTeamIds = (teamCount: TeamCount): TeamId[] =>
  TEAM_IDS.slice(0, teamCount)

export const pickSmallestTeamId = (
  players: ReadonlyArray<Pick<Player, "teamId" | "connected">>,
  activeTeamIds: readonly TeamId[],
): TeamId => {
  const counts = new Map<TeamId, number>()

  for (const teamId of activeTeamIds) {
    counts.set(teamId, 0)
  }

  const connectedPlayers = players.filter((p) => p.connected)
  const source = connectedPlayers.length > 0 ? connectedPlayers : players

  for (const player of source) {
    if (player.teamId && counts.has(player.teamId)) {
      counts.set(player.teamId, (counts.get(player.teamId) ?? 0) + 1)
    }
  }

  let bestTeamId = activeTeamIds[0] ?? "red"
  let bestCount = counts.get(bestTeamId) ?? 0

  for (let i = 1; i < activeTeamIds.length; i += 1) {
    const teamId = activeTeamIds[i]
    const count = counts.get(teamId) ?? 0

    if (count < bestCount) {
      bestTeamId = teamId
      bestCount = count
    }
  }

  return bestTeamId
}

export const balancePlayerTeams = (
  players: ReadonlyArray<Pick<Player, "id" | "clientId" | "connected">>,
  activeTeamIds: readonly TeamId[],
): Map<string, TeamId> => {
  const assignments = new Map<string, TeamId>()

  if (activeTeamIds.length === 0) {
    return assignments
  }

  const connected = players.filter((p) => p.connected)
  const disconnected = players.filter((p) => !p.connected)
  const ordered = [...connected, ...disconnected]

  ordered.forEach((player, index) => {
    const teamId = activeTeamIds[index % activeTeamIds.length]
    assignments.set(player.id, teamId)
  })

  return assignments
}

export const computeTeamStandings = (
  players: readonly Player[],
  activeTeamIds: readonly TeamId[],
  scoring: TeamScoringMode,
): TeamStanding[] => {
  const grouped = new Map<TeamId, Player[]>()

  for (const teamId of activeTeamIds) {
    grouped.set(teamId, [])
  }

  for (const player of players) {
    if (player.teamId && grouped.has(player.teamId)) {
      grouped.get(player.teamId)?.push(player)
    }
  }

  const standings: TeamStanding[] = activeTeamIds.map((teamId) => {
    const members = [...(grouped.get(teamId) ?? [])].sort(
      (a, b) => b.points - a.points || a.username.localeCompare(b.username),
    )
    const totalPoints = members.reduce((sum, member) => sum + member.points, 0)
    const memberCount = members.length
    const rawPoints =
      scoring === "average"
        ? Math.round(totalPoints / Math.max(1, memberCount))
        : totalPoints
    const points = memberCount === 0 ? 0 : rawPoints

    return {
      teamId,
      points,
      totalPoints,
      memberCount,
      members: members.map(({ id, username, avatar, accessory, points: p }) => ({
        id,
        username,
        points: p,
        ...(avatar ? { avatar } : {}),
        ...(accessory ? { accessory } : {}),
      })),
    }
  })

  const orderIndex = new Map<TeamId, number>()
  activeTeamIds.forEach((id, idx) => {
    orderIndex.set(id, idx)
  })

  return standings.sort(
    (a, b) =>
      b.points - a.points ||
      b.totalPoints - a.totalPoints ||
      (orderIndex.get(a.teamId) ?? 0) - (orderIndex.get(b.teamId) ?? 0),
  )
}

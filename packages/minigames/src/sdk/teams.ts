import type { MinigamePlayer } from "@razzia/common/types/game"

const buildTeamIds = (
  teamCount: number,
  names?: readonly string[],
): string[] => {
  const safeCount = Number.isFinite(teamCount)
    ? Math.max(1, Math.floor(teamCount))
    : 1
  const teamIds: string[] = []
  const used = new Set<string>()

  for (let index = 0; index < safeCount; index += 1) {
    const rawName = names?.[index]?.trim()
    const baseName =
      rawName && rawName.length > 0 ? rawName : `Team ${index + 1}`
    let candidate = baseName
    let suffix = 2

    while (used.has(candidate)) {
      candidate = `${baseName} ${suffix}`
      suffix += 1
    }

    used.add(candidate)
    teamIds.push(candidate)
  }

  return teamIds
}

const pickSmallestTeam = (
  teamIds: readonly string[],
  teams: Readonly<Record<string, MinigamePlayer[]>>,
): string => {
  let [bestTeamId] = teamIds
  let bestSize = teams[bestTeamId].length

  for (let index = 1; index < teamIds.length; index += 1) {
    const teamId = teamIds[index]
    const size = teams[teamId].length

    if (size < bestSize) {
      bestTeamId = teamId
      bestSize = size
    }
  }

  return bestTeamId
}

/**
 * Pure deterministic team assignment helper.
 * Preserves existing valid teamId values across persistent rounds and balances
 * unassigned or late-joining players across the smallest teams.
 */
export function assignTeams(
  players: readonly MinigamePlayer[],
  teamCount: number,
  names?: readonly string[],
): Record<string, MinigamePlayer[]> {
  const teamIds = buildTeamIds(teamCount, names)
  const validTeamIds = new Set(teamIds)
  const teams: Record<string, MinigamePlayer[]> = {}

  for (const teamId of teamIds) {
    teams[teamId] = []
  }

  const unassigned: MinigamePlayer[] = []

  for (const player of players) {
    const existingTeamId = player.teamId

    if (existingTeamId && validTeamIds.has(existingTeamId)) {
      teams[existingTeamId]?.push({ ...player, teamId: existingTeamId })
    } else {
      unassigned.push(player)
    }
  }

  unassigned.sort((left, right) => {
    const clientOrder = left.clientId.localeCompare(right.clientId)

    if (clientOrder !== 0) {
      return clientOrder
    }

    return left.id.localeCompare(right.id)
  })

  for (const player of unassigned) {
    const targetTeamId = pickSmallestTeam(teamIds, teams)
    teams[targetTeamId]?.push({ ...player, teamId: targetTeamId })
  }

  return teams
}

import type {
  MinigameAward,
  MinigameLeaderboardEntry,
  MinigamePlayer,
  MinigameServerContext,
  MinigameServerPlugin,
} from "../../sdk"
import { templateManifest } from "./manifest"

export const TEMPLATE_TEAM_NAMES = ["Team Amber", "Team Teal"] as const

const ROUND_DURATION_SEC = 15
const BROADCAST_HZ = 10

export interface TemplateSession {
  totalTapsByClient: Record<string, number>
  roundTapsByClient: Record<string, number>
  teamByClient: Record<string, string>
  teamTaps: Record<string, number>
  practiceAnswers: number
  practiceCorrect: number
  lastTimeLeft: number
  isPractice: boolean
}

export interface TemplateStateSnapshot {
  roundNumber: number
  timeLeft: number
  teams: Record<string, MinigamePlayer[]>
  totalTapsByClient: Record<string, number>
  roundTapsByClient: Record<string, number>
  teamByClient: Record<string, string>
  teamTaps: Record<string, number>
  practiceAnswers: number
  practiceCorrect: number
  isPractice: boolean
}

const getTapAmount = (payload: unknown): number => {
  if (
    typeof payload === "object" &&
    payload !== null &&
    "amount" in payload &&
    typeof payload.amount === "number" &&
    Number.isFinite(payload.amount)
  ) {
    return Math.min(5, Math.max(1, Math.floor(payload.amount)))
  }

  return 1
}

const syncTeams = (
  ctx: MinigameServerContext<TemplateSession>,
): Record<string, MinigamePlayer[]> => {
  const { teamByClient, teamTaps } = ctx.sessionState
  const teams = ctx.assignTeams(2, TEMPLATE_TEAM_NAMES)

  for (const [teamId, members] of Object.entries(teams)) {
    teamTaps[teamId] ??= 0

    for (const member of members) {
      teamByClient[member.clientId] = teamId
    }
  }

  return teams
}

const getKnownTeam = (
  sessionState: TemplateSession,
  player: MinigamePlayer,
): string | undefined => {
  if (Object.hasOwn(sessionState.teamByClient, player.clientId)) {
    return sessionState.teamByClient[player.clientId]
  }

  return player.teamId
}

const groupPlayersByKnownTeam = (
  sessionState: TemplateSession,
  players: readonly MinigamePlayer[],
): Record<string, MinigamePlayer[]> => {
  const teams: Record<string, MinigamePlayer[]> = {
    [TEMPLATE_TEAM_NAMES[0]]: [],
    [TEMPLATE_TEAM_NAMES[1]]: [],
  }

  for (const player of players) {
    const teamId = getKnownTeam(sessionState, player) ?? TEMPLATE_TEAM_NAMES[0]

    teams[teamId] ??= []
    teams[teamId].push({ ...player, teamId })
  }

  return teams
}

const buildSnapshot = (
  ctx: MinigameServerContext<TemplateSession>,
): TemplateStateSnapshot => ({
  roundNumber: ctx.roundNumber,
  timeLeft: ctx.sessionState.lastTimeLeft,
  teams: groupPlayersByKnownTeam(ctx.sessionState, ctx.players),
  totalTapsByClient: { ...ctx.sessionState.totalTapsByClient },
  roundTapsByClient: { ...ctx.sessionState.roundTapsByClient },
  teamByClient: { ...ctx.sessionState.teamByClient },
  teamTaps: { ...ctx.sessionState.teamTaps },
  practiceAnswers: ctx.sessionState.practiceAnswers,
  practiceCorrect: ctx.sessionState.practiceCorrect,
  isPractice: ctx.sessionState.isPractice,
})

const buildAwards = (
  sessionState: TemplateSession,
  players: readonly MinigamePlayer[],
): MinigameAward[] => {
  const awards: MinigameAward[] = []
  let maxTaps = 0

  for (const player of players) {
    const taps = sessionState.totalTapsByClient[player.clientId] ?? 0

    if (taps > maxTaps) {
      maxTaps = taps
    }
  }

  if (maxTaps > 0) {
    const topTappers = players
      .filter(
        (player) =>
          (sessionState.totalTapsByClient[player.clientId] ?? 0) === maxTaps,
      )
      .map((player) => ({
        playerId: player.id,
        clientId: player.clientId,
        username: player.username,
        valueLabel: `${maxTaps} taps`,
      }))

    if (topTappers.length > 0) {
      awards.push({
        id: "top-tapper",
        title: "Top Tapper",
        subtitle: "Most taps across the session",
        icon: "⚡",
        winners: topTappers,
      })
    }
  }

  const amberTaps = sessionState.teamTaps[TEMPLATE_TEAM_NAMES[0]] ?? 0
  const tealTaps = sessionState.teamTaps[TEMPLATE_TEAM_NAMES[1]] ?? 0
  const topTeamTaps = Math.max(amberTaps, tealTaps)

  if (topTeamTaps > 0) {
    const winningTeams = TEMPLATE_TEAM_NAMES.filter(
      (teamId) => (sessionState.teamTaps[teamId] ?? 0) === topTeamTaps,
    )
    const winningTeamSet = new Set<string>(winningTeams)
    const winners = players
      .filter((player) => {
        const teamId = getKnownTeam(sessionState, player)

        return teamId !== undefined && winningTeamSet.has(teamId)
      })
      .map((player) => ({
        playerId: player.id,
        clientId: player.clientId,
        username: player.username,
        valueLabel: `${winningTeams.join(" & ")} (${topTeamTaps})`,
      }))

    if (winners.length > 0) {
      awards.push({
        id: "winning-team",
        title:
          winningTeams.length > 1 ? "Team Tie" : `${winningTeams[0]} Victory`,
        subtitle: "Highest combined team taps",
        icon: "🏆",
        winners,
      })
    }
  }

  return awards
}

const finishRound = (ctx: MinigameServerContext<TemplateSession>): void => {
  const { sessionState, players } = ctx
  const ranked = [...players]
    .map((player) => ({
      player,
      score: sessionState.totalTapsByClient[player.clientId] ?? 0,
      teamId: sessionState.teamByClient[player.clientId] ?? player.teamId,
    }))
    .sort((left, right) => right.score - left.score)

  const leaderboard: MinigameLeaderboardEntry[] = []
  let previousRank = 1

  for (const [index, entry] of ranked.entries()) {
    const previous = index > 0 ? ranked[index - 1] : undefined
    const rank =
      previous && previous.score === entry.score ? previousRank : index + 1

    previousRank = rank
    leaderboard.push({
      playerId: entry.player.id,
      clientId: entry.player.clientId,
      username: entry.player.username,
      score: entry.score,
      scoreLabel: `${entry.score} taps`,
      rank,
      teamId: entry.teamId,
    })
  }

  const playerStats: Record<string, Record<string, string | number>> = {}

  for (const player of players) {
    playerStats[player.clientId] = {
      roundTaps: sessionState.roundTapsByClient[player.clientId] ?? 0,
      totalTaps: sessionState.totalTapsByClient[player.clientId] ?? 0,
      team: getKnownTeam(sessionState, player) ?? "",
    }
  }

  ctx.endRound({
    summaryTitle: "Tap Relay Results",
    leaderboard,
    awards: buildAwards(sessionState, players),
    playerStats,
  })
}

export const templateServerPlugin: MinigameServerPlugin<TemplateSession> = {
  manifest: templateManifest,
  createSessionState: () => ({
    totalTapsByClient: {},
    roundTapsByClient: {},
    teamByClient: {},
    teamTaps: {
      [TEMPLATE_TEAM_NAMES[0]]: 0,
      [TEMPLATE_TEAM_NAMES[1]]: 0,
    },
    practiceAnswers: 0,
    practiceCorrect: 0,
    lastTimeLeft: ROUND_DURATION_SEC,
    isPractice: false,
  }),
  onRoundStart: (ctx) => {
    ctx.sessionState.roundTapsByClient = {}
    ctx.sessionState.isPractice = false
    ctx.sessionState.lastTimeLeft = ROUND_DURATION_SEC
    syncTeams(ctx)
    ctx.emitToAll("state", buildSnapshot(ctx))

    ctx.startLoop(BROADCAST_HZ, () => {
      ctx.emitToAll("state", buildSnapshot(ctx))
    })

    ctx.setTimer(
      ROUND_DURATION_SEC,
      () => {
        finishRound(ctx)
      },
      (remainingSec) => {
        ctx.sessionState.lastTimeLeft = remainingSec
        ctx.emitToAll("timer", { timeLeft: remainingSec })
      },
    )
  },
  onPlayerAction: (ctx, player, action) => {
    if (action.type !== "tap") {
      return
    }

    const amount = getTapAmount(action.payload)
    const { sessionState } = ctx
    const teamId = getKnownTeam(sessionState, player) ?? TEMPLATE_TEAM_NAMES[0]

    sessionState.roundTapsByClient[player.clientId] =
      (sessionState.roundTapsByClient[player.clientId] ?? 0) + amount
    sessionState.totalTapsByClient[player.clientId] =
      (sessionState.totalTapsByClient[player.clientId] ?? 0) + amount
    sessionState.teamTaps[teamId] =
      (sessionState.teamTaps[teamId] ?? 0) + amount

    ctx.emitToAll("tap", {
      clientId: player.clientId,
      username: player.username,
      teamId,
      amount,
      total: sessionState.totalTapsByClient[player.clientId],
    })
  },
  onPlayerReconnect: (ctx, player) => {
    ctx.emitToPlayer(player.id, "state", buildSnapshot(ctx))
    ctx.emitToPlayer(player.id, "timer", {
      timeLeft: ctx.sessionState.lastTimeLeft,
    })
  },
  onHostReconnect: (ctx) => {
    ctx.emitToHost("state", buildSnapshot(ctx))
    ctx.emitToHost("timer", { timeLeft: ctx.sessionState.lastTimeLeft })
  },
  onPracticeStart: (ctx) => {
    ctx.sessionState.isPractice = true
    syncTeams(ctx)
    ctx.emitToAll("state", buildSnapshot(ctx))
  },
  onPracticeAnswer: (ctx, event) => {
    const { sessionState } = ctx

    sessionState.practiceAnswers += 1

    if (event.correct) {
      const teamId =
        getKnownTeam(sessionState, event.player) ?? TEMPLATE_TEAM_NAMES[0]

      sessionState.practiceCorrect += 1
      sessionState.totalTapsByClient[event.player.clientId] =
        (sessionState.totalTapsByClient[event.player.clientId] ?? 0) + 1
      sessionState.teamTaps[teamId] = (sessionState.teamTaps[teamId] ?? 0) + 1
    }

    ctx.emitToAll("state", buildSnapshot(ctx))
  },
  getSessionAwards: (sessionState, players) =>
    buildAwards(sessionState, players),
}

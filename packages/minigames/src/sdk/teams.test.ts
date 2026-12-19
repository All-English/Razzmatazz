import type { MinigamePlayer } from "@razzia/common/types/game"
import { describe, expect, it } from "vitest"
import { assignTeams } from "./teams"

const makePlayer = (
  id: string,
  clientId: string,
  overrides: Partial<MinigamePlayer> = {},
): MinigamePlayer => ({
  id,
  clientId,
  username: `Player ${clientId}`,
  connected: true,
  ...overrides,
})

describe("assignTeams", () => {
  it("balances unassigned players evenly using default team names", () => {
    const players = [
      makePlayer("s4", "c4"),
      makePlayer("s2", "c2"),
      makePlayer("s1", "c1"),
      makePlayer("s3", "c3"),
      makePlayer("s5", "c5"),
    ]

    const teams = assignTeams(players, 2)

    expect(Object.keys(teams)).toEqual(["Team 1", "Team 2"])
    expect(teams["Team 1"]?.map((player) => player.clientId)).toEqual([
      "c1",
      "c3",
      "c5",
    ])
    expect(teams["Team 2"]?.map((player) => player.clientId)).toEqual([
      "c2",
      "c4",
    ])
    expect(teams["Team 1"]?.every((player) => player.teamId === "Team 1")).toBe(
      true,
    )
    expect(teams["Team 2"]?.every((player) => player.teamId === "Team 2")).toBe(
      true,
    )
  })

  it("is deterministic regardless of input array order", () => {
    const firstOrder = [
      makePlayer("s3", "c3"),
      makePlayer("s1", "c1"),
      makePlayer("s2", "c2"),
    ]
    const secondOrder = [
      makePlayer("s2", "c2"),
      makePlayer("s3", "c3"),
      makePlayer("s1", "c1"),
    ]

    expect(assignTeams(firstOrder, 2, ["Amber", "Teal"])).toEqual(
      assignTeams(secondOrder, 2, ["Amber", "Teal"]),
    )
  })

  it("preserves existing valid teamId assignments across persistent rounds", () => {
    const players = [
      makePlayer("s1", "c1", { teamId: "Team Teal" }),
      makePlayer("s2", "c2", { teamId: "Team Teal" }),
      makePlayer("s3", "c3", { teamId: "Team Amber" }),
    ]

    const teams = assignTeams(players, 2, ["Team Amber", "Team Teal"])

    expect(teams["Team Amber"]?.map((player) => player.clientId)).toEqual([
      "c3",
    ])
    expect(teams["Team Teal"]?.map((player) => player.clientId)).toEqual([
      "c1",
      "c2",
    ])
  })

  it("assigns late-joining players to the smallest teams without moving existing players", () => {
    const players = [
      makePlayer("s1", "c1", { teamId: "Team Amber" }),
      makePlayer("s2", "c2", { teamId: "Team Amber" }),
      makePlayer("s3", "c3", { teamId: "Team Amber" }),
      makePlayer("s4", "c4", { teamId: "Team Teal" }),
      makePlayer("s5", "c5"),
      makePlayer("s6", "c6"),
      makePlayer("s7", "c7"),
    ]

    const teams = assignTeams(players, 2, ["Team Amber", "Team Teal"])

    expect(teams["Team Amber"]?.map((player) => player.clientId)).toEqual([
      "c1",
      "c2",
      "c3",
      "c7",
    ])
    expect(teams["Team Teal"]?.map((player) => player.clientId)).toEqual([
      "c4",
      "c5",
      "c6",
    ])
  })

  it("reassigns players whose previous teamId is not in the current team list", () => {
    const players = [
      makePlayer("s1", "c1", { teamId: "Old Team" }),
      makePlayer("s2", "c2", { teamId: "Blue" }),
    ]

    const teams = assignTeams(players, 2, ["Red", "Blue"])

    expect(teams.Red.map((player) => player.clientId)).toEqual(["c1"])
    expect(teams.Blue.map((player) => player.clientId)).toEqual(["c2"])
  })

  it("clamps teamCount to at least 1 and handles empty player lists", () => {
    const teams = assignTeams([], 0, ["Solo"])

    expect(teams).toEqual({ Solo: [] })

    const oneTeam = assignTeams([makePlayer("s1", "c1")], -3)

    expect(Object.keys(oneTeam)).toEqual(["Team 1"])
    expect(oneTeam["Team 1"]?.map((player) => player.clientId)).toEqual(["c1"])
  })

  it("fills missing team names and deduplicates duplicate names", () => {
    const players = [
      makePlayer("s1", "c1"),
      makePlayer("s2", "c2"),
      makePlayer("s3", "c3"),
    ]

    const teams = assignTeams(players, 3, ["Alpha", "Alpha"])

    expect(Object.keys(teams)).toEqual(["Alpha", "Alpha 2", "Team 3"])
  })

  it("breaks clientId ties deterministically by socket id and does not mutate input", () => {
    const input = [makePlayer("s2", "same"), makePlayer("s1", "same")]
    const originalTeamId = input[0]?.teamId

    const teams = assignTeams(input, 2, ["A", "B"])

    expect(teams.A.map((player) => player.id)).toEqual(["s1"])
    expect(teams.B.map((player) => player.id)).toEqual(["s2"])
    expect(input[0].teamId).toBe(originalTeamId)
    expect(teams.A[0]).not.toBe(input[1])
  })
})

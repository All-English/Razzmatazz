import type { Player } from "@razzia/common/types/game"
import {
  balancePlayerTeams,
  computeTeamStandings,
  getActiveTeamIds,
  isTeamId,
  pickSmallestTeamId,
} from "@razzia/common/utils/teams"
import { describe, expect, it } from "vitest"

const makePlayer = (
  id: string,
  points: number,
  overrides: Partial<Player> = {},
): Player => ({
  id,
  clientId: `c-${id}`,
  connected: true,
  username: overrides.username ?? `Player-${id}`,
  points,
  streak: 0,
  ...overrides,
})

describe("team helpers", () => {
  it("validates team ids and slices active team ids", () => {
    expect(isTeamId("red")).toBe(true)
    expect(isTeamId("purple")).toBe(false)
    expect(getActiveTeamIds(2)).toEqual(["red", "blue"])
    expect(getActiveTeamIds(3)).toEqual(["red", "blue", "green"])
    expect(getActiveTeamIds(4)).toEqual(["red", "blue", "green", "gold"])
  })

  it("picks the smallest connected team with stable tie-breaking", () => {
    const active = getActiveTeamIds(3)
    const players = [
      makePlayer("1", 0, { username: "A", teamId: "red" }),
      makePlayer("2", 0, { username: "B", teamId: "red" }),
      makePlayer("3", 0, { username: "C", teamId: "blue" }),
      makePlayer("4", 0, { username: "D", teamId: "blue", connected: false }),
    ]

    // Connected counts: red=2, blue=1, green=0
    expect(pickSmallestTeamId(players, active)).toBe("green")

    const twoTeams = getActiveTeamIds(2)
    expect(pickSmallestTeamId(players, twoTeams)).toBe("blue")
  })

  it("balances connected players first evenly across teams", () => {
    const active = getActiveTeamIds(3)
    const players = [
      makePlayer("1", 0, { username: "A" }),
      makePlayer("2", 0, { username: "B", connected: false }),
      makePlayer("3", 0, { username: "C" }),
      makePlayer("4", 0, { username: "D" }),
      makePlayer("5", 0, { username: "E" }),
    ]

    const assignments = balancePlayerTeams(players, active)

    expect(assignments.get("1")).toBe("red")
    expect(assignments.get("3")).toBe("blue")
    expect(assignments.get("4")).toBe("green")
    expect(assignments.get("5")).toBe("red")
    expect(assignments.get("2")).toBe("blue")
  })

  it("computes average and total team standings with member sorting and tie-breaking", () => {
    const active = getActiveTeamIds(3)
    const players = [
      makePlayer("1", 900, { username: "Alice", teamId: "red" }),
      makePlayer("2", 700, { username: "Bob", teamId: "red" }),
      makePlayer("3", 1000, { username: "Cara", teamId: "blue" }),
      makePlayer("4", 100, { username: "Dan", teamId: "green" }),
    ]

    const avgStandings = computeTeamStandings(players, active, "average")
    expect(avgStandings.map((t) => [t.teamId, t.points, t.totalPoints, t.memberCount])).toEqual([
      ["blue", 1000, 1000, 1],
      ["red", 800, 1600, 2],
      ["green", 100, 100, 1],
    ])
    expect(avgStandings[1].members.map((m) => m.username)).toEqual(["Alice", "Bob"])

    const totalStandings = computeTeamStandings(players, active, "total")
    expect(totalStandings.map((t) => [t.teamId, t.points, t.totalPoints])).toEqual([
      ["red", 1600, 1600],
      ["blue", 1000, 1000],
      ["green", 100, 100],
    ])

    // Empty team scores 0 and displaced teamId is ignored
    const twoStandings = computeTeamStandings(
      [
        makePlayer("1", 500, { username: "Alice", teamId: "red" }),
        makePlayer("2", 900, { username: "Dan", teamId: "gold" }),
      ],
      getActiveTeamIds(2),
      "average",
    )
    expect(twoStandings.map((t) => [t.teamId, t.points, t.memberCount])).toEqual([
      ["red", 500, 1],
      ["blue", 0, 0],
    ])
  })
})

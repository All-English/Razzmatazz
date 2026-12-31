import { PRACTICE_MODE_TIME } from "@razzia/common/constants"
import type {
  MinigameAward,
  MinigameManifest,
  MinigamePlayer,
  MinigameRoundResult,
} from "@razzia/common/types/game"
import type {
  MinigameServerPlugin,
  PracticeAnswerEvent,
} from "@razzia/minigames/sdk"
import {
  MinigameManager,
  type MinigameEventPacket,
  type MinigameRoundCompleteInfo,
} from "@razzia/socket/services/game/minigame-manager"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const makePlayer = (id: string, username: string): MinigamePlayer => ({
  id: `sock-${id}`,
  clientId: `client-${id}`,
  username,
  connected: true,
})

const makeManifest = (
  id: string,
  overrides: Partial<MinigameManifest> = {},
): MinigameManifest => ({
  id,
  name: `Game ${id}`,
  description: `Description ${id}`,
  icon: "🎮",
  kind: "persistent",
  supportsVersus: true,
  supportsPractice: true,
  ...overrides,
})

interface TestSessionState {
  counter: number
  events: string[]
  lastTeamMap: Record<string, string>
}

const makeFakePlugin = (
  id: string,
  overrides: Partial<MinigameServerPlugin<TestSessionState>> = {},
): MinigameServerPlugin<TestSessionState> => ({
  manifest: makeManifest(id),
  createSessionState: () => ({
    counter: 0,
    events: [],
    lastTeamMap: {},
  }),
  onRoundStart: (ctx) => {
    ctx.sessionState.counter += 1
    ctx.sessionState.events.push(`start:${ctx.roundNumber}`)
    ctx.emitToAll("started", {
      roundNumber: ctx.roundNumber,
      counter: ctx.sessionState.counter,
    })
  },
  onPlayerAction: (ctx, player, action) => {
    ctx.sessionState.events.push(`player:${player.clientId}:${action.type}`)
    ctx.emitToPlayer(player.id, "ack", { type: action.type })
  },
  onHostAction: (ctx, action) => {
    ctx.sessionState.events.push(`host:${action.type}`)
    ctx.emitToHost("hostAck", { type: action.type })
  },
  onPlayerJoin: (ctx, player) => {
    ctx.sessionState.events.push(`join:${player.clientId}`)
  },
  onPlayerLeave: (ctx, player) => {
    ctx.sessionState.events.push(`leave:${player.clientId}`)
  },
  onPlayerReconnect: (ctx, player) => {
    ctx.sessionState.events.push(`reconnect:${player.clientId}`)
  },
  onHostReconnect: (ctx) => {
    ctx.sessionState.events.push("hostReconnect")
  },
  onPracticeStart: (ctx) => {
    ctx.sessionState.events.push("practiceStart")
    ctx.emitToHost("practiceReady", { ok: true })
  },
  onPracticeAnswer: (ctx, event) => {
    ctx.sessionState.events.push(
      `practice:${event.player.clientId}:${String(event.correct)}`,
    )
  },
  ...overrides,
})

const createHarness = (
  plugins: Array<MinigameServerPlugin<unknown>>,
  players: MinigamePlayer[] = [
    makePlayer("a", "Alice"),
    makePlayer("b", "Bob"),
  ],
) => {
  const pluginMap = new Map(
    plugins.map((plugin) => [plugin.manifest.id, plugin]),
  )
  const allPackets: MinigameEventPacket[] = []
  const hostPackets: MinigameEventPacket[] = []
  const playerPackets: Array<{
    playerId: string
    packet: MinigameEventPacket
  }> = []
  const completions: MinigameRoundCompleteInfo[] = []
  const errors: string[] = []

  const manager = new MinigameManager({
    emitPacketToAll: (packet) => {
      allPackets.push(packet)
    },
    emitPacketToHost: (packet) => {
      hostPackets.push(packet)
    },
    emitPacketToPlayer: (playerId, packet) => {
      playerPackets.push({ playerId, packet })
    },
    getPlayers: () => players,
    onRoundComplete: (info) => {
      completions.push(info)
    },
    onError: (message) => {
      errors.push(message)
    },
    resolvePlugin: (id) => pluginMap.get(id),
    getVersusIds: () =>
      plugins
        .filter((plugin) => plugin.manifest.supportsVersus)
        .map((plugin) => plugin.manifest.id),
  })

  return {
    manager,
    players,
    allPackets,
    hostPackets,
    playerPackets,
    completions,
    errors,
  }
}

describe("MinigameManager", () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it("rotates Party Mix without repeating until exhausted, then reshuffles", () => {
    const plugins = [
      makeFakePlugin("alpha", {
        manifest: makeManifest("alpha", { kind: "intermission" }),
      }),
      makeFakePlugin("beta", {
        manifest: makeManifest("beta", { kind: "intermission" }),
      }),
      makeFakePlugin("gamma", {
        manifest: makeManifest("gamma", { kind: "intermission" }),
      }),
    ] as Array<MinigameServerPlugin<unknown>>
    const { manager } = createHarness(plugins)

    const firstCycle = [
      manager.pickNextMinigameId("random"),
      manager.pickNextMinigameId("random"),
      manager.pickNextMinigameId("random"),
    ]

    expect(new Set(firstCycle)).toEqual(new Set(["alpha", "beta", "gamma"]))

    const secondCycle = [
      manager.pickNextMinigameId("random"),
      manager.pickNextMinigameId("random"),
      manager.pickNextMinigameId("random"),
    ]

    expect(new Set(secondCycle)).toEqual(new Set(["alpha", "beta", "gamma"]))
  })

  it("handles an empty versus pool gracefully without throwing", () => {
    const { manager, errors } = createHarness([])

    expect(manager.pickNextMinigameId("random")).toBeNull()
    expect(errors).toHaveLength(1)
    expect(errors[0]).toContain("No versus mini-games")
  })

  it("filters Party Mix by kind default, partyMixEligible override, and minPlayers", () => {
    const plugins = [
      makeFakePlugin("quick", {
        manifest: makeManifest("quick", { kind: "intermission" }),
      }),
      makeFakePlugin("campaign", {
        manifest: makeManifest("campaign", { kind: "persistent" }),
      }),
      makeFakePlugin("persistent-opt-in", {
        manifest: makeManifest("persistent-opt-in", {
          kind: "persistent",
          partyMixEligible: true,
        }),
      }),
      makeFakePlugin("seasonal-opt-out", {
        manifest: makeManifest("seasonal-opt-out", {
          kind: "intermission",
          partyMixEligible: false,
        }),
      }),
      makeFakePlugin("squad-only", {
        manifest: makeManifest("squad-only", {
          kind: "intermission",
          minPlayers: 4,
        }),
      }),
    ] as Array<MinigameServerPlugin<unknown>>

    const smallLobby = createHarness(plugins, [
      makePlayer("a", "Alice"),
      makePlayer("b", "Bob"),
    ])
    const smallCycle = [
      smallLobby.manager.pickNextMinigameId("random"),
      smallLobby.manager.pickNextMinigameId("random"),
    ]

    expect(new Set(smallCycle)).toEqual(new Set(["quick", "persistent-opt-in"]))

    const bigLobby = createHarness(plugins, [
      makePlayer("a", "Alice"),
      makePlayer("b", "Bob"),
      makePlayer("c", "Carol"),
      makePlayer("d", "Dave"),
    ])
    const bigCycle = [
      bigLobby.manager.pickNextMinigameId("random"),
      bigLobby.manager.pickNextMinigameId("random"),
      bigLobby.manager.pickNextMinigameId("random"),
    ]

    expect(new Set(bigCycle)).toEqual(
      new Set(["quick", "persistent-opt-in", "squad-only"]),
    )
  })

  it("persists sessionState and team assignments across rounds and resets cleanly", () => {
    const states: TestSessionState[] = []
    const plugin = makeFakePlugin("relay", {
      onRoundStart: (ctx) => {
        ctx.sessionState.counter += 1
        states.push(ctx.sessionState)
        const teams = ctx.assignTeams(2, ["Team A", "Team B"])

        for (const [teamId, members] of Object.entries(teams)) {
          for (const member of members) {
            ctx.sessionState.lastTeamMap[member.clientId] = teamId
          }
        }
      },
    }) as MinigameServerPlugin<unknown>

    const { manager, players } = createHarness([plugin])

    manager.startRound("relay")
    const round1Teams = { ...states[0].lastTeamMap }

    expect(states[0].counter).toBe(1)
    expect(round1Teams["client-a"]).toBeDefined()
    expect(round1Teams["client-b"]).toBeDefined()

    manager.skipRound()

    // Late joiner added before round 2; existing players keep their teams
    players.push(makePlayer("c", "Carol"))
    manager.startRound("relay")

    expect(states[1]).toBe(states[0])
    expect(states[1].counter).toBe(2)
    expect(states[1].lastTeamMap["client-a"]).toBe(round1Teams["client-a"])
    expect(states[1].lastTeamMap["client-b"]).toBe(round1Teams["client-b"])
    expect(states[1].lastTeamMap["client-c"]).toBeDefined()

    manager.resetSession()
    manager.startRound("relay")

    expect(states[2]).not.toBe(states[0])
    expect(states[2].counter).toBe(1)
  })

  it("runs tracked loops/timers/timeouts, guards double endRound, and cleans up all timers", () => {
    const loopTicks: number[] = []
    const timerTicks: number[] = []
    const timeoutCalls: number[] = []
    const endRoundBox: {
      fn: ((_result: MinigameRoundResult) => void) | null
    } = { fn: null }
    let onRoundEndCalls = 0

    const plugin = makeFakePlugin("timed", {
      onRoundStart: (ctx) => {
        endRoundBox.fn = ctx.endRound
        ctx.startLoop(10, (dtSec) => {
          loopTicks.push(dtSec)
        })
        ctx.setTimer(
          3,
          () => {
            ctx.endRound({
              summaryTitle: "Time Up",
              awards: [
                {
                  id: "speed",
                  title: "Speed Star",
                  icon: "⚡",
                  winners: [
                    {
                      playerId: "sock-a",
                      clientId: "client-a",
                      username: "Alice",
                      valueLabel: "3s",
                    },
                  ],
                },
              ],
              playerStats: {
                "client-a": { taps: 5 },
              },
            })
          },
          (remaining) => {
            timerTicks.push(remaining)
          },
        )
        ctx.setTimeout(5000, () => {
          timeoutCalls.push(1)
        })
      },
      onRoundEnd: () => {
        onRoundEndCalls += 1
      },
    }) as MinigameServerPlugin<unknown>

    const { manager, completions } = createHarness([plugin])

    manager.startRound("timed")
    vi.advanceTimersByTime(1000)

    expect(loopTicks.length).toBeGreaterThanOrEqual(9)
    expect(timerTicks).toEqual([2])

    vi.advanceTimersByTime(2000)

    // Timer completed at 3s -> endRound ran once
    expect(timerTicks).toEqual([2, 1, 0])
    expect(completions).toHaveLength(1)
    expect(onRoundEndCalls).toBe(1)

    // Calling endRound again must be a no-op
    endRoundBox.fn?.({
      summaryTitle: "Duplicate",
      awards: [],
    })
    expect(completions).toHaveLength(1)
    expect(onRoundEndCalls).toBe(1)

    const ticksAfterEnd = loopTicks.length
    vi.advanceTimersByTime(10_000)

    // Zero leaked loop/timeout callbacks after endRound
    expect(loopTicks.length).toBe(ticksAfterEnd)
    expect(timeoutCalls).toHaveLength(0)
  })

  it("clears all timers on skipRound, stopPractice, resetSession, and destroy", () => {
    let ticks = 0
    const plugin = makeFakePlugin("loopy", {
      onRoundStart: (ctx) => {
        ctx.startLoop(10, () => {
          ticks += 1
        })
        ctx.setTimeout(1000, () => {
          ticks += 100
        })
      },
      onPracticeStart: (ctx) => {
        ctx.startLoop(10, () => {
          ticks += 1
        })
      },
    }) as MinigameServerPlugin<unknown>

    const { manager } = createHarness([plugin])

    manager.startRound("loopy")
    manager.skipRound()
    vi.advanceTimersByTime(2000)
    expect(ticks).toBe(0)

    manager.startPractice("loopy")
    manager.stopPractice()
    vi.advanceTimersByTime(2000)
    expect(ticks).toBe(0)

    manager.startRound("loopy")
    manager.resetSession()
    vi.advanceTimersByTime(2000)
    expect(ticks).toBe(0)

    manager.startRound("loopy")
    manager.destroy()
    vi.advanceTimersByTime(2000)
    expect(ticks).toBe(0)
  })

  it("routes actions, reconnects, joins, leaves, and practice answers", () => {
    const stateBox: { current: TestSessionState | null } = { current: null }
    const plugin = makeFakePlugin("hooks", {
      onRoundStart: (ctx) => {
        stateBox.current = ctx.sessionState
      },
      onPracticeStart: (ctx) => {
        stateBox.current = ctx.sessionState
        ctx.sessionState.events.push("practiceStart")
      },
    }) as MinigameServerPlugin<unknown>

    const { manager, players, hostPackets, playerPackets } = createHarness([
      plugin,
    ])

    manager.startRound("hooks")
    manager.handlePlayerAction("client-a", { type: "tap", payload: 2 })
    manager.handleHostAction({ type: "pause" })
    manager.handlePlayerJoin(players[0])
    manager.handlePlayerReconnect(players[1])
    manager.handleHostReconnect()
    manager.handlePlayerLeave(players[0])

    expect(stateBox.current?.events).toEqual([
      "player:client-a:tap",
      "host:pause",
      "join:client-a",
      "reconnect:client-b",
      "hostReconnect",
      "leave:client-a",
    ])
    expect(playerPackets[0]?.playerId).toBe("sock-a")
    expect(playerPackets[0]?.packet.event).toBe("ack")
    expect(hostPackets[0]?.event).toBe("hostAck")

    manager.startPractice("hooks")
    manager.handlePracticeAnswer({
      player: players[0],
      correct: true,
      questionIndex: 0,
      timestamp: Date.now(),
    })
    manager.handlePracticeAnswer({
      player: players[1],
      correct: false,
      questionIndex: 0,
      timestamp: Date.now(),
    })

    expect(stateBox.current?.events.slice(-3)).toEqual([
      "practiceStart",
      "practice:client-a:true",
      "practice:client-b:false",
    ])
  })

  it("deduplicates awards by id per plugin and merges playerStats on finalizeSession", () => {
    const pluginOne = makeFakePlugin("one", {
      onRoundStart: (ctx) => {
        ctx.endRound({
          awards: [
            {
              id: "mvp",
              title: "Round 1 MVP",
              icon: "⭐",
              winners: [
                {
                  playerId: "sock-a",
                  clientId: "client-a",
                  username: "Alice",
                  valueLabel: "10 pts",
                },
              ],
            },
          ],
          playerStats: {
            "client-a": { roundTaps: 10, totalTaps: 10 },
          },
        })
      },
      getSessionAwards: (_state, players): MinigameAward[] => [
        {
          id: "mvp",
          title: "Session MVP",
          icon: "👑",
          winners: [
            {
              playerId: players[1].id,
              clientId: players[1].clientId,
              username: players[1].username,
              valueLabel: "25 pts",
            },
          ],
        },
      ],
    }) as MinigameServerPlugin<unknown>

    const pluginTwo = makeFakePlugin("two", {
      onRoundStart: (ctx) => {
        ctx.endRound({
          awards: [
            {
              id: "mvp",
              title: "Game Two MVP",
              icon: "🔥",
              winners: [
                {
                  playerId: "sock-a",
                  clientId: "client-a",
                  username: "Alice",
                  valueLabel: "99 pts",
                },
              ],
            },
          ],
          playerStats: {
            "client-a": { gameTwoScore: 99 },
          },
        })
      },
    }) as MinigameServerPlugin<unknown>

    const { manager } = createHarness([pluginOne, pluginTwo])

    manager.startRound("one")
    manager.startRound("two")

    const finalized = manager.finalizeSession()

    expect(finalized.awards).toHaveLength(2)

    const oneAward = finalized.awards.find((a) => a.id === "one:mvp")
    const twoAward = finalized.awards.find((a) => a.id === "two:mvp")

    // Final getSessionAwards overrides round award with the same id
    expect(oneAward?.title).toBe("Session MVP")
    expect(oneAward?.source).toBe("minigame")
    expect(oneAward?.gameName).toBe("Game one")
    expect(oneAward?.winners[0]?.username).toBe("Bob")

    // Distinct plugin using the same raw award id is preserved
    expect(twoAward?.title).toBe("Game Two MVP")
    expect(twoAward?.gameName).toBe("Game two")

    expect(finalized.playerStats["client-a"]).toEqual({
      roundTaps: 10,
      totalTaps: 10,
      gameTwoScore: 99,
    })

    // Sanity check imported constant is unused-free in test file
    expect(PRACTICE_MODE_TIME).toBeGreaterThan(0)
  })

  it("exposes sanitized per-game settings on ctx.settings and clears them on resetSession", () => {
    const seenSettings: Array<Record<string, string | number | boolean>> = []
    const plugin = makeFakePlugin("configurable", {
      manifest: makeManifest("configurable", {
        settings: [
          {
            id: "mode",
            label: "Mode",
            type: "select",
            options: [
              { value: "solo", label: "Solo" },
              { value: "teams", label: "Teams" },
            ],
            defaultValue: "solo",
          },
          {
            id: "gems",
            label: "Gems",
            type: "boolean",
            defaultValue: true,
          },
          {
            id: "heats",
            label: "Heats",
            type: "number",
            min: 1,
            max: 3,
            step: 1,
            defaultValue: 2,
          },
        ],
      }),
      onRoundStart: (ctx) => {
        seenSettings.push({ ...ctx.settings })
      },
    }) as MinigameServerPlugin<unknown>

    const { manager } = createHarness([plugin])

    // Unconfigured game falls back to manifest defaults
    manager.startRound("configurable")
    expect(seenSettings[0]).toEqual({
      mode: "solo",
      gems: true,
      heats: 2,
    })

    // Configured game sanitizes invalid/out-of-range values
    manager.setGameSettings("configurable", {
      mode: "teams",
      gems: false,
      heats: 9,
      unknown: "drop",
    })
    manager.startRound("configurable")
    expect(seenSettings[1]).toEqual({
      mode: "teams",
      gems: false,
      heats: 3,
    })

    // Resetting session clears stored settings back to defaults
    manager.resetSession()
    manager.startRound("configurable")
    expect(seenSettings[2]).toEqual({
      mode: "solo",
      gems: true,
      heats: 2,
    })
  })

  it("forwards extended PracticeAnswerEvent fields and triggers onPlayerReconnect during practice mode", () => {
    const receivedAnswers: PracticeAnswerEvent[] = []
    const reconnectedClients: string[] = []
    const plugin = makeFakePlugin("practice-ext", {
      onPracticeAnswer: (_ctx, event) => {
        receivedAnswers.push(event)
      },
      onPlayerReconnect: (ctx, player) => {
        reconnectedClients.push(player.clientId)
        ctx.emitToPlayer(player.id, "offer", { restored: true })
      },
    }) as MinigameServerPlugin<unknown>

    const { manager, players, playerPackets } = createHarness([plugin])

    manager.startPractice("practice-ext")
    manager.handlePracticeAnswer({
      player: players[0],
      correct: true,
      questionIndex: 2,
      timestamp: 1234,
      completedCount: 3,
      totalQuestions: 3,
      practiceRound: 2,
      roundCompleted: true,
    })

    expect(receivedAnswers).toHaveLength(1)
    expect(receivedAnswers[0]).toMatchObject({
      correct: true,
      questionIndex: 2,
      timestamp: 1234,
      completedCount: 3,
      totalQuestions: 3,
      practiceRound: 2,
      roundCompleted: true,
    })

    manager.handlePlayerReconnect(players[0])

    expect(reconnectedClients).toEqual(["client-a"])
    expect(playerPackets.at(-1)).toEqual({
      playerId: "sock-a",
      packet: {
        minigameId: "practice-ext",
        event: "offer",
        payload: { restored: true },
      },
    })
  })

  it("runs onBeforeStart before plugin.onRoundStart emits initial packets and handles synchronous endRound", () => {
    const timeline: string[] = []
    const plugin = makeFakePlugin("instant-end", {
      onRoundStart: (ctx) => {
        timeline.push("onRoundStart:begin")
        ctx.emitToAll("init", { ok: true })
        timeline.push("onRoundStart:emitted")
        ctx.endRound({
          summaryTitle: "Instant",
          awards: [],
        })
      },
    }) as MinigameServerPlugin<unknown>

    const { manager, allPackets, completions } = createHarness([plugin])

    const started = manager.startRound("instant-end", 1, () => {
      timeline.push("onBeforeStart")
      expect(allPackets).toHaveLength(0)
    })

    expect(started).not.toBeNull()
    expect(timeline).toEqual([
      "onBeforeStart",
      "onRoundStart:begin",
      "onRoundStart:emitted",
    ])
    expect(allPackets).toHaveLength(1)
    expect(completions).toHaveLength(1)
    expect(manager.isActive()).toBe(false)
  })

  it("isolates plugin hook exceptions without crashing or leaking timers", () => {
    const errorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined)
    let leakedTicks = 0

    const throwingStartPlugin = makeFakePlugin("bad-start", {
      onRoundStart: (ctx) => {
        ctx.startLoop(10, () => {
          leakedTicks += 1
        })
        throw new Error("boom on start")
      },
    }) as MinigameServerPlugin<unknown>

    const throwingRuntimePlugin = makeFakePlugin("bad-runtime", {
      onRoundStart: (ctx) => {
        ctx.startLoop(10, () => {
          throw new Error("boom in loop")
        })
      },
      onPlayerAction: () => {
        throw new Error("boom in player action")
      },
      onHostAction: () => {
        throw new Error("boom in host action")
      },
      onRoundEnd: () => {
        throw new Error("boom on round end")
      },
      getSessionAwards: () => {
        throw new Error("boom in awards")
      },
    }) as MinigameServerPlugin<unknown>

    const { manager, errors } = createHarness([
      throwingStartPlugin,
      throwingRuntimePlugin,
    ])

    try {
      expect(manager.startRound("bad-start")).toBeNull()
      expect(manager.isActive()).toBe(false)
      expect(errors.length).toBeGreaterThan(0)
      vi.advanceTimersByTime(1000)
      expect(leakedTicks).toBe(0)

      expect(manager.startRound("bad-runtime")).not.toBeNull()
      expect(() =>
        manager.handlePlayerAction("client-a", { type: "tap" }),
      ).not.toThrow()
      expect(() => manager.handleHostAction({ type: "go" })).not.toThrow()
      expect(() => vi.advanceTimersByTime(500)).not.toThrow()
      expect(() => manager.skipRound()).not.toThrow()
      expect(manager.isActive()).toBe(false)
      expect(() => manager.finalizeSession()).not.toThrow()
    } finally {
      errorSpy.mockRestore()
    }
  })

  it("enforces !devOnly and supportsVersus, guards non-finite setTimer, keeps peekCurrentPlayers read-only, and resists stats prototype pollution", () => {
    const devOnlyPlugin = makeFakePlugin("dev-only", {
      manifest: makeManifest("dev-only", { devOnly: true }),
    }) as MinigameServerPlugin<unknown>
    const practiceOnlyPlugin = makeFakePlugin("practice-only", {
      manifest: makeManifest("practice-only", {
        supportsVersus: false,
        supportsPractice: true,
      }),
    }) as MinigameServerPlugin<unknown>
    const timerPlugin = makeFakePlugin("nan-timer", {
      onRoundStart: (ctx) => {
        ctx.setTimer(Number.NaN, () => {
          ctx.endRound({
            awards: [],
            playerStats: JSON.parse(
              '{"__proto__":{"polluted":1},"client-a":{"score":7}}',
            ) as Record<string, Record<string, string | number>>,
          })
        })
      },
    }) as MinigameServerPlugin<unknown>

    const { manager, completions } = createHarness([
      devOnlyPlugin,
      practiceOnlyPlugin,
      timerPlugin,
    ])

    // Production MinigameManager rejects devOnly and non-versus explicit selections
    expect(manager.pickNextMinigameId("dev-only")).toBeNull()
    expect(manager.startRound("dev-only")).toBeNull()
    expect(manager.startPractice("dev-only")).toBeNull()
    expect(manager.pickNextMinigameId("practice-only")).toBeNull()
    expect(manager.startRound("practice-only")).toBeNull()

    // PeekCurrentPlayers does not mutate seenPlayers
    expect(manager.peekCurrentPlayers()).toHaveLength(2)

    // Non-finite setTimer settles cleanly on immediate timeout without hanging, and ignores __proto__ stats
    expect(manager.startRound("nan-timer")).not.toBeNull()
    vi.advanceTimersByTime(10)
    expect(completions).toHaveLength(1)

    const finalized = manager.finalizeSession()
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    expect(finalized.playerStats["client-a"]).toEqual({ score: 7 })
    expect(Object.hasOwn(finalized.playerStats, "__proto__")).toBe(false)
  })

  it("passes manifest kind in onRoundComplete for persistent and intermission plugins", () => {
    const persistentPlugin = makeFakePlugin("persistent-kind", {
      manifest: makeManifest("persistent-kind", { kind: "persistent" }),
      onRoundStart: (ctx) => {
        ctx.endRound({ awards: [] })
      },
    }) as MinigameServerPlugin<unknown>
    const intermissionPlugin = makeFakePlugin("intermission-kind", {
      manifest: makeManifest("intermission-kind", { kind: "intermission" }),
      onRoundStart: (ctx) => {
        ctx.endRound({ awards: [] })
      },
    }) as MinigameServerPlugin<unknown>

    const { manager, completions } = createHarness([
      persistentPlugin,
      intermissionPlugin,
    ])

    manager.startRound("persistent-kind")
    manager.startRound("intermission-kind")

    expect(completions).toHaveLength(2)
    expect(completions[0]?.minigameId).toBe("persistent-kind")
    expect(completions[0]?.kind).toBe("persistent")
    expect(completions[1]?.minigameId).toBe("intermission-kind")
    expect(completions[1]?.kind).toBe("intermission")
  })
})

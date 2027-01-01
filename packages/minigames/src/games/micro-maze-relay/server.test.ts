import { describe, expect, it, vi } from "vitest"
import type {
  MinigamePlayer,
  MinigameRoundResult,
  MinigameServerContext,
  MinigameSettingsValues,
} from "../../sdk"
import {
  getPartyMixMinigameIds,
  getServerMinigame,
  listMinigameManifests,
} from "../../server-registry"
import { microMazeRelayManifest } from "./manifest"
import {
  analyzeDeadEndBranches,
  analyzePathRouting,
  canMoveBetween,
  computeBfsDistances,
  computeBfsDistancesFrom,
  DIR_BIT,
  DIR_DX,
  DIR_DY,
  DIR_OPPOSITE,
  DIRECTIONS,
  estimateRouteTimeSec,
  findShortestPath,
  generateRelayStages,
  getCellIndex,
  getGateOtherCell,
  type GridCell,
  isSameCell,
} from "./maze"
import {
  buildRoundReport,
  buildFramePayload,
  buildRelayAwards,
  computeMinStageClearMs,
  microMazeRelayServerPlugin,
  type MicroMazeSession,
  resolveDifficulty,
  resolveDurationSec,
  resolveFinishMode,
  resolveStageCount,
} from "./server"
import {
  BASE_MOVE_SPEED,
  BOOST_DURATION_SEC,
  BOOST_MULTIPLIER,
  COUNTDOWN_DURATION_SEC,
  FINAL_SPRINT_SEC,
  type FramePayload,
  type InitPayload,
  isFramePayload,
  isInitPayload,
  isRelayFeedbackEvent,
  RELAY_ACTIONS,
  RELAY_EVENTS,
  type RelayFeedbackEvent,
  resolveReconnectedProgressSeq,
  SERVER_HZ,
  SPEED_PAD_RADIUS,
  WRAP_DURATION_SEC,
} from "./shared"

interface EmittedEvent {
  event: string
  payload: unknown
}

interface ScheduledTimeout {
  ms: number
  fn: () => void
  cancelled: boolean
}

interface Harness {
  ctx: MinigameServerContext<MicroMazeSession>
  allEvents: EmittedEvent[]
  hostEvents: EmittedEvent[]
  playerEvents: Array<{ playerId: string; event: string; payload: unknown }>
  timeouts: ScheduledTimeout[]
  tick: (dtSec: number) => void
  advanceTicks: (seconds: number, stepSec?: number) => void
  flushNextTimeout: (targetMs?: number) => boolean
  firePlayTimer: () => void
  tickPlayTimer: (remainingSec: number) => void
  getInit: () => InitPayload | undefined
  getLatestFrame: () => FramePayload | undefined
  getFeedbackEvents: () => RelayFeedbackEvent[]
  getEndedResult: () => MinigameRoundResult | null
  getEndCount: () => number
  isLoopCancelled: () => boolean
  isPlayTimerCancelled: () => boolean
}

const makePlayer = (
  id: string,
  clientId: string,
  identity:
    | string
    | { username: string; avatar?: string; accessory?: string; connected?: boolean },
): MinigamePlayer => {
  if (typeof identity === "string") {
    return {
      id,
      clientId,
      username: identity,
      connected: true,
    }
  }

  return {
    id,
    clientId,
    username: identity.username,
    connected: identity.connected ?? true,
    avatar: identity.avatar,
    accessory: identity.accessory,
  }
}

const createHarness = (
  players: MinigamePlayer[],
  settings: MinigameSettingsValues = {},
): Harness => {
  const allEvents: EmittedEvent[] = []
  const hostEvents: EmittedEvent[] = []
  const playerEvents: Array<{
    playerId: string
    event: string
    payload: unknown
  }> = []
  const timeouts: ScheduledTimeout[] = []
  let loopFn: ((dtSec: number) => void) | null = null
  let loopCancelled = false
  let playComplete: (() => void) | null = null
  let playTick: ((remainingSec: number) => void) | null = null
  let playCancelled = false
  let endedResult: MinigameRoundResult | null = null
  let endCount = 0

  const ctx: MinigameServerContext<MicroMazeSession> = {
    roundNumber: 1,
    players,
    settings,
    sessionState: microMazeRelayServerPlugin.createSessionState(),
    emitToAll: (event, payload) => {
      allEvents.push({ event, payload })
    },
    emitToHost: (event, payload) => {
      hostEvents.push({ event, payload })
    },
    emitToPlayer: (playerId, event, payload) => {
      playerEvents.push({ playerId, event, payload })
    },
    startLoop: (_hz, onTick) => {
      loopFn = onTick
      loopCancelled = false

      return () => {
        loopCancelled = true
      }
    },
    setTimer: (_seconds, onComplete, onTick) => {
      playComplete = onComplete
      playTick = onTick ?? null
      playCancelled = false

      return () => {
        playCancelled = true
      }
    },
    setTimeout: (ms, fn) => {
      const record: ScheduledTimeout = { ms, fn, cancelled: false }

      timeouts.push(record)

      return () => {
        record.cancelled = true
      }
    },
    assignTeams: () => ({}),
    endRound: (result) => {
      endCount += 1
      endedResult = result
      microMazeRelayServerPlugin.onRoundEnd?.(ctx)
    },
  }

  return {
    ctx,
    allEvents,
    hostEvents,
    playerEvents,
    timeouts,
    tick: (dtSec) => {
      if (!loopCancelled && loopFn !== null) {
        loopFn(dtSec)
      }
    },
    advanceTicks: (seconds, stepSec = 1 / SERVER_HZ) => {
      const steps = Math.ceil(seconds / stepSec)

      for (let i = 0; i < steps; i += 1) {
        if (!loopCancelled && loopFn !== null) {
          loopFn(stepSec)
        }
      }
    },
    flushNextTimeout: (targetMs) => {
      const pending = timeouts.find(
        (item) =>
          !item.cancelled && (targetMs === undefined || item.ms === targetMs),
      )

      if (pending === undefined) {
        return false
      }

      pending.cancelled = true
      pending.fn()

      return true
    },
    firePlayTimer: () => {
      if (!playCancelled && playComplete !== null) {
        playComplete()
      }
    },
    tickPlayTimer: (remainingSec) => {
      if (!playCancelled && playTick !== null) {
        playTick(remainingSec)
      }
    },
    getInit: () => {
      for (let i = allEvents.length - 1; i >= 0; i -= 1) {
        const entry = allEvents[i]

        if (entry.event === RELAY_EVENTS.init && isInitPayload(entry.payload)) {
          return entry.payload
        }
      }

      return undefined
    },
    getLatestFrame: () => {
      for (let i = allEvents.length - 1; i >= 0; i -= 1) {
        const entry = allEvents[i]

        if (
          entry.event === RELAY_EVENTS.frame &&
          isFramePayload(entry.payload)
        ) {
          return entry.payload
        }
      }

      return undefined
    },
    getFeedbackEvents: () =>
      allEvents
        .filter((entry) => entry.event === RELAY_EVENTS.feedback)
        .map((entry) => entry.payload)
        .filter(isRelayFeedbackEvent),
    getEndedResult: () => endedResult,
    getEndCount: () => endCount,
    isLoopCancelled: () => loopCancelled,
    isPlayTimerCancelled: () => playCancelled,
  }
}

const walkCellPath = (
  harness: Harness,
  player: MinigamePlayer,
  walk: { path: GridCell[]; stageIndex: number },
): void => {
  const { path, stageIndex } = walk
  const stage = harness.ctx.sessionState.stages[stageIndex]

  for (let i = 1; i < path.length; i += 1) {
    const cell = path[i]

    harness.advanceTicks(0.26, 0.05)
    microMazeRelayServerPlugin.onPlayerAction?.(harness.ctx, player, {
      type: RELAY_ACTIONS.progress,
      payload: {
        stageIndex,
        x: cell.x + 0.5,
        y: cell.y + 0.5,
        facing: 1,
        moving: true,
        wallBumps: 0,
      },
    })

    if (
      stage.keyCell !== null &&
      isSameCell(cell, stage.keyCell) &&
      harness.ctx.sessionState.runners[player.clientId]?.hasKey === false
    ) {
      microMazeRelayServerPlugin.onPlayerAction?.(harness.ctx, player, {
        type: RELAY_ACTIONS.pickupKey,
        payload: { stageIndex },
      })
    }

    if (stage.gateEdge !== null) {
      const other = getGateOtherCell(stage.gateEdge)

      if (
        isSameCell(cell, { x: stage.gateEdge.x, y: stage.gateEdge.y }) ||
        isSameCell(cell, other)
      ) {
        microMazeRelayServerPlugin.onPlayerAction?.(harness.ctx, player, {
          type: RELAY_ACTIONS.unlockGate,
          payload: { stageIndex },
        })
      }
    }

    const padIdx = stage.speedPads.findIndex((pad) => isSameCell(pad, cell))

    if (padIdx >= 0) {
      microMazeRelayServerPlugin.onPlayerAction?.(harness.ctx, player, {
        type: RELAY_ACTIONS.hitBoost,
        payload: { stageIndex, padIndex: padIdx },
      })
    }
  }
}

describe("micro-maze-relay manifest & registry", () => {
  it("registers in server-registry as a live intermission eligible for Party Mix", () => {
    expect(getServerMinigame("micro-maze-relay")?.manifest.id).toBe(
      "micro-maze-relay",
    )
    expect(
      listMinigameManifests(false).some((m) => m.id === "micro-maze-relay"),
    ).toBe(true)
    expect(
      listMinigameManifests(true).some((m) => m.id === "micro-maze-relay"),
    ).toBe(true)
    expect(getPartyMixMinigameIds(false, 4)).toContain("micro-maze-relay")
    expect(getPartyMixMinigameIds(true, 4)).toContain("micro-maze-relay")
  })

  it("has valid metadata, settings, tutorial, and zero emojis", () => {
    const emojiPattern = /\p{Extended_Pictographic}/u

    expect(microMazeRelayManifest.icon).toBe("")
    expect(microMazeRelayManifest.kind).toBe("intermission")
    expect(microMazeRelayManifest.supportsVersus).toBe(true)
    expect(microMazeRelayManifest.supportsPractice).toBe(false)
    expect(microMazeRelayManifest.partyMixEligible).toBe(true)
    expect(microMazeRelayManifest.devOnly).toBe(false)
    expect(emojiPattern.test(microMazeRelayManifest.name)).toBe(false)
    expect(emojiPattern.test(microMazeRelayManifest.description)).toBe(false)

    expect(microMazeRelayManifest.tutorial?.length).toBe(3)

    for (const step of microMazeRelayManifest.tutorial ?? []) {
      expect(emojiPattern.test(step.text)).toBe(false)
      expect(step.image).toMatch(/^\/images\/micro-maze-relay\/tutorial-\d\.webp$/)
    }

    expect(microMazeRelayManifest.sandboxActions).toEqual([
      { id: "toggle-bot-autopilot", label: "Toggle Bot Auto-Run" },
    ])
  })

  it("sanitizes lobby settings with safe defaults", () => {
    expect(resolveStageCount({})).toBe(5)
    expect(resolveStageCount({ stages: "3" })).toBe(3)
    expect(resolveStageCount({ stages: 7 })).toBe(7)
    expect(resolveStageCount({ stages: "99" })).toBe(5)

    expect(resolveDifficulty({})).toBe("normal")
    expect(resolveDifficulty({ difficulty: "easy" })).toBe("easy")
    expect(resolveDifficulty({ difficulty: "hard" })).toBe("hard")
    expect(resolveDifficulty({ difficulty: "impossible" })).toBe("normal")

    expect(resolveDurationSec({})).toBe(55)
    expect(resolveDurationSec({ duration: "45" })).toBe(45)
    expect(resolveDurationSec({ duration: 65 })).toBe(65)
    expect(resolveDurationSec({ duration: "120" })).toBe(55)

    expect(resolveFinishMode({})).toBe("final-sprint")
    expect(resolveFinishMode({ finishMode: "full-clock" })).toBe("full-clock")
    expect(resolveFinishMode({ finishMode: "final-sprint" })).toBe(
      "final-sprint",
    )
    expect(resolveFinishMode({ finishMode: "bogus" })).toBe("final-sprint")
  })
})

describe("micro-maze-relay deterministic maze generator", () => {
  it("produces identical stage layouts for the same seed", () => {
    const a = generateRelayStages(424242, 5, "normal")
    const b = generateRelayStages(424242, 5, "normal")
    const c = generateRelayStages(999999, 5, "normal")

    expect(a).toEqual(b)
    expect(a).not.toEqual(c)
  })

  it("generates solvable stages with symmetric walls, speed pads, and real shortcut gates across counts and difficulties", () => {
    const counts = [3, 5, 7]
    const diffs = ["easy", "normal", "hard"] as const

    for (const count of counts) {
      for (const diff of diffs) {
        for (let seed = 100; seed < 110; seed += 1) {
          const stages = generateRelayStages(seed * 31 + count, count, diff)

          expect(stages.length).toBe(count)

          for (const stage of stages) {
            expect(stage.cells.length).toBe(stage.width * stage.height)

            // Wall symmetry check.
            for (let y = 0; y < stage.height; y += 1) {
              for (let x = 0; x < stage.width; x += 1) {
                const mask = stage.cells[getCellIndex(stage.width, x, y)]

                for (const dir of DIRECTIONS) {
                  const nx = x + DIR_DX[dir]
                  const ny = y + DIR_DY[dir]

                  if (nx >= 0 && ny >= 0 && nx < stage.width && ny < stage.height) {
                    const nMask = stage.cells[getCellIndex(stage.width, nx, ny)]
                    const hasA = (mask & DIR_BIT[dir]) !== 0
                    const hasB = (nMask & DIR_BIT[DIR_OPPOSITE[dir]]) !== 0

                    expect(hasA).toBe(hasB)
                  }
                }
              }
            }

            // Open non-key route is always 100% solvable.
            const lockedDists = computeBfsDistances(stage, false)
            const startDist =
              lockedDists[getCellIndex(stage.width, stage.start.x, stage.start.y)]

            expect(startDist).toBeGreaterThan(0)
            expect(startDist).toBe(stage.baseShortestDist)

            const path = findShortestPath(stage, {
              from: stage.start,
              to: stage.exit,
              unlockedGate: false,
            })

            expect(path.length).toBe(startDist + 1)

            for (let i = 1; i < path.length; i += 1) {
              expect(
                canMoveBetween(stage, {
                  from: path[i - 1],
                  to: path[i],
                  unlockedGate: false,
                }),
              ).toBe(true)
            }

            // Speed pads appear on stages 2+ and never overlap start, exit, or key.
            if (stage.index >= 1) {
              expect(stage.speedPads.length).toBeGreaterThanOrEqual(1)
            }

            for (const pad of stage.speedPads) {
              expect(isSameCell(pad, stage.start)).toBe(false)
              expect(isSameCell(pad, stage.exit)).toBe(false)

              if (stage.keyCell !== null) {
                expect(isSameCell(pad, stage.keyCell)).toBe(false)
              }
            }

            // Stages 3+ have a real shortcut gate that strictly reduces BFS distance and separates key from gate.
            if (stage.index >= 2) {
              expect(stage.keyCell).not.toBeNull()
              expect(stage.gateEdge).not.toBeNull()
              expect(stage.shortcutShortestDist).toBeLessThan(
                stage.baseShortestDist,
              )

              if (stage.gateEdge !== null && stage.keyCell !== null) {
                const a = { x: stage.gateEdge.x, y: stage.gateEdge.y }
                const b = getGateOtherCell(stage.gateEdge)
                const manhattanA =
                  Math.abs(stage.keyCell.x - a.x) +
                  Math.abs(stage.keyCell.y - a.y)
                const manhattanB =
                  Math.abs(stage.keyCell.x - b.x) +
                  Math.abs(stage.keyCell.y - b.y)

                expect(Math.min(manhattanA, manhattanB)).toBeGreaterThanOrEqual(
                  1,
                )

                expect(
                  canMoveBetween(stage, { from: a, to: b, unlockedGate: false }),
                ).toBe(false)
                expect(
                  canMoveBetween(stage, { from: a, to: b, unlockedGate: true }),
                ).toBe(true)
              }
            }
          }
        }
      }
    }
  })

  it("generates varied, non-trivial mazes with zero 2x2 plazas, interior routing, real forks, straightaway speed pads, off-path shortcut keys, and clear difficulty scaling", () => {
    const sampleLine = Array.from({ length: 10 }, (_, x) => ({ x, y: 0 }))
    const defaultSim = estimateRouteTimeSec(sampleLine, [{ x: 1, y: 0 }], {
      includeCarryover: true,
    })
    const explicitSim = estimateRouteTimeSec(sampleLine, [{ x: 1, y: 0 }], {
      baseSpeed: BASE_MOVE_SPEED,
      boostMultiplier: BOOST_MULTIPLIER,
      boostDurationSec: BOOST_DURATION_SEC,
      includeCarryover: true,
    })

    expect(defaultSim).toEqual(explicitSim)

    const diffs = ["easy", "normal", "hard"] as const
    const avgDist: Record<(typeof diffs)[number], number> = {
      easy: 0,
      normal: 0,
      hard: 0,
    }
    const avgDeadEnds: Record<(typeof diffs)[number], number> = {
      easy: 0,
      normal: 0,
      hard: 0,
    }
    const avgForks: Record<(typeof diffs)[number], number> = {
      easy: 0,
      normal: 0,
      hard: 0,
    }

    for (const diff of diffs) {
      let stageCountTotal = 0
      let straightShots = 0
      let open2x2 = 0
      let nonSavingKeys = 0
      let keyOnMainPath = 0
      let keyTooCloseToStart = 0
      let keyTooCloseToGate = 0
      let keyVisuallyNearGate = 0
      let sumGateDist = 0
      let keyTimeWins = 0
      let severeKeyTraps = 0
      let severeKeyBlowouts = 0
      let wideStages = 0
      let wideStagesWithDeepTrap = 0
      let gateNextToExit = 0
      let keyTotal = 0
      let cornerPads = 0
      let padBeforeWallTurn = 0
      let padNearStart = 0
      let padNearExit = 0
      let mainPadTotal = 0
      let decoyPadCount = 0
      let eligibleDecoyStages = 0
      let ineligibleDecoyPads = 0
      let twoPadStages = 0
      let twoPadGatedStages = 0
      let keyRouteBothPads = 0
      let closePadPairs = 0
      let sameRowStartExit = 0
      let perimeterHighways = 0
      let normalStage1Total = 0
      let normalStage1Pass = 0
      let totalBaseDist = 0
      let totalDeadEnds = 0
      let totalForks = 0

      for (let seed = 1; seed <= 100; seed += 1) {
        const stages = generateRelayStages(seed * 97 + 13, 5, diff)

        for (const stage of stages) {
          stageCountTotal += 1
          totalBaseDist += stage.baseShortestDist

          const path = findShortestPath(stage, {
            from: stage.start,
            to: stage.exit,
            unlockedGate: false,
          })
          const routing = analyzePathRouting(stage, path)
          const minInteriorCells = Math.max(
            2,
            Math.floor((stage.width - 2) * 0.6),
          )
          const maxPerimRun = Math.max(4, Math.ceil(stage.width * 0.55))

          totalForks += routing.realForks

          if (
            routing.interiorCells < minInteriorCells ||
            routing.maxConsecutivePerimeter > maxPerimRun
          ) {
            perimeterHighways += 1
          }

          if (diff === "normal" && stage.index === 0) {
            normalStage1Total += 1

            if (
              routing.realForks >= 2 &&
              routing.interiorCells >= 3 &&
              routing.maxConsecutivePerimeter <= 4
            ) {
              normalStage1Pass += 1
            }
          }

          if (stage.start.y === stage.exit.y) {
            sameRowStartExit += 1
          }

          if (stage.baseShortestDist < stage.width + 2 || routing.turns < 2) {
            straightShots += 1
          }

          for (let y = 0; y < stage.height - 1; y += 1) {
            for (let x = 0; x < stage.width - 1; x += 1) {
              const eOpen =
                (stage.cells[getCellIndex(stage.width, x, y)] &
                  DIR_BIT.E) ===
                0
              const sOpen =
                (stage.cells[getCellIndex(stage.width, x, y)] &
                  DIR_BIT.S) ===
                0
              const seOpen =
                (stage.cells[getCellIndex(stage.width, x + 1, y)] &
                  DIR_BIT.S) ===
                0
              const esOpen =
                (stage.cells[getCellIndex(stage.width, x, y + 1)] &
                  DIR_BIT.E) ===
                0

              if (eOpen && sOpen && seOpen && esOpen) {
                open2x2 += 1
              }
            }
          }

          for (let y = 0; y < stage.height; y += 1) {
            for (let x = 0; x < stage.width; x += 1) {
              const mask = stage.cells[getCellIndex(stage.width, x, y)]
              let walls = 0

              for (const dir of DIRECTIONS) {
                if ((mask & DIR_BIT[dir]) !== 0) {
                  walls += 1
                }
              }

              if (walls === 3) {
                totalDeadEnds += 1
              }
            }
          }

          if (stage.width >= 9) {
            const deadEndStats = analyzeDeadEndBranches(
              stage,
              path,
              stage.keyCell,
            )

            wideStages += 1

            if (deadEndStats.deepTraps >= 1) {
              wideStagesWithDeepTrap += 1
            }
          }

          if (stage.keyCell !== null && stage.gateEdge !== null) {
            const { keyCell, gateEdge } = stage
            const lockedFromStart = computeBfsDistancesFrom(
              stage,
              stage.start,
              false,
            )
            const lockedToExit = computeBfsDistances(stage, false)
            const fromKey = computeBfsDistancesFrom(stage, keyCell, false)
            const keyIdx = getCellIndex(stage.width, keyCell.x, keyCell.y)
            const gateOther = getGateOtherCell(gateEdge)
            const gateAIdx = getCellIndex(stage.width, gateEdge.x, gateEdge.y)
            const gateBIdx = getCellIndex(stage.width, gateOther.x, gateOther.y)
            const startToKey = lockedFromStart[keyIdx]
            const nearestGateDist = Math.min(fromKey[gateAIdx], fromKey[gateBIdx])
            const manhattanGate = Math.min(
              Math.abs(keyCell.x - gateEdge.x) +
                Math.abs(keyCell.y - gateEdge.y),
              Math.abs(keyCell.x - gateOther.x) +
                Math.abs(keyCell.y - gateOther.y),
            )
            const toKeyPath = findShortestPath(stage, {
              from: stage.start,
              to: keyCell,
              unlockedGate: false,
            })
            const keyToExitPath = findShortestPath(stage, {
              from: keyCell,
              to: stage.exit,
              unlockedGate: true,
            })
            const fullKeyPath = [...toKeyPath, ...keyToExitPath.slice(1)]
            const openTime = estimateRouteTimeSec(path, stage.speedPads, {
              includeCarryover: true,
            })
            const keyTime = estimateRouteTimeSec(fullKeyPath, stage.speedPads, {
              includeCarryover: true,
            })
            const effTimeAdvSec =
              openTime.effectiveTimeSec - keyTime.effectiveTimeSec

            keyTotal += 1
            sumGateDist += nearestGateDist

            if (stage.keyAndGateShortestDist >= stage.baseShortestDist) {
              nonSavingKeys += 1
            }

            if (effTimeAdvSec > 0.02) {
              keyTimeWins += 1
            }

            if (effTimeAdvSec < -0.75) {
              severeKeyTraps += 1
            }

            if (effTimeAdvSec > 1) {
              severeKeyBlowouts += 1
            }

            if (manhattanGate <= 2) {
              keyVisuallyNearGate += 1
            }

            // Flag keys lying on ANY tied optimal bypass route, not just one path.
            if (startToKey + lockedToExit[keyIdx] === stage.baseShortestDist) {
              keyOnMainPath += 1
            }

            if (startToKey < Math.max(3, Math.floor(stage.baseShortestDist * 0.2))) {
              keyTooCloseToStart += 1
            }

            if (nearestGateDist < 3) {
              keyTooCloseToGate += 1
            }

            if (Math.min(lockedToExit[gateAIdx], lockedToExit[gateBIdx]) <= 1) {
              gateNextToExit += 1
            }
          }

          const padPathIndices: number[] = []
          const keyPathSet = new Set<number>()

          if (stage.keyCell !== null && stage.gateEdge !== null) {
            const toKey = findShortestPath(stage, {
              from: stage.start,
              to: stage.keyCell,
              unlockedGate: false,
            })
            const keyToExit = findShortestPath(stage, {
              from: stage.keyCell,
              to: stage.exit,
              unlockedGate: true,
            })

            for (const c of [...toKey, ...keyToExit.slice(1)]) {
              keyPathSet.add(getCellIndex(stage.width, c.x, c.y))
            }
          }

          const isDecoyEligible =
            (diff === "hard" && stage.index >= 2) ||
            (diff === "normal" && stage.index === 4)

          if (isDecoyEligible) {
            eligibleDecoyStages += 1
          }

          let padsOnKeyRoute = 0

          for (const pad of stage.speedPads) {
            const idx = path.findIndex((cell) => isSameCell(cell, pad))
            const padIdxFlat = getCellIndex(stage.width, pad.x, pad.y)

            if (idx === -1) {
              decoyPadCount += 1

              if (!isDecoyEligible) {
                ineligibleDecoyPads += 1
              }

              expect(keyPathSet.has(padIdxFlat)).toBe(false)
              expect(isSameCell(pad, stage.start)).toBe(false)
              expect(isSameCell(pad, stage.exit)).toBe(false)

              if (stage.keyCell !== null) {
                expect(isSameCell(pad, stage.keyCell)).toBe(false)
              }

              if (stage.gateEdge !== null) {
                const gateA = { x: stage.gateEdge.x, y: stage.gateEdge.y }
                const gateB = getGateOtherCell(stage.gateEdge)

                expect(isSameCell(pad, gateA)).toBe(false)
                expect(isSameCell(pad, gateB)).toBe(false)
              }

              // Confirm decoy sits >= 3 cells deep off both routes and never saves time even with early trigger radius.
              const distFromDecoy = computeBfsDistancesFrom(stage, pad, false)
              let minEntrySteps = Infinity

              for (const cell of path) {
                const d =
                  distFromDecoy[getCellIndex(stage.width, cell.x, cell.y)]

                if (d >= 0 && d < minEntrySteps) {
                  minEntrySteps = d
                }
              }

              for (const flatIdx of keyPathSet) {
                const d = distFromDecoy[flatIdx]

                if (d >= 0 && d < minEntrySteps) {
                  minEntrySteps = d
                }
              }

              expect(minEntrySteps).toBeGreaterThanOrEqual(3)

              const effectiveLeg = Math.max(0, minEntrySteps - SPEED_PAD_RADIUS)
              const boostSpeed = BASE_MOVE_SPEED * BOOST_MULTIPLIER
              const inSec = effectiveLeg / BASE_MOVE_SPEED
              const outBoostDist = Math.min(
                effectiveLeg,
                boostSpeed * BOOST_DURATION_SEC,
              )
              const outBoostSec = outBoostDist / boostSpeed
              const outWalkSec = (effectiveLeg - outBoostDist) / BASE_MOVE_SPEED
              const detourSec = inSec + outBoostSec + outWalkSec
              const leftoverBoostSec = Math.max(
                0,
                BOOST_DURATION_SEC - outBoostSec,
              )
              const maxCarrySavingSec =
                leftoverBoostSec * (BOOST_MULTIPLIER - 1)

              expect(detourSec).toBeGreaterThan(maxCarrySavingSec)

              continue
            }

            mainPadTotal += 1
            padPathIndices.push(idx)

            if (idx <= 1) {
              padNearStart += 1
            }

            if (path.length - 1 - idx <= 2) {
              padNearExit += 1
            }

            if (keyPathSet.has(padIdxFlat)) {
              padsOnKeyRoute += 1
            }

            let runwayAfter = 0

            if (idx > 0 && idx < path.length - 1) {
              const dx1 = path[idx].x - path[idx - 1].x
              const dy1 = path[idx].y - path[idx - 1].y
              const dx2 = path[idx + 1].x - path[idx].x
              const dy2 = path[idx + 1].y - path[idx].y

              if (dx1 !== dx2 || dy1 !== dy2) {
                cornerPads += 1
              } else {
                runwayAfter = 1

                for (let j = idx + 1; j < path.length - 1; j += 1) {
                  if (
                    path[j + 1].x - path[j].x === dx1 &&
                    path[j + 1].y - path[j].y === dy1
                  ) {
                    runwayAfter += 1
                  } else {
                    break
                  }
                }
              }
            }

            if (runwayAfter <= 1) {
              padBeforeWallTurn += 1
            }
          }

          if (padPathIndices.length >= 2) {
            padPathIndices.sort((a, b) => a - b)
            twoPadStages += 1

            if (padPathIndices[1] - padPathIndices[0] < 5) {
              closePadPairs += 1
            }
          }

          if (keyPathSet.size > 0 && stage.speedPads.length >= 2) {
            twoPadGatedStages += 1

            if (padsOnKeyRoute >= 2) {
              keyRouteBothPads += 1
            }
          }
        }
      }

      avgDist[diff] = totalBaseDist / stageCountTotal
      avgDeadEnds[diff] = totalDeadEnds / stageCountTotal
      avgForks[diff] = totalForks / stageCountTotal

      expect(open2x2).toBe(0)
      expect(nonSavingKeys).toBe(0)
      expect(straightShots).toBe(0)
      expect(perimeterHighways / stageCountTotal).toBeLessThanOrEqual(0.02)
      expect(cornerPads / mainPadTotal).toBeLessThanOrEqual(0.15)
      expect(keyOnMainPath / keyTotal).toBeLessThanOrEqual(0.15)
      expect(keyTooCloseToStart / keyTotal).toBeLessThanOrEqual(0.1)
      expect(keyTooCloseToGate / keyTotal).toBeLessThanOrEqual(0.1)
      expect(keyVisuallyNearGate / keyTotal).toBeLessThanOrEqual(
        diff === "easy" ? 0.14 : 0.05,
      )
      expect(severeKeyTraps / keyTotal).toBeLessThanOrEqual(0.15)
      expect(severeKeyBlowouts / keyTotal).toBeLessThanOrEqual(0.15)
      expect(sameRowStartExit).toBe(0)
      expect(gateNextToExit / keyTotal).toBeLessThanOrEqual(0.05)

      if (diff !== "easy") {
        expect(sumGateDist / keyTotal).toBeGreaterThanOrEqual(5)
        expect(keyTimeWins / keyTotal).toBeGreaterThanOrEqual(0.42)
        expect(keyTimeWins / keyTotal).toBeLessThanOrEqual(0.78)
        expect(wideStagesWithDeepTrap / wideStages).toBeGreaterThanOrEqual(0.85)
      }

      expect(ineligibleDecoyPads).toBe(0)

      if (diff === "easy") {
        expect(decoyPadCount).toBe(0)
      } else if (diff === "normal") {
        expect(decoyPadCount / eligibleDecoyStages).toBeGreaterThanOrEqual(0.65)
      } else {
        expect(decoyPadCount / eligibleDecoyStages).toBeGreaterThanOrEqual(0.75)
      }

      expect(padBeforeWallTurn / mainPadTotal).toBeLessThanOrEqual(0.45)
      expect(padNearStart / mainPadTotal).toBeLessThanOrEqual(0.02)
      expect(padNearExit / mainPadTotal).toBeLessThanOrEqual(0.03)
      expect(closePadPairs / twoPadStages).toBeLessThanOrEqual(0.1)
      expect(keyRouteBothPads / twoPadGatedStages).toBeLessThanOrEqual(0.02)

      if (diff === "normal") {
        expect(normalStage1Pass / normalStage1Total).toBeGreaterThanOrEqual(
          0.95,
        )
      }
    }

    expect(avgDist.easy).toBeLessThan(avgDist.normal)
    expect(avgDist.normal).toBeLessThan(avgDist.hard)
    expect(avgDeadEnds.easy).toBeLessThan(avgDeadEnds.normal)
    expect(avgDeadEnds.normal).toBeLessThan(avgDeadEnds.hard)
    expect(avgForks.normal).toBeGreaterThanOrEqual(2.5)
    expect(avgForks.hard).toBeGreaterThanOrEqual(2.8)
  }, 20000)
})

describe("micro-maze-relay server lifecycle, rules & awards", () => {
  it("never emits full frame inside onPlayerAction and transitions countdown -> racing -> wrapping -> endRound", () => {
    const p1 = makePlayer("s1", "c1", {
      username: "Ava",
      avatar: "bloop",
      accessory: "crown",
    })
    const harness = createHarness([p1], { stages: "3", duration: "45" })

    microMazeRelayServerPlugin.onRoundStart(harness.ctx)

    expect(harness.getInit()?.stageCount).toBe(3)
    expect(harness.getLatestFrame()?.phase).toBe("countdown")

    harness.flushNextTimeout(COUNTDOWN_DURATION_SEC * 1000)
    expect(harness.getLatestFrame()?.phase).toBe("racing")

    const frameCountBefore = harness.allEvents.filter(
      (e) => e.event === RELAY_EVENTS.frame,
    ).length

    microMazeRelayServerPlugin.onPlayerAction?.(harness.ctx, p1, {
      type: RELAY_ACTIONS.progress,
      payload: {
        stageIndex: 0,
        x: 1.5,
        y: 2.5,
        facing: 1,
        moving: true,
        wallBumps: 1,
      },
    })

    const frameCountAfter = harness.allEvents.filter(
      (e) => e.event === RELAY_EVENTS.frame,
    ).length

    expect(frameCountAfter).toBe(frameCountBefore)

    harness.firePlayTimer()
    expect(harness.getLatestFrame()?.phase).toBe("wrapping")
    expect(harness.getEndCount()).toBe(0)

    harness.flushNextTimeout(WRAP_DURATION_SEC * 1000)
    expect(harness.getEndCount()).toBe(1)
    expect(harness.isLoopCancelled()).toBe(true)
    expect(harness.isPlayTimerCancelled()).toBe(true)
  })

  it("validates payloads, clamps values, rejects spoofed instant clears, and prevents pad re-use", () => {
    const p1 = makePlayer("s1", "c1", "Leo")
    const harness = createHarness([p1], { stages: "3", duration: "55" })

    microMazeRelayServerPlugin.onRoundStart(harness.ctx)
    harness.flushNextTimeout(COUNTDOWN_DURATION_SEC * 1000)

    const [stage0] = harness.ctx.sessionState.stages

    // Malformed / NaN inputs are ignored cleanly.
    microMazeRelayServerPlugin.onPlayerAction?.(harness.ctx, p1, {
      type: RELAY_ACTIONS.progress,
      payload: {
        stageIndex: 0,
        x: Number.NaN,
        y: Number.POSITIVE_INFINITY,
        facing: 99,
        moving: "yes",
        wallBumps: -5,
      },
    })

    const runner = harness.ctx.sessionState.runners.c1

    expect(Number.isFinite(runner?.x)).toBe(true)
    expect(Number.isFinite(runner?.y)).toBe(true)
    expect(runner?.wallBumps).toBe(0)

    // Wall bump jumps are capped per packet and cannot decrease.
    microMazeRelayServerPlugin.onPlayerAction?.(harness.ctx, p1, {
      type: RELAY_ACTIONS.progress,
      payload: {
        stageIndex: 0,
        x: stage0.start.x + 0.5,
        y: stage0.start.y + 0.5,
        facing: 1,
        moving: true,
        wallBumps: 500,
      },
    })
    expect(runner?.wallBumps).toBe(10)

    microMazeRelayServerPlugin.onPlayerAction?.(harness.ctx, p1, {
      type: RELAY_ACTIONS.progress,
      payload: {
        stageIndex: 0,
        x: stage0.start.x + 0.5,
        y: stage0.start.y + 0.5,
        facing: 1,
        moving: true,
        wallBumps: 2,
      },
    })
    expect(runner?.wallBumps).toBe(10)

    // Spoofed instant clear is rejected before minimum BFS clear time.
    microMazeRelayServerPlugin.onPlayerAction?.(harness.ctx, p1, {
      type: RELAY_ACTIONS.stageClear,
      payload: { stageIndex: 0 },
    })
    expect(runner?.stageIndex).toBe(0)

    // Even after teleport-clamping to exit quickly, instant clear fails.
    if (runner !== undefined) {
      runner.x = stage0.exit.x + 0.5
      runner.y = stage0.exit.y + 0.5
    }

    microMazeRelayServerPlugin.onPlayerAction?.(harness.ctx, p1, {
      type: RELAY_ACTIONS.stageClear,
      payload: { stageIndex: 0 },
    })
    expect(runner?.stageIndex).toBe(0)

    const minMs = computeMinStageClearMs(stage0, {
      gateOrKeyUsed: false,
      usedBoost: false,
    })

    harness.advanceTicks(minMs / 1000 + 0.2, 0.1)
    microMazeRelayServerPlugin.onPlayerAction?.(harness.ctx, p1, {
      type: RELAY_ACTIONS.stageClear,
      payload: { stageIndex: 0 },
    })
    expect(runner?.stageIndex).toBe(1)

    // Stage 2 has a speed pad; hitting twice only grants boost once.
    const [, stage1] = harness.ctx.sessionState.stages

    expect(stage1.speedPads.length).toBeGreaterThanOrEqual(1)

    const [pad] = stage1.speedPads

    if (runner !== undefined) {
      runner.x = pad.x + 0.5
      runner.y = pad.y + 0.5
    }

    microMazeRelayServerPlugin.onPlayerAction?.(harness.ctx, p1, {
      type: RELAY_ACTIONS.hitBoost,
      payload: { stageIndex: 1, padIndex: 0 },
    })
    const boostAfterFirst = runner?.boostUntilMs ?? 0

    expect(boostAfterFirst).toBeGreaterThan(harness.ctx.sessionState.serverTimeMs)

    harness.advanceTicks(0.5, 0.1)
    microMazeRelayServerPlugin.onPlayerAction?.(harness.ctx, p1, {
      type: RELAY_ACTIONS.hitBoost,
      payload: { stageIndex: 1, padIndex: 0 },
    })
    expect(runner?.boostUntilMs).toBe(boostAfterFirst)
  })

  it("activates 12s Final Sprint when 1st place finishes in final-sprint mode", () => {
    const p1 = makePlayer("s1", "c1", "Mia")
    const p2 = makePlayer("s2", "c2", "Sam")
    const harness = createHarness([p1, p2], {
      stages: "3",
      duration: "55",
      finishMode: "final-sprint",
    })

    microMazeRelayServerPlugin.onRoundStart(harness.ctx)
    harness.flushNextTimeout(COUNTDOWN_DURATION_SEC * 1000)

    for (let s = 0; s < 3; s += 1) {
      const stage = harness.ctx.sessionState.stages[s]
      const path = findShortestPath(stage, {
        from: stage.start,
        to: stage.exit,
        unlockedGate: false,
      })

      walkCellPath(harness, p1, { path, stageIndex: s })
      harness.advanceTicks(1.5, 0.1)
      microMazeRelayServerPlugin.onPlayerAction?.(harness.ctx, p1, {
        type: RELAY_ACTIONS.stageClear,
        payload: { stageIndex: s },
      })
    }

    const frame = buildFramePayload(harness.ctx.sessionState)

    expect(frame.finishedCount).toBe(1)
    expect(frame.finalSprintActive).toBe(true)
    expect(frame.finalSprintLeft).not.toBeNull()
    expect(frame.finalSprintLeft ?? 99).toBeLessThanOrEqual(FINAL_SPRINT_SEC)
    expect(frame.phase).toBe("racing")
    expect(
      harness.getFeedbackEvents().some((ev) => ev.kind === "final-sprint"),
    ).toBe(true)
  })

  it("handles reconnects, late joins, and player leave cleanly", () => {
    const p1 = makePlayer("s1", "c1", "Kai")
    const p2 = makePlayer("s2", "c2", "Zoe")
    const harness = createHarness([p1], { stages: "3", duration: "45" })

    microMazeRelayServerPlugin.onRoundStart(harness.ctx)
    harness.flushNextTimeout(COUNTDOWN_DURATION_SEC * 1000)

    microMazeRelayServerPlugin.onHostReconnect?.(harness.ctx)
    expect(harness.hostEvents.map((e) => e.event)).toEqual([
      RELAY_EVENTS.init,
      RELAY_EVENTS.timer,
      RELAY_EVENTS.frame,
    ])

    microMazeRelayServerPlugin.onPlayerJoin?.(harness.ctx, p2)
    expect(
      harness.playerEvents
        .filter((e) => e.playerId === "s2")
        .map((e) => e.event),
    ).toEqual([RELAY_EVENTS.init, RELAY_EVENTS.timer, RELAY_EVENTS.frame])

    microMazeRelayServerPlugin.onPlayerReconnect?.(harness.ctx, p1)
    expect(
      harness.playerEvents
        .filter((e) => e.playerId === "s1")
        .map((e) => e.event),
    ).toEqual([RELAY_EVENTS.init, RELAY_EVENTS.timer, RELAY_EVENTS.frame])

    microMazeRelayServerPlugin.onPlayerLeave?.(harness.ctx, p2)
    expect(harness.ctx.sessionState.runners.c2?.connected).toBe(false)
  })

  it("handles full-clock mode, autopilot idle guard, anti-cheat ranges, feedback coords, reconnect state, and leave wrap", () => {
    const p1 = makePlayer("s1", "c1", "Mia")
    const p2 = makePlayer("s2", "c2", "Sam")
    // Also test full-clock mode does NOT trigger Final Sprint.
    const fullClockHarness = createHarness([p1, p2], {
      stages: "3",
      duration: "55",
      finishMode: "full-clock",
    })

    microMazeRelayServerPlugin.onRoundStart(fullClockHarness.ctx)
    fullClockHarness.flushNextTimeout(COUNTDOWN_DURATION_SEC * 1000)

    for (let s = 0; s < 3; s += 1) {
      const stage = fullClockHarness.ctx.sessionState.stages[s]
      const path = findShortestPath(stage, {
        from: stage.start,
        to: stage.exit,
        unlockedGate: false,
      })

      walkCellPath(fullClockHarness, p1, { path, stageIndex: s })
      fullClockHarness.advanceTicks(1.5, 0.1)
      microMazeRelayServerPlugin.onPlayerAction?.(fullClockHarness.ctx, p1, {
        type: RELAY_ACTIONS.stageClear,
        payload: { stageIndex: s },
      })
    }

    const fullClockFrame = buildFramePayload(fullClockHarness.ctx.sessionState)

    expect(fullClockFrame.finishedCount).toBe(1)
    expect(fullClockFrame.finalSprintActive).toBe(false)
    expect(fullClockFrame.finalSprintLeft).toBeNull()

    // Test idle autopilot packets from a previewed bot do not pin it in place.
    const bot1 = makePlayer("b1", "bot-1", "Bot One")
    const botHarness = createHarness([bot1], { stages: "3", duration: "55" })

    microMazeRelayServerPlugin.onRoundStart(botHarness.ctx)
    botHarness.flushNextTimeout(COUNTDOWN_DURATION_SEC * 1000)
    microMazeRelayServerPlugin.onHostAction?.(botHarness.ctx, {
      type: RELAY_ACTIONS.toggleBotAutopilot,
    })
    botHarness.advanceTicks(1.5, 0.1)
    const botRunner = botHarness.ctx.sessionState.runners["bot-1"]
    const xBeforeIdle = botRunner?.x ?? 0
    const yBeforeIdle = botRunner?.y ?? 0

    microMazeRelayServerPlugin.onPlayerAction?.(botHarness.ctx, bot1, {
      type: RELAY_ACTIONS.progress,
      payload: {
        stageIndex: 0,
        x: botHarness.ctx.sessionState.stages[0].start.x + 0.5,
        y: botHarness.ctx.sessionState.stages[0].start.y + 0.5,
        facing: 1,
        moving: false,
        wallBumps: 0,
      },
    })
    expect(botRunner?.x).toBe(xBeforeIdle)
    expect(botRunner?.y).toBe(yBeforeIdle)

    // Test range/order rejections and exact x/y on feedback events.
    const pKey = makePlayer("k1", "ck1", "KeyTester")
    const keyHarness = createHarness([pKey], { stages: "3", duration: "55" })

    microMazeRelayServerPlugin.onRoundStart(keyHarness.ctx)
    keyHarness.flushNextTimeout(COUNTDOWN_DURATION_SEC * 1000)
    const [, , stage2] = keyHarness.ctx.sessionState.stages
    const keyRunner = keyHarness.ctx.sessionState.runners.ck1

    if (keyRunner !== undefined && stage2.keyCell !== null && stage2.gateEdge !== null) {
      keyRunner.stageIndex = 2
      keyRunner.x = stage2.start.x + 0.5
      keyRunner.y = stage2.start.y + 0.5

      // Unlocking before picking up key fails.
      microMazeRelayServerPlugin.onPlayerAction?.(keyHarness.ctx, pKey, {
        type: RELAY_ACTIONS.unlockGate,
        payload: { stageIndex: 2 },
      })
      expect(keyRunner.gateUnlocked).toBe(false)

      // Picking up key while far away fails.
      const farDist = Math.hypot(
        keyRunner.x - (stage2.keyCell.x + 0.5),
        keyRunner.y - (stage2.keyCell.y + 0.5),
      )

      if (farDist > 1.6) {
        microMazeRelayServerPlugin.onPlayerAction?.(keyHarness.ctx, pKey, {
          type: RELAY_ACTIONS.pickupKey,
          payload: { stageIndex: 2 },
        })
        expect(keyRunner.hasKey).toBe(false)
      }

      // Invalid padIndex is ignored.
      microMazeRelayServerPlugin.onPlayerAction?.(keyHarness.ctx, pKey, {
        type: RELAY_ACTIONS.hitBoost,
        payload: { stageIndex: 2, padIndex: 99 },
      })
      expect(keyRunner.boostUntilMs).toBe(0)

      // Valid pickup emits exact x/y feedback coords.
      keyRunner.x = stage2.keyCell.x + 0.5
      keyRunner.y = stage2.keyCell.y + 0.5
      microMazeRelayServerPlugin.onPlayerAction?.(keyHarness.ctx, pKey, {
        type: RELAY_ACTIONS.pickupKey,
        payload: { stageIndex: 2 },
      })
      const pickupEvent = keyHarness
        .getFeedbackEvents()
        .find((ev) => ev.kind === "key-pickup")

      expect(pickupEvent?.x).toBe(stage2.keyCell.x + 0.5)
      expect(pickupEvent?.y).toBe(stage2.keyCell.y + 0.5)
    }

    // Test mid-race reconnect preserves state across new socket id.
    const pReconnect = makePlayer("old-sock", "rc-1", "Reconnector")
    const rcHarness = createHarness([pReconnect], { stages: "3", duration: "55" })

    microMazeRelayServerPlugin.onRoundStart(rcHarness.ctx)
    rcHarness.flushNextTimeout(COUNTDOWN_DURATION_SEC * 1000)
    const rcRunner = rcHarness.ctx.sessionState.runners["rc-1"]

    if (rcRunner !== undefined) {
      rcRunner.stageIndex = 2
      rcRunner.x = 3.4
      rcRunner.y = 2.6
      rcRunner.hasKey = true
      rcRunner.keysUsed = 1
    }

    const pReconnected = makePlayer("new-sock", "rc-1", "Reconnector")

    microMazeRelayServerPlugin.onPlayerReconnect?.(rcHarness.ctx, pReconnected)
    expect(rcRunner?.stageIndex).toBe(2)
    expect(rcRunner?.x).toBe(3.4)
    expect(rcRunner?.y).toBe(2.6)
    expect(rcRunner?.hasKey).toBe(true)
    expect(rcRunner?.keysUsed).toBe(1)

    // Test onPlayerLeave wraps race when last unfinished connected runner leaves.
    const pFin = makePlayer("f1", "fin-1", "Finisher")
    const pDrop = makePlayer("d1", "drop-1", "Dropper")
    const leaveHarness = createHarness([pFin, pDrop], {
      stages: "3",
      duration: "55",
    })

    microMazeRelayServerPlugin.onRoundStart(leaveHarness.ctx)
    leaveHarness.flushNextTimeout(COUNTDOWN_DURATION_SEC * 1000)
    const finRunner = leaveHarness.ctx.sessionState.runners["fin-1"]

    if (finRunner !== undefined) {
      finRunner.finishRank = 1
      finRunner.finishTimeMs = 12000
      finRunner.progressPct = 100
    }

    microMazeRelayServerPlugin.onPlayerLeave?.(leaveHarness.ctx, pDrop)
    expect(leaveHarness.ctx.sessionState.phase).toBe("wrapping")
  })

  it("handles 0-finisher awards fallback and excludes low-progress DNF from Clean Navigator", () => {
    const p1 = makePlayer("s1", "c1", "Sprinter")
    const p2 = makePlayer("s2", "c2", "Stalled")
    const harness = createHarness([p1, p2], { stages: "3" })

    microMazeRelayServerPlugin.onRoundStart(harness.ctx)
    const r1 = harness.ctx.sessionState.runners.c1
    const r2 = harness.ctx.sessionState.runners.c2

    if (r1 !== undefined && r2 !== undefined) {
      r1.progressPct = 65
      r1.stageSplitsMs = [4000, 5000]
      r1.wallBumps = 1

      r2.progressPct = 12
      r2.stageSplitsMs = []
      r2.wallBumps = 0
    }

    const awards = buildRelayAwards(harness.ctx.sessionState, [p1, p2])
    const champion = awards.find((a) => a.id === "maze-champion")
    const navigator = awards.find((a) => a.id === "clean-navigator")

    expect(champion?.winners.map((w) => w.clientId)).toEqual(["c1"])
    expect(champion?.winners[0]?.valueLabel).toBe("65%")
    expect(navigator?.winners.map((w) => w.clientId)).toEqual(["c1"])
    expect(navigator?.winners[0]?.valueLabel).toBe("0.5 bumps/stage")
  })

  it("enforces moveBudgetCells against zero-dt flooding, emits resync, exposes usedPads, handles late final-sprint and manual override", () => {
    const p1 = makePlayer("s1", "c1", "Flooder")
    const harness = createHarness([p1], {
      stages: "3",
      duration: "55",
      finishMode: "final-sprint",
    })

    microMazeRelayServerPlugin.onRoundStart(harness.ctx)
    harness.flushNextTimeout(COUNTDOWN_DURATION_SEC * 1000)

    const [stage0] = harness.ctx.sessionState.stages
    const runner = harness.ctx.sessionState.runners.c1
    const path = findShortestPath(stage0, {
      from: stage0.start,
      to: stage0.exit,
      unlockedGate: false,
    })

    // Zero-dt flood along a valid path cannot cross the entire maze in one tick.
    for (let i = 1; i < path.length; i += 1) {
      const cell = path[i]

      microMazeRelayServerPlugin.onPlayerAction?.(harness.ctx, p1, {
        type: RELAY_ACTIONS.progress,
        payload: {
          stageIndex: 0,
          x: cell.x + 0.5,
          y: cell.y + 0.5,
          facing: 1,
          moving: true,
          wallBumps: 0,
        },
      })
    }

    expect(runner?.stageIndex).toBe(0)
    expect(
      Math.hypot(
        (runner?.x ?? 0) - (stage0.exit.x + 0.5),
        (runner?.y ?? 0) - (stage0.exit.y + 0.5),
      ),
    ).toBeGreaterThan(0.5)

    // Rejected progress emits targeted resync to player.id.
    expect(
      harness.playerEvents.some(
        (ev) => ev.playerId === "s1" && ev.event === RELAY_EVENTS.resync,
      ),
    ).toBe(true)

    // Verify usedPads appears on PlayerFrameState.
    if (runner !== undefined) {
      runner.usedPads.add(0)
    }

    const frame = buildFramePayload(harness.ctx.sessionState)

    expect(frame.players[0]?.usedPads).toEqual([0])

    // Cross-wall interaction check: cannot pick up key through a solid hedge wall.
    const [, , stage2] = harness.ctx.sessionState.stages

    if (runner !== undefined && stage2.keyCell !== null) {
      const { keyCell } = stage2

      runner.stageIndex = 2
      runner.hasKey = false
      runner.gateUnlocked = false

      const blockedNeighbor = DIRECTIONS.map((dir) => ({
        x: keyCell.x + DIR_DX[dir],
        y: keyCell.y + DIR_DY[dir],
      })).find(
        (cand) =>
          cand.x >= 0 &&
          cand.y >= 0 &&
          cand.x < stage2.width &&
          cand.y < stage2.height &&
          !canMoveBetween(stage2, {
            from: cand,
            to: keyCell,
            unlockedGate: false,
          }),
      )

      if (blockedNeighbor !== undefined) {
        runner.x = blockedNeighbor.x + 0.5
        runner.y = blockedNeighbor.y + 0.5
        microMazeRelayServerPlugin.onPlayerAction?.(harness.ctx, p1, {
          type: RELAY_ACTIONS.pickupKey,
          payload: { stageIndex: 2 },
        })
        expect(runner.hasKey).toBe(false)
      }
    }

    // Late finish (<=12s remaining) activates finalSprintActive without extending timeLeft.
    const pLate = makePlayer("l1", "late-1", "LateFinisher")
    const pStillRacing = makePlayer("l2", "late-2", "StillRacing")
    const lateHarness = createHarness([pLate, pStillRacing], {
      stages: "3",
      duration: "55",
      finishMode: "final-sprint",
    })

    microMazeRelayServerPlugin.onRoundStart(lateHarness.ctx)
    lateHarness.flushNextTimeout(COUNTDOWN_DURATION_SEC * 1000)
    lateHarness.ctx.sessionState.timeLeft = 8
    const lateRunner = lateHarness.ctx.sessionState.runners["late-1"]

    if (lateRunner !== undefined) {
      const [, , lastStage] = lateHarness.ctx.sessionState.stages

      lateRunner.stageIndex = 2
      lateRunner.x = lastStage.exit.x + 0.5
      lateRunner.y = lastStage.exit.y + 0.5
      lateRunner.stageStartMs = -10000
      microMazeRelayServerPlugin.onPlayerAction?.(lateHarness.ctx, pLate, {
        type: RELAY_ACTIONS.stageClear,
        payload: { stageIndex: 2 },
      })
      expect(lateHarness.ctx.sessionState.finalSprintActive).toBe(true)
      expect(lateHarness.ctx.sessionState.timeLeft).toBeLessThanOrEqual(8)
    }

    // Manual override pauses autopilot steering for a previewed bot.
    const botA = makePlayer("b1", "bot-1", "Bot Override")
    const autoHarness = createHarness([botA], { stages: "3", duration: "55" })

    microMazeRelayServerPlugin.onRoundStart(autoHarness.ctx)
    autoHarness.flushNextTimeout(COUNTDOWN_DURATION_SEC * 1000)
    microMazeRelayServerPlugin.onHostAction?.(autoHarness.ctx, {
      type: RELAY_ACTIONS.toggleBotAutopilot,
    })
    const autoRunner = autoHarness.ctx.sessionState.runners["bot-1"]

    microMazeRelayServerPlugin.onPlayerAction?.(autoHarness.ctx, botA, {
      type: RELAY_ACTIONS.progress,
      payload: {
        stageIndex: 0,
        x: (autoRunner?.x ?? 0.5) + 0.05,
        y: autoRunner?.y ?? 0.5,
        facing: 1,
        moving: true,
        wallBumps: 0,
      },
    })
    expect(autoRunner?.manualOverride).toBe(true)

    // Direct 1-cell closed-wall and locked-gate rejection test (with boostRemainingMs on resync).
    const pWall = makePlayer("w1", "wall-1", "WallTester")
    const wallHarness = createHarness([pWall], { stages: "3", duration: "55" })

    microMazeRelayServerPlugin.onRoundStart(wallHarness.ctx)
    wallHarness.flushNextTimeout(COUNTDOWN_DURATION_SEC * 1000)
    const wallRunner = wallHarness.ctx.sessionState.runners["wall-1"]
    const [, , gateStage] = wallHarness.ctx.sessionState.stages

    if (wallRunner !== undefined && gateStage.gateEdge !== null) {
      wallRunner.stageIndex = 2
      wallRunner.hasKey = true
      wallRunner.gateUnlocked = false
      wallRunner.boostUntilMs = wallHarness.ctx.sessionState.serverTimeMs + 1500
      wallRunner.moveBudgetCells = 3.5

      const gateA = { x: gateStage.gateEdge.x, y: gateStage.gateEdge.y }
      const gateB = getGateOtherCell(gateStage.gateEdge)

      wallRunner.x = gateA.x + 0.5
      wallRunner.y = gateA.y + 0.5

      // Crossing locked gate edge is rejected with resync including boostRemainingMs.
      microMazeRelayServerPlugin.onPlayerAction?.(wallHarness.ctx, pWall, {
        type: RELAY_ACTIONS.progress,
        payload: {
          stageIndex: 2,
          x: gateB.x + 0.5,
          y: gateB.y + 0.5,
          facing: 1,
          moving: true,
          wallBumps: 0,
        },
      })
      expect(wallRunner.x).toBe(gateA.x + 0.5)
      expect(wallRunner.y).toBe(gateA.y + 0.5)
      const resyncEvent = wallHarness.playerEvents.find(
        (ev) => ev.playerId === "w1" && ev.event === RELAY_EVENTS.resync,
      )

      expect(resyncEvent?.payload).toMatchObject({ boostRemainingMs: 1500 })

      // After unlocking the gate, crossing succeeds.
      microMazeRelayServerPlugin.onPlayerAction?.(wallHarness.ctx, pWall, {
        type: RELAY_ACTIONS.unlockGate,
        payload: { stageIndex: 2 },
      })
      expect(wallRunner.gateUnlocked).toBe(true)

      microMazeRelayServerPlugin.onPlayerAction?.(wallHarness.ctx, pWall, {
        type: RELAY_ACTIONS.progress,
        payload: {
          stageIndex: 2,
          x: gateB.x + 0.5,
          y: gateB.y + 0.5,
          facing: 1,
          moving: true,
          wallBumps: 0,
        },
      })
      expect(wallRunner.x).toBe(gateB.x + 0.5)
      expect(wallRunner.y).toBe(gateB.y + 0.5)

      // Closed non-gate hedge wall is rejected cleanly.
      const closedNeighbor = DIRECTIONS.map((dir) => ({
        x: gateB.x + DIR_DX[dir],
        y: gateB.y + DIR_DY[dir],
      })).find(
        (cand) =>
          cand.x >= 0 &&
          cand.y >= 0 &&
          cand.x < gateStage.width &&
          cand.y < gateStage.height &&
          !canMoveBetween(gateStage, {
            from: gateB,
            to: cand,
            unlockedGate: true,
          }),
      )

      if (closedNeighbor !== undefined) {
        microMazeRelayServerPlugin.onPlayerAction?.(wallHarness.ctx, pWall, {
          type: RELAY_ACTIONS.progress,
          payload: {
            stageIndex: 2,
            x: closedNeighbor.x + 0.5,
            y: closedNeighbor.y + 0.5,
            facing: 1,
            moving: true,
            wallBumps: 0,
          },
        })
        expect(wallRunner.x).toBe(gateB.x + 0.5)
        expect(wallRunner.y).toBe(gateB.y + 0.5)
      }
    }

    // Solo finisher does not emit spurious final-sprint event before wrapping.
    const pSolo = makePlayer("solo-1", "s-solo", "Solo")
    const soloHarness = createHarness([pSolo], {
      stages: "3",
      duration: "55",
      finishMode: "final-sprint",
    })

    microMazeRelayServerPlugin.onRoundStart(soloHarness.ctx)
    soloHarness.flushNextTimeout(COUNTDOWN_DURATION_SEC * 1000)
    const soloRunner = soloHarness.ctx.sessionState.runners["s-solo"]

    if (soloRunner !== undefined) {
      const [, , lastStage] = soloHarness.ctx.sessionState.stages

      soloRunner.stageIndex = 2
      soloRunner.x = lastStage.exit.x + 0.5
      soloRunner.y = lastStage.exit.y + 0.5
      soloRunner.stageStartMs = -10000
      microMazeRelayServerPlugin.onPlayerAction?.(soloHarness.ctx, pSolo, {
        type: RELAY_ACTIONS.stageClear,
        payload: { stageIndex: 2 },
      })
      expect(soloHarness.ctx.sessionState.phase).toBe("wrapping")
      expect(
        soloHarness
          .getFeedbackEvents()
          .some((ev) => ev.kind === "final-sprint"),
      ).toBe(false)
    }
  })

  it("builds tie-safe multi-winner awards with avatar and accessory", () => {
    const p1 = makePlayer("s1", "c1", {
      username: "Aria",
      avatar: "bloop",
      accessory: "crown",
    })
    const p2 = makePlayer("s2", "c2", {
      username: "Noah",
      avatar: "foxy",
      accessory: "shades",
    })
    const harness = createHarness([p1, p2], { stages: "3" })

    microMazeRelayServerPlugin.onRoundStart(harness.ctx)
    const r1 = harness.ctx.sessionState.runners.c1
    const r2 = harness.ctx.sessionState.runners.c2

    if (r1 !== undefined && r2 !== undefined) {
      r1.finishTimeMs = 15200
      r1.finishRank = 1
      r1.progressPct = 100
      r1.stageSplitsMs = [4200, 5100, 5900]
      r1.fastestSplitMs = 4200
      r1.keysUsed = 1
      r1.wallBumps = 0

      r2.finishTimeMs = 15200
      r2.finishRank = 2
      r2.progressPct = 100
      r2.stageSplitsMs = [4800, 4200, 6200]
      r2.fastestSplitMs = 4200
      r2.keysUsed = 1
      r2.wallBumps = 2
    }

    const awards = buildRelayAwards(harness.ctx.sessionState, [p1, p2])
    const champion = awards.find((a) => a.id === "maze-champion")
    const sprinter = awards.find((a) => a.id === "lightning-sprinter")
    const keyholder = awards.find((a) => a.id === "master-keyholder")
    const navigator = awards.find((a) => a.id === "clean-navigator")

    expect(champion?.winners.length).toBe(2)
    expect(champion?.winners[0]).toMatchObject({
      clientId: "c1",
      avatar: "bloop",
      accessory: "crown",
    })
    expect(sprinter?.winners.length).toBe(2)
    expect(keyholder?.winners.length).toBe(2)
    expect(navigator?.winners.length).toBe(1)
    expect(navigator?.winners[0]?.clientId).toBe("c1")

    const emojiPattern = /\p{Extended_Pictographic}/u

    for (const award of awards) {
      expect(award.icon.startsWith("/images/micro-maze-relay/")).toBe(true)
      expect(emojiPattern.test(award.title)).toBe(false)
      expect(emojiPattern.test(award.subtitle ?? "")).toBe(false)
    }
  })

  it("logs each player's route and time per stage without names", () => {
    const keyPlayer = makePlayer("s1", "c1", "Aria")
    const bypassPlayer = makePlayer("s2", "c2", "Noah")
    const idlePlayer = makePlayer("s3", "c3", "Mina")
    const harness = createHarness([keyPlayer, bypassPlayer, idlePlayer], {
      stages: "3",
      duration: "65",
      finishMode: "full-clock",
    })
    const random = vi.spyOn(Math, "random").mockReturnValue(0.42)
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined)

    try {
      microMazeRelayServerPlugin.onRoundStart(harness.ctx)
      harness.flushNextTimeout(COUNTDOWN_DURATION_SEC * 1000)

      const { sessionState } = harness.ctx

      for (const stage of sessionState.stages) {
        const bypass = findShortestPath(stage, {
          from: stage.start,
          to: stage.exit,
          unlockedGate: false,
        })
        const { keyCell } = stage
        const keyRoute =
          keyCell === null
            ? bypass
            : [
                ...findShortestPath(stage, {
                  from: stage.start,
                  to: keyCell,
                  unlockedGate: false,
                }),
                ...findShortestPath(stage, {
                  from: keyCell,
                  to: stage.exit,
                  unlockedGate: true,
                }).slice(1),
              ]

        for (const [player, path] of [
          [keyPlayer, keyRoute],
          [bypassPlayer, bypass],
        ] as const) {
          walkCellPath(harness, player, { path, stageIndex: stage.index })
          microMazeRelayServerPlugin.onPlayerAction?.(harness.ctx, player, {
            type: RELAY_ACTIONS.stageClear,
            payload: { stageIndex: stage.index },
          })
        }
      }

      expect(info).not.toHaveBeenCalled()
      harness.firePlayTimer()
      expect(info).toHaveBeenCalledTimes(1)

      const line = String(info.mock.calls[0][0])
      const report = JSON.parse(
        line.replace("[micro-maze-relay] round-report ", ""),
      ) as ReturnType<typeof buildRoundReport>

      expect(line).not.toMatch(/Aria|Noah|Mina|"c[123]"/u)
      expect(report).toMatchObject({
        seed: sessionState.seed,
        stageCount: 3,
        finishMode: "full-clock",
      })

      const [keyRow, bypassRow, idleRow] = report.players

      expect(keyRow.stages.map((s) => s.route)).toEqual([
        "no-gate",
        "no-gate",
        "key",
      ])
      expect(bypassRow.stages.map((s) => s.route)).toEqual([
        "no-gate",
        "no-gate",
        "bypass",
      ])
      expect(keyRow.stages.map((s) => s.timeMs)).toEqual(
        sessionState.runners.c1?.stageSplitsMs,
      )
      expect(keyRow.finishTimeMs).not.toBeNull()
      expect(idleRow.finishTimeMs).toBeNull()
      expect(idleRow.stages).toHaveLength(1)
      expect(idleRow.stages[0]).toMatchObject({ stage: 1, cleared: false })
      expect(idleRow.stages[0].timeMs).toBeGreaterThan(0)

      // A player stopped on the gate stage shows how far they got with the key.
      const idleRunner = sessionState.runners.c3

      if (idleRunner !== undefined) {
        idleRunner.stageIndex = 2
        expect(buildRoundReport(sessionState).players[2].stages[0].route).toBe(
          "undecided",
        )
        idleRunner.hasKey = true
        expect(buildRoundReport(sessionState).players[2].stages[0].route).toBe(
          "key-unused",
        )
      }
    } finally {
      random.mockRestore()
      info.mockRestore()
    }
  })

  it("drives bot autopilot across all stages to finish and trigger wrapping", () => {
    const bots = [
      makePlayer("b1", "bot-1", "Bot Alpha"),
      makePlayer("b2", "bot-2", "Bot Beta"),
      makePlayer("b3", "bot-3", "Bot Gamma"),
    ]
    const harness = createHarness(bots, { stages: "5", duration: "65" })

    microMazeRelayServerPlugin.onRoundStart(harness.ctx)
    harness.flushNextTimeout(COUNTDOWN_DURATION_SEC * 1000)

    microMazeRelayServerPlugin.onHostAction?.(harness.ctx, {
      type: RELAY_ACTIONS.toggleBotAutopilot,
    })
    expect(harness.ctx.sessionState.botAutopilot).toBe(true)

    harness.advanceTicks(65, 0.1)

    const frame = buildFramePayload(harness.ctx.sessionState)

    expect(frame.finishedCount).toBe(3)
    expect(frame.phase).toBe("wrapping")

    const totalKeysUsed = Object.values(
      harness.ctx.sessionState.runners,
    ).reduce((sum, r) => sum + (r?.keysUsed ?? 0), 0)

    expect(totalKeysUsed).toBeGreaterThan(0)

    harness.flushNextTimeout(WRAP_DURATION_SEC * 1000)
    expect(harness.getEndCount()).toBe(1)
  })
})

describe("micro-maze-relay headless 3-bot simulation", () => {
  it("survives random, greedy, and careful bots and terminates cleanly with fair awards", () => {
    const randomBot = makePlayer("r1", "sim-random", {
      username: "RandomBot",
      avatar: "crumb",
      accessory: "bowtie",
    })
    const greedyBot = makePlayer("g1", "sim-greedy", {
      username: "GreedyBot",
      avatar: "paddles",
      accessory: "shades",
    })
    const carefulBot = makePlayer("c1", "sim-careful", {
      username: "CarefulBot",
      avatar: "bloop",
      accessory: "crown",
    })
    const players = [randomBot, greedyBot, carefulBot]
    const harness = createHarness(players, {
      stages: "3",
      difficulty: "normal",
      duration: "55",
      finishMode: "final-sprint",
    })

    microMazeRelayServerPlugin.onRoundStart(harness.ctx)
    harness.flushNextTimeout(COUNTDOWN_DURATION_SEC * 1000)

    // Precompute careful bot's optimal path per stage (using key shortcut when available).
    const carefulPaths = harness.ctx.sessionState.stages.map((stage) => {
      if (stage.keyCell !== null && stage.gateEdge !== null) {
        const toKey = findShortestPath(stage, {
          from: stage.start,
          to: stage.keyCell,
          unlockedGate: false,
        })
        const toExit = findShortestPath(stage, {
          from: stage.keyCell,
          to: stage.exit,
          unlockedGate: true,
        })

        return [...toKey, ...toExit.slice(1)]
      }

      return findShortestPath(stage, {
        from: stage.start,
        to: stage.exit,
        unlockedGate: false,
      })
    })
    let carefulStage = 0
    let carefulStep = 1

    for (let tick = 0; tick < 550; tick += 1) {
      if (harness.ctx.sessionState.phase !== "racing") {
        break
      }

      harness.tick(0.1)

      // Random bot sends chaotic valid and invalid payloads.
      const randomActions = [
        {
          type: RELAY_ACTIONS.progress,
          payload: {
            stageIndex: tick % 5,
            x: (tick * 3.7) % 20 - 5,
            y: tick % 11 === 0 ? Number.NaN : (tick * 2.1) % 10,
            facing: tick % 2 === 0 ? 1 : -1,
            moving: tick % 3 !== 0,
            wallBumps: tick % 4 === 0 ? -1 : tick % 50,
          },
        },
        { type: RELAY_ACTIONS.pickupKey, payload: { stageIndex: 0 } },
        { type: RELAY_ACTIONS.unlockGate, payload: null },
        {
          type: RELAY_ACTIONS.hitBoost,
          payload: { stageIndex: 0, padIndex: tick % 4 },
        },
        { type: RELAY_ACTIONS.stageClear, payload: { stageIndex: tick % 3 } },
      ]

      microMazeRelayServerPlugin.onPlayerAction?.(
        harness.ctx,
        randomBot,
        randomActions[tick % randomActions.length],
      )

      // Greedy bot tries to spam instant clears, boosts, and huge bump counts.
      const gRunner = harness.ctx.sessionState.runners[greedyBot.clientId]
      const gStageIdx = Math.min(gRunner?.stageIndex ?? 0, 2)
      const gStage = harness.ctx.sessionState.stages[gStageIdx]

      microMazeRelayServerPlugin.onPlayerAction?.(harness.ctx, greedyBot, {
        type: RELAY_ACTIONS.progress,
        payload: {
          stageIndex: gStageIdx,
          x: gStage.exit.x + 0.5,
          y: gStage.exit.y + 0.5,
          facing: 1,
          moving: true,
          wallBumps: 9999,
        },
      })
      microMazeRelayServerPlugin.onPlayerAction?.(harness.ctx, greedyBot, {
        type: RELAY_ACTIONS.hitBoost,
        payload: { stageIndex: gStageIdx, padIndex: 0 },
      })
      microMazeRelayServerPlugin.onPlayerAction?.(harness.ctx, greedyBot, {
        type: RELAY_ACTIONS.stageClear,
        payload: { stageIndex: gStageIdx },
      })

      // Careful bot follows valid BFS cells step-by-step and uses keys + pads cleanly.
      const cRunner = harness.ctx.sessionState.runners[carefulBot.clientId]

      if (cRunner?.finishRank === null && carefulStage < 3) {
        const cStage = harness.ctx.sessionState.stages[carefulStage]
        const path = carefulPaths[carefulStage]

        if (tick % 3 === 0 && carefulStep < path.length) {
          const cell = path[carefulStep]

          microMazeRelayServerPlugin.onPlayerAction?.(harness.ctx, carefulBot, {
            type: RELAY_ACTIONS.progress,
            payload: {
              stageIndex: carefulStage,
              x: cell.x + 0.5,
              y: cell.y + 0.5,
              facing: 1,
              moving: true,
              wallBumps: 0,
            },
          })

          if (cStage.keyCell !== null && isSameCell(cell, cStage.keyCell)) {
            microMazeRelayServerPlugin.onPlayerAction?.(
              harness.ctx,
              carefulBot,
              {
                type: RELAY_ACTIONS.pickupKey,
                payload: { stageIndex: carefulStage },
              },
            )
          }

          if (cStage.gateEdge !== null) {
            const other = getGateOtherCell(cStage.gateEdge)

            if (
              isSameCell(cell, { x: cStage.gateEdge.x, y: cStage.gateEdge.y }) ||
              isSameCell(cell, other)
            ) {
              microMazeRelayServerPlugin.onPlayerAction?.(
                harness.ctx,
                carefulBot,
                {
                  type: RELAY_ACTIONS.unlockGate,
                  payload: { stageIndex: carefulStage },
                },
              )
            }
          }

          const padIdx = cStage.speedPads.findIndex((pad) =>
            isSameCell(pad, cell),
          )

          if (padIdx >= 0) {
            microMazeRelayServerPlugin.onPlayerAction?.(
              harness.ctx,
              carefulBot,
              {
                type: RELAY_ACTIONS.hitBoost,
                payload: { stageIndex: carefulStage, padIndex: padIdx },
              },
            )
          }

          carefulStep += 1
        }

        if (carefulStep >= path.length) {
          microMazeRelayServerPlugin.onPlayerAction?.(harness.ctx, carefulBot, {
            type: RELAY_ACTIONS.stageClear,
            payload: { stageIndex: carefulStage },
          })

          if (cRunner.stageIndex > carefulStage) {
            carefulStage = cRunner.stageIndex
            carefulStep = 1
          }
        }
      }
    }

    // All coordinates and progress remain finite.
    for (const runner of Object.values(harness.ctx.sessionState.runners)) {
      expect(Number.isFinite(runner?.x)).toBe(true)
      expect(Number.isFinite(runner?.y)).toBe(true)
      expect(Number.isFinite(runner?.progressPct)).toBe(true)
    }

    const carefulRunner = harness.ctx.sessionState.runners[carefulBot.clientId]
    const greedyRunner = harness.ctx.sessionState.runners[greedyBot.clientId]

    expect(carefulRunner?.finishRank).not.toBeNull()
    expect(carefulRunner?.keysUsed).toBeGreaterThanOrEqual(1)
    expect(carefulRunner?.wallBumps).toBe(0)

    // Greedy teleport spam cannot clear stages or beat CarefulBot.
    expect(greedyRunner?.stageIndex).toBe(0)
    expect(greedyRunner?.finishRank).toBeNull()
    expect(greedyRunner?.keysUsed).toBe(0)

    if (harness.ctx.sessionState.phase === "racing") {
      harness.firePlayTimer()
    }

    expect(harness.ctx.sessionState.phase).toBe("wrapping")
    harness.flushNextTimeout(WRAP_DURATION_SEC * 1000)

    const result = harness.getEndedResult()

    expect(result).not.toBeNull()
    expect(result?.awards.length).toBeGreaterThanOrEqual(2)
    expect(harness.getEndCount()).toBe(1)
  })

  it("handles Wi-Fi burst budget, monotonic lastAckSeq, stale packet drop, and resync sequence metadata", () => {
    const p1 = makePlayer("wifi-1", "c-wifi", "WifiRunner")
    const harness = createHarness([p1], {
      stages: "3",
      difficulty: "normal",
      duration: "55",
    })

    microMazeRelayServerPlugin.onRoundStart(harness.ctx)
    harness.flushNextTimeout(COUNTDOWN_DURATION_SEC * 1000)

    const [stage0] = harness.ctx.sessionState.stages
    const runner = harness.ctx.sessionState.runners["c-wifi"]
    const path = findShortestPath(stage0, {
      from: stage0.start,
      to: stage0.exit,
      unlockedGate: false,
    })

    // Accrue 1.2s of movement budget during a simulated Wi-Fi stall.
    harness.advanceTicks(1.2, 0.1)

    const burstTarget = path[Math.min(6, path.length - 1)]

    microMazeRelayServerPlugin.onPlayerAction?.(harness.ctx, p1, {
      type: RELAY_ACTIONS.progress,
      payload: {
        stageIndex: 0,
        x: burstTarget.x + 0.5,
        y: burstTarget.y + 0.5,
        facing: 1,
        moving: true,
        wallBumps: 0,
        seq: 10,
      },
    })

    expect(runner?.x).toBe(burstTarget.x + 0.5)
    expect(runner?.y).toBe(burstTarget.y + 0.5)
    expect(runner?.lastAckSeq).toBe(10)
    expect(
      harness.playerEvents.some(
        (ev) => ev.playerId === "wifi-1" && ev.event === RELAY_EVENTS.resync,
      ),
    ).toBe(false)

    const frame = buildFramePayload(harness.ctx.sessionState)

    expect(frame.players[0]?.lastAckSeq).toBe(10)

    // Stale/out-of-order seq <= lastAckSeq is ignored silently without moving or emitting resync.
    microMazeRelayServerPlugin.onPlayerAction?.(harness.ctx, p1, {
      type: RELAY_ACTIONS.progress,
      payload: {
        stageIndex: 0,
        x: stage0.start.x + 0.5,
        y: stage0.start.y + 0.5,
        facing: -1,
        moving: true,
        wallBumps: 0,
        seq: 9,
      },
    })
    expect(runner?.x).toBe(burstTarget.x + 0.5)
    expect(runner?.y).toBe(burstTarget.y + 0.5)
    expect(runner?.lastAckSeq).toBe(10)
    expect(
      harness.playerEvents.filter(
        (ev) => ev.playerId === "wifi-1" && ev.event === RELAY_EVENTS.resync,
      ),
    ).toHaveLength(0)

    // Rejected packet carries resyncSeq and rejectedSeq so client can ignore stale resync bursts.
    microMazeRelayServerPlugin.onPlayerAction?.(harness.ctx, p1, {
      type: RELAY_ACTIONS.progress,
      payload: {
        stageIndex: 0,
        x: stage0.width - 0.5,
        y: stage0.height - 0.5,
        facing: 1,
        moving: true,
        wallBumps: 0,
        seq: 11,
      },
    })
    const resyncEvents = harness.playerEvents.filter(
      (ev) => ev.playerId === "wifi-1" && ev.event === RELAY_EVENTS.resync,
    )

    expect(resyncEvents).toHaveLength(1)
    expect(resyncEvents[0]?.payload).toMatchObject({
      resyncSeq: 1,
      rejectedSeq: 11,
    })
  })

  it("resumes movement sequence from server lastAckSeq after mid-race reconnect", () => {
    const p1 = makePlayer("rc-1", "rc-client-1", "Sam")
    const harness = createHarness([p1], { stages: "3", duration: "55" })

    microMazeRelayServerPlugin.onRoundStart(harness.ctx)
    harness.flushNextTimeout(COUNTDOWN_DURATION_SEC * 1000)

    const [stage0] = harness.ctx.sessionState.stages
    const path = findShortestPath(stage0, {
      from: stage0.start,
      to: stage0.exit,
      unlockedGate: false,
    })

    expect(path.length).toBeGreaterThanOrEqual(4)
    harness.tick(0.5)

    // Pre-disconnect progress reaches seq 25.
    microMazeRelayServerPlugin.onPlayerAction?.(harness.ctx, p1, {
      type: RELAY_ACTIONS.progress,
      payload: {
        stageIndex: 0,
        x: path[1].x + 0.5,
        y: path[1].y + 0.5,
        facing: 1,
        moving: true,
        wallBumps: 0,
        seq: 25,
      },
    })

    const runner = harness.ctx.sessionState.runners[p1.clientId]

    expect(runner?.lastAckSeq).toBe(25)

    // Simulate disconnect + reconnect snapshot delivery.
    microMazeRelayServerPlugin.onPlayerLeave?.(harness.ctx, p1)
    harness.playerEvents.length = 0
    microMazeRelayServerPlugin.onPlayerReconnect?.(harness.ctx, p1)

    const reconnectFrameEvent = harness.playerEvents.find(
      (ev) => ev.playerId === p1.id && ev.event === RELAY_EVENTS.frame,
    )
    const reconnectFrame = reconnectFrameEvent?.payload as FramePayload
    const meFrame = reconnectFrame.players.find(
      (entry) => entry.clientId === p1.clientId,
    )

    expect(meFrame?.lastAckSeq).toBe(25)

    // Stale seq 1 (what a freshly reset client sent before the fix) is still ignored.
    microMazeRelayServerPlugin.onPlayerAction?.(harness.ctx, p1, {
      type: RELAY_ACTIONS.progress,
      payload: {
        stageIndex: 0,
        x: path[2].x + 0.5,
        y: path[2].y + 0.5,
        facing: 1,
        moving: true,
        wallBumps: 0,
        seq: 1,
      },
    })
    expect(runner?.x).toBe(path[1].x + 0.5)
    expect(runner?.y).toBe(path[1].y + 0.5)
    expect(runner?.lastAckSeq).toBe(25)

    // Resuming from lastAckSeq accepts the very next movement packet immediately.
    const resumedSeq = resolveReconnectedProgressSeq(0, meFrame?.lastAckSeq)

    expect(resumedSeq).toBe(25)
    harness.tick(0.5)
    microMazeRelayServerPlugin.onPlayerAction?.(harness.ctx, p1, {
      type: RELAY_ACTIONS.progress,
      payload: {
        stageIndex: 0,
        x: path[2].x + 0.5,
        y: path[2].y + 0.5,
        facing: 1,
        moving: true,
        wallBumps: 0,
        seq: resumedSeq + 1,
      },
    })
    expect(runner?.x).toBe(path[2].x + 0.5)
    expect(runner?.y).toBe(path[2].y + 0.5)
    expect(runner?.lastAckSeq).toBe(26)
  })
})

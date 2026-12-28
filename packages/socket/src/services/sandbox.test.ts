import { EVENTS } from "@razzia/common/constants"
import type { Server, Socket } from "@razzia/common/types/game/socket"
import { STATUS } from "@razzia/common/types/game/status"
import { sandboxSocketHandlers } from "@razzia/socket/handlers/sandbox"
import manager from "@razzia/socket/services/manager"
import SandboxService from "@razzia/socket/services/sandbox"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("@razzia/socket/services/registry", () => ({
  default: {
    getInstance: () => ({
      getGameByInviteCode: () => undefined,
    }),
  },
}))

interface EmittedEvent {
  target: string
  event: string
  payload: unknown
}

interface OfferPacketPayload {
  offerId?: string
  tier?: string
  choices?: string[]
}

interface MinigamePacket {
  event?: string
  targetPlayerId?: string
  payload?: OfferPacketPayload
}

const createMockIo = () => {
  const emitted: EmittedEvent[] = []
  const io = {
    to: (target: string) => ({
      emit: (event: string, payload: unknown) => {
        emitted.push({ target, event, payload })
      },
    }),
    in: () => ({
      socketsLeave: vi.fn(),
    }),
  } as unknown as Server

  return { io, emitted }
}

const createMockManagerSocket = (id: string, clientId: string): Socket =>
  ({
    id,
    handshake: { auth: { clientId } },
    join: vi.fn(),
    emit: vi.fn(),
  }) as unknown as Socket

const findBotOffer = (
  emitted: readonly EmittedEvent[],
  botId: string,
): OfferPacketPayload | undefined => {
  for (let i = emitted.length - 1; i >= 0; i -= 1) {
    const entry = emitted[i]

    if (entry.event !== EVENTS.MINIGAME.EVENT) {
      continue
    }

    const packet = entry.payload as MinigamePacket

    if (
      packet.event === "offer" &&
      packet.targetPlayerId === botId &&
      packet.payload?.offerId !== undefined
    ) {
      return packet.payload
    }
  }

  return undefined
}

describe("SandboxService practice bot forwarding", () => {
  it("forwards bot-targeted offer packets to the manager socket with targetPlayerId", () => {
    const { io, emitted } = createMockIo()
    const service = new SandboxService()
    const managerSocket = createMockManagerSocket("mgr-sock-1", "mgr-client-1")

    const created = service.createSession(io, managerSocket, {
      minigameId: "class-aquarium",
      mode: "practice",
      botCount: 1,
    })

    expect(created).not.toBeNull()

    const session = created ? service.getById(created.sandboxId) : undefined

    expect(session).toBeDefined()

    if (!session) {
      return
    }

    const [bot] = session.bots

    expect(bot).toBeDefined()

    service.startRound(io, session, "class-aquarium")
    emitted.length = 0

    // Three correct answers unlock the default Class Aquarium milestone offer.
    service.simulatePracticeAnswer(io, session, {
      correct: true,
      playerId: bot.id,
      username: bot.username,
    })
    service.simulatePracticeAnswer(io, session, {
      correct: true,
      playerId: bot.id,
      username: bot.username,
    })
    service.simulatePracticeAnswer(io, session, {
      correct: true,
      playerId: bot.id,
      username: bot.username,
    })

    const forwardedOffer = emitted.find((entry) => {
      if (
        entry.target !== managerSocket.id ||
        entry.event !== EVENTS.MINIGAME.EVENT
      ) {
        return false
      }

      const packet = entry.payload as MinigamePacket

      return packet.event === "offer" && packet.targetPlayerId === bot.id
    })

    expect(forwardedOffer).toBeDefined()
    expect(emitted.some((entry) => entry.target === bot.id)).toBe(false)

    service.destroySession(session.sandboxId, io)
  })

  it("tracks practice round progress and triggers big picks on explicit finish or 8th correct answer", () => {
    const { io, emitted } = createMockIo()
    const service = new SandboxService()
    const managerSocket = createMockManagerSocket("mgr-sock-2", "mgr-client-2")

    const created = service.createSession(io, managerSocket, {
      minigameId: "class-aquarium",
      mode: "practice",
      botCount: 1,
    })

    expect(created).not.toBeNull()

    const session = created ? service.getById(created.sandboxId) : undefined

    expect(session).toBeDefined()

    if (!session) {
      return
    }

    const [bot] = session.bots

    expect(bot).toBeDefined()

    service.startRound(io, session, "class-aquarium")

    // Wrong answer should not advance completedCount.
    service.simulatePracticeAnswer(io, session, {
      correct: false,
      playerId: bot.id,
    })
    expect(session.practiceProgressByClient.get(bot.clientId)).toEqual({
      completed: 0,
      round: 1,
    })

    // Explicit round finish triggers a big tier offer and advances to round 2.
    emitted.length = 0
    service.simulatePracticeAnswer(io, session, {
      correct: true,
      playerId: bot.id,
      roundCompleted: true,
    })
    expect(session.practiceProgressByClient.get(bot.clientId)).toEqual({
      completed: 0,
      round: 2,
    })

    const explicitBigOffer = findBotOffer(emitted, bot.id)

    expect(explicitBigOffer?.tier).toBe("big")

    const [chosenBigItem] = explicitBigOffer?.choices ?? []

    expect(chosenBigItem).toBeDefined()

    // Claim the big centerpiece offer and confirm it spawns onto the host tank.
    emitted.length = 0
    service.runBotAction(io, session, {
      botId: bot.id,
      action: {
        type: "pick",
        payload: {
          offerId: explicitBigOffer?.offerId,
          itemId: chosenBigItem,
        },
      },
    })
    expect(
      emitted.some((entry) => {
        if (entry.event !== EVENTS.MINIGAME.EVENT) {
          return false
        }

        const packet = entry.payload as MinigamePacket

        return packet.event === "item-added"
      }),
    ).toBe(true)

    // Eight consecutive correct answers in round 2 automatically complete round 2.
    let autoBigOffer: OfferPacketPayload | undefined = undefined

    for (let i = 0; i < 8; i += 1) {
      emitted.length = 0
      service.simulatePracticeAnswer(io, session, {
        correct: true,
        playerId: bot.id,
      })

      const latestOffer = findBotOffer(emitted, bot.id)

      if (latestOffer?.tier === "big") {
        autoBigOffer = latestOffer
      } else if (latestOffer?.offerId !== undefined) {
        service.runBotAction(io, session, {
          botId: bot.id,
          action: {
            type: "skip",
            payload: { offerId: latestOffer.offerId },
          },
        })
      }
    }

    expect(session.practiceProgressByClient.get(bot.clientId)).toEqual({
      completed: 0,
      round: 3,
    })
    expect(autoBigOffer?.tier).toBe("big")

    service.destroySession(session.sandboxId, io)
  })
})

describe("SandboxService sync, settings, ordering, membership, and live player sync", () => {
  afterEach(() => {
    SandboxService.getInstance().destroyAll()
  })

  const createInteractiveSocket = (id: string, clientId: string) => {
    const emitted: Array<{ event: string; args: unknown[] }> = []
    const listeners = new Map<string, Array<(..._args: unknown[]) => void>>()
    const socket = {
      id,
      handshake: { auth: { clientId } },
      join: vi.fn(),
      emit: (event: string, ...args: unknown[]) => {
        emitted.push({ event, args })
      },
      on: (event: string, listener: (..._args: unknown[]) => void) => {
        const list = listeners.get(event) ?? []
        list.push(listener)
        listeners.set(event, list)
      },
    } as unknown as Socket

    const trigger = (event: string, ...args: unknown[]) => {
      for (const listener of listeners.get(event) ?? []) {
        listener(...args)
      }
    }

    return { socket, emitted, trigger }
  }

  it("handles SANDBOX.SYNC cleanly without bare-connection hijacking and preserves ADD_BOT accessory", () => {
    const emitted: EmittedEvent[] = []
    const socketsLeave = vi.fn()
    const io = {
      to: (target: string) => ({
        emit: (event: string, payload: unknown) => {
          emitted.push({ target, event, payload })
        },
      }),
      in: () => ({ socketsLeave }),
    } as unknown as Server

    const tab1 = createInteractiveSocket("sb-tab-1", "sb-mgr-client")
    const tab2 = createInteractiveSocket("sb-tab-2", "sb-mgr-client")

    manager.login(tab1.socket, { mode: "local" })
    sandboxSocketHandlers({ io, socket: tab1.socket })

    tab1.trigger(EVENTS.SANDBOX.CREATE, {
      minigameId: "class-aquarium",
      mode: "practice",
      botCount: 0,
      gameSettings: { pickEvery: "5", sharkPatrol: false, unknownKey: 99 },
    })

    const createdPayload = tab1.emitted.find(
      (e) => e.event === EVENTS.SANDBOX.CREATED,
    )?.args[0] as { sandboxId: string; gameSettings?: Record<string, unknown> }
    expect(createdPayload).toBeDefined()
    expect(createdPayload.gameSettings).toEqual({
      pickEvery: "5",
      fillPace: "normal",
      sharkPatrol: false,
    })

    // Opening a second tab with same clientId must NOT blindly hijack managerSocketId
    sandboxSocketHandlers({ io, socket: tab2.socket })
    const session = SandboxService.getInstance().getById(
      createdPayload.sandboxId,
    )
    expect(session?.managerSocketId).toBe("sb-tab-1")
    expect(socketsLeave).not.toHaveBeenCalled()

    // ADD_BOT forwards accessory cleanly
    tab1.trigger(EVENTS.SANDBOX.ADD_BOT, {
      sandboxId: createdPayload.sandboxId,
      username: "BotAcc",
      avatar: "bloop",
      accessory: "crown",
    })
    expect(session?.bots[0]?.accessory).toBe("crown")

    // UPDATE_SETTINGS updates resolved gameSettings and emits SANDBOX.STATE
    emitted.length = 0
    tab1.trigger(EVENTS.SANDBOX.UPDATE_SETTINGS, {
      sandboxId: createdPayload.sandboxId,
      gameSettings: { pickEvery: "2", fillPace: "fast" },
    })
    const updatedState = emitted
      .filter((e) => e.event === EVENTS.SANDBOX.STATE)
      .at(-1)?.payload as { gameSettings?: Record<string, unknown> }
    expect(updatedState.gameSettings).toEqual({
      pickEvery: "2",
      fillPace: "fast",
      sharkPatrol: true,
    })

    // Explicit SANDBOX.SYNC from tab2 removes tab1 from room and attaches tab2
    emitted.length = 0
    tab2.trigger(EVENTS.SANDBOX.SYNC)
    expect(socketsLeave).toHaveBeenCalledWith(createdPayload.sandboxId)
    expect(session?.managerSocketId).toBe("sb-tab-2")
    expect(
      emitted.some(
        (e) => e.target === "sb-tab-2" && e.event === EVENTS.SANDBOX.STATE,
      ),
    ).toBe(true)

    // Reset preserves configured gameSettings
    if (!session) {
      throw new Error("Expected sandbox session to exist")
    }

    SandboxService.getInstance().resetSession(io, session)
    expect(session.gameSettings).toEqual({
      pickEvery: "2",
      fillPace: "fast",
      sharkPatrol: true,
    })

    manager.logout(tab1.socket)
  })

  it("broadcasts SANDBOX.STATE & STATUS.MINIGAME_ACTIVE before plugin.onRoundStart packets, validates socket ownership, and syncs livePlayers", async () => {
    const { io, emitted } = createMockIo()
    const service = new SandboxService()
    const managerSocket = createMockManagerSocket("mgr-ord-1", "mgr-ord-client")
    const livePlayer = createMockManagerSocket("live-p1", "live-client-1")

    const created = service.createSession(io, managerSocket, {
      minigameId: "_template",
      mode: "versus",
      botCount: 1,
    })

    if (!created) {
      throw new Error("Expected sandbox session to be created")
    }

    const session = service.getById(created.sandboxId)

    if (!session) {
      throw new Error("Expected sandbox session to exist")
    }

    service.joinLivePlayer(io, session, {
      socket: livePlayer,
      username: "LiveStudent",
    })

    // Emit MINIGAME_ACTIVE and SANDBOX.STATE(active) BEFORE minigame:event packets
    emitted.length = 0
    service.startRound(io, session, "_template")

    const liveActiveIdx = emitted.findIndex(
      (e) =>
        e.target === livePlayer.id &&
        e.event === EVENTS.GAME.STATUS &&
        (e.payload as { name: string }).name === STATUS.MINIGAME_ACTIVE,
    )
    const stateActiveIdx = emitted.findIndex(
      (e) =>
        e.target === managerSocket.id &&
        e.event === EVENTS.SANDBOX.STATE &&
        (e.payload as { phase: string }).phase === "active",
    )
    const firstPacketIdx = emitted.findIndex(
      (e) => e.event === EVENTS.MINIGAME.EVENT,
    )

    expect(liveActiveIdx).toBeGreaterThanOrEqual(0)
    expect(stateActiveIdx).toBeGreaterThanOrEqual(0)
    expect(firstPacketIdx).toBeGreaterThan(liveActiveIdx)
    expect(firstPacketIdx).toBeGreaterThan(stateActiveIdx)

    // Non-owner socket or spoofed clientId is ignored and NOT logged to eventLog
    const logLenBefore = session.eventLog.length
    emitted.length = 0
    service.handlePlayerAction(session, "stranger-socket", { type: "tap" })
    service.handlePlayerAction(session, "live-client-1", { type: "tap" })
    expect(session.eventLog.length).toBe(logLenBefore)
    expect(emitted.some((e) => e.event === EVENTS.SANDBOX.STATE)).toBe(false)

    // Valid live player socket.id logs to eventLog AND emits SANDBOX.STATE live
    service.handlePlayerAction(session, livePlayer.id, { type: "tap" })
    expect(session.eventLog.length).toBeGreaterThan(logLenBefore)
    expect(emitted.some((e) => e.event === EVENTS.SANDBOX.STATE)).toBe(true)

    // Host action logs to eventLog AND emits SANDBOX.STATE (coalesced on trailing throttle edge)
    emitted.length = 0
    service.handleHostAction(session, { type: "ping" })
    await new Promise((resolve) => {
      setTimeout(resolve, 175)
    })
    expect(emitted.some((e) => e.event === EVENTS.SANDBOX.STATE)).toBe(true)

    // Sync livePlayers to STATUS.FINISHED on previewAwards
    emitted.length = 0
    service.previewAwards(io, session)
    expect(
      emitted.some(
        (e) =>
          e.target === livePlayer.id &&
          e.event === EVENTS.GAME.STATUS &&
          (e.payload as { name: string }).name === STATUS.FINISHED,
      ),
    ).toBe(true)

    // Transition livePlayers to STATUS.MINIGAME_ACTIVE (isPractice: true) when simulating practice from idle
    const practiceCreated = service.createSession(io, managerSocket, {
      minigameId: "class-aquarium",
      mode: "practice",
      botCount: 1,
    })

    if (!practiceCreated) {
      throw new Error("Expected practice sandbox session to be created")
    }

    const practiceSession = service.getById(practiceCreated.sandboxId)

    if (!practiceSession) {
      throw new Error("Expected practice sandbox session to exist")
    }

    service.joinLivePlayer(io, practiceSession, {
      socket: livePlayer,
      username: "PracticeLive",
    })
    emitted.length = 0
    service.simulatePracticeAnswer(io, practiceSession, { correct: true })
    expect(
      emitted.some(
        (e) =>
          e.target === livePlayer.id &&
          e.event === EVENTS.GAME.STATUS &&
          (e.payload as { name: string; data: { isPractice?: boolean } })
            .name === STATUS.MINIGAME_ACTIVE &&
          (e.payload as { data: { isPractice?: boolean } }).data.isPractice ===
            true,
      ),
    ).toBe(true)

    service.destroySession(practiceSession.sandboxId, io)
  })

  it("does not emit GAME.RESET to manager when replacing a sandbox session and keeps idle snapshots free of removed bots", () => {
    const { io, emitted } = createMockIo()
    const service = new SandboxService()
    const managerSocket = createMockManagerSocket("mgr-rep-1", "mgr-rep-client")
    const livePlayer = createMockManagerSocket("live-rep-1", "live-rep-client")

    const first = service.createSession(io, managerSocket, {
      minigameId: "_template",
      mode: "versus",
      botCount: 1,
    })

    if (!first) {
      throw new Error("Expected first sandbox session")
    }

    const firstSession = service.getById(first.sandboxId)

    if (!firstSession) {
      throw new Error("Expected first sandbox session instance")
    }

    service.joinLivePlayer(io, firstSession, {
      socket: livePlayer,
      username: "LiveRep",
    })

    // Remove the bot while idle -> should not pollute preview awards winners
    service.removeBot(io, firstSession, firstSession.bots[0].id)

    // Creating a second session for the same manager sends GAME.RESET to livePlayer, NOT managerSocket
    emitted.length = 0
    const second = service.createSession(io, managerSocket, {
      minigameId: "class-aquarium",
      mode: "practice",
      botCount: 0,
    })

    expect(second).not.toBeNull()
    expect(
      emitted.some(
        (e) => e.target === livePlayer.id && e.event === EVENTS.GAME.RESET,
      ),
    ).toBe(true)
    expect(
      emitted.some(
        (e) =>
          (e.target === managerSocket.id || e.target === first.sandboxId) &&
          e.event === EVENTS.GAME.RESET,
      ),
    ).toBe(false)

    if (second) {
      service.destroySession(second.sandboxId, io)
    }
  })
})

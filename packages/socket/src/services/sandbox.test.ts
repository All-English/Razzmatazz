import { EVENTS } from "@razzia/common/constants"
import type { Server, Socket } from "@razzia/common/types/game/socket"
import SandboxService from "@razzia/socket/services/sandbox"
import { describe, expect, it, vi } from "vitest"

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

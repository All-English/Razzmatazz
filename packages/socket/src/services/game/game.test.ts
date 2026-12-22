import { EVENTS } from "@razzia/common/constants"
import type { Quizz, QuizzWithId } from "@razzia/common/types/game"
import type { Server, Socket } from "@razzia/common/types/game/socket"
import { STATUS, type StatusDataMap } from "@razzia/common/types/game/status"
import { gameSocketHandlers } from "@razzia/socket/handlers/game"
import { managerSocketHandlers } from "@razzia/socket/handlers/manager"
import * as convexService from "@razzia/socket/services/convex"
import Game from "@razzia/socket/services/game"
import manager from "@razzia/socket/services/manager"
import Registry from "@razzia/socket/services/registry"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@razzia/socket/services/config", () => ({
  getGameConfig: vi.fn(() => ({ managerPassword: "secret" })),
  getQuizz: vi.fn(() => []),
  getQuizzMeta: vi.fn(() => []),
  getResultsMeta: vi.fn(() => []),
  getFolders: vi.fn(() => []),
  getTrashMeta: vi.fn(() => []),
  saveResult: vi.fn(),
  createFolder: vi.fn(),
  deleteFolder: vi.fn(),
  renameFolder: vi.fn(),
}))

vi.mock("@razzia/socket/services/convex", () => ({
  isConvexMode: vi.fn(() => false),
  verifyWorkspace: vi.fn(),
  fetchQuizForGame: vi.fn(),
  saveGameResult: vi.fn(() => Promise.resolve(undefined)),
}))

interface EmittedEvent {
  target: string | null
  event: string
  args: unknown[]
}

interface MockSocketBundle {
  socket: Socket
  emitted: EmittedEvent[]
  trigger: (_event: string, ..._args: unknown[]) => void
}

interface MockServerBundle {
  io: Server
  emitted: EmittedEvent[]
}

const createMockServer = (): MockServerBundle => {
  const emitted: EmittedEvent[] = []

  const io = {
    to: (target: string) => ({
      emit: (event: string, ...args: unknown[]) => {
        emitted.push({ target, event, args })
      },
    }),
    in: () => ({
      socketsLeave: vi.fn(),
    }),
  } as unknown as Server

  return { io, emitted }
}

const createMockSocket = (
  id: string,
  clientId: string,
  origin?: string,
): MockSocketBundle => {
  const emitted: EmittedEvent[] = []
  const listeners = new Map<string, Array<(..._args: unknown[]) => void>>()

  const socket = {
    id,
    handshake: {
      auth: { clientId },
      headers: origin ? { origin } : {},
    },
    join: vi.fn(),
    emit: (event: string, ...args: unknown[]) => {
      emitted.push({ target: id, event, args })
    },
    to: (target: string) => ({
      emit: (event: string, ...args: unknown[]) => {
        emitted.push({ target, event, args })
      },
    }),
    on: (event: string, listener: (..._args: unknown[]) => void) => {
      const existing = listeners.get(event) ?? []
      existing.push(listener)
      listeners.set(event, existing)
    },
  } as unknown as Socket

  const trigger = (event: string, ...args: unknown[]) => {
    const handlers = listeners.get(event) ?? []

    for (const handler of handlers) {
      handler(...args)
    }
  }

  return { socket, emitted, trigger }
}

const sampleQuiz: Quizz = {
  subject: "Unit Test Quiz",
  questions: [
    {
      prompt: "Say hello",
      scrambledChunks: ["world", "Hello"],
      correctChunks: ["Hello", "world"],
      correctSentence: "Hello world",
      cooldown: 3,
      time: 30,
    },
  ],
}

const twoQuestionQuiz: Quizz = {
  subject: "Two Question Quiz",
  questions: [
    {
      prompt: "Say hello",
      scrambledChunks: ["world", "Hello"],
      correctChunks: ["Hello", "world"],
      correctSentence: "Hello world",
      cooldown: 3,
      time: 30,
    },
    {
      prompt: "Say bye",
      scrambledChunks: ["now", "Bye"],
      correctChunks: ["Bye", "now"],
      correctSentence: "Bye now",
      cooldown: 3,
      time: 30,
    },
  ],
}

const advanceToBuildSentence = async () => {
  // Show start (3s) + pre-question cooldown (3s) + show question cooldown (3s)
  await vi.advanceTimersByTimeAsync(3_000)
  await vi.advanceTimersByTimeAsync(3_000)
  await vi.advanceTimersByTimeAsync(3_000)
}

describe("Game service and handlers", () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    Registry.getInstance().cleanup()
    vi.clearAllMocks()
    vi.mocked(convexService.isConvexMode).mockReturnValue(false)
    vi.useRealTimers()
  })

  it("preserves a Versus answer across player reconnect and rejects a second submission", async () => {
    const server = createMockServer()
    const host = createMockSocket("host-1", "client-host")
    const aliceOld = createMockSocket("alice-old", "client-alice")
    const aliceNew = createMockSocket("alice-new", "client-alice")
    const bob = createMockSocket("bob-1", "client-bob")

    const game = new Game(server.io, host.socket, sampleQuiz)

    game.join(aliceOld.socket, "  Alice  ")
    game.join(bob.socket, "Bob")

    expect(game.players[0]?.username).toBe("Alice")

    const startPromise = game.start(host.socket, "versus")

    await advanceToBuildSentence()
    await startPromise

    game.submitSentence(aliceOld.socket, "Hello world", ["Hello", "world"])

    game.setPlayerDisconnected(aliceOld.socket.id)
    game.reconnectPlayer(aliceNew.socket)

    const waitBeforeRetry = server.emitted.filter(
      (e) =>
        e.target === aliceNew.socket.id &&
        e.event === EVENTS.GAME.STATUS &&
        (e.args[0] as { name: string }).name === STATUS.WAIT,
    ).length

    // Attempt a duplicate submission after reconnecting with a new socket ID
    game.submitSentence(aliceNew.socket, "wrong", ["wrong"])

    const waitAfterRetry = server.emitted.filter(
      (e) =>
        e.target === aliceNew.socket.id &&
        e.event === EVENTS.GAME.STATUS &&
        (e.args[0] as { name: string }).name === STATUS.WAIT,
    ).length

    expect(waitAfterRetry).toBe(waitBeforeRetry)

    // Abort question so showResults scores Alice's preserved answer
    game.abortRound(host.socket)
    await vi.advanceTimersByTimeAsync(1_000)

    const aliceResultEvent = server.emitted.find(
      (e) =>
        e.target === aliceNew.socket.id &&
        e.event === EVENTS.GAME.STATUS &&
        (e.args[0] as { name: string }).name === STATUS.SHOW_RESULT,
    )

    expect(aliceResultEvent).toBeDefined()

    const resultPayload = aliceResultEvent?.args[0] as {
      name: typeof STATUS.SHOW_RESULT
      data: StatusDataMap[typeof STATUS.SHOW_RESULT]
    }

    expect(resultPayload.data.correct).toBe(true)
    expect(resultPayload.data.points).toBeGreaterThan(0)

    game.destroy()
  })

  it("strips private player IDs from FINISHED podium top entries", async () => {
    const server = createMockServer()
    const host = createMockSocket("host-1", "client-host")
    const alice = createMockSocket("alice-1", "client-alice")
    const bob = createMockSocket("bob-1", "client-bob")

    const game = new Game(server.io, host.socket, sampleQuiz)

    game.join(alice.socket, "Alice")
    game.join(bob.socket, "Bob")

    const startPromise = game.start(host.socket, "versus")

    await advanceToBuildSentence()
    await startPromise

    game.submitSentence(alice.socket, "Hello world", ["Hello", "world"])
    game.abortRound(host.socket)
    await vi.advanceTimersByTimeAsync(1_000)

    game.showLeaderboard()

    const finishedEvents = server.emitted.filter(
      (e) =>
        e.event === EVENTS.GAME.STATUS &&
        (e.args[0] as { name: string }).name === STATUS.FINISHED,
    )

    expect(finishedEvents.length).toBeGreaterThan(0)

    for (const event of finishedEvents) {
      const statusPayload = event.args[0] as {
        name: typeof STATUS.FINISHED
        data: StatusDataMap[typeof STATUS.FINISHED]
      }

      expect(statusPayload.data.top.length).toBe(2)

      for (const entry of statusPayload.data.top) {
        expect(Object.keys(entry).sort()).toEqual([
          "accessory",
          "avatar",
          "points",
          "username",
        ])
        expect("id" in entry).toBe(false)
        expect("clientId" in entry).toBe(false)
      }
    }

    game.destroy()
  })

  it("counts only connected players in lobby and purges away players on start", async () => {
    const server = createMockServer()
    const host = createMockSocket("host-1", "client-host")
    const alice = createMockSocket("alice-1", "client-alice")
    const bob = createMockSocket("bob-1", "client-bob")

    const game = new Game(server.io, host.socket, sampleQuiz)

    game.join(alice.socket, "Alice")
    game.join(bob.socket, "Bob")
    expect(game.playerManager.joinedCount()).toBe(2)

    game.setPlayerDisconnected(bob.socket.id)
    expect(game.playerManager.joinedCount()).toBe(1)

    const startPromise = game.start(host.socket, "versus")

    expect(game.players.map((p) => p.username)).toEqual(["Alice"])
    expect(game.started).toBe(true)

    game.destroy()
    await vi.advanceTimersByTimeAsync(5_000)
    await startPromise
  })

  it("refuses to start when all lobby players are disconnected", async () => {
    const server = createMockServer()
    const host = createMockSocket("host-1", "client-host")
    const charlie = createMockSocket("charlie-1", "client-charlie")

    const game = new Game(server.io, host.socket, sampleQuiz)

    game.join(charlie.socket, "Charlie")
    game.setPlayerDisconnected(charlie.socket.id)
    expect(game.playerManager.joinedCount()).toBe(0)

    await game.start(host.socket, "versus")

    expect(game.players).toHaveLength(0)
    expect(game.started).toBe(false)
    expect(
      host.emitted.some(
        (e) =>
          e.event === EVENTS.GAME.ERROR_MESSAGE &&
          e.args[0] === "errors:game.noPlayersConnected",
      ),
    ).toBe(true)

    game.destroy()
  })

  it("rejects logged-out manager actions even with matching clientId", () => {
    const server = createMockServer()
    const host = createMockSocket("host-1", "client-host")
    const alice = createMockSocket("alice-1", "client-alice")
    const registry = Registry.getInstance()

    manager.login(host.socket)

    const game = new Game(server.io, host.socket, sampleQuiz)

    registry.addGame(game)
    game.join(alice.socket, "Alice")
    gameSocketHandlers({ io: server.io, socket: host.socket })

    manager.logout(host.socket)

    host.trigger(EVENTS.MANAGER.START_GAME, {
      gameId: game.gameId,
      mode: "versus",
    })
    expect(game.started).toBe(false)
    expect(host.emitted.at(-1)).toMatchObject({
      event: EVENTS.MANAGER.ERROR_MESSAGE,
      args: ["errors:manager.unauthorized"],
    })

    host.trigger(EVENTS.MANAGER.RECONNECT, { gameId: game.gameId })
    expect(host.emitted.at(-1)).toMatchObject({
      event: EVENTS.GAME.RESET,
      args: ["errors:manager.unauthorized"],
    })

    host.trigger(EVENTS.MINIGAME.HOST_ACTION, {
      gameId: game.gameId,
      data: { type: "pause" },
    })
    expect(host.emitted.at(-1)).toMatchObject({
      event: EVENTS.MANAGER.ERROR_MESSAGE,
      args: ["errors:manager.unauthorized"],
    })

    host.trigger(EVENTS.MINIGAME.SKIP, { gameId: game.gameId })
    expect(host.emitted.at(-1)).toMatchObject({
      event: EVENTS.MANAGER.ERROR_MESSAGE,
      args: ["errors:manager.unauthorized"],
    })

    host.trigger(EVENTS.MANAGER.LEAVE, { gameId: game.gameId })
    expect(game.manager.connected).toBe(true)

    host.trigger(EVENTS.MANAGER.EXIT_GAME, { gameId: game.gameId })
    expect(registry.getGameById(game.gameId)).toBeDefined()
  })

  it("emits soft session timer only to host and finishes Versus Classic after the active question", async () => {
    const server = createMockServer()
    const host = createMockSocket("host-1", "client-host")
    const alice = createMockSocket("alice-1", "client-alice")
    const game = new Game(server.io, host.socket, twoQuestionQuiz)

    game.join(alice.socket, "Alice")

    const startPromise = game.start(host.socket, "versus", { timeLimitSec: 10 })

    await advanceToBuildSentence()
    await startPromise

    const timerEvents = server.emitted.filter(
      (e) => e.event === EVENTS.GAME.SESSION_TIMER,
    )

    expect(timerEvents.length).toBeGreaterThan(0)
    expect(timerEvents.every((e) => e.target === host.socket.id)).toBe(true)

    // Expire the 10s soft timer mid-question (6s already elapsed after SHOW_START)
    await vi.advanceTimersByTimeAsync(4_000)

    const finishedMidQuestion = server.emitted.some(
      (e) =>
        e.event === EVENTS.GAME.STATUS &&
        (e.args[0] as { name: string }).name === STATUS.FINISHED,
    )

    expect(finishedMidQuestion).toBe(false)

    const latestTimerBeforeFinish = server.emitted
      .filter(
        (e) =>
          e.event === EVENTS.GAME.SESSION_TIMER && e.target === host.socket.id,
      )
      .at(-1)

    expect(latestTimerBeforeFinish?.args[0]).toMatchObject({
      totalSec: 10,
      remainingMs: 0,
      expired: true,
    })

    // Finish Q1 and show leaderboard -> game wraps up cleanly instead of advancing to Q2
    game.submitSentence(alice.socket, "Hello world", ["Hello", "world"])
    game.abortRound(host.socket)
    await vi.advanceTimersByTimeAsync(1_000)

    game.showLeaderboard()

    const finishedAfterQuestion = server.emitted.some(
      (e) =>
        e.event === EVENTS.GAME.STATUS &&
        (e.args[0] as { name: string }).name === STATUS.FINISHED,
    )

    expect(finishedAfterQuestion).toBe(true)

    const clearedTimer = server.emitted
      .filter(
        (e) =>
          e.event === EVENTS.GAME.SESSION_TIMER && e.target === host.socket.id,
      )
      .at(-1)

    expect(clearedTimer?.args[0]).toBeNull()

    game.destroy()
  })

  it("finishes Class Sprint cleanly after the round timer expires under an expired soft session timer", async () => {
    const server = createMockServer()
    const host = createMockSocket("host-1", "client-host")
    const alice = createMockSocket("alice-1", "client-alice")
    const game = new Game(server.io, host.socket, twoQuestionQuiz)

    game.join(alice.socket, "Alice")

    const startPromise = game.start(host.socket, "versus", {
      timeLimitSec: 5,
      minigame: {
        selection: "random",
        trigger: "class-sprint",
        sprintDurationSec: 10,
        sprintGoal: 5,
        totalRounds: 0,
      },
    })

    await vi.advanceTimersByTimeAsync(3_000)
    await startPromise

    // Expire session timer while sprint is active
    await vi.advanceTimersByTimeAsync(5_000)

    expect(
      server.emitted.some(
        (e) =>
          e.event === EVENTS.GAME.STATUS &&
          (e.args[0] as { name: string }).name === STATUS.FINISHED,
      ),
    ).toBe(false)

    // Sprint timer expires at t=10s -> marks endingSession: true
    await vi.advanceTimersByTimeAsync(5_000)

    const failedSprintEvent = server.emitted
      .filter((e) => e.event === EVENTS.SPRINT.PROGRESS)
      .at(-1)

    expect(failedSprintEvent?.args[0]).toMatchObject({
      status: "failed",
      endingSession: true,
    })

    // After 3s wrap-up banner, game finishes instead of retrying
    await vi.advanceTimersByTimeAsync(3_000)

    expect(
      server.emitted.some(
        (e) =>
          e.event === EVENTS.GAME.STATUS &&
          (e.args[0] as { name: string }).name === STATUS.FINISHED,
      ),
    ).toBe(true)

    game.destroy()
  })

  it("lets Practice players finish after soft timer expiry, syncs host reconnect, and blocks new rounds", async () => {
    const server = createMockServer()
    const host = createMockSocket("host-1", "client-host")
    const alice = createMockSocket("alice-1", "client-alice")
    const game = new Game(server.io, host.socket, sampleQuiz)

    game.join(alice.socket, "Alice")

    const startPromise = game.start(host.socket, "practice", {
      timeLimitSec: 10,
    })

    await vi.advanceTimersByTimeAsync(3_000)
    await startPromise

    // Expire soft timer while Alice is solving
    await vi.advanceTimersByTimeAsync(10_000)

    expect(
      server.emitted.some(
        (e) =>
          e.target === alice.socket.id &&
          e.event === EVENTS.GAME.STATUS &&
          (e.args[0] as { name: string }).name === STATUS.FINISHED,
      ),
    ).toBe(false)

    // Reconnecting host receives expired sessionTimer state
    game.reconnectManager(host.socket)

    const reconnectPayload = host.emitted
      .filter((e) => e.event === EVENTS.MANAGER.SUCCESS_RECONNECT)
      .at(-1)?.args[0] as {
      sessionTimer?: { totalSec: number; remainingMs: number; expired: boolean }
    }

    expect(reconnectPayload.sessionTimer).toEqual({
      totalSec: 10,
      remainingMs: 0,
      expired: true,
    })

    // Alice finishes her question and receives practiceSessionEnded: true
    game.practiceSubmit(alice.socket, 0, "Hello world", ["Hello", "world"])
    await vi.advanceTimersByTimeAsync(2_500)

    const aliceFinished = server.emitted
      .filter(
        (e) =>
          e.target === alice.socket.id &&
          e.event === EVENTS.GAME.STATUS &&
          (e.args[0] as { name: string }).name === STATUS.FINISHED,
      )
      .at(-1)?.args[0] as { data: StatusDataMap[typeof STATUS.FINISHED] }

    expect(aliceFinished.data.practiceSessionEnded).toBe(true)

    // Restart attempt is blocked after session expiration
    const buildCountBefore = server.emitted.filter(
      (e) =>
        e.target === alice.socket.id &&
        e.event === EVENTS.GAME.STATUS &&
        (e.args[0] as { name: string }).name === STATUS.BUILD_SENTENCE,
    ).length

    game.practiceRestart(alice.socket)

    const buildCountAfter = server.emitted.filter(
      (e) =>
        e.target === alice.socket.id &&
        e.event === EVENTS.GAME.STATUS &&
        (e.args[0] as { name: string }).name === STATUS.BUILD_SENTENCE,
    ).length

    expect(buildCountAfter).toBe(buildCountBefore)
    expect(game.players[0]?.practiceRound ?? 1).toBe(1)

    game.destroy()
  })

  it("authenticates Convex managers, maps auth errors, and skips local folder handlers", async () => {
    vi.mocked(convexService.isConvexMode).mockReturnValue(true)
    vi.mocked(convexService.verifyWorkspace).mockResolvedValueOnce({
      ok: false,
      errorCode: "INVALID_PIN",
      message: "Wrong PIN",
    })

    const server = createMockServer()
    const host = createMockSocket(
      "convex-host-1",
      "convex-client-auth",
      "https://app.example.com",
    )

    managerSocketHandlers({ io: server.io, socket: host.socket })
    manager.logout(host.socket)

    host.trigger(EVENTS.MANAGER.AUTH, { syncCode: "team 1", pin: "0000" })
    await vi.waitFor(() => {
      expect(host.emitted.length).toBeGreaterThan(0)
    })

    expect(convexService.verifyWorkspace).toHaveBeenCalledWith({
      syncCode: "team 1",
      pin: "0000",
      origin: "https://app.example.com",
    })
    expect(host.emitted.at(-1)).toMatchObject({
      event: EVENTS.MANAGER.ERROR_MESSAGE,
      args: ["errors:manager.invalidWorkspacePin"],
    })
    expect(manager.isLogged(host.socket)).toBe(false)

    // Null and string password payloads are rejected in Convex mode
    host.trigger(EVENTS.MANAGER.AUTH, null)
    expect(host.emitted.at(-1)).toMatchObject({
      event: EVENTS.MANAGER.ERROR_MESSAGE,
      args: ["errors:invalidRequest"],
    })

    host.trigger(EVENTS.MANAGER.AUTH, "secret")
    expect(host.emitted.at(-1)).toMatchObject({
      event: EVENTS.MANAGER.ERROR_MESSAGE,
      args: ["errors:invalidRequest"],
    })

    // Valid workspace auth stores normalized code and emits AUTH_SUCCESS
    vi.mocked(convexService.verifyWorkspace).mockResolvedValueOnce({
      ok: true,
      normalizedCode: "TEAM1",
    })
    host.trigger(EVENTS.MANAGER.AUTH, { syncCode: "team 1", pin: "1234" })
    await vi.waitFor(() => {
      expect(manager.isLogged(host.socket)).toBe(true)
    })

    expect(manager.getSession(host.socket)).toEqual({
      mode: "convex",
      creds: {
        syncCode: "TEAM1",
        pin: "1234",
        origin: "https://app.example.com",
      },
    })
    expect(host.emitted.at(-1)).toMatchObject({
      event: EVENTS.MANAGER.AUTH_SUCCESS,
      args: [{}],
    })

    // Local-only config/folder events are not registered in Convex mode
    const emittedCount = host.emitted.length
    host.trigger(EVENTS.MANAGER.GET_CONFIG)
    host.trigger(EVENTS.MANAGER.CREATE_FOLDER, "Unit 1")
    expect(host.emitted.length).toBe(emittedCount)

    manager.logout(host.socket)
  })

  it("creates Convex games, swaps quizzes, saves results with the active quizId, and emits active game updates", async () => {
    vi.mocked(convexService.isConvexMode).mockReturnValue(true)

    const quizA: QuizzWithId = { id: "quiz-a", ...sampleQuiz }
    const quizB: QuizzWithId = { id: "quiz-b", ...twoQuestionQuiz }

    vi.mocked(convexService.fetchQuizForGame)
      .mockResolvedValueOnce(quizA)
      .mockResolvedValueOnce(quizB)

    const server = createMockServer()
    const host = createMockSocket("convex-host-2", "convex-client-game")
    const alice = createMockSocket("convex-alice-1", "convex-client-alice")
    const registry = Registry.getInstance()

    const creds = { syncCode: "CLASS1", origin: "https://app.example.com" }
    manager.login(host.socket, { mode: "convex", creds })
    gameSocketHandlers({ io: server.io, socket: host.socket })

    host.trigger(EVENTS.GAME.CREATE, "quiz-a")
    await vi.waitFor(() => {
      expect(registry.getGameCount()).toBe(1)
    })

    const [game] = registry.getAllGames()
    expect(convexService.fetchQuizForGame).toHaveBeenCalledWith(creds, "quiz-a")
    expect(
      host.emitted.some(
        (e) =>
          e.event === EVENTS.MANAGER.ACTIVE_GAME &&
          (e.args[0] as { activeGameId: string | null }).activeGameId ===
            game.gameId,
      ),
    ).toBe(true)

    // Switch quiz before starting so saved result records quiz-b
    host.trigger(EVENTS.MANAGER.CHANGE_QUIZ, {
      gameId: game.gameId,
      quizzId: "quiz-b",
    })
    await vi.waitFor(() => {
      expect(game.getQuizzId()).toBe("quiz-b")
    })

    game.join(alice.socket, "Alice")

    const startPromise = game.start(host.socket, "versus")
    await advanceToBuildSentence()
    await startPromise

    game.submitSentence(alice.socket, "Hello world", ["Hello", "world"])
    game.endGameEarly(host.socket)

    expect(convexService.saveGameResult).toHaveBeenCalledTimes(1)
    expect(convexService.saveGameResult).toHaveBeenCalledWith(
      creds,
      expect.objectContaining({
        subject: twoQuestionQuiz.subject,
        players: [expect.objectContaining({ username: "Alice" })],
      }),
      "quiz-b",
    )

    host.trigger(EVENTS.MANAGER.EXIT_GAME, { gameId: game.gameId })
    expect(registry.getGameCount()).toBe(0)
    expect(host.emitted.at(-1)).toMatchObject({
      event: EVENTS.MANAGER.ACTIVE_GAME,
      args: [{ activeGameId: null }],
    })

    manager.logout(host.socket)
  })

  it("emits activeGameId: null when a disconnected Convex manager lobby times out", async () => {
    vi.mocked(convexService.isConvexMode).mockReturnValue(true)

    const quizA: QuizzWithId = { id: "quiz-a", ...sampleQuiz }
    vi.mocked(convexService.fetchQuizForGame).mockResolvedValueOnce(quizA)

    const server = createMockServer()
    const host = createMockSocket("convex-host-3", "convex-client-timeout")
    const registry = Registry.getInstance()

    manager.login(host.socket, {
      mode: "convex",
      creds: { syncCode: "CLASS2" },
    })
    gameSocketHandlers({ io: server.io, socket: host.socket })

    host.trigger(EVENTS.GAME.CREATE, "quiz-a")
    await vi.waitFor(() => {
      expect(registry.getGameCount()).toBe(1)
    })

    const [game] = registry.getAllGames()
    host.trigger(EVENTS.MANAGER.LEAVE, { gameId: game.gameId })
    await vi.advanceTimersByTimeAsync(60_000)

    expect(registry.getGameCount()).toBe(0)
    expect(
      server.emitted.some(
        (e) =>
          e.target === host.socket.id &&
          e.event === EVENTS.MANAGER.ACTIVE_GAME &&
          (e.args[0] as { activeGameId: string | null }).activeGameId === null,
      ),
    ).toBe(true)

    manager.logout(host.socket)
  })
})

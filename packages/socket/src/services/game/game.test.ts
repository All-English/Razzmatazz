import { EVENTS } from "@razzia/common/constants"
import type {
  LobbyPollState,
  Quizz,
  QuizzWithId,
  SentenceQuestion,
} from "@razzia/common/types/game"
import type { Server, Socket } from "@razzia/common/types/game/socket"
import { STATUS, type StatusDataMap } from "@razzia/common/types/game/status"
import { gameSocketHandlers } from "@razzia/socket/handlers/game"
import { managerSocketHandlers } from "@razzia/socket/handlers/manager"
import { quizzSocketHandlers } from "@razzia/socket/handlers/quizz"
import { resultsSocketHandlers } from "@razzia/socket/handlers/results"
import * as configService from "@razzia/socket/services/config"
import * as convexService from "@razzia/socket/services/convex"
import Game from "@razzia/socket/services/game"
import { MinigameManager } from "@razzia/socket/services/game/minigame-manager"
import { MAX_PLAYERS_PER_GAME } from "@razzia/socket/services/game/player-manager"
import manager, { SESSION_TTL_MS } from "@razzia/socket/services/manager"
import Registry from "@razzia/socket/services/registry"
import SandboxService from "@razzia/socket/services/sandbox"
import {
  checkPinRateLimiter,
  managerAuthRateLimiter,
} from "@razzia/socket/utils/rate-limit"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@razzia/socket/services/config", () => ({
  getGameConfig: vi.fn(() => ({ managerPassword: "secret" })),
  getQuizz: vi.fn(() => []),
  getQuizzById: vi.fn(),
  getQuizzMetaStore: vi.fn(() => ({})),
  getQuizzMeta: vi.fn(() => []),
  getResultsMeta: vi.fn(() => []),
  getResultById: vi.fn(),
  deleteResult: vi.fn(),
  getFolders: vi.fn(() => []),
  getTrashMeta: vi.fn(() => []),
  saveResult: vi.fn(),
  createFolder: vi.fn(),
  deleteFolder: vi.fn(),
  renameFolder: vi.fn(),
  moveQuizz: vi.fn(),
  toggleFavorite: vi.fn(),
  softDeleteQuizz: vi.fn(),
  restoreQuizz: vi.fn(),
  permanentDeleteQuizz: vi.fn(),
  duplicateQuizz: vi.fn(() => ({ id: "dup-1" })),
  combineQuizzes: vi.fn(() => ({ id: "comb-1" })),
}))

vi.mock("@razzia/socket/services/convex", () => ({
  isConvexMode: vi.fn(() => false),
  verifyWorkspace: vi.fn(),
  verifyWorkspaceAuth: vi.fn(),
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
    managerAuthRateLimiter.reset()
    checkPinRateLimiter.reset()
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
    game.reconnectPlayer(
      aliceNew.socket,
      game.getPlayerReconnectToken("client-alice"),
    )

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
    vi.mocked(convexService.verifyWorkspaceAuth).mockResolvedValueOnce({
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

    expect(convexService.verifyWorkspaceAuth).toHaveBeenCalledWith({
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
    vi.mocked(convexService.verifyWorkspaceAuth).mockResolvedValueOnce({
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
    const [[credsArg, resultArg, optionsArg]] = vi.mocked(
      convexService.saveGameResult,
    ).mock.calls
    const resolvedCreds = typeof credsArg === "function" ? credsArg() : credsArg
    expect(resolvedCreds).toEqual(creds)
    expect(resultArg).toMatchObject({
      subject: twoQuestionQuiz.subject,
      players: [expect.objectContaining({ username: "Alice" })],
    })
    expect(optionsArg).toMatchObject({ quizId: "quiz-b" })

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

describe("lobby ready indicator and voting poll", () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    Registry.getInstance().cleanup()
    managerAuthRateLimiter.reset()
    checkPinRateLimiter.reset()
    vi.clearAllMocks()
    vi.mocked(convexService.isConvexMode).mockReturnValue(false)
    vi.useRealTimers()
  })

  it("toggles player.ready, persists across reconnect, resets on playAgain, and ignores changes after start", async () => {
    const server = createMockServer()
    const host = createMockSocket("ready-host", "ready-host-client")
    const alice = createMockSocket("ready-alice-1", "ready-alice-client")
    const aliceReconnect = createMockSocket(
      "ready-alice-2",
      "ready-alice-client",
    )
    const registry = Registry.getInstance()

    const game = new Game(server.io, host.socket, sampleQuiz)
    registry.addGame(game)

    manager.login(host.socket, { mode: "local" })
    gameSocketHandlers({ io: server.io, socket: host.socket })
    gameSocketHandlers({ io: server.io, socket: alice.socket })

    game.join(alice.socket, "Alice")
    expect(game.players[0].ready).toBe(false)

    server.emitted.length = 0
    alice.trigger(EVENTS.PLAYER.SET_READY, {
      gameId: game.gameId,
      data: { ready: true },
    })

    expect(game.players[0].ready).toBe(true)
    expect(
      server.emitted.some(
        (e) =>
          e.target === alice.socket.id &&
          e.event === EVENTS.PLAYER.UPDATE &&
          (e.args[0] as { ready?: boolean }).ready === true,
      ),
    ).toBe(true)
    expect(
      server.emitted.some(
        (e) =>
          e.target === host.socket.id &&
          e.event === EVENTS.MANAGER.UPDATE_PLAYER &&
          (e.args[0] as { ready?: boolean }).ready === true,
      ),
    ).toBe(true)

    // Reconnect preserves ready state
    game.reconnectPlayer(
      aliceReconnect.socket,
      game.getPlayerReconnectToken("ready-alice-client"),
    )
    const reconnectPayload = aliceReconnect.emitted.find(
      (e) => e.event === EVENTS.PLAYER.SUCCESS_RECONNECT,
    )?.args[0] as { player: { ready?: boolean } }
    expect(reconnectPayload.player.ready).toBe(true)

    // Starting the game is never blocked even if another player is unready
    const bob = createMockSocket("ready-bob", "ready-bob-client")
    game.join(bob.socket, "Bob")
    expect(game.players.find((p) => p.username === "Bob")?.ready).toBe(false)

    const startPromise = game.start(host.socket, "versus")
    await advanceToBuildSentence()
    await startPromise

    expect(game.started).toBe(true)

    // Ready changes are ignored once the game has started
    server.emitted.length = 0
    game.setPlayerReady(bob.socket, true)
    expect(game.players.find((p) => p.username === "Bob")?.ready).toBe(false)
    expect(
      server.emitted.some((e) => e.event === EVENTS.MANAGER.UPDATE_PLAYER),
    ).toBe(false)

    // Returning to lobby resets ready state for everyone
    game.playAgain(host.socket)
    expect(game.players.every((p) => p.ready === false)).toBe(true)

    manager.logout(host.socket)
  })

  it("handles starting polls, voting, vote changes, late joins, reconnects, kicks, close, and start clearing", async () => {
    const server = createMockServer()
    const host = createMockSocket("poll-host", "poll-host-client")
    const alice = createMockSocket("poll-alice-1", "poll-alice-client")
    const aliceReconnect = createMockSocket("poll-alice-2", "poll-alice-client")
    const bob = createMockSocket("poll-bob", "poll-bob-client")
    const carol = createMockSocket("poll-carol", "poll-carol-client")
    const registry = Registry.getInstance()

    const game = new Game(server.io, host.socket, sampleQuiz)
    registry.addGame(game)

    manager.login(host.socket, { mode: "local" })
    gameSocketHandlers({ io: server.io, socket: host.socket })
    gameSocketHandlers({ io: server.io, socket: alice.socket })
    gameSocketHandlers({ io: server.io, socket: bob.socket })

    game.join(alice.socket, "Alice")
    game.join(bob.socket, "Bob")

    const getLatestPoll = (): LobbyPollState | null => {
      const pollEvents = server.emitted.filter(
        (e) => e.target === game.gameId && e.event === EVENTS.GAME.LOBBY_POLL,
      )

      if (pollEvents.length === 0) {
        return null
      }

      return pollEvents.at(-1)?.args[0] as LobbyPollState | null
    }

    // Fewer than 2 valid options are ignored
    server.emitted.length = 0
    host.trigger(EVENTS.MANAGER.START_POLL, {
      gameId: game.gameId,
      data: {
        kind: "mode",
        title: "Invalid",
        options: [{ id: "only-one", label: "Only One" }],
      },
    })
    expect(server.emitted).toHaveLength(0)

    // Valid poll broadcasts with 0 votes
    host.trigger(EVENTS.MANAGER.START_POLL, {
      gameId: game.gameId,
      data: {
        kind: "mode",
        title: "Vote: Game Mode",
        options: [
          { id: "mode:versus-classic", label: "Versus (Classic)" },
          { id: "mode:practice", label: "Practice" },
        ],
      },
    })

    const initialPoll = getLatestPoll()
    expect(initialPoll).not.toBeNull()
    expect(initialPoll?.totalVotes).toBe(0)
    expect(initialPoll?.totalPlayers).toBe(2)

    const pollId = initialPoll?.id ?? ""

    // Ignore mismatched pollId or unknown optionId
    const emitCountBeforeInvalid = server.emitted.length
    alice.trigger(EVENTS.PLAYER.VOTE_POLL, {
      gameId: game.gameId,
      data: { pollId: "wrong-poll", optionId: "mode:practice" },
    })
    alice.trigger(EVENTS.PLAYER.VOTE_POLL, {
      gameId: game.gameId,
      data: { pollId, optionId: "mode:unknown" },
    })
    expect(server.emitted.length).toBe(emitCountBeforeInvalid)

    // Alice votes and changes vote without double counting
    alice.trigger(EVENTS.PLAYER.VOTE_POLL, {
      gameId: game.gameId,
      data: { pollId, optionId: "mode:practice" },
    })
    alice.trigger(EVENTS.PLAYER.VOTE_POLL, {
      gameId: game.gameId,
      data: { pollId, optionId: "mode:versus-classic" },
    })
    bob.trigger(EVENTS.PLAYER.VOTE_POLL, {
      gameId: game.gameId,
      data: { pollId, optionId: "mode:practice" },
    })

    const afterVotes = getLatestPoll()
    expect(afterVotes?.totalVotes).toBe(2)
    expect(afterVotes?.options).toEqual([
      { id: "mode:versus-classic", label: "Versus (Classic)", votes: 1 },
      { id: "mode:practice", label: "Practice", votes: 1 },
    ])

    // Late joiner triggers poll broadcast with updated totalPlayers
    game.join(carol.socket, "Carol")
    expect(getLatestPoll()?.totalPlayers).toBe(3)

    // Reconnecting voter keeps myVoteOptionId
    game.reconnectPlayer(
      aliceReconnect.socket,
      game.getPlayerReconnectToken("poll-alice-client"),
    )
    const aliceReconnectPayload = aliceReconnect.emitted.find(
      (e) => e.event === EVENTS.PLAYER.SUCCESS_RECONNECT,
    )?.args[0] as { lobbyPoll?: LobbyPollState | null }
    expect(aliceReconnectPayload.lobbyPoll?.myVoteOptionId).toBe(
      "mode:versus-classic",
    )

    // Kicking Bob removes his vote from the tally
    game.kickPlayer(host.socket, bob.socket.id)
    const afterKick = getLatestPoll()
    expect(afterKick?.totalVotes).toBe(1)
    expect(afterKick?.totalPlayers).toBe(2)
    expect(
      afterKick?.options.find((opt) => opt.id === "mode:practice")?.votes,
    ).toBe(0)

    // Closing poll broadcasts null
    host.trigger(EVENTS.MANAGER.CLOSE_POLL, { gameId: game.gameId })
    expect(getLatestPoll()).toBeNull()

    // Starting the game clears any open poll
    host.trigger(EVENTS.MANAGER.START_POLL, {
      gameId: game.gameId,
      data: {
        kind: "mode",
        title: "Vote Again",
        options: [
          { id: "mode:versus-classic", label: "Versus (Classic)" },
          { id: "mode:practice", label: "Practice" },
        ],
      },
    })
    expect(getLatestPoll()).not.toBeNull()

    const startPromise = game.start(host.socket, "versus")
    await advanceToBuildSentence()
    await startPromise
    expect(getLatestPoll()).toBeNull()

    manager.logout(host.socket)
  })

  it("shuffles Practice Mode independently per tablet and reshuffles on practiceRestart", async () => {
    const fourQuestionQuiz: { subject: string; questions: SentenceQuestion[] } =
      {
        subject: "Practice Shuffle Quiz",
        questions: Array.from({ length: 4 }, (_, idx) => ({
          prompt: `Prompt ${idx}`,
          scrambledChunks: [`chunk${idx}`, "I"],
          correctChunks: ["I", `chunk${idx}`],
          correctSentence: `I chunk${idx}`,
          cooldown: 0,
          time: 30,
        })),
      }

    const server = createMockServer()
    const host = createMockSocket("psh-host", "psh-host-client")
    const alice = createMockSocket("psh-alice", "psh-alice-client")
    const bob = createMockSocket("psh-bob", "psh-bob-client")

    const game = new Game(server.io, host.socket, fourQuestionQuiz)
    game.join(alice.socket, "Alice")
    game.join(bob.socket, "Bob")

    // Scripted Math.random so Alice Round 1, Bob Round 1, and Alice Round 2 all differ
    const randomValues = [
      // Alice Round 1: [0, 1, 2, 3]
      0.99, 0.99, 0.99,
      // Bob Round 1: [3, 2, 1, 0]
      0.0, 0.0, 0.0,
      // Alice Round 2: [1, 2, 3, 0]
      0.0, 0.5, 0.99,
    ]
    let randIdx = 0
    const randomSpy = vi.spyOn(Math, "random").mockImplementation(() => {
      const value = randomValues[randIdx % randomValues.length]
      randIdx += 1

      return value
    })

    const getLastQuestionIndex = (socketId: string): number => {
      const buildEvents = server.emitted.filter(
        (e) =>
          e.target === socketId &&
          e.event === EVENTS.GAME.STATUS &&
          (e.args[0] as { name: string }).name === STATUS.BUILD_SENTENCE,
      )
      const latest = buildEvents.at(-1)?.args[0] as {
        data: StatusDataMap[typeof STATUS.BUILD_SENTENCE]
      }

      return latest.data.questionIndex
    }

    try {
      const startPromise = game.start(host.socket, "practice", {
        shuffle: true,
      })
      await vi.advanceTimersByTimeAsync(3_000)
      await startPromise

      const aliceRound1: number[] = []
      const bobRound1: number[] = []

      for (let step = 0; step < 4; step += 1) {
        const aliceIdx = getLastQuestionIndex(alice.socket.id)
        const bobIdx = getLastQuestionIndex(bob.socket.id)
        aliceRound1.push(aliceIdx)
        bobRound1.push(bobIdx)

        game.practiceSubmit(
          alice.socket,
          aliceIdx,
          fourQuestionQuiz.questions[aliceIdx].correctSentence,
          fourQuestionQuiz.questions[aliceIdx].correctChunks,
        )
        game.practiceSubmit(
          bob.socket,
          bobIdx,
          fourQuestionQuiz.questions[bobIdx].correctSentence,
          fourQuestionQuiz.questions[bobIdx].correctChunks,
        )
        vi.advanceTimersByTime(2_500)
      }

      expect(aliceRound1).not.toEqual(bobRound1)
      expect(new Set(aliceRound1).size).toBe(4)
      expect(new Set(bobRound1).size).toBe(4)

      game.practiceRestart(alice.socket)
      const aliceRound2First = getLastQuestionIndex(alice.socket.id)
      expect(aliceRound2First).not.toBe(aliceRound1[0])
    } finally {
      randomSpy.mockRestore()
    }
  })

  it("handles mixed Versus quiz (sentence + single + multi) with exact order, no leaked solutions, scoring modes, and history", async () => {
    const mixedQuiz: Quizz = {
      subject: "Mixed Versus Quiz",
      questions: [
        {
          type: "sentence",
          prompt: "Build greeting",
          scrambledChunks: ["world", "Hello"],
          correctChunks: ["Hello", "world"],
          correctSentence: "Hello world",
          cooldown: 3,
          time: 30,
        },
        {
          type: "single",
          prompt: "Pick capital of France",
          answers: ["Berlin", "Paris", "Rome", "Madrid"],
          solutions: [1],
          cooldown: 3,
          time: 30,
        },
        {
          type: "multi",
          prompt: "Pick primes (balanced)",
          answers: ["2", "4", "3", "6"],
          solutions: [0, 2],
          options: { scoringMode: "balanced" },
          cooldown: 3,
          time: 30,
        },
        {
          type: "multi",
          prompt: "Pick vowels (lenient)",
          answers: ["a", "b", "e", "c"],
          solutions: [0, 2],
          options: { scoringMode: "lenient" },
          cooldown: 3,
          time: 30,
        },
        {
          type: "multi",
          prompt: "Pick evens (strict)",
          answers: ["2", "3", "4", "5"],
          solutions: [0, 2],
          options: { scoringMode: "strict" },
          cooldown: 3,
          time: 30,
        },
      ],
    }

    let savedResult: Record<string, unknown> | null = null
    const server = createMockServer()
    const host = createMockSocket("mix-host", "mix-host-client")
    const alice = createMockSocket("mix-alice", "mix-alice-client")
    const bob = createMockSocket("mix-bob", "mix-bob-client")
    const registry = Registry.getInstance()

    const game = new Game(server.io, host.socket, mixedQuiz, (res) => {
      savedResult = res as unknown as Record<string, unknown>
    })
    registry.addGame(game)

    gameSocketHandlers({ io: server.io, socket: alice.socket })
    gameSocketHandlers({ io: server.io, socket: bob.socket })

    game.join(alice.socket, "Alice")
    game.join(bob.socket, "Bob")

    // Reconnect in lobby must exclude MCQ answers from correctSentences
    const aliceLobbyReconnect = createMockSocket(
      "mix-alice-rc",
      "mix-alice-client",
    )
    game.reconnectPlayer(
      aliceLobbyReconnect.socket,
      game.getPlayerReconnectToken("mix-alice-client"),
    )
    const lobbyReconnectPayload = aliceLobbyReconnect.emitted.find(
      (e) => e.event === EVENTS.PLAYER.SUCCESS_RECONNECT,
    )?.args[0] as {
      status: { name: string; data: { correctSentences?: string[] } }
    }
    expect(lobbyReconnectPayload.status.data.correctSentences).toEqual([
      "Hello world",
    ])
    // Update quiz & playAgain previews checked via updateQuiz
    game.updateQuiz(mixedQuiz)
    const waitAfterUpdate = server.emitted
      .filter(
        (e) =>
          e.target === aliceLobbyReconnect.socket.id &&
          e.event === EVENTS.GAME.STATUS &&
          (e.args[0] as { name: string }).name === STATUS.WAIT,
      )
      .at(-1)?.args[0] as { data: { correctSentences?: string[] } }
    expect(waitAfterUpdate.data.correctSentences).toEqual(["Hello world"])

    gameSocketHandlers({ io: server.io, socket: aliceLobbyReconnect.socket })

    const getLastStatus = (
      target: string,
      statusName: string,
    ): StatusDataMap[keyof StatusDataMap] | undefined =>
      (
        server.emitted
          .filter(
            (e) =>
              e.target === target &&
              e.event === EVENTS.GAME.STATUS &&
              (e.args[0] as { name: string }).name === statusName,
          )
          .at(-1)?.args[0] as
          { data: StatusDataMap[keyof StatusDataMap] } | undefined
      )?.data

    const startPromise = game.start(host.socket, "versus")
    await advanceToBuildSentence()
    await startPromise

    // Q0: Sentence
    game.submitAnswer(aliceLobbyReconnect.socket, {
      submittedSentence: "Hello world",
      submittedChunks: ["Hello", "world"],
    })
    game.submitAnswer(bob.socket, {
      submittedSentence: "world Hello",
      submittedChunks: ["world", "Hello"],
    })
    await vi.advanceTimersByTimeAsync(1_000)

    // Q1: Single-choice via SUBMIT_ANSWER socket event
    game.nextRound(host.socket)
    await vi.advanceTimersByTimeAsync(3_000)
    const q1Show = getLastStatus(
      game.gameId,
      STATUS.SHOW_QUESTION,
    ) as StatusDataMap[typeof STATUS.SHOW_QUESTION]
    expect(q1Show.questionType).toBe("single")
    expect(q1Show.scrambledChunks).toBeUndefined()
    expect("solutions" in q1Show).toBe(false)

    await vi.advanceTimersByTimeAsync(1_000)
    const q1Build = getLastStatus(
      game.gameId,
      STATUS.BUILD_SENTENCE,
    ) as StatusDataMap[typeof STATUS.BUILD_SENTENCE]
    expect(q1Build.questionType).toBe("single")
    expect(q1Build.answers).toEqual(["Berlin", "Paris", "Rome", "Madrid"])
    expect("solutions" in q1Build).toBe(false)

    aliceLobbyReconnect.trigger(EVENTS.PLAYER.SUBMIT_ANSWER, {
      gameId: game.gameId,
      data: { answerIds: [1] },
    })
    bob.trigger(EVENTS.PLAYER.SUBMIT_ANSWER, {
      gameId: game.gameId,
      data: { answerIds: [0] },
    })
    await vi.advanceTimersByTimeAsync(1_000)

    const q1AliceResult = getLastStatus(
      aliceLobbyReconnect.socket.id,
      STATUS.SHOW_RESULT,
    ) as StatusDataMap[typeof STATUS.SHOW_RESULT]
    expect(q1AliceResult).toMatchObject({
      questionType: "single",
      correct: true,
      answers: ["Berlin", "Paris", "Rome", "Madrid"],
      submittedAnswerIds: [1],
      correctAnswerIds: [1],
    })
    const q1Responses = getLastStatus(
      host.socket.id,
      STATUS.SHOW_RESPONSES,
    ) as StatusDataMap[typeof STATUS.SHOW_RESPONSES]
    expect(q1Responses).toMatchObject({
      questionType: "single",
      answers: ["Berlin", "Paris", "Rome", "Madrid"],
      solutions: [1],
      responses: { 0: 1, 1: 1 },
      correctCount: 1,
      totalCount: 2,
    })

    // Q2: Multi-select balanced (Alice picks [0] -> 0.5x, Bob picks [0, 1] -> 0x)
    game.nextRound(host.socket)
    await vi.advanceTimersByTimeAsync(3_000)
    const q2Build = getLastStatus(
      game.gameId,
      STATUS.BUILD_SENTENCE,
    ) as StatusDataMap[typeof STATUS.BUILD_SENTENCE]
    expect(q2Build.questionType).toBe("multi")
    expect(q2Build.options).toEqual({ scoringMode: "balanced" })
    expect(q2Build.answers).toEqual(["2", "4", "3", "6"])
    expect("solutions" in q2Build).toBe(false)

    const aliceBeforeQ2 =
      game.players.find((p) => p.username === "Alice")?.points ?? 0
    game.submitAnswer(aliceLobbyReconnect.socket, { answerIds: [0] })
    game.submitAnswer(bob.socket, { answerIds: [0, 1] })
    await vi.advanceTimersByTimeAsync(1_000)
    const q2AliceResult = getLastStatus(
      aliceLobbyReconnect.socket.id,
      STATUS.SHOW_RESULT,
    ) as StatusDataMap[typeof STATUS.SHOW_RESULT]
    const q2BobResult = getLastStatus(
      bob.socket.id,
      STATUS.SHOW_RESULT,
    ) as StatusDataMap[typeof STATUS.SHOW_RESULT]
    expect(q2AliceResult.correct).toBe(true)
    expect(q2AliceResult.points).toBe(500)
    expect(q2AliceResult.myPoints).toBe(aliceBeforeQ2 + 500)
    expect(q2BobResult.correct).toBe(false)
    expect(q2BobResult.points).toBe(0)

    // Q3: Multi-select lenient (Alice picks [0, 1, 2] -> 1.0x, Bob picks [0] -> 0.5x)
    game.nextRound(host.socket)
    await vi.advanceTimersByTimeAsync(3_000)
    game.submitAnswer(aliceLobbyReconnect.socket, { answerIds: [0, 1, 2] })
    game.submitAnswer(bob.socket, { answerIds: [0] })
    await vi.advanceTimersByTimeAsync(1_000)
    const q3AliceResult = getLastStatus(
      aliceLobbyReconnect.socket.id,
      STATUS.SHOW_RESULT,
    ) as StatusDataMap[typeof STATUS.SHOW_RESULT]
    const q3BobResult = getLastStatus(
      bob.socket.id,
      STATUS.SHOW_RESULT,
    ) as StatusDataMap[typeof STATUS.SHOW_RESULT]
    expect(q3AliceResult.correct).toBe(true)
    expect(q3AliceResult.points).toBe(1000)
    expect(q3BobResult.correct).toBe(true)
    expect(q3BobResult.points).toBe(500)

    // Q4: Multi-select strict (Alice picks [0] -> 0x, Bob picks [0, 2] -> 1.0x)
    game.nextRound(host.socket)
    await vi.advanceTimersByTimeAsync(3_000)
    game.submitAnswer(aliceLobbyReconnect.socket, { answerIds: [0] })
    game.submitAnswer(bob.socket, { answerIds: [0, 2] })
    await vi.advanceTimersByTimeAsync(1_000)
    const q4AliceResult = getLastStatus(
      aliceLobbyReconnect.socket.id,
      STATUS.SHOW_RESULT,
    ) as StatusDataMap[typeof STATUS.SHOW_RESULT]
    const q4BobResult = getLastStatus(
      bob.socket.id,
      STATUS.SHOW_RESULT,
    ) as StatusDataMap[typeof STATUS.SHOW_RESULT]
    expect(q4AliceResult.correct).toBe(false)
    expect(q4AliceResult.points).toBe(0)
    expect(q4BobResult.correct).toBe(true)
    expect(q4BobResult.points).toBe(1000)

    game.showLeaderboard()
    expect(savedResult).not.toBeNull()
    const history = (
      savedResult as unknown as {
        questions: Array<{
          playerAnswers: Array<{
            playerName: string
            submittedSentence: string | null
            answerIds?: number[] | null
            correct?: boolean
            points?: number
          }>
        }>
      }
    ).questions
    expect(history[1]?.playerAnswers[0]).toMatchObject({
      playerName: "Alice",
      submittedSentence: "B: Paris",
      answerIds: [1],
      correct: true,
    })

    // PlayAgain lobby WAIT previews also exclude MCQ answers
    game.playAgain(host.socket)
    const waitAfterPlayAgain = server.emitted
      .filter(
        (e) =>
          e.target === aliceLobbyReconnect.socket.id &&
          e.event === EVENTS.GAME.STATUS &&
          (e.args[0] as { name: string }).name === STATUS.WAIT,
      )
      .at(-1)?.args[0] as { data: { correctSentences?: string[] } }
    expect(waitAfterPlayAgain.data.correctSentences).toEqual(["Hello world"])

    game.destroy()
  })

  it("locks wrong MCQ answers in Easy Mode without PRACTICE_WRONG while keeping retry for sentence questions", async () => {
    const easyMixedQuiz: Quizz = {
      subject: "Easy Mode Mixed",
      questions: [
        {
          type: "single",
          prompt: "2 + 2?",
          answers: ["3", "4"],
          solutions: [1],
          cooldown: 3,
          time: 30,
        },
        {
          type: "sentence",
          prompt: "Say hi",
          scrambledChunks: ["hi", "Say"],
          correctChunks: ["Say", "hi"],
          correctSentence: "Say hi",
          cooldown: 3,
          time: 30,
        },
      ],
    }

    const server = createMockServer()
    const host = createMockSocket("em-host", "em-host-client")
    const alice = createMockSocket("em-alice", "em-alice-client")
    const game = new Game(server.io, host.socket, easyMixedQuiz)

    game.join(alice.socket, "Alice")

    const startPromise = game.start(host.socket, "versus", { easyMode: true })
    await advanceToBuildSentence()
    await startPromise

    // Wrong MCQ tap locks immediately and sends WAIT without PRACTICE_WRONG
    game.submitAnswer(alice.socket, { answerIds: [0] })
    expect(
      alice.emitted.some((e) => e.event === EVENTS.GAME.PRACTICE_WRONG),
    ).toBe(false)
    expect(
      server.emitted.some(
        (e) =>
          e.target === alice.socket.id &&
          e.event === EVENTS.GAME.STATUS &&
          (e.args[0] as { name: string }).name === STATUS.WAIT,
      ),
    ).toBe(true)

    await vi.advanceTimersByTimeAsync(1_000)
    const mcqResult = server.emitted
      .filter(
        (e) =>
          e.target === alice.socket.id &&
          e.event === EVENTS.GAME.STATUS &&
          (e.args[0] as { name: string }).name === STATUS.SHOW_RESULT,
      )
      .at(-1)?.args[0] as { data: StatusDataMap[typeof STATUS.SHOW_RESULT] }
    expect(mcqResult.data).toMatchObject({
      questionType: "single",
      correct: false,
      points: 0,
      submittedAnswerIds: [0],
      correctAnswerIds: [1],
    })

    // Wrong sentence tap in Easy Mode still emits PRACTICE_WRONG and allows retry (no new WAIT)
    game.nextRound(host.socket)
    await vi.advanceTimersByTimeAsync(3_000)
    const waitCountBeforeWrongSentence = server.emitted.filter(
      (e) =>
        e.target === alice.socket.id &&
        e.event === EVENTS.GAME.STATUS &&
        (e.args[0] as { name: string }).name === STATUS.WAIT,
    ).length
    game.submitAnswer(alice.socket, {
      submittedSentence: "hi Say",
      submittedChunks: ["hi", "Say"],
    })
    expect(
      alice.emitted.some((e) => e.event === EVENTS.GAME.PRACTICE_WRONG),
    ).toBe(true)
    expect(
      server.emitted.filter(
        (e) =>
          e.target === alice.socket.id &&
          e.event === EVENTS.GAME.STATUS &&
          (e.args[0] as { name: string }).name === STATUS.WAIT,
      ),
    ).toHaveLength(waitCountBeforeWrongSentence)

    game.destroy()
  })

  it("marks wrong MCQ as wrong and advances in Practice Mode while ignoring stale double-taps", async () => {
    const practiceMixedQuiz: Quizz = {
      subject: "Practice Mixed",
      questions: [
        {
          type: "single",
          prompt: "Pick A",
          answers: ["A", "B", "C"],
          solutions: [0],
          cooldown: 0,
          time: 30,
        },
        {
          type: "multi",
          prompt: "Pick 0 and 2",
          answers: ["zero", "one", "two"],
          solutions: [0, 2],
          options: { scoringMode: "balanced" },
          cooldown: 0,
          time: 30,
        },
      ],
    }

    const server = createMockServer()
    const host = createMockSocket("pm-host", "pm-host-client")
    const alice = createMockSocket("pm-alice", "pm-alice-client")
    const registry = Registry.getInstance()

    const game = new Game(server.io, host.socket, practiceMixedQuiz)
    registry.addGame(game)
    gameSocketHandlers({ io: server.io, socket: alice.socket })

    game.join(alice.socket, "Alice")

    const startPromise = game.start(host.socket, "practice")
    await vi.advanceTimersByTimeAsync(3_000)
    await startPromise

    const q0Build = server.emitted
      .filter(
        (e) =>
          e.target === alice.socket.id &&
          e.event === EVENTS.GAME.STATUS &&
          (e.args[0] as { name: string }).name === STATUS.BUILD_SENTENCE,
      )
      .at(-1)?.args[0] as { data: StatusDataMap[typeof STATUS.BUILD_SENTENCE] }
    expect(q0Build.data.questionType).toBe("single")
    expect(q0Build.data.answers).toEqual(["A", "B", "C"])
    expect("solutions" in q0Build.data).toBe(false)

    // Wrong tap via PRACTICE_SUBMIT socket handler
    alice.trigger(EVENTS.PLAYER.PRACTICE_SUBMIT, {
      gameId: game.gameId,
      data: { questionIndex: 0, answerIds: [1] },
    })

    // Double-tap on already-answered questionIndex 0 is ignored
    alice.trigger(EVENTS.PLAYER.PRACTICE_SUBMIT, {
      gameId: game.gameId,
      data: { questionIndex: 0, answerIds: [0] },
    })

    expect(
      server.emitted.some(
        (e) =>
          e.target === alice.socket.id &&
          e.event === EVENTS.GAME.PRACTICE_WRONG,
      ),
    ).toBe(false)

    const resultEvents = server.emitted.filter(
      (e) =>
        e.target === alice.socket.id &&
        e.event === EVENTS.GAME.STATUS &&
        (e.args[0] as { name: string }).name === STATUS.SHOW_RESULT,
    )
    expect(resultEvents).toHaveLength(1)
    expect(
      (
        resultEvents[0].args[0] as {
          data: StatusDataMap[typeof STATUS.SHOW_RESULT]
        }
      ).data,
    ).toMatchObject({
      questionType: "single",
      correct: false,
      points: 0,
      myPoints: 0,
      answers: ["A", "B", "C"],
      submittedAnswerIds: [1],
      correctAnswerIds: [0],
    })

    // Advances to Q1 after 2.5s
    await vi.advanceTimersByTimeAsync(2_500)
    const q1Build = server.emitted
      .filter(
        (e) =>
          e.target === alice.socket.id &&
          e.event === EVENTS.GAME.STATUS &&
          (e.args[0] as { name: string }).name === STATUS.BUILD_SENTENCE,
      )
      .at(-1)?.args[0] as { data: StatusDataMap[typeof STATUS.BUILD_SENTENCE] }
    expect(q1Build.data.questionIndex).toBe(1)
    expect(q1Build.data.questionType).toBe("multi")
    expect("solutions" in q1Build.data).toBe(false)

    // Partial credit on Q1 (balanced: [0] out of [0, 2] -> 500 points)
    game.practiceSubmit(alice.socket, { questionIndex: 1, answerIds: [0] })
    const q1Result = server.emitted
      .filter(
        (e) =>
          e.target === alice.socket.id &&
          e.event === EVENTS.GAME.STATUS &&
          (e.args[0] as { name: string }).name === STATUS.SHOW_RESULT,
      )
      .at(-1)?.args[0] as { data: StatusDataMap[typeof STATUS.SHOW_RESULT] }
    expect(q1Result.data).toMatchObject({
      questionType: "multi",
      correct: true,
      points: 500,
      myPoints: 500,
      submittedAnswerIds: [0],
      correctAnswerIds: [0, 2],
    })

    await vi.advanceTimersByTimeAsync(2_500)
    expect(
      server.emitted.some(
        (e) =>
          e.target === alice.socket.id &&
          e.event === EVENTS.GAME.STATUS &&
          (e.args[0] as { name: string }).name === STATUS.FINISHED,
      ),
    ).toBe(true)

    game.destroy()
  })

  it("allows creating and switching to mixed Convex quizzes without sentence mismatch errors", async () => {
    vi.mocked(convexService.isConvexMode).mockReturnValue(true)

    const mixedQuizA: QuizzWithId = {
      id: "mix-a",
      subject: "Mixed A",
      questions: [
        {
          type: "single",
          prompt: "Choose 1",
          answers: ["One", "Two"],
          solutions: [0],
          cooldown: 0,
          time: 30,
        },
      ],
    }
    const mixedQuizB: QuizzWithId = {
      id: "mix-b",
      subject: "Mixed B",
      questions: [
        {
          type: "multi",
          prompt: "Choose all",
          answers: ["A", "B", "C"],
          solutions: [0, 2],
          options: { scoringMode: "strict" },
          cooldown: 0,
          time: 30,
        },
      ],
    }

    vi.mocked(convexService.fetchQuizForGame)
      .mockResolvedValueOnce(mixedQuizA)
      .mockResolvedValueOnce(mixedQuizB)

    const server = createMockServer()
    const host = createMockSocket("mix-convex-host", "mix-convex-client")
    const registry = Registry.getInstance()

    manager.login(host.socket, {
      mode: "convex",
      creds: { syncCode: "MIX1" },
    })
    gameSocketHandlers({ io: server.io, socket: host.socket })

    host.trigger(EVENTS.GAME.CREATE, "mix-a")
    await vi.waitFor(() => {
      expect(registry.getGameCount()).toBe(1)
    })

    const [game] = registry.getAllGames()
    host.trigger(EVENTS.MANAGER.CHANGE_QUIZ, {
      gameId: game.gameId,
      quizzId: "mix-b",
    })
    await vi.waitFor(() => {
      expect(game.getQuizzId()).toBe("mix-b")
    })

    expect(
      host.emitted.some((e) => e.event === EVENTS.GAME.ERROR_MESSAGE),
    ).toBe(false)

    manager.logout(host.socket)
  })

  it("forwards PracticeAnswerEvent progress metadata and replays Practice minigame reconnects", async () => {
    const practiceMixedQuiz: Quizz = {
      subject: "Practice Minigame Bridge",
      questions: [
        {
          type: "sentence",
          prompt: "Say hello",
          scrambledChunks: ["world", "Hello"],
          correctChunks: ["Hello", "world"],
          correctSentence: "Hello world",
          cooldown: 0,
          time: 30,
        },
        {
          type: "single",
          prompt: "Pick B",
          answers: ["A", "B"],
          solutions: [1],
          cooldown: 0,
          time: 30,
        },
      ],
    }

    const answerSpy = vi.spyOn(
      MinigameManager.prototype,
      "handlePracticeAnswer",
    )
    const reconnectSpy = vi.spyOn(
      MinigameManager.prototype,
      "handlePlayerReconnect",
    )

    const server = createMockServer()
    const host = createMockSocket("pm-mg-host", "pm-mg-host-client")
    const alice = createMockSocket("pm-mg-alice", "pm-mg-alice-client")
    const aliceReconnect = createMockSocket(
      "pm-mg-alice-2",
      "pm-mg-alice-client",
    )
    const bob = createMockSocket("pm-mg-bob", "pm-mg-bob-client")

    const game = new Game(server.io, host.socket, practiceMixedQuiz)
    game.join(alice.socket, "Alice")

    const startPromise = game.start(host.socket, "practice", {
      minigame: {
        selection: "none",
        trigger: "every-n-questions",
        practiceMinigameId: "class-aquarium",
      },
    })

    await vi.advanceTimersByTimeAsync(3_000)
    await startPromise

    // Initial BUILD_SENTENCE includes practiceMinigameId
    const initialBuild = server.emitted
      .filter(
        (e) =>
          e.target === alice.socket.id &&
          e.event === EVENTS.GAME.STATUS &&
          (e.args[0] as { name: string }).name === STATUS.BUILD_SENTENCE,
      )
      .at(-1)?.args[0] as {
      data: StatusDataMap[typeof STATUS.BUILD_SENTENCE]
    }

    expect(initialBuild.data.practiceMinigameId).toBe("class-aquarium")

    // Mid-game joiner also receives practiceMinigameId
    game.join(bob.socket, "Bob")
    const bobBuild = server.emitted
      .filter(
        (e) =>
          e.target === bob.socket.id &&
          e.event === EVENTS.GAME.STATUS &&
          (e.args[0] as { name: string }).name === STATUS.BUILD_SENTENCE,
      )
      .at(-1)?.args[0] as {
      data: StatusDataMap[typeof STATUS.BUILD_SENTENCE]
    }

    expect(bobBuild.data.practiceMinigameId).toBe("class-aquarium")

    // Wrong sentence answer does not advance completedCount
    game.practiceSubmit(alice.socket, {
      questionIndex: 0,
      submittedSentence: "world Hello",
      submittedChunks: ["world", "Hello"],
    })

    expect(answerSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        correct: false,
        questionIndex: 0,
        completedCount: 0,
        totalQuestions: 2,
        practiceRound: 1,
        roundCompleted: false,
      }),
    )

    // Correct sentence answer advances completedCount to 1 of 2
    game.practiceSubmit(alice.socket, {
      questionIndex: 0,
      submittedSentence: "Hello world",
      submittedChunks: ["Hello", "world"],
    })

    expect(answerSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        correct: true,
        questionIndex: 0,
        completedCount: 1,
        totalQuestions: 2,
        practiceRound: 1,
        roundCompleted: false,
      }),
    )

    await vi.advanceTimersByTimeAsync(2_500)

    // Next scheduled BUILD_SENTENCE preserves practiceMinigameId
    const q1Build = server.emitted
      .filter(
        (e) =>
          e.target === alice.socket.id &&
          e.event === EVENTS.GAME.STATUS &&
          (e.args[0] as { name: string }).name === STATUS.BUILD_SENTENCE,
      )
      .at(-1)?.args[0] as {
      data: StatusDataMap[typeof STATUS.BUILD_SENTENCE]
    }

    expect(q1Build.data.questionIndex).toBe(1)
    expect(q1Build.data.practiceMinigameId).toBe("class-aquarium")

    // Player refresh reconnects with practiceMinigameId and triggers onPlayerReconnect
    game.setPlayerDisconnected(alice.socket.id)
    game.reconnectPlayer(
      aliceReconnect.socket,
      game.getPlayerReconnectToken("pm-mg-alice-client"),
    )

    const reconnectPayload = aliceReconnect.emitted
      .filter((e) => e.event === EVENTS.PLAYER.SUCCESS_RECONNECT)
      .at(-1)?.args[0] as { practiceMinigameId?: string | null }

    expect(reconnectPayload.practiceMinigameId).toBe("class-aquarium")
    expect(reconnectSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        id: aliceReconnect.socket.id,
        clientId: "pm-mg-alice-client",
      }),
    )

    const replayedMinigameEvents = server.emitted.filter(
      (e) =>
        e.target === aliceReconnect.socket.id &&
        e.event === EVENTS.MINIGAME.EVENT,
    )

    expect(replayedMinigameEvents.length).toBeGreaterThan(0)

    // Final choice question completes round 1
    game.practiceSubmit(aliceReconnect.socket, {
      questionIndex: 1,
      answerIds: [1],
    })

    expect(answerSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        correct: true,
        questionIndex: 1,
        completedCount: 2,
        totalQuestions: 2,
        practiceRound: 1,
        roundCompleted: true,
      }),
    )

    await vi.advanceTimersByTimeAsync(2_500)

    // Restarting into round 2 includes practiceMinigameId and increments practiceRound
    game.practiceRestart(aliceReconnect.socket)

    const r2Build = server.emitted
      .filter(
        (e) =>
          e.target === aliceReconnect.socket.id &&
          e.event === EVENTS.GAME.STATUS &&
          (e.args[0] as { name: string }).name === STATUS.BUILD_SENTENCE,
      )
      .at(-1)?.args[0] as {
      data: StatusDataMap[typeof STATUS.BUILD_SENTENCE]
    }

    expect(r2Build.data.practiceMinigameId).toBe("class-aquarium")

    // Wrong choice answer on Bob advances completedCount on round 1
    game.practiceSubmit(bob.socket, {
      questionIndex: 0,
      submittedSentence: "Hello world",
      submittedChunks: ["Hello", "world"],
    })
    await vi.advanceTimersByTimeAsync(2_500)
    game.practiceSubmit(bob.socket, {
      questionIndex: 1,
      answerIds: [0],
    })

    expect(answerSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        correct: false,
        questionIndex: 1,
        completedCount: 2,
        totalQuestions: 2,
        practiceRound: 1,
        roundCompleted: true,
      }),
    )

    game.practiceSubmit(aliceReconnect.socket, {
      questionIndex: 0,
      submittedSentence: "Hello world",
      submittedChunks: ["Hello", "world"],
    })

    expect(answerSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        correct: true,
        questionIndex: 0,
        completedCount: 1,
        totalQuestions: 2,
        practiceRound: 2,
        roundCompleted: false,
      }),
    )

    answerSpy.mockRestore()
    reconnectSpy.mockRestore()
    game.destroy()
  })
})

describe("critical bug fixes and live classroom controls", () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    Registry.getInstance().cleanup()
    managerAuthRateLimiter.reset()
    checkPinRateLimiter.reset()
    vi.clearAllMocks()
    vi.mocked(convexService.isConvexMode).mockReturnValue(false)
    vi.useRealTimers()
  })

  it("blocks practiceSubmit and practiceRestart before the game has started", () => {
    const server = createMockServer()
    const host = createMockSocket("guard-host", "guard-host-client")
    const alice = createMockSocket("guard-alice", "guard-alice-client")

    const game = new Game(server.io, host.socket, sampleQuiz)
    game.join(alice.socket, "Alice")

    server.emitted.length = 0
    game.practiceSubmit(alice.socket, 0, "Hello world", ["Hello", "world"])
    game.practiceRestart(alice.socket)

    expect(
      server.emitted.some(
        (e) =>
          e.event === EVENTS.GAME.STATUS &&
          [STATUS.SHOW_RESULT, STATUS.BUILD_SENTENCE].includes(
            (e.args[0] as { name: string }).name as never,
          ),
      ),
    ).toBe(false)
    expect(game.players[0]?.points).toBe(0)
    expect(game.players[0]?.practiceRound).toBe(1)

    game.destroy()
  })

  it("ignores Versus submitAnswer outside active answering phase (SHOW_QUESTION / SHOW_RESULT / SHOW_LEADERBOARD)", async () => {
    const server = createMockServer()
    const host = createMockSocket("phase-host", "phase-host-client")
    const alice = createMockSocket("phase-alice", "phase-alice-client")
    const bob = createMockSocket("phase-bob", "phase-bob-client")

    const game = new Game(server.io, host.socket, twoQuestionQuiz)
    game.join(alice.socket, "Alice")
    game.join(bob.socket, "Bob")

    // Before start
    game.submitAnswer(alice.socket, {
      submittedSentence: "Hello world",
      submittedChunks: ["Hello", "world"],
    })

    const startPromise = game.start(host.socket, "versus")
    // Advance to SHOW_QUESTION (3s SHOW_START + 3s pre-question cooldown), still inside 3s question cooldown
    await vi.advanceTimersByTimeAsync(6_000)

    server.emitted.length = 0
    game.submitAnswer(alice.socket, {
      submittedSentence: "Hello world",
      submittedChunks: ["Hello", "world"],
    })
    expect(
      server.emitted.some(
        (e) =>
          e.target === alice.socket.id &&
          e.event === EVENTS.GAME.STATUS &&
          (e.args[0] as { name: string }).name === STATUS.WAIT,
      ),
    ).toBe(false)

    // Advance into BUILD_SENTENCE answering phase
    await vi.advanceTimersByTimeAsync(3_000)
    await startPromise

    game.submitAnswer(alice.socket, {
      submittedSentence: "Hello world",
      submittedChunks: ["Hello", "world"],
    })
    game.abortRound(host.socket)
    await vi.advanceTimersByTimeAsync(0)

    // During SHOW_RESULT, Bob's late submission must be ignored
    const resultCountBefore = server.emitted.filter(
      (e) =>
        e.target === bob.socket.id &&
        e.event === EVENTS.GAME.STATUS &&
        (e.args[0] as { name: string }).name === STATUS.WAIT,
    ).length
    game.submitAnswer(bob.socket, {
      submittedSentence: "Hello world",
      submittedChunks: ["Hello", "world"],
    })
    const resultCountAfter = server.emitted.filter(
      (e) =>
        e.target === bob.socket.id &&
        e.event === EVENTS.GAME.STATUS &&
        (e.args[0] as { name: string }).name === STATUS.WAIT,
    ).length
    expect(resultCountAfter).toBe(resultCountBefore)

    // During SHOW_LEADERBOARD, Bob's submission must still be ignored
    game.showLeaderboard()
    game.submitAnswer(bob.socket, {
      submittedSentence: "Hello world",
      submittedChunks: ["Hello", "world"],
    })
    expect(game.players.find((p) => p.username === "Bob")?.points).toBe(0)

    game.destroy()
  })

  it("auto-finishes a Versus question when the last unanswered player disconnects or is kicked, without aborting when an already-answered player disconnects", async () => {
    const server = createMockServer()
    const host = createMockSocket("af-host", "af-host-client")
    const alice = createMockSocket("af-alice", "af-alice-client")
    const bob = createMockSocket("af-bob", "af-bob-client")
    const carol = createMockSocket("af-carol", "af-carol-client")
    const registry = Registry.getInstance()

    const game = new Game(server.io, host.socket, twoQuestionQuiz)
    registry.addGame(game)
    gameSocketHandlers({ io: server.io, socket: bob.socket })

    game.join(alice.socket, "Alice")
    game.join(bob.socket, "Bob")
    game.join(carol.socket, "Carol")

    const startPromise = game.start(host.socket, "versus")
    await advanceToBuildSentence()
    await startPromise

    // Alice answers, then Alice disconnects while Bob & Carol are still answering -> must NOT abort
    game.submitAnswer(alice.socket, {
      submittedSentence: "Hello world",
      submittedChunks: ["Hello", "world"],
    })
    game.setPlayerDisconnected(alice.socket.id)
    await vi.advanceTimersByTimeAsync(0)

    expect(
      server.emitted.some(
        (e) =>
          e.event === EVENTS.GAME.STATUS &&
          (e.args[0] as { name: string }).name === STATUS.SHOW_RESPONSES,
      ),
    ).toBe(false)

    // Carol answers; now only Bob is connected and unanswered
    game.submitAnswer(carol.socket, {
      submittedSentence: "Hello world",
      submittedChunks: ["Hello", "world"],
    })
    await vi.advanceTimersByTimeAsync(0)
    expect(
      server.emitted.some(
        (e) =>
          e.event === EVENTS.GAME.STATUS &&
          (e.args[0] as { name: string }).name === STATUS.SHOW_RESPONSES,
      ),
    ).toBe(false)

    // Bob disconnects via socket disconnect -> all connected players have answered -> auto-finish!
    bob.trigger("disconnect")
    await vi.advanceTimersByTimeAsync(0)

    expect(
      server.emitted.some(
        (e) =>
          e.event === EVENTS.GAME.STATUS &&
          (e.args[0] as { name: string }).name === STATUS.SHOW_RESPONSES,
      ),
    ).toBe(true)

    // Mid-game disconnect must NOT remove Bob after 60s
    await vi.advanceTimersByTimeAsync(65_000)
    expect(game.players.some((p) => p.clientId === "af-bob-client")).toBe(true)
    expect(
      game.players.find((p) => p.clientId === "af-bob-client")?.connected,
    ).toBe(false)

    // Round 2: reconnect Bob, Carol answers, kick Bob -> auto-finish!
    const bobReconnect = createMockSocket("af-bob-2", "af-bob-client")
    game.reconnectPlayer(
      bobReconnect.socket,
      game.getPlayerReconnectToken("af-bob-client"),
    )
    game.nextRound(host.socket)
    await vi.advanceTimersByTimeAsync(3_000)

    const responsesBeforeQ2 = server.emitted.filter(
      (e) =>
        e.event === EVENTS.GAME.STATUS &&
        (e.args[0] as { name: string }).name === STATUS.SHOW_RESPONSES,
    ).length

    game.submitAnswer(carol.socket, {
      submittedSentence: "Bye now",
      submittedChunks: ["Bye", "now"],
    })
    game.kickPlayer(host.socket, bobReconnect.socket.id)
    await vi.advanceTimersByTimeAsync(0)

    const responsesAfterQ2 = server.emitted.filter(
      (e) =>
        e.event === EVENTS.GAME.STATUS &&
        (e.args[0] as { name: string }).name === STATUS.SHOW_RESPONSES,
    ).length

    expect(responsesAfterQ2).toBe(responsesBeforeQ2 + 1)

    game.destroy()
  })

  it("derives finishGame leaderboard from live players (including late joiners, excluding kicked) and guards duplicate re-entry", async () => {
    const onSave = vi.fn()
    const server = createMockServer()
    const host = createMockSocket("fin-host", "fin-host-client")
    const alice = createMockSocket("fin-alice", "fin-alice-client")
    const bob = createMockSocket("fin-bob", "fin-bob-client")
    const lateCarol = createMockSocket("fin-carol", "fin-carol-client")

    const game = new Game(server.io, host.socket, sampleQuiz, onSave)
    game.join(alice.socket, "Alice")
    game.join(bob.socket, "Bob")

    const startPromise = game.start(host.socket, "versus")
    await advanceToBuildSentence()
    await startPromise

    game.submitAnswer(alice.socket, {
      submittedSentence: "Hello world",
      submittedChunks: ["Hello", "world"],
    })
    game.submitAnswer(bob.socket, {
      submittedSentence: "Hello world",
      submittedChunks: ["Hello", "world"],
    })
    await vi.advanceTimersByTimeAsync(0)

    // Kick Bob after Q1 results and join Carol late before showLeaderboard
    game.kickPlayer(host.socket, bob.socket.id)
    game.join(lateCarol.socket, "Carol")

    // Double showLeaderboard should only finish and save ONCE
    game.showLeaderboard()
    game.showLeaderboard()

    expect(onSave).toHaveBeenCalledTimes(1)
    const saved = onSave.mock.calls[0]?.[0] as {
      players: Array<{ username: string }>
    }
    expect(saved.players.map((p) => p.username)).toEqual(["Alice", "Carol"])
    expect(saved.players.some((p) => p.username === "Bob")).toBe(false)

    game.destroy()
  })

  it("emits UPDATE_PLAYER on reconnectPlayer & disconnect so host can kick reconnected players cleanly, and cleans up lobby timeouts", () => {
    const server = createMockServer()
    const socketsLeaveSpy = vi.fn()
    ;(
      server.io as unknown as {
        in: () => { socketsLeave: typeof socketsLeaveSpy }
      }
    ).in = () => ({
      socketsLeave: socketsLeaveSpy,
    })

    const host = createMockSocket("rc-host", "rc-host-client")
    const aliceOld = createMockSocket("rc-alice-1", "rc-alice-client")
    const aliceNew = createMockSocket("rc-alice-2", "rc-alice-client")
    const registry = Registry.getInstance()

    const game = new Game(server.io, host.socket, sampleQuiz)
    registry.addGame(game)
    gameSocketHandlers({ io: server.io, socket: aliceOld.socket })

    game.join(aliceOld.socket, "Alice")

    // Disconnect in lobby emits UPDATE_PLAYER with connected: false and schedules 60s removal
    server.emitted.length = 0
    aliceOld.trigger("disconnect")
    expect(
      server.emitted.some(
        (e) =>
          e.target === host.socket.id &&
          e.event === EVENTS.MANAGER.UPDATE_PLAYER &&
          (e.args[0] as { id: string; connected: boolean }).id ===
            aliceOld.socket.id &&
          !(e.args[0] as { connected: boolean }).connected,
      ),
    ).toBe(true)

    // Reconnect before 60s emits UPDATE_PLAYER with NEW socket id and connected: true
    server.emitted.length = 0
    game.reconnectPlayer(
      aliceNew.socket,
      game.getPlayerReconnectToken("rc-alice-client"),
    )
    expect(
      server.emitted.some(
        (e) =>
          e.target === host.socket.id &&
          e.event === EVENTS.MANAGER.UPDATE_PLAYER &&
          (e.args[0] as { id: string; connected: boolean }).id ===
            aliceNew.socket.id &&
          (e.args[0] as { connected: boolean }).connected,
      ),
    ).toBe(true)

    // Advancing past 60s does NOT remove reconnected Alice
    vi.advanceTimersByTime(65_000)
    expect(game.players).toHaveLength(1)

    // Host can now kick Alice using the updated socket ID
    game.kickPlayer(host.socket, aliceNew.socket.id)
    expect(game.players).toHaveLength(0)

    // Lobby timeout removal calls socketsLeave
    const bob = createMockSocket("rc-bob-1", "rc-bob-client")
    gameSocketHandlers({ io: server.io, socket: bob.socket })
    game.join(bob.socket, "Bob")
    bob.trigger("disconnect")
    vi.advanceTimersByTime(60_000)
    expect(game.players).toHaveLength(0)
    expect(socketsLeaveSpy).toHaveBeenCalledWith(game.gameId)

    game.destroy()
  })

  it("rejects CHANGE_QUIZ after game starts (including during an in-flight Convex fetch)", async () => {
    vi.mocked(convexService.isConvexMode).mockReturnValue(true)

    let resolveFetch: ((_quiz: QuizzWithId) => void) | null = null
    const deferredQuiz = new Promise<QuizzWithId>((resolve) => {
      resolveFetch = resolve
    })
    vi.mocked(convexService.fetchQuizForGame).mockReturnValueOnce(deferredQuiz)

    const server = createMockServer()
    const host = createMockSocket("cq-host", "cq-host-client")
    const alice = createMockSocket("cq-alice", "cq-alice-client")
    const registry = Registry.getInstance()

    const game = new Game(server.io, host.socket, {
      ...sampleQuiz,
      id: "quiz-initial",
    } as QuizzWithId)
    registry.addGame(game)
    game.join(alice.socket, "Alice")

    manager.login(host.socket, {
      mode: "convex",
      creds: { syncCode: "CQ1" },
    })
    gameSocketHandlers({ io: server.io, socket: host.socket })

    // Trigger CHANGE_QUIZ while in lobby (fetch stays pending)
    host.trigger(EVENTS.MANAGER.CHANGE_QUIZ, {
      gameId: game.gameId,
      quizzId: "quiz-swap",
    })

    // Game starts before Convex fetch resolves
    const startPromise = game.start(host.socket, "versus")

    // Now resolve the in-flight Convex fetch
    ;(resolveFetch as ((_quiz: QuizzWithId) => void) | null)?.({
      id: "quiz-swap",
      ...twoQuestionQuiz,
    })
    await Promise.resolve()
    await Promise.resolve()

    expect(game.getQuizzId()).toBe("quiz-initial")
    expect(
      host.emitted.some(
        (e) =>
          e.event === EVENTS.GAME.ERROR_MESSAGE &&
          e.args[0] === "errors:invalidRequest",
      ),
    ).toBe(true)

    // Subsequent CHANGE_QUIZ while started is rejected immediately
    host.emitted.length = 0
    host.trigger(EVENTS.MANAGER.CHANGE_QUIZ, {
      gameId: game.gameId,
      quizzId: "quiz-swap-2",
    })
    expect(
      host.emitted.some(
        (e) =>
          e.event === EVENTS.GAME.ERROR_MESSAGE &&
          e.args[0] === "errors:invalidRequest",
      ),
    ).toBe(true)

    game.destroy()
    await vi.advanceTimersByTimeAsync(5_000)
    await startPromise
    manager.logout(host.socket)
  })

  it("enforces Room Lock for new players while allowing existing players to reconnect and syncing locked state", () => {
    const server = createMockServer()
    const host = createMockSocket("lock-host", "lock-host-client")
    const intruder = createMockSocket("lock-intruder", "lock-intruder-client")
    const alice = createMockSocket("lock-alice-1", "lock-alice-client")
    const aliceReconnect = createMockSocket("lock-alice-2", "lock-alice-client")
    const newcomer = createMockSocket("lock-bob", "lock-bob-client")
    const registry = Registry.getInstance()

    const game = new Game(server.io, host.socket, sampleQuiz)
    registry.addGame(game)

    manager.login(host.socket, { mode: "local" })
    gameSocketHandlers({ io: server.io, socket: host.socket })
    gameSocketHandlers({ io: server.io, socket: intruder.socket })
    gameSocketHandlers({ io: server.io, socket: alice.socket })
    gameSocketHandlers({ io: server.io, socket: aliceReconnect.socket })
    gameSocketHandlers({ io: server.io, socket: newcomer.socket })

    game.join(alice.socket, "Alice")
    expect(game.locked).toBe(false)

    // Non-manager cannot toggle room lock
    intruder.trigger(EVENTS.MANAGER.SET_ROOM_LOCK, {
      gameId: game.gameId,
      locked: true,
    })
    expect(game.locked).toBe(false)

    // Manager locks room
    server.emitted.length = 0
    host.trigger(EVENTS.MANAGER.SET_ROOM_LOCK, {
      gameId: game.gameId,
      locked: true,
    })
    expect(game.locked).toBe(true)
    expect(
      server.emitted.some(
        (e) =>
          e.target === game.gameId &&
          e.event === EVENTS.GAME.ROOM_LOCK_CHANGED &&
          e.args[0] === true,
      ),
    ).toBe(true)

    // Manager reconnect payload and SHOW_ROOM status include locked: true
    host.emitted.length = 0
    game.reconnectManager(host.socket)
    const mgrReconnect = host.emitted.find(
      (e) => e.event === EVENTS.MANAGER.SUCCESS_RECONNECT,
    )?.args[0] as {
      locked?: boolean
      status: { name: string; data: { locked?: boolean } }
    }
    expect(mgrReconnect.locked).toBe(true)
    expect(mgrReconnect.status.name).toBe(STATUS.SHOW_ROOM)
    expect(mgrReconnect.status.data.locked).toBe(true)

    // Newcomer is rejected at PLAYER.JOIN and PLAYER.LOGIN with errors:game.roomLocked
    newcomer.trigger(EVENTS.PLAYER.JOIN, game.inviteCode)
    expect(newcomer.emitted.at(-1)).toMatchObject({
      event: EVENTS.GAME.ERROR_MESSAGE,
      args: ["errors:game.roomLocked"],
    })

    newcomer.emitted.length = 0
    newcomer.trigger(EVENTS.PLAYER.LOGIN, {
      gameId: game.gameId,
      data: { username: "Bob" },
    })
    expect(newcomer.emitted.at(-1)).toMatchObject({
      event: EVENTS.GAME.ERROR_MESSAGE,
      args: ["errors:game.roomLocked"],
    })
    expect(game.players).toHaveLength(1)

    // Existing disconnected player Alice is STILL allowed to reconnect via PLAYER.JOIN -> PLAYER.RECONNECT with token
    game.setPlayerDisconnected(alice.socket.id)
    aliceReconnect.trigger(EVENTS.PLAYER.JOIN, game.inviteCode)
    expect(aliceReconnect.emitted.at(-1)).toMatchObject({
      event: EVENTS.GAME.SUCCESS_ROOM,
      args: [{ gameId: game.gameId, isRegistered: true }],
    })
    aliceReconnect.trigger(EVENTS.PLAYER.RECONNECT, {
      gameId: game.gameId,
      reconnectToken: game.getPlayerReconnectToken("lock-alice-client"),
    })
    expect(
      aliceReconnect.emitted.some(
        (e) => e.event === EVENTS.PLAYER.SUCCESS_RECONNECT,
      ),
    ).toBe(true)

    // Unlocking allows newcomer in
    host.trigger(EVENTS.MANAGER.SET_ROOM_LOCK, {
      gameId: game.gameId,
      locked: false,
    })
    expect(game.locked).toBe(false)

    newcomer.emitted.length = 0
    newcomer.trigger(EVENTS.PLAYER.JOIN, game.inviteCode)
    expect(
      newcomer.emitted.some((e) => e.event === EVENTS.GAME.SUCCESS_ROOM),
    ).toBe(true)

    manager.logout(host.socket)
    game.destroy()
  })

  it("supports Practice End Early with partial progress, synchronous history, away indicators, awards, and single save", async () => {
    const onSave = vi.fn()
    const server = createMockServer()
    const host = createMockSocket("pe-host", "pe-host-client")
    const alice = createMockSocket("pe-alice", "pe-alice-client")
    const bob = createMockSocket("pe-bob", "pe-bob-client")
    const bobReconnect = createMockSocket("pe-bob-2", "pe-bob-client")
    const carol = createMockSocket("pe-carol", "pe-carol-client")
    const registry = Registry.getInstance()

    const game = new Game(server.io, host.socket, twoQuestionQuiz, onSave)
    registry.addGame(game)

    game.join(alice.socket, "Alice")
    game.join(bob.socket, "Bob")
    game.join(carol.socket, "Carol")

    const startPromise = game.start(host.socket, "practice", {
      minigame: {
        selection: "none",
        trigger: "every-n-questions",
        practiceMinigameId: "class-aquarium",
      },
    })
    await vi.advanceTimersByTimeAsync(3_000)
    await startPromise

    // Alice finishes Q0 and Q1 (completed round recorded synchronously BEFORE 2.5s delay!)
    game.practiceSubmit(alice.socket, 0, "Hello world", ["Hello", "world"])
    await vi.advanceTimersByTimeAsync(2_500)
    game.practiceSubmit(alice.socket, 1, "Bye now", ["Bye", "now"])

    // Bob finishes Q0 only (partial progress >= 1); Carol finishes 0
    game.practiceSubmit(bob.socket, 0, "Hello world", ["Hello", "world"])

    // Away indicator: Bob disconnects -> PRACTICE_PROGRESS reflects connected: false
    server.emitted.length = 0
    game.setPlayerDisconnected(bob.socket.id)
    const progressOnAway = server.emitted
      .filter((e) => e.event === EVENTS.MANAGER.PRACTICE_PROGRESS)
      .at(-1)?.args[0] as {
      students: Array<{ username: string; connected?: boolean }>
    }
    expect(
      progressOnAway.students.find((s) => s.username === "Bob")?.connected,
    ).toBe(false)
    expect(
      progressOnAway.students.find((s) => s.username === "Alice")?.connected,
    ).toBe(true)

    // Bob reconnects -> PRACTICE_PROGRESS reflects connected: true
    server.emitted.length = 0
    game.reconnectPlayer(
      bobReconnect.socket,
      game.getPlayerReconnectToken("pe-bob-client"),
    )
    const progressOnReturn = server.emitted
      .filter((e) => e.event === EVENTS.MANAGER.PRACTICE_PROGRESS)
      .at(-1)?.args[0] as {
      students: Array<{ username: string; connected?: boolean }>
    }
    expect(
      progressOnReturn.students.find((s) => s.username === "Bob")?.connected,
    ).toBe(true)

    // End Practice Early BEFORE the 2.5s timers elapse
    server.emitted.length = 0
    game.endGameEarly(host.socket)

    expect(game.started).toBe(false)

    // Saved once with Alice's completed round + Bob's partial round (Carol had 0 completed)
    expect(onSave).toHaveBeenCalledTimes(1)
    const saved = onSave.mock.calls[0]?.[0] as {
      mode: string
      rounds: Array<{
        round: number
        playerResults: Array<{ playerName: string; score: number }>
      }>
      awards?: Array<{ id: string }>
      quizStats?: Array<{ username: string; correctCount: number }>
    }
    expect(saved.mode).toBe("practice")
    expect(saved.rounds).toHaveLength(1)
    expect(
      saved.rounds[0]?.playerResults.map((r) => r.playerName).sort(),
    ).toEqual(["Alice", "Bob"])
    expect(saved.awards?.some((a) => a.id === "quiz:champion")).toBe(true)
    expect(
      saved.quizStats?.find((s) => s.username === "Alice")?.correctCount,
    ).toBe(2)

    // Manager and all players transitioned to STATUS.FINISHED
    const hostFinished = server.emitted.find(
      (e) =>
        e.target === host.socket.id &&
        e.event === EVENTS.GAME.STATUS &&
        (e.args[0] as { name: string }).name === STATUS.FINISHED,
    )?.args[0] as { data: StatusDataMap[typeof STATUS.FINISHED] }

    expect(hostFinished).toBeDefined()
    expect(hostFinished.data.top[0]?.username).toBe("Alice")
    expect(hostFinished.data.awards?.length).toBeGreaterThan(0)
    expect(hostFinished.data.quizStats?.length).toBeGreaterThan(0)

    for (const sock of [alice.socket, bobReconnect.socket, carol.socket]) {
      const playerFinished = server.emitted.find(
        (e) =>
          e.target === sock.id &&
          e.event === EVENTS.GAME.STATUS &&
          (e.args[0] as { name: string }).name === STATUS.FINISHED,
      )?.args[0] as { data: StatusDataMap[typeof STATUS.FINISHED] }

      expect(playerFinished).toBeDefined()
      expect(playerFinished.data.rank).toBe(0)
      expect(playerFinished.data.practiceSessionEnded).toBe(true)
    }

    // Cancelled practice timeouts must not send BUILD_SENTENCE later
    server.emitted.length = 0
    await vi.advanceTimersByTimeAsync(5_000)
    expect(
      server.emitted.some(
        (e) =>
          e.event === EVENTS.GAME.STATUS &&
          (e.args[0] as { name: string }).name === STATUS.BUILD_SENTENCE,
      ),
    ).toBe(false)

    // Play Again and destroy must NOT double-save the already saved practice result
    game.playAgain(host.socket)
    game.destroy()
    expect(onSave).toHaveBeenCalledTimes(1)
  })

  it("broadcasts STATUS.MINIGAME_ACTIVE before plugin.onRoundStart emits initial minigame:event packets", async () => {
    const server = createMockServer()
    const host = createMockSocket("mg-ord-host", "mg-ord-host-client")
    const alice = createMockSocket("mg-ord-alice", "mg-ord-alice-client")

    const game = new Game(server.io, host.socket, twoQuestionQuiz)
    game.join(alice.socket, "Alice")

    const startPromise = game.start(host.socket, "versus")
    await advanceToBuildSentence()
    await startPromise

    server.emitted.length = 0
    game.launchMinigameNow(host.socket, "floor-is-lava")

    // Advance past Floor Is Lava's Round 1 projector tutorial
    game.continueAfterMinigame(host.socket)

    const activeIdx = server.emitted.findIndex(
      (e) =>
        e.event === EVENTS.GAME.STATUS &&
        (e.args[0] as { name: string }).name === STATUS.MINIGAME_ACTIVE,
    )
    const firstMinigameEventIdx = server.emitted.findIndex(
      (e) => e.event === EVENTS.MINIGAME.EVENT,
    )

    expect(activeIdx).toBeGreaterThanOrEqual(0)
    expect(firstMinigameEventIdx).toBeGreaterThan(activeIdx)

    game.destroy()
  })

  it("pauses Round 1 on projector tutorial when manifest.tutorial is defined and skips it on Round 2", async () => {
    const server = createMockServer()
    const host = createMockSocket("mg-tut-host", "mg-tut-host-client")
    const alice = createMockSocket("mg-tut-alice", "mg-tut-alice-client")
    const tutorialSteps = [
      { text: "Run away from the lava.", image: "/images/test/step-1.png" },
      { text: "Stay on the safe stones.", image: "/images/test/step-2.png" },
    ]
    const mockPlugin = {
      manifest: {
        id: "tutorial-demo",
        name: "Tutorial Demo",
        description: "Demo game with a projector tutorial",
        icon: "",
        kind: "intermission" as const,
        supportsVersus: true,
        supportsPractice: false,
        tutorial: tutorialSteps,
      },
      createSessionState: () => ({}),
      onRoundStart: vi.fn(),
      onPlayerAction: vi.fn(),
      onRoundEnd: vi.fn(),
    }
    const resolveSpy = vi
      .spyOn(MinigameManager.prototype, "resolvePlugin")
      .mockReturnValue(mockPlugin as never)

    try {
      const game = new Game(server.io, host.socket, twoQuestionQuiz)
      game.join(alice.socket, "Alice")

      const startPromise = game.start(host.socket, "versus")
      await advanceToBuildSentence()
      await startPromise

      server.emitted.length = 0
      game.launchMinigameNow(host.socket, "tutorial-demo")

      const round1Intro = server.emitted.find(
        (e) =>
          e.event === EVENTS.GAME.STATUS &&
          (e.args[0] as { name: string }).name === STATUS.MINIGAME_INTRO,
      )

      expect(round1Intro).toBeDefined()
      const introPayload1 = (
        round1Intro?.args[0] as { data: StatusDataMap[typeof STATUS.MINIGAME_INTRO] }
      ).data

      expect(introPayload1.countdownSec).toBe(0)
      expect(introPayload1.tutorial).toEqual(tutorialSteps)

      // Wait longer than the normal 3s countdown and ensure round stays paused
      await vi.advanceTimersByTimeAsync(10_000)
      expect(mockPlugin.onRoundStart).not.toHaveBeenCalled()

      // Manager clicks Start Game / Skip tutorial -> emits minigame:continue
      game.continueAfterMinigame(host.socket)
      expect(mockPlugin.onRoundStart).toHaveBeenCalledTimes(1)

      // End round 1 cleanly via skip, then launch round 2 in the same session
      game.skipMinigame(host.socket)
      server.emitted.length = 0
      game.launchMinigameNow(host.socket, "tutorial-demo")

      const round2Intro = server.emitted.find(
        (e) =>
          e.event === EVENTS.GAME.STATUS &&
          (e.args[0] as { name: string }).name === STATUS.MINIGAME_INTRO,
      )
      const introPayload2 = (
        round2Intro?.args[0] as { data: StatusDataMap[typeof STATUS.MINIGAME_INTRO] }
      ).data

      expect(introPayload2.countdownSec).toBe(3)
      expect(introPayload2.tutorial).toBeUndefined()

      await vi.advanceTimersByTimeAsync(3_000)
      expect(mockPlugin.onRoundStart).toHaveBeenCalledTimes(2)

      game.destroy()
    } finally {
      resolveSpy.mockRestore()
    }
  })

  it("skips MINIGAME_SUMMARY for persistent games and awards badges at session end", async () => {
    const server = createMockServer()
    const host = createMockSocket("mg-pers-host", "mg-pers-host-client")
    const alice = createMockSocket("mg-pers-alice", "mg-pers-alice-client")
    const roundEnders: Array<
      (result: { awards: []; summaryTitle?: string }) => void
    > = []
    const mockPlugin = {
      manifest: {
        id: "persistent-demo",
        name: "Persistent Demo",
        description: "Multi-round campaign demo",
        icon: "",
        kind: "persistent" as const,
        supportsVersus: true,
        supportsPractice: false,
      },
      createSessionState: () => ({ roundsPlayed: 0 }),
      onRoundStart: (ctx: {
        sessionState: { roundsPlayed: number }
        endRound: (result: { awards: []; summaryTitle?: string }) => void
      }) => {
        ctx.sessionState.roundsPlayed += 1
        roundEnders.push(ctx.endRound)
      },
      onRoundEnd: vi.fn(),
      getSessionAwards: (
        state: { roundsPlayed: number },
        players: Array<{ id: string; clientId: string; username: string }>,
      ) => [
        {
          id: "campaign-champ",
          title: "Campaign Champ",
          icon: "",
          winners: players.slice(0, 1).map((p) => ({
            playerId: p.id,
            clientId: p.clientId,
            username: p.username,
            valueLabel: `${state.roundsPlayed} rounds`,
          })),
        },
      ],
    }
    const resolveSpy = vi
      .spyOn(MinigameManager.prototype, "resolvePlugin")
      .mockReturnValue(mockPlugin as never)

    try {
      const game = new Game(server.io, host.socket, twoQuestionQuiz)
      game.join(alice.socket, "Alice")

      const startPromise = game.start(host.socket, "versus")
      await advanceToBuildSentence()
      await startPromise

      // Launch Round 1 on Q0
      game.launchMinigameNow(host.socket, "persistent-demo")
      await vi.advanceTimersByTimeAsync(3_000)

      expect(roundEnders).toHaveLength(1)
      server.emitted.length = 0
      roundEnders[0]?.({ awards: [], summaryTitle: "Round 1 Done" })

      // Mid-session persistent round must skip MINIGAME_SUMMARY and advance directly
      expect(
        server.emitted.some(
          (e) =>
            e.event === EVENTS.GAME.STATUS &&
            (e.args[0] as { name: string }).name === STATUS.MINIGAME_SUMMARY,
        ),
      ).toBe(false)
      expect(
        server.emitted.some(
          (e) =>
            e.event === EVENTS.GAME.STATUS &&
            (e.args[0] as { name: string }).name === STATUS.SHOW_QUESTION,
        ),
      ).toBe(true)

      await vi.advanceTimersByTimeAsync(3_000)

      // Launch Round 2 on final Q1
      game.launchMinigameNow(host.socket, "persistent-demo")
      await vi.advanceTimersByTimeAsync(3_000)

      expect(roundEnders).toHaveLength(2)
      server.emitted.length = 0
      roundEnders[1]?.({ awards: [], summaryTitle: "Round 2 Done" })

      // Session-ending persistent round must skip MINIGAME_SUMMARY and go straight to FINISHED with awards
      expect(
        server.emitted.some(
          (e) =>
            e.event === EVENTS.GAME.STATUS &&
            (e.args[0] as { name: string }).name === STATUS.MINIGAME_SUMMARY,
        ),
      ).toBe(false)

      const finished = server.emitted.find(
        (e) =>
          e.target === host.socket.id &&
          e.event === EVENTS.GAME.STATUS &&
          (e.args[0] as { name: string }).name === STATUS.FINISHED,
      )?.args[0] as { data: StatusDataMap[typeof STATUS.FINISHED] } | undefined

      expect(finished).toBeDefined()
      const award = finished?.data.awards?.find(
        (entry) => entry.id === "persistent-demo:campaign-champ",
      )
      expect(award?.title).toBe("Campaign Champ")
      expect(award?.winners[0]?.valueLabel).toBe("2 rounds")

      game.destroy()
    } finally {
      resolveSpy.mockRestore()
    }
  })

  it("broadcasts MINIGAME_SUMMARY after each round for intermission games", async () => {
    const server = createMockServer()
    const host = createMockSocket("mg-int-host", "mg-int-host-client")
    const alice = createMockSocket("mg-int-alice", "mg-int-alice-client")
    const roundControl: {
      end:
        | ((result: {
            summaryTitle: string
            awards: Array<{
              id: string
              title: string
              icon: string
              winners: Array<{
                playerId: string
                clientId: string
                username: string
                valueLabel: string
              }>
            }>
          }) => void)
        | null
    } = { end: null }
    const mockPlugin = {
      manifest: {
        id: "intermission-demo",
        name: "Intermission Demo",
        description: "Quick arcade demo",
        icon: "",
        kind: "intermission" as const,
        supportsVersus: true,
        supportsPractice: false,
      },
      createSessionState: () => ({}),
      onRoundStart: (ctx: { endRound: typeof roundControl.end }) => {
        roundControl.end = ctx.endRound
      },
      onRoundEnd: vi.fn(),
    }
    const resolveSpy = vi
      .spyOn(MinigameManager.prototype, "resolvePlugin")
      .mockReturnValue(mockPlugin as never)

    try {
      const game = new Game(server.io, host.socket, twoQuestionQuiz)
      game.join(alice.socket, "Alice")

      const startPromise = game.start(host.socket, "versus")
      await advanceToBuildSentence()
      await startPromise

      game.launchMinigameNow(host.socket, "intermission-demo")
      await vi.advanceTimersByTimeAsync(3_000)

      expect(roundControl.end).not.toBeNull()
      server.emitted.length = 0
      roundControl.end?.({
        summaryTitle: "Round Winner",
        awards: [
          {
            id: "round-win",
            title: "Round Winner",
            icon: "",
            winners: [
              {
                playerId: alice.socket.id,
                clientId: "mg-int-alice-client",
                username: "Alice",
                valueLabel: "10 pts",
              },
            ],
          },
        ],
      })

      const summary = server.emitted.find(
        (e) =>
          e.event === EVENTS.GAME.STATUS &&
          (e.args[0] as { name: string }).name === STATUS.MINIGAME_SUMMARY,
      )?.args[0] as
        | { data: StatusDataMap[typeof STATUS.MINIGAME_SUMMARY] }
        | undefined

      expect(summary).toBeDefined()
      expect(summary?.data.result.summaryTitle).toBe("Round Winner")

      game.continueAfterMinigame(host.socket)
      expect(
        server.emitted.some(
          (e) =>
            e.event === EVENTS.GAME.STATUS &&
            (e.args[0] as { name: string }).name === STATUS.SHOW_QUESTION,
        ),
      ).toBe(true)

      game.destroy()
    } finally {
      resolveSpy.mockRestore()
    }
  })
})

describe("Wave 2 security, rate limits, engine guards, and local acks", () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    Registry.getInstance().cleanup()
    SandboxService.getInstance().destroyAll()
    managerAuthRateLimiter.reset()
    checkPinRateLimiter.reset()
    vi.clearAllMocks()
    vi.mocked(convexService.isConvexMode).mockReturnValue(false)
    vi.useRealTimers()
  })

  it("issues private reconnect tokens, blocks missing/mismatched tokens, and binds MINIGAME.PLAYER_ACTION to socket.id", async () => {
    const server = createMockServer()
    const host = createMockSocket("sec-host", "sec-host-client")
    const alice = createMockSocket("sec-alice-1", "sec-alice-client")
    const attacker = createMockSocket("sec-attacker", "sec-alice-client")
    const aliceReal = createMockSocket("sec-alice-2", "sec-alice-client")
    const registry = Registry.getInstance()

    const game = new Game(server.io, host.socket, twoQuestionQuiz)
    registry.addGame(game)
    gameSocketHandlers({ io: server.io, socket: alice.socket })
    gameSocketHandlers({ io: server.io, socket: attacker.socket })

    game.join(alice.socket, "Alice")

    // SUCCESS_JOIN returns private reconnectToken ONLY to joining socket
    const joinPayload = alice.emitted.find(
      (e) => e.event === EVENTS.GAME.SUCCESS_JOIN,
    )?.args[0] as { gameId: string; reconnectToken?: string }

    expect(joinPayload.gameId).toBe(game.gameId)
    expect(typeof joinPayload.reconnectToken).toBe("string")
    expect(joinPayload.reconnectToken?.length).toBeGreaterThanOrEqual(32)

    // Token must NEVER appear in manager broadcasts (NEW_PLAYER)
    const newPlayerEvt = server.emitted.find(
      (e) => e.event === EVENTS.MANAGER.NEW_PLAYER,
    )?.args[0] as Record<string, unknown>

    expect("reconnectToken" in newPlayerEvt).toBe(false)

    // Attacker with stolen clientId cannot join or reconnect without token
    game.join(attacker.socket, "Imposter")
    expect(attacker.emitted.at(-1)).toMatchObject({
      event: EVENTS.GAME.ERROR_MESSAGE,
      args: ["errors:game.playerAlreadyConnected"],
    })

    game.reconnectPlayer(attacker.socket)
    expect(attacker.emitted.at(-1)).toMatchObject({
      event: EVENTS.GAME.RESET,
      args: ["errors:game.notFound"],
    })

    game.reconnectPlayer(attacker.socket, "wrong-token")
    expect(attacker.emitted.at(-1)).toMatchObject({
      event: EVENTS.GAME.RESET,
      args: ["errors:game.notFound"],
    })

    // Valid token reconnect succeeds and returns practiceRound + reconnectToken
    game.reconnectPlayer(aliceReal.socket, joinPayload.reconnectToken)
    const rcPayload = aliceReal.emitted.find(
      (e) => e.event === EVENTS.PLAYER.SUCCESS_RECONNECT,
    )?.args[0] as { practiceRound?: number; reconnectToken?: string }

    expect(rcPayload.practiceRound).toBe(1)
    expect(rcPayload.reconnectToken).toBe(joinPayload.reconnectToken)

    // MINIGAME.PLAYER_ACTION is bound strictly to socket.id (attacker socket sharing clientId is rejected)
    const actionSpy = vi.spyOn(MinigameManager.prototype, "handlePlayerAction")
    const startPromise = game.start(host.socket, "versus")
    await advanceToBuildSentence()
    await startPromise

    game.launchMinigameNow(host.socket, "floor-is-lava")
    game.continueAfterMinigame(host.socket)

    attacker.trigger(EVENTS.MINIGAME.PLAYER_ACTION, {
      gameId: game.gameId,
      data: { type: "move", payload: { x: 1 } },
    })
    expect(actionSpy).not.toHaveBeenCalled()

    gameSocketHandlers({ io: server.io, socket: aliceReal.socket })
    aliceReal.trigger(EVENTS.MINIGAME.PLAYER_ACTION, {
      gameId: game.gameId,
      data: { type: "move", payload: { x: 1 } },
    })
    expect(actionSpy).toHaveBeenCalledWith("sec-alice-client", {
      type: "move",
      payload: { x: 1 },
    })

    actionSpy.mockRestore()
    game.destroy()
  })

  it("rate-limits MANAGER.AUTH & CHECK_PIN, guards mid-flight Convex auth logout, and enforces MAX_PLAYERS_PER_GAME", async () => {
    const server = createMockServer()
    const authSock = createMockSocket("rl-auth", "rl-auth-client")
    const pinSock = createMockSocket("rl-pin", "rl-pin-client")

    managerSocketHandlers({ io: server.io, socket: authSock.socket })
    gameSocketHandlers({ io: server.io, socket: pinSock.socket })

    // 10 bad local password attempts -> 11th is rate limited
    for (let i = 0; i < 10; i += 1) {
      authSock.trigger(EVENTS.MANAGER.AUTH, "wrong")
    }

    authSock.trigger(EVENTS.MANAGER.AUTH, "wrong")
    expect(authSock.emitted.at(-1)).toMatchObject({
      event: EVENTS.MANAGER.ERROR_MESSAGE,
      args: ["errors:auth.rateLimited"],
    })

    // 15 CHECK_PIN calls -> 16th emits rateLimited + valid: false
    for (let i = 0; i < 15; i += 1) {
      pinSock.trigger(EVENTS.PLAYER.CHECK_PIN, "1234")
    }

    pinSock.emitted.length = 0
    pinSock.trigger(EVENTS.PLAYER.CHECK_PIN, "1234")
    expect(
      pinSock.emitted.some(
        (e) =>
          e.event === EVENTS.GAME.ERROR_MESSAGE &&
          e.args[0] === "errors:auth.rateLimited",
      ),
    ).toBe(true)
    expect(pinSock.emitted.at(-1)).toMatchObject({
      event: EVENTS.PLAYER.CHECK_PIN_RESULT,
      args: [{ valid: false }],
    })

    // Convex in-flight auth: concurrent second auth rejected, and LOGOUT mid-flight cancels login
    managerAuthRateLimiter.reset()
    vi.mocked(convexService.isConvexMode).mockReturnValue(true)

    let resolveAuth:
      ((_res: { ok: true; normalizedCode: string }) => void) | null = null
    vi.mocked(convexService.verifyWorkspaceAuth).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveAuth = resolve
        }),
    )

    const convexSock = createMockSocket("rl-cvx", "rl-cvx-client")
    managerSocketHandlers({ io: server.io, socket: convexSock.socket })

    convexSock.trigger(EVENTS.MANAGER.AUTH, { syncCode: "CLASS1" })
    // Second concurrent auth rejected while first is in flight
    convexSock.trigger(EVENTS.MANAGER.AUTH, { syncCode: "CLASS1" })
    expect(convexSock.emitted.at(-1)).toMatchObject({
      event: EVENTS.MANAGER.ERROR_MESSAGE,
      args: ["errors:auth.rateLimited"],
    })

    // Logout mid-flight prevents login resurrection when Convex resolves
    convexSock.trigger(EVENTS.MANAGER.LOGOUT)
    ;(
      resolveAuth as
        ((_res: { ok: true; normalizedCode: string }) => void) | null
    )?.({
      ok: true,
      normalizedCode: "CLASS1",
    })
    await Promise.resolve()
    await Promise.resolve()

    expect(manager.isLogged(convexSock.socket)).toBe(false)

    // MAX_PLAYERS_PER_GAME cap
    const host = createMockSocket("cap-host", "cap-host-client")
    const game = new Game(server.io, host.socket, sampleQuiz)

    for (let i = 0; i < MAX_PLAYERS_PER_GAME; i += 1) {
      const p = createMockSocket(`cap-p-${i}`, `cap-c-${i}`)
      game.join(p.socket, `Player${i}`)
    }

    expect(game.players).toHaveLength(MAX_PLAYERS_PER_GAME)
    const overflow = createMockSocket("cap-overflow", "cap-c-overflow")
    game.join(overflow.socket, "Overflow")
    expect(overflow.emitted.at(-1)).toMatchObject({
      event: EVENTS.GAME.ERROR_MESSAGE,
      args: ["errors:game.roomFull"],
    })
    expect(game.players).toHaveLength(MAX_PLAYERS_PER_GAME)

    game.destroy()
  })

  it("gates MINIGAME.LIST devOnly, strips showResults temp fields, protects launchMinigameNow, enforces practiceRestart completion, restores minigameOptions, and cleans up all disconnect roles", async () => {
    const server = createMockServer()
    const host = createMockSocket("eng-host", "eng-host-client")
    const guest = createMockSocket("eng-guest", "eng-guest-client")
    const alice = createMockSocket("eng-alice", "eng-alice-client")
    const bob = createMockSocket("eng-bob", "eng-bob-client")
    const registry = Registry.getInstance()

    gameSocketHandlers({ io: server.io, socket: guest.socket })
    gameSocketHandlers({ io: server.io, socket: host.socket })

    // Unauthenticated client cannot see devOnly minigames even when requesting includeDevOnly: true
    guest.trigger(EVENTS.MINIGAME.LIST, { includeDevOnly: true })
    const guestManifests = guest.emitted.at(-1)?.args[0] as Array<{
      id: string
      devOnly?: boolean
    }>
    expect(guestManifests.every((m) => !m.devOnly)).toBe(true)

    // Logged-in manager CAN request devOnly minigames
    manager.login(host.socket, { mode: "local" })
    host.trigger(EVENTS.MINIGAME.LIST, { includeDevOnly: true })
    const hostManifests = host.emitted.at(-1)?.args[0] as Array<{
      id: string
      devOnly?: boolean
    }>
    expect(hostManifests.some((m) => m.devOnly)).toBe(true)

    // Versus game checks
    const game = new Game(server.io, host.socket, sampleQuiz)
    registry.addGame(game)
    game.join(alice.socket, "Alice")
    game.join(bob.socket, "Bob")

    const mgOpts = {
      selection: "floor-is-lava",
      trigger: "every-n-questions" as const,
      everyNQuestions: 2,
    }
    const startPromise = game.start(host.socket, "versus", {
      minigame: mgOpts,
    })
    await advanceToBuildSentence()
    await startPromise

    // MANAGER.SUCCESS_RECONNECT includes minigameOptions
    host.emitted.length = 0
    game.reconnectManager(host.socket)
    const mgrRc = host.emitted.find(
      (e) => e.event === EVENTS.MANAGER.SUCCESS_RECONNECT,
    )?.args[0] as { minigameOptions?: typeof mgOpts | null }
    expect(mgrRc.minigameOptions).toEqual(mgOpts)

    // Invalid / devOnly launchMinigameNow does NOT abort active question
    game.launchMinigameNow(host.socket, "_template")
    game.submitAnswer(alice.socket, {
      submittedSentence: "Hello world",
      submittedChunks: ["Hello", "world"],
    })
    game.submitAnswer(bob.socket, {
      submittedSentence: "Hello world",
      submittedChunks: ["Hello", "world"],
    })
    await vi.advanceTimersByTimeAsync(0)

    // ShowResults stripped temporary scoring fields from Player objects
    for (const player of game.players) {
      expect("lastCorrect" in player).toBe(false)
      expect("lastPoints" in player).toBe(false)
      expect("rawAnswerIds" in player).toBe(false)
    }

    // PlayAgain purges disconnected ghosts
    game.setPlayerDisconnected(bob.socket.id)
    game.playAgain(host.socket)
    expect(game.players.map((p) => p.username)).toEqual(["Alice"])

    // Practice mode: practiceRestart blocked before completion; double-submit blocked during pending timeout
    const practiceStart = game.start(host.socket, "practice")
    await vi.advanceTimersByTimeAsync(3_000)
    await practiceStart

    game.practiceRestart(alice.socket)
    expect(game.players[0]?.practiceRound).toBe(1)

    game.practiceSubmit(alice.socket, 0, "Hello world", ["Hello", "world"])
    // Rapid second submit during 2.5s transition is ignored
    const resultsBeforeDup = server.emitted.filter(
      (e) =>
        e.target === alice.socket.id &&
        e.event === EVENTS.GAME.STATUS &&
        (e.args[0] as { name: string }).name === STATUS.SHOW_RESULT,
    ).length
    game.practiceSubmit(alice.socket, 1, "Bye now", ["Bye", "now"])
    const resultsAfterDup = server.emitted.filter(
      (e) =>
        e.target === alice.socket.id &&
        e.event === EVENTS.GAME.STATUS &&
        (e.args[0] as { name: string }).name === STATUS.SHOW_RESULT,
    ).length
    expect(resultsAfterDup).toBe(resultsBeforeDup)

    // Disconnect cleans up BOTH manager game AND manager sandbox on the same socket
    const sandbox = SandboxService.getInstance().createSession(
      server.io,
      host.socket,
      { minigameId: "_template", mode: "versus", botCount: 0 },
    )
    expect(sandbox).not.toBeNull()

    host.trigger("disconnect")
    expect(game.manager.connected).toBe(false)
    const sbSession = sandbox
      ? SandboxService.getInstance().getById(sandbox.sandboxId)
      : undefined
    expect(sbSession?.managerConnected).toBe(false)

    // Session TTL expiry check
    expect(
      manager.getSessionByClientId("eng-host-client", Date.now()),
    ).toBeDefined()
    expect(
      manager.getSessionByClientId(
        "eng-host-client",
        Date.now() + SESSION_TTL_MS + 1_000,
      ),
    ).toBeUndefined()

    game.destroy()
  })

  it("emits trailing ack callbacks for local quiz, folder, and result handlers on success, error, and unauthorized", () => {
    const server = createMockServer()
    const host = createMockSocket("ack-host", "ack-host-client")

    managerSocketHandlers({ io: server.io, socket: host.socket })
    quizzSocketHandlers({ io: server.io, socket: host.socket })
    resultsSocketHandlers({ io: server.io, socket: host.socket })

    // Unauthorized request invokes ack with ok: false
    const unauthAck = vi.fn()
    host.trigger(EVENTS.MANAGER.CREATE_FOLDER, "Unit 1", unauthAck)
    expect(unauthAck).toHaveBeenCalledWith({
      ok: false,
      error: "errors:manager.unauthorized",
    })

    manager.login(host.socket, { mode: "local" })

    const folderAck = vi.fn()
    host.trigger(EVENTS.MANAGER.CREATE_FOLDER, "Unit 1", folderAck)
    expect(folderAck).toHaveBeenCalledWith({ ok: true })

    const dupAck = vi.fn()
    host.trigger(EVENTS.QUIZZ.DUPLICATE, "quiz-1", dupAck)
    expect(dupAck).toHaveBeenCalledWith({ ok: true, data: { id: "dup-1" } })

    const sampleRes = {
      id: "res-1",
      subject: "Sub",
      date: "2026-01-01T00:00:00.000Z",
      players: [],
      questions: [],
    }
    vi.mocked(configService.getResultById).mockReturnValueOnce(sampleRes)
    const getResAck = vi.fn()
    host.trigger(EVENTS.RESULTS.GET, "res-1", getResAck)
    expect(getResAck).toHaveBeenCalledWith({ ok: true, data: sampleRes })

    vi.mocked(configService.deleteResult).mockImplementationOnce(() => {
      throw new Error("not found")
    })
    const delResAck = vi.fn()
    host.trigger(EVENTS.RESULTS.DELETE, "missing", delResAck)
    expect(delResAck).toHaveBeenCalledWith({
      ok: false,
      error: "errors:results.notFound",
    })

    manager.logout(host.socket)
  })
})

describe("Versus hands-free auto-advance", () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    Registry.getInstance().cleanup()
    vi.clearAllMocks()
    vi.useRealTimers()
  })

  it("auto-advances through responses, leaderboard, next question, and finished without manual clicks", async () => {
    const server = createMockServer()
    const host = createMockSocket("auto-host", "auto-host-client")
    const alice = createMockSocket("auto-alice", "auto-alice-client")
    const game = new Game(server.io, host.socket, twoQuestionQuiz)

    game.join(alice.socket, "Alice")
    const startPromise = game.start(host.socket, "versus", {
      autoAdvance: true,
    })
    await advanceToBuildSentence()
    await startPromise

    // Submit answer to finish question 1 early -> SHOW_RESPONSES
    game.submitAnswer(alice.socket, {
      submittedSentence: "Hello world",
      submittedChunks: ["Hello", "world"],
    })
    await vi.advanceTimersByTimeAsync(0)

    const getHostStatuses = () =>
      server.emitted
        .filter(
          (e) =>
            e.target === host.socket.id && e.event === EVENTS.GAME.STATUS,
        )
        .map((e) => (e.args[0] as { name: string }).name)

    expect(getHostStatuses().at(-1)).toBe(STATUS.SHOW_RESPONSES)

    // 5s -> SHOW_LEADERBOARD
    await vi.advanceTimersByTimeAsync(5_000)
    expect(getHostStatuses().at(-1)).toBe(STATUS.SHOW_LEADERBOARD)

    // 5s -> Question 2 SHOW_QUESTION
    await vi.advanceTimersByTimeAsync(5_000)
    expect(
      server.emitted
        .filter((e) => e.event === EVENTS.GAME.STATUS)
        .map((e) => (e.args[0] as { name: string }).name)
        .at(-1),
    ).toBe(STATUS.SHOW_QUESTION)

    // Wait for Q2 cooldown (3s) then answer Q2 -> SHOW_RESPONSES
    await vi.advanceTimersByTimeAsync(3_000)
    game.submitAnswer(alice.socket, {
      submittedSentence: "Bye now",
      submittedChunks: ["Bye", "now"],
    })
    await vi.advanceTimersByTimeAsync(0)
    expect(getHostStatuses().at(-1)).toBe(STATUS.SHOW_RESPONSES)

    // 5s on last question -> FINISHED
    await vi.advanceTimersByTimeAsync(5_000)
    expect(getHostStatuses().at(-1)).toBe(STATUS.FINISHED)

    game.destroy()
  })

  it("cancels countdown when toggled off, resumes when toggled on, and reports state on reconnect", async () => {
    const server = createMockServer()
    const host = createMockSocket("auto-h2", "auto-h2-client")
    const alice = createMockSocket("auto-a2", "auto-a2-client")
    const game = new Game(server.io, host.socket, twoQuestionQuiz)

    game.join(alice.socket, "Alice")
    const startPromise = game.start(host.socket, "versus", {
      autoAdvance: true,
    })
    await advanceToBuildSentence()
    await startPromise

    game.submitAnswer(alice.socket, {
      submittedSentence: "Hello world",
      submittedChunks: ["Hello", "world"],
    })
    await vi.advanceTimersByTimeAsync(0)

    // Toggle off after 2s -> should not advance
    await vi.advanceTimersByTimeAsync(2_000)
    game.setAutoAdvance(false)
    await vi.advanceTimersByTimeAsync(10_000)

    const getLastHostStatus = () =>
      server.emitted
        .filter(
          (e) =>
            e.target === host.socket.id && e.event === EVENTS.GAME.STATUS,
        )
        .map((e) => (e.args[0] as { name: string }).name)
        .at(-1)

    expect(getLastHostStatus()).toBe(STATUS.SHOW_RESPONSES)

    // Reconnect reports enabled: false, remainingMs: null
    game.reconnectManager(host.socket)
    const lastReconnect = host.emitted
      .filter((e) => e.event === EVENTS.MANAGER.SUCCESS_RECONNECT)
      .at(-1)
    expect(lastReconnect?.args[0]).toMatchObject({
      autoAdvance: { enabled: false, remainingMs: null },
    })

    // Toggle back on -> schedules fresh 5s countdown
    game.setAutoAdvance(true)
    await vi.advanceTimersByTimeAsync(2_000)
    game.reconnectManager(host.socket)
    const activeReconnect = host.emitted
      .filter((e) => e.event === EVENTS.MANAGER.SUCCESS_RECONNECT)
      .at(-1)
    expect(activeReconnect).toBeDefined()

    if (!activeReconnect) {
      throw new Error("Expected SUCCESS_RECONNECT event")
    }

    const reconnectAuto = (
      activeReconnect.args[0] as {
        autoAdvance: { enabled: boolean; remainingMs: number | null }
      }
    ).autoAdvance
    expect(reconnectAuto.enabled).toBe(true)
    expect(reconnectAuto.remainingMs).toBeGreaterThan(0)
    expect(reconnectAuto.remainingMs).toBeLessThanOrEqual(3_000)

    await vi.advanceTimersByTimeAsync(3_000)
    expect(getLastHostStatus()).toBe(STATUS.SHOW_LEADERBOARD)

    game.destroy()
  })

  it("clears the old timer on manual advance so it does not double-advance", async () => {
    const server = createMockServer()
    const host = createMockSocket("auto-h3", "auto-h3-client")
    const alice = createMockSocket("auto-a3", "auto-a3-client")
    const game = new Game(server.io, host.socket, twoQuestionQuiz)

    game.join(alice.socket, "Alice")
    const startPromise = game.start(host.socket, "versus", {
      autoAdvance: true,
    })
    await advanceToBuildSentence()
    await startPromise

    game.submitAnswer(alice.socket, {
      submittedSentence: "Hello world",
      submittedChunks: ["Hello", "world"],
    })
    await vi.advanceTimersByTimeAsync(0)

    // Advance manually after 2s; 3s later (when old 5s timer would fire) must still be on leaderboard
    await vi.advanceTimersByTimeAsync(2_000)
    game.showLeaderboard(host.socket)

    const getLeaderboardCount = () =>
      server.emitted.filter(
        (e) =>
          e.target === host.socket.id &&
          e.event === EVENTS.GAME.STATUS &&
          (e.args[0] as { name: string }).name === STATUS.SHOW_LEADERBOARD,
      ).length

    const getShowQuestionCount = () =>
      server.emitted.filter(
        (e) =>
          e.event === EVENTS.GAME.STATUS &&
          (e.args[0] as { name: string }).name === STATUS.SHOW_QUESTION,
      ).length

    expect(getLeaderboardCount()).toBe(1)
    expect(getShowQuestionCount()).toBe(1)

    await vi.advanceTimersByTimeAsync(3_000)
    expect(getShowQuestionCount()).toBe(1)

    // Remaining 2s of the new leaderboard timer advances to Q2 once
    await vi.advanceTimersByTimeAsync(2_000)
    expect(getShowQuestionCount()).toBe(2)

    game.destroy()
  })
})

describe("Versus Team Mode", () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    Registry.getInstance().cleanup()
    vi.clearAllMocks()
    vi.useRealTimers()
  })

  it("auto-assigns players, re-buckets when shrinking teamCount, balances, supports self-pick, and clears on disable", () => {
    const server = createMockServer()
    const host = createMockSocket("team-h1", "team-h1-c")
    const p1 = createMockSocket("team-p1", "team-p1-c")
    const p2 = createMockSocket("team-p2", "team-p2-c")
    const p3 = createMockSocket("team-p3", "team-p3-c")
    const p4 = createMockSocket("team-p4", "team-p4-c")
    const game = new Game(server.io, host.socket, twoQuestionQuiz)

    game.join(p1.socket, "P1")
    game.join(p2.socket, "P2")
    game.join(p3.socket, "P3")
    game.join(p4.socket, "P4")

    game.setTeamConfig(host.socket, { enabled: true, teamCount: 4 })
    expect(game.players.map((p) => p.teamId)).toEqual([
      "red",
      "blue",
      "green",
      "gold",
    ])

    // Shrink 4 -> 2 teams: green & gold re-bucket into red & blue
    game.setTeamConfig(host.socket, { teamCount: 2 })
    expect(
      game.players.every((p) => p.teamId === "red" || p.teamId === "blue"),
    ).toBe(true)

    // Self-pick rejected while assignment is "auto"
    game.assignPlayerTeam(host.socket, p1.socket.id, "red")
    game.selectTeam(p1.socket, "blue")
    expect(game.playerManager.findById(p1.socket.id)?.teamId).toBe("red")

    // Switch to "self" -> student can pick
    game.setTeamConfig(host.socket, { assignment: "self" })
    game.selectTeam(p1.socket, "blue")
    expect(game.playerManager.findById(p1.socket.id)?.teamId).toBe("blue")

    // Non-host cannot balance or assign
    game.balanceTeams(p1.socket)
    game.assignPlayerTeam(p1.socket, p1.socket.id, "red")
    expect(game.playerManager.findById(p1.socket.id)?.teamId).toBe("blue")

    // Balance distributes evenly across 2 teams
    game.balanceTeams(host.socket)
    const redCount = game.players.filter((p) => p.teamId === "red").length
    const blueCount = game.players.filter((p) => p.teamId === "blue").length
    expect(redCount).toBe(2)
    expect(blueCount).toBe(2)

    // Disabling clears all teamIds
    game.setTeamConfig(host.socket, { enabled: false })
    expect(game.players.every((p) => p.teamId === undefined)).toBe(true)

    game.destroy()
  })

  it("scores team leaderboard and podium in average/total modes, persists GameResult.teams, and syncs reconnects", async () => {
    const server = createMockServer()
    const host = createMockSocket("team-h2", "team-h2-c")
    const alice = createMockSocket("team-a", "team-a-c")
    const bob = createMockSocket("team-b", "team-b-c")
    const cara = createMockSocket("team-c", "team-c-c")
    const game = new Game(server.io, host.socket, twoQuestionQuiz)

    game.join(alice.socket, "Alice")
    game.join(bob.socket, "Bob")
    game.join(cara.socket, "Cara")

    game.setTeamConfig(host.socket, {
      enabled: true,
      teamCount: 2,
      scoring: "average",
    })
    game.assignPlayerTeam(host.socket, alice.socket.id, "red")
    game.assignPlayerTeam(host.socket, bob.socket.id, "red")
    game.assignPlayerTeam(host.socket, cara.socket.id, "blue")

    const startPromise = game.start(host.socket, "versus")
    await advanceToBuildSentence()
    await startPromise

    // Alice (red) and Cara (blue) answer right, Bob (red) answers wrong -> red avg = half of blue
    game.submitAnswer(alice.socket, {
      submittedSentence: "Hello world",
      submittedChunks: ["Hello", "world"],
    })
    game.submitAnswer(cara.socket, {
      submittedSentence: "Hello world",
      submittedChunks: ["Hello", "world"],
    })
    game.submitAnswer(bob.socket, {
      submittedSentence: "world Hello",
      submittedChunks: ["world", "Hello"],
    })
    await vi.advanceTimersByTimeAsync(0)

    const aliceResult = server.emitted
      .filter(
        (e) =>
          e.target === alice.socket.id &&
          e.event === EVENTS.GAME.STATUS &&
          (e.args[0] as { name: string }).name === STATUS.SHOW_RESULT,
      )
      .at(-1)
    expect(aliceResult?.args[0]).toMatchObject({
      data: { teamId: "red", teamRank: 2 },
    })

    // Check SHOW_LEADERBOARD includes team standings
    game.showLeaderboard(host.socket)
    const lb = server.emitted
      .filter(
        (e) =>
          e.target === host.socket.id &&
          e.event === EVENTS.GAME.STATUS &&
          (e.args[0] as { name: string }).name === STATUS.SHOW_LEADERBOARD,
      )
      .at(-1)

    if (!lb) {
      throw new Error("Expected SHOW_LEADERBOARD event")
    }

    const lbData = (
      lb.args[0] as {
        data: { teamLeaderboard: Array<{ teamId: string; points: number }> }
      }
    ).data
    expect(lbData.teamLeaderboard[0]?.teamId).toBe("blue")
    expect(lbData.teamLeaderboard[1]?.teamId).toBe("red")

    // Reconnect preserves teamConfig and player.teamId
    game.reconnectManager(host.socket)
    expect(
      host.emitted
        .filter((e) => e.event === EVENTS.MANAGER.SUCCESS_RECONNECT)
        .at(-1)?.args[0],
    ).toMatchObject({
      teamConfig: { enabled: true, teamCount: 2, scoring: "average" },
    })

    game.reconnectPlayer(
      alice.socket,
      game.getPlayerReconnectToken("team-a-c"),
    )
    expect(
      alice.emitted
        .filter((e) => e.event === EVENTS.PLAYER.SUCCESS_RECONNECT)
        .at(-1)?.args[0],
    ).toMatchObject({
      player: { teamId: "red" },
      teamConfig: { enabled: true, teamCount: 2, scoring: "average" },
    })

    // End early -> FINISHED includes teamTop and GameResult persists teams
    game.endGameEarly(host.socket)
    const finished = server.emitted
      .filter(
        (e) =>
          e.target === host.socket.id &&
          e.event === EVENTS.GAME.STATUS &&
          (e.args[0] as { name: string }).name === STATUS.FINISHED,
      )
      .at(-1)
    expect(finished?.args[0]).toMatchObject({
      data: {
        teamTop: [
          expect.objectContaining({ teamId: "blue" }),
          expect.objectContaining({ teamId: "red" }),
        ],
      },
    })

    const savedResult = vi.mocked(configService.saveResult).mock.calls.at(-1)?.[0]
    expect(savedResult?.teamScoring).toBe("average")
    expect(savedResult?.teams?.map((t) => t.teamId)).toEqual(["blue", "red"])
    expect(
      savedResult?.players.find((p) => p.username === "Alice")?.teamId,
    ).toBe("red")

    game.destroy()
  })

  it("forwards teamId into MinigamePlayer on round launch", async () => {
    const server = createMockServer()
    const host = createMockSocket("team-h3", "team-h3-c")
    const alice = createMockSocket("team-mg-a", "team-mg-a-c")
    const game = new Game(server.io, host.socket, twoQuestionQuiz)

    game.join(alice.socket, "Alice")
    game.setTeamConfig(host.socket, { enabled: true, teamCount: 2 })
    game.assignPlayerTeam(host.socket, alice.socket.id, "blue")

    const startSpy = vi.spyOn(MinigameManager.prototype, "startRound")
    const startPromise = game.start(host.socket, "versus")
    await advanceToBuildSentence()
    await startPromise

    game.launchMinigameNow(host.socket, "floor-is-lava")
    game.continueAfterMinigame(host.socket)

    const mgActive = server.emitted
      .filter(
        (e) =>
          e.event === EVENTS.GAME.STATUS &&
          (e.args[0] as { name: string }).name === STATUS.MINIGAME_ACTIVE,
      )
      .at(-1)

    if (!mgActive) {
      throw new Error("Expected MINIGAME_ACTIVE event")
    }

    const mgPlayers = (
      mgActive.args[0] as {
        data: { players: Array<{ username: string; teamId?: string }> }
      }
    ).data.players
    expect(mgPlayers.find((p) => p.username === "Alice")?.teamId).toBe("blue")

    startSpy.mockRestore()
    game.destroy()
  })
})

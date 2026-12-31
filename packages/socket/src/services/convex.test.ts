import type { GameResult, SentenceQuestion } from "@razzia/common/types/game"
import {
  drainPendingSaves,
  fetchQuizForGame,
  isConvexMode,
  resetConvexClientForTests,
  saveGameResult,
  verifyWorkspace,
  verifyWorkspaceAuth,
} from "@razzia/socket/services/convex"
import { ConvexError } from "convex/values"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mockQuery = vi.fn()
const mockMutation = vi.fn()

vi.mock("convex/browser", () => ({
  ConvexHttpClient: class MockConvexHttpClient {
    query = mockQuery
    mutation = mockMutation
  },
}))

const sampleResult: GameResult = {
  id: "result-1",
  subject: "Unit Test Quiz",
  date: "2026-12-22T12:00:00.000Z",
  mode: "versus",
  players: [{ username: "Alice", points: 1000, rank: 1 }],
  questions: [],
}

describe("convex service", () => {
  const originalUrl = process.env.CONVEX_URL

  beforeEach(() => {
    process.env.CONVEX_URL = "https://example.convex.cloud"
    resetConvexClientForTests()
    mockQuery.mockReset()
    mockMutation.mockReset()
  })

  afterEach(() => {
    if (originalUrl === undefined) {
      delete process.env.CONVEX_URL
    } else {
      process.env.CONVEX_URL = originalUrl
    }

    resetConvexClientForTests()
    vi.useRealTimers()
  })

  it("detects Convex mode from CONVEX_URL", () => {
    expect(isConvexMode()).toBe(true)
    process.env.CONVEX_URL = "   "
    expect(isConvexMode()).toBe(false)
    delete process.env.CONVEX_URL
    expect(isConvexMode()).toBe(false)
  })

  it("verifies workspaces via query", async () => {
    mockQuery.mockResolvedValueOnce({ ok: true, normalizedCode: "DEMO" })

    const result = await verifyWorkspace({
      syncCode: "demo",
      pin: "1234",
      origin: "https://app.example.com",
    })

    expect(result).toEqual({ ok: true, normalizedCode: "DEMO" })
    expect(mockQuery).toHaveBeenCalledTimes(1)
  })

  it("heals missing correctChunks in memory without writing to disk", async () => {
    mockQuery.mockResolvedValueOnce({
      id: "quiz-1",
      subject: "Healed Quiz",
      folder: "",
      favorite: false,
      updatedAt: 1000,
      questionsJson: JSON.stringify([
        {
          prompt: "Say hi",
          scrambledChunks: ["there", "Hi"],
          correctSentence: "Hi there",
          cooldown: 3,
          time: 30,
        },
      ]),
    })

    const quiz = await fetchQuizForGame({ syncCode: "DEMO" }, "quiz-1")

    expect(quiz).not.toBeNull()

    if (!quiz) {
      throw new Error("Expected quiz to be loaded")
    }

    expect(quiz.id).toBe("quiz-1")
    expect((quiz.questions[0] as SentenceQuestion).correctChunks).toEqual([
      "Hi",
      "there",
    ])
    expect(mockQuery).toHaveBeenCalledWith(expect.anything(), {
      syncCode: "DEMO",
      id: "quiz-1",
    })
  })

  it("heals sentence questions without mutating single or multi choice questions", async () => {
    mockQuery.mockResolvedValueOnce({
      id: "quiz-mixed",
      subject: "Mixed Quiz",
      folder: "",
      favorite: false,
      updatedAt: 1000,
      questionsJson: JSON.stringify([
        {
          prompt: "Say hi",
          scrambledChunks: ["there", "Hi"],
          correctSentence: "Hi there",
          cooldown: 3,
          time: 30,
        },
        {
          type: "single",
          prompt: "Pick one",
          answers: ["A", "B"],
          solutions: [1],
          cooldown: 3,
          time: 20,
        },
        {
          type: "multi",
          prompt: "Pick many",
          answers: ["X", "Y", "Z"],
          solutions: [0, 2],
          options: { scoringMode: "lenient" },
          cooldown: 3,
          time: 25,
        },
      ]),
    })

    const quiz = await fetchQuizForGame({ syncCode: "DEMO" }, "quiz-mixed")

    expect(quiz).not.toBeNull()
    expect(quiz?.questions[0]).toMatchObject({
      type: "sentence",
      correctChunks: ["Hi", "there"],
    })
    expect(quiz?.questions[1]).toEqual({
      type: "single",
      prompt: "Pick one",
      answers: ["A", "B"],
      solutions: [1],
      cooldown: 3,
      time: 20,
    })
    expect(quiz?.questions[2]).toEqual({
      type: "multi",
      prompt: "Pick many",
      answers: ["X", "Y", "Z"],
      solutions: [0, 2],
      options: { scoringMode: "lenient" },
      cooldown: 3,
      time: 25,
    })
  })

  it("returns null for missing or invalid Convex quizzes", async () => {
    mockQuery.mockResolvedValueOnce(null)
    expect(await fetchQuizForGame({ syncCode: "DEMO" }, "missing")).toBeNull()

    mockQuery.mockResolvedValueOnce({
      id: "bad-json",
      subject: "Bad JSON",
      folder: "",
      favorite: false,
      updatedAt: 1000,
      questionsJson: "{not-json",
    })
    expect(await fetchQuizForGame({ syncCode: "DEMO" }, "bad-json")).toBeNull()

    mockQuery.mockResolvedValueOnce({
      id: "bad-shape",
      subject: "Bad Shape",
      folder: "",
      favorite: false,
      updatedAt: 1000,
      questionsJson: JSON.stringify([{ prompt: "missing fields" }]),
    })
    expect(await fetchQuizForGame({ syncCode: "DEMO" }, "bad-shape")).toBeNull()
  })

  it("retries once on transient errors and does not retry ConvexError", async () => {
    vi.useFakeTimers()

    mockMutation
      .mockRejectedValueOnce(new Error("network timeout"))
      .mockResolvedValueOnce({ id: "result-1" })

    const retryPromise = saveGameResult(
      { syncCode: "DEMO", pin: "1234" },
      sampleResult,
      "quiz-1",
    )

    await vi.advanceTimersByTimeAsync(1000)
    await retryPromise

    expect(mockMutation).toHaveBeenCalledTimes(2)
    expect(mockMutation).toHaveBeenLastCalledWith(expect.anything(), {
      syncCode: "DEMO",
      pin: "1234",
      id: "result-1",
      quizId: "quiz-1",
      subject: "Unit Test Quiz",
      date: "2026-12-22T12:00:00.000Z",
      playedAt: Date.parse("2026-12-22T12:00:00.000Z"),
      mode: "versus",
      playerCount: 1,
      resultJson: JSON.stringify(sampleResult),
    })

    mockMutation.mockReset()
    mockMutation.mockRejectedValueOnce(new ConvexError("INVALID_PIN"))

    await saveGameResult({ syncCode: "DEMO" }, sampleResult)
    expect(mockMutation).toHaveBeenCalledTimes(1)
  })

  it("verifies workspace auth via mutation, supports exponential backoff with fresh creds, failure callback, and drainPendingSaves", async () => {
    vi.useFakeTimers()

    mockMutation.mockResolvedValueOnce({ ok: true, normalizedCode: "AUTH1" })
    const authRes = await verifyWorkspaceAuth({
      syncCode: "auth1",
      pin: "1234",
    })
    expect(authRes).toEqual({ ok: true, normalizedCode: "AUTH1" })

    // Falls back to legacy verifyWorkspace query only when mutation is missing
    mockMutation.mockRejectedValueOnce(
      new Error(
        "Could not find public function for 'sync:verifyWorkspaceAuth'",
      ),
    )
    mockQuery.mockResolvedValueOnce({ ok: true, normalizedCode: "LEGACY" })
    const fallbackRes = await verifyWorkspaceAuth({ syncCode: "legacy" })
    expect(fallbackRes).toEqual({ ok: true, normalizedCode: "LEGACY" })

    // Falls back when production Convex redacts missing-function error
    mockMutation.mockRejectedValueOnce(
      new Error("[Request ID: abc123] Server Error"),
    )
    mockQuery.mockResolvedValueOnce({ ok: true, normalizedCode: "PRODLEG" })
    const prodFallbackRes = await verifyWorkspaceAuth({ syncCode: "prodleg" })
    expect(prodFallbackRes).toEqual({ ok: true, normalizedCode: "PRODLEG" })

    // Does not swallow real ConvexError application errors
    const appErr = new ConvexError({ code: "RATE_LIMITED", message: "Slow down" })
    mockMutation.mockRejectedValueOnce(appErr)
    await expect(verifyWorkspaceAuth({ syncCode: "limited" })).rejects.toBe(
      appErr,
    )

    // Exponential backoff (3 retries: 500ms, 1000ms, 2000ms) + fresh creds provider + onFailure
    mockMutation.mockReset()
    let currentPin = "1111"
    const onFailure = vi.fn()

    mockMutation
      .mockRejectedValueOnce(new Error("transient 1"))
      .mockRejectedValueOnce(new Error("transient 2"))
      .mockRejectedValueOnce(new Error("transient 3"))
      .mockRejectedValueOnce(new Error("transient 4"))

    const failPromise = saveGameResult(
      () => ({ syncCode: "DEMO", pin: currentPin }),
      sampleResult,
      { quizId: "q-exp", onFailure },
    )

    currentPin = "2222"
    await vi.advanceTimersByTimeAsync(500)
    await vi.advanceTimersByTimeAsync(1_000)
    await vi.advanceTimersByTimeAsync(2_000)
    await failPromise

    expect(mockMutation).toHaveBeenCalledTimes(4)
    expect(mockMutation).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ pin: "2222", quizId: "q-exp" }),
    )
    expect(onFailure).toHaveBeenCalledTimes(1)

    // DrainPendingSaves waits for active in-flight saves to settle
    mockMutation.mockReset()
    let resolveSave: ((_val: { id: string }) => void) | null = null
    mockMutation.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveSave = resolve
        }),
    )

    void saveGameResult({ syncCode: "DEMO" }, sampleResult)
    let drained = false
    const drainPromise = drainPendingSaves(5_000).then(() => {
      drained = true
    })

    await Promise.resolve()
    expect(drained).toBe(false)
    ;(resolveSave as ((_val: { id: string }) => void) | null)?.({
      id: "result-1",
    })
    await drainPromise
    expect(drained).toBe(true)
  })
})

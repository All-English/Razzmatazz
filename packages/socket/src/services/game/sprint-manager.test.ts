import { PRACTICE_MODE_TIME } from "@razzia/common/constants"
import type { Player, Question } from "@razzia/common/types/game"
import type { SprintProgressData } from "@razzia/common/types/game/socket"
import { STATUS, type StatusDataMap } from "@razzia/common/types/game/status"
import {
  isAnswerCorrect,
  SprintManager,
} from "@razzia/socket/services/game/sprint-manager"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const SAMPLE_QUESTIONS: Question[] = [
  {
    prompt: "Q1",
    scrambledChunks: ["go", "I"],
    correctChunks: ["I", "go"],
    correctSentence: "I go",
    cooldown: 0,
    time: 30,
  },
  {
    prompt: "Q2",
    scrambledChunks: ["run", "We"],
    correctChunks: ["We", "run"],
    correctSentence: "We run",
    cooldown: 0,
    time: 30,
  },
]

const makePlayer = (id: string, username: string): Player => ({
  id: `sock-${id}`,
  clientId: `client-${id}`,
  username,
  connected: true,
  points: 0,
  streak: 0,
})

const createSprintHarness = (players: Player[]) => {
  const sentStatuses: Array<{
    target: string
    status: string
    data: StatusDataMap[keyof StatusDataMap]
  }> = []
  const progressEvents: SprintProgressData[] = []
  const wrongEvents: string[] = []
  const questionUpdates: Array<{
    socketId: string
    current: number
    total: number
  }> = []
  const quizAttempts: Array<{
    clientId: string
    correct: boolean
    points: number
  }> = []
  let unlockedCount = 0
  let endedAfterFailureCount = 0
  let allowRetryAfterFailure = true

  const sprint = new SprintManager({
    getQuestions: () => SAMPLE_QUESTIONS,
    getPlayers: () => players,
    getPlayerById: (socketId) => players.find((p) => p.id === socketId),
    sendStatus: (target, status, data) => {
      sentStatuses.push({ target, status, data })
    },
    emitProgress: (data) => {
      progressEvents.push(data)
    },
    emitWrong: (socketId) => {
      wrongEvents.push(socketId)
    },
    emitUpdateQuestion: (socketId, data) => {
      questionUpdates.push({ socketId, ...data })
    },
    onQuizAttempt: ({ player, correct, points }) => {
      quizAttempts.push({ clientId: player.clientId, correct, points })
    },
    onSprintUnlocked: () => {
      unlockedCount += 1
    },
    shouldRetryAfterFailure: () => allowRetryAfterFailure,
    onSprintEndedAfterFailure: () => {
      endedAfterFailureCount += 1
    },
  })

  return {
    sprint,
    sentStatuses,
    progressEvents,
    wrongEvents,
    questionUpdates,
    quizAttempts,
    getUnlockedCount: () => unlockedCount,
    getEndedAfterFailureCount: () => endedAfterFailureCount,
    setAllowRetryAfterFailure: (value: boolean) => {
      allowRetryAfterFailure = value
    },
  }
}

describe("SprintManager", () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it("matches answers identically by chunks or normalized sentence", () => {
    expect(isAnswerCorrect(SAMPLE_QUESTIONS[0], "I go", ["I", "go"])).toBe(true)
    expect(isAnswerCorrect(SAMPLE_QUESTIONS[0], "go I", ["go", "I"])).toBe(
      false,
    )
    expect(isAnswerCorrect(SAMPLE_QUESTIONS[0], "i go!", [])).toBe(true)
  })

  it("uses default goal, duration, and endless rounds when omitted", () => {
    const players = [
      makePlayer("1", "A"),
      makePlayer("2", "B"),
      makePlayer("3", "C"),
    ]
    const { sprint, progressEvents, sentStatuses } =
      createSprintHarness(players)

    sprint.configure({})
    sprint.startNextRound()

    expect(progressEvents[0]).toEqual({
      roundNumber: 1,
      totalRounds: 0,
      current: 0,
      goal: 6,
      remainingSec: 60,
      durationSec: 60,
      status: "active",
    })
    expect(sprint.hasMoreRounds()).toBe(true)

    const buildStatuses = sentStatuses.filter(
      (entry) => entry.status === STATUS.BUILD_SENTENCE,
    )

    expect(buildStatuses).toHaveLength(3)
    expect(buildStatuses[0]?.data).toMatchObject({
      sprintMode: true,
      time: PRACTICE_MODE_TIME,
      questionIndex: 0,
    })
  })

  it("handles wrong retry, cycling questions, stats tracking, and unlock transition", () => {
    const players = [makePlayer("a", "Alice")]
    const {
      sprint,
      wrongEvents,
      quizAttempts,
      progressEvents,
      sentStatuses,
      getUnlockedCount,
    } = createSprintHarness(players)

    sprint.configure({ durationSec: 30, goal: 3, totalRounds: 2 })
    sprint.startNextRound()

    // Wrong answer stays on question 0 and emits PRACTICE_WRONG
    sprint.submit("sock-a", {
      questionIndex: 0,
      submittedSentence: "go I",
      submittedChunks: ["go", "I"],
    })
    expect(wrongEvents).toEqual(["sock-a"])
    expect(quizAttempts).toEqual([
      { clientId: "client-a", correct: false, points: 0 },
    ])

    // Correct #1 (qIndex 0 -> penalty of 200 for 1 prior error = 800 pts)
    sprint.submit("sock-a", {
      questionIndex: 0,
      submittedSentence: "I go",
      submittedChunks: ["I", "go"],
    })
    expect(quizAttempts[1]).toEqual({
      clientId: "client-a",
      correct: true,
      points: 800,
    })
    expect(progressEvents[progressEvents.length - 1]).toMatchObject({
      current: 1,
      recentSolver: "Alice",
      status: "active",
    })

    // Advances to question 1 after ~1s
    vi.advanceTimersByTime(1000)
    const reconnectQ1 = sprint.getQuestionStatusForPlayer(players[0])
    expect(reconnectQ1?.status.data.questionIndex).toBe(1)
    expect(reconnectQ1?.status.data.sprintMode).toBe(true)

    // Correct #2 (qIndex 1 -> wraps seamlessly back to 0)
    sprint.submit("sock-a", {
      questionIndex: 1,
      submittedSentence: "We run",
      submittedChunks: ["We", "run"],
    })
    vi.advanceTimersByTime(1000)
    const reconnectWrapped = sprint.getQuestionStatusForPlayer(players[0])
    expect(reconnectWrapped?.status.data.questionIndex).toBe(0)

    // Correct #3 reaches goal -> unlocked, waits 2.5s before callback
    sprint.submit("sock-a", {
      questionIndex: 0,
      submittedSentence: "I go",
      submittedChunks: ["I", "go"],
    })
    expect(progressEvents[progressEvents.length - 1]?.status).toBe("unlocked")
    expect(getUnlockedCount()).toBe(0)

    vi.advanceTimersByTime(2499)
    expect(getUnlockedCount()).toBe(0)

    vi.advanceTimersByTime(1)
    expect(getUnlockedCount()).toBe(1)

    const resultStatuses = sentStatuses.filter(
      (entry) => entry.status === STATUS.SHOW_RESULT,
    )
    expect(resultStatuses).toHaveLength(3)
  })

  it("restarts automatically on timeout failure without advancing roundNumber", () => {
    const players = [makePlayer("a", "Alice")]
    const { sprint, progressEvents, getUnlockedCount } =
      createSprintHarness(players)

    sprint.configure({ durationSec: 2, goal: 5, totalRounds: 1 })
    sprint.startNextRound()
    expect(sprint.hasMoreRounds()).toBe(false)

    vi.advanceTimersByTime(2000)
    expect(progressEvents[progressEvents.length - 1]).toMatchObject({
      roundNumber: 1,
      status: "failed",
      current: 0,
    })

    vi.advanceTimersByTime(3000)
    expect(progressEvents[progressEvents.length - 1]).toMatchObject({
      roundNumber: 1,
      status: "active",
      current: 0,
      remainingSec: 2,
    })
    expect(getUnlockedCount()).toBe(0)
  })

  it("immediately unlocks on skipToMinigame and cleans up timers on abort/reset", () => {
    const players = [makePlayer("a", "Alice")]
    const { sprint, progressEvents, getUnlockedCount } =
      createSprintHarness(players)

    sprint.configure({ durationSec: 10, goal: 5 })
    sprint.startNextRound()
    sprint.skipToMinigame()

    expect(getUnlockedCount()).toBe(1)
    expect(progressEvents[progressEvents.length - 1]?.status).toBe("unlocked")

    // Advancing timers must not emit extra countdown ticks
    const countAfterSkip = progressEvents.length
    vi.advanceTimersByTime(20_000)
    expect(progressEvents.length).toBe(countAfterSkip)

    sprint.startNextRound()
    sprint.abort()
    const countAfterAbort = progressEvents.length
    vi.advanceTimersByTime(20_000)
    expect(progressEvents.length).toBe(countAfterAbort)

    sprint.startNextRound()
    sprint.reset()
    expect(sprint.isActive()).toBe(false)
    expect(sprint.getRoundNumber()).toBe(0)
  })

  it("stops instead of retrying when shouldRetryAfterFailure returns false", () => {
    const players = [makePlayer("a", "Alice")]
    const {
      sprint,
      progressEvents,
      getEndedAfterFailureCount,
      setAllowRetryAfterFailure,
    } = createSprintHarness(players)

    setAllowRetryAfterFailure(false)
    sprint.configure({ durationSec: 2, goal: 5, totalRounds: 0 })
    sprint.startNextRound()

    vi.advanceTimersByTime(2000)
    expect(progressEvents[progressEvents.length - 1]).toMatchObject({
      roundNumber: 1,
      status: "failed",
      endingSession: true,
    })
    expect(getEndedAfterFailureCount()).toBe(0)

    vi.advanceTimersByTime(3000)
    expect(getEndedAfterFailureCount()).toBe(1)
    expect(sprint.isActive()).toBe(false)
    expect(progressEvents[progressEvents.length - 1]?.status).toBe("failed")
  })
})

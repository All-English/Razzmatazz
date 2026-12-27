import { PRACTICE_MODE_TIME } from "@razzia/common/constants"
import type {
  Player,
  Question,
  SentenceQuestion,
} from "@razzia/common/types/game"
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

  it("shuffles independently per player and avoids repeating back-to-back on wrap", () => {
    const fiveQuestions: SentenceQuestion[] = Array.from(
      { length: 5 },
      (_, idx) => ({
        prompt: `Q${idx}`,
        scrambledChunks: [`word${idx}`, "I"],
        correctChunks: ["I", `word${idx}`],
        correctSentence: `I word${idx}`,
        cooldown: 0,
        time: 30,
      }),
    )
    const players = [makePlayer("a", "Alice"), makePlayer("b", "Bob")]
    const sentStatuses: Array<{
      target: string
      status: string
      data: StatusDataMap[keyof StatusDataMap]
    }> = []

    const sprint = new SprintManager({
      getQuestions: () => fiveQuestions,
      getPlayers: () => players,
      getPlayerById: (socketId) => players.find((p) => p.id === socketId),
      sendStatus: (target, status, data) => {
        sentStatuses.push({ target, status, data })
      },
      emitProgress: vi.fn(),
      emitWrong: vi.fn(),
      emitUpdateQuestion: vi.fn(),
      onQuizAttempt: vi.fn(),
      onSprintUnlocked: vi.fn(),
    })

    const randomValues = [
      // Alice pass 1: [0, 1, 2, 3, 4] (starts with 0, ends with 4)
      0.99, 0.99, 0.99, 0.99,
      // Bob pass 1: [1, 2, 3, 4, 0] (starts with 1 != 0)
      0.0, 0.0, 0.0, 0.0,
      // Alice wrap pass 2: produces [4, 1, 2, 3, 0] so avoidFirst guard swaps index 0 (4) with index 1 (1)
      0.0,
      0.99, 0.99, 0.99, 0.0,
    ]
    let randIdx = 0
    const randomSpy = vi.spyOn(Math, "random").mockImplementation(() => {
      const value = randomValues[randIdx % randomValues.length]
      randIdx += 1

      return value
    })

    try {
      sprint.configure({ durationSec: 60, goal: 20, shuffle: true })
      sprint.startNextRound()

      const aliceOrder: number[] = []
      const bobOrder: number[] = []

      const initialAlice = sprint.getQuestionStatusForPlayer(players[0])
      const initialBob = sprint.getQuestionStatusForPlayer(players[1])

      expect(initialAlice?.status.data.questionIndex).not.toBe(
        initialBob?.status.data.questionIndex,
      )

      for (let step = 0; step < 6; step += 1) {
        const current = sprint.getQuestionStatusForPlayer(players[0])
        const qIndex = current?.status.data.questionIndex ?? 0
        aliceOrder.push(qIndex)

        sprint.submit("sock-a", {
          questionIndex: qIndex,
          submittedSentence: fiveQuestions[qIndex].correctSentence,
          submittedChunks: fiveQuestions[qIndex].correctChunks,
        })
        vi.advanceTimersByTime(1000)
      }

      const bobCurrent = sprint.getQuestionStatusForPlayer(players[1])
      bobOrder.push(bobCurrent?.status.data.questionIndex ?? 0)

      expect(new Set(aliceOrder.slice(0, 5)).size).toBe(5)
      expect(aliceOrder[5]).not.toBe(aliceOrder[4])
      expect(bobOrder[0]).not.toBe(aliceOrder[0])
    } finally {
      randomSpy.mockRestore()
    }
  })

  it("repeats missed questions two sentences later and persists across sprint rounds", () => {
    const fiveQuestions: SentenceQuestion[] = Array.from(
      { length: 5 },
      (_, idx) => ({
        prompt: `Q${idx}`,
        scrambledChunks: [`word${idx}`, "I"],
        correctChunks: ["I", `word${idx}`],
        correctSentence: `I word${idx}`,
        cooldown: 0,
        time: 30,
      }),
    )
    const players = [makePlayer("a", "Alice")]
    let unlockedCount = 0

    const sprint = new SprintManager({
      getQuestions: () => fiveQuestions,
      getPlayers: () => players,
      getPlayerById: (socketId) => players.find((p) => p.id === socketId),
      sendStatus: vi.fn(),
      emitProgress: vi.fn(),
      emitWrong: vi.fn(),
      emitUpdateQuestion: vi.fn(),
      onQuizAttempt: vi.fn(),
      onSprintUnlocked: () => {
        unlockedCount += 1
      },
    })

    sprint.configure({ durationSec: 60, goal: 1, shuffle: false })
    sprint.startNextRound()

    // Miss Q0 once, then solve Q0 to trigger unlock before the spaced repeat arrives
    sprint.submit("sock-a", {
      questionIndex: 0,
      submittedSentence: "wrong",
      submittedChunks: ["word0", "I"],
    })
    sprint.submit("sock-a", {
      questionIndex: 0,
      submittedSentence: "I word0",
      submittedChunks: ["I", "word0"],
    })

    vi.advanceTimersByTime(2500)
    expect(unlockedCount).toBe(1)

    // Start Round 2 — Alice's queued repeat of Q0 must still be waiting after Q1 and Q2
    sprint.configure({ durationSec: 60, goal: 10, shuffle: false })
    sprint.startNextRound()

    const seen: number[] = []

    for (let step = 0; step < 5; step += 1) {
      const current = sprint.getQuestionStatusForPlayer(players[0])
      const qIndex = current?.status.data.questionIndex ?? 0
      seen.push(qIndex)

      sprint.submit("sock-a", {
        questionIndex: qIndex,
        submittedSentence: fiveQuestions[qIndex].correctSentence,
        submittedChunks: fiveQuestions[qIndex].correctChunks,
      })
      vi.advanceTimersByTime(1000)
    }

    expect(seen).toEqual([1, 2, 0, 3, 4])
  })

  it("handles wrong and correct MCQ taps in Sprint Mode without leaking solutions, without incrementing goal on wrong, and with missed repeat", () => {
    const mixedQuestions: Question[] = [
      {
        type: "single",
        prompt: "MCQ 0",
        answers: ["Wrong", "Right"],
        solutions: [1],
        cooldown: 0,
        time: 30,
      },
      {
        type: "sentence",
        prompt: "S1",
        scrambledChunks: ["one", "I"],
        correctChunks: ["I", "one"],
        correctSentence: "I one",
        cooldown: 0,
        time: 30,
      },
      {
        type: "multi",
        prompt: "MCQ 2",
        answers: ["A", "B", "C"],
        solutions: [0, 2],
        options: { scoringMode: "balanced" },
        cooldown: 0,
        time: 30,
      },
      {
        type: "sentence",
        prompt: "S3",
        scrambledChunks: ["three", "I"],
        correctChunks: ["I", "three"],
        correctSentence: "I three",
        cooldown: 0,
        time: 30,
      },
    ]

    const players = [makePlayer("a", "Alice")]
    const sentStatuses: Array<{
      target: string
      status: string
      data: StatusDataMap[keyof StatusDataMap]
    }> = []
    const progressEvents: SprintProgressData[] = []
    const wrongEvents: string[] = []
    const quizAttempts: Array<{
      clientId: string
      correct: boolean
      points: number
    }> = []

    const sprint = new SprintManager({
      getQuestions: () => mixedQuestions,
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
      emitUpdateQuestion: vi.fn(),
      onQuizAttempt: ({ player, correct, points }) => {
        quizAttempts.push({ clientId: player.clientId, correct, points })
      },
      onSprintUnlocked: vi.fn(),
    })

    sprint.configure({ durationSec: 60, goal: 5, shuffle: false })
    sprint.startNextRound()

    // Initial BUILD_SENTENCE for MCQ 0 preserves answer order and never leaks solutions
    const firstBuild = sentStatuses[0]
      ?.data as StatusDataMap[typeof STATUS.BUILD_SENTENCE]
    expect(firstBuild.questionType).toBe("single")
    expect(firstBuild.answers).toEqual(["Wrong", "Right"])
    expect("solutions" in firstBuild).toBe(false)

    // Wrong tap on MCQ 0: no PRACTICE_WRONG, goal stays 0, SHOW_RESULT wrong, advances after 1500ms
    sprint.submit("sock-a", { questionIndex: 0, answerIds: [0] })
    expect(wrongEvents).toEqual([])
    expect(quizAttempts).toEqual([
      { clientId: "client-a", correct: false, points: 0 },
    ])
    expect(sprint.getProgress().current).toBe(0)

    const wrongResult = sentStatuses
      .filter((s) => s.status === STATUS.SHOW_RESULT)
      .at(-1)?.data as StatusDataMap[typeof STATUS.SHOW_RESULT]
    expect(wrongResult).toMatchObject({
      questionType: "single",
      correct: false,
      points: 0,
      answers: ["Wrong", "Right"],
      submittedAnswerIds: [0],
      correctAnswerIds: [1],
    })

    // Not yet sent at 1000ms (uses 1500ms delay for wrong MCQ)
    const buildCountBefore = sentStatuses.filter(
      (s) => s.status === STATUS.BUILD_SENTENCE,
    ).length
    vi.advanceTimersByTime(1000)
    expect(
      sentStatuses.filter((s) => s.status === STATUS.BUILD_SENTENCE),
    ).toHaveLength(buildCountBefore)

    vi.advanceTimersByTime(500)
    expect(
      sprint.getQuestionStatusForPlayer(players[0])?.status.data.questionIndex,
    ).toBe(1)

    // Answer S1 and partial-credit multi MCQ 2, then missed MCQ 0 repeats!
    sprint.submit("sock-a", {
      questionIndex: 1,
      submittedSentence: "I one",
      submittedChunks: ["I", "one"],
    })
    vi.advanceTimersByTime(1000)

    const multiStatus = sprint.getQuestionStatusForPlayer(players[0])?.status
      .data
    expect(multiStatus?.questionIndex).toBe(2)
    expect(multiStatus?.questionType).toBe("multi")
    expect(multiStatus?.options).toEqual({ scoringMode: "balanced" })
    expect("solutions" in (multiStatus ?? {})).toBe(false)

    sprint.submit("sock-a", { questionIndex: 2, answerIds: [0] })
    expect(quizAttempts.at(-1)).toEqual({
      clientId: "client-a",
      correct: true,
      points: 500,
    })
    expect(sprint.getProgress().current).toBe(2)

    vi.advanceTimersByTime(1000)
    expect(
      sprint.getQuestionStatusForPlayer(players[0])?.status.data.questionIndex,
    ).toBe(0)

    // Solving repeated MCQ 0 increments goal to 3
    sprint.submit("sock-a", { questionIndex: 0, answerIds: [1] })
    expect(sprint.getProgress().current).toBe(3)
    expect(quizAttempts.at(-1)).toEqual({
      clientId: "client-a",
      correct: true,
      points: 1000,
    })
  })

  it("bases goal on connected players, returns WAIT on reconnect during unlocked/failed, cancels per-player timeout, and invokes onEmptyQuiz", () => {
    const alice = makePlayer("a", "Alice")
    const bob = makePlayer("b", "Bob")
    const carol = makePlayer("c", "Carol")
    const dave = makePlayer("d", "Dave")
    dave.connected = false
    const players = [alice, bob, carol, dave]

    const { sprint, sentStatuses } = createSprintHarness(players)
    sprint.configure({ durationSec: 5 })
    sprint.startNextRound()

    // 3 connected players -> goal = max(5, 3 * 2) = 6 (not 8)
    expect(sprint.getProgress().goal).toBe(6)

    // Solve one question -> schedules 1s next-question timeout; reconnect cancels it
    const beforeStatuses = sentStatuses.length
    sprint.submit("sock-a", {
      questionIndex: 0,
      submittedSentence: "I go",
      submittedChunks: ["I", "go"],
    })
    const reconnectActive = sprint.getReconnectStatusForPlayer(alice)
    expect(reconnectActive?.status.name).toBe(STATUS.BUILD_SENTENCE)

    // Advancing 1s does NOT emit a duplicate scheduled BUILD_SENTENCE
    const afterReconnectStatuses = sentStatuses.length
    vi.advanceTimersByTime(1000)
    expect(sentStatuses.length).toBe(afterReconnectStatuses)
    expect(afterReconnectStatuses).toBeGreaterThan(beforeStatuses)

    // Timeout -> failed state -> reconnect returns STATUS.WAIT
    vi.advanceTimersByTime(4000)
    expect(sprint.getProgress().status).toBe("failed")
    const reconnectFailed = sprint.getReconnectStatusForPlayer(alice)
    expect(reconnectFailed?.status.name).toBe(STATUS.WAIT)

    // Empty quiz invokes onEmptyQuiz cleanly
    const onEmptyQuiz = vi.fn()
    const emptySprint = new SprintManager({
      getQuestions: () => [],
      getPlayers: () => [alice],
      getPlayerById: () => alice,
      sendStatus: vi.fn(),
      emitProgress: vi.fn(),
      emitWrong: vi.fn(),
      emitUpdateQuestion: vi.fn(),
      onQuizAttempt: vi.fn(),
      onSprintUnlocked: vi.fn(),
      onEmptyQuiz,
    })
    emptySprint.configure({})
    emptySprint.startNextRound()
    expect(onEmptyQuiz).toHaveBeenCalledTimes(1)
    expect(emptySprint.isActive()).toBe(false)
  })
})

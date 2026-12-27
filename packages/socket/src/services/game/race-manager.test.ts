import { QUESTION_TYPES } from "@razzia/common/constants"
import type {
  GameResult,
  Player,
  Question,
  Quizz,
  RaceOptions,
  RaceRoundSummary,
  SentenceQuestion,
  SingleChoiceQuestion,
} from "@razzia/common/types/game"
import type {
  RaceProgressData,
  Server,
  Socket,
} from "@razzia/common/types/game/socket"
import { STATUS, type StatusDataMap } from "@razzia/common/types/game/status"
import { CooldownTimer } from "@razzia/socket/services/game/cooldown-timer"
import { PlayerManager } from "@razzia/socket/services/game/player-manager"
import {
  RaceManager,
  type RaceSubmission,
} from "@razzia/socket/services/game/race-manager"
import { RoundManager } from "@razzia/socket/services/game/round-manager"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

type BuildPayload = StatusDataMap[typeof STATUS.BUILD_SENTENCE]
type ResultPayload = StatusDataMap[typeof STATUS.SHOW_RESULT]
type WaitPayload = StatusDataMap[typeof STATUS.WAIT]
type FinishedPayload = StatusDataMap[typeof STATUS.FINISHED]

interface SentStatus {
  target: string
  status: string
  data: unknown
}

const makePlayer = (
  id: string,
  clientId: string,
  username: string,
): Player => ({
  id,
  clientId,
  username,
  connected: true,
  points: 0,
  streak: 0,
})

const makeSingleQuestions = (count: number): SingleChoiceQuestion[] =>
  Array.from({ length: count }, (_, idx) => ({
    type: QUESTION_TYPES.SINGLE,
    prompt: `Prompt ${idx + 1}`,
    answers: [`Correct ${idx + 1}`, `WrongA ${idx + 1}`, `WrongB ${idx + 1}`, `WrongC ${idx + 1}`],
    solutions: [0],
    cooldown: 5,
    time: 20,
  }))

const makeSentenceQuestions = (count: number): SentenceQuestion[] =>
  Array.from({ length: count }, (_, idx) => ({
    type: QUESTION_TYPES.SENTENCE,
    prompt: `Build sentence ${idx + 1}`,
    scrambledChunks: ["cat", `word${idx + 1}`, "The"],
    correctChunks: ["The", "cat", `word${idx + 1}`],
    correctSentence: `The cat word${idx + 1}`,
    cooldown: 5,
    time: 20,
  }))

const createRaceHarness = (questions: Question[], players: Player[]) => {
  const sentStatuses: SentStatus[] = []
  const progressEvents: RaceProgressData[] = []
  const updateQuestions: Array<{ socketId: string; current: number; total: number }> = []
  const attempts: Array<{ clientId: string; correct: boolean; points: number }> = []
  const finishedSummaries: RaceRoundSummary[] = []
  let emptyQuizCalled = false

  const manager = new RaceManager({
    getQuestions: () => questions,
    getPlayers: () => players,
    getPlayerById: (socketId) => players.find((p) => p.id === socketId),
    getSubject: () => "Race Unit Test",
    sendStatus: (target, status, data) => {
      sentStatuses.push({ target, status, data })
    },
    emitProgress: (data) => {
      progressEvents.push(structuredClone(data))
    },
    emitUpdateQuestion: (socketId, data) => {
      updateQuestions.push({ socketId, ...data })
    },
    onQuizAttempt: ({ player, correct, points }) => {
      attempts.push({ clientId: player.clientId, correct, points })
    },
    onFinish: (summary) => {
      finishedSummaries.push(structuredClone(summary))
    },
    onEmptyQuiz: () => {
      emptyQuizCalled = true
    },
  })

  const getLatestCard = (socketId: string): BuildPayload => {
    const cards = sentStatuses.filter(
      (s) => s.target === socketId && s.status === STATUS.BUILD_SENTENCE,
    )
    const last = cards.at(-1)

    if (!last) {
      throw new Error(`No BUILD_SENTENCE sent to ${socketId}`)
    }

    return last.data as BuildPayload
  }

  const getLatestResult = (socketId: string): ResultPayload => {
    const results = sentStatuses.filter(
      (s) => s.target === socketId && s.status === STATUS.SHOW_RESULT,
    )
    const last = results.at(-1)

    if (!last) {
      throw new Error(`No SHOW_RESULT sent to ${socketId}`)
    }

    return last.data as ResultPayload
  }

  const getLatestWait = (socketId: string): WaitPayload => {
    const waits = sentStatuses.filter(
      (s) => s.target === socketId && s.status === STATUS.WAIT,
    )
    const last = waits.at(-1)

    if (!last) {
      throw new Error(`No WAIT sent to ${socketId}`)
    }

    return last.data as WaitPayload
  }

  const getCorrectSubmission = (card: BuildPayload): RaceSubmission => {
    const original = questions[card.questionIndex]

    if (card.questionType === QUESTION_TYPES.SENTENCE) {
      const sentenceQ = original as SentenceQuestion

      return {
        questionIndex: card.questionIndex,
        cardId: card.raceCardId,
        submittedSentence: sentenceQ.correctSentence,
        submittedChunks: [...sentenceQ.correctChunks],
      }
    }

    const expectedText =
      card.raceMode && card.answers
        ? findCorrectAnswerText(questions, card)
        : (original as SingleChoiceQuestion).answers[0]
    const answerIdx = (card.answers ?? []).indexOf(expectedText)

    return {
      questionIndex: card.questionIndex,
      cardId: card.raceCardId,
      answerIds: [answerIdx],
    }
  }

  const getWrongSubmission = (card: BuildPayload): RaceSubmission => {
    if (card.questionType === QUESTION_TYPES.SENTENCE) {
      return {
        questionIndex: card.questionIndex,
        cardId: card.raceCardId,
        submittedSentence: "wrong sentence",
        submittedChunks: ["wrong"],
      }
    }

    const [correctIdx] = getCorrectSubmission(card).answerIds ?? [0]
    const wrongIdx = (card.answers ?? []).findIndex(
      (_text, idx) => idx !== correctIdx,
    )

    return {
      questionIndex: card.questionIndex,
      cardId: card.raceCardId,
      answerIds: [wrongIdx],
    }
  }

  return {
    manager,
    sentStatuses,
    progressEvents,
    updateQuestions,
    attempts,
    finishedSummaries,
    wasEmptyQuizCalled: () => emptyQuizCalled,
    getLatestCard,
    getLatestResult,
    getLatestWait,
    getCorrectSubmission,
    getWrongSubmission,
  }
}

const findCorrectAnswerText = (
  questions: Question[],
  card: BuildPayload,
): string => {
  const source = questions[card.questionIndex] as SingleChoiceQuestion
  const normalCorrect = source.answers[source.solutions[0]]

  if (card.prompt === normalCorrect) {
    return source.prompt
  }

  return normalCorrect
}

describe("RaceManager", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-12-27T12:00:00Z"))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it("resets progress in Classic mode, reveals right answer, deals a different question next, and re-queues the missed card", () => {
    const questions = makeSingleQuestions(6)
    const players = [makePlayer("s1", "c1", "Alice")]
    const harness = createRaceHarness(questions, players)

    harness.manager.start({
      options: {
        penaltyMode: "reset",
        winnerCount: 1,
        goal: 6,
        direction: "normal",
      },
      raceRound: 1,
    })

    // Answer 3 questions correctly to build streak/progress to 3
    for (let i = 0; i < 3; i += 1) {
      const card = harness.getLatestCard("s1")
      expect(card.raceMode).toBe(true)
      expect(card.raceProgress).toBe(i)
      expect(card.raceGoal).toBe(6)
      expect(card.racePenaltyMode).toBe("reset")
      expect(card.raceRound).toBe(1)

      harness.manager.submit("s1", harness.getCorrectSubmission(card))
      const res = harness.getLatestResult("s1")
      expect(res.correct).toBe(true)
      expect(res.raceReset).toBe(false)
      expect(res.raceProgress).toBe(i + 1)
      expect(res.points).toBe(100)
      expect(res.myPoints).toBe((i + 1) * 100)

      vi.advanceTimersByTime(900)
    }

    // Now miss the 4th card
    const missedCard = harness.getLatestCard("s1")
    const missedIndex = missedCard.questionIndex
    const wrongSub = harness.getWrongSubmission(missedCard)
    const correctSub = harness.getCorrectSubmission(missedCard)

    harness.manager.submit("s1", wrongSub)

    const wrongResult = harness.getLatestResult("s1")
    expect(wrongResult.correct).toBe(false)
    expect(wrongResult.raceMode).toBe(true)
    expect(wrongResult.raceReset).toBe(true)
    expect(wrongResult.raceProgress).toBe(0)
    expect(wrongResult.raceGoal).toBe(6)
    expect(wrongResult.racePenaltyMode).toBe("reset")
    expect(wrongResult.points).toBe(0)
    expect(wrongResult.correctAnswerIds).toEqual(correctSub.answerIds)
    expect(wrongResult.submittedAnswerIds).toEqual(wrongSub.answerIds)
    expect(wrongResult.answers).toEqual(missedCard.answers)

    const progressAfterMiss = harness.progressEvents.at(-1)?.players[0]
    expect(progressAfterMiss?.progress).toBe(0)
    expect(progressAfterMiss?.resets).toBe(1)
    expect(progressAfterMiss?.bestStreak).toBe(3)
    expect(progressAfterMiss?.wrongCount).toBe(1)
    expect(progressAfterMiss?.lastEvent).toBe("reset")
    const seqAfterMiss = progressAfterMiss?.lastEventSeq ?? 0
    expect(seqAfterMiss).toBeGreaterThan(0)

    // Still waiting until 1800ms elapses
    vi.advanceTimersByTime(1799)
    expect(harness.getLatestCard("s1").raceCardId).toBe(missedCard.raceCardId)

    vi.advanceTimersByTime(1)
    const nextCard = harness.getLatestCard("s1")
    expect(nextCard.raceCardId).not.toBe(missedCard.raceCardId)
    expect(nextCard.questionIndex).not.toBe(missedIndex)
    expect(nextCard.raceProgress).toBe(0)

    // Advance up to 5 subsequent cards — missed question must reappear within 2–5 cards
    const seenIndices: number[] = [nextCard.questionIndex]
    let current = nextCard

    for (let step = 0; step < 5; step += 1) {
      harness.manager.submit("s1", harness.getCorrectSubmission(current))
      vi.advanceTimersByTime(900)
      current = harness.getLatestCard("s1")
      seenIndices.push(current.questionIndex)
    }

    expect(seenIndices.slice(1)).toContain(missedIndex)
  })

  it("keeps progress unchanged in Fast mode on wrong answer and still re-queues the missed card", () => {
    const questions = makeSingleQuestions(6)
    const players = [makePlayer("s1", "c1", "Bob")]
    const harness = createRaceHarness(questions, players)

    harness.manager.start({
      options: {
        penaltyMode: "keep",
        winnerCount: 1,
        goal: 8,
        direction: "normal",
      },
      raceRound: 1,
    })

    // Reach progress 5
    for (let i = 0; i < 5; i += 1) {
      const card = harness.getLatestCard("s1")
      harness.manager.submit("s1", harness.getCorrectSubmission(card))
      vi.advanceTimersByTime(900)
    }

    const missedCard = harness.getLatestCard("s1")
    const missedIndex = missedCard.questionIndex
    harness.manager.submit("s1", harness.getWrongSubmission(missedCard))

    const wrongResult = harness.getLatestResult("s1")
    expect(wrongResult.correct).toBe(false)
    expect(wrongResult.raceReset).toBe(false)
    expect(wrongResult.raceProgress).toBe(5)
    expect(wrongResult.racePenaltyMode).toBe("keep")

    const progressAfterMiss = harness.progressEvents.at(-1)?.players[0]
    expect(progressAfterMiss?.progress).toBe(5)
    expect(progressAfterMiss?.resets).toBe(0)
    expect(progressAfterMiss?.wrongCount).toBe(1)
    expect(progressAfterMiss?.lastEvent).toBe("wrong")

    vi.advanceTimersByTime(1800)
    const nextCard = harness.getLatestCard("s1")
    expect(nextCard.questionIndex).not.toBe(missedIndex)
    expect(nextCard.raceProgress).toBe(5)

    // Keep answering and verify missed question comes back
    const seen: number[] = []
    let current = nextCard

    for (let step = 0; step < 3; step += 1) {
      seen.push(current.questionIndex)
      harness.manager.submit("s1", harness.getCorrectSubmission(current))
      vi.advanceTimersByTime(900)

      if (harness.manager.isActive()) {
        current = harness.getLatestCard("s1")
      }
    }

    expect(seen.length).toBeGreaterThanOrEqual(2)
    expect(harness.finishedSummaries).toHaveLength(1)
    expect(harness.finishedSummaries[0].standings[0].finishRank).toBe(1)
  })

  it("shuffles choice answers per dealt card and grades against the exact dealt card", () => {
    // Spy Math.random deterministically so index 0 moves off slot 0
    vi.spyOn(Math, "random").mockReturnValue(0.1)

    const questions = makeSingleQuestions(4)
    const players = [makePlayer("s1", "c1", "Cara")]
    const harness = createRaceHarness(questions, players)

    harness.manager.start({
      options: {
        penaltyMode: "reset",
        winnerCount: 1,
        goal: 4,
        direction: "normal",
      },
      raceRound: 1,
    })

    const card = harness.getLatestCard("s1")
    const original = questions[card.questionIndex]
    const [correctText] = original.answers

    // Verify original question was not mutated
    expect(original.solutions).toEqual([0])
    expect(card.answers).not.toEqual(original.answers)

    const shuffledCorrectIdx = (card.answers ?? []).indexOf(correctText)
    expect(shuffledCorrectIdx).not.toBe(0)

    // Submitting unshuffled index 0 must be graded WRONG
    harness.manager.submit("s1", {
      questionIndex: card.questionIndex,
      cardId: card.raceCardId,
      answerIds: [0],
    })

    const wrongRes = harness.getLatestResult("s1")
    expect(wrongRes.correct).toBe(false)
    expect(wrongRes.correctAnswerIds).toEqual([shuffledCorrectIdx])

    vi.restoreAllMocks()
  })

  it("treats wrong sentence builder answers as immediate miss/reset with no retry and reveals correctChunks", () => {
    const questions = makeSentenceQuestions(3)
    const players = [makePlayer("s1", "c1", "Dan")]
    const harness = createRaceHarness(questions, players)

    harness.manager.start({
      options: {
        penaltyMode: "reset",
        winnerCount: 1,
        goal: 3,
        direction: "normal",
      },
      raceRound: 1,
    })

    // First sentence correct -> progress 1
    const card1 = harness.getLatestCard("s1")
    harness.manager.submit("s1", harness.getCorrectSubmission(card1))
    vi.advanceTimersByTime(900)

    // Second sentence wrong -> immediate reset, correctChunks revealed, no retry
    const card2 = harness.getLatestCard("s1")
    const original2 = questions[card2.questionIndex]
    harness.manager.submit("s1", {
      questionIndex: card2.questionIndex,
      cardId: card2.raceCardId,
      submittedSentence: "wrong chunks",
      submittedChunks: ["wrong", "chunks"],
    })

    const res = harness.getLatestResult("s1")
    expect(res.questionType).toBe(QUESTION_TYPES.SENTENCE)
    expect(res.correct).toBe(false)
    expect(res.raceReset).toBe(true)
    expect(res.raceProgress).toBe(0)
    expect(res.submittedChunks).toEqual(["wrong", "chunks"])
    expect(res.correctChunks).toEqual(original2.correctChunks)

    // Attempting to retry the same card must be ignored
    harness.manager.submit("s1", harness.getCorrectSubmission(card2))
    expect(harness.progressEvents.at(-1)?.players[0].progress).toBe(0)

    // After 1800ms, a different sentence question is dealt
    vi.advanceTimersByTime(1800)
    const card3 = harness.getLatestCard("s1")
    expect(card3.raceCardId).not.toBe(card2.raceCardId)
    expect(card3.questionIndex).not.toBe(card2.questionIndex)
  })

  it("supports reversed prompt direction when eligible and falls back to normal with < 4 single-choice questions", () => {
    const fourSingle = makeSingleQuestions(4)
    const players = [makePlayer("s1", "c1", "Eve")]
    const reversedHarness = createRaceHarness(fourSingle, players)

    reversedHarness.manager.start({
      options: {
        penaltyMode: "keep",
        winnerCount: 1,
        goal: 4,
        direction: "reversed",
      },
      raceRound: 1,
    })

    expect(reversedHarness.progressEvents[0].direction).toBe("reversed")
    const reversedCard = reversedHarness.getLatestCard("s1")
    const source = fourSingle[reversedCard.questionIndex]
    expect(reversedCard.prompt).toBe(source.answers[0])
    expect(reversedCard.answers).toHaveLength(4)
    expect(new Set(reversedCard.answers).size).toBe(4)
    expect(reversedCard.answers).toContain(source.prompt)

    reversedHarness.manager.submit(
      "s1",
      reversedHarness.getCorrectSubmission(reversedCard),
    )
    expect(reversedHarness.getLatestResult("s1").correct).toBe(true)

    // Now test graceful fallback with only 3 single-choice questions
    const threeSingle = makeSingleQuestions(3)
    const fallbackHarness = createRaceHarness(threeSingle, players)
    fallbackHarness.manager.start({
      options: {
        penaltyMode: "keep",
        winnerCount: 1,
        goal: 3,
        direction: "reversed",
      },
      raceRound: 1,
    })

    expect(fallbackHarness.progressEvents[0].direction).toBe("normal")
    const normalCard = fallbackHarness.getLatestCard("s1")
    expect(normalCard.prompt).toBe(threeSingle[normalCard.questionIndex].prompt)
  })

  it("handles winner targets (1, 3, all), clamps to active players, updates waiting finishers, and auto-finishes on disconnect", () => {
    const questions = makeSingleQuestions(4)

    // Case 1: winnerCount 3 with only 2 players -> clamped to 2
    const twoPlayers = [
      makePlayer("s1", "c1", "P1"),
      makePlayer("s2", "c2", "P2"),
    ]
    const clampedHarness = createRaceHarness(questions, twoPlayers)
    clampedHarness.manager.start({
      options: {
        penaltyMode: "keep",
        winnerCount: 3,
        goal: 1,
        direction: "normal",
      },
      raceRound: 1,
    })

    expect(clampedHarness.progressEvents[0].winnerTarget).toBe(2)

    // P1 finishes -> waits for 1 / 2
    const p1Card = clampedHarness.getLatestCard("s1")
    clampedHarness.manager.submit("s1", clampedHarness.getCorrectSubmission(p1Card))
    expect(clampedHarness.finishedSummaries).toHaveLength(0)

    const waitData = clampedHarness.getLatestWait("s1")
    expect(waitData.text).toBe("game:race.finishedWaitingSub")
    expect(waitData.raceFinishedRank).toBe(1)
    expect(waitData.raceGoal).toBe(1)
    expect(waitData.raceWinnersFilled).toBe(1)
    expect(waitData.raceWinnerTarget).toBe(2)

    // P2 disconnects -> target shrinks to 1 -> auto-finishes!
    twoPlayers[1].connected = false
    clampedHarness.manager.handlePlayerDisconnect("c2")
    expect(clampedHarness.finishedSummaries).toHaveLength(1)
    expect(clampedHarness.finishedSummaries[0].resolvedWinnerTarget).toBe(1)
    expect(clampedHarness.finishedSummaries[0].standings[0].clientId).toBe("c1")
    expect(clampedHarness.finishedSummaries[0].standings[0].finishRank).toBe(1)

    // Case 2: winnerCount "all" with 3 players updates waiting finishers as others finish
    const threePlayers = [
      makePlayer("a1", "ca", "Alpha"),
      makePlayer("b2", "cb", "Beta"),
      makePlayer("c3", "cc", "Gamma"),
    ]
    const allHarness = createRaceHarness(questions, threePlayers)
    allHarness.manager.start({
      options: {
        penaltyMode: "keep",
        winnerCount: "all",
        goal: 1,
        direction: "normal",
      },
      raceRound: 1,
    })
    expect(allHarness.progressEvents[0].winnerTarget).toBe(3)

    allHarness.manager.submit(
      "a1",
      allHarness.getCorrectSubmission(allHarness.getLatestCard("a1")),
    )
    expect(allHarness.getLatestWait("a1").raceWinnersFilled).toBe(1)
    expect(allHarness.getLatestWait("a1").raceWinnerTarget).toBe(3)

    allHarness.manager.submit(
      "b2",
      allHarness.getCorrectSubmission(allHarness.getLatestCard("b2")),
    )
    expect(allHarness.finishedSummaries).toHaveLength(0)
    expect(allHarness.getLatestWait("a1").raceWinnersFilled).toBe(2)
    expect(allHarness.getLatestWait("b2").raceWinnersFilled).toBe(2)

    allHarness.manager.submit(
      "c3",
      allHarness.getCorrectSubmission(allHarness.getLatestCard("c3")),
    )
    expect(allHarness.finishedSummaries).toHaveLength(1)
    expect(
      allHarness.finishedSummaries[0].standings.map((s) => s.clientId),
    ).toEqual(["ca", "cb", "cc"])

    // Case 3: winnerCount 1 finishes immediately when first player reaches goal
    const soloFinishPlayers = [
      makePlayer("x1", "cx", "X"),
      makePlayer("y2", "cy", "Y"),
    ]
    const oneHarness = createRaceHarness(questions, soloFinishPlayers)
    oneHarness.manager.start({
      options: {
        penaltyMode: "reset",
        winnerCount: 1,
        goal: 1,
        direction: "normal",
      },
      raceRound: 1,
    })
    oneHarness.manager.submit(
      "y2",
      oneHarness.getCorrectSubmission(oneHarness.getLatestCard("y2")),
    )
    expect(oneHarness.finishedSummaries).toHaveLength(1)
    expect(oneHarness.finishedSummaries[0].standings[0].clientId).toBe("cy")
  })

  it("ignores stale cardId or questionIndex submissions and preserves exact active card on reconnect; mid-game join starts at 0 / goal", () => {
    const questions = makeSingleQuestions(5)
    const players = [makePlayer("s1", "c1", "Alice")]
    const harness = createRaceHarness(questions, players)

    harness.manager.start({
      options: {
        penaltyMode: "keep",
        winnerCount: "all",
        goal: 5,
        direction: "normal",
      },
      raceRound: 1,
    })

    const initialCard = harness.getLatestCard("s1")

    // Wrong cardId ignored
    harness.manager.submit("s1", {
      ...harness.getCorrectSubmission(initialCard),
      cardId: (initialCard.raceCardId ?? 0) + 99,
    })
    expect(harness.attempts).toHaveLength(0)

    // Wrong questionIndex ignored
    harness.manager.submit("s1", {
      ...harness.getCorrectSubmission(initialCard),
      questionIndex: (initialCard.questionIndex + 1) % questions.length,
    })
    expect(harness.attempts).toHaveLength(0)

    // Reconnect preserves exact cardId, questionIndex, and shuffled answer order
    players[0].id = "s1-reconnected"
    const reconnect = harness.manager.getReconnectStatusForPlayer(players[0])
    expect(reconnect?.status.name).toBe(STATUS.BUILD_SENTENCE)
    const reconnectCard = reconnect?.status.data as BuildPayload
    expect(reconnectCard.raceCardId).toBe(initialCard.raceCardId)
    expect(reconnectCard.questionIndex).toBe(initialCard.questionIndex)
    expect(reconnectCard.answers).toEqual(initialCard.answers)

    // Mid-game join initializes at 0 / 5 and deals a card
    const latePlayer = makePlayer("s2", "c2", "LateJoiner")
    players.push(latePlayer)
    harness.manager.handlePlayerJoin(latePlayer)

    const lateCard = harness.getLatestCard("s2")
    expect(lateCard.raceProgress).toBe(0)
    expect(lateCard.raceGoal).toBe(5)
    expect(lateCard.raceTotalPlayers).toBe(2)
    expect(harness.progressEvents.at(-1)?.winnerTarget).toBe(2)
  })

  it("clamps configured goal to 1..200 and handles empty quiz", () => {
    const questions = makeSingleQuestions(3)
    const players = [makePlayer("s1", "c1", "Alice")]
    const harness = createRaceHarness(questions, players)

    harness.manager.start({
      options: {
        penaltyMode: "reset",
        winnerCount: 1,
        goal: 999,
        direction: "normal",
      },
      raceRound: 1,
    })
    expect(harness.manager.getGoal()).toBe(200)

    const emptyHarness = createRaceHarness([], players)
    emptyHarness.manager.start({
      options: {
        penaltyMode: "reset",
        winnerCount: 1,
        direction: "normal",
      },
      raceRound: 1,
    })
    expect(emptyHarness.wasEmptyQuizCalled()).toBe(true)
  })

  it("sorts unfinished standings by progress, bestStreak, wrongCount, correctCount, username", () => {
    const questions = makeSingleQuestions(6)
    const players = [
      makePlayer("s1", "c1", "Zoe"),
      makePlayer("s2", "c2", "Amy"),
      makePlayer("s3", "c3", "Ben"),
    ]
    const harness = createRaceHarness(questions, players)

    harness.manager.start({
      options: {
        penaltyMode: "reset",
        winnerCount: "all",
        goal: 5,
        direction: "normal",
      },
      raceRound: 1,
    })

    // Amy: 2 correct -> progress 2, bestStreak 2, wrong 0
    for (let i = 0; i < 2; i += 1) {
      harness.manager.submit(
        "s2",
        harness.getCorrectSubmission(harness.getLatestCard("s2")),
      )
      vi.advanceTimersByTime(900)
    }

    // Ben: 1 correct, 1 wrong (reset to 0) -> progress 0, bestStreak 1, wrong 1
    harness.manager.submit(
      "s3",
      harness.getCorrectSubmission(harness.getLatestCard("s3")),
    )
    vi.advanceTimersByTime(900)
    harness.manager.submit(
      "s3",
      harness.getWrongSubmission(harness.getLatestCard("s3")),
    )

    // Zoe: 0 answered -> progress 0, bestStreak 0, wrong 0
    const standings = harness.manager.getStandings()
    expect(standings.map((s) => s.username)).toEqual(["Amy", "Ben", "Zoe"])
  })
})

describe("RoundManager Race Mode integration", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-12-27T12:00:00Z"))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  const createRoundHarness = (quizz: Quizz) => {
    const emitted: Array<{ target: string; event: string; args: unknown[] }> = []
    const statuses: SentStatus[] = []
    const savedResults: GameResult[] = []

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

    const gameId = "game-race-1"
    const managerSocket = {
      id: "mgr-1",
      emit: (event: string, ...args: unknown[]) => {
        emitted.push({ target: "mgr-1", event, args })
      },
    } as unknown as Socket

    const p1Socket = {
      id: "p1-sock",
      handshake: { auth: { clientId: "c1" } },
      join: vi.fn(),
      emit: (event: string, ...args: unknown[]) => {
        emitted.push({ target: "p1-sock", event, args })
      },
    } as unknown as Socket

    let roundRef: RoundManager | null = null

    const playerManager = new PlayerManager({
      io,
      gameId,
      getManagerId: () => managerSocket.id,
      isStarted: () => roundRef?.isStarted() ?? false,
    })

    const cooldown = new CooldownTimer(io, gameId)

    const round = new RoundManager({
      quizz,
      players: playerManager,
      cooldown,
      io,
      gameId,
      getManagerId: () => managerSocket.id,
      broadcast: (status, data) => {
        statuses.push({ target: "ALL", status, data })
      },
      send: (target, status, data) => {
        statuses.push({ target, status, data })
      },
      onNewQuestion: vi.fn(),
      onGameFinished: (result) => {
        savedResults.push(structuredClone(result))
      },
    })
    roundRef = round

    playerManager.join(p1Socket, "Alice")

    return {
      round,
      managerSocket,
      p1Socket,
      playerManager,
      statuses,
      emitted,
      savedResults,
    }
  }

  it("runs race round 1, saves mode 'race' result, starts race round 2 with same options, and blocks startNextRace after session timer expires", async () => {
    const quizz: Quizz = {
      subject: "Vocab Sprint",
      questions: makeSingleQuestions(4),
    }
    const harness = createRoundHarness(quizz)
    const raceOpts: RaceOptions = {
      penaltyMode: "keep",
      winnerCount: 1,
      goal: 1,
      direction: "reversed",
    }

    const startPromise = harness.round.start(harness.managerSocket, "race", {
      timeLimitSec: 10,
      race: raceOpts,
    })

    await vi.advanceTimersByTimeAsync(3000)
    await startPromise

    expect(harness.round.isStarted()).toBe(true)
    expect(harness.round.getMode()).toBe("race")
    expect(harness.round.getRaceRound()).toBe(1)
    expect(harness.round.getRaceOptions()).toEqual(raceOpts)

    // Complete round 1
    const card1 = harness.statuses
      .filter((s) => s.target === "p1-sock" && s.status === STATUS.BUILD_SENTENCE)
      .at(-1)?.data as BuildPayload
    expect(card1.raceRound).toBe(1)

    const correctAnswerText = findCorrectAnswerText(quizz.questions, card1)
    harness.round.raceSubmit(harness.p1Socket, {
      questionIndex: card1.questionIndex,
      cardId: card1.raceCardId,
      answerIds: [(card1.answers ?? []).indexOf(correctAnswerText)],
    })

    expect(harness.round.isStarted()).toBe(false)
    expect(harness.savedResults).toHaveLength(1)
    expect(harness.savedResults[0].mode).toBe("race")
    // 100 correct + 500 finish bonus
    expect(harness.savedResults[0].players[0].points).toBe(600)

    const mgrFinished1 = harness.statuses
      .filter((s) => s.target === "mgr-1" && s.status === STATUS.FINISHED)
      .at(-1)?.data as FinishedPayload
    expect(mgrFinished1.raceCanStartNext).toBe(true)
    expect(mgrFinished1.raceSummary?.raceRound).toBe(1)
    expect(mgrFinished1.raceSummary?.direction).toBe("reversed")

    // Start round 2 via startNextRace -> increments raceRound to 2 with same options
    const nextPromise = harness.round.startNextRace(harness.managerSocket)
    // Duplicate click during 3s intro is ignored
    const duplicatePromise = harness.round.startNextRace(harness.managerSocket)
    await vi.advanceTimersByTimeAsync(3000)
    await Promise.all([nextPromise, duplicatePromise])

    expect(harness.round.isStarted()).toBe(true)
    expect(harness.round.getRaceRound()).toBe(2)

    const card2 = harness.statuses
      .filter((s) => s.target === "p1-sock" && s.status === STATUS.BUILD_SENTENCE)
      .at(-1)?.data as BuildPayload
    expect(card2.raceRound).toBe(2)
    expect(card2.racePenaltyMode).toBe("keep")

    // Expire the 10s session timer during round 2 (timer started after round 1 intro, so 7s left after round 2 intro)
    await vi.advanceTimersByTimeAsync(8000)

    const correctAnswerText2 = findCorrectAnswerText(quizz.questions, card2)
    harness.round.raceSubmit(harness.p1Socket, {
      questionIndex: card2.questionIndex,
      cardId: card2.raceCardId,
      answerIds: [(card2.answers ?? []).indexOf(correctAnswerText2)],
    })

    expect(harness.round.isStarted()).toBe(false)
    expect(harness.savedResults).toHaveLength(2)

    const mgrFinished2 = harness.statuses
      .filter((s) => s.target === "mgr-1" && s.status === STATUS.FINISHED)
      .at(-1)?.data as FinishedPayload
    expect(mgrFinished2.raceCanStartNext).toBe(false)

    // Attempt startNextRace after timer expiry -> refused!
    await harness.round.startNextRace(harness.managerSocket)
    expect(harness.round.isStarted()).toBe(false)
    expect(harness.round.getRaceRound()).toBe(2)
  })

  it("updates raceCanStartNext to false and refuses startNextRace if session timer expires on the podium", async () => {
    const quizz: Quizz = {
      subject: "Podium Timer Quiz",
      questions: makeSingleQuestions(4),
    }
    const harness = createRoundHarness(quizz)

    const startPromise = harness.round.start(harness.managerSocket, "race", {
      timeLimitSec: 10,
      race: {
        penaltyMode: "reset",
        winnerCount: 1,
        goal: 1,
        direction: "normal",
      },
    })
    await vi.advanceTimersByTimeAsync(3000)
    await startPromise

    const card = harness.statuses
      .filter((s) => s.target === "p1-sock" && s.status === STATUS.BUILD_SENTENCE)
      .at(-1)?.data as BuildPayload
    const correctAnswerText = findCorrectAnswerText(quizz.questions, card)
    harness.round.raceSubmit(harness.p1Socket, {
      questionIndex: card.questionIndex,
      cardId: card.raceCardId,
      answerIds: [(card.answers ?? []).indexOf(correctAnswerText)],
    })

    const initialFinished = harness.statuses
      .filter((s) => s.target === "mgr-1" && s.status === STATUS.FINISHED)
      .at(-1)?.data as FinishedPayload
    expect(initialFinished.raceCanStartNext).toBe(true)

    // Sit on podium past the 10s timer
    await vi.advanceTimersByTimeAsync(11_000)

    const expiredFinished = harness.statuses
      .filter((s) => s.target === "mgr-1" && s.status === STATUS.FINISHED)
      .at(-1)?.data as FinishedPayload
    expect(expiredFinished.raceCanStartNext).toBe(false)

    await harness.round.startNextRace(harness.managerSocket)
    expect(harness.round.isStarted()).toBe(false)
    expect(harness.round.getRaceRound()).toBe(1)

    // Verify reconnect after expiry also reports raceCanStartNext: false
    const reconnectStatus = harness.round.getHostReconnectStatus()
    expect(reconnectStatus?.name).toBe(STATUS.FINISHED)
    expect(
      (reconnectStatus?.data as FinishedPayload | undefined)?.raceCanStartNext,
    ).toBe(false)

    // Reset works cleanly for playAgain
    harness.round.reset()
    expect(harness.round.getRaceOptions()).toBeNull()
    expect(harness.round.getRaceRound()).toBe(0)
    expect(harness.round.getMode()).toBe("practice")
  })
})

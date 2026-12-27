import { QUESTION_TYPES, SCORING_MODES } from "@razzia/common/constants"
import type {
  Answer,
  MultiChoiceQuestion,
  Question,
  SentenceQuestion,
  SingleChoiceQuestion,
} from "@razzia/common/types/game"
import {
  buildReversedRaceQuestion,
  canReverseRaceQuestions,
  countChoiceResponses,
  evaluateQuestionAnswer,
  formatChoiceAnswerSummary,
  getQuestionLobbyPreviews,
  getQuestionType,
  hasSentenceMismatch,
  isChoiceQuestion,
  isMultiQuestion,
  isSentenceQuestion,
  isSingleQuestion,
  shuffleChoiceQuestionAnswers,
} from "@razzia/common/utils/questions"
import { afterEach, describe, expect, it, vi } from "vitest"

const legacySentenceQ: SentenceQuestion = {
  prompt: "나는 학교에 갑니다.",
  scrambledChunks: ["go", "I", "school.", "to"],
  correctChunks: ["I", "go", "to", "school."],
  correctSentence: "I go to school.",
  cooldown: 5,
  time: 30,
}

const explicitSentenceQ: SentenceQuestion = {
  type: QUESTION_TYPES.SENTENCE,
  prompt: "Hello world",
  scrambledChunks: ["world!", "Hello"],
  correctChunks: ["Hello", "world!"],
  correctSentence: "Hello world!",
  cooldown: 5,
  time: 30,
}

const singleQ: SingleChoiceQuestion = {
  type: QUESTION_TYPES.SINGLE,
  prompt: "Capital of France?",
  answers: ["London", "Paris", "Berlin", "Rome"],
  solutions: [1],
  cooldown: 5,
  time: 20,
}

const buildMultiQ = (
  scoringMode?: (typeof SCORING_MODES)[keyof typeof SCORING_MODES],
): MultiChoiceQuestion => ({
  type: QUESTION_TYPES.MULTI,
  prompt: "Pick primary colors",
  answers: ["Red", "Green", "Blue", "Purple"],
  solutions: [0, 2],
  ...(scoringMode ? { options: { scoringMode } } : {}),
  cooldown: 5,
  time: 20,
})

describe("question type guards", () => {
  it("identifies legacy and typed questions correctly", () => {
    expect(getQuestionType(legacySentenceQ)).toBe(QUESTION_TYPES.SENTENCE)
    expect(isSentenceQuestion(legacySentenceQ)).toBe(true)
    expect(isSingleQuestion(legacySentenceQ)).toBe(false)
    expect(isMultiQuestion(legacySentenceQ)).toBe(false)
    expect(isChoiceQuestion(legacySentenceQ)).toBe(false)

    expect(getQuestionType(explicitSentenceQ)).toBe(QUESTION_TYPES.SENTENCE)
    expect(isSentenceQuestion(explicitSentenceQ)).toBe(true)
    expect(isChoiceQuestion(explicitSentenceQ)).toBe(false)

    expect(getQuestionType(singleQ)).toBe(QUESTION_TYPES.SINGLE)
    expect(isSentenceQuestion(singleQ)).toBe(false)
    expect(isSingleQuestion(singleQ)).toBe(true)
    expect(isMultiQuestion(singleQ)).toBe(false)
    expect(isChoiceQuestion(singleQ)).toBe(true)

    const multiQ = buildMultiQ(SCORING_MODES.STRICT)
    expect(getQuestionType(multiQ)).toBe(QUESTION_TYPES.MULTI)
    expect(isSentenceQuestion(multiQ)).toBe(false)
    expect(isSingleQuestion(multiQ)).toBe(false)
    expect(isMultiQuestion(multiQ)).toBe(true)
    expect(isChoiceQuestion(multiQ)).toBe(true)
  })
})

describe("hasSentenceMismatch", () => {
  it("detects mismatches only on sentence questions", () => {
    expect(hasSentenceMismatch(legacySentenceQ)).toBe(false)
    expect(hasSentenceMismatch(singleQ)).toBe(false)
    expect(hasSentenceMismatch(buildMultiQ())).toBe(false)

    const mismatched: SentenceQuestion = {
      ...legacySentenceQ,
      scrambledChunks: ["completely", "different"],
    }
    expect(hasSentenceMismatch(mismatched)).toBe(true)

    const emptySentence: SentenceQuestion = {
      ...legacySentenceQ,
      correctSentence: "   ",
    }
    expect(hasSentenceMismatch(emptySentence)).toBe(false)
  })
})

describe("getQuestionLobbyPreviews", () => {
  it("returns only non-empty correctSentence values from sentence questions", () => {
    const questions: Question[] = [
      legacySentenceQ,
      singleQ,
      explicitSentenceQ,
      buildMultiQ(),
      { ...legacySentenceQ, correctSentence: "   " },
    ]

    expect(getQuestionLobbyPreviews(questions)).toEqual([
      "I go to school.",
      "Hello world!",
    ])
  })
})

describe("evaluateQuestionAnswer", () => {
  it("evaluates sentence questions by exact chunks or normalized sentence fallback", () => {
    expect(
      evaluateQuestionAnswer(legacySentenceQ, {
        submittedChunks: ["I", "go", "to", "school."],
        submittedSentence: "I go to school.",
      }),
    ).toEqual({ correct: true, scoreMultiplier: 1 })

    expect(
      evaluateQuestionAnswer(legacySentenceQ, {
        submittedChunks: ["go", "I", "to", "school."],
        submittedSentence: "I go to school.",
      }),
    ).toEqual({ correct: false, scoreMultiplier: 0 })

    expect(
      evaluateQuestionAnswer(legacySentenceQ, {
        submittedSentence: "  i   go to SCHOOL  ",
      }),
    ).toEqual({ correct: true, scoreMultiplier: 1 })

    expect(
      evaluateQuestionAnswer(legacySentenceQ, {
        submittedSentence: "I run to school.",
      }),
    ).toEqual({ correct: false, scoreMultiplier: 0 })

    expect(evaluateQuestionAnswer(legacySentenceQ, {})).toEqual({
      correct: false,
      scoreMultiplier: 0,
    })
  })

  it("accepts valid multiset permutations for case-variant duplicates, alternate orderings, and empty correctChunks", () => {
    const duplicateVariantQ: SentenceQuestion = {
      type: QUESTION_TYPES.SENTENCE,
      prompt: "Build the sentence",
      scrambledChunks: ["the", "The", "cat", "saw", "dog"],
      correctChunks: ["The", "cat", "saw", "the", "dog"],
      correctSentence: "The cat saw the dog",
      cooldown: 5,
      time: 30,
    }

    expect(
      evaluateQuestionAnswer(duplicateVariantQ, {
        submittedChunks: ["the", "cat", "saw", "The", "dog"],
      }),
    ).toEqual({ correct: true, scoreMultiplier: 1 })

    const emptyCorrectChunksQ: SentenceQuestion = {
      ...legacySentenceQ,
      correctChunks: [],
    }

    expect(
      evaluateQuestionAnswer(emptyCorrectChunksQ, {
        submittedChunks: ["I", "go", "to", "school."],
      }),
    ).toEqual({ correct: true, scoreMultiplier: 1 })

    expect(
      evaluateQuestionAnswer(emptyCorrectChunksQ, {
        submittedChunks: ["I go to school."],
      }),
    ).toEqual({ correct: false, scoreMultiplier: 0 })

    const emptySentenceQ: SentenceQuestion = {
      ...legacySentenceQ,
      correctSentence: "   ",
    }

    expect(
      evaluateQuestionAnswer(emptySentenceQ, {
        submittedSentence: "",
      }),
    ).toEqual({ correct: false, scoreMultiplier: 0 })
  })

  it("evaluates single-choice questions", () => {
    expect(evaluateQuestionAnswer(singleQ, { answerIds: [1] })).toEqual({
      correct: true,
      scoreMultiplier: 1,
    })

    // Duplicate valid answer ID is deduplicated
    expect(evaluateQuestionAnswer(singleQ, { answerIds: [1, 1] })).toEqual({
      correct: true,
      scoreMultiplier: 1,
    })

    // Wrong option
    expect(evaluateQuestionAnswer(singleQ, { answerIds: [0] })).toEqual({
      correct: false,
      scoreMultiplier: 0,
    })

    // Multiple distinct options rejected for single-choice
    expect(evaluateQuestionAnswer(singleQ, { answerIds: [1, 2] })).toEqual({
      correct: false,
      scoreMultiplier: 0,
    })

    // Out-of-range or empty
    expect(evaluateQuestionAnswer(singleQ, { answerIds: [99] })).toEqual({
      correct: false,
      scoreMultiplier: 0,
    })
    expect(evaluateQuestionAnswer(singleQ, {})).toEqual({
      correct: false,
      scoreMultiplier: 0,
    })
  })

  it("evaluates multi-choice questions in strict mode", () => {
    const q = buildMultiQ(SCORING_MODES.STRICT)

    expect(evaluateQuestionAnswer(q, { answerIds: [2, 0] })).toEqual({
      correct: true,
      scoreMultiplier: 1,
    })
    expect(evaluateQuestionAnswer(q, { answerIds: [0, 2, 0] })).toEqual({
      correct: true,
      scoreMultiplier: 1,
    })
    expect(evaluateQuestionAnswer(q, { answerIds: [0] })).toEqual({
      correct: false,
      scoreMultiplier: 0,
    })
    expect(evaluateQuestionAnswer(q, { answerIds: [0, 1, 2] })).toEqual({
      correct: false,
      scoreMultiplier: 0,
    })
    expect(evaluateQuestionAnswer(q, { answerIds: [1, 3] })).toEqual({
      correct: false,
      scoreMultiplier: 0,
    })
  })

  it("evaluates multi-choice questions in balanced mode (and default)", () => {
    for (const q of [buildMultiQ(SCORING_MODES.BALANCED), buildMultiQ()]) {
      expect(evaluateQuestionAnswer(q, { answerIds: [0, 2] })).toEqual({
        correct: true,
        scoreMultiplier: 1,
      })
      expect(evaluateQuestionAnswer(q, { answerIds: [0] })).toEqual({
        correct: true,
        scoreMultiplier: 0.5,
      })
      expect(evaluateQuestionAnswer(q, { answerIds: [0, 1] })).toEqual({
        correct: false,
        scoreMultiplier: 0,
      })
      expect(evaluateQuestionAnswer(q, { answerIds: [0, 2, 1] })).toEqual({
        correct: true,
        scoreMultiplier: 0.5,
      })
      expect(evaluateQuestionAnswer(q, { answerIds: [1, 3] })).toEqual({
        correct: false,
        scoreMultiplier: 0,
      })
      expect(evaluateQuestionAnswer(q, { answerIds: [] })).toEqual({
        correct: false,
        scoreMultiplier: 0,
      })
    }
  })

  it("evaluates multi-choice questions in lenient mode", () => {
    const q = buildMultiQ(SCORING_MODES.LENIENT)

    expect(evaluateQuestionAnswer(q, { answerIds: [0, 2] })).toEqual({
      correct: true,
      scoreMultiplier: 1,
    })
    expect(evaluateQuestionAnswer(q, { answerIds: [0] })).toEqual({
      correct: true,
      scoreMultiplier: 0.5,
    })
    expect(evaluateQuestionAnswer(q, { answerIds: [0, 1, 3] })).toEqual({
      correct: true,
      scoreMultiplier: 0.5,
    })
    expect(evaluateQuestionAnswer(q, { answerIds: [0, 2, 1] })).toEqual({
      correct: true,
      scoreMultiplier: 1,
    })
    expect(evaluateQuestionAnswer(q, { answerIds: [1, 3] })).toEqual({
      correct: false,
      scoreMultiplier: 0,
    })
  })
})

describe("countChoiceResponses", () => {
  it("counts option selections and deduplicates per player", () => {
    const answers: Answer[] = [
      { playerId: "p1", answerIds: [0, 2, 0], points: 1000 },
      { playerId: "p2", answerIds: [2, 3], points: 500 },
      { playerId: "p1", answerIds: [2], points: 0 },
      { playerId: "p3", submittedSentence: "Hello", points: 0 },
      { playerId: "p4", answerIds: [-1, 1.5, 1, 99], points: 0 },
    ]

    expect(countChoiceResponses(answers)).toEqual({
      0: 1,
      1: 1,
      2: 2,
      3: 1,
    })
    expect(countChoiceResponses(answers, 2)).toEqual({
      0: 1,
      1: 1,
    })
  })
})

describe("formatChoiceAnswerSummary", () => {
  it("formats sorted labeled answer summaries and handles empty/invalid input", () => {
    const answers = ["Red", "Green", "Blue", "Yellow"]

    expect(formatChoiceAnswerSummary(answers, [2, 0])).toBe("A: Red, C: Blue")
    expect(formatChoiceAnswerSummary(answers, [1, 1])).toBe("B: Green")
    expect(formatChoiceAnswerSummary(answers, [0, 99, -1])).toBe("A: Red")
    expect(formatChoiceAnswerSummary(answers, [])).toBeNull()
    expect(formatChoiceAnswerSummary(answers, null)).toBeNull()
    expect(formatChoiceAnswerSummary(answers, undefined)).toBeNull()
    expect(formatChoiceAnswerSummary(answers, [99])).toBeNull()
  })
})

const makeSingleQ = (
  prompt: string,
  answers: string[],
  solutions: number[],
): SingleChoiceQuestion => ({
  type: QUESTION_TYPES.SINGLE,
  prompt,
  answers,
  solutions,
  cooldown: 5,
  time: 20,
})

const reversibleDeck: Question[] = [
  makeSingleQ("Apple", ["Red fruit", "Citrus", "Berry", "Melon"], [0]),
  makeSingleQ("Banana", ["Yellow fruit", "Berry", "Root", "Nut"], [0]),
  makeSingleQ("Carrot", ["Orange vegetable", "Leaf", "Grain", "Fruit"], [0]),
  makeSingleQ("Spinach", ["Leafy green", "Root", "Fruit", "Seed"], [0]),
  makeSingleQ("Broccoli", ["Green floret", "Berry", "Grain", "Bulb"], [0]),
]

describe("canReverseRaceQuestions", () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("returns true when at least 4 qualifying single-choice questions have distinct prompts", () => {
    expect(canReverseRaceQuestions(reversibleDeck.slice(0, 4))).toBe(true)
    expect(canReverseRaceQuestions(reversibleDeck)).toBe(true)
  })

  it("returns false when fewer than 4 qualifying or distinct prompts exist", () => {
    expect(canReverseRaceQuestions(reversibleDeck.slice(0, 3))).toBe(false)

    // Duplicate prompts differing only in case and whitespace collapse to 3 distinct
    expect(
      canReverseRaceQuestions([
        makeSingleQ("Apple", ["Red fruit", "Other"], [0]),
        makeSingleQ("  apple  ", ["Crisp fruit", "Other"], [0]),
        makeSingleQ("Banana", ["Yellow fruit", "Other"], [0]),
        makeSingleQ("Carrot", ["Orange vegetable", "Other"], [0]),
      ]),
    ).toBe(false)

    // Non-single, multi-solution, out-of-range solution, empty answer, empty prompt do not qualify
    expect(
      canReverseRaceQuestions([
        makeSingleQ("Apple", ["Red fruit", "Other"], [0]),
        makeSingleQ("Banana", ["Yellow fruit", "Other"], [0]),
        makeSingleQ("Carrot", ["Orange vegetable", "Other"], [0]),
        legacySentenceQ,
        buildMultiQ(),
        makeSingleQ("TwoSolutions", ["A", "B"], [0, 1]),
        makeSingleQ("BadIndex", ["A", "B"], [5]),
        makeSingleQ("EmptyAnswer", ["   ", "B"], [0]),
        makeSingleQ("   ", ["Valid", "B"], [0]),
      ]),
    ).toBe(false)
  })
})

describe("buildReversedRaceQuestion", () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("flips answer into prompt, selects 3 distinct prompt distractors, shuffles, and remaps solution without mutating input", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.25)

    const snapshot = structuredClone(reversibleDeck)
    const reversed = buildReversedRaceQuestion(reversibleDeck, 0)

    expect(reversibleDeck).toEqual(snapshot)
    expect(isSingleQuestion(reversed)).toBe(true)

    if (isSingleQuestion(reversed)) {
      expect(reversed.prompt).toBe("Red fruit")
      expect(reversed.answers).toHaveLength(4)
      expect(reversed.solutions).toHaveLength(1)
      expect(reversed.answers[reversed.solutions[0]]).toBe("Apple")

      const normalized = reversed.answers.map((answer) =>
        answer.trim().toLowerCase(),
      )
      expect(new Set(normalized).size).toBe(4)

      for (const answer of reversed.answers) {
        expect(["Apple", "Banana", "Carrot", "Spinach", "Broccoli"]).toContain(
          answer,
        )
      }
    }
  })

  it("keeps distractors case-insensitively distinct even with duplicate prompts in deck", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)

    const deck: Question[] = [
      makeSingleQ("Apple", ["Red fruit", "Other"], [0]),
      makeSingleQ("  apple ", ["Duplicate", "Other"], [0]),
      makeSingleQ("Banana", ["Yellow fruit", "Other"], [0]),
      makeSingleQ("banana", ["Another yellow", "Other"], [0]),
      makeSingleQ("Carrot", ["Orange vegetable", "Other"], [0]),
      makeSingleQ("Spinach", ["Leafy green", "Other"], [0]),
    ]

    const reversed = buildReversedRaceQuestion(deck, 0)

    if (isSingleQuestion(reversed)) {
      const normalized = reversed.answers.map((answer) =>
        answer.trim().toLowerCase(),
      )
      expect(new Set(normalized).size).toBe(4)
      expect(reversed.answers[reversed.solutions[0]]).toBe("Apple")
    }
  })

  it("returns original question unchanged when ineligible or cannot reverse", () => {
    const shortDeck = reversibleDeck.slice(0, 3)
    expect(buildReversedRaceQuestion(shortDeck, 0)).toBe(shortDeck[0])

    const mixedDeck: Question[] = [
      ...reversibleDeck.slice(0, 4),
      legacySentenceQ,
      buildMultiQ(),
      makeSingleQ("MultiSol", ["A", "B"], [0, 1]),
    ]

    expect(buildReversedRaceQuestion(mixedDeck, 4)).toBe(legacySentenceQ)
    expect(buildReversedRaceQuestion(mixedDeck, 5)).toBe(mixedDeck[5])
    expect(buildReversedRaceQuestion(mixedDeck, 6)).toBe(mixedDeck[6])
    expect(buildReversedRaceQuestion(mixedDeck, -1)).toBeUndefined()
    expect(buildReversedRaceQuestion(mixedDeck, 99)).toBeUndefined()
  })
})

describe("shuffleChoiceQuestionAnswers", () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("returns sentence questions unchanged", () => {
    expect(shuffleChoiceQuestionAnswers(legacySentenceQ)).toBe(legacySentenceQ)
  })

  it("shuffles single-choice answers and remaps solution without mutating input", () => {
    vi.spyOn(Math, "random").mockReturnValue(0)

    const snapshot = structuredClone(singleQ)
    const shuffled = shuffleChoiceQuestionAnswers(singleQ)

    expect(singleQ).toEqual(snapshot)
    expect(shuffled).not.toBe(singleQ)
    expect(isSingleQuestion(shuffled)).toBe(true)

    if (isSingleQuestion(shuffled)) {
      expect(shuffled.answers).toEqual(["Paris", "Berlin", "Rome", "London"])
      expect(shuffled.solutions).toEqual([0])
      expect(shuffled.answers[shuffled.solutions[0]]).toBe("Paris")
    }
  })

  it("shuffles multi-choice answers and returns sorted remapped solutions", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.2)

    const multi = buildMultiQ(SCORING_MODES.STRICT)
    const snapshot = structuredClone(multi)
    const shuffled = shuffleChoiceQuestionAnswers(multi)

    expect(multi).toEqual(snapshot)
    expect(isMultiQuestion(shuffled)).toBe(true)

    if (isMultiQuestion(shuffled)) {
      expect(shuffled.options).toEqual({ scoringMode: SCORING_MODES.STRICT })
      expect(shuffled.answers.toSorted()).toEqual(multi.answers.toSorted())
      expect(shuffled.solutions).toEqual(
        [...shuffled.solutions].sort((a, b) => a - b),
      )
      expect(
        shuffled.solutions.map((idx) => shuffled.answers[idx]).toSorted(),
      ).toEqual(["Blue", "Red"])
    }
  })
})

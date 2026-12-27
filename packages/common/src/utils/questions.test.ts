import { QUESTION_TYPES, SCORING_MODES } from "@razzia/common/constants"
import type {
  Answer,
  MultiChoiceQuestion,
  Question,
  SentenceQuestion,
  SingleChoiceQuestion,
} from "@razzia/common/types/game"
import {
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
} from "@razzia/common/utils/questions"
import { describe, expect, it } from "vitest"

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

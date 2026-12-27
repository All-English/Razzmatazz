import { QUESTION_TYPES, SCORING_MODES } from "@razzia/common/constants"
import type {
  MultiChoiceQuestion,
  Question,
  SentenceQuestion,
  SingleChoiceQuestion,
} from "@razzia/common/types/game"
import {
  cloneQuestionDrafts,
  switchQuestionType,
} from "@razzia/web/features/quizz/utils/question-type-switch"
import { describe, expect, it } from "vitest"

type TestQuestion = Question & { id: string }

const sentenceQuestion = (): SentenceQuestion & { id: string } => ({
  id: "q-1",
  type: QUESTION_TYPES.SENTENCE,
  prompt: "Translate this",
  scrambledChunks: ["school.", "I", "to", "go"],
  correctChunks: ["I", "go", "to", "school."],
  correctSentence: "I go to school.",
  cooldown: 5,
  time: 30,
})

const singleQuestion = (): SingleChoiceQuestion & { id: string } => ({
  id: "q-2",
  type: QUESTION_TYPES.SINGLE,
  prompt: "Pick the capital",
  answers: ["Seoul", "Busan", "Incheon", "Daegu"],
  solutions: [0],
  cooldown: 5,
  time: 20,
})

const multiQuestion = (): MultiChoiceQuestion & { id: string } => ({
  id: "q-3",
  type: QUESTION_TYPES.MULTI,
  prompt: "Pick primary colors",
  answers: ["Red", "Green", "Blue", "Yellow"],
  solutions: [0, 2, 3],
  options: { scoringMode: SCORING_MODES.STRICT },
  cooldown: 7,
  time: 25,
})

describe("switchQuestionType", () => {
  it("restores sentence builder fields after switching sentence -> single -> sentence", () => {
    const start = sentenceQuestion()
    const toSingle = switchQuestionType(start, QUESTION_TYPES.SINGLE)

    expect(toSingle.question).toEqual({
      id: "q-1",
      type: QUESTION_TYPES.SINGLE,
      prompt: "Translate this",
      answers: ["", "", "", ""],
      solutions: [0],
      cooldown: 5,
      time: 30,
    })

    const backToSentence = switchQuestionType(
      toSingle.question,
      QUESTION_TYPES.SENTENCE,
      toSingle.drafts,
    )

    expect(backToSentence.question).toEqual(start)
  })

  it("restores single-choice answers and solution after switching single -> sentence -> single", () => {
    const start = singleQuestion()
    const toSentence = switchQuestionType(start, QUESTION_TYPES.SENTENCE)

    expect(toSentence.question.type).toBe(QUESTION_TYPES.SENTENCE)

    const backToSingle = switchQuestionType(
      toSentence.question,
      QUESTION_TYPES.SINGLE,
      toSentence.drafts,
    )

    expect(backToSingle.question).toEqual(start)
  })

  it("restores multi-select answers, solutions, and scoringMode after multi -> sentence -> multi", () => {
    const start = multiQuestion()
    const toSentence = switchQuestionType(start, QUESTION_TYPES.SENTENCE)

    const backToMulti = switchQuestionType(
      toSentence.question,
      QUESTION_TYPES.MULTI,
      toSentence.drafts,
    )

    expect(backToMulti.question).toEqual(start)
  })

  it("restores all multi-select solutions and scoringMode after multi -> single -> multi when unchanged", () => {
    const start = multiQuestion()
    const toSingle = switchQuestionType(start, QUESTION_TYPES.SINGLE)

    expect(toSingle.question).toMatchObject({
      type: QUESTION_TYPES.SINGLE,
      answers: start.answers,
      solutions: [0],
    })

    const backToMulti = switchQuestionType(
      toSingle.question,
      QUESTION_TYPES.MULTI,
      toSingle.drafts,
    )

    expect(backToMulti.question).toEqual(start)
  })

  it("respects a newly picked single solution when switching multi -> single -> multi", () => {
    const start = multiQuestion()
    const toSingle = switchQuestionType(start, QUESTION_TYPES.SINGLE)
    const editedSingle: TestQuestion = {
      ...toSingle.question,
      type: QUESTION_TYPES.SINGLE,
      answers: start.answers,
      solutions: [1],
    }

    const backToMulti = switchQuestionType(
      editedSingle,
      QUESTION_TYPES.MULTI,
      toSingle.drafts,
    )

    expect(backToMulti.question).toMatchObject({
      type: QUESTION_TYPES.MULTI,
      answers: start.answers,
      solutions: [1],
      options: { scoringMode: SCORING_MODES.STRICT },
    })
  })

  it("preserves both sentence and choice text across sentence -> multi -> single -> sentence", () => {
    const start = sentenceQuestion()
    const toMulti = switchQuestionType(start, QUESTION_TYPES.MULTI)
    const editedMulti: TestQuestion = {
      ...toMulti.question,
      type: QUESTION_TYPES.MULTI,
      answers: ["Yes", "No", "Maybe"],
      solutions: [0, 2],
      options: { scoringMode: SCORING_MODES.LENIENT },
    }

    const toSingle = switchQuestionType(
      editedMulti,
      QUESTION_TYPES.SINGLE,
      toMulti.drafts,
    )
    const backToSentence = switchQuestionType(
      toSingle.question,
      QUESTION_TYPES.SENTENCE,
      toSingle.drafts,
    )

    expect(backToSentence.question).toEqual(start)

    const backToMulti = switchQuestionType(
      backToSentence.question,
      QUESTION_TYPES.MULTI,
      backToSentence.drafts,
    )

    expect(backToMulti.question).toEqual(editedMulti)
  })

  it("clones arrays so mutating returned questions or cloned drafts does not corrupt the cache", () => {
    const start = multiQuestion()
    const toSentence = switchQuestionType(start, QUESTION_TYPES.SENTENCE)
    const copiedDrafts = cloneQuestionDrafts(toSentence.drafts)
    const backToMulti = switchQuestionType(
      toSentence.question,
      QUESTION_TYPES.MULTI,
      toSentence.drafts,
    )

    backToMulti.question.answers[0] = "MUTATED"
    backToMulti.question.solutions.push(1)

    if (copiedDrafts?.choice) {
      copiedDrafts.choice.answers[1] = "COPIED"
    }

    expect(toSentence.drafts.choice?.answers).toEqual([
      "Red",
      "Green",
      "Blue",
      "Yellow",
    ])
    expect(toSentence.drafts.multi?.solutions).toEqual([0, 2, 3])
  })

  it("clears stale multi solutions while preserving scoringMode when Single answer changes before switching via sentence", () => {
    const start = multiQuestion()
    const toSingle = switchQuestionType(start, QUESTION_TYPES.SINGLE)
    const editedSingle: TestQuestion = {
      ...toSingle.question,
      type: QUESTION_TYPES.SINGLE,
      answers: start.answers,
      solutions: [1],
    }

    const toSentence = switchQuestionType(
      editedSingle,
      QUESTION_TYPES.SENTENCE,
      toSingle.drafts,
    )
    const backToMulti = switchQuestionType(
      toSentence.question,
      QUESTION_TYPES.MULTI,
      toSentence.drafts,
    )

    expect(backToMulti.question).toMatchObject({
      type: QUESTION_TYPES.MULTI,
      answers: start.answers,
      solutions: [1],
      options: { scoringMode: SCORING_MODES.STRICT },
    })
  })

  it("clears stale multi solutions while preserving scoringMode when Single choice text changes", () => {
    const start = multiQuestion()
    const toSingle = switchQuestionType(start, QUESTION_TYPES.SINGLE)
    const editedSingle: TestQuestion = {
      ...toSingle.question,
      type: QUESTION_TYPES.SINGLE,
      answers: ["Red", "Green", "Purple", "Yellow"],
      solutions: [0],
    }

    const backToMulti = switchQuestionType(
      editedSingle,
      QUESTION_TYPES.MULTI,
      toSingle.drafts,
    )

    expect(backToMulti.question).toMatchObject({
      type: QUESTION_TYPES.MULTI,
      answers: ["Red", "Green", "Purple", "Yellow"],
      solutions: [0],
      options: { scoringMode: SCORING_MODES.STRICT },
    })
  })
})

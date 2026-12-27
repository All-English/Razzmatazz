import {
  MEDIA_TYPES,
  QUESTION_TYPES,
  SCORING_MODES,
} from "@razzia/common/constants"
import type {
  MultiChoiceQuestion,
  SentenceQuestion,
  SingleChoiceQuestion,
} from "@razzia/common/types/game"
import {
  applyEditorUndo,
  hasChoiceRemovalLostContent,
  hasChunkRemovalLostContent,
  hasMediaRemovalLostContent,
  hasQuestionLostContent,
  hasTypeSwitchLostContent,
  shouldInvalidateUndoOnQuestionRemove,
  shouldInvalidateUndoOnQuestionUpdate,
  shouldInvalidateUndoOnTypeChange,
  type EditorQuestion,
  type EditorUndoEntry,
} from "@razzia/web/features/quizz/utils/editor-undo"
import { describe, expect, it } from "vitest"

const blankSentence = (id = "q-blank-s"): SentenceQuestion & { id: string } => ({
  id,
  type: QUESTION_TYPES.SENTENCE,
  prompt: "",
  scrambledChunks: ["", ""],
  correctChunks: ["", ""],
  correctSentence: "",
  cooldown: 5,
  time: 30,
})

const filledSentence = (id = "q-s"): SentenceQuestion & { id: string } => ({
  id,
  type: QUESTION_TYPES.SENTENCE,
  prompt: "나는 학교에 갑니다.",
  scrambledChunks: ["to", "I", "school.", "go"],
  correctChunks: ["I", "go", "to", "school."],
  correctSentence: "I go to school.",
  cooldown: 5,
  time: 30,
})

const blankSingle = (
  id = "q-blank-single",
): SingleChoiceQuestion & { id: string } => ({
  id,
  type: QUESTION_TYPES.SINGLE,
  prompt: "",
  answers: ["", "", "", ""],
  solutions: [0],
  cooldown: 5,
  time: 30,
})

const filledSingle = (
  id = "q-single",
): SingleChoiceQuestion & { id: string } => ({
  id,
  type: QUESTION_TYPES.SINGLE,
  prompt: "Capital of Korea?",
  answers: ["Seoul", "Busan", "Incheon", "Daegu"],
  solutions: [0],
  cooldown: 5,
  time: 20,
})

const blankMulti = (
  id = "q-blank-multi",
): MultiChoiceQuestion & { id: string } => ({
  id,
  type: QUESTION_TYPES.MULTI,
  prompt: "  ",
  answers: ["", "   "],
  solutions: [0],
  options: { scoringMode: SCORING_MODES.BALANCED },
  cooldown: 5,
  time: 30,
})

const filledMulti = (
  id = "q-multi",
): MultiChoiceQuestion & { id: string } => ({
  id,
  type: QUESTION_TYPES.MULTI,
  prompt: "Pick primary colors",
  answers: ["Red", "Green", "Blue", "Yellow"],
  solutions: [0, 2, 3],
  options: { scoringMode: SCORING_MODES.STRICT },
  cooldown: 5,
  time: 25,
})

describe("editor-undo content-loss predicates", () => {
  describe("hasQuestionLostContent", () => {
    it("returns false for blank default sentence, single, and multi questions", () => {
      expect(hasQuestionLostContent(blankSentence())).toBe(false)
      expect(hasQuestionLostContent(blankSingle())).toBe(false)
      expect(hasQuestionLostContent(blankMulti())).toBe(false)
    })

    it("returns true when prompt, media, sentence, chunk, or choice has content", () => {
      expect(
        hasQuestionLostContent({ ...blankSentence(), prompt: "Hello" }),
      ).toBe(true)
      expect(
        hasQuestionLostContent({
          ...blankSentence(),
          media: { type: MEDIA_TYPES.IMAGE, url: "https://example.com/a.png" },
        }),
      ).toBe(true)
      expect(
        hasQuestionLostContent({
          ...blankSentence(),
          correctSentence: "I run.",
        }),
      ).toBe(true)
      expect(
        hasQuestionLostContent({
          ...blankSentence(),
          scrambledChunks: ["", "run."],
        }),
      ).toBe(true)
      expect(
        hasQuestionLostContent({
          ...blankSingle(),
          answers: ["", "Yes", "", ""],
        }),
      ).toBe(true)
    })
  })

  describe("hasTypeSwitchLostContent", () => {
    it("returns false for same-type, blank switches, single->multi, and multi(1)->single", () => {
      expect(
        hasTypeSwitchLostContent(filledSentence(), QUESTION_TYPES.SENTENCE),
      ).toBe(false)
      expect(
        hasTypeSwitchLostContent(blankSentence(), QUESTION_TYPES.SINGLE),
      ).toBe(false)
      expect(
        hasTypeSwitchLostContent(blankSingle(), QUESTION_TYPES.SENTENCE),
      ).toBe(false)
      expect(
        hasTypeSwitchLostContent(filledSingle(), QUESTION_TYPES.MULTI),
      ).toBe(false)
      expect(
        hasTypeSwitchLostContent(
          { ...filledMulti(), solutions: [1] },
          QUESTION_TYPES.SINGLE,
        ),
      ).toBe(false)
    })

    it("returns true when switching would hide filled data or collapse multiple solutions", () => {
      expect(
        hasTypeSwitchLostContent(filledSentence(), QUESTION_TYPES.SINGLE),
      ).toBe(true)
      expect(
        hasTypeSwitchLostContent(filledSentence(), QUESTION_TYPES.MULTI),
      ).toBe(true)
      expect(
        hasTypeSwitchLostContent(filledSingle(), QUESTION_TYPES.SENTENCE),
      ).toBe(true)
      expect(
        hasTypeSwitchLostContent(filledMulti(), QUESTION_TYPES.SENTENCE),
      ).toBe(true)
      expect(
        hasTypeSwitchLostContent(filledMulti(), QUESTION_TYPES.SINGLE),
      ).toBe(true)
    })
  })

  describe("item predicates", () => {
    it("checks chunk removal content loss", () => {
      expect(hasChunkRemovalLostContent("")).toBe(false)
      expect(hasChunkRemovalLostContent("   ")).toBe(false)
      expect(hasChunkRemovalLostContent("apple")).toBe(true)
    })

    it("checks choice removal content loss", () => {
      expect(hasChoiceRemovalLostContent("", false)).toBe(false)
      expect(hasChoiceRemovalLostContent("   ", false)).toBe(false)
      expect(hasChoiceRemovalLostContent("Seoul", false)).toBe(true)
      expect(hasChoiceRemovalLostContent("", true)).toBe(true)
    })

    it("checks media removal content loss", () => {
      expect(hasMediaRemovalLostContent(undefined)).toBe(false)
      expect(hasMediaRemovalLostContent({ url: "https://example.com/a.png" })).toBe(
        false,
      )
      expect(
        hasMediaRemovalLostContent({ type: MEDIA_TYPES.IMAGE, url: "   " }),
      ).toBe(false)
      expect(
        hasMediaRemovalLostContent({
          type: MEDIA_TYPES.IMAGE,
          url: "https://example.com/a.png",
        }),
      ).toBe(true)
    })
  })
})

describe("applyEditorUndo", () => {
  it("re-inserts deleted question at original index without reverting later edits to other questions, and is idempotent", () => {
    const q1 = filledSentence("q-1")
    const q2 = filledSingle("q-2")
    const q3 = filledMulti("q-3")
    const entry: EditorUndoEntry = {
      id: 1,
      reason: "questionDeleted",
      question: q2,
      index: 1,
      drafts: {
        sentence: {
          scrambledChunks: ["a", "b"],
          correctChunks: ["a", "b"],
          correctSentence: "a b",
        },
      },
    }

    const editedAfter: EditorQuestion[] = [
      { ...q1, prompt: "Updated prompt 1" },
      { ...q3, prompt: "Updated prompt 3" },
    ]

    const result = applyEditorUndo(editedAfter, entry)
    expect(result.applied).toBe(true)
    expect(result.focusIndex).toBe(1)
    expect(result.insertedAtIndex).toBe(1)
    expect(result.questions.map((q) => q.id)).toEqual(["q-1", "q-2", "q-3"])
    expect(result.questions[0].prompt).toBe("Updated prompt 1")
    expect(result.questions[2].prompt).toBe("Updated prompt 3")
    expect(result.restoredDrafts).toEqual({
      questionId: "q-2",
      drafts: entry.drafts,
    })

    // Clamps when list shrank
    const shortResult = applyEditorUndo([q1], { ...entry, index: 5 })
    expect(shortResult.applied).toBe(true)
    expect(shortResult.insertedAtIndex).toBe(1)
    expect(shortResult.questions.map((q) => q.id)).toEqual(["q-1", "q-2"])

    // Idempotent if already present
    const duplicateResult = applyEditorUndo(result.questions, entry)
    expect(duplicateResult.applied).toBe(false)
    expect(duplicateResult.questions).toBe(result.questions)
  })

  it("restores previous question and drafts on typeChanged while keeping other questions intact", () => {
    const prev = filledSentence("q-1")
    const other = filledSingle("q-2")
    const entry: EditorUndoEntry = {
      id: 2,
      reason: "typeChanged",
      questionId: "q-1",
      previousQuestion: prev,
      previousDrafts: {
        choice: { answers: ["A", "B"], solutions: [1] },
      },
    }
    const current: EditorQuestion[] = [
      {
        id: "q-1",
        type: QUESTION_TYPES.SINGLE,
        prompt: prev.prompt,
        answers: ["", "", "", ""],
        solutions: [0],
        cooldown: 5,
        time: 30,
      },
      { ...other, prompt: "Edited other" },
    ]

    const result = applyEditorUndo(current, entry)
    expect(result.applied).toBe(true)
    expect(result.focusIndex).toBe(0)
    expect(result.questions[0]).toEqual(prev)
    expect(result.questions[1].prompt).toBe("Edited other")
    expect(result.restoredDrafts).toEqual({
      questionId: "q-1",
      drafts: entry.previousDrafts,
    })
  })

  it("splices removed chunk back at original index, re-derives correctChunks, and preserves later edits", () => {
    const entry: EditorUndoEntry = {
      id: 3,
      reason: "chunkRemoved",
      questionId: "q-s",
      chunk: "school.",
      index: 2,
    }
    // User edited prompt and another chunk after deleting "school."
    const current: EditorQuestion[] = [
      {
        id: "q-s",
        type: QUESTION_TYPES.SENTENCE,
        prompt: "Updated Korean prompt",
        scrambledChunks: ["to", "I", "go"],
        correctChunks: [],
        correctSentence: "I go to school.",
        cooldown: 5,
        time: 30,
      },
    ]

    const result = applyEditorUndo(current, entry)
    expect(result.applied).toBe(true)
    expect(result.focusIndex).toBe(0)
    const restored = result.questions[0] as SentenceQuestion
    expect(restored.prompt).toBe("Updated Korean prompt")
    expect(restored.scrambledChunks).toEqual(["to", "I", "school.", "go"])
    expect(restored.correctChunks).toEqual(["I", "go", "to", "school."])
  })

  it("splices removed choice back at original index and restores solution state for single and multi choice", () => {
    // Single choice where the removed option was the solution
    const singleEntry: EditorUndoEntry = {
      id: 4,
      reason: "choiceRemoved",
      questionId: "q-single",
      answer: "Busan",
      index: 1,
      wasSolution: true,
    }
    const singleCurrent: EditorQuestion[] = [
      {
        ...filledSingle("q-single"),
        prompt: "Updated prompt",
        answers: ["Seoul-edited", "Incheon", "Daegu"],
        solutions: [0],
      },
    ]
    const singleResult = applyEditorUndo(singleCurrent, singleEntry)
    expect(singleResult.applied).toBe(true)
    const restoredSingle = singleResult.questions[0] as SingleChoiceQuestion
    expect(restoredSingle.prompt).toBe("Updated prompt")
    expect(restoredSingle.answers).toEqual([
      "Seoul-edited",
      "Busan",
      "Incheon",
      "Daegu",
    ])
    expect(restoredSingle.solutions).toEqual([1])

    // Multi choice shifting existing solutions >= insertAt
    const multiEntry: EditorUndoEntry = {
      id: 5,
      reason: "choiceRemoved",
      questionId: "q-multi",
      answer: "Green",
      index: 1,
      wasSolution: true,
    }
    const multiCurrent: EditorQuestion[] = [
      {
        ...filledMulti("q-multi"),
        answers: ["Red", "Blue", "Yellow"],
        solutions: [0, 1, 2],
      },
    ]
    const multiResult = applyEditorUndo(multiCurrent, multiEntry)
    expect(multiResult.applied).toBe(true)
    const restoredMulti = multiResult.questions[0] as MultiChoiceQuestion
    expect(restoredMulti.answers).toEqual(["Red", "Green", "Blue", "Yellow"])
    expect(restoredMulti.solutions).toEqual([0, 1, 2, 3])

    // Multi choice where removed option was NOT a solution
    const nonSolResult = applyEditorUndo(multiCurrent, {
      ...multiEntry,
      wasSolution: false,
    })
    expect((nonSolResult.questions[0] as MultiChoiceQuestion).solutions).toEqual(
      [0, 2, 3],
    )

    // Respects MAX_ANSWERS guard
    const fullResult = applyEditorUndo([filledSingle("q-single")], {
      ...singleEntry,
      questionId: "q-single",
    })
    expect(fullResult.applied).toBe(false)
  })

  it("restores removed media while keeping prompt edits, and refuses to overwrite new media", () => {
    const entry: EditorUndoEntry = {
      id: 6,
      reason: "mediaRemoved",
      questionId: "q-s",
      media: { type: MEDIA_TYPES.IMAGE, url: "https://example.com/old.png" },
    }
    const edited: EditorQuestion[] = [
      { ...filledSentence("q-s"), prompt: "Updated prompt", media: undefined },
    ]
    const result = applyEditorUndo(edited, entry)
    expect(result.applied).toBe(true)
    expect(result.questions[0].prompt).toBe("Updated prompt")
    expect(result.questions[0].media).toEqual(entry.media)

    const withNewMedia: EditorQuestion[] = [
      {
        ...filledSentence("q-s"),
        media: { type: MEDIA_TYPES.IMAGE, url: "https://example.com/new.png" },
      },
    ]
    expect(applyEditorUndo(withNewMedia, entry).applied).toBe(false)
  })
})

describe("editor-undo invalidation rules", () => {
  it("never invalidates when editing a different question", () => {
    const target = filledSentence("q-1")
    const other = filledSentence("q-2")
    const entry: EditorUndoEntry = {
      id: 1,
      reason: "typeChanged",
      questionId: target.id,
      previousQuestion: target,
    }
    expect(
      shouldInvalidateUndoOnQuestionUpdate(entry, other, { prompt: "hi" }),
    ).toBe(false)
  })

  it("invalidates typeChanged immediately on any edit to that question", () => {
    const target = filledSentence("q-1")
    const entry: EditorUndoEntry = {
      id: 1,
      reason: "typeChanged",
      questionId: target.id,
      previousQuestion: target,
    }
    expect(
      shouldInvalidateUndoOnQuestionUpdate(entry, target, { prompt: "new" }),
    ).toBe(true)
  })

  it("handles chunkRemoved invalidation accurately", () => {
    const target = filledSentence("q-s")
    const entry: EditorUndoEntry = {
      id: 2,
      reason: "chunkRemoved",
      questionId: target.id,
      chunk: "very",
      index: 1,
    }
    // Editing prompt or one chunk text keeps undo valid
    expect(
      shouldInvalidateUndoOnQuestionUpdate(entry, target, { prompt: "edit" }),
    ).toBe(false)
    expect(
      shouldInvalidateUndoOnQuestionUpdate(entry, target, {
        scrambledChunks: ["to", "I", "school.", "go!"],
      }),
    ).toBe(false)
    // Changing chunk count or reshuffling multiple chunks invalidates undo
    expect(
      shouldInvalidateUndoOnQuestionUpdate(entry, target, {
        scrambledChunks: ["to", "I", "school."],
      }),
    ).toBe(true)
    expect(
      shouldInvalidateUndoOnQuestionUpdate(entry, target, {
        scrambledChunks: ["I", "to", "school.", "go"],
      }),
    ).toBe(true)
  })

  it("handles choiceRemoved invalidation accurately", () => {
    const target = filledSingle("q-single")
    const entry: EditorUndoEntry = {
      id: 3,
      reason: "choiceRemoved",
      questionId: target.id,
      answer: "Daegu",
      index: 3,
      wasSolution: false,
    }
    // Editing remaining choice text or prompt keeps undo valid
    expect(
      shouldInvalidateUndoOnQuestionUpdate(entry, target, { prompt: "edit" }),
    ).toBe(false)
    expect(
      shouldInvalidateUndoOnQuestionUpdate(entry, target, {
        answers: ["Seoul!", "Busan", "Incheon", "Daegu"],
      }),
    ).toBe(false)
    // Changing solutions or answer count invalidates undo
    expect(
      shouldInvalidateUndoOnQuestionUpdate(entry, target, { solutions: [1] }),
    ).toBe(true)
    expect(
      shouldInvalidateUndoOnQuestionUpdate(entry, target, {
        answers: ["Seoul", "Busan", "Incheon"],
      }),
    ).toBe(true)
  })

  it("handles mediaRemoved invalidation accurately", () => {
    const target = filledSentence("q-s")
    const entry: EditorUndoEntry = {
      id: 4,
      reason: "mediaRemoved",
      questionId: target.id,
      media: { type: MEDIA_TYPES.IMAGE, url: "https://example.com/old.png" },
    }
    expect(
      shouldInvalidateUndoOnQuestionUpdate(entry, target, { prompt: "edit" }),
    ).toBe(false)
    expect(
      shouldInvalidateUndoOnQuestionUpdate(entry, target, {
        media: { url: "   " },
      }),
    ).toBe(false)
    expect(
      shouldInvalidateUndoOnQuestionUpdate(entry, target, {
        media: { type: MEDIA_TYPES.IMAGE, url: "https://example.com/new.png" },
      }),
    ).toBe(true)
  })

  it("invalidates non-delete undo entries when their target question is removed or type-switched", () => {
    const chunkEntry: EditorUndoEntry = {
      id: 1,
      reason: "chunkRemoved",
      questionId: "q-1",
      chunk: "hi",
      index: 0,
    }
    const deletedEntry: EditorUndoEntry = {
      id: 2,
      reason: "questionDeleted",
      question: filledSentence("q-1"),
      index: 0,
    }

    expect(shouldInvalidateUndoOnQuestionRemove(chunkEntry, "q-1")).toBe(true)
    expect(shouldInvalidateUndoOnQuestionRemove(chunkEntry, "q-2")).toBe(false)
    expect(shouldInvalidateUndoOnQuestionRemove(deletedEntry, "q-1")).toBe(
      false,
    )

    expect(shouldInvalidateUndoOnTypeChange(chunkEntry, "q-1")).toBe(true)
    expect(shouldInvalidateUndoOnTypeChange(chunkEntry, "q-2")).toBe(false)
    expect(shouldInvalidateUndoOnTypeChange(deletedEntry, "q-1")).toBe(false)
  })
})

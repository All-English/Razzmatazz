import { QUESTION_TYPES, SCORING_MODES } from "@razzia/common/constants"
import type {
  Question,
  QuestionType,
  ScoringMode,
} from "@razzia/common/types/game"
import {
  getQuestionType,
  isChoiceQuestion,
  isMultiQuestion,
  isSentenceQuestion,
} from "@razzia/common/utils/questions"

export interface SentenceDraft {
  scrambledChunks: string[]
  correctChunks: string[]
  correctSentence: string
}

export interface ChoiceDraft {
  answers: string[]
  solutions: number[]
}

export interface MultiDraft {
  solutions: number[]
  scoringMode: ScoringMode
}

export interface QuestionTypeDrafts {
  sentence?: SentenceDraft
  choice?: ChoiceDraft
  multi?: MultiDraft
}

export const cloneQuestionDrafts = (
  drafts?: QuestionTypeDrafts,
): QuestionTypeDrafts | undefined => {
  if (!drafts) {
    return undefined
  }

  return {
    ...(drafts.sentence
      ? {
          sentence: {
            scrambledChunks: [...drafts.sentence.scrambledChunks],
            correctChunks: [...drafts.sentence.correctChunks],
            correctSentence: drafts.sentence.correctSentence,
          },
        }
      : {}),
    ...(drafts.choice
      ? {
          choice: {
            answers: [...drafts.choice.answers],
            solutions: [...drafts.choice.solutions],
          },
        }
      : {}),
    ...(drafts.multi
      ? {
          multi: {
            solutions: [...drafts.multi.solutions],
            scoringMode: drafts.multi.scoringMode,
          },
        }
      : {}),
  }
}

export const switchQuestionType = <T extends Question & { id: string }>(
  q: T,
  nextType: QuestionType,
  existingDrafts?: QuestionTypeDrafts,
): { question: T; drafts: QuestionTypeDrafts } => {
  const currentType = getQuestionType(q)

  if (currentType === nextType) {
    return { question: q, drafts: cloneQuestionDrafts(existingDrafts) ?? {} }
  }

  const nextDrafts: QuestionTypeDrafts =
    cloneQuestionDrafts(existingDrafts) ?? {}
  const prevChoiceAnswers = nextDrafts.choice?.answers

  if (isSentenceQuestion(q)) {
    nextDrafts.sentence = {
      scrambledChunks: [...q.scrambledChunks],
      correctChunks: [...q.correctChunks],
      correctSentence: q.correctSentence,
    }
  } else if (isMultiQuestion(q)) {
    nextDrafts.choice = {
      answers: [...q.answers],
      solutions: [...q.solutions],
    }
    nextDrafts.multi = {
      solutions: [...q.solutions],
      scoringMode: q.options?.scoringMode ?? SCORING_MODES.BALANCED,
    }
  } else {
    const answersChanged =
      prevChoiceAnswers !== undefined &&
      (q.answers.length !== prevChoiceAnswers.length ||
        q.answers.some((ans, idx) => ans !== prevChoiceAnswers[idx]))

    nextDrafts.choice = {
      answers: [...q.answers],
      solutions: [...q.solutions],
    }

    if (nextDrafts.multi) {
      const solutionChanged =
        nextDrafts.multi.solutions.length > 0 &&
        (q.solutions[0] !== nextDrafts.multi.solutions[0] ||
          nextDrafts.multi.solutions.some(
            (idx) => idx < 0 || idx >= q.answers.length,
          ))

      if (answersChanged || solutionChanged) {
        nextDrafts.multi = {
          solutions: [],
          scoringMode: nextDrafts.multi.scoringMode,
        }
      }
    }
  }

  const base = {
    id: q.id,
    prompt: q.prompt,
    ...(q.media ? { media: q.media } : {}),
    cooldown: q.cooldown,
    time: q.time,
  }

  if (nextType === QUESTION_TYPES.SENTENCE) {
    const sentenceDraft = nextDrafts.sentence

    return {
      question: {
        ...base,
        type: QUESTION_TYPES.SENTENCE,
        scrambledChunks: sentenceDraft
          ? [...sentenceDraft.scrambledChunks]
          : ["", ""],
        correctChunks: sentenceDraft
          ? [...sentenceDraft.correctChunks]
          : ["", ""],
        correctSentence: sentenceDraft ? sentenceDraft.correctSentence : "",
      } as T,
      drafts: nextDrafts,
    }
  }

  if (nextType === QUESTION_TYPES.SINGLE) {
    const sourceAnswers = isChoiceQuestion(q)
      ? q.answers
      : (nextDrafts.choice?.answers ?? ["", "", "", ""])
    const sourceSolutions = isChoiceQuestion(q)
      ? q.solutions
      : (nextDrafts.choice?.solutions ?? [0])
    const answers = [...sourceAnswers]
    const firstSolution = sourceSolutions[0] ?? 0
    const validSolution =
      firstSolution >= 0 && firstSolution < answers.length ? firstSolution : 0

    return {
      question: {
        ...base,
        type: QUESTION_TYPES.SINGLE,
        answers,
        solutions: [validSolution],
      } as T,
      drafts: nextDrafts,
    }
  }

  const scoringMode = nextDrafts.multi?.scoringMode ?? SCORING_MODES.BALANCED

  if (isChoiceQuestion(q)) {
    const answers = [...q.answers]
    const multiDraft = nextDrafts.multi
    const canRestoreMulti = Boolean(
      multiDraft &&
      multiDraft.solutions.length > 0 &&
      multiDraft.solutions.every((idx) => idx >= 0 && idx < answers.length) &&
      q.solutions[0] === multiDraft.solutions[0],
    )
    let solutions: number[] = [0]

    if (canRestoreMulti && multiDraft) {
      solutions = [...multiDraft.solutions]
    } else if (q.solutions.length > 0) {
      solutions = [...q.solutions]
    }

    return {
      question: {
        ...base,
        type: QUESTION_TYPES.MULTI,
        answers,
        solutions,
        options: { scoringMode },
      } as T,
      drafts: nextDrafts,
    }
  }

  if (nextDrafts.choice) {
    const answers = [...nextDrafts.choice.answers]
    const rawSolutions =
      nextDrafts.multi && nextDrafts.multi.solutions.length > 0
        ? nextDrafts.multi.solutions
        : nextDrafts.choice.solutions
    const validSolutions = rawSolutions.filter(
      (idx) => idx >= 0 && idx < answers.length,
    )

    return {
      question: {
        ...base,
        type: QUESTION_TYPES.MULTI,
        answers,
        solutions: validSolutions.length > 0 ? validSolutions : [0],
        options: { scoringMode },
      } as T,
      drafts: nextDrafts,
    }
  }

  return {
    question: {
      ...base,
      type: QUESTION_TYPES.MULTI,
      answers: ["", "", "", ""],
      solutions: [0],
      options: { scoringMode },
    } as T,
    drafts: nextDrafts,
  }
}

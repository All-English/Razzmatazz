import {
  MAX_ANSWERS,
  QUESTION_TYPES,
  SCORING_MODES,
} from "@razzia/common/constants"
import type {
  Answer,
  AnswerSubmission,
  ChoiceQuestion,
  MultiChoiceQuestion,
  Question,
  QuestionType,
  SentenceQuestion,
  SingleChoiceQuestion,
} from "@razzia/common/types/game"
import {
  isDerivationSuccessful,
  isValidChunksOrder,
} from "@razzia/common/utils/chunks"

export interface QuestionEvaluationResult {
  correct: boolean
  scoreMultiplier: number
}

export function cleanAnswerText(value: string): string {
  return value.toLowerCase().replace(/[\p{P}\p{S}\s]/gu, "")
}

export function getQuestionType(q: Question): QuestionType {
  return q.type ?? QUESTION_TYPES.SENTENCE
}

export function isSentenceQuestion(q: Question): q is SentenceQuestion {
  return getQuestionType(q) === QUESTION_TYPES.SENTENCE
}

export function isSingleQuestion(q: Question): q is SingleChoiceQuestion {
  return getQuestionType(q) === QUESTION_TYPES.SINGLE
}

export function isMultiQuestion(q: Question): q is MultiChoiceQuestion {
  return getQuestionType(q) === QUESTION_TYPES.MULTI
}

export function isChoiceQuestion(q: Question): q is ChoiceQuestion {
  return isSingleQuestion(q) || isMultiQuestion(q)
}

export function hasSentenceMismatch(q: Question): boolean {
  return (
    isSentenceQuestion(q) &&
    q.correctSentence.trim() !== "" &&
    !isDerivationSuccessful(q.correctSentence, q.scrambledChunks)
  )
}

export function getQuestionLobbyPreviews(questions: Question[]): string[] {
  return questions
    .filter(isSentenceQuestion)
    .map((q) => q.correctSentence)
    .filter((sentence) => sentence.trim().length > 0)
}

function getUniqueValidAnswerIds(
  answerIds: number[] | undefined,
  answerCount: number,
): number[] {
  if (!answerIds || answerIds.length === 0 || answerCount <= 0) {
    return []
  }

  return Array.from(
    new Set(
      answerIds.filter(
        (id) => Number.isInteger(id) && id >= 0 && id < answerCount,
      ),
    ),
  )
}

function isMultisetPermutation(
  submitted: string[],
  expected: string[],
): boolean {
  if (submitted.length !== expected.length) {
    return false
  }

  const counts = new Map<string, number>()

  for (const chunk of expected) {
    counts.set(chunk, (counts.get(chunk) ?? 0) + 1)
  }

  for (const chunk of submitted) {
    const remaining = counts.get(chunk) ?? 0

    if (remaining === 0) {
      return false
    }

    counts.set(chunk, remaining - 1)
  }

  return true
}

export function evaluateQuestionAnswer(
  question: Question,
  submission: AnswerSubmission,
): QuestionEvaluationResult {
  if (isSentenceQuestion(question)) {
    const expectedSentence = cleanAnswerText(question.correctSentence)

    if (expectedSentence.length === 0) {
      return { correct: false, scoreMultiplier: 0 }
    }

    const chunks = submission.submittedChunks

    if (chunks && chunks.length > 0) {
      const exactMatch =
        question.correctChunks.length > 0 &&
        chunks.length === question.correctChunks.length &&
        chunks.every((chunk, idx) => chunk === question.correctChunks[idx])

      const validPermutationMatch =
        isMultisetPermutation(chunks, question.scrambledChunks) &&
        isValidChunksOrder(question.correctSentence, chunks)

      const matched = exactMatch || validPermutationMatch

      return { correct: matched, scoreMultiplier: matched ? 1 : 0 }
    }

    if (typeof submission.submittedSentence === "string") {
      const matched =
        cleanAnswerText(submission.submittedSentence) === expectedSentence

      return { correct: matched, scoreMultiplier: matched ? 1 : 0 }
    }

    return { correct: false, scoreMultiplier: 0 }
  }

  const uniqueValidIds = getUniqueValidAnswerIds(
    submission.answerIds,
    question.answers.length,
  )

  if (isSingleQuestion(question)) {
    const matched =
      question.solutions.length > 0 &&
      uniqueValidIds.length === 1 &&
      uniqueValidIds[0] === question.solutions[0]

    return { correct: matched, scoreMultiplier: matched ? 1 : 0 }
  }

  // Multi-select question
  const validSolutions = getUniqueValidAnswerIds(
    question.solutions,
    question.answers.length,
  )

  if (validSolutions.length === 0 || uniqueValidIds.length === 0) {
    return { correct: false, scoreMultiplier: 0 }
  }

  const solutionSet = new Set(validSolutions)
  const scoringMode = question.options?.scoringMode ?? SCORING_MODES.BALANCED

  if (scoringMode === SCORING_MODES.STRICT) {
    const allCorrect =
      validSolutions.every((s) => uniqueValidIds.includes(s)) &&
      uniqueValidIds.every((id) => solutionSet.has(id))
    const scoreMultiplier = allCorrect ? 1 : 0

    return { correct: scoreMultiplier > 0, scoreMultiplier }
  }

  let correctPicked = 0
  let wrongPicked = 0

  for (const id of uniqueValidIds) {
    if (solutionSet.has(id)) {
      correctPicked += 1
    } else {
      wrongPicked += 1
    }
  }

  if (scoringMode === SCORING_MODES.LENIENT) {
    const scoreMultiplier = correctPicked / validSolutions.length

    return { correct: scoreMultiplier > 0, scoreMultiplier }
  }

  // BALANCED (default)
  const scoreMultiplier = Math.max(
    (correctPicked - wrongPicked) / validSolutions.length,
    0,
  )

  return { correct: scoreMultiplier > 0, scoreMultiplier }
}

export function countChoiceResponses(
  answers: Answer[],
  answerCount = MAX_ANSWERS,
): Record<number, number> {
  const counts: Record<number, number> = {}
  const seenByPlayer = new Map<string, Set<number>>()

  for (const answer of answers) {
    if (!answer.answerIds || answer.answerIds.length === 0) {
      continue
    }

    let playerSeen = seenByPlayer.get(answer.playerId)

    if (!playerSeen) {
      playerSeen = new Set<number>()
      seenByPlayer.set(answer.playerId, playerSeen)
    }

    for (const id of answer.answerIds) {
      if (
        !Number.isInteger(id) ||
        id < 0 ||
        id >= answerCount ||
        playerSeen.has(id)
      ) {
        continue
      }

      playerSeen.add(id)
      counts[id] = (counts[id] ?? 0) + 1
    }
  }

  return counts
}

export function formatChoiceAnswerSummary(
  answers: string[],
  answerIds: number[] | null | undefined,
): string | null {
  if (!answerIds || answerIds.length === 0) {
    return null
  }

  const uniqueSorted = getUniqueValidAnswerIds(answerIds, answers.length).sort(
    (a, b) => a - b,
  )

  if (uniqueSorted.length === 0) {
    return null
  }

  return uniqueSorted
    .map((id) => `${String.fromCharCode(65 + id)}: ${answers[id]}`)
    .join(", ")
}

function durstenfeldShuffle<T>(items: readonly T[]): T[] {
  const next = [...items]

  for (let i = next.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    const temp = next[i]
    next[i] = next[j]
    next[j] = temp
  }

  return next
}

function getReversibleQuestionData(
  question: Question,
): { prompt: string; normalizedPrompt: string; correctAnswer: string } | null {
  if (!isSingleQuestion(question) || question.solutions.length !== 1) {
    return null
  }

  const [solutionIndex] = question.solutions

  if (
    !Number.isInteger(solutionIndex) ||
    solutionIndex < 0 ||
    solutionIndex >= question.answers.length
  ) {
    return null
  }

  const prompt = question.prompt.trim()
  const correctAnswer = question.answers[solutionIndex].trim()

  if (prompt.length === 0 || correctAnswer.length === 0) {
    return null
  }

  return {
    prompt,
    normalizedPrompt: prompt.toLowerCase(),
    correctAnswer,
  }
}

export function canReverseRaceQuestions(questions: Question[]): boolean {
  const distinctPrompts = new Set<string>()

  for (const question of questions) {
    const data = getReversibleQuestionData(question)

    if (!data) {
      continue
    }

    distinctPrompts.add(data.normalizedPrompt)

    if (distinctPrompts.size >= MAX_ANSWERS) {
      return true
    }
  }

  return false
}

export function buildReversedRaceQuestion(
  questions: Question[],
  index: number,
): Question {
  const source = questions[index]

  if (
    !Number.isInteger(index) ||
    index < 0 ||
    index >= questions.length ||
    !isSingleQuestion(source) ||
    !canReverseRaceQuestions(questions)
  ) {
    return source
  }

  const target = getReversibleQuestionData(source)

  if (!target) {
    return source
  }

  const distractorByKey = new Map<string, string>()

  for (let i = 0; i < questions.length; i += 1) {
    if (i === index) {
      continue
    }

    const candidate = getReversibleQuestionData(questions[i])

    if (
      !candidate ||
      candidate.normalizedPrompt === target.normalizedPrompt ||
      distractorByKey.has(candidate.normalizedPrompt)
    ) {
      continue
    }

    distractorByKey.set(candidate.normalizedPrompt, candidate.prompt)
  }

  const distractors = durstenfeldShuffle(
    Array.from(distractorByKey.values()),
  ).slice(0, MAX_ANSWERS - 1)
  const options = durstenfeldShuffle([
    { text: target.prompt, isCorrect: true },
    ...distractors.map((text) => ({ text, isCorrect: false })),
  ])
  const answers = options.map((option) => option.text)
  const solutionIndex = options.findIndex((option) => option.isCorrect)

  return {
    ...source,
    prompt: target.correctAnswer,
    answers,
    solutions: [solutionIndex],
  }
}

export function shuffleChoiceQuestionAnswers(question: Question): Question {
  if (!isChoiceQuestion(question)) {
    return question
  }

  const solutionSet = new Set(question.solutions)
  const indexedAnswers = question.answers.map((answer, originalIndex) => ({
    answer,
    isSolution: solutionSet.has(originalIndex),
  }))
  const shuffled = durstenfeldShuffle(indexedAnswers)
  const answers: string[] = []
  const solutions: number[] = []

  for (let i = 0; i < shuffled.length; i += 1) {
    answers.push(shuffled[i].answer)

    if (shuffled[i].isSolution) {
      solutions.push(i)
    }
  }

  return {
    ...question,
    answers,
    solutions,
  }
}

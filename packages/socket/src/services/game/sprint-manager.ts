import { PRACTICE_MODE_TIME } from "@razzia/common/constants"
import type {
  AnswerSubmission,
  GameUpdateQuestion,
  Player,
  Question,
} from "@razzia/common/types/game"
import type { SprintProgressData } from "@razzia/common/types/game/socket"
import {
  STATUS,
  type Status,
  type StatusDataMap,
} from "@razzia/common/types/game/status"
import {
  evaluateQuestionAnswer,
  getQuestionType,
  isMultiQuestion,
  isSentenceQuestion,
} from "@razzia/common/utils/questions"

const DEFAULT_SPRINT_DURATION_SEC = 60
const UNLOCKED_DELAY_MS = 2500
const FAILED_RETRY_DELAY_MS = 3000
const NEXT_QUESTION_DELAY_MS = 1000
const WRONG_CHOICE_NEXT_QUESTION_DELAY_MS = 1500

export const buildActiveQuestionPayload = (
  question: Question,
  opts: {
    time: number
    totalPlayer: number
    questionIndex: number
    easyMode?: boolean
    sprintMode?: boolean
  },
): StatusDataMap[typeof STATUS.BUILD_SENTENCE] => {
  const base = {
    questionType: getQuestionType(question),
    prompt: question.prompt,
    media: question.media,
    time: opts.time,
    totalPlayer: opts.totalPlayer,
    questionIndex: opts.questionIndex,
    ...(opts.easyMode !== undefined ? { easyMode: opts.easyMode } : {}),
    ...(opts.sprintMode !== undefined ? { sprintMode: opts.sprintMode } : {}),
  }

  if (isSentenceQuestion(question)) {
    return {
      ...base,
      scrambledChunks: question.scrambledChunks,
      correctChunks: question.correctChunks,
    }
  }

  return {
    ...base,
    answers: question.answers,
    ...(isMultiQuestion(question) && question.options
      ? { options: question.options }
      : {}),
  }
}

export const isAnswerCorrect = (
  question: Question,
  submittedSentence: string,
  submittedChunks: string[],
): boolean =>
  evaluateQuestionAnswer(question, {
    submittedSentence,
    submittedChunks,
  }).correct

export interface SprintConfig {
  durationSec?: number
  goal?: number
  totalRounds?: number
  shuffle?: boolean
}

interface SprintPlayerDeck {
  queue: number[]
  servedStep: number
}

const buildDeckPass = (
  count: number,
  shuffle: boolean,
  avoidFirst?: number,
): number[] => {
  const indices = Array.from({ length: count }, (_, idx) => idx)

  if (!shuffle || count <= 1) {
    return indices
  }

  // Durstenfeld shuffle
  for (let i = indices.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    const temp = indices[i]
    indices[i] = indices[j]
    indices[j] = temp
  }

  if (avoidFirst !== undefined && indices[0] === avoidFirst) {
    const swapIdx = 1 + Math.floor(Math.random() * (count - 1))
    const [temp] = indices
    indices[0] = indices[swapIdx]
    indices[swapIdx] = temp
  }

  return indices
}

const scheduleMissedRepeat = (
  deck: SprintPlayerDeck,
  missedIndex: number,
  questionCount: number,
): void => {
  if (questionCount < 2) {
    return
  }

  const lookahead = deck.queue.slice(0, 3)

  if (lookahead.includes(missedIndex)) {
    return
  }

  const insertAt = Math.min(2, deck.queue.length)
  deck.queue.splice(insertAt, 0, missedIndex)
}

export type SprintSubmission = { questionIndex: number } & AnswerSubmission

export interface SprintManagerOptions {
  getQuestions: () => Question[]
  getPlayers: () => Player[]
  getPlayerById: (_socketId: string) => Player | undefined
  sendStatus: <T extends Status>(
    _target: string,
    _status: T,
    _data: StatusDataMap[T],
  ) => void
  emitProgress: (_data: SprintProgressData) => void
  emitWrong: (_socketId: string) => void
  emitUpdateQuestion: (_socketId: string, _data: GameUpdateQuestion) => void
  onQuizAttempt: (_info: {
    player: Player
    correct: boolean
    points: number
  }) => void
  onSprintUnlocked: () => void
  shouldRetryAfterFailure?: () => boolean
  onSprintEndedAfterFailure?: () => void
  onEmptyQuiz?: () => void
}

export class SprintManager {
  private readonly opts: SprintManagerOptions
  private readonly playerDecks = new Map<string, SprintPlayerDeck>()
  private readonly playerErrors = new Map<string, number>()
  private readonly playerPendingNext = new Set<string>()
  private readonly playerTimeouts = new Map<
    string,
    ReturnType<typeof setTimeout>
  >()

  private countdownInterval: ReturnType<typeof setInterval> | null = null
  private transitionTimeout: ReturnType<typeof setTimeout> | null = null
  private runSeq = 0

  private active = false
  private shuffle = false
  private roundNumber = 0
  private totalRounds = 0
  private durationSec = DEFAULT_SPRINT_DURATION_SEC
  private configuredGoal: number | null = null
  private goal = 5
  private current = 0
  private remainingSec = DEFAULT_SPRINT_DURATION_SEC
  private status: SprintProgressData["status"] = "active"
  private recentSolver: string | undefined = undefined
  private endingSession = false

  constructor(opts: SprintManagerOptions) {
    this.opts = opts
  }

  configure(config: SprintConfig): void {
    this.durationSec =
      typeof config.durationSec === "number" &&
      Number.isFinite(config.durationSec) &&
      config.durationSec > 0
        ? Math.floor(config.durationSec)
        : DEFAULT_SPRINT_DURATION_SEC

    this.configuredGoal =
      typeof config.goal === "number" &&
      Number.isFinite(config.goal) &&
      config.goal > 0
        ? Math.floor(config.goal)
        : null

    this.totalRounds =
      typeof config.totalRounds === "number" &&
      Number.isFinite(config.totalRounds) &&
      config.totalRounds >= 0
        ? Math.floor(config.totalRounds)
        : 0

    this.shuffle = Boolean(config.shuffle)
    this.roundNumber = 0
  }

  isActive(): boolean {
    return this.active
  }

  getRoundNumber(): number {
    return this.roundNumber
  }

  getTotalRounds(): number {
    return this.totalRounds
  }

  hasMoreRounds(): boolean {
    return this.totalRounds === 0 || this.roundNumber < this.totalRounds
  }

  getProgress(): SprintProgressData {
    const progress: SprintProgressData = {
      roundNumber: this.roundNumber,
      totalRounds: this.totalRounds,
      current: this.current,
      goal: this.goal,
      remainingSec: this.remainingSec,
      durationSec: this.durationSec,
      status: this.status,
    }

    if (this.recentSolver !== undefined) {
      progress.recentSolver = this.recentSolver
    }

    if (this.endingSession) {
      progress.endingSession = true
    }

    return progress
  }

  startNextRound(): void {
    this.roundNumber += 1
    this.beginSprintRound()
  }

  submit(socketId: string, submission: SprintSubmission): void {
    if (!this.active || this.status !== "active") {
      return
    }

    const player = this.opts.getPlayerById(socketId)

    if (!player) {
      return
    }

    if (this.playerPendingNext.has(player.clientId)) {
      return
    }

    const questions = this.opts.getQuestions()

    if (questions.length === 0) {
      return
    }

    const deck = this.ensureDeck(player.clientId, questions.length)
    const [qIndex] = deck.queue

    if (submission.questionIndex !== qIndex) {
      return
    }

    const question = questions[qIndex]
    const evaluation = evaluateQuestionAnswer(question, submission)
    const isSentence = isSentenceQuestion(question)

    if (!evaluation.correct) {
      if (isSentence) {
        const errors = this.playerErrors.get(player.clientId) ?? 0
        this.playerErrors.set(player.clientId, errors + 1)
        this.opts.onQuizAttempt({ player, correct: false, points: 0 })
        this.opts.emitWrong(socketId)

        return
      }

      // Choice questions do not allow retry: mark wrong, advance deck, schedule repeat
      this.opts.onQuizAttempt({ player, correct: false, points: 0 })

      deck.queue.shift()
      deck.servedStep += 1
      this.ensureDeck(player.clientId, questions.length, qIndex)
      scheduleMissedRepeat(deck, qIndex, questions.length)
      this.playerErrors.set(player.clientId, 0)

      this.opts.sendStatus(socketId, STATUS.SHOW_RESULT, {
        questionType: getQuestionType(question),
        correct: false,
        message: "game:wrong",
        points: 0,
        myPoints: player.points,
        rank: 0,
        aheadOfMe: null,
        answers: question.answers,
        submittedAnswerIds: submission.answerIds ?? [],
        correctAnswerIds: question.solutions,
      })

      this.scheduleNextQuestion(
        player.clientId,
        WRONG_CHOICE_NEXT_QUESTION_DELAY_MS,
      )

      return
    }

    const errors = this.playerErrors.get(player.clientId) ?? 0
    const hadErrors = isSentence && errors > 0
    const points = isSentence
      ? Math.max(200, 1000 - errors * 200)
      : Math.round(1000 * evaluation.scoreMultiplier)

    this.playerErrors.set(player.clientId, 0)
    player.points += points
    this.opts.onQuizAttempt({ player, correct: true, points })

    deck.queue.shift()
    deck.servedStep += 1
    this.ensureDeck(player.clientId, questions.length, qIndex)

    if (hadErrors) {
      scheduleMissedRepeat(deck, qIndex, questions.length)
    }

    this.current += 1
    this.recentSolver = player.username

    this.opts.sendStatus(socketId, STATUS.SHOW_RESULT, {
      questionType: getQuestionType(question),
      correct: true,
      message: "game:correct",
      points,
      myPoints: player.points,
      rank: 0,
      aheadOfMe: null,
      ...(isSentence
        ? {
            submittedChunks: submission.submittedChunks ?? [],
            correctChunks: question.correctChunks,
          }
        : {
            answers: question.answers,
            submittedAnswerIds: submission.answerIds ?? [],
            correctAnswerIds: question.solutions,
          }),
    })

    if (this.current >= this.goal) {
      this.handleUnlocked()

      return
    }

    this.opts.emitProgress(this.getProgress())
    this.scheduleNextQuestion(player.clientId)
  }

  skipToMinigame(): void {
    if (!this.active) {
      return
    }

    this.clearTimers()
    this.runSeq += 1
    this.status = "unlocked"
    this.active = false
    this.opts.emitProgress(this.getProgress())
    this.opts.onSprintUnlocked()
  }

  cancelPendingNextForPlayer(clientId: string): void {
    const existing = this.playerTimeouts.get(clientId)

    if (existing !== undefined) {
      clearTimeout(existing)
      this.playerTimeouts.delete(clientId)
    }

    this.playerPendingNext.delete(clientId)
  }

  sendQuestionToPlayer(player: Player): void {
    if (this.status !== "active") {
      this.opts.sendStatus(player.id, STATUS.WAIT, {
        text: "game:waitingForPlayers",
      })

      return
    }

    const info = this.getQuestionStatusForPlayer(player)

    if (!info) {
      return
    }

    this.opts.emitUpdateQuestion(player.id, info.currentQuestion)
    this.opts.sendStatus(player.id, STATUS.BUILD_SENTENCE, info.status.data)
  }

  getReconnectStatusForPlayer(player: Player): {
    status: { name: Status; data: StatusDataMap[Status] }
    currentQuestion: GameUpdateQuestion
  } | null {
    this.cancelPendingNextForPlayer(player.clientId)

    const questions = this.opts.getQuestions()

    if (questions.length === 0) {
      return null
    }

    const deck = this.ensureDeck(player.clientId, questions.length)
    const currentQuestion: GameUpdateQuestion = {
      current: (deck.servedStep % questions.length) + 1,
      total: questions.length,
    }

    if (this.status === "unlocked" || this.status === "failed") {
      return {
        currentQuestion,
        status: {
          name: STATUS.WAIT,
          data: { text: "game:waitingForPlayers" },
        },
      }
    }

    return this.getQuestionStatusForPlayer(player)
  }

  getQuestionStatusForPlayer(player: Player): {
    status: {
      name: typeof STATUS.BUILD_SENTENCE
      data: StatusDataMap[typeof STATUS.BUILD_SENTENCE]
    }
    currentQuestion: GameUpdateQuestion
  } | null {
    const questions = this.opts.getQuestions()

    if (questions.length === 0) {
      return null
    }

    const deck = this.ensureDeck(player.clientId, questions.length)
    const [qIndex] = deck.queue
    const question = questions[qIndex]

    return {
      currentQuestion: {
        current: (deck.servedStep % questions.length) + 1,
        total: questions.length,
      },
      status: {
        name: STATUS.BUILD_SENTENCE,
        data: buildActiveQuestionPayload(question, {
          time: PRACTICE_MODE_TIME,
          totalPlayer: this.opts.getPlayers().length,
          questionIndex: qIndex,
          sprintMode: true,
        }),
      },
    }
  }

  abort(): void {
    this.clearTimers()
    this.runSeq += 1
    this.active = false
    this.playerPendingNext.clear()
  }

  reset(): void {
    this.abort()
    this.roundNumber = 0
    this.current = 0
    this.goal = 5
    this.remainingSec = this.durationSec
    this.status = "active"
    this.recentSolver = undefined
    this.endingSession = false
    this.shuffle = false
    this.playerDecks.clear()
    this.playerErrors.clear()
  }

  private ensureDeck(
    clientId: string,
    questionCount: number,
    lastServed?: number,
  ): SprintPlayerDeck {
    let deck = this.playerDecks.get(clientId)

    if (!deck || deck.queue.some((idx) => idx >= questionCount)) {
      deck = {
        queue: buildDeckPass(questionCount, this.shuffle),
        servedStep: 0,
      }
      this.playerDecks.set(clientId, deck)
    }

    const targetLength = Math.min(4, Math.max(2, questionCount))

    while (deck.queue.length < targetLength) {
      const prevIndex =
        deck.queue.length > 0 ? deck.queue[deck.queue.length - 1] : lastServed
      const avoidFirst =
        this.shuffle && questionCount > 1 ? prevIndex : undefined

      deck.queue.push(...buildDeckPass(questionCount, this.shuffle, avoidFirst))
    }

    return deck
  }

  private computeGoal(): number {
    if (this.configuredGoal !== null) {
      return this.configuredGoal
    }

    const allPlayers = this.opts.getPlayers()
    const connectedCount = allPlayers.filter(
      (player) => player.connected,
    ).length
    const effectiveCount =
      connectedCount > 0 ? connectedCount : allPlayers.length

    return Math.max(5, effectiveCount * 2)
  }

  private beginSprintRound(): void {
    this.clearTimers()
    this.runSeq += 1

    const questions = this.opts.getQuestions()

    if (questions.length === 0) {
      this.active = false
      this.opts.onEmptyQuiz?.()

      return
    }

    const runId = this.runSeq

    this.active = true
    this.goal = this.computeGoal()
    this.current = 0
    this.remainingSec = this.durationSec
    this.status = "active"
    this.recentSolver = undefined
    this.endingSession = false
    this.playerPendingNext.clear()

    this.opts.emitProgress(this.getProgress())

    for (const player of this.opts.getPlayers()) {
      this.sendQuestionToPlayer(player)
    }

    this.countdownInterval = setInterval(() => {
      if (runId !== this.runSeq || !this.active || this.status !== "active") {
        this.clearCountdown()

        return
      }

      this.remainingSec = Math.max(0, this.remainingSec - 1)

      if (this.remainingSec <= 0) {
        this.handleFailed()

        return
      }

      this.opts.emitProgress(this.getProgress())
    }, 1000)
  }

  private handleUnlocked(): void {
    this.clearTimers()
    this.runSeq += 1

    const runId = this.runSeq

    this.status = "unlocked"
    this.playerPendingNext.clear()
    this.opts.emitProgress(this.getProgress())

    this.transitionTimeout = setTimeout(() => {
      this.transitionTimeout = null

      if (runId !== this.runSeq || !this.active) {
        return
      }

      this.active = false
      this.clearTimers()
      this.opts.onSprintUnlocked()
    }, UNLOCKED_DELAY_MS)
  }

  private handleFailed(): void {
    this.clearTimers()
    this.runSeq += 1

    const runId = this.runSeq
    const willRetry = this.opts.shouldRetryAfterFailure
      ? this.opts.shouldRetryAfterFailure()
      : true

    this.status = "failed"
    this.endingSession = !willRetry
    this.playerPendingNext.clear()
    this.opts.emitProgress(this.getProgress())

    this.transitionTimeout = setTimeout(() => {
      this.transitionTimeout = null

      if (runId !== this.runSeq || !this.active) {
        return
      }

      const canRetry =
        willRetry &&
        (this.opts.shouldRetryAfterFailure
          ? this.opts.shouldRetryAfterFailure()
          : true)

      if (canRetry) {
        this.beginSprintRound()

        return
      }

      this.active = false
      this.clearTimers()
      this.opts.onSprintEndedAfterFailure?.()
    }, FAILED_RETRY_DELAY_MS)
  }

  private scheduleNextQuestion(
    clientId: string,
    delayMs = NEXT_QUESTION_DELAY_MS,
  ): void {
    const runId = this.runSeq
    this.cancelPendingNextForPlayer(clientId)
    this.playerPendingNext.add(clientId)

    const timeout = setTimeout(() => {
      this.playerTimeouts.delete(clientId)
      this.playerPendingNext.delete(clientId)

      if (runId !== this.runSeq || !this.active || this.status !== "active") {
        return
      }

      const livePlayer = this.opts
        .getPlayers()
        .find((entry) => entry.clientId === clientId)

      if (!livePlayer) {
        return
      }

      this.sendQuestionToPlayer(livePlayer)
    }, delayMs)

    this.playerTimeouts.set(clientId, timeout)
  }

  private clearCountdown(): void {
    if (this.countdownInterval) {
      clearInterval(this.countdownInterval)
      this.countdownInterval = null
    }
  }

  private clearTimers(): void {
    this.clearCountdown()

    if (this.transitionTimeout) {
      clearTimeout(this.transitionTimeout)
      this.transitionTimeout = null
    }

    for (const timeout of this.playerTimeouts.values()) {
      clearTimeout(timeout)
    }

    this.playerTimeouts.clear()
  }
}

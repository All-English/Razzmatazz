import { PRACTICE_MODE_TIME } from "@razzia/common/constants"
import type {
  AnswerSubmission,
  GameUpdateQuestion,
  Player,
  Question,
  RaceOptions,
  RacePenaltyMode,
  RacePlayerProgress,
  RacePromptDirection,
  RaceRoundSummary,
  RaceWinnerTarget,
} from "@razzia/common/types/game"
import type { RaceProgressData } from "@razzia/common/types/game/socket"
import {
  STATUS,
  type Status,
  type StatusDataMap,
} from "@razzia/common/types/game/status"
import {
  buildReversedRaceQuestion,
  canReverseRaceQuestions,
  evaluateQuestionAnswer,
  getQuestionType,
  isSentenceQuestion,
  isSingleQuestion,
  shuffleChoiceQuestionAnswers,
} from "@razzia/common/utils/questions"
import { buildActiveQuestionPayload } from "@razzia/socket/services/game/sprint-manager"

const CORRECT_NEXT_DELAY_MS = 900
const WRONG_NEXT_DELAY_MS = 1800
const RACE_CORRECT_POINTS = 100
const MIN_GOAL = 1
const MAX_GOAL = 200
const MIN_QUEUE_LOOKAHEAD = 5
const MISSED_REPEAT_MIN_OFFSET = 2
// 2, 3, or 4 slots ahead
const MISSED_REPEAT_OFFSET_SPAN = 3
const usernameCollator = new Intl.Collator()

export type RaceSubmission = {
  questionIndex: number
  cardId?: number
} & AnswerSubmission

interface RaceActiveCard {
  cardId: number
  questionIndex: number
  question: Question
}

interface RacePlayerState {
  clientId: string
  lastKnownPlayerId: string
  username: string
  avatar?: string
  accessory?: string
  connected: boolean
  queue: number[]
  lastServedIndex: number | undefined
  activeCard: RaceActiveCard | null
  progress: number
  bestStreak: number
  correctCount: number
  wrongCount: number
  resets: number
  finishRank: number | null
  finishTimeMs: number | null
  lastEvent: RacePlayerProgress["lastEvent"]
  lastEventSeq: number
}

const syncStateFromPlayer = (state: RacePlayerState, player: Player): void => {
  state.lastKnownPlayerId = player.id
  state.username = player.username
  state.avatar = player.avatar
  state.accessory = player.accessory
  state.connected = player.connected
}

const buildShuffledDeckPass = (
  count: number,
  avoidFirst?: number,
): number[] => {
  const indices = Array.from({ length: count }, (_, idx) => idx)

  if (count <= 1) {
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
    const [first] = indices
    indices[0] = indices[swapIdx]
    indices[swapIdx] = first
  }

  return indices
}

const ensureQueueLookahead = (
  state: RacePlayerState,
  questionCount: number,
): void => {
  if (questionCount <= 0) {
    return
  }

  const targetLength = Math.min(MIN_QUEUE_LOOKAHEAD, Math.max(2, questionCount))

  while (state.queue.length < targetLength) {
    const prevIndex =
      state.queue.length > 0
        ? state.queue[state.queue.length - 1]
        : state.lastServedIndex
    const avoidFirst = questionCount > 1 ? prevIndex : undefined

    state.queue.push(...buildShuffledDeckPass(questionCount, avoidFirst))
  }
}

const scheduleMissedRepeat = (
  state: RacePlayerState,
  missedIndex: number,
  questionCount: number,
): void => {
  if (questionCount < 2) {
    return
  }

  ensureQueueLookahead(state, questionCount)

  // Avoid piling up duplicates if this question is already queued soon.
  const lookahead = state.queue.slice(0, MIN_QUEUE_LOOKAHEAD)

  if (lookahead.includes(missedIndex)) {
    return
  }

  const offset =
    MISSED_REPEAT_MIN_OFFSET +
    Math.floor(Math.random() * MISSED_REPEAT_OFFSET_SPAN)
  const insertAt = Math.min(offset, state.queue.length)
  state.queue.splice(insertAt, 0, missedIndex)
}

const resolveGoal = (
  configuredGoal: number | undefined,
  questionCount: number,
): number => {
  if (typeof configuredGoal === "number" && Number.isFinite(configuredGoal)) {
    return Math.max(MIN_GOAL, Math.min(MAX_GOAL, Math.floor(configuredGoal)))
  }

  return Math.max(MIN_GOAL, questionCount)
}

export interface RaceManagerOptions {
  getQuestions: () => Question[]
  getPlayers: () => Player[]
  getPlayerById: (_socketId: string) => Player | undefined
  getSubject: () => string
  sendStatus: <T extends Status>(
    _target: string,
    _status: T,
    _data: StatusDataMap[T],
  ) => void
  emitProgress: (_data: RaceProgressData) => void
  emitUpdateQuestion: (_socketId: string, _data: GameUpdateQuestion) => void
  onQuizAttempt?: (_info: {
    player: Player
    correct: boolean
    points: number
  }) => void
  onFinish: (_summary: RaceRoundSummary) => void
  onEmptyQuiz?: () => void
}

export class RaceManager {
  private readonly opts: RaceManagerOptions
  private readonly playerStates = new Map<string, RacePlayerState>()
  private readonly playerPendingNext = new Set<string>()
  private readonly playerTimeouts = new Map<
    string,
    ReturnType<typeof setTimeout>
  >()

  private active = false
  private runSeq = 0
  private nextCardId = 1
  private raceRound = 0
  private goal = 0
  private penaltyMode: RacePenaltyMode = "reset"
  private configuredWinnerCount: RaceWinnerTarget = 1
  private resolvedDirection: RacePromptDirection = "normal"
  private startedAt = 0
  private lastSummary: RaceRoundSummary | null = null

  constructor(opts: RaceManagerOptions) {
    this.opts = opts
  }

  isActive(): boolean {
    return this.active
  }

  getGoal(): number {
    return this.goal
  }

  getLastSummary(): RaceRoundSummary | null {
    return this.lastSummary
  }

  start(config: { options: RaceOptions; raceRound: number }): void {
    this.clearTimers()
    this.runSeq += 1
    this.playerStates.clear()
    this.playerPendingNext.clear()
    this.lastSummary = null

    const questions = this.opts.getQuestions()

    if (questions.length === 0) {
      this.active = false
      this.opts.onEmptyQuiz?.()

      return
    }

    this.raceRound = config.raceRound
    this.goal = resolveGoal(config.options.goal, questions.length)
    this.penaltyMode = config.options.penaltyMode
    this.configuredWinnerCount = config.options.winnerCount
    this.resolvedDirection =
      config.options.direction === "reversed" &&
      canReverseRaceQuestions(questions)
        ? "reversed"
        : "normal"
    this.startedAt = Date.now()
    this.active = true

    const players = this.opts.getPlayers()

    for (const player of players) {
      player.points = 0
      player.streak = 0
      this.createPlayerState(player, questions.length)
    }

    const standings = this.getStandings()
    const rankByClientId = new Map<string, number>()

    for (let i = 0; i < standings.length; i += 1) {
      rankByClientId.set(standings[i].clientId, i + 1)
    }

    this.emitProgress(standings)

    for (const player of players) {
      const state = this.playerStates.get(player.clientId)

      if (state) {
        this.dealAndSendNextCard(
          player,
          state,
          rankByClientId.get(player.clientId),
        )
      }
    }
  }

  submit(socketId: string, submission: RaceSubmission): void {
    if (!this.active) {
      return
    }

    const player = this.opts.getPlayerById(socketId)

    if (!player) {
      return
    }

    const state = this.playerStates.get(player.clientId)

    if (state?.finishRank !== null) {
      return
    }

    if (this.playerPendingNext.has(player.clientId)) {
      return
    }

    const card = state.activeCard

    if (!card) {
      return
    }

    if (submission.questionIndex !== card.questionIndex) {
      return
    }

    if (submission.cardId !== undefined && submission.cardId !== card.cardId) {
      return
    }

    syncStateFromPlayer(state, player)

    const questions = this.opts.getQuestions()

    if (questions.length === 0) {
      return
    }

    // Consume card immediately so duplicate submissions during feedback are ignored
    state.activeCard = null

    const { question } = card
    const evaluation = evaluateQuestionAnswer(question, submission)
    const questionType = getQuestionType(question)
    const feedbackFields = isSentenceQuestion(question)
      ? {
          submittedChunks: submission.submittedChunks ?? [],
          correctChunks: question.correctChunks,
        }
      : {
          answers: question.answers,
          submittedAnswerIds: submission.answerIds ?? [],
          correctAnswerIds: question.solutions,
        }

    if (evaluation.correct) {
      state.correctCount += 1
      state.progress += 1
      state.bestStreak = Math.max(state.bestStreak, state.progress)
      player.points += RACE_CORRECT_POINTS
      player.streak = state.progress
      this.opts.onQuizAttempt?.({
        player,
        correct: true,
        points: RACE_CORRECT_POINTS,
      })

      if (state.progress >= this.goal) {
        const winnersFilledBefore = this.getWinnersFilled()
        state.finishRank = winnersFilledBefore + 1
        state.finishTimeMs = Math.max(0, Date.now() - this.startedAt)
        state.lastEvent = "finished"
        state.lastEventSeq += 1

        const winnersFilled = winnersFilledBefore + 1
        const resolvedWinnerTarget = this.getResolvedWinnerTarget()

        this.emitProgress()

        if (winnersFilled >= resolvedWinnerTarget) {
          this.finishRace()

          return
        }

        this.notifyWaitingFinishers(winnersFilled, resolvedWinnerTarget)

        return
      }

      state.lastEvent = "correct"
      state.lastEventSeq += 1

      this.opts.sendStatus(socketId, STATUS.SHOW_RESULT, {
        questionType,
        correct: true,
        message: "game:correct",
        points: RACE_CORRECT_POINTS,
        myPoints: player.points,
        rank: 0,
        aheadOfMe: null,
        ...feedbackFields,
        raceMode: true,
        raceProgress: state.progress,
        raceGoal: this.goal,
        raceReset: false,
        racePenaltyMode: this.penaltyMode,
      })

      this.emitProgress()
      this.scheduleNextCard(player.clientId, CORRECT_NEXT_DELAY_MS)

      return
    }

    // Wrong answer: ALL question types (single, multi, sentence) advance with NO retry
    state.wrongCount += 1
    player.streak = 0
    this.opts.onQuizAttempt?.({ player, correct: false, points: 0 })
    scheduleMissedRepeat(state, card.questionIndex, questions.length)

    let raceReset = false

    if (this.penaltyMode === "reset") {
      const hadProgress = state.progress > 0
      state.progress = 0

      if (hadProgress) {
        state.resets += 1
      }

      state.lastEvent = "reset"
      raceReset = true
    } else {
      state.lastEvent = "wrong"
    }

    state.lastEventSeq += 1

    this.opts.sendStatus(socketId, STATUS.SHOW_RESULT, {
      questionType,
      correct: false,
      message: "game:wrong",
      points: 0,
      myPoints: player.points,
      rank: 0,
      aheadOfMe: null,
      ...feedbackFields,
      raceMode: true,
      raceProgress: state.progress,
      raceGoal: this.goal,
      raceReset,
      racePenaltyMode: this.penaltyMode,
    })

    this.emitProgress()
    this.scheduleNextCard(player.clientId, WRONG_NEXT_DELAY_MS)
  }

  handlePlayerJoin(player: Player): void {
    if (!this.active) {
      return
    }

    const questions = this.opts.getQuestions()

    if (questions.length === 0) {
      return
    }

    let state = this.playerStates.get(player.clientId)

    if (!state) {
      player.points = 0
      player.streak = 0
      state = this.createPlayerState(player, questions.length)
    } else {
      syncStateFromPlayer(state, player)
    }

    this.emitProgress()

    if (state.finishRank !== null) {
      this.sendFinishedWaitStatus(player.id, state, {
        winnersFilled: this.getWinnersFilled(),
        resolvedWinnerTarget: this.getResolvedWinnerTarget(),
      })

      return
    }

    this.notifyWaitingFinishers(
      this.getWinnersFilled(),
      this.getResolvedWinnerTarget(),
    )

    if (state.activeCard) {
      this.sendCardToPlayer(player, state, { card: state.activeCard })

      return
    }

    this.dealAndSendNextCard(player, state)
  }

  handlePlayerDisconnect(clientId: string): void {
    if (!this.active) {
      return
    }

    const state = this.playerStates.get(clientId)

    if (!state) {
      return
    }

    this.cancelPendingNextForPlayer(clientId)
    state.connected = false

    const winnersFilled = this.getWinnersFilled()
    const resolvedWinnerTarget = this.getResolvedWinnerTarget()

    this.emitProgress()

    if (winnersFilled > 0 && winnersFilled >= resolvedWinnerTarget) {
      this.finishRace()

      return
    }

    this.notifyWaitingFinishers(winnersFilled, resolvedWinnerTarget)
  }

  handlePlayerLeave(clientId: string): void {
    this.cancelPendingNextForPlayer(clientId)

    if (!this.playerStates.delete(clientId)) {
      return
    }

    if (!this.active) {
      return
    }

    const winnersFilled = this.getWinnersFilled()
    const resolvedWinnerTarget = this.getResolvedWinnerTarget()

    this.emitProgress()

    if (winnersFilled > 0 && winnersFilled >= resolvedWinnerTarget) {
      this.finishRace()

      return
    }

    this.notifyWaitingFinishers(winnersFilled, resolvedWinnerTarget)
  }

  handlePlayerReconnect(player: Player): void {
    if (!this.active) {
      return
    }

    const state = this.playerStates.get(player.clientId)

    if (!state) {
      return
    }

    syncStateFromPlayer(state, player)

    const winnersFilled = this.getWinnersFilled()
    const resolvedWinnerTarget = this.getResolvedWinnerTarget()

    this.emitProgress()
    this.notifyWaitingFinishers(winnersFilled, resolvedWinnerTarget)
  }

  cancelPendingNextForPlayer(clientId: string): void {
    const existing = this.playerTimeouts.get(clientId)

    if (existing !== undefined) {
      clearTimeout(existing)
      this.playerTimeouts.delete(clientId)
    }

    this.playerPendingNext.delete(clientId)
  }

  getPlayerQuestionCounter(clientId: string): GameUpdateQuestion {
    const state = this.playerStates.get(clientId)
    const total = this.goal > 0 ? this.goal : this.opts.getQuestions().length

    if (!state) {
      return { current: 1, total: Math.max(1, total) }
    }

    return {
      current: Math.min(Math.max(1, total), state.progress + 1),
      total: Math.max(1, total),
    }
  }

  getReconnectStatusForPlayer(player: Player): {
    status: { name: Status; data: StatusDataMap[Status] }
    currentQuestion: GameUpdateQuestion
  } | null {
    if (!this.active) {
      return null
    }

    this.cancelPendingNextForPlayer(player.clientId)

    const questions = this.opts.getQuestions()

    if (questions.length === 0) {
      return null
    }

    let state = this.playerStates.get(player.clientId)

    if (!state) {
      state = this.createPlayerState(player, questions.length)
    } else {
      syncStateFromPlayer(state, player)
    }

    if (state.finishRank !== null) {
      return {
        currentQuestion: { current: this.goal, total: this.goal },
        status: {
          name: STATUS.WAIT,
          data: this.buildFinishedWaitData(
            state,
            this.getWinnersFilled(),
            this.getResolvedWinnerTarget(),
          ),
        },
      }
    }

    const card = state.activeCard ?? this.prepareNextCard(state, questions)

    if (!card) {
      return null
    }

    return {
      currentQuestion: this.getPlayerQuestionCounter(player.clientId),
      status: {
        name: STATUS.BUILD_SENTENCE,
        data: this.buildCardPayload(state, card),
      },
    }
  }

  getStandings(): RacePlayerProgress[] {
    this.syncAllLivePlayers()

    return Array.from(this.playerStates.values())
      .map(
        (state): RacePlayerProgress => ({
          playerId: state.lastKnownPlayerId,
          clientId: state.clientId,
          username: state.username,
          ...(state.avatar ? { avatar: state.avatar } : {}),
          ...(state.accessory ? { accessory: state.accessory } : {}),
          connected: state.connected,
          progress: state.progress,
          goal: this.goal,
          bestStreak: state.bestStreak,
          correctCount: state.correctCount,
          wrongCount: state.wrongCount,
          resets: state.resets,
          finishRank: state.finishRank,
          finishTimeMs: state.finishTimeMs,
          lastEvent: state.lastEvent,
          lastEventSeq: state.lastEventSeq,
        }),
      )
      .sort((a, b) => {
        const aFinished = a.finishRank !== null
        const bFinished = b.finishRank !== null

        if (aFinished && bFinished) {
          return (a.finishRank ?? 0) - (b.finishRank ?? 0)
        }

        if (aFinished !== bFinished) {
          return aFinished ? -1 : 1
        }

        if (b.progress !== a.progress) {
          return b.progress - a.progress
        }

        if (b.bestStreak !== a.bestStreak) {
          return b.bestStreak - a.bestStreak
        }

        if (a.wrongCount !== b.wrongCount) {
          return a.wrongCount - b.wrongCount
        }

        if (b.correctCount !== a.correctCount) {
          return b.correctCount - a.correctCount
        }

        return usernameCollator.compare(a.username, b.username)
      })
  }

  getProgress(precomputedStandings?: RacePlayerProgress[]): RaceProgressData {
    return {
      subject: this.opts.getSubject(),
      raceRound: this.raceRound,
      goal: this.goal,
      penaltyMode: this.penaltyMode,
      direction: this.resolvedDirection,
      winnerTarget: this.getResolvedWinnerTarget(),
      winnersFilled: this.getWinnersFilled(),
      startedAt: this.startedAt,
      players: precomputedStandings ?? this.getStandings(),
    }
  }

  getSummary(): RaceRoundSummary {
    return {
      raceRound: this.raceRound,
      goal: this.goal,
      penaltyMode: this.penaltyMode,
      winnerCount: this.configuredWinnerCount,
      resolvedWinnerTarget: this.getResolvedWinnerTarget(),
      direction: this.resolvedDirection,
      standings: this.getStandings(),
    }
  }

  endEarly(): void {
    if (!this.active) {
      return
    }

    this.finishRace()
  }

  abort(): void {
    this.clearTimers()
    this.runSeq += 1
    this.active = false
    this.playerPendingNext.clear()
  }

  reset(): void {
    this.abort()
    this.playerStates.clear()
    this.raceRound = 0
    this.goal = 0
    this.penaltyMode = "reset"
    this.configuredWinnerCount = 1
    this.resolvedDirection = "normal"
    this.startedAt = 0
    this.lastSummary = null
  }

  private createPlayerState(
    player: Player,
    questionCount: number,
  ): RacePlayerState {
    const state: RacePlayerState = {
      clientId: player.clientId,
      lastKnownPlayerId: player.id,
      username: player.username,
      avatar: player.avatar,
      accessory: player.accessory,
      connected: player.connected,
      queue: buildShuffledDeckPass(questionCount),
      lastServedIndex: undefined,
      activeCard: null,
      progress: 0,
      bestStreak: 0,
      correctCount: 0,
      wrongCount: 0,
      resets: 0,
      finishRank: null,
      finishTimeMs: null,
      lastEvent: null,
      lastEventSeq: 0,
    }

    ensureQueueLookahead(state, questionCount)
    this.playerStates.set(player.clientId, state)

    return state
  }

  private syncAllLivePlayers(): void {
    const liveByClientId = new Map<string, Player>()

    for (const player of this.opts.getPlayers()) {
      liveByClientId.set(player.clientId, player)
    }

    for (const [clientId, state] of this.playerStates.entries()) {
      const live = liveByClientId.get(clientId)

      if (live) {
        syncStateFromPlayer(state, live)
      } else {
        state.connected = false
      }
    }
  }

  private getWinnersFilled(): number {
    let count = 0

    for (const state of this.playerStates.values()) {
      if (state.finishRank !== null) {
        count += 1
      }
    }

    return count
  }

  private getResolvedWinnerTarget(): number {
    this.syncAllLivePlayers()

    let activeParticipants = 0

    for (const state of this.playerStates.values()) {
      if (state.finishRank !== null || state.connected) {
        activeParticipants += 1
      }
    }

    const floor = Math.max(1, activeParticipants)

    if (this.configuredWinnerCount === "all") {
      return floor
    }

    return Math.min(this.configuredWinnerCount, floor)
  }

  private buildDealtQuestion(
    questions: Question[],
    questionIndex: number,
  ): Question {
    const source = questions[questionIndex]

    if (this.resolvedDirection === "reversed" && isSingleQuestion(source)) {
      return buildReversedRaceQuestion(questions, questionIndex)
    }

    return shuffleChoiceQuestionAnswers(source)
  }

  private prepareNextCard(
    state: RacePlayerState,
    questions: Question[],
  ): RaceActiveCard | null {
    if (questions.length === 0) {
      return null
    }

    ensureQueueLookahead(state, questions.length)

    // Guarantee next card differs from the previous card whenever possible
    if (
      questions.length > 1 &&
      state.lastServedIndex !== undefined &&
      state.queue[0] === state.lastServedIndex
    ) {
      const swapIdx = state.queue.findIndex(
        (idx, pos) => pos > 0 && idx !== state.lastServedIndex,
      )

      if (swapIdx > 0) {
        const [first] = state.queue
        state.queue[0] = state.queue[swapIdx]
        state.queue[swapIdx] = first
      }
    }

    const questionIndex = state.queue.shift()

    if (questionIndex === undefined) {
      return null
    }

    state.lastServedIndex = questionIndex
    ensureQueueLookahead(state, questions.length)

    const cardId = this.nextCardId
    this.nextCardId += 1

    const card: RaceActiveCard = {
      cardId,
      questionIndex,
      question: this.buildDealtQuestion(questions, questionIndex),
    }

    state.activeCard = card

    return card
  }

  private buildCardPayload(
    state: RacePlayerState,
    card: RaceActiveCard,
    precomputedRank?: number,
  ): StatusDataMap[typeof STATUS.BUILD_SENTENCE] {
    let raceRank = precomputedRank

    if (raceRank === undefined) {
      const standings = this.getStandings()
      const rankIndex = standings.findIndex(
        (entry) => entry.clientId === state.clientId,
      )
      raceRank = rankIndex >= 0 ? rankIndex + 1 : standings.length || 1
    }

    const totalPlayers = this.opts.getPlayers().length

    return {
      ...buildActiveQuestionPayload(card.question, {
        time: PRACTICE_MODE_TIME,
        totalPlayer: totalPlayers,
        questionIndex: card.questionIndex,
      }),
      raceMode: true,
      raceProgress: state.progress,
      raceGoal: this.goal,
      raceRank,
      raceTotalPlayers: totalPlayers,
      racePenaltyMode: this.penaltyMode,
      raceRound: this.raceRound,
      raceCardId: card.cardId,
    }
  }

  private sendCardToPlayer(
    player: Player,
    state: RacePlayerState,
    params: { card: RaceActiveCard; precomputedRank?: number },
  ): void {
    this.opts.emitUpdateQuestion(
      player.id,
      this.getPlayerQuestionCounter(player.clientId),
    )
    this.opts.sendStatus(
      player.id,
      STATUS.BUILD_SENTENCE,
      this.buildCardPayload(state, params.card, params.precomputedRank),
    )
  }

  private dealAndSendNextCard(
    player: Player,
    state: RacePlayerState,
    precomputedRank?: number,
  ): void {
    const questions = this.opts.getQuestions()
    const card = this.prepareNextCard(state, questions)

    if (!card) {
      return
    }

    this.sendCardToPlayer(player, state, { card, precomputedRank })
  }

  private buildFinishedWaitData(
    state: RacePlayerState,
    winnersFilled: number,
    resolvedWinnerTarget: number,
  ): StatusDataMap[typeof STATUS.WAIT] {
    return {
      text: "game:race.finishedWaitingSub",
      raceFinishedRank: state.finishRank ?? 1,
      raceGoal: this.goal,
      raceFinishTimeMs: state.finishTimeMs ?? 0,
      raceWinnersFilled: winnersFilled,
      raceWinnerTarget: resolvedWinnerTarget,
    }
  }

  private sendFinishedWaitStatus(
    socketId: string,
    state: RacePlayerState,
    counts: { winnersFilled: number; resolvedWinnerTarget: number },
  ): void {
    this.opts.sendStatus(
      socketId,
      STATUS.WAIT,
      this.buildFinishedWaitData(
        state,
        counts.winnersFilled,
        counts.resolvedWinnerTarget,
      ),
    )
  }

  private notifyWaitingFinishers(
    winnersFilled: number,
    resolvedWinnerTarget: number,
  ): void {
    for (const player of this.opts.getPlayers()) {
      if (!player.connected) {
        continue
      }

      const state = this.playerStates.get(player.clientId)

      if (state && state.finishRank !== null) {
        this.sendFinishedWaitStatus(player.id, state, {
          winnersFilled,
          resolvedWinnerTarget,
        })
      }
    }
  }

  private scheduleNextCard(clientId: string, delayMs: number): void {
    const runId = this.runSeq
    this.cancelPendingNextForPlayer(clientId)
    this.playerPendingNext.add(clientId)

    const timeout = setTimeout(() => {
      this.playerTimeouts.delete(clientId)
      this.playerPendingNext.delete(clientId)

      if (runId !== this.runSeq || !this.active) {
        return
      }

      const livePlayer = this.opts
        .getPlayers()
        .find((entry) => entry.clientId === clientId)
      const state = this.playerStates.get(clientId)

      if (!livePlayer || state?.finishRank !== null) {
        return
      }

      this.dealAndSendNextCard(livePlayer, state)
    }, delayMs)

    this.playerTimeouts.set(clientId, timeout)
  }

  private emitProgress(precomputedStandings?: RacePlayerProgress[]): void {
    this.opts.emitProgress(this.getProgress(precomputedStandings))
  }

  private finishRace(): void {
    this.clearTimers()
    this.runSeq += 1
    this.active = false
    this.playerPendingNext.clear()

    const summary = this.getSummary()
    this.lastSummary = summary
    this.opts.onFinish(summary)
  }

  private clearTimers(): void {
    for (const timeout of this.playerTimeouts.values()) {
      clearTimeout(timeout)
    }

    this.playerTimeouts.clear()
  }
}

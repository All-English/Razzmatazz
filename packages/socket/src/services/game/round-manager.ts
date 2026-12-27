// oxlint-disable typescript/no-unnecessary-condition
import {
  EVENTS,
  MEDIA_TYPES,
  NO_TIME_LIMIT,
  PRACTICE_MODE_TIME,
} from "@razzia/common/constants"
import type {
  Answer,
  AnswerSubmission,
  GameMode,
  GameResult,
  MinigamePlayer,
  MinigameSessionOptions,
  Player,
  Question,
  QuestionResult,
  QuizPlayerStat,
  Quizz,
  PracticeProgress,
  PracticeRoundResult,
  PracticePlayerRoundResult,
  SessionAward,
  SessionTimerState,
} from "@razzia/common/types/game"
import {
  countChoiceResponses,
  evaluateQuestionAnswer,
  formatChoiceAnswerSummary,
  getQuestionType,
  isSentenceQuestion,
} from "@razzia/common/utils/questions"
import type {
  Server,
  Socket,
  SprintProgressData,
} from "@razzia/common/types/game/socket"
import {
  type Status,
  STATUS,
  type StatusDataMap,
} from "@razzia/common/types/game/status"
import type { MinigameAction } from "@razzia/minigames/sdk"
import { CooldownTimer } from "@razzia/socket/services/game/cooldown-timer"
import {
  MinigameManager,
  type MinigameRoundCompleteInfo,
} from "@razzia/socket/services/game/minigame-manager"
import { PlayerManager } from "@razzia/socket/services/game/player-manager"
import {
  buildActiveQuestionPayload,
  SprintManager,
  type SprintSubmission,
} from "@razzia/socket/services/game/sprint-manager"
import { orderToPoint, timeToPoint } from "@razzia/socket/utils/game"
import sleep from "@razzia/socket/utils/sleep"
import { throttle } from "@razzia/socket/utils/throttle"
import { nanoid } from "nanoid"

type BroadcastFn = <T extends Status>(
  _status: T,
  _data: StatusDataMap[T],
) => void
type SendFn = <T extends Status>(
  _target: string,
  _status: T,
  _data: StatusDataMap[T],
) => void

export interface RoundManagerOptions {
  quizz: Quizz
  players: PlayerManager
  cooldown: CooldownTimer
  io: Server
  gameId: string
  getManagerId: () => string
  broadcast: BroadcastFn
  send: SendFn
  onNewQuestion: () => void
  onGameFinished: (_result: GameResult) => void
  onSavePracticeResults?: (_extras?: {
    awards?: SessionAward[]
    quizStats?: QuizPlayerStat[]
  }) => void
}

export type MinigamePhase = "none" | "sprint" | "intro" | "active" | "summary"

type QuestionPhase =
  "idle" | "showing" | "answering" | "results" | "leaderboard"

const MINIGAME_INTRO_SEC = 3

const buildPracticeOrder = (count: number, shuffle: boolean): number[] => {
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

  return indices
}

const toMinigamePlayer = (player: Player): MinigamePlayer => ({
  id: player.id,
  clientId: player.clientId,
  username: player.username,
  connected: player.connected,
  ...(player.avatar ? { avatar: player.avatar } : {}),
  ...(player.accessory ? { accessory: player.accessory } : {}),
})

export interface RoundStartOptions {
  shuffle?: boolean
  startIndex?: number
  endIndex?: number
  easyMode?: boolean
  timeLimitSec?: number
  minigame?: MinigameSessionOptions
}

export class RoundManager {
  private readonly opts: RoundManagerOptions
  private readonly minigameManager: MinigameManager
  private readonly sprintManager: SprintManager
  private started = false
  private mode: GameMode = "practice"
  private easyMode = false
  private currentQuestion = 0
  private questionPhase: QuestionPhase = "idle"
  private playersAnswers: Answer[] = []
  private answeredIds = new Set<string>()
  private readonly broadcastAnswerCount = throttle(() => {
    this.opts.io
      .to(this.opts.gameId)
      .emit(EVENTS.GAME.PLAYER_ANSWER, this.playersAnswers.length)
  })
  private startTime = 0
  private leaderboard: Player[] = []
  private tempOldLeaderboard: Player[] | null = null
  private questionsHistory: QuestionResult[] = []
  private quizStats = new Map<string, QuizPlayerStat>()

  // Minigame & sprint state
  private minigameOptions: MinigameSessionOptions | null = null
  private activePracticeMinigameId: string | null = null
  private questionsSinceLastMinigame = 0
  private minigamePhase: MinigamePhase = "none"
  private usedMinigameMode = false
  private phaseSeq = 0
  private minigameIntroTimeout: ReturnType<typeof setTimeout> | null = null
  private lastMinigameIntro:
    StatusDataMap[typeof STATUS.MINIGAME_INTRO] | null = null
  private lastMinigameSummary:
    StatusDataMap[typeof STATUS.MINIGAME_SUMMARY] | null = null
  private minigameActiveInfo: {
    minigameId: string
    name: string
    roundNumber: number
  } | null = null
  private lastSprintProgress: SprintProgressData | null = null

  // Practice mode state
  private shuffleQuestions = false
  private practiceOrders = new Map<string, number[]>()
  // Username -> completed count
  private practiceProgress = new Map<string, number>()
  // Username -> start timestamp
  private practiceStartTimes = new Map<string, number>()
  // Username -> current question error count
  private practiceErrors = new Map<string, number>()
  // Username -> history
  private practiceHistory = new Map<
    string,
    Array<{ round: number; score: number; time: number }>
  >()
  private practiceTimeouts = new Set<ReturnType<typeof setTimeout>>()

  // Session soft timer state (projector-only)
  private sessionTimerTotalSec: number | null = null
  private sessionEndsAt: number | null = null
  private sessionTimeExpired = false
  private sessionTimerTimeout: ReturnType<typeof setTimeout> | null = null

  private originalQuizz: Quizz

  constructor(opts: RoundManagerOptions) {
    this.opts = opts
    this.originalQuizz = JSON.parse(JSON.stringify(opts.quizz)) as Quizz

    this.minigameManager = new MinigameManager({
      emitPacketToAll: (packet) => {
        this.opts.io.to(this.opts.gameId).emit(EVENTS.MINIGAME.EVENT, packet)
      },
      emitPacketToHost: (packet) => {
        this.opts.io
          .to(this.opts.getManagerId())
          .emit(EVENTS.MINIGAME.EVENT, packet)
      },
      emitPacketToPlayer: (playerId, packet) => {
        this.opts.io.to(playerId).emit(EVENTS.MINIGAME.EVENT, packet)
      },
      getPlayers: () => this.opts.players.getAll().map(toMinigamePlayer),
      onRoundComplete: (info) => this.handleMinigameRoundComplete(info),
      onError: (message) => {
        this.opts.io
          .to(this.opts.getManagerId())
          .emit(EVENTS.MANAGER.ERROR_MESSAGE, message)
      },
    })

    this.sprintManager = new SprintManager({
      getQuestions: () => this.opts.quizz.questions,
      getPlayers: () => this.opts.players.getAll(),
      getPlayerById: (socketId) => this.opts.players.findById(socketId),
      sendStatus: (target, status, data) =>
        this.opts.send(target, status, data),
      emitProgress: (data) => {
        this.lastSprintProgress = data
        this.opts.send(this.opts.getManagerId(), STATUS.SPRINT_PROGRESS, data)
        this.opts.io.to(this.opts.gameId).emit(EVENTS.SPRINT.PROGRESS, data)
      },
      emitWrong: (socketId) => {
        this.opts.io.to(socketId).emit(EVENTS.GAME.PRACTICE_WRONG)
      },
      emitUpdateQuestion: (socketId, data) => {
        this.opts.io.to(socketId).emit(EVENTS.GAME.UPDATE_QUESTION, data)
      },
      onQuizAttempt: ({ player, correct, points }) => {
        this.recordQuizStat(player, correct, points)
      },
      onSprintUnlocked: () => {
        this.handleSprintUnlocked()
      },
      shouldRetryAfterFailure: () => !this.sessionTimeExpired,
      onSprintEndedAfterFailure: () => {
        if (this.started) {
          this.finishGame()
        }
      },
    })
  }

  updateQuizz(quizz: Quizz): void {
    this.originalQuizz = JSON.parse(JSON.stringify(quizz)) as Quizz
    this.opts.quizz = quizz
  }

  isStarted(): boolean {
    return this.started
  }

  getMode(): GameMode {
    return this.mode
  }

  getEasyMode(): boolean {
    return this.easyMode
  }

  getReconnectInfo(username?: string) {
    if (this.mode === "practice" && username) {
      return {
        current: (this.practiceProgress.get(username) ?? 0) + 1,
        total: this.opts.quizz.questions.length,
      }
    }

    return {
      current: this.currentQuestion + 1,
      total: this.opts.quizz.questions.length,
    }
  }

  getMinigamePhase(): MinigamePhase {
    return this.minigamePhase
  }

  getLastSprintProgress(): SprintProgressData | null {
    return this.lastSprintProgress
  }

  getSessionTimerState(): SessionTimerState | null {
    if (this.sessionTimerTotalSec === null || this.sessionEndsAt === null) {
      return null
    }

    return {
      totalSec: this.sessionTimerTotalSec,
      remainingMs: this.sessionTimeExpired
        ? 0
        : Math.max(0, this.sessionEndsAt - Date.now()),
      expired: this.sessionTimeExpired,
    }
  }

  isMinigameActiveOrPractice(): boolean {
    return this.minigameManager.isActive()
  }

  getActivePracticeMinigameId(): string | null {
    return this.activePracticeMinigameId
  }

  getHostReconnectStatus(): {
    name: Status
    data: StatusDataMap[Status]
  } | null {
    if (this.minigamePhase === "sprint") {
      return {
        name: STATUS.SPRINT_PROGRESS,
        data: this.lastSprintProgress ?? this.sprintManager.getProgress(),
      }
    }

    if (this.minigamePhase === "intro" && this.lastMinigameIntro) {
      return {
        name: STATUS.MINIGAME_INTRO,
        data: this.lastMinigameIntro,
      }
    }

    if (this.minigamePhase === "active" && this.minigameActiveInfo) {
      return {
        name: STATUS.MINIGAME_ACTIVE,
        data: {
          ...this.minigameActiveInfo,
          players: this.minigameManager.getCurrentPlayers(),
        },
      }
    }

    if (this.minigamePhase === "summary" && this.lastMinigameSummary) {
      return {
        name: STATUS.MINIGAME_SUMMARY,
        data: this.lastMinigameSummary,
      }
    }

    return null
  }

  getPlayerReconnectInfo(player: Player): {
    status: { name: Status; data: StatusDataMap[Status] }
    currentQuestion: { current: number; total: number }
  } | null {
    if (this.minigamePhase === "sprint") {
      return this.sprintManager.getQuestionStatusForPlayer(player)
    }

    if (this.minigamePhase === "intro" && this.lastMinigameIntro) {
      return {
        status: { name: STATUS.MINIGAME_INTRO, data: this.lastMinigameIntro },
        currentQuestion: this.getReconnectInfo(player.username),
      }
    }

    if (this.minigamePhase === "active" && this.minigameActiveInfo) {
      return {
        status: {
          name: STATUS.MINIGAME_ACTIVE,
          data: {
            ...this.minigameActiveInfo,
            players: this.minigameManager.getCurrentPlayers(),
          },
        },
        currentQuestion: this.getReconnectInfo(player.username),
      }
    }

    if (this.minigamePhase === "summary" && this.lastMinigameSummary) {
      return {
        status: {
          name: STATUS.MINIGAME_SUMMARY,
          data: this.lastMinigameSummary,
        },
        currentQuestion: this.getReconnectInfo(player.username),
      }
    }

    return null
  }

  handleMinigamePlayerAction(clientId: string, action: MinigameAction): void {
    this.minigameManager.handlePlayerAction(clientId, action)
  }

  handleMinigameHostAction(action: MinigameAction): void {
    this.minigameManager.handleHostAction(action)
  }

  handlePlayerReconnect(player: Player): void {
    this.minigameManager.handlePlayerReconnect(toMinigamePlayer(player))
  }

  handleHostReconnect(): void {
    this.minigameManager.handleHostReconnect()
  }

  handlePlayerLeave(player: Player): void {
    this.minigameManager.handlePlayerLeave(toMinigamePlayer(player))
  }

  skipMinigame(socket: Socket): void {
    if (socket.id !== this.opts.getManagerId()) {
      return
    }

    if (this.minigamePhase === "intro") {
      this.clearMinigameIntroTimeout()
      this.phaseSeq += 1
      this.advanceAfterMinigame()

      return
    }

    if (this.minigamePhase === "active") {
      this.minigameManager.skipRound()
      this.advanceAfterMinigame()

      return
    }

    if (this.minigamePhase === "summary") {
      this.advanceAfterMinigame()
    }
  }

  continueAfterMinigame(socket: Socket): void {
    if (socket.id !== this.opts.getManagerId()) {
      return
    }

    if (this.minigamePhase !== "summary") {
      return
    }

    this.advanceAfterMinigame()
  }

  launchMinigameNow(socket: Socket, minigameId?: string): void {
    if (
      !this.started ||
      this.mode !== "versus" ||
      socket.id !== this.opts.getManagerId()
    ) {
      return
    }

    if (this.minigamePhase !== "none" && this.minigamePhase !== "summary") {
      return
    }

    this.opts.cooldown.abort()
    this.questionPhase = "idle"
    this.questionsSinceLastMinigame = 0
    this.usedMinigameMode = true

    const fallbackSelection =
      this.minigameOptions?.selection &&
      this.minigameOptions.selection !== "none"
        ? this.minigameOptions.selection
        : "random"

    this.launchMinigame(minigameId ?? fallbackSelection)
  }

  sprintSubmit(socket: Socket, submission: SprintSubmission): void {
    if (!this.started || this.minigamePhase !== "sprint") {
      return
    }

    this.sprintManager.submit(socket.id, submission)
  }

  sprintSkipToMinigame(socket: Socket): void {
    if (
      !this.started ||
      this.minigamePhase !== "sprint" ||
      socket.id !== this.opts.getManagerId()
    ) {
      return
    }

    this.sprintManager.skipToMinigame()
  }

  updatePlayerId(oldId: string, newId: string): void {
    if (oldId === newId) {
      return
    }

    for (const answer of this.playersAnswers) {
      if (answer.playerId === oldId) {
        answer.playerId = newId
      }
    }

    if (this.answeredIds.delete(oldId)) {
      this.answeredIds.add(newId)
    }
  }

  reset(): void {
    this.broadcastAnswerCount.cancel()
    this.started = false
    this.mode = "practice"
    this.easyMode = false
    this.currentQuestion = 0
    this.questionPhase = "idle"
    this.playersAnswers = []
    this.answeredIds.clear()
    this.startTime = 0
    this.leaderboard = []
    this.tempOldLeaderboard = null
    this.questionsHistory = []
    this.quizStats.clear()

    this.clearMinigameIntroTimeout()
    this.clearSessionTimer()
    this.phaseSeq += 1
    this.sprintManager.reset()
    this.minigameManager.resetSession()
    this.minigameOptions = null
    this.activePracticeMinigameId = null
    this.questionsSinceLastMinigame = 0
    this.minigamePhase = "none"
    this.usedMinigameMode = false
    this.lastMinigameIntro = null
    this.lastMinigameSummary = null
    this.minigameActiveInfo = null
    this.lastSprintProgress = null

    this.shuffleQuestions = false
    this.practiceOrders.clear()
    this.practiceProgress.clear()
    this.practiceStartTimes.clear()
    this.practiceErrors.clear()
    this.practiceHistory.clear()

    for (const timeout of this.practiceTimeouts) {
      clearTimeout(timeout)
    }
    this.practiceTimeouts.clear()
  }

  async start(
    socket: Socket,
    mode: GameMode = "practice",
    options?: RoundStartOptions,
  ): Promise<void> {
    if (this.opts.getManagerId() !== socket.id) {
      return
    }

    if (this.started) {
      return
    }

    if (this.opts.players.count() === 0) {
      socket.emit(EVENTS.GAME.ERROR_MESSAGE, "errors:game.noPlayersConnected")

      return
    }

    // Reset/Prepare quizz for this round from originalQuizz
    const quizzCopy = JSON.parse(JSON.stringify(this.originalQuizz)) as Quizz
    let { questions } = quizzCopy
    const isPerPlayerMode =
      mode === "practice" ||
      (options?.minigame?.trigger === "class-sprint" &&
        options.minigame.selection !== "none")

    this.shuffleQuestions = Boolean(options?.shuffle)

    if (options) {
      const { startIndex, endIndex } = options

      if (typeof startIndex === "number" || typeof endIndex === "number") {
        const total = questions.length
        const start =
          typeof startIndex === "number"
            ? Math.max(0, Math.min(startIndex, total - 1))
            : 0
        const end =
          typeof endIndex === "number"
            ? Math.max(start, Math.min(endIndex, total - 1))
            : total - 1
        questions = questions.slice(start, end + 1)
      }

      if (this.shuffleQuestions && !isPerPlayerMode) {
        // Durstenfeld shuffle for room-wide synchronized Versus rounds
        for (let i = questions.length - 1; i > 0; i -= 1) {
          const j = Math.floor(Math.random() * (i + 1))
          const temp = questions[i]
          questions[i] = questions[j]
          questions[j] = temp
        }
      }
    }

    quizzCopy.questions = questions
    this.opts.quizz = quizzCopy

    this.started = true
    this.mode = mode
    this.easyMode = options?.easyMode ?? false
    this.minigameOptions = options?.minigame ?? null

    if (
      mode === "versus" &&
      this.minigameOptions &&
      this.minigameOptions.selection !== "none" &&
      this.minigameOptions.selection !== "random"
    ) {
      this.minigameManager.setGameSettings(
        this.minigameOptions.selection,
        this.minigameOptions.gameSettings,
      )
    } else if (
      mode === "practice" &&
      this.minigameOptions?.practiceMinigameId
    ) {
      this.minigameManager.setGameSettings(
        this.minigameOptions.practiceMinigameId,
        this.minigameOptions.gameSettings,
      )
    }

    this.usedMinigameMode =
      mode === "versus" &&
      Boolean(options?.minigame && options.minigame.selection !== "none")
    this.questionsSinceLastMinigame = 0

    this.opts.broadcast(STATUS.SHOW_START, {
      time: 3,
      subject: this.opts.quizz.subject,
    })

    await sleep(3)

    if (!this.started) {
      return
    }

    this.startSessionTimer(options?.timeLimitSec)

    if (mode === "practice") {
      this.startPracticeMode()
    } else if (
      this.minigameOptions?.trigger === "class-sprint" &&
      this.minigameOptions.selection !== "none"
    ) {
      this.startClassSprint()
    } else {
      this.opts.io.to(this.opts.gameId).emit(EVENTS.GAME.START_COOLDOWN)
      await this.opts.cooldown.start(3)

      if (!this.started || this.minigamePhase !== "none") {
        return
      }

      void this.newQuestion()
    }
  }

  // ── Competitive Mode ──────────────────────────────────────────────────────

  async newQuestion(): Promise<void> {
    if (!this.started) {
      return
    }

    const question = this.opts.quizz.questions[this.currentQuestion]

    if (!question) {
      return
    }

    this.playersAnswers = []
    this.answeredIds.clear()
    this.questionPhase = "showing"

    this.opts.onNewQuestion()

    this.opts.io.to(this.opts.gameId).emit(EVENTS.GAME.UPDATE_QUESTION, {
      current: this.currentQuestion + 1,
      total: this.opts.quizz.questions.length,
    })

    const imageMedia =
      question.media?.type === MEDIA_TYPES.IMAGE ? question.media : undefined

    this.opts.broadcast(STATUS.SHOW_QUESTION, {
      questionType: getQuestionType(question),
      prompt: question.prompt,
      ...(isSentenceQuestion(question)
        ? { scrambledChunks: question.scrambledChunks }
        : {}),
      media: imageMedia,
      cooldown: question.cooldown,
    })

    await sleep(question.cooldown)

    if (!this.started || this.minigamePhase !== "none") {
      this.questionPhase = "idle"

      return
    }

    this.startTime = Date.now()
    this.questionPhase = "answering"

    this.opts.broadcast(
      STATUS.BUILD_SENTENCE,
      buildActiveQuestionPayload(question, {
        time: question.time,
        totalPlayer: this.opts.players.connectedCount(),
        questionIndex: this.currentQuestion,
        easyMode: this.easyMode,
      }),
    )

    await this.opts.cooldown.start(question.time)

    if (!this.started || this.minigamePhase !== "none") {
      this.questionPhase = "idle"

      return
    }

    this.showResults(question)
  }

  private showResults(question: Question): void {
    this.questionPhase = "results"
    this.broadcastAnswerCount.cancel()
    const currentPlayers = this.opts.players.getAll()

    const oldLeaderboard = (() => {
      if (this.leaderboard.length === 0) {
        return currentPlayers.map((p) => ({ ...p }))
      }

      return this.leaderboard.map((p) => ({ ...p }))
    })()

    let correctCount = 0
    const totalCount = this.playersAnswers.length
    const questionType = getQuestionType(question)
    const isSentence = isSentenceQuestion(question)

    const playerResults = currentPlayers.map((player) => {
      const playerAnswer = this.playersAnswers.find(
        (a) => a.playerId === player.id,
      )

      const evaluation = playerAnswer
        ? evaluateQuestionAnswer(question, playerAnswer)
        : { correct: false, scoreMultiplier: 0 }
      const isCorrect = evaluation.correct

      if (isCorrect) {
        correctCount += 1
      }

      const points =
        playerAnswer && isCorrect
          ? Math.round(playerAnswer.points * evaluation.scoreMultiplier)
          : 0

      if (isCorrect) {
        this.recordQuizStat(player, true, points)
      } else if (playerAnswer) {
        this.recordQuizStat(player, false, 0)
      }

      player.points += points
      player.streak = isCorrect ? player.streak + 1 : 0

      return {
        ...player,
        lastCorrect: isCorrect,
        lastPoints: points,
        lastChunks: playerAnswer?.submittedChunks ?? [],
        lastAnswerIds: playerAnswer?.answerIds ?? [],
        lastSubmittedSentence: playerAnswer?.submittedSentence ?? null,
        rawAnswerIds: playerAnswer?.answerIds ?? null,
      }
    })

    const sortedPlayers = [...playerResults].sort((a, b) => b.points - a.points)

    this.opts.players.replace(sortedPlayers)

    sortedPlayers.forEach((player, index) => {
      const rank = index + 1
      const aheadPlayer = sortedPlayers[index - 1]

      this.opts.send(player.id, STATUS.SHOW_RESULT, {
        questionType,
        correct: player.lastCorrect,
        message: player.lastCorrect ? "game:correct" : "game:wrong",
        points: player.lastPoints,
        myPoints: player.points,
        rank,
        aheadOfMe: aheadPlayer ? aheadPlayer.username : null,
        ...(isSentence
          ? {
              submittedChunks: player.lastChunks,
              correctChunks: question.correctChunks,
            }
          : {
              answers: question.answers,
              submittedAnswerIds: player.lastAnswerIds,
              correctAnswerIds: question.solutions,
            }),
      })
    })

    this.opts.send(this.opts.getManagerId(), STATUS.SHOW_RESPONSES, {
      questionType,
      prompt: question.prompt,
      media: question.media,
      correctCount,
      totalCount,
      ...(isSentence
        ? {
            correctSentence: question.correctSentence,
            scrambledChunks: question.scrambledChunks,
          }
        : {
            answers: question.answers,
            solutions: question.solutions,
            responses: countChoiceResponses(this.playersAnswers),
          }),
    })

    this.questionsHistory.push({
      ...question,
      playerAnswers: playerResults.map((pr) => ({
        playerName: pr.username,
        submittedSentence: isSentence
          ? pr.lastSubmittedSentence
          : formatChoiceAnswerSummary(question.answers, pr.rawAnswerIds),
        answerIds: isSentence ? undefined : pr.rawAnswerIds,
        correct: pr.lastCorrect,
        points: pr.lastPoints,
      })),
    })

    this.leaderboard = sortedPlayers
    this.tempOldLeaderboard = oldLeaderboard
    this.playersAnswers = []
    this.answeredIds.clear()
    this.questionsSinceLastMinigame += 1
  }

  removePlayerAnswer(socketId: string): void {
    const prevLength = this.playersAnswers.length
    this.playersAnswers = this.playersAnswers.filter(
      (answer) => answer.playerId !== socketId,
    )
    this.answeredIds.delete(socketId)

    if (this.playersAnswers.length !== prevLength) {
      this.broadcastAnswerCount()
    }
  }

  checkAllAnswered(): void {
    if (
      !this.started ||
      this.mode !== "versus" ||
      this.minigamePhase !== "none" ||
      this.questionPhase !== "answering"
    ) {
      return
    }

    const connectedPlayers = this.opts.players
      .getAll()
      .filter((player) => player.connected)

    if (connectedPlayers.length === 0) {
      return
    }

    const connectedAnsweredCount = connectedPlayers.filter((player) =>
      this.answeredIds.has(player.id),
    ).length

    if (connectedAnsweredCount >= connectedPlayers.length) {
      this.opts.cooldown.abort()
    }
  }

  submitAnswer(socket: Socket, submission: AnswerSubmission): void {
    if (
      !this.started ||
      this.mode !== "versus" ||
      this.minigamePhase !== "none" ||
      this.questionPhase !== "answering"
    ) {
      return
    }

    const player = this.opts.players.findById(socket.id)
    const question = this.opts.quizz.questions[this.currentQuestion]

    if (!player || !question) {
      return
    }

    if (this.answeredIds.has(socket.id)) {
      return
    }

    if (this.easyMode && isSentenceQuestion(question)) {
      const evaluation = evaluateQuestionAnswer(question, submission)

      if (!evaluation.correct) {
        this.recordQuizStat(player, false, 0)
        socket.emit(EVENTS.GAME.PRACTICE_WRONG)

        return
      }
    }

    const points = (() => {
      if (question.time === NO_TIME_LIMIT) {
        return orderToPoint(
          this.playersAnswers.length,
          this.opts.players.count(),
        )
      }

      return timeToPoint(this.startTime, question.time)
    })()

    this.playersAnswers.push({
      playerId: player.id,
      ...(submission.submittedSentence !== undefined
        ? { submittedSentence: submission.submittedSentence }
        : {}),
      ...(submission.submittedChunks !== undefined
        ? { submittedChunks: [...submission.submittedChunks] }
        : {}),
      ...(submission.answerIds !== undefined
        ? { answerIds: [...submission.answerIds] }
        : {}),
      points,
    })
    this.answeredIds.add(player.id)

    this.opts.send(socket.id, STATUS.WAIT, {
      text: "game:waitingForAnswers",
    })

    this.broadcastAnswerCount()
    this.opts.players.broadcastCount()

    this.checkAllAnswered()
  }

  submitSentence(
    socket: Socket,
    submittedSentence: string,
    submittedChunks: string[],
  ): void {
    this.submitAnswer(socket, { submittedSentence, submittedChunks })
  }

  nextQuestion(socket: Socket): void {
    if (!this.started) {
      return
    }

    if (socket.id !== this.opts.getManagerId()) {
      return
    }

    if (this.minigamePhase !== "none") {
      return
    }

    if (
      this.isMinigameDueAfterQuestion() &&
      this.opts.quizz.questions[this.currentQuestion + 1]
    ) {
      this.questionsSinceLastMinigame = 0
      this.launchMinigame(this.minigameOptions?.selection ?? "random")

      return
    }

    if (this.sessionTimeExpired) {
      this.finishGame()

      return
    }

    if (!this.opts.quizz.questions[this.currentQuestion + 1]) {
      return
    }

    this.currentQuestion += 1
    void this.newQuestion()
  }

  abortQuestion(socket: Socket): void {
    if (!this.started) {
      return
    }

    if (socket.id !== this.opts.getManagerId()) {
      return
    }

    this.opts.cooldown.abort()
  }

  showLeaderboard(): void {
    if (!this.started || this.mode !== "versus") {
      return
    }

    const isLastRound =
      this.currentQuestion + 1 === this.opts.quizz.questions.length
    const shouldEndForTimer =
      this.sessionTimeExpired && !this.isMinigameDueAfterQuestion()

    if (isLastRound || shouldEndForTimer) {
      this.finishGame()

      return
    }

    this.questionPhase = "leaderboard"

    const oldLeaderboard = this.tempOldLeaderboard ?? this.leaderboard

    this.opts.send(this.opts.getManagerId(), STATUS.SHOW_LEADERBOARD, {
      oldLeaderboard: oldLeaderboard.slice(0, 5),
      leaderboard: this.leaderboard.slice(0, 5),
    })

    this.tempOldLeaderboard = null
  }

  // ── Practice Mode ──────────────────────────────────────────────────────────

  private getOrCreatePracticeOrder(
    username: string,
    forceFresh = false,
  ): number[] {
    const total = this.opts.quizz.questions.length
    const existing = this.practiceOrders.get(username)

    if (!forceFresh && existing?.length === total) {
      return existing
    }

    const order = buildPracticeOrder(total, this.shuffleQuestions)
    this.practiceOrders.set(username, order)

    return order
  }

  private getPracticeQuestionIndex(
    username: string,
    step: number,
  ): number | undefined {
    const order = this.getOrCreatePracticeOrder(username)

    return order[step]
  }

  private buildPracticeQuestionPayload(
    question: Question,
    totalPlayer: number,
    questionIndex: number,
  ): StatusDataMap[typeof STATUS.BUILD_SENTENCE] {
    return {
      ...buildActiveQuestionPayload(question, {
        time: PRACTICE_MODE_TIME,
        totalPlayer,
        questionIndex,
      }),
      ...(this.activePracticeMinigameId
        ? { practiceMinigameId: this.activePracticeMinigameId }
        : {}),
    }
  }

  private startPracticeMode(): void {
    this.questionPhase = "idle"
    const players = this.opts.players.getAll()
    const total = this.opts.quizz.questions.length
    const startTime = Date.now()

    // Initialize progress and per-tablet order for all players
    for (const player of players) {
      player.points = 0
      this.practiceProgress.set(player.username, 0)
      this.practiceStartTimes.set(player.username, startTime)
      this.practiceErrors.set(player.username, 0)
      this.getOrCreatePracticeOrder(player.username, true)
    }

    const emitPracticeStartState = () => {
      this.opts.io.to(this.opts.gameId).emit(EVENTS.GAME.UPDATE_QUESTION, {
        current: 1,
        total,
      })

      // Send BUILD_SENTENCE to each player using their own question order
      for (const player of players) {
        const firstIndex = this.getPracticeQuestionIndex(player.username, 0)
        const firstQuestion =
          firstIndex !== undefined
            ? this.opts.quizz.questions[firstIndex]
            : undefined

        if (firstIndex !== undefined && firstQuestion) {
          this.opts.send(
            player.id,
            STATUS.BUILD_SENTENCE,
            this.buildPracticeQuestionPayload(
              firstQuestion,
              players.length,
              firstIndex,
            ),
          )
        }
      }

      // Send practice progress to manager
      this.emitPracticeProgress()
    }

    // Start optional live practice minigame, emitting initial statuses BEFORE onPracticeStart runs
    this.activePracticeMinigameId = null
    let emittedInitialState = false

    if (this.minigameOptions?.practiceMinigameId) {
      const started = this.minigameManager.startPractice(
        this.minigameOptions.practiceMinigameId,
        (info) => {
          this.activePracticeMinigameId = info.minigameId
          emitPracticeStartState()
          emittedInitialState = true
        },
      )

      if (!started) {
        this.activePracticeMinigameId = null
        if (emittedInitialState) {
          emitPracticeStartState()
        }
      }
    }

    if (!emittedInitialState) {
      emitPracticeStartState()
    }
  }

  practiceRestart(socket: Socket): void {
    if (!this.started || this.mode !== "practice") {
      return
    }

    const player = this.opts.players.findById(socket.id)

    if (!player) {
      return
    }

    if (this.sessionTimeExpired) {
      const finishedStatus = this.getPracticeNextQuestionStatus(player.username)

      if (finishedStatus.name === STATUS.FINISHED) {
        this.opts.send(socket.id, STATUS.FINISHED, finishedStatus.data)
      } else {
        this.opts.send(socket.id, STATUS.BUILD_SENTENCE, finishedStatus.data)
      }

      return
    }

    // Increment player's round
    player.practiceRound = (player.practiceRound ?? 1) + 1
    player.points = 0

    // Reset their progress
    this.practiceProgress.set(player.username, 0)
    this.practiceStartTimes.set(player.username, Date.now())
    this.practiceErrors.set(player.username, 0)

    // Send updated player object back to the player
    this.opts.io.to(socket.id).emit(EVENTS.PLAYER.UPDATE, player)

    // Re-send the first question using a fresh per-tablet order
    const order = this.getOrCreatePracticeOrder(player.username, true)
    const [firstIndex] = order
    const firstQuestion =
      firstIndex !== undefined
        ? this.opts.quizz.questions[firstIndex]
        : undefined

    if (firstIndex !== undefined && firstQuestion) {
      this.opts.io.to(socket.id).emit(EVENTS.GAME.UPDATE_QUESTION, {
        current: 1,
        total: this.opts.quizz.questions.length,
      })

      this.opts.send(
        socket.id,
        STATUS.BUILD_SENTENCE,
        this.buildPracticeQuestionPayload(
          firstQuestion,
          this.opts.players.count(),
          firstIndex,
        ),
      )
    }

    this.emitPracticeProgress()
  }

  private recordPracticeRound(player: Player): number | undefined {
    const startTime = this.practiceStartTimes.get(player.username)
    const practiceTime = startTime
      ? Math.max(0, Math.round((Date.now() - startTime) / 1000))
      : undefined

    const roundNum = player.practiceRound ?? 1
    let history = this.practiceHistory.get(player.username)

    if (!history) {
      history = []
      this.practiceHistory.set(player.username, history)
    }

    const existing = history.find((h) => h.round === roundNum)

    if (existing) {
      return existing.time
    }

    history.push({
      round: roundNum,
      score: player.points,
      time: practiceTime ?? 0,
    })

    return practiceTime
  }

  private schedulePracticeNextQuestion(
    player: Player,
    newCompleted: number,
  ): void {
    const timeout = setTimeout(() => {
      this.practiceTimeouts.delete(timeout)

      if (!this.started || this.mode !== "practice") {
        return
      }

      const nextQuestionIndex = this.getPracticeQuestionIndex(
        player.username,
        newCompleted,
      )
      const nextQuestion =
        nextQuestionIndex !== undefined
          ? this.opts.quizz.questions[nextQuestionIndex]
          : undefined

      if (nextQuestionIndex !== undefined && nextQuestion) {
        this.opts.io.to(player.id).emit(EVENTS.GAME.UPDATE_QUESTION, {
          current: newCompleted + 1,
          total: this.opts.quizz.questions.length,
        })

        this.opts.send(
          player.id,
          STATUS.BUILD_SENTENCE,
          this.buildPracticeQuestionPayload(
            nextQuestion,
            this.opts.players.count(),
            nextQuestionIndex,
          ),
        )
      } else {
        // Player finished all questions
        const practiceTime = this.recordPracticeRound(player)

        this.opts.send(player.id, STATUS.FINISHED, {
          subject: this.opts.quizz.subject,
          top: [],
          rank: 0,
          practiceTime,
          ...(this.sessionTimeExpired ? { practiceSessionEnded: true } : {}),
          ...(this.activePracticeMinigameId
            ? { practiceMinigameId: this.activePracticeMinigameId }
            : {}),
        })
      }

      this.emitPracticeProgress()
    }, 2500)
    this.practiceTimeouts.add(timeout)
  }

  practiceSubmit(
    socket: Socket,
    submission: { questionIndex: number } & AnswerSubmission,
  ): void {
    if (!this.started || this.mode !== "practice") {
      return
    }

    const player = this.opts.players.findById(socket.id)

    if (!player) {
      return
    }

    const { questionIndex } = submission
    const question = this.opts.quizz.questions[questionIndex]

    if (!question) {
      return
    }

    const evaluation = evaluateQuestionAnswer(question, submission)
    const isCorrect = evaluation.correct
    const isSentence = isSentenceQuestion(question)
    const currentCompleted = this.practiceProgress.get(player.username) ?? 0
    const expectedQuestionIndex = this.getPracticeQuestionIndex(
      player.username,
      currentCompleted,
    )

    // Ignore stale submissions for already-answered choice questions (prevents double-tap skip)
    if (!isSentence && questionIndex !== expectedQuestionIndex) {
      return
    }

    const advances =
      !isSentence || (isCorrect && questionIndex === expectedQuestionIndex)
    const nextCompleted = advances ? currentCompleted + 1 : currentCompleted
    const totalQuestions = this.opts.quizz.questions.length
    const practiceRound = player.practiceRound ?? 1
    const roundCompleted = advances && nextCompleted >= totalQuestions

    if (
      this.minigameManager.getMode() === "practice" &&
      ((isCorrect && questionIndex === expectedQuestionIndex) || !isCorrect)
    ) {
      this.minigameManager.handlePracticeAnswer({
        player: toMinigamePlayer(player),
        correct: isCorrect,
        questionIndex,
        timestamp: Date.now(),
        completedCount: nextCompleted,
        totalQuestions,
        practiceRound,
        roundCompleted,
      })
    }

    if (!isSentence) {
      // Choice questions never allow retry in Practice mode: record result and advance
      const newCompleted = currentCompleted + 1
      this.practiceProgress.set(player.username, newCompleted)

      const points = isCorrect
        ? Math.round(1000 * evaluation.scoreMultiplier)
        : 0
      player.points += points
      this.recordQuizStat(player, isCorrect, points)
      this.practiceErrors.set(player.username, 0)

      if (newCompleted >= totalQuestions) {
        this.recordPracticeRound(player)
      }

      this.opts.send(socket.id, STATUS.SHOW_RESULT, {
        questionType: getQuestionType(question),
        correct: isCorrect,
        message: isCorrect ? "game:correct" : "game:wrong",
        points,
        myPoints: player.points,
        rank: 0,
        aheadOfMe: null,
        answers: question.answers,
        submittedAnswerIds: submission.answerIds ?? [],
        correctAnswerIds: question.solutions,
      })

      this.emitPracticeProgress()
      this.schedulePracticeNextQuestion(player, newCompleted)

      return
    }

    // Sentence questions: advance only if correct and this is their current question
    if (isCorrect && questionIndex === expectedQuestionIndex) {
      const newCompleted = currentCompleted + 1
      this.practiceProgress.set(player.username, newCompleted)

      const errors = this.practiceErrors.get(player.username) ?? 0
      const points = Math.max(200, 1000 - errors * 200)
      player.points += points
      this.recordQuizStat(player, true, points)
      this.practiceErrors.set(player.username, 0)

      if (newCompleted >= totalQuestions) {
        this.recordPracticeRound(player)
      }

      // Send result feedback
      this.opts.send(socket.id, STATUS.SHOW_RESULT, {
        questionType: getQuestionType(question),
        correct: true,
        message: "game:correct",
        points,
        myPoints: player.points,
        rank: 0,
        aheadOfMe: null,
        submittedChunks: submission.submittedChunks ?? [],
        correctChunks: question.correctChunks,
      })

      this.emitPracticeProgress()
      this.schedulePracticeNextQuestion(player, newCompleted)
    } else if (!isCorrect) {
      const errors = this.practiceErrors.get(player.username) ?? 0
      this.practiceErrors.set(player.username, errors + 1)
      this.recordQuizStat(player, false, 0)
      // Emit a lightweight signal — no state transition, player stays on BUILD_SENTENCE to retry
      this.opts.io.to(socket.id).emit(EVENTS.GAME.PRACTICE_WRONG)
    }
  }

  playerJoinedMidGame(
    socket: Socket,
    lastBroadcastStatus: { name: Status; data: StatusDataMap[Status] } | null,
  ): void {
    if (!this.started) {
      return
    }

    if (this.mode === "practice") {
      const player = this.opts.players.findById(socket.id)

      if (!player) {
        return
      }

      player.points = 0
      this.practiceProgress.set(player.username, 0)
      this.practiceStartTimes.set(player.username, Date.now())
      this.practiceErrors.set(player.username, 0)

      if (this.minigameManager.getMode() === "practice") {
        this.minigameManager.handlePlayerJoin(toMinigamePlayer(player))
      }

      const order = this.getOrCreatePracticeOrder(player.username, true)
      const [firstIndex] = order
      const firstQuestion =
        firstIndex !== undefined
          ? this.opts.quizz.questions[firstIndex]
          : undefined

      if (firstIndex !== undefined && firstQuestion) {
        this.opts.io.to(socket.id).emit(EVENTS.GAME.UPDATE_QUESTION, {
          current: 1,
          total: this.opts.quizz.questions.length,
        })

        this.opts.send(
          socket.id,
          STATUS.BUILD_SENTENCE,
          this.buildPracticeQuestionPayload(
            firstQuestion,
            this.opts.players.count(),
            firstIndex,
          ),
        )

        this.emitPracticeProgress()
      }
    } else if (this.minigamePhase === "sprint") {
      const player = this.opts.players.findById(socket.id)

      if (player) {
        this.sprintManager.sendQuestionToPlayer(player)
      }
    } else if (this.minigamePhase === "active" && this.minigameActiveInfo) {
      const player = this.opts.players.findById(socket.id)

      if (player) {
        this.minigameManager.handlePlayerJoin(toMinigamePlayer(player))
      }

      this.opts.send(socket.id, STATUS.MINIGAME_ACTIVE, {
        ...this.minigameActiveInfo,
        players: this.minigameManager.getCurrentPlayers(),
      })
    } else {
      this.opts.io.to(socket.id).emit(EVENTS.GAME.UPDATE_QUESTION, {
        current: this.currentQuestion + 1,
        total: this.opts.quizz.questions.length,
      })

      if (lastBroadcastStatus) {
        // Broadcast the last state directly to the new player to sync them
        this.opts.send(
          socket.id,
          lastBroadcastStatus.name,
          lastBroadcastStatus.data,
        )
      }
    }
  }

  public endGameEarly(socket: Socket): void {
    if (!this.started) {
      return
    }

    if (socket.id !== this.opts.getManagerId()) {
      return
    }

    if (this.mode === "practice") {
      this.finishPracticeGame()

      return
    }

    if (this.mode !== "versus") {
      return
    }

    this.broadcastAnswerCount.cancel()
    this.finishGame()
  }

  private finishPracticeGame(): void {
    if (!this.started || this.mode !== "practice") {
      return
    }

    this.started = false
    this.questionPhase = "idle"
    this.opts.cooldown.abort()
    this.clearSessionTimer()
    this.emitSessionTimer()

    for (const timeout of this.practiceTimeouts) {
      clearTimeout(timeout)
    }
    this.practiceTimeouts.clear()

    if (this.minigameManager.getMode() === "practice") {
      this.minigameManager.stopPractice()
    }

    const players = this.opts.players.getAll()
    const playerTimes = new Map<string, number>()

    for (const player of players) {
      const completed = this.practiceProgress.get(player.username) ?? 0
      const roundNum = player.practiceRound ?? 1
      const existingRun = this.practiceHistory
        .get(player.username)
        ?.find((entry) => entry.round === roundNum)

      if (existingRun) {
        playerTimes.set(player.username, existingRun.time)
      } else if (completed >= 1) {
        const recordedTime = this.recordPracticeRound(player)
        if (recordedTime !== undefined) {
          playerTimes.set(player.username, recordedTime)
        }
      }
    }

    const finalized = this.minigameManager.finalizeSession()
    const quizChampion = this.buildQuizChampionAward()
    const awards = quizChampion
      ? [...finalized.awards, quizChampion]
      : finalized.awards
    const quizStats = Array.from(this.quizStats.values())

    this.opts.onSavePracticeResults?.({
      awards,
      quizStats,
    })

    const rankedPlayers = players
      .map((player) => {
        const history = this.practiceHistory.get(player.username) ?? []
        const bestScore = history.reduce(
          (max, run) => Math.max(max, run.score),
          player.points,
        )

        return {
          player,
          bestScore,
        }
      })
      .sort((a, b) => b.bestScore - a.bestScore)

    const top = rankedPlayers.slice(0, 3).map(({ player, bestScore }) => ({
      username: player.username,
      points: bestScore,
      ...(player.avatar ? { avatar: player.avatar } : {}),
      ...(player.accessory ? { accessory: player.accessory } : {}),
    }))

    const hasPlayerStats = Object.keys(finalized.playerStats).length > 0

    this.opts.send(this.opts.getManagerId(), STATUS.FINISHED, {
      subject: this.opts.quizz.subject,
      top,
      quizStats,
      awards,
      ...(hasPlayerStats ? { playerStats: finalized.playerStats } : {}),
      ...(this.activePracticeMinigameId
        ? { practiceMinigameId: this.activePracticeMinigameId }
        : {}),
    })

    for (const player of players) {
      const practiceTime = playerTimes.get(player.username)
      this.opts.send(player.id, STATUS.FINISHED, {
        subject: this.opts.quizz.subject,
        top,
        rank: 0,
        ...(practiceTime !== undefined ? { practiceTime } : {}),
        practiceSessionEnded: true,
        quizStats,
        awards,
        ...(hasPlayerStats ? { playerStats: finalized.playerStats } : {}),
        ...(this.activePracticeMinigameId
          ? { practiceMinigameId: this.activePracticeMinigameId }
          : {}),
      })
    }
  }

  private recordQuizStat(
    player: Player,
    correct: boolean,
    points: number,
  ): void {
    let stat = this.quizStats.get(player.clientId)

    if (!stat) {
      stat = {
        clientId: player.clientId,
        username: player.username,
        correctCount: 0,
        wrongCount: 0,
        points: 0,
      }
      this.quizStats.set(player.clientId, stat)
    }

    stat.username = player.username

    if (correct) {
      stat.correctCount += 1
      stat.points += points
    } else {
      stat.wrongCount += 1
    }
  }

  private buildQuizChampionAward(): SessionAward | null {
    let maxCorrect = 0

    for (const stat of this.quizStats.values()) {
      if (stat.correctCount > maxCorrect) {
        maxCorrect = stat.correctCount
      }
    }

    if (maxCorrect <= 0) {
      return null
    }

    const winners = Array.from(this.quizStats.values())
      .filter((stat) => stat.correctCount === maxCorrect)
      .map((stat) => {
        const livePlayer = this.opts.players.findByClientId(stat.clientId)

        return {
          playerId: livePlayer?.id ?? stat.clientId,
          clientId: stat.clientId,
          username: stat.username,
          valueLabel: `${stat.correctCount} correct`,
          ...(livePlayer?.avatar ? { avatar: livePlayer.avatar } : {}),
          ...(livePlayer?.accessory ? { accessory: livePlayer.accessory } : {}),
        }
      })

    return {
      id: "quiz:champion",
      source: "quiz",
      title: "Quiz Champion",
      subtitle: "Most correct quiz answers",
      icon: "🏆",
      winners,
    }
  }

  private finishGame(): void {
    if (!this.started) {
      return
    }

    this.started = false
    this.questionPhase = "idle"
    this.opts.cooldown.abort()
    this.clearMinigameIntroTimeout()
    this.clearSessionTimer()
    this.emitSessionTimer()
    this.phaseSeq += 1
    this.sprintManager.abort()

    if (this.minigameManager.isActive()) {
      this.minigameManager.skipRound()
    }

    this.minigamePhase = "none"
    this.lastMinigameIntro = null
    this.lastMinigameSummary = null
    this.minigameActiveInfo = null
    this.lastSprintProgress = null

    const finalLeaderboard = [...this.opts.players.getAll()].sort(
      (a, b) => b.points - a.points,
    )

    const top = finalLeaderboard
      .slice(0, 3)
      .map(({ username, points, avatar, accessory }) => ({
        username,
        points,
        ...(avatar ? { avatar } : {}),
        ...(accessory ? { accessory } : {}),
      }))
    const includeSessionAwards =
      this.usedMinigameMode || this.minigameManager.hasPlayedAny()

    if (!includeSessionAwards) {
      this.opts.onGameFinished({
        id: `${Date.now()}-${nanoid(8)}`,
        subject: this.opts.quizz.subject,
        date: new Date().toISOString(),
        players: finalLeaderboard.map((player, index) => ({
          username: player.username,
          points: player.points,
          rank: index + 1,
        })),
        questions: this.questionsHistory,
      })

      this.opts.send(this.opts.getManagerId(), STATUS.FINISHED, {
        subject: this.opts.quizz.subject,
        top,
      })

      finalLeaderboard.forEach((player, index) => {
        this.opts.send(player.id, STATUS.FINISHED, {
          subject: this.opts.quizz.subject,
          top,
          rank: index + 1,
        })
      })

      return
    }

    const finalized = this.minigameManager.finalizeSession()
    const quizChampion = this.buildQuizChampionAward()
    const awards = quizChampion
      ? [...finalized.awards, quizChampion]
      : finalized.awards
    const quizStats = Array.from(this.quizStats.values())

    this.opts.onGameFinished({
      id: `${Date.now()}-${nanoid(8)}`,
      subject: this.opts.quizz.subject,
      date: new Date().toISOString(),
      players: finalLeaderboard.map((player, index) => ({
        username: player.username,
        points: player.points,
        rank: index + 1,
      })),
      questions: this.questionsHistory,
      quizStats,
      awards,
    })

    this.opts.send(this.opts.getManagerId(), STATUS.FINISHED, {
      subject: this.opts.quizz.subject,
      top,
      quizStats,
      awards,
      playerStats: finalized.playerStats,
    })

    finalLeaderboard.forEach((player, index) => {
      this.opts.send(player.id, STATUS.FINISHED, {
        subject: this.opts.quizz.subject,
        top,
        rank: index + 1,
        quizStats,
        awards,
        playerStats: finalized.playerStats,
      })
    })
  }

  private startClassSprint(): void {
    this.questionPhase = "idle"
    this.sprintManager.configure({
      durationSec: this.minigameOptions?.sprintDurationSec,
      goal: this.minigameOptions?.sprintGoal,
      totalRounds: this.minigameOptions?.totalRounds ?? 0,
      shuffle: this.shuffleQuestions,
    })
    this.minigamePhase = "sprint"
    this.sprintManager.startNextRound()
  }

  private handleSprintUnlocked(): void {
    if (!this.started) {
      return
    }

    this.launchMinigame(this.minigameOptions?.selection ?? "random")
  }

  private launchMinigame(selection: string): void {
    const minigameId = this.minigameManager.pickNextMinigameId(selection)

    if (!minigameId) {
      this.advanceAfterMinigame()

      return
    }

    const plugin = this.minigameManager.resolvePlugin(minigameId)

    if (!plugin) {
      this.advanceAfterMinigame()

      return
    }

    this.clearMinigameIntroTimeout()
    this.questionPhase = "idle"
    this.phaseSeq += 1

    const seq = this.phaseSeq
    const roundNumber = this.minigameManager.getNextRoundNumber()
    const introData: StatusDataMap[typeof STATUS.MINIGAME_INTRO] = {
      minigameId: plugin.manifest.id,
      name: plugin.manifest.name,
      icon: plugin.manifest.icon,
      description: plugin.manifest.description,
      roundNumber,
      countdownSec: MINIGAME_INTRO_SEC,
    }

    this.minigamePhase = "intro"
    this.lastMinigameIntro = introData
    this.lastMinigameSummary = null
    this.minigameActiveInfo = null
    this.usedMinigameMode = true

    this.opts.broadcast(STATUS.MINIGAME_INTRO, introData)

    this.minigameIntroTimeout = setTimeout(() => {
      this.minigameIntroTimeout = null

      if (
        seq !== this.phaseSeq ||
        !this.started ||
        this.minigamePhase !== "intro"
      ) {
        return
      }

      const started = this.minigameManager.startRound(
        plugin.manifest.id,
        roundNumber,
        (info) => {
          this.minigamePhase = "active"
          this.lastMinigameIntro = null
          this.minigameActiveInfo = {
            minigameId: info.minigameId,
            name: info.name,
            roundNumber: info.roundNumber,
          }

          this.opts.broadcast(STATUS.MINIGAME_ACTIVE, {
            minigameId: info.minigameId,
            name: info.name,
            roundNumber: info.roundNumber,
            players: info.players,
          })
        },
      )

      if (!started) {
        this.advanceAfterMinigame()
      }
    }, MINIGAME_INTRO_SEC * 1000)
  }

  private handleMinigameRoundComplete(info: MinigameRoundCompleteInfo): void {
    if (!this.started) {
      return
    }

    const summaryData: StatusDataMap[typeof STATUS.MINIGAME_SUMMARY] = {
      minigameId: info.minigameId,
      name: info.name,
      roundNumber: info.roundNumber,
      result: info.result,
    }

    this.minigamePhase = "summary"
    this.minigameActiveInfo = null
    this.lastMinigameSummary = summaryData

    this.opts.broadcast(STATUS.MINIGAME_SUMMARY, summaryData)
  }

  private advanceAfterMinigame(): void {
    this.clearMinigameIntroTimeout()
    this.questionPhase = "idle"
    this.phaseSeq += 1
    this.minigamePhase = "none"
    this.lastMinigameIntro = null
    this.lastMinigameSummary = null
    this.minigameActiveInfo = null

    if (!this.started) {
      return
    }

    if (this.sessionTimeExpired) {
      this.finishGame()

      return
    }

    if (this.minigameOptions?.trigger === "class-sprint") {
      if (this.sprintManager.hasMoreRounds()) {
        this.minigamePhase = "sprint"
        this.sprintManager.startNextRound()
      } else {
        this.finishGame()
      }

      return
    }

    if (this.opts.quizz.questions[this.currentQuestion + 1]) {
      this.currentQuestion += 1
      void this.newQuestion()
    } else {
      this.finishGame()
    }
  }

  private clearMinigameIntroTimeout(): void {
    if (this.minigameIntroTimeout) {
      clearTimeout(this.minigameIntroTimeout)
      this.minigameIntroTimeout = null
    }
  }

  private emitSessionTimer(): void {
    this.opts.io
      .to(this.opts.getManagerId())
      .emit(EVENTS.GAME.SESSION_TIMER, this.getSessionTimerState())
  }

  private clearSessionTimer(): void {
    if (this.sessionTimerTimeout) {
      clearTimeout(this.sessionTimerTimeout)
      this.sessionTimerTimeout = null
    }

    this.sessionTimerTotalSec = null
    this.sessionEndsAt = null
    this.sessionTimeExpired = false
  }

  private startSessionTimer(timeLimitSec?: number): void {
    this.clearSessionTimer()

    if (
      typeof timeLimitSec === "number" &&
      Number.isFinite(timeLimitSec) &&
      timeLimitSec > 0
    ) {
      const totalSec = Math.floor(timeLimitSec)

      this.sessionTimerTotalSec = totalSec
      this.sessionEndsAt = Date.now() + totalSec * 1000
      this.sessionTimeExpired = false
      this.emitSessionTimer()

      this.sessionTimerTimeout = setTimeout(() => {
        this.handleSessionTimeExpired()
      }, totalSec * 1000)

      return
    }

    this.emitSessionTimer()
  }

  private handleSessionTimeExpired(): void {
    this.sessionTimerTimeout = null

    if (!this.started) {
      return
    }

    this.sessionTimeExpired = true
    this.emitSessionTimer()

    if (this.mode !== "practice") {
      return
    }

    const totalQuestions = this.opts.quizz.questions.length

    for (const player of this.opts.players.getAll()) {
      const completed = this.practiceProgress.get(player.username) ?? 0
      const roundNum = player.practiceRound ?? 1
      const finishedRun = this.practiceHistory
        .get(player.username)
        ?.find((entry) => entry.round === roundNum)

      if (completed >= totalQuestions && finishedRun) {
        this.opts.send(player.id, STATUS.FINISHED, {
          subject: this.opts.quizz.subject,
          top: [],
          rank: 0,
          practiceTime: finishedRun.time,
          practiceSessionEnded: true,
          ...(this.activePracticeMinigameId
            ? { practiceMinigameId: this.activePracticeMinigameId }
            : {}),
        })
      }
    }
  }

  private isMinigameDueAfterQuestion(): boolean {
    if (
      this.minigameOptions?.trigger !== "every-n-questions" ||
      this.minigameOptions.selection === "none"
    ) {
      return false
    }

    const everyN = this.minigameOptions.everyNQuestions ?? 2

    return this.questionsSinceLastMinigame >= everyN
  }

  public emitPracticeProgress(): void {
    const players = this.opts.players.getAll()
    const total = this.opts.quizz.questions.length

    const students: PracticeProgress[] = players.map((player) => ({
      playerId: player.id,
      username: player.username,
      completed: this.practiceProgress.get(player.username) ?? 0,
      total,
      practiceRound: player.practiceRound ?? 1,
      connected: player.connected,
    }))

    const payload = {
      students,
      subject: this.opts.quizz.subject,
      ...(this.activePracticeMinigameId
        ? { practiceMinigameId: this.activePracticeMinigameId }
        : {}),
    }

    // Send via STATUS machine so the manager enters/stays on PracticeDashboard view
    this.opts.send(this.opts.getManagerId(), STATUS.PRACTICE_PROGRESS, payload)
    // Also emit as a side-channel event so PracticeDashboard can update its local state without remounting
    this.opts.io
      .to(this.opts.getManagerId())
      .emit(EVENTS.MANAGER.PRACTICE_PROGRESS, payload)
  }

  getPracticeResults(): PracticeRoundResult[] {
    const roundsMap = new Map<number, PracticePlayerRoundResult[]>()

    for (const [username, runs] of this.practiceHistory.entries()) {
      for (const run of runs) {
        let roundResults = roundsMap.get(run.round)

        if (!roundResults) {
          roundResults = []
          roundsMap.set(run.round, roundResults)
        }

        roundResults.push({
          playerName: username,
          score: run.score,
          time: run.time,
        })
      }
    }

    return Array.from(roundsMap.entries())
      .map(([round, playerResults]) => ({
        round,
        playerResults: playerResults.sort(
          (a, b) => b.score - a.score || a.time - b.time,
        ),
      }))
      .sort((a, b) => a.round - b.round)
  }

  getQuizzSubject(): string {
    return this.opts.quizz.subject
  }

  getPracticeNextQuestionStatus(username: string):
    | {
        name: typeof STATUS.BUILD_SENTENCE
        data: StatusDataMap[typeof STATUS.BUILD_SENTENCE]
      }
    | {
        name: typeof STATUS.FINISHED
        data: StatusDataMap[typeof STATUS.FINISHED]
      } {
    const completed = this.practiceProgress.get(username) ?? 0
    const nextQuestionIndex = this.getPracticeQuestionIndex(username, completed)
    const nextQuestion =
      nextQuestionIndex !== undefined
        ? this.opts.quizz.questions[nextQuestionIndex]
        : undefined

    if (nextQuestionIndex !== undefined && nextQuestion) {
      return {
        name: STATUS.BUILD_SENTENCE,
        data: this.buildPracticeQuestionPayload(
          nextQuestion,
          this.opts.players.count(),
          nextQuestionIndex,
        ),
      }
    }

    // Completed all questions
    const startTime = this.practiceStartTimes.get(username)
    const practiceTime = startTime
      ? Math.round((Date.now() - startTime) / 1000)
      : undefined

    // Record in history if not already present
    const player = this.opts.players
      .getAll()
      .find((p) => p.username === username)

    if (player) {
      const roundNum = player.practiceRound ?? 1
      let history = this.practiceHistory.get(username)

      if (!history) {
        history = []
        this.practiceHistory.set(username, history)
      }

      if (!history.some((h) => h.round === roundNum)) {
        history.push({
          round: roundNum,
          score: player.points,
          time: practiceTime ?? 0,
        })
      }
    }

    return {
      name: STATUS.FINISHED,
      data: {
        subject: this.opts.quizz.subject,
        top: [],
        rank: 0,
        practiceTime,
        ...(this.sessionTimeExpired ? { practiceSessionEnded: true } : {}),
        ...(this.activePracticeMinigameId
          ? { practiceMinigameId: this.activePracticeMinigameId }
          : {}),
      },
    }
  }
}

import {
  EVENTS,
  MEDIA_TYPES,
  NO_TIME_LIMIT,
  PRACTICE_MODE_TIME,
} from "@razzia/common/constants"
import type {
  Answer,
  AnswerSubmission,
  AutoAdvanceState,
  GameMode,
  GameResult,
  MinigamePlayer,
  MinigameSessionOptions,
  Player,
  PracticePlayerRoundResult,
  PracticeProgress,
  PracticeRoundResult,
  Question,
  QuestionResult,
  QuizPlayerStat,
  Quizz,
  RaceOptions,
  RacePlayerProgress,
  RaceRoundSummary,
  SessionAward,
  SessionTimerState,
  TeamConfig,
  TeamStanding,
} from "@razzia/common/types/game"
import type {
  RaceProgressData,
  Server,
  Socket,
  SprintProgressData,
} from "@razzia/common/types/game/socket"
import {
  type Status,
  STATUS,
  type StatusDataMap,
} from "@razzia/common/types/game/status"
import {
  canReverseRaceQuestions,
  countChoiceResponses,
  evaluateQuestionAnswer,
  formatChoiceAnswerSummary,
  getQuestionType,
  isSentenceQuestion,
} from "@razzia/common/utils/questions"
import {
  computeTeamStandings,
  getActiveTeamIds,
} from "@razzia/common/utils/teams"
import type { MinigameAction } from "@razzia/minigames/sdk"
import type { CooldownTimer } from "@razzia/socket/services/game/cooldown-timer"
import {
  MinigameManager,
  type MinigameRoundCompleteInfo,
} from "@razzia/socket/services/game/minigame-manager"
import type { PlayerManager } from "@razzia/socket/services/game/player-manager"
import {
  RaceManager,
  type RaceSubmission,
} from "@razzia/socket/services/game/race-manager"
import {
  buildActiveQuestionPayload,
  SprintManager,
  type SprintSubmission,
} from "@razzia/socket/services/game/sprint-manager"
import { orderToPoint, timeToPoint } from "@razzia/socket/utils/game"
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
const AUTO_ADVANCE_RESULTS_SEC = 5
const AUTO_ADVANCE_LEADERBOARD_SEC = 5
const AUTO_ADVANCE_MINIGAME_SUMMARY_SEC = 6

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
  ...(player.teamId ? { teamId: player.teamId } : {}),
})

const DEFAULT_RACE_OPTIONS: RaceOptions = {
  penaltyMode: "reset",
  winnerCount: 1,
  direction: "normal",
}

const computeRacePoints = (entry: RacePlayerProgress): number =>
  entry.correctCount * 100 +
  (entry.finishRank ? Math.max(0, 500 - (entry.finishRank - 1) * 50) : 0)

const buildRaceTop = (
  standings: RacePlayerProgress[],
): StatusDataMap[typeof STATUS.FINISHED]["top"] =>
  standings.slice(0, 3).map((entry) => ({
    username: entry.username,
    points: computeRacePoints(entry),
    ...(entry.avatar ? { avatar: entry.avatar } : {}),
    ...(entry.accessory ? { accessory: entry.accessory } : {}),
  }))

const buildRaceQuizStats = (
  standings: RacePlayerProgress[],
): QuizPlayerStat[] =>
  standings.map((entry) => ({
    clientId: entry.clientId,
    username: entry.username,
    correctCount: entry.correctCount,
    wrongCount: entry.wrongCount,
    points: computeRacePoints(entry),
  }))

export interface RoundStartOptions {
  shuffle?: boolean
  startIndex?: number
  endIndex?: number
  easyMode?: boolean
  timeLimitSec?: number
  autoAdvance?: boolean
  teamConfig?: TeamConfig
  minigame?: MinigameSessionOptions
  race?: RaceOptions
}

export class RoundManager {
  private readonly opts: RoundManagerOptions
  private readonly minigameManager: MinigameManager
  private readonly sprintManager: SprintManager
  private readonly raceManager: RaceManager
  private started = false
  private mode: GameMode = "practice"
  private easyMode = false
  private currentQuestion = 0
  private questionPhase: QuestionPhase = "idle"
  private questionSeq = 0
  private pendingDelayTimeout: ReturnType<typeof setTimeout> | null = null
  private pendingDelayResolve: ((_completed: boolean) => void) | null = null
  private playersAnswers: Answer[] = []
  private readonly answeredIds = new Set<string>()
  private readonly broadcastAnswerCount = throttle(() => {
    this.opts.io
      .to(this.opts.gameId)
      .emit(EVENTS.GAME.PLAYER_ANSWER, this.playersAnswers.length)
  })
  private readonly emitRaceProgressToManager = throttle(() => {
    if (this.lastRaceProgress) {
      this.opts.io
        .to(this.opts.getManagerId())
        .emit(EVENTS.RACE.PROGRESS, this.lastRaceProgress)
    }
  })
  private startTime = 0
  private leaderboard: Player[] = []
  private tempOldLeaderboard: Player[] | null = null
  private questionsHistory: QuestionResult[] = []
  private readonly quizStats = new Map<string, QuizPlayerStat>()

  // Minigame & sprint state
  private minigameOptions: MinigameSessionOptions | null = null
  private activePracticeMinigameId: string | null = null
  private questionsSinceLastMinigame = 0
  private minigamePhase: MinigamePhase = "none"
  private usedMinigameMode = false
  private phaseSeq = 0
  private minigameIntroTimeout: ReturnType<typeof setTimeout> | null = null
  private readonly shownTutorialIds = new Set<string>()
  private pendingIntroRound: { minigameId: string; roundNumber: number } | null =
    null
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

  // Practice mode state (all keyed by clientId)
  private shuffleQuestions = false
  private readonly practiceOrders = new Map<string, number[]>()
  private readonly practiceProgress = new Map<string, number>()
  private readonly practiceStartTimes = new Map<string, number>()
  private readonly practiceErrors = new Map<string, number>()
  private readonly practiceNames = new Map<string, string>()
  private readonly practiceHistory = new Map<
    string,
    Array<{ round: number; score: number; time: number }>
  >()
  private readonly practiceTimeouts = new Map<
    string,
    ReturnType<typeof setTimeout>
  >()

  // Race mode state
  private raceOptions: RaceOptions | null = null
  private raceRound = 0
  private raceResultsSaved = false
  private lastRaceProgress: RaceProgressData | null = null
  private lastRaceSummary: RaceRoundSummary | null = null
  private lastRaceCanStartNext = false

  // Session soft timer state (projector-only)
  private sessionTimerTotalSec: number | null = null
  private sessionEndsAt: number | null = null
  private sessionTimeExpired = false
  private sessionTimerTimeout: ReturnType<typeof setTimeout> | null = null

  // Hands-free auto-advance state (Versus mode only)
  private autoAdvanceEnabled = false
  private autoAdvanceEndsAt: number | null = null
  private autoAdvanceTimeout: ReturnType<typeof setTimeout> | null = null
  private autoAdvanceSeq = 0

  // Team mode state (Versus mode only)
  private activeTeamConfig: TeamConfig | null = null
  private tempOldTeamLeaderboard: TeamStanding[] | null = null

  private originalQuizz: Quizz

  constructor(opts: RoundManagerOptions) {
    this.opts = opts
    this.originalQuizz = structuredClone(opts.quizz)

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
      getPlayerByClientId: (clientId) => {
        const player = this.opts.players.findByClientId(clientId)

        return player ? toMinigamePlayer(player) : undefined
      },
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
      onEmptyQuiz: () => {
        if (this.started) {
          this.finishGame()
        }
      },
    })

    this.raceManager = new RaceManager({
      getQuestions: () => this.opts.quizz.questions,
      getPlayers: () => this.opts.players.getAll(),
      getPlayerById: (socketId) => this.opts.players.findById(socketId),
      getSubject: () => this.opts.quizz.subject,
      sendStatus: (target, status, data) =>
        this.opts.send(target, status, data),
      emitProgress: (data) => {
        const isFirstProgress = this.lastRaceProgress === null
        this.lastRaceProgress = data

        if (isFirstProgress) {
          this.opts.send(this.opts.getManagerId(), STATUS.RACE_PROGRESS, data)
        } else {
          this.emitRaceProgressToManager()
        }
      },
      emitUpdateQuestion: (socketId, data) => {
        this.opts.io.to(socketId).emit(EVENTS.GAME.UPDATE_QUESTION, data)
      },
      onQuizAttempt: ({ player, correct, points }) => {
        this.recordQuizStat(player, correct, points)
      },
      onFinish: (summary) => {
        this.handleRaceFinished(summary)
      },
      onEmptyQuiz: () => {
        if (this.started && this.mode === "race") {
          this.finishRaceEarly()
        }
      },
    })
  }

  updateQuizz(quizz: Quizz): void {
    this.originalQuizz = structuredClone(quizz)
    this.opts.quizz = structuredClone(quizz)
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

  getMinigameOptions(): MinigameSessionOptions | null {
    return this.minigameOptions ? structuredClone(this.minigameOptions) : null
  }

  getRaceOptions(): RaceOptions | null {
    return this.raceOptions ? structuredClone(this.raceOptions) : null
  }

  getRaceRound(): number {
    return this.raceRound
  }

  getCanReverseRace(): boolean {
    return canReverseRaceQuestions(this.originalQuizz.questions)
  }

  getLastRaceProgress(): RaceProgressData | null {
    return this.lastRaceProgress
  }

  getReconnectInfo(clientId?: string) {
    if (this.mode === "practice" && clientId) {
      return {
        current: (this.practiceProgress.get(clientId) ?? 0) + 1,
        total: this.opts.quizz.questions.length,
      }
    }

    if (this.mode === "race") {
      if (clientId) {
        return this.raceManager.getPlayerQuestionCounter(clientId)
      }

      const total =
        this.raceManager.getGoal() > 0
          ? this.raceManager.getGoal()
          : Math.max(1, this.opts.quizz.questions.length)

      return {
        current: Math.max(1, this.raceRound),
        total,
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

  getAutoAdvanceState(): AutoAdvanceState {
    return {
      enabled: this.autoAdvanceEnabled,
      remainingMs:
        this.autoAdvanceEndsAt !== null
          ? Math.max(0, this.autoAdvanceEndsAt - Date.now())
          : null,
    }
  }

  setAutoAdvance(enabled: boolean): void {
    this.autoAdvanceEnabled = enabled

    if (!enabled) {
      this.clearAutoAdvanceTimer()

      return
    }

    this.emitAutoAdvance()
    this.scheduleAutoAdvanceForCurrentPhase()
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
    if (
      this.mode === "race" &&
      this.started &&
      this.raceManager.isActive() &&
      this.lastRaceProgress
    ) {
      return {
        name: STATUS.RACE_PROGRESS,
        data: this.lastRaceProgress,
      }
    }

    if (this.mode === "race" && !this.started && this.lastRaceSummary) {
      return {
        name: STATUS.FINISHED,
        data: this.buildHostRaceFinishedData(
          this.lastRaceSummary,
          this.lastRaceCanStartNext,
        ),
      }
    }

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
    if (this.mode === "race" && this.started && this.raceManager.isActive()) {
      return this.raceManager.getReconnectStatusForPlayer(player)
    }

    if (this.mode === "race" && !this.started && this.lastRaceSummary) {
      return {
        status: {
          name: STATUS.FINISHED,
          data: this.buildPlayerRaceFinishedData(
            player.clientId,
            this.lastRaceSummary,
            this.lastRaceCanStartNext,
          ),
        },
        currentQuestion: {
          current: this.lastRaceSummary.goal,
          total: this.lastRaceSummary.goal,
        },
      }
    }

    if (this.minigamePhase === "sprint") {
      return this.sprintManager.getReconnectStatusForPlayer(player)
    }

    if (this.minigamePhase === "intro" && this.lastMinigameIntro) {
      return {
        status: { name: STATUS.MINIGAME_INTRO, data: this.lastMinigameIntro },
        currentQuestion: this.getReconnectInfo(player.clientId),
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
        currentQuestion: this.getReconnectInfo(player.clientId),
      }
    }

    if (this.minigamePhase === "summary" && this.lastMinigameSummary) {
      return {
        status: {
          name: STATUS.MINIGAME_SUMMARY,
          data: this.lastMinigameSummary,
        },
        currentQuestion: this.getReconnectInfo(player.clientId),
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
    this.clearPracticeTimeout(player.clientId)
    this.sprintManager.cancelPendingNextForPlayer(player.clientId)
    this.raceManager.handlePlayerReconnect(player)
    this.minigameManager.handlePlayerReconnect(toMinigamePlayer(player))
  }

  handleHostReconnect(): void {
    this.minigameManager.handleHostReconnect()
  }

  handlePlayerDisconnect(clientId: string): void {
    if (this.started && this.mode === "race" && this.raceManager.isActive()) {
      this.raceManager.handlePlayerDisconnect(clientId)
    }
  }

  handlePlayerLeave(player: Player): void {
    this.clearPracticeTimeout(player.clientId)
    this.sprintManager.cancelPendingNextForPlayer(player.clientId)
    this.raceManager.handlePlayerLeave(player.clientId)
    this.minigameManager.handlePlayerLeave(toMinigamePlayer(player))
  }

  skipMinigame(socket: Socket): void {
    if (socket.id !== this.opts.getManagerId()) {
      return
    }

    this.clearAutoAdvanceTimer()

    if (this.minigamePhase === "intro") {
      this.clearMinigameIntroTimeout()
      this.pendingIntroRound = null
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

    if (this.minigamePhase === "intro" && this.pendingIntroRound) {
      const { minigameId, roundNumber } = this.pendingIntroRound
      this.pendingIntroRound = null
      this.clearMinigameIntroTimeout()
      this.beginMinigameActiveRound(minigameId, roundNumber)

      return
    }

    if (this.minigamePhase !== "summary") {
      return
    }

    this.clearAutoAdvanceTimer()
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

    const fallbackSelection =
      this.minigameOptions?.selection &&
      this.minigameOptions.selection !== "none"
        ? this.minigameOptions.selection
        : "random"

    const selection = minigameId ?? fallbackSelection
    const pickedId = this.minigameManager.pickNextMinigameId(selection)

    if (!pickedId || !this.minigameManager.resolvePlugin(pickedId)) {
      return
    }

    this.broadcastAnswerCount.cancel()
    this.playersAnswers = []
    this.answeredIds.clear()
    this.cancelPendingDelay()
    this.clearAutoAdvanceTimer()
    this.questionSeq += 1
    this.opts.cooldown.abort()
    this.questionPhase = "idle"
    this.questionsSinceLastMinigame = 0
    this.usedMinigameMode = true

    this.launchMinigame(pickedId)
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

  raceSubmit(socket: Socket, submission: RaceSubmission): void {
    if (!this.started || this.mode !== "race" || !this.raceManager.isActive()) {
      return
    }

    this.raceManager.submit(socket.id, submission)
  }

  async startNextRace(socket: Socket): Promise<void> {
    if (
      this.started ||
      this.mode !== "race" ||
      this.sessionTimeExpired ||
      socket.id !== this.opts.getManagerId() ||
      this.raceOptions === null
    ) {
      return
    }

    if (this.opts.players.count() === 0) {
      socket.emit(EVENTS.GAME.ERROR_MESSAGE, "errors:game.noPlayersConnected")

      return
    }

    if (this.opts.quizz.questions.length === 0) {
      socket.emit(EVENTS.GAME.ERROR_MESSAGE, "errors:quizz.noQuestions")

      return
    }

    this.cancelPendingDelay()
    this.questionSeq += 1
    const seq = this.questionSeq

    this.raceRound += 1
    this.raceResultsSaved = false
    this.emitRaceProgressToManager.cancel()
    this.lastRaceProgress = null
    this.lastRaceSummary = null
    this.lastRaceCanStartNext = false
    this.quizStats.clear()
    this.started = true
    this.questionPhase = "idle"
    this.opts.onNewQuestion()

    this.opts.broadcast(STATUS.SHOW_START, {
      time: 3,
      subject: this.opts.quizz.subject,
    })

    const completedIntro = await this.waitSeconds(3)

    if (!completedIntro || seq !== this.questionSeq || !this.isStarted()) {
      return
    }

    this.raceManager.start({
      options: this.raceOptions,
      raceRound: this.raceRound,
    })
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
    this.cancelPendingDelay()
    this.questionSeq += 1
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
    this.opts.quizz = structuredClone(this.originalQuizz)

    this.clearMinigameIntroTimeout()
    this.clearSessionTimer()
    this.autoAdvanceEnabled = false
    this.clearAutoAdvanceTimer()
    this.activeTeamConfig = null
    this.tempOldTeamLeaderboard = null
    this.phaseSeq += 1
    this.sprintManager.reset()
    this.raceManager.reset()
    this.raceOptions = null
    this.raceRound = 0
    this.raceResultsSaved = false
    this.emitRaceProgressToManager.cancel()
    this.lastRaceProgress = null
    this.lastRaceSummary = null
    this.lastRaceCanStartNext = false
    this.minigameManager.resetSession()
    this.shownTutorialIds.clear()
    this.pendingIntroRound = null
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
    this.practiceNames.clear()
    this.practiceHistory.clear()

    this.clearAllPracticeTimeouts()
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
    const quizzCopy = structuredClone(this.originalQuizz)
    let { questions } = quizzCopy

    if (questions.length === 0) {
      socket.emit(EVENTS.GAME.ERROR_MESSAGE, "errors:quizz.noQuestions")

      return
    }

    const isPerPlayerMode =
      mode === "practice" ||
      mode === "race" ||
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

    if (questions.length === 0) {
      socket.emit(EVENTS.GAME.ERROR_MESSAGE, "errors:quizz.noQuestions")

      return
    }

    quizzCopy.questions = questions
    this.opts.quizz = quizzCopy

    this.cancelPendingDelay()
    this.questionSeq += 1
    const seq = this.questionSeq

    this.started = true
    this.mode = mode
    this.easyMode = options?.easyMode ?? false
    this.autoAdvanceEnabled =
      mode === "versus" && Boolean(options?.autoAdvance)
    this.clearAutoAdvanceTimer()
    this.activeTeamConfig =
      mode === "versus" && options?.teamConfig?.enabled
        ? { ...options.teamConfig }
        : null
    this.tempOldTeamLeaderboard = null
    this.minigameOptions = options?.minigame ?? null

    if (mode === "race") {
      this.raceOptions = options?.race
        ? structuredClone(options.race)
        : { ...DEFAULT_RACE_OPTIONS }
      this.raceRound = 1
      this.raceResultsSaved = false
      this.emitRaceProgressToManager.cancel()
      this.lastRaceProgress = null
      this.lastRaceSummary = null
      this.lastRaceCanStartNext = false
      this.quizStats.clear()
      this.opts.onNewQuestion()
    } else {
      this.raceOptions = null
      this.raceRound = 0
      this.raceResultsSaved = false
      this.emitRaceProgressToManager.cancel()
      this.lastRaceProgress = null
      this.lastRaceSummary = null
      this.lastRaceCanStartNext = false
    }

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

    const completedIntro = await this.waitSeconds(3)

    if (!completedIntro || seq !== this.questionSeq || !this.isStarted()) {
      return
    }

    this.startSessionTimer(options?.timeLimitSec)

    if (mode === "practice") {
      this.startPracticeMode()
    } else if (mode === "race") {
      this.raceManager.start({
        options: this.raceOptions ?? { ...DEFAULT_RACE_OPTIONS },
        raceRound: this.raceRound,
      })
    } else if (
      this.minigameOptions?.trigger === "class-sprint" &&
      this.minigameOptions.selection !== "none"
    ) {
      this.startClassSprint()
    } else {
      this.opts.io.to(this.opts.gameId).emit(EVENTS.GAME.START_COOLDOWN)
      await this.opts.cooldown.start(3)

      if (
        seq !== this.questionSeq ||
        !this.isStarted() ||
        this.getMinigamePhase() !== "none"
      ) {
        return
      }

      void this.newQuestion()
    }
  }

  // Competitive Mode

  async newQuestion(): Promise<void> {
    if (!this.started) {
      return
    }

    const question = this.opts.quizz.questions[this.currentQuestion]

    // oxlint-disable-next-line typescript/no-unnecessary-condition
    if (!question) {
      return
    }

    this.cancelPendingDelay()
    this.clearAutoAdvanceTimer()
    this.questionSeq += 1
    const seq = this.questionSeq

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

    const completedCooldown = await this.waitSeconds(question.cooldown)

    if (
      !completedCooldown ||
      seq !== this.questionSeq ||
      !this.isStarted() ||
      this.getMinigamePhase() !== "none"
    ) {
      if (seq === this.questionSeq) {
        this.questionPhase = "idle"
      }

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

    if (
      seq !== this.questionSeq ||
      !this.isStarted() ||
      this.getMinigamePhase() !== "none"
    ) {
      if (seq === this.questionSeq) {
        this.questionPhase = "idle"
      }

      return
    }

    this.showResults(question)
  }

  private showResults(question: Question): void {
    this.questionPhase = "results"
    this.broadcastAnswerCount.cancel()
    const currentPlayers = this.opts.players.getAll()

    const oldLeaderboard =
      this.leaderboard.length === 0
        ? currentPlayers.map((p) => ({ ...p }))
        : this.leaderboard.map((p) => ({ ...p }))

    let correctCount = 0
    const totalCount = this.playersAnswers.length
    const questionType = getQuestionType(question)
    const isSentence = isSentenceQuestion(question)

    const evaluatedResults = currentPlayers.map((player) => {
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
        player: { ...player },
        lastCorrect: isCorrect,
        lastPoints: points,
        lastChunks: playerAnswer?.submittedChunks ?? [],
        lastAnswerIds: playerAnswer?.answerIds ?? [],
        lastSubmittedSentence: playerAnswer?.submittedSentence ?? null,
        rawAnswerIds: playerAnswer?.answerIds ?? null,
      }
    })

    const sortedResults = [...evaluatedResults].sort(
      (a, b) => b.player.points - a.player.points,
    )
    const sortedPlayers = sortedResults.map((entry) => entry.player)

    this.opts.players.replace(sortedPlayers)

    const activeTeamIds = this.activeTeamConfig
      ? getActiveTeamIds(this.activeTeamConfig.teamCount)
      : null
    const oldTeamStandings =
      this.activeTeamConfig && activeTeamIds
        ? computeTeamStandings(
            oldLeaderboard,
            activeTeamIds,
            this.activeTeamConfig.scoring,
          )
        : null
    const newTeamStandings =
      this.activeTeamConfig && activeTeamIds
        ? computeTeamStandings(
            sortedPlayers,
            activeTeamIds,
            this.activeTeamConfig.scoring,
          )
        : null

    sortedResults.forEach((entry, index) => {
      const rank = index + 1
      const aheadPlayer = index > 0 ? sortedResults[index - 1].player : null
      const teamIdx =
        newTeamStandings && entry.player.teamId
          ? newTeamStandings.findIndex((t) => t.teamId === entry.player.teamId)
          : -1
      const teamStanding =
        teamIdx >= 0 && newTeamStandings ? newTeamStandings[teamIdx] : null

      this.opts.send(entry.player.id, STATUS.SHOW_RESULT, {
        questionType,
        correct: entry.lastCorrect,
        message: entry.lastCorrect ? "game:correct" : "game:wrong",
        points: entry.lastPoints,
        myPoints: entry.player.points,
        rank,
        aheadOfMe: aheadPlayer ? aheadPlayer.username : null,
        ...(isSentence
          ? {
              submittedChunks: entry.lastChunks,
              correctChunks: question.correctChunks,
            }
          : {
              answers: question.answers,
              submittedAnswerIds: entry.lastAnswerIds,
              correctAnswerIds: question.solutions,
            }),
        ...(teamStanding
          ? {
              teamId: teamStanding.teamId,
              teamRank: teamIdx + 1,
              teamPoints: teamStanding.points,
            }
          : {}),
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
      playerAnswers: evaluatedResults.map((entry) => ({
        playerName: entry.player.username,
        submittedSentence: isSentence
          ? entry.lastSubmittedSentence
          : formatChoiceAnswerSummary(question.answers, entry.rawAnswerIds),
        answerIds: isSentence ? undefined : entry.rawAnswerIds,
        correct: entry.lastCorrect,
        points: entry.lastPoints,
      })),
    })

    this.leaderboard = sortedPlayers
    this.tempOldLeaderboard = oldLeaderboard
    this.tempOldTeamLeaderboard = oldTeamStandings
    this.playersAnswers = []
    this.answeredIds.clear()
    this.questionsSinceLastMinigame += 1
    this.scheduleAutoAdvanceForCurrentPhase()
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

    // oxlint-disable-next-line typescript/no-unnecessary-condition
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

    const points =
      question.time === NO_TIME_LIMIT
        ? orderToPoint(this.playersAnswers.length, this.opts.players.count())
        : timeToPoint(this.startTime, question.time)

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

  nextQuestion(socket?: Socket): void {
    if (!this.started || this.mode !== "versus") {
      return
    }

    if (socket && socket.id !== this.opts.getManagerId()) {
      return
    }

    if (this.minigamePhase !== "none") {
      return
    }

    if (
      this.questionPhase !== "results" &&
      this.questionPhase !== "leaderboard"
    ) {
      return
    }

    this.clearAutoAdvanceTimer()

    const hasNextQuestion =
      this.currentQuestion + 1 < this.opts.quizz.questions.length

    if (this.isMinigameDueAfterQuestion() && hasNextQuestion) {
      this.questionsSinceLastMinigame = 0
      this.launchMinigame(this.minigameOptions?.selection ?? "random")

      return
    }

    if (this.sessionTimeExpired) {
      this.finishGame()

      return
    }

    if (!hasNextQuestion) {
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

  showLeaderboard(socket?: Socket): void {
    if (
      !this.started ||
      this.mode !== "versus" ||
      this.minigamePhase !== "none" ||
      this.questionPhase !== "results"
    ) {
      return
    }

    if (socket && socket.id !== this.opts.getManagerId()) {
      return
    }

    this.clearAutoAdvanceTimer()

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
    const teamLeaderboard = this.activeTeamConfig
      ? computeTeamStandings(
          this.leaderboard,
          getActiveTeamIds(this.activeTeamConfig.teamCount),
          this.activeTeamConfig.scoring,
        )
      : undefined
    const oldTeamLeaderboard = teamLeaderboard
      ? (this.tempOldTeamLeaderboard ?? teamLeaderboard)
      : undefined

    this.opts.send(this.opts.getManagerId(), STATUS.SHOW_LEADERBOARD, {
      oldLeaderboard: oldLeaderboard.slice(0, 5),
      leaderboard: this.leaderboard.slice(0, 5),
      ...(teamLeaderboard && oldTeamLeaderboard
        ? { oldTeamLeaderboard, teamLeaderboard }
        : {}),
    })

    this.tempOldLeaderboard = null
    this.tempOldTeamLeaderboard = null
    this.scheduleAutoAdvanceForCurrentPhase()
  }

  // Practice Mode

  private getOrCreatePracticeOrder(
    clientId: string,
    forceFresh = false,
  ): number[] {
    const total = this.opts.quizz.questions.length
    const existing = this.practiceOrders.get(clientId)

    if (!forceFresh && existing?.length === total) {
      return existing
    }

    const order = buildPracticeOrder(total, this.shuffleQuestions)
    this.practiceOrders.set(clientId, order)

    return order
  }

  private getPracticeQuestionIndex(
    clientId: string,
    step: number,
  ): number | undefined {
    const order = this.getOrCreatePracticeOrder(clientId)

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

    // Initialize progress and per-tablet order for all players keyed by clientId
    for (const player of players) {
      player.points = 0
      this.practiceNames.set(player.clientId, player.username)
      this.practiceProgress.set(player.clientId, 0)
      this.practiceStartTimes.set(player.clientId, startTime)
      this.practiceErrors.set(player.clientId, 0)
      this.getOrCreatePracticeOrder(player.clientId, true)
    }

    const emitPracticeStartState = () => {
      this.opts.io.to(this.opts.gameId).emit(EVENTS.GAME.UPDATE_QUESTION, {
        current: 1,
        total,
      })

      // Send BUILD_SENTENCE to each player using their own question order
      for (const player of players) {
        const firstIndex = this.getPracticeQuestionIndex(player.clientId, 0)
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
    const stateTracker = { emittedInitial: false }

    if (this.minigameOptions?.practiceMinigameId) {
      const started = this.minigameManager.startPractice(
        this.minigameOptions.practiceMinigameId,
        (info) => {
          this.activePracticeMinigameId = info.minigameId
          emitPracticeStartState()
          stateTracker.emittedInitial = true
        },
      )

      if (!started) {
        this.activePracticeMinigameId = null

        if (stateTracker.emittedInitial) {
          emitPracticeStartState()
        }
      }
    }

    if (!stateTracker.emittedInitial) {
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

    const completed = this.practiceProgress.get(player.clientId) ?? 0
    const totalQuestions = this.opts.quizz.questions.length

    if (completed < totalQuestions) {
      return
    }

    this.clearPracticeTimeout(player.clientId)

    if (this.sessionTimeExpired) {
      const finishedStatus = this.getPracticeNextQuestionStatus(player.clientId)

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
    this.practiceNames.set(player.clientId, player.username)

    // Reset their progress
    this.practiceProgress.set(player.clientId, 0)
    this.practiceStartTimes.set(player.clientId, Date.now())
    this.practiceErrors.set(player.clientId, 0)

    // Send updated player object back to the player
    this.opts.io.to(socket.id).emit(EVENTS.PLAYER.UPDATE, player)

    // Re-send the first question using a fresh per-tablet order
    const order = this.getOrCreatePracticeOrder(player.clientId, true)
    const firstIndex = order.at(0)
    const firstQuestion =
      firstIndex !== undefined
        ? this.opts.quizz.questions.at(firstIndex)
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
    this.practiceNames.set(player.clientId, player.username)
    const startTime = this.practiceStartTimes.get(player.clientId)
    const practiceTime = startTime
      ? Math.max(0, Math.round((Date.now() - startTime) / 1000))
      : undefined

    const roundNum = player.practiceRound ?? 1
    let history = this.practiceHistory.get(player.clientId)

    if (!history) {
      history = []
      this.practiceHistory.set(player.clientId, history)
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

  private clearPracticeTimeout(clientId: string): void {
    const existing = this.practiceTimeouts.get(clientId)

    if (existing !== undefined) {
      clearTimeout(existing)
      this.practiceTimeouts.delete(clientId)
    }
  }

  private clearAllPracticeTimeouts(): void {
    for (const timeout of this.practiceTimeouts.values()) {
      clearTimeout(timeout)
    }

    this.practiceTimeouts.clear()
  }

  private schedulePracticeNextQuestion(
    player: Player,
    newCompleted: number,
  ): void {
    const { clientId } = player
    this.clearPracticeTimeout(clientId)

    const timeout = setTimeout(() => {
      this.practiceTimeouts.delete(clientId)

      if (!this.started || this.mode !== "practice") {
        return
      }

      const livePlayer = this.opts.players.findByClientId(clientId)

      if (!livePlayer) {
        return
      }

      const nextQuestionIndex = this.getPracticeQuestionIndex(
        clientId,
        newCompleted,
      )
      const nextQuestion =
        nextQuestionIndex !== undefined
          ? this.opts.quizz.questions[nextQuestionIndex]
          : undefined

      if (nextQuestionIndex !== undefined && nextQuestion) {
        this.opts.io.to(livePlayer.id).emit(EVENTS.GAME.UPDATE_QUESTION, {
          current: newCompleted + 1,
          total: this.opts.quizz.questions.length,
        })

        this.opts.send(
          livePlayer.id,
          STATUS.BUILD_SENTENCE,
          this.buildPracticeQuestionPayload(
            nextQuestion,
            this.opts.players.count(),
            nextQuestionIndex,
          ),
        )
      } else {
        // Player finished all questions
        const practiceTime = this.recordPracticeRound(livePlayer)

        this.opts.send(livePlayer.id, STATUS.FINISHED, {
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

    this.practiceTimeouts.set(clientId, timeout)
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

    if (this.practiceTimeouts.has(player.clientId)) {
      return
    }

    const { questionIndex } = submission
    const question = this.opts.quizz.questions[questionIndex]

    // oxlint-disable-next-line typescript/no-unnecessary-condition
    if (!question) {
      return
    }

    const currentCompleted = this.practiceProgress.get(player.clientId) ?? 0
    const expectedQuestionIndex = this.getPracticeQuestionIndex(
      player.clientId,
      currentCompleted,
    )

    if (questionIndex !== expectedQuestionIndex) {
      return
    }

    this.practiceNames.set(player.clientId, player.username)

    const evaluation = evaluateQuestionAnswer(question, submission)
    const isCorrect = evaluation.correct
    const isSentence = isSentenceQuestion(question)

    const advances = !isSentence || isCorrect
    const nextCompleted = advances ? currentCompleted + 1 : currentCompleted
    const totalQuestions = this.opts.quizz.questions.length
    const practiceRound = player.practiceRound ?? 1
    const roundCompleted = advances && nextCompleted >= totalQuestions

    if (this.minigameManager.getMode() === "practice") {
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
      this.practiceProgress.set(player.clientId, newCompleted)

      const points = isCorrect
        ? Math.round(1000 * evaluation.scoreMultiplier)
        : 0
      player.points += points
      this.recordQuizStat(player, isCorrect, points)
      this.practiceErrors.set(player.clientId, 0)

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

    // Sentence questions: advance only if correct
    if (isCorrect) {
      const newCompleted = currentCompleted + 1
      this.practiceProgress.set(player.clientId, newCompleted)

      const errors = this.practiceErrors.get(player.clientId) ?? 0
      const points = Math.max(200, 1000 - errors * 200)
      player.points += points
      this.recordQuizStat(player, true, points)
      this.practiceErrors.set(player.clientId, 0)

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
    } else {
      const errors = this.practiceErrors.get(player.clientId) ?? 0
      this.practiceErrors.set(player.clientId, errors + 1)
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
      this.practiceNames.set(player.clientId, player.username)
      this.practiceProgress.set(player.clientId, 0)
      this.practiceStartTimes.set(player.clientId, Date.now())
      this.practiceErrors.set(player.clientId, 0)

      if (this.minigameManager.getMode() === "practice") {
        this.minigameManager.handlePlayerJoin(toMinigamePlayer(player))
      }

      const order = this.getOrCreatePracticeOrder(player.clientId, true)
      const firstIndex = order.at(0)
      const firstQuestion =
        firstIndex !== undefined
          ? this.opts.quizz.questions.at(firstIndex)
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
    } else if (this.mode === "race") {
      const player = this.opts.players.findById(socket.id)

      if (this.raceManager.isActive()) {
        if (player) {
          this.raceManager.handlePlayerJoin(player)
        }
      } else if (lastBroadcastStatus) {
        this.opts.send(
          socket.id,
          lastBroadcastStatus.name,
          lastBroadcastStatus.data,
        )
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

      if (
        this.questionPhase === "results" ||
        this.questionPhase === "leaderboard"
      ) {
        this.opts.send(socket.id, STATUS.WAIT, {
          text: "game:waitingForAnswers",
        })

        return
      }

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

    if (this.mode === "race") {
      this.finishRaceEarly()

      return
    }

    this.broadcastAnswerCount.cancel()
    this.finishGame()
  }

  private buildHostRaceFinishedData(
    summary: RaceRoundSummary,
    raceCanStartNext: boolean,
  ): StatusDataMap[typeof STATUS.FINISHED] {
    return {
      subject: this.opts.quizz.subject,
      top: buildRaceTop(summary.standings),
      quizStats: buildRaceQuizStats(summary.standings),
      raceSummary: summary,
      raceCanStartNext,
    }
  }

  private buildPlayerRaceFinishedData(
    clientId: string,
    summary: RaceRoundSummary,
    raceCanStartNext: boolean,
  ): StatusDataMap[typeof STATUS.FINISHED] {
    const rankIdx = summary.standings.findIndex(
      (entry) => entry.clientId === clientId,
    )
    const entry = rankIdx >= 0 ? summary.standings[rankIdx] : undefined

    return {
      subject: this.opts.quizz.subject,
      top: buildRaceTop(summary.standings),
      rank: rankIdx >= 0 ? rankIdx + 1 : 0,
      quizStats: buildRaceQuizStats(summary.standings),
      raceSummary: summary,
      raceCanStartNext,
      raceFinishRank: entry ? entry.finishRank : null,
      raceProgress: entry ? entry.progress : 0,
      raceGoal: summary.goal,
    }
  }

  private finishRaceEarly(): void {
    if (!this.started || this.mode !== "race") {
      return
    }

    this.cancelPendingDelay()
    this.questionSeq += 1

    if (this.raceManager.isActive()) {
      this.raceManager.endEarly()

      return
    }

    const activeOptions = this.raceOptions ?? { ...DEFAULT_RACE_OPTIONS }
    const { questions } = this.opts.quizz
    const resolvedGoal =
      typeof activeOptions.goal === "number" &&
      Number.isFinite(activeOptions.goal)
        ? Math.max(1, Math.min(200, Math.floor(activeOptions.goal)))
        : Math.max(1, questions.length)
    const resolvedDirection =
      activeOptions.direction === "reversed" &&
      canReverseRaceQuestions(questions)
        ? "reversed"
        : "normal"
    const connectedCount = this.opts.players.connectedCount()
    const floor = Math.max(1, connectedCount)
    const resolvedWinnerTarget =
      activeOptions.winnerCount === "all"
        ? floor
        : Math.min(activeOptions.winnerCount, floor)
    const standings: RacePlayerProgress[] = this.opts.players
      .getAll()
      .map((player) => ({
        playerId: player.id,
        clientId: player.clientId,
        username: player.username,
        ...(player.avatar ? { avatar: player.avatar } : {}),
        ...(player.accessory ? { accessory: player.accessory } : {}),
        connected: player.connected,
        progress: 0,
        goal: resolvedGoal,
        bestStreak: 0,
        correctCount: 0,
        wrongCount: 0,
        resets: 0,
        finishRank: null,
        finishTimeMs: null,
        lastEvent: null,
        lastEventSeq: 0,
      }))

    this.handleRaceFinished({
      raceRound: this.raceRound || 1,
      goal: resolvedGoal,
      penaltyMode: activeOptions.penaltyMode,
      winnerCount: activeOptions.winnerCount,
      resolvedWinnerTarget,
      direction: resolvedDirection,
      standings,
    })
  }

  private handleRaceFinished(summary: RaceRoundSummary): void {
    this.cancelPendingDelay()
    this.questionSeq += 1
    this.started = false
    this.questionPhase = "idle"
    this.opts.cooldown.abort()

    const raceCanStartNext = !this.sessionTimeExpired
    this.emitRaceProgressToManager.cancel()
    this.lastRaceProgress = null
    this.lastRaceSummary = summary
    this.lastRaceCanStartNext = raceCanStartNext

    const quizStats = buildRaceQuizStats(summary.standings)

    if (!this.raceResultsSaved) {
      this.raceResultsSaved = true
      this.opts.onGameFinished({
        id: `${Date.now()}-${nanoid(8)}`,
        subject: this.opts.quizz.subject,
        date: new Date().toISOString(),
        mode: "race",
        players: summary.standings.map((entry, idx) => ({
          username: entry.username,
          points: computeRacePoints(entry),
          rank: idx + 1,
        })),
        questions: [],
        quizStats,
      })
    }

    this.opts.send(
      this.opts.getManagerId(),
      STATUS.FINISHED,
      this.buildHostRaceFinishedData(summary, raceCanStartNext),
    )

    for (const player of this.opts.players.getAll()) {
      this.opts.send(
        player.id,
        STATUS.FINISHED,
        this.buildPlayerRaceFinishedData(
          player.clientId,
          summary,
          raceCanStartNext,
        ),
      )
    }
  }

  private finishPracticeGame(): void {
    if (!this.started || this.mode !== "practice") {
      return
    }

    this.cancelPendingDelay()
    this.questionSeq += 1
    this.started = false
    this.questionPhase = "idle"
    this.opts.cooldown.abort()
    this.clearSessionTimer()
    this.emitSessionTimer()

    this.clearAllPracticeTimeouts()

    if (this.minigameManager.getMode() === "practice") {
      this.minigameManager.stopPractice()
    }

    const players = this.opts.players.getAll()
    const playerTimes = new Map<string, number>()

    for (const player of players) {
      const completed = this.practiceProgress.get(player.clientId) ?? 0
      const roundNum = player.practiceRound ?? 1
      const existingRun = this.practiceHistory
        .get(player.clientId)
        ?.find((entry) => entry.round === roundNum)

      if (existingRun) {
        playerTimes.set(player.clientId, existingRun.time)
      } else if (completed >= 1) {
        const recordedTime = this.recordPracticeRound(player)

        if (recordedTime !== undefined) {
          playerTimes.set(player.clientId, recordedTime)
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
        const history = this.practiceHistory.get(player.clientId) ?? []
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
      const practiceTime = playerTimes.get(player.clientId)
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

    this.cancelPendingDelay()
    this.questionSeq += 1
    this.started = false
    this.questionPhase = "idle"
    this.opts.cooldown.abort()
    this.clearMinigameIntroTimeout()
    this.clearSessionTimer()
    this.clearAutoAdvanceTimer()
    this.emitSessionTimer()
    this.phaseSeq += 1
    this.sprintManager.abort()

    if (this.minigameManager.isActive()) {
      this.minigameManager.skipRound()
    }

    this.minigamePhase = "none"
    this.pendingIntroRound = null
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
    const teamTop = this.activeTeamConfig
      ? computeTeamStandings(
          finalLeaderboard,
          getActiveTeamIds(this.activeTeamConfig.teamCount),
          this.activeTeamConfig.scoring,
        )
      : undefined
    const teamFieldsForResult =
      this.activeTeamConfig && teamTop
        ? { teams: teamTop, teamScoring: this.activeTeamConfig.scoring }
        : {}
    const buildPlayerTeamFinish = (player: Player) => {
      if (!teamTop || !player.teamId) {
        return {}
      }

      const teamIdx = teamTop.findIndex((t) => t.teamId === player.teamId)

      if (teamIdx === -1) {
        return {}
      }

      return {
        teamId: teamTop[teamIdx].teamId,
        teamRank: teamIdx + 1,
        teamPoints: teamTop[teamIdx].points,
      }
    }

    if (!includeSessionAwards) {
      this.opts.onGameFinished({
        id: `${Date.now()}-${nanoid(8)}`,
        subject: this.opts.quizz.subject,
        date: new Date().toISOString(),
        players: finalLeaderboard.map((player, index) => ({
          username: player.username,
          points: player.points,
          rank: index + 1,
          ...(player.teamId ? { teamId: player.teamId } : {}),
        })),
        questions: this.questionsHistory,
        ...teamFieldsForResult,
      })

      this.opts.send(this.opts.getManagerId(), STATUS.FINISHED, {
        subject: this.opts.quizz.subject,
        top,
        ...(teamTop ? { teamTop } : {}),
      })

      finalLeaderboard.forEach((player, index) => {
        this.opts.send(player.id, STATUS.FINISHED, {
          subject: this.opts.quizz.subject,
          top,
          rank: index + 1,
          ...(teamTop ? { teamTop } : {}),
          ...buildPlayerTeamFinish(player),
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
        ...(player.teamId ? { teamId: player.teamId } : {}),
      })),
      questions: this.questionsHistory,
      quizStats,
      awards,
      ...teamFieldsForResult,
    })

    this.opts.send(this.opts.getManagerId(), STATUS.FINISHED, {
      subject: this.opts.quizz.subject,
      top,
      quizStats,
      awards,
      playerStats: finalized.playerStats,
      ...(teamTop ? { teamTop } : {}),
    })

    finalLeaderboard.forEach((player, index) => {
      this.opts.send(player.id, STATUS.FINISHED, {
        subject: this.opts.quizz.subject,
        top,
        rank: index + 1,
        quizStats,
        awards,
        playerStats: finalized.playerStats,
        ...(teamTop ? { teamTop } : {}),
        ...buildPlayerTeamFinish(player),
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

    this.cancelPendingDelay()
    this.questionSeq += 1
    this.clearMinigameIntroTimeout()
    this.questionPhase = "idle"
    this.phaseSeq += 1

    const seq = this.phaseSeq
    const roundNumber = this.minigameManager.getNextRoundNumber()
    const tutorialSteps = (plugin.manifest.tutorial ?? []).slice(0, 4)
    const showTutorial =
      tutorialSteps.length > 0 && !this.shownTutorialIds.has(plugin.manifest.id)
    const introData: StatusDataMap[typeof STATUS.MINIGAME_INTRO] = {
      minigameId: plugin.manifest.id,
      name: plugin.manifest.name,
      icon: plugin.manifest.icon,
      description: plugin.manifest.description,
      roundNumber,
      countdownSec: showTutorial ? 0 : MINIGAME_INTRO_SEC,
      ...(showTutorial ? { tutorial: tutorialSteps } : {}),
    }

    this.minigamePhase = "intro"
    this.lastMinigameIntro = introData
    this.lastMinigameSummary = null
    this.minigameActiveInfo = null
    this.usedMinigameMode = true

    if (showTutorial) {
      this.shownTutorialIds.add(plugin.manifest.id)
      this.pendingIntroRound = { minigameId: plugin.manifest.id, roundNumber }
      this.opts.broadcast(STATUS.MINIGAME_INTRO, introData)

      return
    }

    this.pendingIntroRound = null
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

      this.beginMinigameActiveRound(plugin.manifest.id, roundNumber)
    }, MINIGAME_INTRO_SEC * 1000)
  }

  private beginMinigameActiveRound(
    minigameId: string,
    roundNumber: number,
  ): void {
    const started = this.minigameManager.startRound(
      minigameId,
      roundNumber,
      (info) => {
        this.minigamePhase = "active"
        this.lastMinigameIntro = null
        this.pendingIntroRound = null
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
  }

  private handleMinigameRoundComplete(info: MinigameRoundCompleteInfo): void {
    if (!this.started) {
      return
    }

    if (info.kind === "persistent") {
      this.advanceAfterMinigame()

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
    this.scheduleAutoAdvanceForCurrentPhase()
  }

  private advanceAfterMinigame(): void {
    this.clearAutoAdvanceTimer()
    this.clearMinigameIntroTimeout()
    this.phaseSeq += 1
    this.minigamePhase = "none"
    this.pendingIntroRound = null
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

    if (this.currentQuestion + 1 < this.opts.quizz.questions.length) {
      this.currentQuestion += 1
      void this.newQuestion()
    } else {
      this.finishGame()
    }
  }

  private waitSeconds(seconds: number): Promise<boolean> {
    this.cancelPendingDelay()

    if (!Number.isFinite(seconds) || seconds <= 0) {
      return Promise.resolve(true)
    }

    return new Promise<boolean>((resolve) => {
      this.pendingDelayResolve = resolve
      this.pendingDelayTimeout = setTimeout(() => {
        this.pendingDelayTimeout = null
        const finish = this.pendingDelayResolve
        this.pendingDelayResolve = null
        finish?.(true)
      }, seconds * 1000)
    })
  }

  private cancelPendingDelay(): void {
    if (this.pendingDelayTimeout !== null) {
      clearTimeout(this.pendingDelayTimeout)
      this.pendingDelayTimeout = null
    }

    const resolve = this.pendingDelayResolve
    this.pendingDelayResolve = null
    resolve?.(false)
  }

  private clearMinigameIntroTimeout(): void {
    if (this.minigameIntroTimeout) {
      clearTimeout(this.minigameIntroTimeout)
      this.minigameIntroTimeout = null
    }
  }

  private emitAutoAdvance(): void {
    this.opts.io
      .to(this.opts.getManagerId())
      .emit(EVENTS.GAME.AUTO_ADVANCE, this.getAutoAdvanceState())
  }

  private clearAutoAdvanceTimer(emit = true): void {
    this.autoAdvanceSeq += 1

    if (this.autoAdvanceTimeout !== null) {
      clearTimeout(this.autoAdvanceTimeout)
      this.autoAdvanceTimeout = null
    }

    this.autoAdvanceEndsAt = null

    if (emit) {
      this.emitAutoAdvance()
    }
  }

  private scheduleAutoAdvance(seconds: number, onTrigger: () => void): void {
    this.clearAutoAdvanceTimer(false)
    this.autoAdvanceSeq += 1
    const seq = this.autoAdvanceSeq
    this.autoAdvanceEndsAt = Date.now() + seconds * 1000
    this.emitAutoAdvance()

    this.autoAdvanceTimeout = setTimeout(() => {
      if (
        seq !== this.autoAdvanceSeq ||
        !this.autoAdvanceEnabled ||
        !this.started ||
        this.mode !== "versus"
      ) {
        return
      }

      this.autoAdvanceTimeout = null
      this.autoAdvanceEndsAt = null
      this.emitAutoAdvance()
      onTrigger()
    }, seconds * 1000)
  }

  private scheduleAutoAdvanceForCurrentPhase(): void {
    if (!this.autoAdvanceEnabled || !this.started || this.mode !== "versus") {
      return
    }

    if (this.minigamePhase === "summary") {
      this.scheduleAutoAdvance(AUTO_ADVANCE_MINIGAME_SUMMARY_SEC, () => {
        this.advanceAfterMinigame()
      })

      return
    }

    if (this.minigamePhase === "none" && this.questionPhase === "results") {
      this.scheduleAutoAdvance(AUTO_ADVANCE_RESULTS_SEC, () => {
        this.showLeaderboard()
      })

      return
    }

    if (this.minigamePhase === "none" && this.questionPhase === "leaderboard") {
      this.scheduleAutoAdvance(AUTO_ADVANCE_LEADERBOARD_SEC, () => {
        this.nextQuestion()
      })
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

    if (!this.started && this.mode !== "race") {
      return
    }

    this.sessionTimeExpired = true
    this.emitSessionTimer()

    if (this.mode === "race" && !this.started && this.lastRaceSummary) {
      this.lastRaceCanStartNext = false
      this.opts.send(
        this.opts.getManagerId(),
        STATUS.FINISHED,
        this.buildHostRaceFinishedData(this.lastRaceSummary, false),
      )

      for (const player of this.opts.players.getAll()) {
        this.opts.send(
          player.id,
          STATUS.FINISHED,
          this.buildPlayerRaceFinishedData(
            player.clientId,
            this.lastRaceSummary,
            false,
          ),
        )
      }

      return
    }

    if (this.mode !== "practice") {
      return
    }

    const totalQuestions = this.opts.quizz.questions.length

    for (const player of this.opts.players.getAll()) {
      const completed = this.practiceProgress.get(player.clientId) ?? 0
      const roundNum = player.practiceRound ?? 1
      const finishedRun = this.practiceHistory
        .get(player.clientId)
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
      completed: this.practiceProgress.get(player.clientId) ?? 0,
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

    for (const [clientId, runs] of this.practiceHistory.entries()) {
      const livePlayer = this.opts.players.findByClientId(clientId)
      const playerName =
        livePlayer?.username ?? this.practiceNames.get(clientId) ?? clientId

      for (const run of runs) {
        let roundResults = roundsMap.get(run.round)

        if (!roundResults) {
          roundResults = []
          roundsMap.set(run.round, roundResults)
        }

        roundResults.push({
          playerName,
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

  getPracticeNextQuestionStatus(clientId: string):
    | {
        name: typeof STATUS.BUILD_SENTENCE
        data: StatusDataMap[typeof STATUS.BUILD_SENTENCE]
      }
    | {
        name: typeof STATUS.FINISHED
        data: StatusDataMap[typeof STATUS.FINISHED]
      } {
    this.clearPracticeTimeout(clientId)

    const completed = this.practiceProgress.get(clientId) ?? 0
    const nextQuestionIndex = this.getPracticeQuestionIndex(clientId, completed)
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
    const player = this.opts.players.findByClientId(clientId)
    const practiceTime = player ? this.recordPracticeRound(player) : undefined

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

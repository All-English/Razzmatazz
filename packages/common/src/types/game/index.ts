import type {
  MEDIA_TYPES,
  QUESTION_TYPES,
  SCORING_MODES,
} from "@razzia/common/constants"

export type TeamId = "red" | "blue" | "green" | "gold"

export type TeamCount = 2 | 3 | 4

export type TeamAssignmentMode = "auto" | "self"

export type TeamScoringMode = "average" | "total"

export interface TeamConfig {
  enabled: boolean
  teamCount: TeamCount
  assignment: TeamAssignmentMode
  scoring: TeamScoringMode
}

export interface Player {
  id: string
  clientId: string
  connected: boolean
  username: string
  points: number
  streak: number
  practiceRound?: number
  avatar?: string
  accessory?: string
  ready?: boolean
  teamId?: TeamId
}

export interface TeamStanding {
  teamId: TeamId
  points: number
  totalPoints: number
  memberCount: number
  members: Array<
    Pick<Player, "id" | "username" | "avatar" | "accessory" | "points">
  >
}

export type QuestionType = (typeof QUESTION_TYPES)[keyof typeof QUESTION_TYPES]

export type ScoringMode = (typeof SCORING_MODES)[keyof typeof SCORING_MODES]

export interface MultiQuestionOptions {
  scoringMode: ScoringMode
}

export type QuestionOptions = MultiQuestionOptions

export interface AnswerSubmission {
  submittedSentence?: string
  submittedChunks?: string[]
  answerIds?: number[]
}

export interface Answer {
  playerId: string
  submittedSentence?: string
  submittedChunks?: string[]
  answerIds?: number[]
  points: number
}

export type QuestionMediaType =
  (typeof MEDIA_TYPES)[keyof typeof MEDIA_TYPES] | undefined

export interface QuestionMedia {
  type?: QuestionMediaType
  url: string
}

export interface BaseQuestion {
  prompt: string
  media?: QuestionMedia
  cooldown: number
  time: number
}

export interface SentenceQuestion extends BaseQuestion {
  type?: typeof QUESTION_TYPES.SENTENCE
  scrambledChunks: string[]
  correctChunks: string[]
  correctSentence: string
}

export interface SingleChoiceQuestion extends BaseQuestion {
  type: typeof QUESTION_TYPES.SINGLE
  answers: string[]
  solutions: number[]
}

export interface MultiChoiceQuestion extends BaseQuestion {
  type: typeof QUESTION_TYPES.MULTI
  answers: string[]
  solutions: number[]
  options?: MultiQuestionOptions
}

export type ChoiceQuestion = SingleChoiceQuestion | MultiChoiceQuestion

export type Question =
  SentenceQuestion | SingleChoiceQuestion | MultiChoiceQuestion

export interface Quizz {
  subject: string
  questions: Question[]
}

export type QuizzWithId = Quizz & { id: string }

export interface QuizzMeta {
  id: string
  subject: string
  hasMismatch?: boolean
  questionCount?: number
  // ISO date string from file mtime
  lastModified?: string
  // Folder name, "" = root
  folder?: string
  // Default false
  favorite?: boolean
  // ISO string, set when soft-deleted (null = not deleted)
  deletedAt?: string
}

export interface GameUpdateQuestion {
  current: number
  total: number
}

export interface PlayerAnswerRecord {
  playerName: string
  submittedSentence: string | null
  answerIds?: number[] | null
  correct?: boolean
  points?: number
}

export type QuestionResult = Question & {
  playerAnswers: PlayerAnswerRecord[]
}

export interface GameResultPlayer {
  username: string
  points: number
  rank: number
  teamId?: TeamId
}

export interface PracticePlayerRoundResult {
  playerName: string
  score: number
  time: number
}

export interface PracticeRoundResult {
  round: number
  playerResults: PracticePlayerRoundResult[]
}

export interface GameResult {
  id: string
  subject: string
  date: string
  mode?: GameMode
  players: GameResultPlayer[]
  questions: QuestionResult[]
  rounds?: PracticeRoundResult[]
  quizStats?: QuizPlayerStat[]
  awards?: SessionAward[]
  teams?: TeamStanding[]
  teamScoring?: TeamScoringMode
}

export interface GameResultMeta {
  id: string
  quizId?: string
  subject: string
  date: string
  playerCount: number
  mode?: GameMode
}

export type GameMode = "versus" | "practice" | "race"

export type RacePenaltyMode = "reset" | "keep"

export type RacePromptDirection = "normal" | "reversed"

export type RaceWinnerTarget = 1 | 3 | 10 | "all"

export interface RaceOptions {
  penaltyMode: RacePenaltyMode
  winnerCount: RaceWinnerTarget
  goal?: number
  direction: RacePromptDirection
}

export interface RacePlayerProgress {
  playerId: string
  clientId: string
  username: string
  avatar?: string
  accessory?: string
  connected: boolean
  progress: number
  goal: number
  bestStreak: number
  correctCount: number
  wrongCount: number
  resets: number
  finishRank: number | null
  finishTimeMs: number | null
  lastEvent?: "correct" | "wrong" | "reset" | "finished" | null
  lastEventSeq?: number
}

export interface RaceRoundSummary {
  raceRound: number
  goal: number
  penaltyMode: RacePenaltyMode
  winnerCount: RaceWinnerTarget
  resolvedWinnerTarget: number
  direction: RacePromptDirection
  standings: RacePlayerProgress[]
}

export interface SessionTimerState {
  totalSec: number
  remainingMs: number
  expired: boolean
}

export interface AutoAdvanceState {
  enabled: boolean
  remainingMs: number | null
}

export interface PracticeProgress {
  playerId: string
  username: string
  completed: number
  total: number
  practiceRound: number
  connected?: boolean
}

export type PracticeProgressPlayer = PracticeProgress

export type MinigameKind = "intermission" | "persistent"

export type MinigameSettingValue = string | number | boolean

export type MinigameSettingsValues = Record<string, MinigameSettingValue>

export interface MinigameSelectOption {
  value: string
  label: string
}

export type MinigameSettingDefinition =
  | {
      id: string
      label: string
      description?: string
      type: "select"
      options: readonly MinigameSelectOption[]
      defaultValue: string
    }
  | {
      id: string
      label: string
      description?: string
      type: "boolean"
      defaultValue: boolean
    }
  | {
      id: string
      label: string
      description?: string
      type: "number"
      min: number
      max: number
      step?: number
      defaultValue: number
    }

export interface MinigameSandboxAction {
  id: string
  label: string
  payload?: unknown
}

export interface MinigameTutorialStep {
  text: string
  image: string
}

export interface MinigameManifest {
  id: string
  name: string
  description: string
  icon: string
  kind: MinigameKind
  supportsVersus: boolean
  supportsPractice: boolean
  minPlayers?: number
  defaultDurationSec?: number
  // Defaults to true for "intermission" and false for "persistent"
  partyMixEligible?: boolean
  settings?: readonly MinigameSettingDefinition[]
  sandboxActions?: readonly MinigameSandboxAction[]
  tutorial?: readonly MinigameTutorialStep[]
  devOnly?: boolean
}

export interface MinigamePlayer {
  id: string
  clientId: string
  username: string
  connected: boolean
  avatar?: string
  accessory?: string
  teamId?: string
}

export interface MinigameAwardWinner {
  playerId: string
  clientId: string
  username: string
  valueLabel: string
  avatar?: string
  accessory?: string
}

export interface MinigameAward {
  id: string
  title: string
  subtitle?: string
  icon: string
  winners: MinigameAwardWinner[]
}

export interface MinigameLeaderboardEntry {
  playerId: string
  clientId?: string
  username: string
  score: number
  scoreLabel?: string
  rank: number
  teamId?: string
}

export interface MinigameRoundResult {
  summaryTitle?: string
  leaderboard?: MinigameLeaderboardEntry[]
  awards: MinigameAward[]
  playerStats?: Record<string, Record<string, string | number>>
}

export type MinigameSelectionMode = "none" | "random" | (string & {})

export type MinigameTriggerMode = "every-n-questions" | "class-sprint"

export interface MinigameSessionOptions {
  selection: MinigameSelectionMode
  trigger: MinigameTriggerMode
  everyNQuestions?: number
  sprintDurationSec?: number
  sprintGoal?: number
  totalRounds?: number
  practiceMinigameId?: string
  gameSettings?: MinigameSettingsValues
}

export interface QuizPlayerStat {
  clientId: string
  username: string
  correctCount: number
  wrongCount: number
  points: number
}

export interface SessionAward {
  id: string
  source: "quiz" | "minigame"
  gameName?: string
  title: string
  subtitle?: string
  icon: string
  winners: MinigameAwardWinner[]
}

export type LobbyPollKind = "mode" | "minigame"

export interface LobbyPollOptionInput {
  id: string
  label: string
}

export interface LobbyPollOption {
  id: string
  label: string
  votes: number
}

export interface LobbyPollState {
  id: string
  kind: LobbyPollKind
  title: string
  options: LobbyPollOption[]
  totalVotes: number
  totalPlayers: number
  myVoteOptionId?: string | null
}

export interface JoinUrlInfo {
  publicJoinUrl?: string
  lanIp?: string
}

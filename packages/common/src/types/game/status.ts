import type {
  MinigamePlayer,
  MinigameRoundResult,
  MinigameTutorialStep,
  Player,
  PracticeProgress,
  QuestionMedia,
  QuestionOptions,
  QuestionType,
  QuizPlayerStat,
  RacePenaltyMode,
  RacePlayerProgress,
  RacePromptDirection,
  RaceRoundSummary,
  SessionAward,
  TeamId,
  TeamStanding,
} from "@razzia/common/types/game"

export const STATUS = {
  SHOW_ROOM: "SHOW_ROOM",
  SHOW_START: "SHOW_START",
  SHOW_QUESTION: "SHOW_QUESTION",
  BUILD_SENTENCE: "BUILD_SENTENCE",
  SHOW_RESULT: "SHOW_RESULT",
  SHOW_RESPONSES: "SHOW_RESPONSES",
  SHOW_LEADERBOARD: "SHOW_LEADERBOARD",
  FINISHED: "FINISHED",
  WAIT: "WAIT",
  PRACTICE_PROGRESS: "PRACTICE_PROGRESS",
  SPRINT_PROGRESS: "SPRINT_PROGRESS",
  RACE_PROGRESS: "RACE_PROGRESS",
  MINIGAME_INTRO: "MINIGAME_INTRO",
  MINIGAME_ACTIVE: "MINIGAME_ACTIVE",
  MINIGAME_SUMMARY: "MINIGAME_SUMMARY",
} as const

export type Status = (typeof STATUS)[keyof typeof STATUS]

export interface CommonStatusDataMap {
  SHOW_START: { time: number; subject: string }
  SHOW_QUESTION: {
    questionType?: QuestionType
    prompt: string
    scrambledChunks?: string[]
    media?: QuestionMedia
    cooldown: number
  }
  BUILD_SENTENCE: {
    questionType?: QuestionType
    prompt: string
    scrambledChunks?: string[]
    correctChunks?: string[]
    answers?: string[]
    options?: QuestionOptions
    media?: QuestionMedia
    time: number
    totalPlayer: number
    questionIndex: number
    easyMode?: boolean
    sprintMode?: boolean
    practiceMinigameId?: string | null
    raceMode?: boolean
    raceProgress?: number
    raceGoal?: number
    raceRank?: number
    raceTotalPlayers?: number
    racePenaltyMode?: RacePenaltyMode
    raceRound?: number
    raceCardId?: number
  }
  SHOW_RESULT: {
    questionType?: QuestionType
    correct: boolean
    message: string
    points: number
    myPoints: number
    rank: number
    aheadOfMe: string | null
    submittedChunks?: string[]
    correctChunks?: string[]
    answers?: string[]
    submittedAnswerIds?: number[]
    correctAnswerIds?: number[]
    teamId?: TeamId
    teamRank?: number
    teamPoints?: number
    raceMode?: boolean
    raceProgress?: number
    raceGoal?: number
    raceReset?: boolean
    racePenaltyMode?: RacePenaltyMode
  }
  WAIT: {
    text: string
    correctSentences?: string[]
    raceFinishedRank?: number
    raceGoal?: number
    raceFinishTimeMs?: number
    raceWinnersFilled?: number
    raceWinnerTarget?: number
  }
  FINISHED: {
    subject: string
    top: Array<Pick<Player, "username" | "points" | "avatar" | "accessory">>
    rank?: number
    practiceTime?: number
    practiceSessionEnded?: boolean
    practiceMinigameId?: string | null
    quizStats?: QuizPlayerStat[]
    awards?: SessionAward[]
    playerStats?: Record<string, Record<string, string | number>>
    teamTop?: TeamStanding[]
    teamId?: TeamId
    teamRank?: number
    teamPoints?: number
    raceSummary?: RaceRoundSummary
    raceCanStartNext?: boolean
    raceFinishRank?: number | null
    raceProgress?: number
    raceGoal?: number
  }
  MINIGAME_INTRO: {
    minigameId: string
    name: string
    icon: string
    description: string
    roundNumber: number
    countdownSec: number
    tutorial?: readonly MinigameTutorialStep[]
  }
  MINIGAME_ACTIVE: {
    minigameId: string
    name: string
    roundNumber: number
    players: MinigamePlayer[]
    isPractice?: boolean
  }
  MINIGAME_SUMMARY: {
    minigameId: string
    name: string
    roundNumber: number
    result: MinigameRoundResult
  }
}

interface ManagerExtraStatus {
  SHOW_ROOM: {
    text: string
    inviteCode?: string
    locked?: boolean
    canReverseRace?: boolean
    publicJoinUrl?: string
    lanIp?: string
  }
  SHOW_RESPONSES: {
    questionType?: QuestionType
    prompt: string
    media?: QuestionMedia
    correctCount: number
    totalCount: number
    correctSentence?: string
    scrambledChunks?: string[]
    answers?: string[]
    solutions?: number[]
    responses?: Record<number, number>
  }
  SHOW_LEADERBOARD: {
    oldLeaderboard: Player[]
    leaderboard: Player[]
    oldTeamLeaderboard?: TeamStanding[]
    teamLeaderboard?: TeamStanding[]
  }
  PRACTICE_PROGRESS: {
    students: PracticeProgress[]
    subject: string
    practiceMinigameId?: string
  }
  SPRINT_PROGRESS: {
    roundNumber: number
    totalRounds: number
    current: number
    goal: number
    remainingSec: number
    durationSec: number
    status: "active" | "unlocked" | "failed"
    recentSolver?: string
    endingSession?: boolean
  }
  RACE_PROGRESS: {
    subject: string
    raceRound: number
    goal: number
    penaltyMode: RacePenaltyMode
    direction: RacePromptDirection
    winnerTarget: number
    winnersFilled: number
    startedAt: number
    players: RacePlayerProgress[]
  }
}

export type PlayerStatusDataMap = CommonStatusDataMap

export type ManagerStatusDataMap = CommonStatusDataMap & ManagerExtraStatus

export type StatusDataMap = PlayerStatusDataMap & ManagerExtraStatus

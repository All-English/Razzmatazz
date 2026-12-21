import type {
  MinigamePlayer,
  MinigameRoundResult,
  Player,
  PracticeProgress,
  QuestionMedia,
  QuizPlayerStat,
  SessionAward,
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
  MINIGAME_INTRO: "MINIGAME_INTRO",
  MINIGAME_ACTIVE: "MINIGAME_ACTIVE",
  MINIGAME_SUMMARY: "MINIGAME_SUMMARY",
} as const

export type Status = (typeof STATUS)[keyof typeof STATUS]

export interface CommonStatusDataMap {
  SHOW_START: { time: number; subject: string }
  SHOW_QUESTION: {
    prompt: string
    scrambledChunks: string[]
    media?: QuestionMedia
    cooldown: number
  }
  BUILD_SENTENCE: {
    prompt: string
    scrambledChunks: string[]
    media?: QuestionMedia
    time: number
    totalPlayer: number
    questionIndex: number
    correctChunks: string[]
    easyMode?: boolean
    sprintMode?: boolean
  }
  SHOW_RESULT: {
    correct: boolean
    message: string
    points: number
    myPoints: number
    rank: number
    aheadOfMe: string | null
    submittedChunks: string[]
    correctChunks: string[]
  }
  WAIT: { text: string; correctSentences?: string[] }
  FINISHED: {
    subject: string
    top: Array<Pick<Player, "username" | "points" | "avatar" | "accessory">>
    rank?: number
    practiceTime?: number
    practiceSessionEnded?: boolean
    quizStats?: QuizPlayerStat[]
    awards?: SessionAward[]
    playerStats?: Record<string, Record<string, string | number>>
  }
  MINIGAME_INTRO: {
    minigameId: string
    name: string
    icon: string
    description: string
    roundNumber: number
    countdownSec: number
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
  SHOW_ROOM: { text: string; inviteCode?: string }
  SHOW_RESPONSES: {
    prompt: string
    correctSentence: string
    scrambledChunks: string[]
    media?: QuestionMedia
    correctCount: number
    totalCount: number
  }
  SHOW_LEADERBOARD: { oldLeaderboard: Player[]; leaderboard: Player[] }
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
}

export type PlayerStatusDataMap = CommonStatusDataMap

export type ManagerStatusDataMap = CommonStatusDataMap & ManagerExtraStatus

export type StatusDataMap = PlayerStatusDataMap & ManagerExtraStatus

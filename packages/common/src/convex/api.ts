import type { GameMode } from "@razzia/common/types/game"
import { makeFunctionReference } from "convex/server"

type ToConvexArgs<T> = { [K in keyof T]: T[K] }

export interface WorkspaceCredentials {
  syncCode: string
  pin?: string
}

export type WorkspaceAuthArgs = ToConvexArgs<
  WorkspaceCredentials & {
    origin?: string
  }
>

export type WorkspaceAuthErrorCode =
  | "FORBIDDEN_ORIGIN"
  | "INVALID_CODE"
  | "NOT_FOUND"
  | "INVALID_PIN"
  | "INVALID_CREDENTIALS"
  | "RATE_LIMITED"

export type CreateWorkspaceErrorCode =
  WorkspaceAuthErrorCode | "ALREADY_TAKEN" | "ALREADY_EXISTS"

export type WorkspaceAuthResult =
  | { ok: true; normalizedCode: string }
  | { ok: false; errorCode: WorkspaceAuthErrorCode; message: string }

export type CreateWorkspaceResult =
  | {
      ok: true
      normalizedCode?: string
      snapshot?: { syncCode: string }
    }
  | { ok: false; errorCode: CreateWorkspaceErrorCode; message: string }
  | { normalizedCode: string }

export interface ConvexQuizDoc {
  id: string
  subject: string
  questionCount: number
  hasMismatch: boolean
  folder: string
  favorite: boolean
  updatedAt: number
  deletedAt: number | null
}

export interface ConvexQuizDetail {
  id: string
  subject: string
  questionsJson: string
  folder: string
  favorite: boolean
  updatedAt: number
}

export interface ConvexResultDoc {
  id: string
  quizId?: string
  subject: string
  date: string
  playedAt: number
  mode: GameMode
  playerCount: number
}

export interface RazzmatazzSettings {
  theme?: "system" | "light" | "dark"
  language?: string
  showPracticeProgress?: boolean
  defaultGameMode?: GameMode
  aiProvider?: "gemini" | "chatgpt"
  aiModelGemini?: string
  aiModelOpenai?: string
  updatedAt: number
}

export interface ConvexUpdateSettingsArgs {
  theme?: "system" | "light" | "dark"
  language?: string | null
  showPracticeProgress?: boolean
  defaultGameMode?: GameMode
  aiProvider?: "gemini" | "chatgpt"
  aiModelGemini?: string | null
  aiModelOpenai?: string | null
}

export interface RazzmatazzDashboardData {
  quizz: ConvexQuizDoc[]
  trash: ConvexQuizDoc[]
  folders: string[]
  results: ConvexResultDoc[]
  settings: RazzmatazzSettings | null
}

export const razzmatazzApi = {
  verifyWorkspace: makeFunctionReference<
    "query",
    WorkspaceAuthArgs,
    WorkspaceAuthResult
  >("razzmatazz:verifyWorkspace"),

  getDashboard: makeFunctionReference<
    "query",
    WorkspaceAuthArgs,
    RazzmatazzDashboardData
  >("razzmatazz:getDashboard"),

  getQuiz: makeFunctionReference<
    "query",
    WorkspaceAuthArgs & { id: string; includeDeleted?: boolean },
    ConvexQuizDetail | null
  >("razzmatazz:getQuiz"),

  getResult: makeFunctionReference<
    "query",
    WorkspaceAuthArgs & { id: string },
    { resultJson: string } | null
  >("razzmatazz:getResult"),

  createQuiz: makeFunctionReference<
    "mutation",
    WorkspaceAuthArgs & {
      subject: string
      questionsJson: string
      questionCount?: number
      hasMismatch?: boolean
      folder?: string
      favorite?: boolean
    },
    { id: string }
  >("razzmatazz:createQuiz"),

  updateQuiz: makeFunctionReference<
    "mutation",
    WorkspaceAuthArgs & {
      id: string
      subject: string
      questionsJson: string
      questionCount?: number
      hasMismatch?: boolean
      folder?: string
      favorite?: boolean
    },
    { id: string }
  >("razzmatazz:updateQuiz"),

  moveQuizzes: makeFunctionReference<
    "mutation",
    WorkspaceAuthArgs & { ids: string[]; folder: string },
    { updatedCount: number }
  >("razzmatazz:moveQuizzes"),

  toggleFavorite: makeFunctionReference<
    "mutation",
    WorkspaceAuthArgs & { ids: string[] },
    { updatedCount: number }
  >("razzmatazz:toggleFavorite"),

  softDeleteQuizzes: makeFunctionReference<
    "mutation",
    WorkspaceAuthArgs & { ids: string[] },
    { updatedCount: number }
  >("razzmatazz:softDeleteQuizzes"),

  restoreQuizzes: makeFunctionReference<
    "mutation",
    WorkspaceAuthArgs & { ids: string[] },
    { updatedCount: number }
  >("razzmatazz:restoreQuizzes"),

  permanentDeleteQuizzes: makeFunctionReference<
    "mutation",
    WorkspaceAuthArgs & { ids: string[] },
    { deletedCount: number }
  >("razzmatazz:permanentDeleteQuizzes"),

  duplicateQuiz: makeFunctionReference<
    "mutation",
    WorkspaceAuthArgs & { id: string },
    { id: string }
  >("razzmatazz:duplicateQuiz"),

  combineQuizzes: makeFunctionReference<
    "mutation",
    WorkspaceAuthArgs & { ids: string[]; subject: string; folder?: string },
    { id: string }
  >("razzmatazz:combineQuizzes"),

  createFolder: makeFunctionReference<
    "mutation",
    WorkspaceAuthArgs & { name: string },
    { created: boolean; path: string }
  >("razzmatazz:createFolder"),

  renameFolder: makeFunctionReference<
    "mutation",
    WorkspaceAuthArgs & { oldName: string; newName: string },
    { renamedFolders: number; updatedQuizzes: number }
  >("razzmatazz:renameFolder"),

  deleteFolder: makeFunctionReference<
    "mutation",
    WorkspaceAuthArgs & { name: string },
    { deletedFolders: number; trashedQuizzes: number }
  >("razzmatazz:deleteFolder"),

  saveResult: makeFunctionReference<
    "mutation",
    WorkspaceAuthArgs & {
      id: string
      quizId?: string
      subject: string
      date: string
      playedAt: number
      mode: GameMode
      playerCount: number
      resultJson: string
    },
    { id: string }
  >("razzmatazz:saveResult"),

  deleteResult: makeFunctionReference<
    "mutation",
    WorkspaceAuthArgs & { id: string },
    { deleted: boolean }
  >("razzmatazz:deleteResult"),

  updateSettings: makeFunctionReference<
    "mutation",
    ToConvexArgs<WorkspaceAuthArgs & ConvexUpdateSettingsArgs>,
    RazzmatazzSettings
  >("razzmatazz:updateSettings"),
} as const

export const syncApi = {
  createWorkspace: makeFunctionReference<
    "mutation",
    WorkspaceAuthArgs,
    CreateWorkspaceResult
  >("sync:createWorkspace"),

  verifyWorkspaceAuth: makeFunctionReference<
    "mutation",
    WorkspaceAuthArgs,
    WorkspaceAuthResult
  >("sync:verifyWorkspaceAuth"),
} as const

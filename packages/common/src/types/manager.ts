import type { GameResultMeta, QuizzMeta } from "@razzia/common/types/game"

export interface ManagerConfig {
  quizz: QuizzMeta[]
  results: GameResultMeta[]
  // User-created folder names
  folders: string[]
  // Soft-deleted quizzes
  trash: QuizzMeta[]
  // If the manager has an active game
  activeGameId?: string
}

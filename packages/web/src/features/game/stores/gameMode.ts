import type {
  GameMode,
  MinigameSessionOptions,
} from "@razzia/common/types/game"
import { create } from "zustand"

interface GameModeStore {
  mode: GameMode
  minigameOptions: MinigameSessionOptions | null
  timeLimitMin: number | null
  setMode: (_mode: GameMode) => void
  setMinigameOptions: (_options: MinigameSessionOptions | null) => void
  setTimeLimitMin: (_minutes: number | null) => void
}

export const useGameModeStore = create<GameModeStore>((set) => ({
  mode: "practice",
  minigameOptions: null,
  timeLimitMin: null,
  setMode: (mode) => set({ mode }),
  setMinigameOptions: (minigameOptions) => set({ minigameOptions }),
  setTimeLimitMin: (timeLimitMin) => set({ timeLimitMin }),
}))

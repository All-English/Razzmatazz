import type {
  GameMode,
  MinigameSessionOptions,
} from "@razzia/common/types/game"
import { create } from "zustand"

interface GameModeStore {
  mode: GameMode
  minigameOptions: MinigameSessionOptions | null
  setMode: (_mode: GameMode) => void
  setMinigameOptions: (_options: MinigameSessionOptions | null) => void
}

export const useGameModeStore = create<GameModeStore>((set) => ({
  mode: "practice",
  minigameOptions: null,
  setMode: (mode) => set({ mode }),
  setMinigameOptions: (minigameOptions) => set({ minigameOptions }),
}))

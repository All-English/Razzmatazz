import type {
  GameMode,
  MinigameSessionOptions,
  MinigameSettingsValues,
  MinigameSettingValue,
} from "@razzia/common/types/game"
import { create } from "zustand"

interface GameModeStore {
  mode: GameMode
  minigameOptions: MinigameSessionOptions | null
  timeLimitMin: number | null
  gameSettingsById: Record<string, MinigameSettingsValues>
  setMode: (_mode: GameMode) => void
  setMinigameOptions: (_options: MinigameSessionOptions | null) => void
  setTimeLimitMin: (_minutes: number | null) => void
  setGameSetting: (
    _gameId: string,
    _settingId: string,
    _value: MinigameSettingValue,
  ) => void
}

export const useGameModeStore = create<GameModeStore>((set) => ({
  mode: "practice",
  minigameOptions: null,
  timeLimitMin: null,
  gameSettingsById: {},
  setMode: (mode) => set({ mode }),
  setMinigameOptions: (minigameOptions) => set({ minigameOptions }),
  setTimeLimitMin: (timeLimitMin) => set({ timeLimitMin }),
  setGameSetting: (gameId, settingId, value) =>
    set((state) => ({
      gameSettingsById: {
        ...state.gameSettingsById,
        [gameId]: {
          ...state.gameSettingsById[gameId],
          [settingId]: value,
        },
      },
    })),
}))

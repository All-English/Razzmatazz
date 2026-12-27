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
  shuffle: boolean
  easyMode: boolean
  autoAdvance: boolean
  isLimitEnabled: boolean
  startIndex: number
  endIndex: number
  rangeQuizId: string | null
  setMode: (_mode: GameMode) => void
  setMinigameOptions: (_options: MinigameSessionOptions | null) => void
  setTimeLimitMin: (_minutes: number | null) => void
  setGameSetting: (
    _gameId: string,
    _settingId: string,
    _value: MinigameSettingValue,
  ) => void
  setShuffle: (_shuffle: boolean) => void
  setEasyMode: (_easyMode: boolean) => void
  setAutoAdvance: (_autoAdvance: boolean) => void
  setIsLimitEnabled: (_enabled: boolean) => void
  setStartIndex: (_index: number) => void
  setEndIndex: (_index: number) => void
  setRangeQuizId: (_quizId: string | null) => void
  resetRangeForQuiz: (_quizId: string | null, _questionCount: number) => void
}

export const useGameModeStore = create<GameModeStore>((set) => ({
  mode: "practice",
  minigameOptions: null,
  timeLimitMin: null,
  gameSettingsById: {},
  shuffle: false,
  easyMode: false,
  autoAdvance: false,
  isLimitEnabled: false,
  startIndex: 1,
  endIndex: 1,
  rangeQuizId: null,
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
  setShuffle: (shuffle) => set({ shuffle }),
  setEasyMode: (easyMode) => set({ easyMode }),
  setAutoAdvance: (autoAdvance) => set({ autoAdvance }),
  setIsLimitEnabled: (isLimitEnabled) => set({ isLimitEnabled }),
  setStartIndex: (startIndex) => set({ startIndex }),
  setEndIndex: (endIndex) => set({ endIndex }),
  setRangeQuizId: (rangeQuizId) => set({ rangeQuizId }),
  resetRangeForQuiz: (quizId, questionCount) =>
    set({
      rangeQuizId: quizId,
      isLimitEnabled: false,
      startIndex: 1,
      endIndex: Math.max(1, questionCount),
    }),
}))

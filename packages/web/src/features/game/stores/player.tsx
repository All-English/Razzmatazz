import type {
  LobbyPollState,
  TeamConfig,
  TeamId,
} from "@razzia/common/types/game"
import { DEFAULT_TEAM_CONFIG } from "@razzia/common/utils/teams"
import type { StatusDataMap } from "@razzia/common/types/game/status"
import {
  createStatus,
  type Status,
} from "@razzia/web/features/game/utils/createStatus"
import { create } from "zustand"

interface PlayerState {
  username?: string
  points?: number
  practiceRound?: number
  avatar?: string
  accessory?: string
  ready?: boolean
  teamId?: TeamId
}

interface PlayerStore<T> {
  gameId: string | null
  inviteCode: string | null
  player: PlayerState | null
  status: Status<T> | null
  lobbyPoll: LobbyPollState | null
  teamConfig: TeamConfig
  practiceMinigameId: string | null
  bestPracticeTime: number | null
  bestPracticeScore: number | null
  practiceHistory: Array<{ round: number; score: number; time: number }>

  setGameId: (gameId: string | null) => void
  setInviteCode: (inviteCode: string | null) => void

  setPlayer: (state: PlayerState) => void
  login: (username: string) => void
  join: (gameId: string) => void
  updatePoints: (points: number) => void

  setStatus: <K extends keyof T>(name: K, data: T[K]) => void
  setLobbyPoll: (_poll: LobbyPollState | null) => void
  setMyPollVote: (_pollId: string, _optionId: string) => void
  setTeamConfig: (_config: TeamConfig) => void
  setPracticeMinigameId: (practiceMinigameId: string | null) => void
  setBestPracticeTime: (bestPracticeTime: number | null) => void
  setBestPracticeScore: (bestPracticeScore: number | null) => void
  addPracticeRun: (run: { round: number; score: number; time: number }) => void
  resetPracticeStats: () => void

  reset: () => void
}

const initialState = {
  gameId: null,
  inviteCode: null,
  player: null,
  status: null,
  lobbyPoll: null,
  teamConfig: { ...DEFAULT_TEAM_CONFIG },
  practiceMinigameId: null,
  bestPracticeTime: null,
  bestPracticeScore: null,
  practiceHistory: [],
}

export const usePlayerStore = create<PlayerStore<StatusDataMap>>((set) => ({
  ...initialState,

  setGameId: (gameId) => set({ gameId }),
  setInviteCode: (inviteCode) => set({ inviteCode }),

  setPlayer: (player: PlayerState) => set({ player }),
  login: (username) =>
    set((state) => ({
      player: { ...state.player, username },
    })),

  join: (gameId) => {
    set((state) => ({
      gameId,
      player: { ...state.player, points: 0 },
    }))
  },

  updatePoints: (points) =>
    set((state) => ({
      player: { ...state.player, points },
    })),

  setStatus: (name, data) => set({ status: createStatus(name, data) }),
  setLobbyPoll: (poll) =>
    set((state) => {
      if (poll === null) {
        return { lobbyPoll: null }
      }

      if (poll.myVoteOptionId !== undefined) {
        return { lobbyPoll: poll }
      }

      const preservedVote =
        state.lobbyPoll?.id === poll.id
          ? (state.lobbyPoll.myVoteOptionId ?? null)
          : null

      return {
        lobbyPoll: {
          ...poll,
          myVoteOptionId: preservedVote,
        },
      }
    }),
  setMyPollVote: (pollId, optionId) =>
    set((state) => {
      if (state.lobbyPoll?.id !== pollId) {
        return state
      }

      return {
        lobbyPoll: {
          ...state.lobbyPoll,
          myVoteOptionId: optionId,
        },
      }
    }),
  setTeamConfig: (teamConfig) => set({ teamConfig }),
  setPracticeMinigameId: (practiceMinigameId) => set({ practiceMinigameId }),
  setBestPracticeTime: (bestPracticeTime) => set({ bestPracticeTime }),
  setBestPracticeScore: (bestPracticeScore) => set({ bestPracticeScore }),
  addPracticeRun: (run) =>
    set((state) => ({
      practiceHistory: [...state.practiceHistory, run],
    })),

  resetPracticeStats: () =>
    set({
      practiceHistory: [],
      bestPracticeTime: null,
      bestPracticeScore: null,
    }),

  reset: () => set(initialState),
}))

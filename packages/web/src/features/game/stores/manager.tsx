import type {
  LobbyPollState,
  Player,
  SessionTimerState,
} from "@razzia/common/types/game"
import type { StatusDataMap } from "@razzia/common/types/game/status"
import type { ManagerConfig } from "@razzia/common/types/manager"
import {
  createStatus,
  type Status,
} from "@razzia/web/features/game/utils/createStatus"
import { create } from "zustand"

interface ManagerStore<T> {
  config: ManagerConfig | null
  activeQuizzId: string | null

  gameId: string | null
  inviteCode: string | null
  status: Status<T> | null
  players: Player[]
  sessionTimer: SessionTimerState | null
  lobbyPoll: LobbyPollState | null

  setConfig: (_config: ManagerConfig) => void
  setActiveQuizzId: (_id: string | null) => void
  setGameId: (_gameId: string | null) => void
  setInviteCode: (_inviteCode: string | null) => void
  setStatus: <K extends keyof T>(_name: K, _data: T[K]) => void
  resetStatus: () => void
  setPlayers: (_players: Player[]) => void
  setSessionTimer: (_timer: SessionTimerState | null) => void
  setLobbyPoll: (_poll: LobbyPollState | null) => void

  reset: () => void
}

const initialState = {
  config: null,
  activeQuizzId: null,
  gameId: null,
  inviteCode: null,
  status: null,
  players: [],
  sessionTimer: null,
  lobbyPoll: null,
}

export const useManagerStore = create<ManagerStore<StatusDataMap>>((set) => ({
  ...initialState,

  setConfig: (config) => set({ config }),
  setActiveQuizzId: (activeQuizzId) => set({ activeQuizzId }),

  setGameId: (gameId) => set({ gameId }),
  setInviteCode: (inviteCode) => set({ inviteCode }),

  setStatus: (name, data) => set({ status: createStatus(name, data) }),
  resetStatus: () => set({ status: null }),

  setPlayers: (players) => set({ players }),
  setSessionTimer: (sessionTimer) => set({ sessionTimer }),
  setLobbyPoll: (lobbyPoll) => set({ lobbyPoll }),

  reset: () => set(initialState),
}))

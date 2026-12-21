import { create } from "zustand"

const STORAGE_KEY = "razzia_audio_settings"

interface HowlerGlobalLike {
  volume?: (vol?: number) => number | void
  mute?: (muted?: boolean) => void
}

interface PersistedAudioState {
  volume: number
  muted: boolean
  lastNonZeroVolume: number
}

interface AudioStore extends PersistedAudioState {
  setVolume: (_nextVolume: number) => void
  toggleMute: () => void
  syncHowler: () => void
}

const DEFAULT_AUDIO_STATE: PersistedAudioState = {
  volume: 1,
  muted: false,
  lastNonZeroVolume: 1,
}

const clampVolume = (value: number): number => {
  if (!Number.isFinite(value)) return 1
  return Math.min(1, Math.max(0, value))
}

export const applyAudioToHowler = (volume: number, muted: boolean) => {
  if (typeof window === "undefined") return
  const howler = (window as unknown as { Howler?: HowlerGlobalLike }).Howler
  if (!howler) return
  const clamped = clampVolume(volume)
  // Apply volume first because Howler's volume() returns early while muted,
  // whereas mute(false) applies _volume to masterGain.
  howler.volume?.(clamped)
  howler.mute?.(muted || clamped === 0)
}

const loadSavedAudio = (): PersistedAudioState => {
  if (typeof window === "undefined") return DEFAULT_AUDIO_STATE
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_AUDIO_STATE
    const parsed = JSON.parse(raw) as Partial<PersistedAudioState>
    const volume =
      typeof parsed.volume === "number" &&
      Number.isFinite(parsed.volume) &&
      parsed.volume >= 0 &&
      parsed.volume <= 1
        ? parsed.volume
        : DEFAULT_AUDIO_STATE.volume
    const muted =
      typeof parsed.muted === "boolean"
        ? parsed.muted
        : DEFAULT_AUDIO_STATE.muted
    const lastNonZeroVolume =
      typeof parsed.lastNonZeroVolume === "number" &&
      Number.isFinite(parsed.lastNonZeroVolume) &&
      parsed.lastNonZeroVolume > 0 &&
      parsed.lastNonZeroVolume <= 1
        ? parsed.lastNonZeroVolume
        : volume > 0
          ? volume
          : 1
    return { volume, muted, lastNonZeroVolume }
  } catch {
    return DEFAULT_AUDIO_STATE
  }
}

const saveAudio = (state: PersistedAudioState) => {
  if (typeof window === "undefined") return
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {
    // Ignore storage write errors (e.g., private browsing or quota limits)
  }
}

const initialState = loadSavedAudio()

export const useAudioStore = create<AudioStore>((set, get) => ({
  ...initialState,
  setVolume: (nextVolume) => {
    const clamped = clampVolume(nextVolume)
    const current = get()
    const nextState: PersistedAudioState =
      clamped > 0
        ? { volume: clamped, muted: false, lastNonZeroVolume: clamped }
        : {
            volume: 0,
            muted: true,
            lastNonZeroVolume: current.lastNonZeroVolume,
          }
    set(nextState)
    saveAudio(nextState)
    applyAudioToHowler(nextState.volume, nextState.muted)
  },
  toggleMute: () => {
    const { volume, muted, lastNonZeroVolume } = get()
    const isEffectivelyMuted = muted || volume === 0
    if (isEffectivelyMuted) {
      const restored =
        volume > 0 ? volume : lastNonZeroVolume > 0 ? lastNonZeroVolume : 0.5
      const nextState: PersistedAudioState = {
        volume: restored,
        muted: false,
        lastNonZeroVolume: restored,
      }
      set(nextState)
      saveAudio(nextState)
      applyAudioToHowler(restored, false)
    } else {
      const prevNonZero = volume > 0 ? volume : lastNonZeroVolume
      const nextState: PersistedAudioState = {
        volume,
        muted: true,
        lastNonZeroVolume: prevNonZero,
      }
      set(nextState)
      saveAudio(nextState)
      applyAudioToHowler(volume, true)
    }
  },
  syncHowler: () => {
    const { volume, muted } = get()
    applyAudioToHowler(volume, muted)
  },
}))

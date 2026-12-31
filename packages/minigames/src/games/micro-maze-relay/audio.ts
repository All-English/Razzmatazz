import { useCallback, useEffect, useRef, useState } from "react"

export type MazeRelaySfxKey =
  | "countdown-tick"
  | "countdown-go"
  | "key-pickup"
  | "gate-unlock"
  | "speed-boost"
  | "stage-clear"
  | "finish-fanfare"
  | "celebrate"

interface AudioSettings {
  volume: number
  muted: boolean
  lastNonZeroVolume: number
}

const AUDIO_SETTINGS_KEY = "razzia_audio_settings"
const BGM_URL = "/sounds/micro-maze-relay/bgm.mp3"
const BGM_VOLUME_SCALE = 0.34
const SFX_VOLUME_SCALE = 0.85
const BGM_DUCK_FACTOR = 0.38
const PRIORITY_GUARD_MS = 300
const MAX_CONCURRENT_SFX = 5

const SFX_KEYS: readonly MazeRelaySfxKey[] = [
  "countdown-tick",
  "countdown-go",
  "key-pickup",
  "gate-unlock",
  "speed-boost",
  "stage-clear",
  "finish-fanfare",
  "celebrate",
]

const SFX_POOL_SIZES: Record<MazeRelaySfxKey, number> = {
  "countdown-tick": 2,
  "countdown-go": 1,
  "key-pickup": 2,
  "gate-unlock": 2,
  "speed-boost": 2,
  "stage-clear": 2,
  "finish-fanfare": 1,
  celebrate: 1,
}

const SFX_COOLDOWNS_MS: Record<MazeRelaySfxKey, number> = {
  "countdown-tick": 100,
  "countdown-go": 140,
  "key-pickup": 120,
  "gate-unlock": 110,
  "speed-boost": 130,
  "stage-clear": 110,
  "finish-fanfare": 140,
  celebrate: 140,
}

// Higher numbers protect important alerts from being drowned out by frequent pickups.
const SFX_PRIORITIES: Record<MazeRelaySfxKey, number> = {
  "key-pickup": 1,
  "speed-boost": 1,
  "gate-unlock": 2,
  "stage-clear": 2,
  "countdown-tick": 3,
  "countdown-go": 3,
  "finish-fanfare": 4,
  celebrate: 4,
}

const SFX_DUCK_MS: Partial<Record<MazeRelaySfxKey, number>> = {
  "stage-clear": 220,
  "countdown-go": 260,
  "finish-fanfare": 440,
  celebrate: 520,
}

const SFX_GAIN: Record<MazeRelaySfxKey, number> = {
  "countdown-tick": 0.78,
  "countdown-go": 0.9,
  "key-pickup": 0.72,
  "gate-unlock": 0.85,
  "speed-boost": 0.7,
  "stage-clear": 0.88,
  "finish-fanfare": 0.96,
  celebrate: 0.96,
}

const clampUnit = (value: number): number => Math.min(1, Math.max(0, value))

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null

const readAudioSettings = (): AudioSettings => {
  if (typeof window === "undefined") {
    return { volume: 1, muted: false, lastNonZeroVolume: 1 }
  }

  try {
    const raw = window.localStorage.getItem(AUDIO_SETTINGS_KEY)

    if (!raw) {
      return { volume: 1, muted: false, lastNonZeroVolume: 1 }
    }

    const parsed: unknown = JSON.parse(raw)

    if (!isRecord(parsed)) {
      return { volume: 1, muted: false, lastNonZeroVolume: 1 }
    }

    const rawVol = parsed.volume
    const volume =
      typeof rawVol === "number" &&
      Number.isFinite(rawVol) &&
      rawVol >= 0 &&
      rawVol <= 1
        ? rawVol
        : 1
    const muted = typeof parsed.muted === "boolean" ? parsed.muted : false
    const rawLast = parsed.lastNonZeroVolume
    const fallbackLast = volume > 0 ? volume : 1
    const lastNonZeroVolume =
      typeof rawLast === "number" &&
      Number.isFinite(rawLast) &&
      rawLast > 0 &&
      rawLast <= 1
        ? rawLast
        : fallbackLast

    return { volume, muted, lastNonZeroVolume }
  } catch {
    return { volume: 1, muted: false, lastNonZeroVolume: 1 }
  }
}

const persistAudioSettings = (next: AudioSettings): void => {
  if (typeof window === "undefined") {
    return
  }

  try {
    const raw = window.localStorage.getItem(AUDIO_SETTINGS_KEY)
    const parsed: unknown = raw ? JSON.parse(raw) : {}
    const base = isRecord(parsed) ? parsed : {}
    const nextRecord = {
      ...base,
      volume: next.volume,
      muted: next.muted,
      lastNonZeroVolume: next.lastNonZeroVolume,
    }

    window.localStorage.setItem(AUDIO_SETTINGS_KEY, JSON.stringify(nextRecord))
  } catch {
    // Ignore storage write failures in private or restricted sessions
  }
}

const countActiveVoices = (
  poolMap: Map<MazeRelaySfxKey, HTMLAudioElement[]>,
): number => {
  let count = 0

  for (const copies of poolMap.values()) {
    for (const el of copies) {
      if (!el.paused && !el.ended) {
        count += 1
      }
    }
  }

  return count
}

const pickPoolElement = (
  pool: readonly HTMLAudioElement[],
): HTMLAudioElement | undefined => {
  const idle = pool.find((el) => el.paused || el.ended)

  if (idle) {
    return idle
  }

  return pool[0]
}

export interface MazeRelayHostAudio {
  muted: boolean
  toggleMute: () => void
  playSfx: (key: MazeRelaySfxKey, playbackRate?: number) => void
  unlockBgm: () => void
}

export const useMazeRelayHostAudio = (
  active: boolean,
  finalSprint = false,
): MazeRelayHostAudio => {
  const [settings, setSettings] = useState<AudioSettings>(() =>
    readAudioSettings(),
  )
  const settingsRef = useRef<AudioSettings>(settings)
  const bgmRef = useRef<HTMLAudioElement | null>(null)
  const sfxPoolRef = useRef<Map<MazeRelaySfxKey, HTMLAudioElement[]>>(new Map())
  const lastPlayedRef = useRef<Map<MazeRelaySfxKey, number>>(new Map())
  const activePriorityRef = useRef<{ priority: number; untilMs: number }>({
    priority: -1,
    untilMs: 0,
  })
  const duckTimerRef = useRef<number | null>(null)
  const duckActiveRef = useRef(false)
  const duckUntilMsRef = useRef(0)

  useEffect(() => {
    settingsRef.current = settings
  }, [settings])

  const applyBgmVolume = useCallback(() => {
    const bgm = bgmRef.current

    if (!bgm) {
      return
    }

    const { current } = settingsRef
    const effective = current.muted ? 0 : clampUnit(current.volume)
    const duckScale = duckActiveRef.current ? BGM_DUCK_FACTOR : 1

    bgm.volume = effective * BGM_VOLUME_SCALE * duckScale
  }, [])

  useEffect(() => {
    if (typeof window === "undefined") {
      return undefined
    }

    const bgm = new Audio(BGM_URL)
    bgm.loop = true
    bgm.preload = "auto"
    bgm.onerror = () => {
      // Safe silent fallback when audio file is missing or fails to decode
    }
    bgmRef.current = bgm

    const sfxPool = new Map<MazeRelaySfxKey, HTMLAudioElement[]>()

    for (const key of SFX_KEYS) {
      const size = SFX_POOL_SIZES[key]
      const copies: HTMLAudioElement[] = []

      for (let i = 0; i < size; i += 1) {
        const el = new Audio(`/sounds/micro-maze-relay/${key}.mp3`)
        el.preload = "auto"
        el.onerror = () => {
          // Safe silent fallback when SFX file is missing or fails to decode
        }
        copies.push(el)
      }

      sfxPool.set(key, copies)
    }

    sfxPoolRef.current = sfxPool

    const handleStorage = (event: StorageEvent) => {
      if (event.key === AUDIO_SETTINGS_KEY || event.key === null) {
        setSettings(readAudioSettings())
      }
    }

    window.addEventListener("storage", handleStorage)

    return () => {
      window.removeEventListener("storage", handleStorage)

      if (duckTimerRef.current !== null) {
        window.clearTimeout(duckTimerRef.current)
        duckTimerRef.current = null
      }

      duckActiveRef.current = false
      duckUntilMsRef.current = 0
      bgm.pause()
      bgm.currentTime = 0
      bgm.src = ""
      bgmRef.current = null

      for (const copies of sfxPool.values()) {
        for (const el of copies) {
          el.pause()
          el.currentTime = 0
          el.src = ""
        }
      }

      sfxPool.clear()
      sfxPoolRef.current = new Map()
    }
  }, [])

  useEffect(() => {
    const bgm = bgmRef.current

    if (!bgm) {
      return
    }

    const effective = settings.muted ? 0 : clampUnit(settings.volume)

    applyBgmVolume()

    let rate = 1

    if (finalSprint) {
      rate = 1.12
    } else if (active) {
      rate = 1.03
    }

    bgm.playbackRate = rate

    if (effective <= 0) {
      bgm.muted = true
      bgm.pause()

      return
    }

    bgm.muted = false
    bgm.play().catch(() => undefined)
  }, [settings, active, finalSprint, applyBgmVolume])

  const triggerDuck = useCallback(
    (durationMs: number) => {
      const now = performance.now()
      const nextUntil = Math.max(duckUntilMsRef.current, now + durationMs)

      duckUntilMsRef.current = nextUntil
      duckActiveRef.current = true
      applyBgmVolume()

      if (duckTimerRef.current !== null) {
        window.clearTimeout(duckTimerRef.current)
      }

      duckTimerRef.current = window.setTimeout(() => {
        duckTimerRef.current = null
        duckUntilMsRef.current = 0
        duckActiveRef.current = false
        applyBgmVolume()
      }, Math.max(0, nextUntil - now))
    },
    [applyBgmVolume],
  )

  const playSfx = useCallback(
    (key: MazeRelaySfxKey, playbackRate = 1) => {
      const { volume, muted } = settingsRef.current

      if (muted || volume <= 0) {
        return
      }

      const now = performance.now()
      const priority = SFX_PRIORITIES[key]
      const guard = activePriorityRef.current

      if (now < guard.untilMs && priority < guard.priority) {
        return
      }

      const prev = lastPlayedRef.current.get(key) ?? -Infinity

      if (now - prev < SFX_COOLDOWNS_MS[key]) {
        return
      }

      const poolMap = sfxPoolRef.current
      const pool = poolMap.get(key)

      if (!pool || pool.length === 0) {
        return
      }

      // Skip low-priority pickups when the projector already has many overlapping SFX.
      if (
        priority < 3 &&
        countActiveVoices(poolMap) >= MAX_CONCURRENT_SFX
      ) {
        return
      }

      const el = pickPoolElement(pool)

      if (!el) {
        return
      }

      lastPlayedRef.current.set(key, now)

      if (priority >= guard.priority || now >= guard.untilMs) {
        activePriorityRef.current = {
          priority,
          untilMs: now + PRIORITY_GUARD_MS,
        }
      }

      const duckMs = SFX_DUCK_MS[key]

      if (duckMs !== undefined) {
        triggerDuck(duckMs)
      }

      el.volume = clampUnit(volume) * SFX_VOLUME_SCALE * SFX_GAIN[key]
      el.playbackRate = Math.min(1.5, Math.max(0.8, playbackRate))

      try {
        el.currentTime = 0
        el.play().catch(() => undefined)
      } catch {
        // Ignore playback errors before audio metadata is ready
      }
    },
    [triggerDuck],
  )

  const toggleMute = useCallback(() => {
    const prev = settingsRef.current
    const isEffectivelyMuted = prev.muted || prev.volume <= 0
    let restoredVolume = 1

    if (prev.volume > 0) {
      restoredVolume = prev.volume
    } else if (prev.lastNonZeroVolume > 0) {
      restoredVolume = prev.lastNonZeroVolume
    }

    const next: AudioSettings = isEffectivelyMuted
      ? {
          volume: restoredVolume,
          muted: false,
          lastNonZeroVolume: restoredVolume,
        }
      : {
          volume: prev.volume,
          muted: true,
          lastNonZeroVolume:
            prev.volume > 0 ? prev.volume : prev.lastNonZeroVolume,
        }

    settingsRef.current = next
    persistAudioSettings(next)
    setSettings(next)

    // Unlock directly inside the user gesture when unmuting (required on Safari/iPads).
    if (isEffectivelyMuted) {
      const bgm = bgmRef.current

      if (bgm !== null) {
        bgm.muted = false
        applyBgmVolume()
        bgm.play().catch(() => undefined)
      }
    }
  }, [applyBgmVolume])

  const unlockBgm = useCallback(() => {
    const bgm = bgmRef.current
    const { volume, muted } = settingsRef.current

    if (!bgm || muted || volume <= 0 || !bgm.paused) {
      return
    }

    bgm.play().catch(() => undefined)
  }, [])

  return {
    muted: settings.muted || settings.volume <= 0,
    toggleMute,
    playSfx,
    unlockBgm,
  }
}

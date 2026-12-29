import type { MinigamePlayer } from "@razzia/common/types/game"
import { useCallback, useEffect, useRef, useState } from "react"
import {
  drawAvatar,
  preloadAvatarAssets,
  useThrottledFrame,
  useVirtualThumbstick,
  VirtualThumbstickOverlay,
  type MinigameClientPlugin,
  type MinigameHostViewProps,
  type MinigamePlayerViewProps,
} from "../../sdk/client-types"
import { floorIsLavaManifest } from "./manifest"

type LavaPhase =
  "countdown" | "scramble" | "warning" | "drop" | "transition" | "celebrate"
type MapDifficulty = "standard" | "spicy" | "inferno"
type CampaignTier = 1 | 2 | 3 | 4 | 5 | 6
type HeatNumber = 1 | 2
type AvatarPoseKey = "idle" | "run" | "stumble" | "celebrate"
type GemKind = "ruby" | "gold"
type SfxKey =
  | "warning"
  | "lava-drop"
  | "splash"
  | "close-call"
  | "cheer"
  | "celebrate"
  | "gem-pickup"
  | "gold-gem-pickup"
  | "countdown-tick"
  | "countdown-go"

interface FloorIsLavaGem {
  id: number
  tile: number
  x: number
  y: number
  kind: GemKind
  value: number
}

interface FloorIsLavaAvatarFrame {
  x: number
  y: number
  facing: 1 | -1
  moving: boolean
  alive: boolean
  stumbleProgress: number | null
  eliminatedWave: number | null
  heatsSurvived: number
  roundHeatsSurvived?: number
  gemPoints?: number
  roundGemPoints?: number
}

interface FloorIsLavaFrame {
  roundNumber?: number
  campaignTier?: CampaignTier
  tierLabel?: string
  heatNumber: HeatNumber
  totalHeats: number
  totalHeatsCompleted?: number
  mapId: string
  mapName: string
  difficulty: MapDifficulty
  barriers: number[]
  phase: LavaPhase
  wave: number
  phaseTimeLeft: number
  phaseDuration: number
  timeLeft: number
  warningTiles: number[]
  lavaTiles: number[]
  gems?: FloorIsLavaGem[]
  avatars: Record<string, FloorIsLavaAvatarFrame | undefined>
}

interface TimerEvent {
  timeLeft: number
}

interface WorldPointEvent {
  id: number
  clientId: string
  username: string
  x: number
  y: number
}

interface GemPickupEvent {
  id: number
  gemId: number
  kind: GemKind
  value: number
  clientId: string
  username: string
  x: number
  y: number
}

interface GemBurnEvent {
  id: number
  gemId: number
  kind: GemKind
  x: number
  y: number
}

interface CheerEvent {
  id: number
  clientId: string
  username: string
  label: string
}

interface AudioSettings {
  volume: number
  muted: boolean
  lastNonZeroVolume: number
}

type BarrierStyle = "crystal" | "totem" | "rune"

interface MapPalette {
  stoneTop: string
  stoneTopAlt: string
  stoneBevel: string
  stoneCrack: string
  cliffFace: string
  cliffShadow: string
  barrierTop: string
  barrierFace: string
  barrierHighlight: string
  barrierStyle: BarrierStyle
  barrierBase: string
  barrierAccent: string
  barrierGlow: string
  barrierTrim: string
  magmaDeep: string
  magmaMid: string
  magmaBright: string
  magmaBubble: string
  accent: string
  miniSafe: string
  miniBarrier: string
  miniLava: string
  miniWarn: string
}

interface RenderAvatarState {
  x: number
  y: number
  facing: 1 | -1
  moving: boolean
  alive: boolean
  stumbleProgress: number | null
  syncSeq?: number
}

interface Particle {
  x: number
  y: number
  vx: number
  vy: number
  radius: number
  life: number
  maxLife: number
  color: string
  kind: "spark" | "steam" | "confetti"
  rotation: number
  spin: number
}

interface FloatingBadge {
  id: number
  x: number
  y: number
  vy: number
  text: string
  life: number
  maxLife: number
  bg: string
  border: string
  color: string
}

interface SplashRing {
  x: number
  y: number
  life: number
  maxLife: number
  color?: string
}

interface CheerPill {
  id: number
  text: string
  side: 1 | -1
  baseX: number
  y: number
  life: number
  maxLife: number
}

interface DepthItem {
  sortY: number
  kind: "barrier" | "gem" | "player"
  index: number
}

interface CameraState {
  x: number
  y: number
  zoom: number
  initialized: boolean
}

const GRID_COLS = 7
const GRID_ROWS = 5
const TILE_COUNT = GRID_COLS * GRID_ROWS
const CANVAS_WIDTH = 960
const CANVAS_HEIGHT = 640
const DEFAULT_PLAYER_VIEW_W = 440
const DEFAULT_PLAYER_VIEW_H = 440
const MIN_PLAYER_VIEW_DIM = 220
const TILE_W = 114
const TILE_H = 92
const BOARD_W = GRID_COLS * TILE_W
const BOARD_H = GRID_ROWS * TILE_H
const ORIGIN_X = (CANVAS_WIDTH - BOARD_W) / 2
const ORIGIN_Y = 98
const CLIFF_DEPTH = 44
const WALL_HEIGHT = Math.round(TILE_H * 0.3)
const AVATAR_SIZE = 70
const MAX_HOST_AVATARS = 20

const AUDIO_SETTINGS_KEY = "razzia_audio_settings"
const SFX_COOLDOWN_MS = 120
const SFX_POOL_SIZE = 2
const SFX_PRIORITY_WINDOW_MS = 180
const BGM_DUCK_FACTOR = 0.38
const DEFAULT_FALLBACK_TIME = 20
const MIN_READABLE_AVATAR_PX = 22
const FOLLOW_TARGET_AVATAR_PX = 42

const SFX_GAIN: Record<SfxKey, number> = {
  celebrate: 0.85,
  "lava-drop": 0.85,
  "countdown-go": 0.85,
  warning: 0.85,
  splash: 1.0,
  "gold-gem-pickup": 0.85,
  "close-call": 0.9,
  "gem-pickup": 0.85,
  "countdown-tick": 0.92,
  cheer: 0.9,
}

const BGM_DUCK_DURATIONS: Record<SfxKey, number> = {
  celebrate: 1200,
  "gold-gem-pickup": 620,
  "lava-drop": 560,
  "countdown-go": 560,
  warning: 260,
  splash: 260,
  "close-call": 220,
  "gem-pickup": 200,
  "countdown-tick": 180,
  cheer: 180,
}

const TIER_PLAYBACK_RATES: Record<CampaignTier, number> = {
  1: 1.0,
  2: 1.03,
  3: 1.06,
  4: 1.08,
  5: 1.1,
  6: 1.12,
}

const RIVET_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [11, -11],
  [-11, -11],
  [11, 18],
  [-11, 18],
]

const SFX_PRIORITY: Record<SfxKey, number> = {
  celebrate: 4,
  "lava-drop": 3,
  "countdown-go": 3,
  warning: 2,
  splash: 2,
  "gold-gem-pickup": 2,
  "close-call": 2,
  "gem-pickup": 1,
  "countdown-tick": 1,
  cheer: 1,
}

const DUCKING_SFX = new Set<SfxKey>([
  "warning",
  "lava-drop",
  "splash",
  "celebrate",
  "countdown-go",
  "gold-gem-pickup",
])

const CHEER_LABELS = ["GO!", "NICE!", "RUN!", "WOO!"] as const
const CHEER_COOLDOWN_MS = 600
const SFX_KEYS: SfxKey[] = [
  "warning",
  "lava-drop",
  "splash",
  "close-call",
  "cheer",
  "celebrate",
  "gem-pickup",
  "gold-gem-pickup",
  "countdown-tick",
  "countdown-go",
]

const TILE_INDICES: number[] = Array.from({ length: TILE_COUNT }, (_, i) => i)

const DEFAULT_PALETTE: MapPalette = {
  stoneTop: "#475569",
  stoneTopAlt: "#3f4d61",
  stoneBevel: "#1e293b",
  stoneCrack: "#263244",
  cliffFace: "#1c2432",
  cliffShadow: "#0b101b",
  barrierTop: "#64748b",
  barrierFace: "#2f3c4f",
  barrierHighlight: "#94a3b8",
  barrierStyle: "crystal",
  barrierBase: "#0f172a",
  barrierAccent: "#0891b2",
  barrierGlow: "#67e8f9",
  barrierTrim: "#e0f2fe",
  magmaDeep: "#450a0a",
  magmaMid: "#dc2626",
  magmaBright: "#fb923c",
  magmaBubble: "#fde047",
  accent: "#f97316",
  miniSafe: "#475569",
  miniBarrier: "#67e8f9",
  miniLava: "#ef4444",
  miniWarn: "#f59e0b",
}

const MAP_PALETTES = new Map<string, MapPalette>([
  ["obsidian-pillars", DEFAULT_PALETTE],
  [
    "basalt-spine",
    {
      stoneTop: "#4c5478",
      stoneTopAlt: "#434a6b",
      stoneBevel: "#232842",
      stoneCrack: "#2c3252",
      cliffFace: "#1d2138",
      cliffShadow: "#0f1024",
      barrierTop: "#6c76a3",
      barrierFace: "#33395c",
      barrierHighlight: "#a5b4fc",
      barrierStyle: "crystal",
      barrierBase: "#0c1f1a",
      barrierAccent: "#059669",
      barrierGlow: "#6ee7b7",
      barrierTrim: "#d1fae5",
      magmaDeep: "#2e1065",
      magmaMid: "#c2410c",
      magmaBright: "#f472b6",
      magmaBubble: "#fde68a",
      accent: "#a78bfa",
      miniSafe: "#4c5478",
      miniBarrier: "#6ee7b7",
      miniLava: "#e11d48",
      miniWarn: "#fb923c",
    },
  ],
  [
    "magma-crossroads",
    {
      stoneTop: "#64748b",
      stoneTopAlt: "#58677d",
      stoneBevel: "#334155",
      stoneCrack: "#3e4c61",
      cliffFace: "#273345",
      cliffShadow: "#131b29",
      barrierTop: "#8396ad",
      barrierFace: "#475569",
      barrierHighlight: "#cbd5e1",
      barrierStyle: "totem",
      barrierBase: "#0f766e",
      barrierAccent: "#14b8a6",
      barrierGlow: "#67e8f9",
      barrierTrim: "#facc15",
      magmaDeep: "#431407",
      magmaMid: "#ea580c",
      magmaBright: "#facc15",
      magmaBubble: "#fef08a",
      accent: "#f59e0b",
      miniSafe: "#64748b",
      miniBarrier: "#2dd4bf",
      miniLava: "#ea580c",
      miniWarn: "#facc15",
    },
  ],
  [
    "horizon-bridge",
    {
      stoneTop: "#5f7a68",
      stoneTopAlt: "#556f5e",
      stoneBevel: "#2f4336",
      stoneCrack: "#395241",
      cliffFace: "#24352a",
      cliffShadow: "#141d15",
      barrierTop: "#64748b",
      barrierFace: "#334155",
      barrierHighlight: "#94a3b8",
      barrierStyle: "totem",
      barrierBase: "#334155",
      barrierAccent: "#475569",
      barrierGlow: "#22d3ee",
      barrierTrim: "#eab308",
      magmaDeep: "#451a03",
      magmaMid: "#d97706",
      magmaBright: "#fbbf24",
      magmaBubble: "#fef3c7",
      accent: "#fbbf24",
      miniSafe: "#5f7a68",
      miniBarrier: "#94a3b8",
      miniLava: "#f59e0b",
      miniWarn: "#fde047",
    },
  ],
  [
    "corner-plaza",
    {
      stoneTop: "#6b6375",
      stoneTopAlt: "#5f5769",
      stoneBevel: "#36303d",
      stoneCrack: "#443d4d",
      cliffFace: "#292330",
      cliffShadow: "#16111c",
      barrierTop: "#857a94",
      barrierFace: "#4a4254",
      barrierHighlight: "#d8b4fe",
      barrierStyle: "crystal",
      barrierBase: "#1c102b",
      barrierAccent: "#9333ea",
      barrierGlow: "#e9d5ff",
      barrierTrim: "#f3e8ff",
      magmaDeep: "#450a0a",
      magmaMid: "#e11d48",
      magmaBright: "#fbbf24",
      magmaBubble: "#fef08a",
      accent: "#f59e0b",
      miniSafe: "#6b6375",
      miniBarrier: "#e9d5ff",
      miniLava: "#e11d48",
      miniWarn: "#fb923c",
    },
  ],
  [
    "twin-walls",
    {
      stoneTop: "#80493b",
      stoneTopAlt: "#734134",
      stoneBevel: "#402019",
      stoneCrack: "#4f281f",
      cliffFace: "#331913",
      cliffShadow: "#1d0907",
      barrierTop: "#a35e4c",
      barrierFace: "#592d22",
      barrierHighlight: "#fdba74",
      barrierStyle: "crystal",
      barrierBase: "#0c192c",
      barrierAccent: "#0284c7",
      barrierGlow: "#bae6fd",
      barrierTrim: "#e0f2fe",
      magmaDeep: "#4c0519",
      magmaMid: "#ea580c",
      magmaBright: "#fb923c",
      magmaBubble: "#fde047",
      accent: "#fb7185",
      miniSafe: "#80493b",
      miniBarrier: "#bae6fd",
      miniLava: "#f43f5e",
      miniWarn: "#facc15",
    },
  ],
  [
    "cinder-gates",
    {
      stoneTop: "#576273",
      stoneTopAlt: "#4e5869",
      stoneBevel: "#2c3340",
      stoneCrack: "#384152",
      cliffFace: "#222733",
      cliffShadow: "#10141c",
      barrierTop: "#758296",
      barrierFace: "#3e4859",
      barrierHighlight: "#cbd5e1",
      barrierStyle: "totem",
      barrierBase: "#047857",
      barrierAccent: "#34d399",
      barrierGlow: "#a5f3fc",
      barrierTrim: "#fbbf24",
      magmaDeep: "#431407",
      magmaMid: "#f97316",
      magmaBright: "#fdba74",
      magmaBubble: "#fef08a",
      accent: "#fb923c",
      miniSafe: "#576273",
      miniBarrier: "#34d399",
      miniLava: "#f97316",
      miniWarn: "#fde047",
    },
  ],
  [
    "volcano-fortress",
    {
      stoneTop: "#4b5563",
      stoneTopAlt: "#414b57",
      stoneBevel: "#1f2937",
      stoneCrack: "#293545",
      cliffFace: "#171f2b",
      cliffShadow: "#090d14",
      barrierTop: "#6b7280",
      barrierFace: "#313a47",
      barrierHighlight: "#d1d5db",
      barrierStyle: "rune",
      barrierBase: "#0f172a",
      barrierAccent: "#1e293b",
      barrierGlow: "#38bdf8",
      barrierTrim: "#facc15",
      magmaDeep: "#3b0707",
      magmaMid: "#b91c1c",
      magmaBright: "#f97316",
      magmaBubble: "#fde047",
      accent: "#ef4444",
      miniSafe: "#4b5563",
      miniBarrier: "#38bdf8",
      miniLava: "#dc2626",
      miniWarn: "#fb923c",
    },
  ],
  [
    "four-chambers",
    {
      stoneTop: "#524163",
      stoneTopAlt: "#473757",
      stoneBevel: "#241930",
      stoneCrack: "#322442",
      cliffFace: "#1b1224",
      cliffShadow: "#0c0612",
      barrierTop: "#6f5985",
      barrierFace: "#382a47",
      barrierHighlight: "#d8b4fe",
      barrierStyle: "rune",
      barrierBase: "#111827",
      barrierAccent: "#1f2937",
      barrierGlow: "#2dd4bf",
      barrierTrim: "#facc15",
      magmaDeep: "#3b0764",
      magmaMid: "#dc2626",
      magmaBright: "#fb923c",
      magmaBubble: "#fef08a",
      accent: "#c084fc",
      miniSafe: "#524163",
      miniBarrier: "#2dd4bf",
      miniLava: "#ef4444",
      miniWarn: "#fbbf24",
    },
  ],
  [
    "three-lanes",
    {
      stoneTop: "#3f4c59",
      stoneTopAlt: "#36424d",
      stoneBevel: "#182129",
      stoneCrack: "#222f3b",
      cliffFace: "#131b21",
      cliffShadow: "#060b0f",
      barrierTop: "#5c6e80",
      barrierFace: "#2a3540",
      barrierHighlight: "#93c5fd",
      barrierStyle: "rune",
      barrierBase: "#0e1522",
      barrierAccent: "#1e293b",
      barrierGlow: "#60a5fa",
      barrierTrim: "#facc15",
      magmaDeep: "#431407",
      magmaMid: "#ff5500",
      magmaBright: "#ff9e2c",
      magmaBubble: "#fef08a",
      accent: "#ff6b1a",
      miniSafe: "#3f4c59",
      miniBarrier: "#60a5fa",
      miniLava: "#ff5500",
      miniWarn: "#facc15",
    },
  ],
  [
    "obsidian-maze",
    {
      stoneTop: "#363c59",
      stoneTopAlt: "#2e344f",
      stoneBevel: "#171a2b",
      stoneCrack: "#232840",
      cliffFace: "#141626",
      cliffShadow: "#070812",
      barrierTop: "#5b21b6",
      barrierFace: "#1e1b4b",
      barrierHighlight: "#67e8f9",
      barrierStyle: "crystal",
      barrierBase: "#13112b",
      barrierAccent: "#7c3aed",
      barrierGlow: "#67e8f9",
      barrierTrim: "#ede9fe",
      magmaDeep: "#3b070c",
      magmaMid: "#dc2626",
      magmaBright: "#fb923c",
      magmaBubble: "#fde047",
      accent: "#67e8f9",
      miniSafe: "#363c59",
      miniBarrier: "#67e8f9",
      miniLava: "#dc2626",
      miniWarn: "#fb923c",
    },
  ],
  [
    "citadel-rings",
    {
      stoneTop: "#444c59",
      stoneTopAlt: "#3b424f",
      stoneBevel: "#1d232e",
      stoneCrack: "#272f3d",
      cliffFace: "#161b24",
      cliffShadow: "#090c12",
      barrierTop: "#334155",
      barrierFace: "#1c2433",
      barrierHighlight: "#facc15",
      barrierStyle: "totem",
      barrierBase: "#1c2433",
      barrierAccent: "#334155",
      barrierGlow: "#38bdf8",
      barrierTrim: "#facc15",
      magmaDeep: "#431407",
      magmaMid: "#ea580c",
      magmaBright: "#f97316",
      magmaBubble: "#fef08a",
      accent: "#facc15",
      miniSafe: "#444c59",
      miniBarrier: "#facc15",
      miniLava: "#ea580c",
      miniWarn: "#fde047",
    },
  ],
])

const getDifficultyMeta = (
  difficulty: MapDifficulty,
): {
  label: string
  strokeColor: string
  textColor: string
  badgeClass: string
} => {
  switch (difficulty) {
    case "inferno": {
      return {
        label: "INFERNO",
        strokeColor: "#f43f5e",
        textColor: "#fecdd3",
        badgeClass: "bg-rose-600/30 text-rose-100 ring-1 ring-rose-400/60",
      }
    }

    case "spicy": {
      return {
        label: "SPICY",
        strokeColor: "#fb923c",
        textColor: "#fed7aa",
        badgeClass:
          "bg-orange-500/25 text-orange-100 ring-1 ring-orange-400/55",
      }
    }

    case "standard": {
      return {
        label: "STANDARD",
        strokeColor: "#fbbf24",
        textColor: "#fde68a",
        badgeClass: "bg-amber-500/25 text-amber-100 ring-1 ring-amber-400/50",
      }
    }
  }
}

const getMapPalette = (mapId: string): MapPalette =>
  MAP_PALETTES.get(mapId) ?? DEFAULT_PALETTE

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value))

const blendHexColor = (hexA: string, hexB: string, t: number): string => {
  const k = clamp(t, 0, 1)
  const cleanA = hexA.replace("#", "")
  const cleanB = hexB.replace("#", "")
  const rA = Number.parseInt(cleanA.slice(0, 2), 16)
  const gA = Number.parseInt(cleanA.slice(2, 4), 16)
  const bA = Number.parseInt(cleanA.slice(4, 6), 16)
  const rB = Number.parseInt(cleanB.slice(0, 2), 16)
  const gB = Number.parseInt(cleanB.slice(2, 4), 16)
  const bB = Number.parseInt(cleanB.slice(4, 6), 16)
  const r = Math.round(rA + (rB - rA) * k)
  const g = Math.round(gA + (gB - gA) * k)
  const b = Math.round(bA + (bB - bA) * k)

  return `rgb(${r}, ${g}, ${b})`
}

const seededRand = (seed: number): number => {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453

  return x - Math.floor(x)
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null

const isLavaPhase = (value: unknown): value is LavaPhase =>
  value === "countdown" ||
  value === "scramble" ||
  value === "warning" ||
  value === "drop" ||
  value === "transition" ||
  value === "celebrate"

const isFloorIsLavaFrame = (payload: unknown): payload is FloorIsLavaFrame => {
  if (!isRecord(payload)) {
    return false
  }

  return (
    (payload.heatNumber === 1 || payload.heatNumber === 2) &&
    typeof payload.mapId === "string" &&
    typeof payload.mapName === "string" &&
    Array.isArray(payload.barriers) &&
    Array.isArray(payload.warningTiles) &&
    Array.isArray(payload.lavaTiles) &&
    isLavaPhase(payload.phase) &&
    typeof payload.wave === "number" &&
    typeof payload.timeLeft === "number" &&
    isRecord(payload.avatars)
  )
}

const isTimerEvent = (payload: unknown): payload is TimerEvent =>
  isRecord(payload) && typeof payload.timeLeft === "number"

const isWorldPointEvent = (payload: unknown): payload is WorldPointEvent =>
  isRecord(payload) &&
  typeof payload.id === "number" &&
  typeof payload.clientId === "string" &&
  typeof payload.username === "string" &&
  typeof payload.x === "number" &&
  typeof payload.y === "number"

const isCheerEvent = (payload: unknown): payload is CheerEvent =>
  isRecord(payload) &&
  typeof payload.id === "number" &&
  typeof payload.clientId === "string" &&
  typeof payload.username === "string" &&
  typeof payload.label === "string"

const isGemPickupEvent = (payload: unknown): payload is GemPickupEvent =>
  isRecord(payload) &&
  typeof payload.id === "number" &&
  typeof payload.gemId === "number" &&
  (payload.kind === "ruby" || payload.kind === "gold") &&
  typeof payload.value === "number" &&
  typeof payload.clientId === "string" &&
  typeof payload.username === "string" &&
  typeof payload.x === "number" &&
  typeof payload.y === "number"

const isGemBurnEvent = (payload: unknown): payload is GemBurnEvent =>
  isRecord(payload) &&
  typeof payload.id === "number" &&
  typeof payload.gemId === "number" &&
  (payload.kind === "ruby" || payload.kind === "gold") &&
  typeof payload.x === "number" &&
  typeof payload.y === "number"

const countSurvivors = (
  frame: FloorIsLavaFrame | null,
  players?: readonly MinigamePlayer[],
): number => {
  if (!frame) {
    return 0
  }

  let alive = 0

  if (players) {
    for (const player of players) {
      if (frame.avatars[player.clientId]?.alive) {
        alive += 1
      }
    }

    return alive
  }

  for (const avatar of Object.values(frame.avatars)) {
    if (avatar?.alive) {
      alive += 1
    }
  }

  return alive
}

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

const getBaseBgmVolume = (settings: AudioSettings): number =>
  settings.muted ? 0 : clamp(settings.volume, 0, 1) * 0.36

const useHostAudio = (campaignTier: CampaignTier) => {
  const [settings, setSettings] = useState<AudioSettings>(() =>
    readAudioSettings(),
  )
  const settingsRef = useRef<AudioSettings>(settings)
  const bgmRef = useRef<HTMLAudioElement | null>(null)
  const bgmDuckTimerRef = useRef<number | null>(null)
  const bgmDuckEndMsRef = useRef(0)
  const isBgmDuckedRef = useRef(false)
  const sfxMapRef = useRef<Map<SfxKey, HTMLAudioElement[]>>(new Map())
  const lastPlayedRef = useRef<Map<SfxKey, number>>(new Map())
  const lastPriorityRef = useRef<{ priority: number; timeMs: number }>({
    priority: 0,
    timeMs: -Infinity,
  })

  useEffect(() => {
    settingsRef.current = settings
  }, [settings])

  useEffect(() => {
    if (typeof window === "undefined") {
      return undefined
    }

    const bgm = new Audio("/sounds/floor-is-lava/bgm.mp3")
    bgm.loop = true
    bgm.preload = "auto"
    bgm.preservesPitch = true
    bgmRef.current = bgm

    const sfxMap = new Map<SfxKey, HTMLAudioElement[]>()

    for (const key of SFX_KEYS) {
      const pool: HTMLAudioElement[] = []

      for (let i = 0; i < SFX_POOL_SIZE; i += 1) {
        const el = new Audio(`/sounds/floor-is-lava/${key}.mp3`)
        el.preload = "auto"
        pool.push(el)
      }

      sfxMap.set(key, pool)
    }

    sfxMapRef.current = sfxMap

    const handleStorage = (event: StorageEvent) => {
      if (event.key === AUDIO_SETTINGS_KEY || event.key === null) {
        setSettings(readAudioSettings())
      }
    }

    window.addEventListener("storage", handleStorage)

    return () => {
      window.removeEventListener("storage", handleStorage)

      if (bgmDuckTimerRef.current !== null) {
        window.clearTimeout(bgmDuckTimerRef.current)
        bgmDuckTimerRef.current = null
      }

      isBgmDuckedRef.current = false
      bgmDuckEndMsRef.current = 0
      lastPlayedRef.current.clear()
      lastPriorityRef.current = { priority: 0, timeMs: -Infinity }
      bgm.pause()
      bgm.currentTime = 0
      bgm.src = ""
      bgmRef.current = null

      for (const pool of sfxMap.values()) {
        for (const el of pool) {
          el.pause()
          el.currentTime = 0
          el.src = ""
        }
      }

      sfxMap.clear()
      sfxMapRef.current = new Map()
    }
  }, [])

  useEffect(() => {
    const bgm = bgmRef.current

    if (!bgm) {
      return
    }

    const baseVolume = getBaseBgmVolume(settings)
    bgm.volume = isBgmDuckedRef.current
      ? baseVolume * BGM_DUCK_FACTOR
      : baseVolume
    bgm.preservesPitch = true
    bgm.playbackRate = TIER_PLAYBACK_RATES[campaignTier]

    if (baseVolume <= 0) {
      bgm.muted = true
      bgm.pause()

      return
    }

    bgm.muted = false
    bgm.play().catch(() => undefined)
  }, [settings, campaignTier])

  const playSfx = useCallback(
    (
      key: SfxKey,
      options?: {
        playbackRate?: number
        gain?: number
        preservesPitch?: boolean
      },
    ) => {
      const { volume, muted } = settingsRef.current

      if (muted || volume <= 0) {
        return
      }

      const now = performance.now()
      const prev = lastPlayedRef.current.get(key) ?? -Infinity

      if (now - prev < SFX_COOLDOWN_MS) {
        return
      }

      const priority = SFX_PRIORITY[key]

      // Only suppress minor priority-1 ticks/cheers right after a priority-3+ cue
      if (
        priority === 1 &&
        lastPriorityRef.current.priority >= 3 &&
        now - lastPriorityRef.current.timeMs < SFX_PRIORITY_WINDOW_MS
      ) {
        return
      }

      const pool = sfxMapRef.current.get(key)
      const el = pool?.find((item) => item.paused || item.ended)

      if (!el) {
        return
      }

      lastPlayedRef.current.set(key, now)

      if (priority >= lastPriorityRef.current.priority) {
        lastPriorityRef.current = { priority, timeMs: now }
      } else if (
        now - lastPriorityRef.current.timeMs >=
        SFX_PRIORITY_WINDOW_MS
      ) {
        lastPriorityRef.current = { priority, timeMs: now }
      }

      el.preservesPitch =
        options?.preservesPitch ?? options?.playbackRate === undefined
      el.playbackRate = options?.playbackRate ?? 1
      el.volume = clamp(volume * (options?.gain ?? SFX_GAIN[key]), 0, 1)
      el.currentTime = 0
      el.play().catch(() => undefined)

      if (DUCKING_SFX.has(key)) {
        const bgm = bgmRef.current

        if (bgm) {
          const duckScale = 1 / Math.max(0.5, options?.playbackRate ?? 1)
          const targetEndMs = now + BGM_DUCK_DURATIONS[key] * duckScale

          if (targetEndMs > bgmDuckEndMsRef.current) {
            bgmDuckEndMsRef.current = targetEndMs
            isBgmDuckedRef.current = true
            bgm.volume = getBaseBgmVolume(settingsRef.current) * BGM_DUCK_FACTOR

            if (bgmDuckTimerRef.current !== null) {
              window.clearTimeout(bgmDuckTimerRef.current)
            }

            bgmDuckTimerRef.current = window.setTimeout(
              () => {
                bgmDuckTimerRef.current = null
                bgmDuckEndMsRef.current = 0
                isBgmDuckedRef.current = false

                if (bgmRef.current) {
                  bgmRef.current.volume = getBaseBgmVolume(settingsRef.current)
                }
              },
              Math.max(40, targetEndMs - now),
            )
          }
        }
      }
    },
    [],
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
  }, [])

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

interface BackdropCache {
  canvas: HTMLCanvasElement
  mapId: string
  width: number
  height: number
  dpr: number
}

interface CliffCache {
  canvas: HTMLCanvasElement
  mapId: string
}

interface LavaTileCache {
  mapId: string
  w: number
  h: number
  brightCanvas: HTMLCanvasElement
  dimCanvas: HTMLCanvasElement
}

interface CanvasWorld {
  frame: FloorIsLavaFrame | null
  avatars: Map<string, RenderAvatarState>
  particles: Particle[]
  badges: FloatingBadge[]
  rings: SplashRing[]
  cheers: CheerPill[]
  warnSet: Set<number>
  lavaSet: Set<number>
  depthItems: DepthItem[]
  backdropCache: BackdropCache | null
  cliffCache: CliffCache | null
  lavaTileCache: LavaTileCache | null
  prevPhase: LavaPhase | null
  phaseEnteredAt: number
  prevLavaSet: Set<number>
  lastLavaSet: Set<number>
  confettiSpawned: boolean
  celebrateBurstStage: number
  lastCountdownDigit: number | null
  lastWarningUrgentTick: boolean
  shakeIntensity: number
  edgeFlashColor: string
  edgeFlashAlpha: number
  finalWaveBannerAt: number | null
  wasFinalWave: boolean
  overflowAvatars: number
  syncSeq: number
}

const createInitialWorld = (): CanvasWorld => ({
  frame: null,
  avatars: new Map(),
  particles: [],
  badges: [],
  rings: [],
  cheers: [],
  warnSet: new Set(),
  lavaSet: new Set(),
  depthItems: [],
  backdropCache: null,
  cliffCache: null,
  lavaTileCache: null,
  prevPhase: null,
  phaseEnteredAt: 0,
  prevLavaSet: new Set(),
  lastLavaSet: new Set(),
  confettiSpawned: false,
  celebrateBurstStage: 0,
  lastCountdownDigit: null,
  lastWarningUrgentTick: false,
  shakeIntensity: 0,
  edgeFlashColor: "#f43f5e",
  edgeFlashAlpha: 0,
  finalWaveBannerAt: null,
  wasFinalWave: false,
  overflowAvatars: 0,
  syncSeq: 0,
})

const triggerEdgeFlash = (
  world: CanvasWorld,
  color: string,
  strength = 0.55,
): void => {
  world.edgeFlashColor = color
  world.edgeFlashAlpha = Math.max(world.edgeFlashAlpha, strength)
}

const triggerShake = (world: CanvasWorld, amount: number): void => {
  world.shakeIntensity = Math.max(world.shakeIntensity, amount)
}

const pushDestackedBadge = (world: CanvasWorld, badge: FloatingBadge): void => {
  let { x, y, vy } = badge
  const minY = ORIGIN_Y - 14
  const maxY = ORIGIN_Y + BOARD_H - 36
  const stepY = 46
  let bumpedCeiling = false

  for (let pass = 0; pass < 3; pass += 1) {
    let collided = false

    for (const existing of world.badges) {
      if (
        existing.life < 0.7 &&
        Math.abs(existing.x - x) < 126 &&
        Math.abs(existing.y - y) < stepY
      ) {
        collided = true

        if (existing.y - stepY >= minY) {
          y = existing.y - stepY
        } else {
          bumpedCeiling = true
          y = Math.min(maxY, existing.y + stepY)
          vy = Math.abs(vy) * 0.25
          x = clamp(
            existing.x < CANVAS_WIDTH / 2 ? existing.x + 118 : existing.x - 118,
            96,
            CANVAS_WIDTH - 96,
          )
        }
      }
    }

    if (!collided) {
      break
    }
  }

  world.badges.push({
    ...badge,
    x,
    y: bumpedCeiling ? clamp(y, minY, maxY) : Math.max(minY, y),
    vy,
  })
}

const spawnDropRimSparks = (
  world: CanvasWorld,
  lavaTiles: readonly number[],
): void => {
  const sampleStep = Math.max(1, Math.floor(lavaTiles.length / 10))

  for (let i = 0; i < lavaTiles.length; i += sampleStep) {
    const idx = lavaTiles[i]
    const { cx, cy } = tileToPixelCenter(idx)

    for (let s = 0; s < 3; s += 1) {
      const seed = idx * 13 + s * 7
      const angle = seededRand(seed) * Math.PI * 2
      const speed = 35 + seededRand(seed + 1) * 75

      world.particles.push({
        x: cx + (seededRand(seed + 2) - 0.5) * (TILE_W * 0.65),
        y: cy + (seededRand(seed + 3) - 0.5) * (TILE_H * 0.5),
        vx: Math.cos(angle) * speed * 0.55,
        vy: -85 - seededRand(seed + 4) * 90,
        radius: 3 + seededRand(seed + 5) * 3,
        life: 0,
        maxLife: 0.45 + seededRand(seed + 6) * 0.28,
        color: s === 0 ? "#fef08a" : "#fb923c",
        kind: "spark",
        rotation: 0,
        spin: 0,
      })
    }
  }
}

const tileToPixelCenter = (index: number): { cx: number; cy: number } => {
  const row = Math.floor(index / GRID_COLS)
  const col = index % GRID_COLS

  return {
    cx: ORIGIN_X + col * TILE_W + TILE_W / 2,
    cy: ORIGIN_Y + row * TILE_H + TILE_H / 2,
  }
}

const worldToPixel = (x: number, y: number): { px: number; py: number } => ({
  px: ORIGIN_X + x * TILE_W,
  py: ORIGIN_Y + y * TILE_H,
})

const spawnSplashEffects = (world: CanvasWorld, ev: WorldPointEvent): void => {
  const { px, py } = worldToPixel(ev.x, ev.y)
  triggerShake(world, 4.5)
  world.rings.push({ x: px, y: py, life: 0, maxLife: 0.62 })

  for (let i = 0; i < 12; i += 1) {
    const angle = (Math.PI * 2 * i) / 12 + seededRand(ev.id + i) * 0.4
    const speed = 55 + seededRand(ev.id * 3 + i) * 115
    const isSteam = i % 3 === 0
    world.particles.push({
      x: px,
      y: py - 2,
      vx: Math.cos(angle) * (isSteam ? speed * 0.4 : speed),
      vy: isSteam ? -52 - seededRand(i + 7) * 50 : -85 - seededRand(i) * 105,
      radius: isSteam
        ? 5.5 + seededRand(i + 11) * 4.5
        : 3.5 + seededRand(i + 2) * 3,
      life: 0,
      maxLife: isSteam ? 0.62 : 0.58,
      color: isSteam ? "rgba(248, 250, 252, 0.78)" : "#fde047",
      kind: isSteam ? "steam" : "spark",
      rotation: 0,
      spin: 0,
    })
  }

  pushDestackedBadge(world, {
    id: ev.id,
    x: clamp(px, 110, CANVAS_WIDTH - 110),
    y: py - 54,
    vy: -42,
    text: "SPLASH!",
    life: 0,
    maxLife: 1.4,
    bg: "rgba(127, 29, 29, 0.94)",
    border: "#fb923c",
    color: "#fef08a",
  })
}

const spawnCloseCallBadge = (world: CanvasWorld, ev: WorldPointEvent): void => {
  const { px, py } = worldToPixel(ev.x, ev.y)
  world.rings.push({
    x: px,
    y: py - 4,
    life: 0,
    maxLife: 0.52,
    color: "#34d399",
  })

  for (let i = 0; i < 10; i += 1) {
    const angle = (Math.PI * 2 * i) / 10 + seededRand(ev.id + i) * 0.3
    const speed = 50 + seededRand(ev.id * 4 + i) * 90
    world.particles.push({
      x: px,
      y: py - 12,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 55,
      radius: 3.2 + seededRand(i + 2) * 2.5,
      life: 0,
      maxLife: 0.5,
      color: i % 2 === 0 ? "#a7f3d0" : "#34d399",
      kind: "spark",
      rotation: 0,
      spin: 0,
    })
  }

  pushDestackedBadge(world, {
    id: ev.id,
    x: clamp(px, 120, CANVAS_WIDTH - 120),
    y: py - 66,
    vy: -38,
    text: "CLOSE CALL!",
    life: 0,
    maxLife: 1.35,
    bg: "rgba(6, 78, 59, 0.94)",
    border: "#34d399",
    color: "#ecfdf5",
  })
}

const spawnGemPickupEffects = (
  world: CanvasWorld,
  ev: GemPickupEvent,
): void => {
  const { px, py } = worldToPixel(ev.x, ev.y)
  const isGold = ev.kind === "gold"

  if (isGold) {
    triggerShake(world, 2.8)
  }

  const count = isGold ? 22 : 14
  const palette = isGold
    ? ["#ffffff", "#fef08a", "#facc15", "#f59e0b"]
    : ["#ffffff", "#fbcfe8", "#fb7185", "#e11d48"]

  world.rings.push({
    x: px,
    y: py - 6,
    life: 0,
    maxLife: isGold ? 0.6 : 0.48,
    color: isGold ? "#fde047" : "#fb7185",
  })

  for (let i = 0; i < count; i += 1) {
    const angle = (Math.PI * 2 * i) / count + seededRand(ev.id + i) * 0.35
    const speed = (isGold ? 80 : 60) + seededRand(ev.id * 5 + i) * 115
    const color = palette[i % palette.length] ?? "#fde047"

    world.particles.push({
      x: px,
      y: py - 18,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 65,
      radius: (isGold ? 4.5 : 3.5) + seededRand(i + 4) * 3,
      life: 0,
      maxLife: isGold ? 0.72 : 0.56,
      color,
      kind: "spark",
      rotation: 0,
      spin: 0,
    })
  }

  pushDestackedBadge(world, {
    id: ev.id,
    x: clamp(px, 80, CANVAS_WIDTH - 80),
    y: py - 44,
    vy: -56,
    text: `+${ev.value}`,
    life: 0,
    maxLife: isGold ? 1.25 : 1.0,
    bg: isGold ? "rgba(120, 53, 15, 0.96)" : "rgba(136, 19, 55, 0.96)",
    border: isGold ? "#fde047" : "#fb7185",
    color: isGold ? "#fef9c3" : "#ffe4e6",
  })
}

const spawnGemBurnEffects = (world: CanvasWorld, ev: GemBurnEvent): void => {
  const { px, py } = worldToPixel(ev.x, ev.y)

  for (let i = 0; i < 10; i += 1) {
    const angle = (Math.PI * 2 * i) / 10 + seededRand(ev.id + i) * 0.3
    const speed = 35 + seededRand(ev.id * 2 + i) * 60
    const isSmoke = i % 2 === 0

    world.particles.push({
      x: px,
      y: py - 10,
      vx: Math.cos(angle) * (isSmoke ? speed * 0.45 : speed),
      vy: isSmoke ? -48 - seededRand(i + 3) * 45 : -65 - seededRand(i) * 70,
      radius: isSmoke ? 6 + seededRand(i + 5) * 4 : 3.5 + seededRand(i) * 2.5,
      life: 0,
      maxLife: isSmoke ? 0.55 : 0.48,
      color: isSmoke ? "rgba(254, 215, 170, 0.65)" : "#fef08a",
      kind: isSmoke ? "steam" : "spark",
      rotation: 0,
      spin: 0,
    })
  }
}

const spawnCheerPill = (world: CanvasWorld, ev: CheerEvent): void => {
  const side: 1 | -1 = ev.id % 2 === 0 ? -1 : 1
  const laneOffset = (ev.id % 3) * 18
  const baseX = side === -1 ? 82 + laneOffset : CANVAS_WIDTH - 82 - laneOffset
  world.cheers.push({
    id: ev.id,
    text: `${ev.label} · ${ev.username}`,
    side,
    baseX,
    y: CANVAS_HEIGHT - 60,
    life: 0,
    maxLife: 2.9,
  })
}

const spawnConfettiBurst = (world: CanvasWorld, count = 65): void => {
  const colors = ["#fde047", "#38bdf8", "#fb7185", "#4ade80", "#c084fc"]
  const seedBase = world.particles.length * 0.37

  for (let i = 0; i < count; i += 1) {
    const seed = seedBase + i
    const color = colors[i % colors.length] ?? "#fde047"
    world.particles.push({
      x: 80 + seededRand(seed * 1.7) * (CANVAS_WIDTH - 160),
      y: -20 - seededRand(seed * 2.9) * 160,
      vx: (seededRand(seed * 4.1) - 0.5) * 90,
      vy: 75 + seededRand(seed * 5.3) * 115,
      radius: 5 + seededRand(seed * 3.7) * 5,
      life: 0,
      maxLife: 4.5 + seededRand(seed * 6.1) * 2.5,
      color,
      kind: "confetti",
      rotation: seededRand(seed * 8.2) * Math.PI * 2,
      spin: (seededRand(seed * 9.4) - 0.5) * 8,
    })
  }
}

const updateWorldPhysics = (world: CanvasWorld, dt: number): void => {
  world.shakeIntensity *= Math.exp(-14 * dt)

  if (world.shakeIntensity < 0.15) {
    world.shakeIntensity = 0
  }

  world.edgeFlashAlpha = Math.max(0, world.edgeFlashAlpha - dt * 1.9)

  let write = 0

  for (const p of world.particles) {
    const life = p.life + dt

    if (life < p.maxLife) {
      let gravity = 42

      if (p.kind === "spark") {
        gravity = 310
      } else if (p.kind === "steam") {
        gravity = -35
      }

      p.x += p.vx * dt
      p.y += p.vy * dt
      p.vy += gravity * dt
      p.life = life
      p.rotation += p.spin * dt
      world.particles[write] = p
      write += 1
    }
  }

  world.particles.length = write
  write = 0

  for (const b of world.badges) {
    const life = b.life + dt

    if (life < b.maxLife) {
      b.y += b.vy * dt
      b.vy *= 0.96
      b.life = life
      world.badges[write] = b
      write += 1
    }
  }

  world.badges.length = write
  write = 0

  for (const r of world.rings) {
    const life = r.life + dt

    if (life < r.maxLife) {
      r.life = life
      world.rings[write] = r
      write += 1
    }
  }

  world.rings.length = write
  write = 0

  for (const c of world.cheers) {
    const life = c.life + dt

    if (life < c.maxLife) {
      c.y -= 68 * dt
      c.life = life
      world.cheers[write] = c
      write += 1
    }
  }

  world.cheers.length = write
}

const syncRenderAvatars = (
  world: CanvasWorld,
  frame: FloorIsLavaFrame,
  dt: number,
): void => {
  const blend = 1 - Math.exp(-16 * dt)

  world.syncSeq += 1
  const { syncSeq } = world

  for (const [clientId, target] of Object.entries(frame.avatars)) {
    if (!target) {
      continue
    }

    const existing = world.avatars.get(clientId)

    if (!existing) {
      world.avatars.set(clientId, {
        x: target.x,
        y: target.y,
        facing: target.facing,
        moving: target.moving,
        alive: target.alive,
        stumbleProgress: target.stumbleProgress,
        syncSeq,
      })
    } else if (Math.hypot(target.x - existing.x, target.y - existing.y) > 1.2) {
      existing.x = target.x
      existing.y = target.y
      existing.facing = target.facing
      existing.moving = target.moving
      existing.alive = target.alive
      existing.stumbleProgress = target.stumbleProgress
      existing.syncSeq = syncSeq
    } else {
      existing.x += (target.x - existing.x) * blend
      existing.y += (target.y - existing.y) * blend
      existing.facing = target.facing
      existing.moving = target.moving
      existing.alive = target.alive
      existing.stumbleProgress = target.stumbleProgress
      existing.syncSeq = syncSeq
    }
  }

  for (const [id, state] of world.avatars.entries()) {
    if (state.syncSeq !== syncSeq) {
      world.avatars.delete(id)
    }
  }
}

const getBackdropCache = (
  world: CanvasWorld,
  palette: MapPalette,
  opts: { mapId: string; width: number; height: number },
): HTMLCanvasElement | null => {
  if (typeof document === "undefined") {
    return null
  }

  const { mapId, width, height } = opts
  const dpr = 1
  const existing = world.backdropCache

  if (
    existing?.mapId === mapId &&
    existing.width === width &&
    existing.height === height &&
    existing.dpr === dpr
  ) {
    return existing.canvas
  }

  const canvas = existing?.canvas ?? document.createElement("canvas")
  canvas.width = Math.max(1, Math.round(width))
  canvas.height = Math.max(1, Math.round(height))
  const off = canvas.getContext("2d")

  if (!off) {
    return null
  }

  const grad = off.createRadialGradient(
    width / 2,
    height * 0.56,
    Math.min(width, height) * 0.12,
    width / 2,
    height / 2,
    Math.max(width, height) * 0.72,
  )
  grad.addColorStop(0, palette.magmaBright)
  grad.addColorStop(0.45, palette.magmaMid)
  grad.addColorStop(1, palette.magmaDeep)
  off.fillStyle = grad
  off.fillRect(0, 0, width, height)

  // Centered heat halo scaled to actual viewport size
  const minDim = Math.min(width, height)
  const rimGrad = off.createRadialGradient(
    width / 2,
    height * 0.52,
    minDim * 0.24,
    width / 2,
    height * 0.52,
    Math.max(width, height) * 0.56,
  )
  rimGrad.addColorStop(0, "rgba(255, 220, 120, 0.28)")
  rimGrad.addColorStop(1, "rgba(255, 120, 20, 0)")
  off.fillStyle = rimGrad
  off.fillRect(0, 0, width, height)

  world.backdropCache = { canvas, mapId, width, height, dpr }

  return canvas
}

const drawMagmaBackground = (
  ctx: CanvasRenderingContext2D,
  palette: MapPalette,
  opts: {
    timeSec: number
    width?: number
    height?: number
    world?: CanvasWorld
    mapId?: string
  },
): void => {
  const {
    timeSec,
    width = CANVAS_WIDTH,
    height = CANVAS_HEIGHT,
    world,
    mapId = "default",
  } = opts
  const cached = world
    ? getBackdropCache(world, palette, { mapId, width, height })
    : null

  if (cached) {
    ctx.drawImage(cached, 0, 0, width, height)
  } else {
    const grad = ctx.createRadialGradient(
      width / 2,
      height * 0.56,
      Math.min(width, height) * 0.12,
      width / 2,
      height / 2,
      Math.max(width, height) * 0.72,
    )
    grad.addColorStop(0, palette.magmaBright)
    grad.addColorStop(0.45, palette.magmaMid)
    grad.addColorStop(1, palette.magmaDeep)
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, width, height)
  }

  // Drifting glowing magma ribbons
  ctx.save()

  for (let i = 0; i < 6; i += 1) {
    const baseY = ((60 + i * 105) / CANVAS_HEIGHT) * height
    ctx.beginPath()
    ctx.moveTo(-40, baseY)

    for (let x = 0; x <= width + 40; x += 64) {
      const wave =
        Math.sin(x * 0.008 + timeSec * (0.55 + i * 0.08) + i * 1.4) * 22
      ctx.lineTo(x, baseY + wave)
    }

    ctx.lineWidth = 24 + (i % 2) * 14
    ctx.strokeStyle = i % 2 === 0 ? palette.magmaBright : palette.magmaBubble
    ctx.globalAlpha = 0.14
    ctx.stroke()
  }

  // Rising lava bubbles batched per stroke/fill
  ctx.fillStyle = palette.magmaBubble
  ctx.strokeStyle = palette.magmaBright
  ctx.lineWidth = 2

  for (let i = 0; i < 18; i += 1) {
    const bx = seededRand(i * 3.1) * width
    const by = seededRand(i * 7.7) * height
    const cycle = (timeSec * (0.35 + seededRand(i + 2) * 0.35) + i * 0.37) % 1
    const r = (4 + seededRand(i + 9) * 12) * Math.sin(cycle * Math.PI)

    if (r > 1) {
      ctx.beginPath()
      ctx.arc(bx + Math.sin(timeSec + i) * 12, by, r, 0, Math.PI * 2)
      ctx.globalAlpha = 0.24 * (1 - cycle * 0.45)
      ctx.fill()
      ctx.globalAlpha = 0.38 * (1 - cycle * 0.5)
      ctx.stroke()
    }
  }

  ctx.restore()
}

const getCliffCache = (
  world: CanvasWorld,
  palette: MapPalette,
  mapId: string,
): HTMLCanvasElement | null => {
  if (typeof document === "undefined") {
    return null
  }

  const existing = world.cliffCache

  if (existing?.mapId === mapId) {
    return existing.canvas
  }

  const pad = 24
  const canvas = existing?.canvas ?? document.createElement("canvas")
  canvas.width = BOARD_W + pad * 2
  canvas.height = BOARD_H + CLIFF_DEPTH + pad * 2
  const off = canvas.getContext("2d")

  if (!off) {
    return null
  }

  const ox = pad
  const oy = pad
  const left = ox - 8
  const width = BOARD_W + 16
  const top = oy + BOARD_H - 2
  const bottom = oy + BOARD_H + CLIFF_DEPTH

  // Drop shadow on molten sea
  off.save()
  off.fillStyle = palette.cliffShadow
  off.globalAlpha = 0.55
  off.beginPath()
  off.roundRect(left - 8, bottom - 12, width + 16, 28, 18)
  off.fill()
  off.restore()

  // Main rocky outer rim
  off.fillStyle = palette.cliffShadow
  off.beginPath()
  off.roundRect(ox - 10, oy - 10, BOARD_W + 20, BOARD_H + 18, 16)
  off.fill()

  // Front cliff face
  const cliffGrad = off.createLinearGradient(0, top, 0, bottom)
  cliffGrad.addColorStop(0, palette.cliffFace)
  cliffGrad.addColorStop(1, palette.cliffShadow)
  off.fillStyle = cliffGrad
  off.beginPath()
  off.roundRect(left, top - 8, width, CLIFF_DEPTH + 10, [0, 0, 14, 14])
  off.fill()

  // Batched vertical rock fissures
  off.strokeStyle = "rgba(0, 0, 0, 0.38)"
  off.lineWidth = 3
  off.beginPath()

  for (let col = 1; col < GRID_COLS; col += 1) {
    const fx = ox + col * TILE_W
    off.moveTo(fx, top)
    off.lineTo(fx - 4, top + 20)
    off.lineTo(fx + 3, bottom - 4)
  }

  off.stroke()

  world.cliffCache = { canvas, mapId }

  return canvas
}

const drawArenaCliff = (
  ctx: CanvasRenderingContext2D,
  opts: {
    palette: MapPalette
    lavaSet: Set<number>
    timeSec: number
    world: CanvasWorld
    mapId: string
  },
): void => {
  const { palette, lavaSet, timeSec, world, mapId } = opts
  const pad = 24
  const cached = getCliffCache(world, palette, mapId)
  const left = ORIGIN_X - 8
  const width = BOARD_W + 16
  const top = ORIGIN_Y + BOARD_H - 2
  const bottom = ORIGIN_Y + BOARD_H + CLIFF_DEPTH

  if (cached) {
    ctx.drawImage(cached, ORIGIN_X - pad, ORIGIN_Y - pad)
  }

  ctx.save()
  ctx.fillStyle = palette.magmaBright
  ctx.globalAlpha = 0.22 + Math.sin(timeSec * 4) * 0.06
  ctx.fillRect(left + 6, bottom - 7, width - 12, 5)

  // Soft gradient lava drips when bottom-row tiles are dropped
  for (let col = 0; col < GRID_COLS; col += 1) {
    if (lavaSet.has((GRID_ROWS - 1) * GRID_COLS + col)) {
      const tileX = ORIGIN_X + col * TILE_W
      const pulse = Math.sin(timeSec * 6.5 + col * 1.4)
      const glowH = 14 + pulse * 3
      const glowGrad = ctx.createLinearGradient(0, top - 2, 0, top + glowH)
      glowGrad.addColorStop(0, palette.magmaBright)
      glowGrad.addColorStop(0.55, palette.magmaMid)
      glowGrad.addColorStop(1, "rgba(0, 0, 0, 0)")

      ctx.fillStyle = glowGrad
      ctx.globalAlpha = 0.52
      ctx.fillRect(tileX + 6, top - 2, TILE_W - 12, glowH)

      const rivulets = [
        { offset: TILE_W * 0.28, w: 9, len: 14 + pulse * 4 },
        { offset: TILE_W * 0.68, w: 7, len: 11 - pulse * 3 },
      ]

      ctx.globalAlpha = 0.68

      for (const riv of rivulets) {
        const rx = tileX + riv.offset
        const rivGrad = ctx.createLinearGradient(0, top - 1, 0, top + riv.len)
        rivGrad.addColorStop(0, palette.magmaBright)
        rivGrad.addColorStop(0.7, palette.magmaMid)
        rivGrad.addColorStop(1, "rgba(0, 0, 0, 0)")
        ctx.fillStyle = rivGrad
        ctx.beginPath()
        ctx.roundRect(rx - riv.w / 2, top - 1, riv.w, riv.len, [
          0,
          0,
          riv.w / 2,
          riv.w / 2,
        ])
        ctx.fill()
      }
    }
  }

  ctx.restore()
}

interface DrawTileOptions {
  index: number
  palette: MapPalette
  frame: FloorIsLavaFrame
  timeSec: number
  phaseElapsed: number
  isWarning: boolean
  isLava: boolean
  wasLava: boolean
  world: CanvasWorld
}

const getLavaTileCache = (
  world: CanvasWorld | undefined,
  opts: { mapId: string; palette: MapPalette; w: number; h: number },
): LavaTileCache | null => {
  if (!world || typeof document === "undefined") {
    return null
  }

  const { mapId, palette, w, h } = opts
  const cw = Math.max(1, Math.round(w))
  const ch = Math.max(1, Math.round(h))
  const existing = world.lavaTileCache

  if (existing?.mapId === mapId && existing.w === cw && existing.h === ch) {
    return existing
  }

  const bake = (bright: boolean): HTMLCanvasElement => {
    const c = document.createElement("canvas")
    c.width = cw
    c.height = ch
    const off = c.getContext("2d")

    if (!off) {
      return c
    }

    off.beginPath()
    off.roundRect(0, 0, cw, ch, 8)
    off.fillStyle = palette.magmaDeep
    off.fill()
    off.clip()

    const lavaGrad = off.createRadialGradient(
      cw / 2,
      ch / 2,
      5,
      cw / 2,
      ch / 2,
      cw * 0.68,
    )
    lavaGrad.addColorStop(0, bright ? palette.magmaBright : palette.magmaMid)
    lavaGrad.addColorStop(0.58, palette.magmaMid)
    lavaGrad.addColorStop(1, palette.magmaDeep)
    off.fillStyle = lavaGrad
    off.fillRect(0, 0, cw, ch)

    off.strokeStyle = "rgba(15, 2, 2, 0.72)"
    off.lineWidth = 8
    off.strokeRect(0, 0, cw, ch)

    return c
  }

  const cache: LavaTileCache = {
    mapId,
    w: cw,
    h: ch,
    brightCanvas: bake(true),
    dimCanvas: bake(false),
  }

  world.lavaTileCache = cache

  return cache
}

const drawLavaPitTile = (
  ctx: CanvasRenderingContext2D,
  opts: {
    x: number
    y: number
    w: number
    h: number
    palette: MapPalette
    timeSec: number
    index: number
    phaseElapsed: number
    showMeltFinish?: boolean
    world?: CanvasWorld
    mapId?: string
  },
): void => {
  const {
    x,
    y,
    w,
    h,
    palette,
    timeSec,
    index,
    phaseElapsed,
    showMeltFinish = false,
    world,
    mapId = "default",
  } = opts
  const pulse = 0.5 + 0.5 * Math.sin(timeSec * 6 + index * 1.1)
  const cached = getLavaTileCache(world, { mapId, palette, w, h })

  ctx.save()

  if (cached) {
    ctx.drawImage(
      pulse > 0.5 ? cached.brightCanvas : cached.dimCanvas,
      x,
      y,
      w,
      h,
    )
  } else {
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, 8)
    ctx.fillStyle = pulse > 0.5 ? palette.magmaMid : palette.magmaDeep
    ctx.fill()
  }

  // Animated bright bubble pop
  const bPhase = (timeSec * 1.4 + seededRand(index) * 3) % 1
  const br = (5 + seededRand(index + 5) * 9) * Math.sin(bPhase * Math.PI)

  if (br > 1) {
    ctx.beginPath()
    ctx.arc(
      x + 24 + seededRand(index + 3) * (w - 48),
      y + 20 + seededRand(index + 8) * (h - 40),
      br,
      0,
      Math.PI * 2,
    )
    ctx.fillStyle = palette.magmaBubble
    ctx.globalAlpha = 0.65
    ctx.fill()
  }

  // Smooth final melting core fade when drop starts
  if (showMeltFinish && phaseElapsed < 0.18) {
    const t = clamp(phaseElapsed / 0.18, 0, 1)
    const fade = 1 - t
    const scale = 0.21 * fade
    const sw = w * scale
    const sh = h * scale
    const sx = x + (w - sw) / 2
    const sy = y + (h - sh) / 2
    const coreRadius = Math.min(6, sw * 0.3, sh * 0.3)

    ctx.globalAlpha = fade * 0.85
    ctx.strokeStyle = "#fef08a"
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.roundRect(sx - 1.5, sy - 1.5, sw + 3, sh + 3, coreRadius)
    ctx.stroke()

    ctx.fillStyle = blendHexColor(palette.stoneTop, "#fb923c", 0.55)
    ctx.beginPath()
    ctx.roundRect(sx, sy, sw, sh, coreRadius)
    ctx.fill()
  }

  ctx.restore()
}

const drawMeltingWarningTile = (
  ctx: CanvasRenderingContext2D,
  opts: {
    baseX: number
    baseY: number
    w: number
    h: number
    index: number
    topColor: string
    palette: MapPalette
    warnProgress: number
    timeSec: number
    world: CanvasWorld
    mapId: string
  },
): void => {
  const {
    baseX,
    baseY,
    w,
    h,
    index,
    topColor,
    palette,
    warnProgress,
    timeSec,
    world,
    mapId,
  } = opts
  const heat = clamp(1 - warnProgress, 0, 1)
  const pulse = 0.5 + 0.5 * Math.sin(timeSec * (9 + heat * 20) + index)
  const wavePulse = 0.5 + 0.5 * Math.sin(timeSec * (9 + heat * 20))
  const melt = heat * heat * heat * 0.72 + heat * 0.22
  const scale = Math.max(0.16, 1 - melt * 0.84)
  const lateUrgency = heat > 0.65 ? (heat - 0.65) / 0.35 : 0
  const jitterAmp = 1.2 + heat * 2.1 + lateUrgency * 1.4
  const jitterX = Math.sin(timeSec * (34 + heat * 24) + index * 2.1) * jitterAmp
  const jitterY =
    Math.cos(timeSec * (30 + heat * 20) + index * 3.4) * (jitterAmp * 0.7)
  const sw = w * scale
  const sh = h * scale
  const sx = baseX + (w - sw) / 2 + jitterX
  const sy = baseY + (h - sh) / 2 + jitterY
  const bevelH = Math.max(2, 10 * scale)
  const topH = Math.max(2, sh - bevelH)
  const radius = Math.min(7, sw * 0.3, sh * 0.3)

  // Underlying boiling magma creeping inward from all four borders
  drawLavaPitTile(ctx, {
    x: baseX,
    y: baseY,
    w,
    h,
    palette,
    timeSec,
    index,
    phaseElapsed: 0,
    showMeltFinish: false,
    world,
    mapId,
  })

  // Crisp danger flash halo around shrinking slab
  let borderColor = "#ef4444"

  if (lateUrgency > 0.25 && wavePulse > 0.5) {
    borderColor = "#ffffff"
  } else if (wavePulse > 0.45) {
    borderColor = "#fef08a"
  }

  ctx.save()
  ctx.strokeStyle = borderColor
  ctx.lineWidth = 4.5 + heat * 3.5
  ctx.globalAlpha = 0.78 + wavePulse * 0.22
  ctx.beginPath()
  ctx.roundRect(sx - 2, sy - 2, sw + 4, sh + 4, Math.min(8, radius + 1))
  ctx.stroke()
  ctx.restore()

  // Shrinking stone slab charring crimson-orange as lava closes in
  const bevelDrop = Math.min(bevelH, sh * 0.4)
  const warnColor =
    heat < 0.55
      ? blendHexColor(topColor, "#ea580c", heat * 1.25)
      : blendHexColor("#ea580c", "#7f1d1d", (heat - 0.55) / 0.45)

  ctx.save()
  ctx.fillStyle = blendHexColor(palette.stoneBevel, "#450a0a", heat * 0.7)
  ctx.beginPath()
  ctx.roundRect(
    sx,
    sy + bevelDrop,
    sw,
    Math.max(2, sh - bevelDrop * 0.4),
    radius,
  )
  ctx.fill()

  ctx.fillStyle = warnColor
  ctx.beginPath()
  ctx.roundRect(sx, sy, sw, topH, radius)
  ctx.fill()

  // Bright pulsing magma warning cross-cracks so slab reads unmistakably as crumbling
  if (sw > 26 && topH > 20) {
    const cx = sx + sw / 2
    const cy = sy + topH / 2
    const rx = sw * 0.24
    const ry = topH * 0.24
    ctx.strokeStyle = `rgba(254, 240, 138, ${0.42 + pulse * 0.42})`
    ctx.lineWidth = 2.4 + heat * 1.6
    ctx.lineCap = "round"
    ctx.beginPath()
    ctx.moveTo(cx - rx, cy - ry)
    ctx.lineTo(cx + rx, cy + ry)
    ctx.moveTo(cx + rx, cy - ry)
    ctx.lineTo(cx - rx, cy + ry)
    ctx.stroke()
  }

  if (sw > 22) {
    const inset = Math.min(9, sw * 0.2)

    ctx.strokeStyle = "rgba(255, 255, 255, 0.2)"
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(sx + inset, sy + 2)
    ctx.lineTo(sx + sw - inset, sy + 2)
    ctx.stroke()
  }

  ctx.restore()
}

const drawArenaTile = (
  ctx: CanvasRenderingContext2D,
  opts: DrawTileOptions,
): void => {
  const {
    index,
    palette,
    frame,
    timeSec,
    phaseElapsed,
    isWarning,
    isLava,
    wasLava,
    world,
  } = opts
  const row = Math.floor(index / GRID_COLS)
  const col = index % GRID_COLS
  const pad = 3
  const baseX = ORIGIN_X + col * TILE_W + pad
  const baseY = ORIGIN_Y + row * TILE_H + pad
  const w = TILE_W - pad * 2
  const h = TILE_H - pad * 2

  if (isLava) {
    drawLavaPitTile(ctx, {
      x: baseX,
      y: baseY,
      w,
      h,
      palette,
      timeSec,
      index,
      phaseElapsed,
      showMeltFinish: true,
      world,
      mapId: frame.mapId,
    })

    return
  }

  const topColor =
    (row + col) % 2 === 0 ? palette.stoneTop : palette.stoneTopAlt

  if (isWarning) {
    const warnDur = Math.max(0.05, frame.phaseDuration)
    const warnProgress = clamp(frame.phaseTimeLeft / warnDur, 0, 1)

    drawMeltingWarningTile(ctx, {
      baseX,
      baseY,
      w,
      h,
      index,
      topColor,
      palette,
      warnProgress,
      timeSec,
      world,
      mapId: frame.mapId,
    })

    return
  }

  let popScale = 1

  if (frame.phase === "scramble" && wasLava && phaseElapsed < 0.28) {
    const t = clamp(phaseElapsed / 0.28, 0, 1)
    const c1 = 1.70158
    const c3 = c1 + 1
    const eased = 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2

    popScale = 0.72 + eased * 0.28
  }

  ctx.save()

  if (Math.abs(popScale - 1) > 0.001) {
    const { cx, cy } = tileToPixelCenter(index)
    ctx.translate(cx, cy)
    ctx.scale(popScale, popScale)
    ctx.translate(-cx, -cy)
  }

  const bevelH = 10

  // Lower stone bevel face
  ctx.fillStyle = palette.stoneBevel
  ctx.beginPath()
  ctx.roundRect(baseX, baseY + 4, w, h - 2, 8)
  ctx.fill()

  // Main top stone face
  ctx.fillStyle = topColor
  ctx.beginPath()
  ctx.roundRect(baseX, baseY, w, h - bevelH, 8)
  ctx.fill()

  // Top edge specular highlight
  ctx.strokeStyle = "rgba(255, 255, 255, 0.16)"
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(baseX + 10, baseY + 2)
  ctx.lineTo(baseX + w - 10, baseY + 2)
  ctx.stroke()

  // Subtle deterministic stone cracks
  if (seededRand(index * 4.3 + 1) > 0.35) {
    const sx = baseX + 18 + seededRand(index * 2.7) * (w - 42)
    const sy = baseY + 14 + seededRand(index * 5.9) * (h - 46)
    ctx.strokeStyle = palette.stoneCrack
    ctx.lineWidth = 2
    ctx.lineCap = "round"
    ctx.beginPath()
    ctx.moveTo(sx, sy)
    ctx.lineTo(sx + 13, sy + 7)
    ctx.lineTo(sx + 21, sy + 2)
    ctx.stroke()
  }

  ctx.restore()
}

interface BarrierDrawGeometry {
  x: number
  y: number
  w: number
  h: number
  topY: number
  index: number
  palette: MapPalette
  timeSec: number
}

const drawCrystalSpire = (
  ctx: CanvasRenderingContext2D,
  opts: {
    cx: number
    baseY: number
    tipX: number
    tipY: number
    halfW: number
    palette: MapPalette
    glint: number
  },
): void => {
  const { cx, baseY, tipX, tipY, halfW, palette, glint } = opts
  const midY = baseY - (baseY - tipY) * 0.34
  const leftX = cx - halfW
  const rightX = cx + halfW
  const ridgeX = cx + (tipX - cx) * 0.45

  // Shaded right facet
  ctx.beginPath()
  ctx.moveTo(tipX, tipY)
  ctx.lineTo(rightX, midY)
  ctx.lineTo(cx + halfW * 0.68, baseY)
  ctx.lineTo(ridgeX, baseY)
  ctx.closePath()
  ctx.fillStyle = palette.barrierAccent
  ctx.fill()

  // Bright lit left facet
  ctx.beginPath()
  ctx.moveTo(tipX, tipY)
  ctx.lineTo(leftX, midY)
  ctx.lineTo(cx - halfW * 0.62, baseY)
  ctx.lineTo(ridgeX, baseY)
  ctx.closePath()
  ctx.fillStyle = palette.barrierGlow
  ctx.fill()

  // Crisp dark outline
  ctx.beginPath()
  ctx.moveTo(tipX, tipY)
  ctx.lineTo(rightX, midY)
  ctx.lineTo(cx + halfW * 0.68, baseY)
  ctx.lineTo(cx - halfW * 0.62, baseY)
  ctx.lineTo(leftX, midY)
  ctx.closePath()
  ctx.lineWidth = 2.5
  ctx.strokeStyle = "#020617"
  ctx.lineJoin = "round"
  ctx.stroke()

  // Diagonal white specular highlight
  ctx.save()
  ctx.strokeStyle = palette.barrierTrim
  ctx.globalAlpha = 0.65 + glint * 0.35
  ctx.lineWidth = 2.5
  ctx.lineCap = "round"
  ctx.beginPath()
  ctx.moveTo(tipX - 1, tipY + 6)
  ctx.lineTo(leftX + halfW * 0.35, midY + 2)
  ctx.stroke()
  ctx.restore()
}

const drawCrystalBarrier = (
  ctx: CanvasRenderingContext2D,
  geo: BarrierDrawGeometry,
): void => {
  const { x, y, w, h, index, palette, timeSec } = geo
  const cx = x + w / 2
  const baseY = y + h * 0.72
  const pulse = 0.5 + 0.5 * Math.sin(timeSec * 3.1 + index * 1.3)

  // Soft cool ambient aura
  ctx.save()
  const aura = ctx.createRadialGradient(
    cx,
    baseY - 22,
    8,
    cx,
    baseY - 12,
    w * 0.68,
  )
  aura.addColorStop(0, palette.barrierGlow)
  aura.addColorStop(1, "rgba(15, 23, 42, 0)")
  ctx.fillStyle = aura
  ctx.globalAlpha = 0.24 + pulse * 0.14
  ctx.beginPath()
  ctx.arc(cx, baseY - 12, w * 0.68, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()

  // Jagged obsidian boulder base filling footprint
  ctx.beginPath()
  ctx.moveTo(x + 4, y + h - 8)
  ctx.lineTo(x + 12, y + 18)
  ctx.lineTo(x + w * 0.32, y + 6)
  ctx.lineTo(x + w * 0.7, y + 8)
  ctx.lineTo(x + w - 8, y + 22)
  ctx.lineTo(x + w - 4, y + h - 8)
  ctx.lineTo(x + w * 0.72, y + h + 1)
  ctx.lineTo(x + w * 0.26, y + h + 2)
  ctx.closePath()
  ctx.fillStyle = palette.barrierBase
  ctx.fill()
  ctx.lineWidth = 3
  ctx.strokeStyle = "rgba(148, 163, 184, 0.45)"
  ctx.lineJoin = "round"
  ctx.stroke()

  // Faceted rock ridge highlight
  ctx.fillStyle = "rgba(255, 255, 255, 0.1)"
  ctx.beginPath()
  ctx.moveTo(x + 14, y + 20)
  ctx.lineTo(x + w * 0.32, y + 8)
  ctx.lineTo(x + w * 0.56, y + 22)
  ctx.lineTo(x + w * 0.28, y + 36)
  ctx.closePath()
  ctx.fill()

  // Left, right, and tall center faceted crystal spires
  drawCrystalSpire(ctx, {
    cx: cx - 24,
    baseY: baseY + 6,
    tipX: cx - 38,
    tipY: y - WALL_HEIGHT + 16,
    halfW: 13,
    palette,
    glint: pulse,
  })
  drawCrystalSpire(ctx, {
    cx: cx + 23,
    baseY: baseY + 8,
    tipX: cx + 38,
    tipY: y - WALL_HEIGHT + 20,
    halfW: 12,
    palette,
    glint: 1 - pulse,
  })
  drawCrystalSpire(ctx, {
    cx,
    baseY: baseY + 12,
    tipX: cx - 2,
    tipY: y - WALL_HEIGHT - 10,
    halfW: 20,
    palette,
    glint: pulse,
  })
}

const drawTotemBarrier = (
  ctx: CanvasRenderingContext2D,
  geo: BarrierDrawGeometry,
): void => {
  const { x, w, h, topY, index, palette, timeSec } = geo
  const bodyTop = topY - 4
  const bodyH = h + WALL_HEIGHT + 4
  const pulse = 0.5 + 0.5 * Math.sin(timeSec * 3.8 + index * 1.7)

  // Pillar base/front face
  ctx.fillStyle = palette.barrierBase
  ctx.beginPath()
  ctx.roundRect(x + 2, bodyTop + 18, w - 4, bodyH - 18, [6, 6, 8, 8])
  ctx.fill()
  ctx.lineWidth = 3
  ctx.strokeStyle = "#0f172a"
  ctx.stroke()

  // Carved top bevel slab
  ctx.fillStyle = palette.barrierAccent
  ctx.beginPath()
  ctx.roundRect(x + 2, bodyTop, w - 4, 28, 7)
  ctx.fill()
  ctx.lineWidth = 2.5
  ctx.strokeStyle = "#0f172a"
  ctx.stroke()

  // Brushed-gold crown cap with low battlements
  ctx.fillStyle = palette.barrierTrim
  ctx.beginPath()
  ctx.roundRect(x + 10, bodyTop - 3, w - 20, 10, 4)
  ctx.fill()
  ctx.lineWidth = 2
  ctx.strokeStyle = "#422006"
  ctx.stroke()
  ctx.fillRect(x + 16, bodyTop - 6, 11, 4)
  ctx.fillRect(x + w / 2 - 6, bodyTop - 7, 12, 5)
  ctx.fillRect(x + w - 27, bodyTop - 6, 11, 4)

  // Geometric chiseled brow ridge
  const faceY = bodyTop + 36
  ctx.fillStyle = "rgba(0, 0, 0, 0.34)"
  ctx.fillRect(x + 10, faceY, w - 20, 8)
  ctx.fillStyle = palette.barrierTrim
  ctx.fillRect(x + 14, faceY - 2, w - 28, 3)

  // Glowing turquoise/cyan eyes (layered translucent halo instead of shadowBlur)
  const eyeY = faceY + 14
  const eyeW = 16
  const eyeH = 11
  ctx.save()
  ctx.fillStyle = palette.barrierGlow
  ctx.globalAlpha = 0.24 + pulse * 0.14
  ctx.beginPath()
  ctx.roundRect(x + 12, eyeY - 4, eyeW + 8, eyeH + 8, 6)
  ctx.roundRect(x + w - 20 - eyeW, eyeY - 4, eyeW + 8, eyeH + 8, 6)
  ctx.fill()
  ctx.globalAlpha = 1
  ctx.beginPath()
  ctx.roundRect(x + 16, eyeY, eyeW, eyeH, 3)
  ctx.roundRect(x + w - 16 - eyeW, eyeY, eyeW, eyeH, 3)
  ctx.fill()
  ctx.restore()

  ctx.fillStyle = "#ffffff"
  ctx.globalAlpha = 0.72 + pulse * 0.28
  ctx.fillRect(x + 19, eyeY + 2, 5, 4)
  ctx.fillRect(x + w - 16 - eyeW + 3, eyeY + 2, 5, 4)
  ctx.globalAlpha = 1

  // Carved zig-zag mouth
  const mouthY = eyeY + 26
  const mouthLeft = x + 18
  const mouthW = w - 36
  const teeth = 4
  ctx.strokeStyle = "#0f172a"
  ctx.lineWidth = 5
  ctx.lineJoin = "round"
  ctx.lineCap = "round"
  ctx.beginPath()
  ctx.moveTo(mouthLeft, mouthY)

  for (let i = 1; i <= teeth * 2; i += 1) {
    const px = mouthLeft + (mouthW * i) / (teeth * 2)
    const py = mouthY + (i % 2 === 1 ? 8 : 0)
    ctx.lineTo(px, py)
  }

  ctx.stroke()

  ctx.strokeStyle = palette.barrierTrim
  ctx.lineWidth = 2
  ctx.stroke()
}

const drawRuneBarrier = (
  ctx: CanvasRenderingContext2D,
  geo: BarrierDrawGeometry,
): void => {
  const { x, y, w, h, topY, index, palette, timeSec } = geo
  const pulse = 0.5 + 0.5 * Math.sin(timeSec * 3.4 + index * 1.9)
  const frontTopY = topY + 30
  const frontH = y + h - frontTopY

  // Heavy dark steel cube front face
  ctx.fillStyle = palette.barrierBase
  ctx.beginPath()
  ctx.roundRect(x, frontTopY, w, frontH, [0, 0, 8, 8])
  ctx.fill()
  ctx.lineWidth = 3
  ctx.strokeStyle = "#020617"
  ctx.stroke()

  // Heavy top armor face
  ctx.fillStyle = palette.barrierAccent
  ctx.beginPath()
  ctx.roundRect(x, topY, w, h - 10, 9)
  ctx.fill()
  ctx.lineWidth = 3
  ctx.strokeStyle = "#020617"
  ctx.stroke()

  // Recessed steel panel groove
  ctx.strokeStyle = "rgba(148, 163, 184, 0.2)"
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.roundRect(x + 9, topY + 8, w - 18, h - 26, 5)
  ctx.stroke()

  // Brushed-gold corner brackets & rivets
  const gold = palette.barrierTrim
  const bl = 16
  ctx.strokeStyle = gold
  ctx.lineWidth = 4
  ctx.lineCap = "round"
  ctx.beginPath()
  // Top-left
  ctx.moveTo(x + 5, topY + bl)
  ctx.lineTo(x + 5, topY + 5)
  ctx.lineTo(x + bl, topY + 5)
  // Top-right
  ctx.moveTo(x + w - bl, topY + 5)
  ctx.lineTo(x + w - 5, topY + 5)
  ctx.lineTo(x + w - 5, topY + bl)
  // Bottom-left
  ctx.moveTo(x + 5, topY + h - 15 - bl * 0.7)
  ctx.lineTo(x + 5, topY + h - 15)
  ctx.lineTo(x + bl, topY + h - 15)
  // Bottom-right
  ctx.moveTo(x + w - bl, topY + h - 15)
  ctx.lineTo(x + w - 5, topY + h - 15)
  ctx.lineTo(x + w - 5, topY + h - 15 - bl * 0.7)
  // Front bottom brackets
  ctx.moveTo(x + 5, y + h - 14)
  ctx.lineTo(x + 5, y + h - 4)
  ctx.lineTo(x + 15, y + h - 4)
  ctx.moveTo(x + w - 15, y + h - 4)
  ctx.lineTo(x + w - 5, y + h - 4)
  ctx.lineTo(x + w - 5, y + h - 14)
  ctx.stroke()

  // Batched gold rivets along front face
  ctx.fillStyle = gold
  ctx.beginPath()

  for (const [ox, oy] of RIVET_OFFSETS) {
    const rx = ox > 0 ? x + ox : x + w + ox
    const ry = oy > 0 ? frontTopY + oy : y + h + oy
    ctx.moveTo(rx + 2.4, ry)
    ctx.arc(rx, ry, 2.4, 0, Math.PI * 2)
  }

  ctx.fill()

  // Pulsing cyan/aqua diamond rune etched on top face
  const rcx = x + w / 2
  const rcy = topY + (h - 10) / 2
  const rSize = 16 + pulse * 2.5

  ctx.save()
  ctx.strokeStyle = palette.barrierGlow
  ctx.lineWidth = 2
  ctx.globalAlpha = 0.4 + pulse * 0.3
  ctx.beginPath()
  ctx.moveTo(rcx - rSize - 10, rcy)
  ctx.lineTo(rcx + rSize + 10, rcy)
  ctx.moveTo(rcx, rcy - rSize - 6)
  ctx.lineTo(rcx, rcy + rSize + 6)
  ctx.stroke()

  ctx.beginPath()
  ctx.moveTo(rcx, rcy - rSize * 0.78)
  ctx.lineTo(rcx + rSize, rcy)
  ctx.lineTo(rcx, rcy + rSize * 0.78)
  ctx.lineTo(rcx - rSize, rcy)
  ctx.closePath()
  ctx.strokeStyle = palette.barrierGlow
  ctx.globalAlpha = 0.25 + pulse * 0.15
  ctx.lineWidth = 10 + pulse * 4
  ctx.stroke()
  ctx.fillStyle = palette.barrierGlow
  ctx.globalAlpha = 0.8 + pulse * 0.2
  ctx.fill()
  ctx.lineWidth = 2
  ctx.strokeStyle = "#ffffff"
  ctx.stroke()

  ctx.beginPath()
  ctx.moveTo(rcx, rcy - rSize * 0.36)
  ctx.lineTo(rcx + rSize * 0.46, rcy)
  ctx.lineTo(rcx, rcy + rSize * 0.36)
  ctx.lineTo(rcx - rSize * 0.46, rcy)
  ctx.closePath()
  ctx.fillStyle = "#ffffff"
  ctx.fill()
  ctx.restore()

  // Subtle glowing front energy slit
  ctx.save()
  ctx.fillStyle = palette.barrierGlow
  ctx.globalAlpha = 0.5 + pulse * 0.45
  ctx.beginPath()
  ctx.roundRect(rcx - 16, y + h - 24, 32, 5, 2.5)
  ctx.fill()
  ctx.restore()
}

const drawBarrierBlock = (
  ctx: CanvasRenderingContext2D,
  opts: {
    index: number
    palette: MapPalette
    timeSec: number
  },
): void => {
  const { index, palette, timeSec } = opts
  const row = Math.floor(index / GRID_COLS)
  const col = index % GRID_COLS
  const pad = 7
  const x = ORIGIN_X + col * TILE_W + pad
  const y = ORIGIN_Y + row * TILE_H + pad
  const w = TILE_W - pad * 2
  const h = TILE_H - pad * 2 - 4
  const topY = y - WALL_HEIGHT

  // Soft cast shadow onto tile
  ctx.save()
  ctx.fillStyle = "rgba(0, 0, 0, 0.42)"
  ctx.beginPath()
  ctx.roundRect(x + 4, y + 10, w + 4, h, 8)
  ctx.fill()
  ctx.restore()

  const geo: BarrierDrawGeometry = {
    x,
    y,
    w,
    h,
    topY,
    index,
    palette,
    timeSec,
  }

  switch (palette.barrierStyle) {
    case "crystal": {
      drawCrystalBarrier(ctx, geo)

      return
    }

    case "totem": {
      drawTotemBarrier(ctx, geo)

      return
    }

    case "rune": {
      drawRuneBarrier(ctx, geo)
    }
  }
}

const drawFourPointSparkle = (
  ctx: CanvasRenderingContext2D,
  opts: { x: number; y: number; size: number; color: string },
): void => {
  const { x, y, size, color } = opts
  const inner = size * 0.28

  ctx.beginPath()
  ctx.moveTo(x, y - size)
  ctx.lineTo(x + inner, y - inner)
  ctx.lineTo(x + size, y)
  ctx.lineTo(x + inner, y + inner)
  ctx.lineTo(x, y + size)
  ctx.lineTo(x - inner, y + inner)
  ctx.lineTo(x - size, y)
  ctx.lineTo(x - inner, y - inner)
  ctx.closePath()
  ctx.fillStyle = color
  ctx.fill()
}

const drawArenaGem = (
  ctx: CanvasRenderingContext2D,
  opts: { gem: FloorIsLavaGem; timeSec: number },
): void => {
  const { gem, timeSec } = opts
  const { px, py } = worldToPixel(gem.x, gem.y)
  const isGold = gem.kind === "gold"
  const bob = Math.sin(timeSec * 5 + gem.id * 1.3) * 4.5
  const pulse = 0.5 + 0.5 * Math.sin(timeSec * (isGold ? 7.5 : 5.2) + gem.id)
  const cy = py - 15 + bob

  // Ground contact glow ellipse
  ctx.save()
  ctx.beginPath()
  ctx.ellipse(
    px,
    py + 2,
    (isGold ? 22 : 16) + pulse * 3,
    (isGold ? 10 : 7) + pulse * 1.5,
    0,
    0,
    Math.PI * 2,
  )
  ctx.fillStyle = isGold
    ? "rgba(250, 204, 21, 0.34)"
    : "rgba(244, 63, 94, 0.32)"
  ctx.fill()
  ctx.restore()

  if (isGold) {
    // Pulsing golden outer aura and star halo ring
    ctx.save()
    const aura = ctx.createRadialGradient(px, cy, 4, px, cy, 34 + pulse * 6)
    aura.addColorStop(0, "rgba(254, 249, 195, 0.85)")
    aura.addColorStop(0.45, "rgba(250, 204, 21, 0.42)")
    aura.addColorStop(1, "rgba(250, 204, 21, 0)")
    ctx.fillStyle = aura
    ctx.beginPath()
    ctx.arc(px, cy, 34 + pulse * 6, 0, Math.PI * 2)
    ctx.fill()

    ctx.strokeStyle = "rgba(254, 240, 138, 0.78)"
    ctx.lineWidth = 2.2
    ctx.beginPath()
    ctx.arc(px, cy, 22 + pulse * 4, 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()

    // Radiant gold-white 8-point faceted star gem
    const outerR = 20
    const midR = 11.5
    const coreR = 7

    ctx.save()
    ctx.translate(px, cy)
    ctx.beginPath()

    for (let i = 0; i < 8; i += 1) {
      const angle = (Math.PI * 2 * i) / 8 - Math.PI / 2
      const r = i % 2 === 0 ? outerR : midR
      const vx = Math.cos(angle) * r
      const vy = Math.sin(angle) * r

      if (i === 0) {
        ctx.moveTo(vx, vy)
      } else {
        ctx.lineTo(vx, vy)
      }
    }

    ctx.closePath()
    const goldGrad = ctx.createLinearGradient(-outerR, -outerR, outerR, outerR)
    goldGrad.addColorStop(0, "#fef9c3")
    goldGrad.addColorStop(0.48, "#facc15")
    goldGrad.addColorStop(1, "#d97706")
    ctx.fillStyle = goldGrad
    ctx.fill()
    ctx.lineWidth = 2.8
    ctx.strokeStyle = "#451a03"
    ctx.lineJoin = "round"
    ctx.stroke()

    // Inner bright facet diamond
    ctx.beginPath()
    ctx.moveTo(0, -coreR - 2)
    ctx.lineTo(coreR, 0)
    ctx.lineTo(0, coreR + 2)
    ctx.lineTo(-coreR, 0)
    ctx.closePath()
    ctx.fillStyle = "#ffffff"
    ctx.globalAlpha = 0.85 + pulse * 0.15
    ctx.fill()
    ctx.restore()

    // Orbiting golden sparkles
    ctx.save()

    for (let s = 0; s < 3; s += 1) {
      const orbit = timeSec * 2.8 + (s * Math.PI * 2) / 3 + gem.id
      const sx = px + Math.cos(orbit) * 24
      const sy = cy + Math.sin(orbit) * 14
      drawFourPointSparkle(ctx, {
        x: sx,
        y: sy,
        size: 4 + pulse * 2.2,
        color: s === 0 ? "#ffffff" : "#fef08a",
      })
    }

    ctx.restore()

    // High-contrast floating +2 value pill
    ctx.save()
    ctx.textAlign = "center"
    ctx.textBaseline = "middle"
    ctx.font = "900 12px system-ui, -apple-system, sans-serif"
    ctx.fillStyle = "rgba(69, 26, 3, 0.94)"
    ctx.strokeStyle = "#fde047"
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.roundRect(px - 15, cy - 39, 30, 18, 9)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = "#fef9c3"
    ctx.fillText(`+${gem.value}`, px, cy - 29.5)
    ctx.restore()

    return
  }

  // Ruby multi-faceted crystal diamond
  const rw = 14
  const rh = 19

  ctx.save()
  const rubyAura = ctx.createRadialGradient(px, cy, 3, px, cy, 24 + pulse * 4)
  rubyAura.addColorStop(0, "rgba(251, 113, 133, 0.65)")
  rubyAura.addColorStop(1, "rgba(225, 29, 72, 0)")
  ctx.fillStyle = rubyAura
  ctx.beginPath()
  ctx.arc(px, cy, 24 + pulse * 4, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()

  ctx.save()
  ctx.translate(px, cy)

  // Left lit crown & lower facet
  ctx.beginPath()
  ctx.moveTo(0, -rh)
  ctx.lineTo(-rw, -3)
  ctx.lineTo(0, rh)
  ctx.lineTo(0, -3)
  ctx.closePath()
  ctx.fillStyle = "#ff2d78"
  ctx.fill()

  // Right deeper ruby facet
  ctx.beginPath()
  ctx.moveTo(0, -rh)
  ctx.lineTo(rw, -3)
  ctx.lineTo(0, rh)
  ctx.lineTo(0, -3)
  ctx.closePath()
  ctx.fillStyle = "#be185d"
  ctx.fill()

  // Upper highlight facet
  ctx.beginPath()
  ctx.moveTo(0, -rh + 2)
  ctx.lineTo(-rw * 0.68, -3)
  ctx.lineTo(0, -6)
  ctx.lineTo(rw * 0.45, -3)
  ctx.closePath()
  ctx.fillStyle = "#fbcfe8"
  ctx.fill()

  // Bright specular gleam strip
  ctx.beginPath()
  ctx.moveTo(-1, -rh + 4)
  ctx.lineTo(-rw * 0.48, -3)
  ctx.lineTo(-2, -3)
  ctx.closePath()
  ctx.fillStyle = "#ffffff"
  ctx.globalAlpha = 0.78 + pulse * 0.22
  ctx.fill()
  ctx.globalAlpha = 1

  // Outer bold dark crystal outline
  ctx.beginPath()
  ctx.moveTo(0, -rh)
  ctx.lineTo(rw, -3)
  ctx.lineTo(0, rh)
  ctx.lineTo(-rw, -3)
  ctx.closePath()
  ctx.lineWidth = 2.6
  ctx.strokeStyle = "#2a071a"
  ctx.lineJoin = "round"
  ctx.stroke()

  // Subtle rotating corner sparkles
  drawFourPointSparkle(ctx, {
    x: rw * 0.75,
    y: -rh * 0.55 + Math.sin(timeSec * 6 + gem.id) * 2,
    size: 3.6 + pulse * 1.8,
    color: "#ffffff",
  })
  drawFourPointSparkle(ctx, {
    x: -rw * 0.9,
    y: rh * 0.25,
    size: 2.6 + (1 - pulse) * 1.4,
    color: "#fbcfe8",
  })
  ctx.restore()

  // High-contrast floating +1 value pill matching Gold's +2 pill
  ctx.save()
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  ctx.font = "900 11px system-ui, -apple-system, sans-serif"
  ctx.fillStyle = "rgba(76, 5, 25, 0.94)"
  ctx.strokeStyle = "#fb7185"
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.roundRect(px - 14, cy - 33, 28, 17, 8.5)
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = "#ffe4e6"
  ctx.fillText(`+${gem.value}`, px, cy - 24)
  ctx.restore()
}

const drawPlayerSprite = (
  ctx: CanvasRenderingContext2D,
  opts: {
    player: MinigamePlayer
    state: RenderAvatarState
    phase: LavaPhase
    timeSec: number
    highlight?: boolean
  },
): void => {
  const { player, state, phase, timeSec, highlight = false } = opts
  const { px, py } = worldToPixel(state.x, state.y)
  const isStumbling = state.stumbleProgress !== null

  if (!state.alive && !isStumbling) {
    return
  }

  if (highlight && state.alive) {
    const pulse = 0.5 + 0.5 * Math.sin(timeSec * 8)
    ctx.save()
    ctx.beginPath()
    ctx.ellipse(px, py + 2, 30 + pulse * 3, 15 + pulse * 2, 0, 0, Math.PI * 2)
    ctx.fillStyle = "rgba(34, 211, 238, 0.24)"
    ctx.fill()
    ctx.lineWidth = 4
    ctx.strokeStyle = "#67e8f9"
    ctx.stroke()
    ctx.lineWidth = 1.8
    ctx.strokeStyle = "#ffffff"
    ctx.stroke()
    ctx.restore()
  }

  const isCelebrating =
    (phase === "celebrate" || phase === "transition") && state.alive

  if (isCelebrating) {
    const pulse = 0.5 + 0.5 * Math.sin(timeSec * 6.5 + px * 0.03)
    const isFinal = phase === "celebrate"
    const rx = (isFinal ? 36 : 31) + pulse * 5
    const ry = (isFinal ? 18 : 15) + pulse * 3
    ctx.save()
    ctx.beginPath()
    ctx.ellipse(px, py + 2, rx, ry, 0, 0, Math.PI * 2)
    ctx.fillStyle = isFinal
      ? `rgba(253, 224, 71, ${0.26 + pulse * 0.16})`
      : `rgba(253, 224, 71, ${0.18 + pulse * 0.1})`
    ctx.fill()
    ctx.lineWidth = isFinal ? 3.5 : 2.5
    ctx.strokeStyle = isFinal ? "#fef08a" : "#fde047"
    ctx.stroke()
    ctx.restore()
  }

  let pose: AvatarPoseKey = "idle"

  if (isCelebrating) {
    pose = "celebrate"
  } else if (isStumbling) {
    pose = "stumble"
  } else if (state.alive && state.moving) {
    pose = "run"
  }

  const prog = state.stumbleProgress ?? 0
  const shrink = isStumbling ? clamp(1 - prog * 0.58, 0.38, 1) : 1
  const dropOffset = isStumbling ? prog * 24 : 0
  const alpha = isStumbling
    ? clamp(1 - Math.max(0, prog - 0.35) * 1.4, 0.12, 1)
    : 1

  ctx.save()
  ctx.translate(px, py + dropOffset)
  ctx.scale(shrink, shrink)
  ctx.globalAlpha = alpha
  drawAvatar(ctx, {
    avatarId: player.avatar,
    accessoryId: player.accessory,
    x: 0,
    y: -AVATAR_SIZE * 0.46,
    size: AVATAR_SIZE,
    outfit: "explorer",
    showLimbs: true,
    pose,
    facing: state.facing,
    timeSec,
    label:
      phase === "countdown" || (isStumbling && prog > 0.25)
        ? undefined
        : player.username,
  })
  ctx.restore()
}

const drawSplashRingsAndParticles = (
  ctx: CanvasRenderingContext2D,
  world: CanvasWorld,
  timeSec: number,
): void => {
  for (const r of world.rings) {
    const t = r.life / r.maxLife
    ctx.save()
    ctx.beginPath()
    ctx.ellipse(r.x, r.y, 18 + t * 52, 11 + t * 30, 0, 0, Math.PI * 2)
    ctx.strokeStyle = r.color ?? "#fde047"
    ctx.lineWidth = 4 * (1 - t)
    ctx.globalAlpha = 1 - t
    ctx.stroke()
    ctx.restore()
  }

  for (const p of world.particles) {
    const t = p.life / p.maxLife
    ctx.save()
    ctx.globalAlpha = 1 - t

    if (p.kind === "confetti") {
      ctx.translate(p.x, p.y)
      ctx.rotate(p.rotation)
      ctx.fillStyle = p.color
      ctx.fillRect(-p.radius, -p.radius * 0.55, p.radius * 2, p.radius * 1.1)
    } else {
      ctx.beginPath()
      ctx.arc(
        p.x,
        p.y,
        p.radius * (p.kind === "steam" ? 1 + t * 0.9 : 1 - t * 0.4),
        0,
        Math.PI * 2,
      )
      ctx.fillStyle = p.color
      ctx.fill()
    }

    ctx.restore()
  }

  // Subtle drifting foreground embers (positive modulo wrap)
  ctx.save()

  for (let i = 0; i < 14; i += 1) {
    const rawX =
      seededRand(i * 6.7) * CANVAS_WIDTH + Math.sin(timeSec + i * 2) * 28
    const ex = ((rawX % CANVAS_WIDTH) + CANVAS_WIDTH) % CANVAS_WIDTH
    const ey =
      CANVAS_HEIGHT -
      ((timeSec * (26 + seededRand(i + 4) * 32) +
        seededRand(i * 8.1) * CANVAS_HEIGHT) %
        CANVAS_HEIGHT)
    ctx.beginPath()
    ctx.arc(ex, ey, 2 + seededRand(i + 3) * 2.2, 0, Math.PI * 2)
    ctx.fillStyle = i % 2 === 0 ? "#fde047" : "#fb923c"
    ctx.globalAlpha = 0.55
    ctx.fill()
  }

  ctx.restore()
}

const drawBadgesAndCheers = (
  ctx: CanvasRenderingContext2D,
  world: CanvasWorld,
  opts: { timeSec: number; showCheers: boolean },
): void => {
  const { timeSec, showCheers } = opts
  ctx.save()
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"

  for (const b of world.badges) {
    const t = b.life / b.maxLife
    const alpha = t > 0.72 ? 1 - (t - 0.72) / 0.28 : 1
    let popScale = 1

    if (b.life < 0.16) {
      const p = b.life / 0.16
      popScale =
        p < 0.65 ? 0.5 + (p / 0.65) * 0.68 : 1.18 - ((p - 0.65) / 0.35) * 0.18
    }

    ctx.font = "800 20px system-ui, -apple-system, sans-serif"
    const padX = 16
    const w = ctx.measureText(b.text).width + padX * 2
    const h = 36
    const bx = b.x
    const by = b.y
    ctx.save()
    ctx.translate(bx, by)
    ctx.scale(popScale, popScale)
    ctx.globalAlpha = clamp(alpha, 0, 1)
    ctx.fillStyle = b.bg
    ctx.strokeStyle = b.border
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.roundRect(-w / 2, -h / 2, w, h, 18)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = b.color
    ctx.fillText(b.text, 0, 1)
    ctx.restore()
  }

  if (showCheers) {
    for (const c of world.cheers) {
      const t = c.life / c.maxLife
      let alpha = 1

      if (t < 0.12) {
        alpha = t / 0.12
      } else if (t > 0.75) {
        alpha = 1 - (t - 0.75) / 0.25
      }

      const sway = Math.sin(timeSec * 3.5 + c.id) * 14
      const x = clamp(c.baseX + sway, 76, CANVAS_WIDTH - 76)
      ctx.font = "700 15px system-ui, -apple-system, sans-serif"
      const w = Math.min(180, ctx.measureText(c.text).width + 24)
      ctx.globalAlpha = clamp(alpha, 0, 1)
      ctx.fillStyle = "rgba(15, 23, 42, 0.88)"
      ctx.strokeStyle = "#fbbf24"
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.roundRect(x - w / 2, c.y - 16, w, 32, 16)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = "#fef9c3"
      ctx.fillText(c.text, x, c.y + 1, w - 16)
    }
  }

  ctx.restore()
}

const drawScreenCheers = (
  ctx: CanvasRenderingContext2D,
  world: CanvasWorld,
  opts: { timeSec: number; width: number; height: number },
): void => {
  if (world.cheers.length === 0) {
    return
  }

  const { timeSec, width } = opts
  ctx.save()
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  ctx.font = "800 15px system-ui, -apple-system, sans-serif"

  for (const c of world.cheers) {
    const t = c.life / c.maxLife
    let alpha = 1

    if (t < 0.14) {
      alpha = t / 0.14
    } else if (t > 0.7) {
      alpha = 1 - (t - 0.7) / 0.3
    }

    const sway = Math.sin(timeSec * 4.2 + c.id) * 10
    const x = clamp(c.baseX + sway, 52, Math.max(52, width - 52))
    const w = Math.min(160, ctx.measureText(c.text).width + 26)
    ctx.globalAlpha = clamp(alpha, 0, 1)
    ctx.fillStyle = "rgba(15, 23, 42, 0.9)"
    ctx.strokeStyle = "#fbbf24"
    ctx.lineWidth = 2.5
    ctx.beginPath()
    ctx.roundRect(x - w / 2, c.y - 16, w, 32, 16)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = "#fef08a"
    ctx.fillText(c.text, x, c.y + 1, w - 16)
  }

  ctx.restore()
}

const drawCountdownAndGo = (
  ctx: CanvasRenderingContext2D,
  opts: {
    frame: FloorIsLavaFrame
    phaseElapsed: number
    width: number
    height: number
    compact?: boolean
  },
): void => {
  const { frame, phaseElapsed, width, height, compact = false } = opts

  if (frame.phase === "countdown") {
    const count = Math.max(1, Math.ceil(frame.phaseTimeLeft))
    const frac = frame.phaseTimeLeft - Math.floor(frame.phaseTimeLeft)
    const pop = 1 + frac * frac * 0.28
    const tier = getDifficultyMeta(frame.difficulty)
    const tierText = frame.tierLabel
      ? frame.tierLabel.toUpperCase()
      : tier.label
    const roundNum = frame.roundNumber ?? 1
    const badgeW = compact ? 254 : 384
    const badgeH = compact ? 102 : 138
    const bx = (width - badgeW) / 2
    const by = (height - badgeH) / 2

    ctx.save()
    ctx.fillStyle = "rgba(2, 6, 23, 0.26)"
    ctx.fillRect(0, 0, width, height)
    ctx.fillStyle = "#0f172a"
    ctx.strokeStyle = tier.strokeColor
    ctx.lineWidth = compact ? 3 : 4.5
    ctx.beginPath()
    ctx.roundRect(bx, by, badgeW, badgeH, compact ? 18 : 24)
    ctx.fill()
    ctx.stroke()

    ctx.textAlign = "center"
    ctx.textBaseline = "middle"
    ctx.fillStyle = tier.textColor
    ctx.font = compact
      ? "800 10.5px system-ui, -apple-system, sans-serif"
      : "800 14px system-ui, -apple-system, sans-serif"
    ctx.fillText(
      `ROUND ${roundNum} · HEAT ${frame.heatNumber}/${frame.totalHeats} · ${tierText}`,
      width / 2,
      by + (compact ? 18 : 24),
      badgeW - 20,
    )

    ctx.fillStyle = "#f8fafc"
    ctx.font = compact
      ? "800 14px system-ui, -apple-system, sans-serif"
      : "800 20px system-ui, -apple-system, sans-serif"
    ctx.fillText(
      frame.mapName,
      width / 2,
      by + (compact ? 35 : 48),
      badgeW - 24,
    )

    ctx.save()
    ctx.translate(width / 2, by + (compact ? 70 : 96))
    ctx.scale(pop, pop)
    ctx.fillStyle = "#fde047"
    ctx.strokeStyle = "#450a0a"
    ctx.lineWidth = compact ? 5 : 7
    ctx.font = compact
      ? "900 48px system-ui, -apple-system, sans-serif"
      : "900 72px system-ui, -apple-system, sans-serif"
    const digit = String(count)
    ctx.strokeText(digit, 0, 0)
    ctx.fillText(digit, 0, 0)
    ctx.restore()
    ctx.restore()

    return
  }

  if (frame.wave === 1 && frame.phase === "scramble" && phaseElapsed < 0.55) {
    const t = phaseElapsed / 0.55
    const scale = 0.85 + t * 0.45
    const alpha = clamp(1 - t * 1.15, 0, 1)

    ctx.save()
    ctx.globalAlpha = alpha
    ctx.translate(width / 2, height / 2)
    ctx.scale(scale, scale)
    ctx.textAlign = "center"
    ctx.textBaseline = "middle"
    ctx.fillStyle = "#fde047"
    ctx.strokeStyle = "#7c2d12"
    ctx.lineWidth = compact ? 6 : 10
    ctx.font = compact
      ? "900 58px system-ui, -apple-system, sans-serif"
      : "900 96px system-ui, -apple-system, sans-serif"
    ctx.strokeText("GO!", 0, 0)
    ctx.fillText("GO!", 0, 0)
    ctx.restore()
  }
}

const getOverallChampionSummary = (
  frame: FloorIsLavaFrame,
  players: MinigamePlayer[],
): { headline: string; subline: string } => {
  let bestHeats = 0
  let bestGems = 0

  for (const player of players) {
    const av = frame.avatars[player.clientId]
    const heats = av?.heatsSurvived ?? 0
    const gems = av?.gemPoints ?? 0

    if (heats > bestHeats || (heats === bestHeats && gems > bestGems)) {
      bestHeats = heats
      bestGems = gems
    }
  }

  if (bestHeats <= 0 && bestGems <= 0) {
    return {
      headline: `ROUND ${frame.roundNumber ?? 1} COMPLETE!`,
      subline: "Watch out — the volcano heats up next!",
    }
  }

  const champions = players.filter((player) => {
    const av = frame.avatars[player.clientId]

    return (
      (av?.heatsSurvived ?? 0) === bestHeats &&
      (av?.gemPoints ?? 0) === bestGems
    )
  })
  const statParts: string[] = []
  const totalHeatsPlayed = Math.max(
    frame.totalHeatsCompleted ?? frame.totalHeats,
    bestHeats,
  )

  if (bestHeats > 0) {
    statParts.push(`${bestHeats}/${totalHeatsPlayed} Heats Survived`)
  }

  if (bestGems > 0) {
    statParts.push(`${bestGems} ${bestGems === 1 ? "pt" : "pts"}`)
  }

  const extraCount = champions.length - 4
  const names = champions
    .slice(0, 4)
    .map((p) => p.username)
    .join(" · ")
  const displayNames = extraCount > 0 ? `${names} +${extraCount} more` : names

  return {
    headline: `ROUND ${frame.roundNumber ?? 1} COMPLETE!`,
    subline: `${displayNames} — ${statParts.join(" · ")}`,
  }
}

const drawCelebrateFadeVeil = (
  ctx: CanvasRenderingContext2D,
  opts: {
    phaseTimeLeft: number
    width: number
    height: number
    compact?: boolean
  },
): void => {
  const { phaseTimeLeft, width, height, compact = false } = opts

  if (phaseTimeLeft >= 0.85) {
    return
  }

  const u = clamp((0.85 - phaseTimeLeft) / 0.85, 0, 1)
  const eased = u * u * (3 - 2 * u)
  const textU = clamp((0.7 - phaseTimeLeft) / 0.55, 0, 1)
  const textAlpha = textU * textU * (3 - 2 * textU)
  const pillW = Math.min(compact ? 236 : 390, width - 32)
  const pillH = compact ? 48 : 74

  ctx.save()
  ctx.fillStyle = `rgba(2, 6, 23, ${eased * 0.86})`
  ctx.fillRect(0, 0, width, height)
  ctx.globalAlpha = textAlpha
  ctx.fillStyle = "rgba(15, 23, 42, 0.9)"
  ctx.strokeStyle = "#fde047"
  ctx.lineWidth = compact ? 2.5 : 3.5
  ctx.beginPath()
  ctx.roundRect(
    (width - pillW) / 2,
    (height - pillH) / 2,
    pillW,
    pillH,
    pillH / 2,
  )
  ctx.fill()
  ctx.stroke()
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  ctx.fillStyle = "#fef08a"
  ctx.font = compact
    ? "800 18px system-ui, -apple-system, sans-serif"
    : "900 32px system-ui, -apple-system, sans-serif"
  ctx.fillText("Wrapping up...", width / 2, height / 2 + 1)
  ctx.restore()
}

const drawCompactPhaseOverlay = (
  ctx: CanvasRenderingContext2D,
  frame: FloorIsLavaFrame,
  opts: {
    players: MinigamePlayer[]
    width: number
    height: number
    compact: boolean
  },
): void => {
  const { players, width, height, compact } = opts

  if (frame.phase === "transition") {
    const survivors = players.filter((p) => frame.avatars[p.clientId]?.alive)
    const headline =
      survivors.length > 0
        ? `HEAT ${frame.heatNumber} CLEAR!`
        : `HEAT ${frame.heatNumber} OVER!`
    const nextHeat = Math.min(frame.heatNumber + 1, frame.totalHeats)
    const subline =
      survivors.length > 0
        ? `${survivors.length} survived · Next: Heat ${nextHeat}/${frame.totalHeats}`
        : `Everyone in the lava · Next: Heat ${nextHeat}/${frame.totalHeats}`
    const bw = Math.min(compact ? 320 : 500, width - 24)
    const bh = compact ? 62 : 88
    const bx = (width - bw) / 2
    const by = compact ? 12 : 20

    ctx.save()
    ctx.fillStyle = "rgba(15, 23, 42, 0.88)"
    ctx.strokeStyle = "#fde047"
    ctx.lineWidth = compact ? 3 : 4
    ctx.beginPath()
    ctx.roundRect(bx, by, bw, bh, compact ? 14 : 18)
    ctx.fill()
    ctx.stroke()

    ctx.textAlign = "center"
    ctx.textBaseline = "middle"
    ctx.fillStyle = "#fef08a"
    ctx.font = compact
      ? "900 20px system-ui, -apple-system, sans-serif"
      : "900 28px system-ui, -apple-system, sans-serif"
    ctx.fillText(headline, width / 2, by + (compact ? 23 : 33))
    ctx.fillStyle = "#e2e8f0"
    ctx.font = compact
      ? "700 11px system-ui, -apple-system, sans-serif"
      : "700 16px system-ui, -apple-system, sans-serif"
    ctx.fillText(subline, width / 2, by + (compact ? 45 : 64), bw - 22)
    ctx.restore()

    return
  }

  if (frame.phase === "celebrate") {
    const { headline, subline } = getOverallChampionSummary(frame, players)
    const bw = Math.min(compact ? 320 : 540, width - 24)
    const bh = compact ? 64 : 92
    const bx = (width - bw) / 2
    const by = compact ? 12 : 20

    ctx.save()
    ctx.fillStyle = "rgba(15, 23, 42, 0.9)"
    ctx.strokeStyle = "#fde047"
    ctx.lineWidth = compact ? 3 : 4
    ctx.beginPath()
    ctx.roundRect(bx, by, bw, bh, compact ? 14 : 18)
    ctx.fill()
    ctx.stroke()

    ctx.textAlign = "center"
    ctx.textBaseline = "middle"
    ctx.fillStyle = "#fef08a"
    ctx.font = compact
      ? "900 20px system-ui, -apple-system, sans-serif"
      : "900 30px system-ui, -apple-system, sans-serif"
    ctx.fillText(headline, width / 2, by + (compact ? 24 : 35))
    ctx.fillStyle = "#e2e8f0"
    ctx.font = compact
      ? "700 12px system-ui, -apple-system, sans-serif"
      : "700 17px system-ui, -apple-system, sans-serif"
    ctx.fillText(subline, width / 2, by + (compact ? 47 : 67), bw - 24)
    ctx.restore()
    drawCelebrateFadeVeil(ctx, {
      phaseTimeLeft: frame.phaseTimeLeft,
      width,
      height,
      compact,
    })
  }
}

const drawPhaseOverlay = (
  ctx: CanvasRenderingContext2D,
  frame: FloorIsLavaFrame,
  opts: { players: MinigamePlayer[]; width: number; height: number },
): void => {
  const { players, width, height } = opts
  const compact = Math.min(width, height) < 460

  if (frame.phase === "transition") {
    const survivors = players.filter((p) => frame.avatars[p.clientId]?.alive)
    const headline =
      survivors.length > 0
        ? `HEAT ${frame.heatNumber} CLEAR!`
        : `HEAT ${frame.heatNumber} OVER!`
    const nextHeat = Math.min(frame.heatNumber + 1, frame.totalHeats)
    const subline =
      survivors.length > 0
        ? `${survivors.length} survived · Next: Heat ${nextHeat}/${frame.totalHeats}`
        : `Everyone in the lava · Next: Heat ${nextHeat}/${frame.totalHeats}`
    const bw = Math.min(580, width - 32)
    const bh = compact ? 84 : 102
    const bx = (width - bw) / 2
    const by = (height - bh) / 2

    ctx.save()
    ctx.fillStyle = "rgba(2, 6, 23, 0.28)"
    ctx.fillRect(0, 0, width, height)
    ctx.fillStyle = "rgba(15, 23, 42, 0.94)"
    ctx.strokeStyle = "#fde047"
    ctx.lineWidth = 4
    ctx.beginPath()
    ctx.roundRect(bx, by, bw, bh, 22)
    ctx.fill()
    ctx.stroke()

    ctx.textAlign = "center"
    ctx.textBaseline = "middle"
    ctx.fillStyle = "#fef08a"
    ctx.font = compact
      ? "900 28px system-ui, -apple-system, sans-serif"
      : "900 36px system-ui, -apple-system, sans-serif"
    ctx.fillText(headline, width / 2, by + (compact ? 32 : 39))
    ctx.fillStyle = "#e2e8f0"
    ctx.font = compact
      ? "700 15px system-ui, -apple-system, sans-serif"
      : "700 19px system-ui, -apple-system, sans-serif"
    ctx.fillText(subline, width / 2, by + (compact ? 62 : 78), bw - 40)
    ctx.restore()

    return
  }

  if (frame.phase === "celebrate") {
    const { headline, subline } = getOverallChampionSummary(frame, players)

    ctx.save()
    const bw = Math.min(640, width - 32)
    const bh = compact ? 90 : 112
    const bx = (width - bw) / 2
    const by = compact ? 14 : 22
    ctx.fillStyle = "rgba(15, 23, 42, 0.9)"
    ctx.strokeStyle = "#fde047"
    ctx.lineWidth = 4
    ctx.beginPath()
    ctx.roundRect(bx, by, bw, bh, 22)
    ctx.fill()
    ctx.stroke()

    ctx.textAlign = "center"
    ctx.textBaseline = "middle"
    ctx.fillStyle = "#fef08a"
    ctx.font = compact
      ? "900 30px system-ui, -apple-system, sans-serif"
      : "900 38px system-ui, -apple-system, sans-serif"
    ctx.fillText(headline, width / 2, by + (compact ? 34 : 44))
    ctx.fillStyle = "#e2e8f0"
    ctx.font = compact
      ? "700 16px system-ui, -apple-system, sans-serif"
      : "700 20px system-ui, -apple-system, sans-serif"
    ctx.fillText(subline, width / 2, by + (compact ? 66 : 84), bw - 40)
    ctx.restore()
    drawCelebrateFadeVeil(ctx, {
      phaseTimeLeft: frame.phaseTimeLeft,
      width,
      height,
      compact,
    })
  }
}

const drawWarmupCanvas = (
  ctx: CanvasRenderingContext2D,
  opts: { timeSec: number; width: number; height: number; world?: CanvasWorld },
): void => {
  const { timeSec, width, height, world } = opts
  drawMagmaBackground(ctx, DEFAULT_PALETTE, {
    timeSec,
    width,
    height,
    world,
    mapId: "warmup",
  })
  ctx.save()
  const pillW = Math.min(380, width - 32)
  ctx.fillStyle = "rgba(15, 23, 42, 0.82)"
  ctx.strokeStyle = "#fb923c"
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.roundRect(width / 2 - pillW / 2, height / 2 - 42, pillW, 84, 24)
  ctx.fill()
  ctx.stroke()
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  ctx.fillStyle = "#fef08a"
  ctx.font = "800 26px system-ui, -apple-system, sans-serif"
  ctx.fillText("Get ready!", width / 2, height / 2)
  ctx.restore()
}

const replaceNumberSet = (
  target: Set<number>,
  source: Iterable<number>,
): void => {
  target.clear()

  for (const value of source) {
    target.add(value)
  }
}

const applyFrameEventToWorld = (
  world: CanvasWorld,
  payload: FloorIsLavaFrame,
  onSfx?: (
    key: SfxKey,
    options?: {
      playbackRate?: number
      gain?: number
      preservesPitch?: boolean
    },
  ) => void,
): void => {
  const { prevPhase } = world

  if (payload.phase === "countdown") {
    const digit = Math.max(1, Math.ceil(payload.phaseTimeLeft))

    if (world.lastCountdownDigit !== digit) {
      world.lastCountdownDigit = digit
      onSfx?.("countdown-tick")
    }
  } else {
    world.lastCountdownDigit = null
  }

  const isFinalNow =
    (payload.phase === "warning" || payload.phase === "drop") &&
    payload.timeLeft <= 0
  const triggeredFinalThisFrame = isFinalNow && !world.wasFinalWave

  if (triggeredFinalThisFrame) {
    world.wasFinalWave = true
    world.finalWaveBannerAt = performance.now() / 1000
    onSfx?.("countdown-go", { playbackRate: 1.15, gain: 0.72 })
  } else if (
    !isFinalNow &&
    payload.phase !== "warning" &&
    payload.phase !== "drop"
  ) {
    world.wasFinalWave = false
  }

  // Urgent warning tick accent right before tiles drop (skip if FINAL WAVE fired on this frame)
  if (payload.phase === "warning") {
    if (
      !triggeredFinalThisFrame &&
      payload.phaseTimeLeft <= 0.65 &&
      !world.lastWarningUrgentTick
    ) {
      world.lastWarningUrgentTick = true
      onSfx?.("countdown-tick", { playbackRate: 1.28, gain: 0.78 })
    }
  } else {
    world.lastWarningUrgentTick = false
  }

  if (payload.phase !== prevPhase) {
    if (prevPhase === "drop") {
      replaceNumberSet(world.lastLavaSet, world.prevLavaSet)
    }

    const anyAlive = Object.values(payload.avatars).some((av) => av?.alive)

    world.prevPhase = payload.phase
    world.phaseEnteredAt = performance.now() / 1000

    if (prevPhase === "countdown" && payload.phase === "scramble") {
      onSfx?.("countdown-go")
    } else if (payload.phase === "warning") {
      onSfx?.("warning")
    } else if (payload.phase === "drop") {
      onSfx?.("lava-drop")
      triggerShake(world, 8.5)
      triggerEdgeFlash(world, "#fb923c", 0.55)
      spawnDropRimSparks(world, payload.lavaTiles)
    } else if (payload.phase === "transition") {
      if (anyAlive) {
        onSfx?.("celebrate")
      } else {
        onSfx?.("lava-drop", { playbackRate: 0.78, gain: 0.65 })
      }
    } else if (payload.phase === "celebrate") {
      if (anyAlive) {
        onSfx?.("celebrate")
      } else {
        onSfx?.("lava-drop", { playbackRate: 0.75, gain: 0.68 })
      }
    }

    if (payload.phase === "transition" && anyAlive) {
      spawnConfettiBurst(world, 28)
    }

    if (payload.phase === "celebrate" && !world.confettiSpawned) {
      world.confettiSpawned = true
      world.celebrateBurstStage = anyAlive ? 1 : 3

      if (anyAlive) {
        spawnConfettiBurst(world, 65)
      }
    } else if (payload.phase !== "celebrate") {
      world.confettiSpawned = false
      world.celebrateBurstStage = 0
    }
  }

  if (payload.phase === "drop") {
    replaceNumberSet(world.prevLavaSet, payload.lavaTiles)
  }

  replaceNumberSet(world.warnSet, payload.warningTiles)
  replaceNumberSet(world.lavaSet, payload.lavaTiles)
  world.frame = payload
}

const drawFinalWaveFlash = (
  ctx: CanvasRenderingContext2D,
  world: CanvasWorld,
  opts: { timeSec: number; width: number; height: number; compact?: boolean },
): void => {
  if (world.finalWaveBannerAt === null) {
    return
  }

  const elapsed = opts.timeSec - world.finalWaveBannerAt

  if (elapsed < 0 || elapsed > 0.9) {
    return
  }

  const t = elapsed / 0.9
  const scale = 0.88 + t * 0.28
  const alpha = clamp(1 - t * 1.15, 0, 1)

  ctx.save()
  ctx.globalAlpha = alpha
  ctx.translate(opts.width / 2, opts.height * 0.28)
  ctx.scale(scale, scale)
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  ctx.fillStyle = "#fde047"
  ctx.strokeStyle = "#7f1d1d"
  ctx.lineWidth = opts.compact ? 5 : 8
  ctx.font = opts.compact
    ? "900 32px system-ui, -apple-system, sans-serif"
    : "900 54px system-ui, -apple-system, sans-serif"
  ctx.strokeText("FINAL WAVE!", 0, 0)
  ctx.fillText("FINAL WAVE!", 0, 0)
  ctx.restore()
}

const drawOverflowBadge = (
  ctx: CanvasRenderingContext2D,
  overflowCount: number,
): void => {
  if (overflowCount <= 0) {
    return
  }

  const label = `+${overflowCount} more`
  ctx.save()
  ctx.font = "800 13px system-ui, -apple-system, sans-serif"
  const w = ctx.measureText(label).width + 20
  const x = ORIGIN_X + BOARD_W - w - 6
  const y = ORIGIN_Y + 8
  ctx.fillStyle = "rgba(15, 23, 42, 0.88)"
  ctx.strokeStyle = "#fde047"
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.roundRect(x, y, w, 26, 13)
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = "#fef08a"
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  ctx.fillText(label, x + w / 2, y + 13.5)
  ctx.restore()
}

const drawEdgeFlash = (
  ctx: CanvasRenderingContext2D,
  world: CanvasWorld,
  opts: { width: number; height: number },
): void => {
  if (world.edgeFlashAlpha <= 0.01) {
    return
  }

  const { width, height } = opts
  const grad = ctx.createRadialGradient(
    width / 2,
    height / 2,
    Math.min(width, height) * 0.25,
    width / 2,
    height / 2,
    Math.max(width, height) * 0.65,
  )
  grad.addColorStop(0, "rgba(0, 0, 0, 0)")
  grad.addColorStop(1, world.edgeFlashColor)
  ctx.save()
  ctx.globalAlpha = world.edgeFlashAlpha
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, width, height)
  ctx.restore()
}

const renderWorldLayers = (
  ctx: CanvasRenderingContext2D,
  world: CanvasWorld,
  info: {
    players: MinigamePlayer[]
    timeSec: number
    dt: number
    highlightClientId?: string
    hideWorldCheers?: boolean
    skipBackground?: boolean
    capAvatars?: boolean
    cullBounds?: {
      minX: number
      maxX: number
      minY: number
      maxY: number
    }
  },
): number => {
  const { frame } = world
  const {
    players,
    timeSec,
    dt,
    highlightClientId,
    hideWorldCheers = false,
    skipBackground = false,
    capAvatars = false,
    cullBounds,
  } = info

  if (!frame) {
    return 0
  }

  const isInsideCullBounds = (wx: number, wy: number): boolean => {
    if (!cullBounds) {
      return true
    }

    const { px, py } = worldToPixel(wx, wy)

    return (
      px >= cullBounds.minX &&
      px <= cullBounds.maxX &&
      py >= cullBounds.minY &&
      py <= cullBounds.maxY
    )
  }

  const palette = getMapPalette(frame.mapId)
  const { warnSet, lavaSet, depthItems } = world
  const phaseElapsed = Math.max(0, timeSec - world.phaseEnteredAt)

  if (frame.phase === "celebrate") {
    if (phaseElapsed >= 0.85 && world.celebrateBurstStage < 2) {
      world.celebrateBurstStage = 2
      spawnConfettiBurst(world, 45)
    }

    if (phaseElapsed >= 1.65 && world.celebrateBurstStage < 3) {
      world.celebrateBurstStage = 3
      spawnConfettiBurst(world, 35)
    }
  }

  if (!skipBackground) {
    drawMagmaBackground(ctx, palette, { timeSec, world, mapId: frame.mapId })
  }

  drawArenaCliff(ctx, {
    palette,
    lavaSet,
    timeSec,
    world,
    mapId: frame.mapId,
  })

  for (const idx of TILE_INDICES) {
    if (cullBounds) {
      const col = idx % GRID_COLS
      const row = Math.floor(idx / GRID_COLS)

      if (!isInsideCullBounds(col + 0.5, row + 0.5)) {
        continue
      }
    }

    drawArenaTile(ctx, {
      index: idx,
      palette,
      frame,
      timeSec,
      phaseElapsed,
      isWarning: warnSet.has(idx),
      isLava: lavaSet.has(idx),
      wasLava: world.lastLavaSet.has(idx),
      world,
    })
  }

  syncRenderAvatars(world, frame, dt)
  depthItems.length = 0

  for (let i = 0; i < frame.barriers.length; i += 1) {
    const barrierIdx = frame.barriers[i]
    const row = Math.floor(barrierIdx / GRID_COLS)
    const col = barrierIdx % GRID_COLS

    if (!isInsideCullBounds(col + 0.5, row + 0.5)) {
      continue
    }

    depthItems.push({ sortY: row + 0.98, kind: "barrier", index: i })
  }

  const gems = frame.gems ?? []

  for (let i = 0; i < gems.length; i += 1) {
    const gem = gems[i]
    const row = Math.floor(gem.tile / GRID_COLS)
    const col = gem.tile % GRID_COLS

    if (!isInsideCullBounds(col + 0.5, row + 0.5)) {
      continue
    }

    depthItems.push({ sortY: row + 0.52, kind: "gem", index: i })
  }

  let drawnPlayers = 0
  let totalVisiblePlayers = 0
  const maxPriorityPass = capAvatars ? 2 : 1

  for (let pass = 0; pass < maxPriorityPass; pass += 1) {
    for (let i = 0; i < players.length; i += 1) {
      const player = players[i]
      const state = world.avatars.get(player.clientId)

      if (!state || (!state.alive && state.stumbleProgress === null)) {
        continue
      }

      const isAlivePriority =
        state.alive || player.clientId === highlightClientId

      if (capAvatars && (pass === 0) !== isAlivePriority) {
        continue
      }

      if (!isInsideCullBounds(state.x, state.y)) {
        continue
      }

      totalVisiblePlayers += 1

      if (
        capAvatars &&
        drawnPlayers >= MAX_HOST_AVATARS &&
        player.clientId !== highlightClientId
      ) {
        continue
      }

      drawnPlayers += 1
      depthItems.push({ sortY: state.y, kind: "player", index: i })
    }
  }

  world.overflowAvatars = Math.max(0, totalVisiblePlayers - drawnPlayers)
  depthItems.sort((a, b) => a.sortY - b.sortY)

  for (const item of depthItems) {
    if (item.kind === "barrier") {
      drawBarrierBlock(ctx, {
        index: frame.barriers[item.index],
        palette,
        timeSec,
      })
    } else if (item.kind === "gem") {
      drawArenaGem(ctx, { gem: gems[item.index], timeSec })
    } else {
      const player = players[item.index]
      const state = world.avatars.get(player.clientId)

      if (state) {
        drawPlayerSprite(ctx, {
          player,
          state,
          phase: frame.phase,
          timeSec,
          highlight: player.clientId === highlightClientId,
        })
      }
    }
  }

  if (capAvatars && world.overflowAvatars > 0) {
    drawOverflowBadge(ctx, world.overflowAvatars)
  }

  drawSplashRingsAndParticles(ctx, world, timeSec)
  drawBadgesAndCheers(ctx, world, {
    timeSec,
    showCheers: !hideWorldCheers,
  })

  return phaseElapsed
}

const renderCanvasScene = (
  ctx: CanvasRenderingContext2D,
  world: CanvasWorld,
  info: {
    players: MinigamePlayer[]
    timeSec: number
    dt: number
    width: number
    height: number
  },
): void => {
  const { players, timeSec, dt, width, height } = info
  const { frame } = world

  if (!frame) {
    drawWarmupCanvas(ctx, { timeSec, width, height, world })

    return
  }

  const palette = getMapPalette(frame.mapId)
  drawMagmaBackground(ctx, palette, {
    timeSec,
    width,
    height,
    world,
    mapId: frame.mapId,
  })

  const fitZoom = clamp(
    Math.min((width - 22) / (BOARD_W + 34), (height - 16) / (BOARD_H + 92)),
    0.35,
    2.2,
  )
  const focusX = CANVAS_WIDTH / 2
  const focusY = ORIGIN_Y + BOARD_H / 2 - 6
  const shakeX =
    world.shakeIntensity > 0 ? Math.sin(timeSec * 67) * world.shakeIntensity : 0
  const shakeY =
    world.shakeIntensity > 0
      ? Math.cos(timeSec * 59) * world.shakeIntensity * 0.75
      : 0

  ctx.save()
  ctx.translate(width / 2 + shakeX, height / 2 + shakeY)
  ctx.scale(fitZoom, fitZoom)
  ctx.translate(-focusX, -focusY)
  const phaseElapsed = renderWorldLayers(ctx, world, {
    players,
    timeSec,
    dt,
    skipBackground: true,
    capAvatars: true,
  })
  ctx.restore()

  drawEdgeFlash(ctx, world, { width, height })
  drawFinalWaveFlash(ctx, world, {
    timeSec,
    width,
    height,
    compact: Math.min(width, height) < 460,
  })
  drawCountdownAndGo(ctx, {
    frame,
    phaseElapsed,
    width,
    height,
    compact: Math.min(width, height) < 460,
  })
  drawPhaseOverlay(ctx, frame, { players, width, height })
}

const renderPlayerCameraScene = (
  ctx: CanvasRenderingContext2D,
  world: CanvasWorld,
  info: {
    cam: CameraState
    myClientId: string
    players: MinigamePlayer[]
    timeSec: number
    dt: number
    width: number
    height: number
  },
): void => {
  const { cam, myClientId, players, timeSec, dt, width, height } = info
  const { frame } = world
  const minDim = Math.min(width, height)
  const compact = minDim < 520
  const topInset = compact ? 42 : 52
  const fitBoardZoom = Math.min(
    (width - 16) / (BOARD_W + 28),
    (height - topInset - 12) / (BOARD_H + 66),
  )

  if (!frame) {
    ctx.fillStyle = DEFAULT_PALETTE.magmaDeep
    ctx.fillRect(0, 0, width, height)
    ctx.save()
    ctx.textAlign = "center"
    ctx.textBaseline = "middle"
    ctx.fillStyle = "#fef08a"
    ctx.font = compact
      ? "800 18px system-ui, -apple-system, sans-serif"
      : "800 24px system-ui, -apple-system, sans-serif"
    ctx.fillText("Get ready!", width / 2, height / 2)
    ctx.restore()

    return
  }

  const palette = getMapPalette(frame.mapId)
  const meState = world.avatars.get(myClientId)
  const shouldFollowMe =
    frame.phase !== "transition" &&
    frame.phase !== "celebrate" &&
    meState !== undefined &&
    (meState.alive ||
      meState.stumbleProgress !== null ||
      frame.phase === "countdown")
  const isTinyViewport = width / Math.max(1, height) < 1.05 && width < 520
  let targetZoom = clamp(fitBoardZoom, 0.32, 1.35)
  let targetX = CANVAS_WIDTH / 2
  let targetY = ORIGIN_Y + BOARD_H / 2 - (topInset - 8) / (2 * targetZoom)

  if (
    shouldFollowMe &&
    (isTinyViewport || AVATAR_SIZE * fitBoardZoom < MIN_READABLE_AVATAR_PX)
  ) {
    targetZoom = clamp(
      Math.max(fitBoardZoom, FOLLOW_TARGET_AVATAR_PX / AVATAR_SIZE),
      fitBoardZoom,
      1.35,
    )
    const { px, py } = worldToPixel(meState.x, meState.y)
    const halfW = width / (2 * targetZoom)
    const halfH = height / (2 * targetZoom)
    const minX = ORIGIN_X - 40 + halfW
    const maxX = ORIGIN_X + BOARD_W + 40 - halfW
    const minY = ORIGIN_Y - 48 + halfH
    const maxY = ORIGIN_Y + BOARD_H + 56 - halfH
    targetX = minX >= maxX ? CANVAS_WIDTH / 2 : clamp(px, minX, maxX)
    targetY = minY >= maxY ? ORIGIN_Y + BOARD_H / 2 + 4 : clamp(py, minY, maxY)
  }

  if (!cam.initialized) {
    cam.x = targetX
    cam.y = targetY
    cam.zoom = targetZoom
    cam.initialized = true
  } else {
    const camBlend = 1 - Math.exp(-10 * dt)
    cam.x += (targetX - cam.x) * camBlend
    cam.y += (targetY - cam.y) * camBlend
    cam.zoom += (targetZoom - cam.zoom) * camBlend
  }

  const shakeX =
    world.shakeIntensity > 0
      ? Math.sin(timeSec * 67) * world.shakeIntensity * 0.6
      : 0
  const shakeY =
    world.shakeIntensity > 0
      ? Math.cos(timeSec * 59) * world.shakeIntensity * 0.45
      : 0

  drawMagmaBackground(ctx, palette, {
    timeSec,
    width,
    height,
    world,
    mapId: frame.mapId,
  })
  ctx.save()
  ctx.translate(width / 2 + shakeX, height / 2 + shakeY)
  ctx.scale(cam.zoom, cam.zoom)
  ctx.translate(-cam.x, -cam.y)
  const cullPad = AVATAR_SIZE * 2.5
  const viewHalfW = width / (2 * cam.zoom)
  const viewHalfH = height / (2 * cam.zoom)
  const phaseElapsed = renderWorldLayers(ctx, world, {
    players,
    timeSec,
    dt,
    highlightClientId: myClientId,
    hideWorldCheers: true,
    skipBackground: true,
    cullBounds: {
      minX: cam.x - viewHalfW - cullPad,
      maxX: cam.x + viewHalfW + cullPad,
      minY: cam.y - viewHalfH - cullPad,
      maxY: cam.y + viewHalfH + cullPad,
    },
  })
  ctx.restore()

  drawEdgeFlash(ctx, world, { width, height })

  // Subtle personal warning-tile edge pulse while standing on melting stone
  if (frame.phase === "warning" && meState?.alive) {
    const myCol = clamp(Math.floor(meState.x), 0, GRID_COLS - 1)
    const myRow = clamp(Math.floor(meState.y), 0, GRID_ROWS - 1)
    const myTile = myRow * GRID_COLS + myCol

    if (world.warnSet.has(myTile)) {
      const pulse = 0.5 + 0.5 * Math.sin(timeSec * 14)
      const grad = ctx.createRadialGradient(
        width / 2,
        height / 2,
        Math.min(width, height) * 0.28,
        width / 2,
        height / 2,
        Math.max(width, height) * 0.66,
      )
      grad.addColorStop(0, "rgba(0, 0, 0, 0)")
      grad.addColorStop(1, "rgba(239, 68, 68, 0.85)")
      ctx.save()
      ctx.globalAlpha = 0.18 + pulse * 0.22
      ctx.fillStyle = grad
      ctx.fillRect(0, 0, width, height)
      ctx.restore()
    }
  }

  drawScreenCheers(ctx, world, { timeSec, width, height })
  drawFinalWaveFlash(ctx, world, { timeSec, width, height, compact })
  drawCountdownAndGo(ctx, {
    frame,
    phaseElapsed,
    width,
    height,
    compact,
  })
  drawCompactPhaseOverlay(ctx, frame, { players, width, height, compact })
}

const SpeakerIcon = ({ muted }: { muted: boolean }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2.2}
    strokeLinecap="round"
    strokeLinejoin="round"
    className="h-4 w-4 shrink-0"
    aria-hidden="true"
  >
    <path d="M11 5 6 9H2v6h4l5 4V5Z" />
    {muted ? (
      <>
        <path d="m22 9-6 6" />
        <path d="m16 9 6 6" />
      </>
    ) : (
      <>
        <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
        <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
      </>
    )}
  </svg>
)

const useTimerEventState = (onEvent: MinigameHostViewProps["onEvent"]) => {
  const [eventTimeLeft, setEventTimeLeft] = useState<number | null>(null)

  useEffect(() => {
    const offTimer = onEvent("timer", (payload) => {
      if (isTimerEvent(payload)) {
        setEventTimeLeft(payload.timeLeft)
      }
    })

    return () => {
      offTimer()
    }
  }, [onEvent])

  return eventTimeLeft
}

const getOrCreateWorld = (ref: {
  current: CanvasWorld | null
}): CanvasWorld => {
  ref.current ??= createInitialWorld()

  return ref.current
}

const HostView = ({
  players,
  roundNumber,
  timeLeft,
  onEvent,
}: MinigameHostViewProps) => {
  const canvasWrapRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const viewportRef = useRef<{ width: number; height: number }>({
    width: CANVAS_WIDTH,
    height: CANVAS_HEIGHT,
  })
  const worldRef = useRef<CanvasWorld | null>(null)
  const playersRef = useRef<MinigamePlayer[]>(players)
  const eventTimeLeft = useTimerEventState(onEvent)
  const playSfxRef = useRef<
    | ((
        _key: SfxKey,
        _options?: {
          playbackRate?: number
          gain?: number
          preservesPitch?: boolean
        },
      ) => void)
    | null
  >(null)
  const frame = useThrottledFrame<FloorIsLavaFrame>({
    onEvent,
    isFrame: isFloorIsLavaFrame,
    getPhase: (f) => `${f.heatNumber}:${f.phase}:${f.wave}`,
    onFrame: (payload) => {
      applyFrameEventToWorld(
        getOrCreateWorld(worldRef),
        payload,
        playSfxRef.current ?? undefined,
      )
    },
  })
  const campaignTier: CampaignTier = frame?.campaignTier ?? 1
  const { muted, toggleMute, playSfx, unlockBgm } = useHostAudio(campaignTier)

  useEffect(() => {
    playSfxRef.current = playSfx
  }, [playSfx])

  useEffect(() => {
    const container = canvasWrapRef.current

    if (!container) {
      return undefined
    }

    const applyRect = (rectWidth: number, rectHeight: number) => {
      if (rectWidth <= 0 && rectHeight <= 0) {
        return
      }

      viewportRef.current = {
        width: Math.max(320, Math.round(rectWidth)),
        height: Math.max(200, Math.round(rectHeight)),
      }
    }

    const initialRect = container.getBoundingClientRect()
    applyRect(initialRect.width, initialRect.height)

    if (typeof ResizeObserver === "undefined") {
      return undefined
    }

    const observer = new ResizeObserver((entries) => {
      const entry = entries.at(0)

      if (entry) {
        applyRect(entry.contentRect.width, entry.contentRect.height)
      }
    })
    observer.observe(container)

    return () => {
      observer.disconnect()
    }
  }, [])

  useEffect(() => {
    playersRef.current = players
    preloadAvatarAssets(
      players.map((p) => p.avatar ?? "bloop"),
      players.map((p) => p.accessory ?? "none"),
    )
  }, [players])

  useEffect(() => {
    const offSplash = onEvent("splash", (payload) => {
      if (isWorldPointEvent(payload)) {
        spawnSplashEffects(getOrCreateWorld(worldRef), payload)
        playSfx("splash")
      }
    })

    const offCloseCall = onEvent("closeCall", (payload) => {
      if (isWorldPointEvent(payload)) {
        spawnCloseCallBadge(getOrCreateWorld(worldRef), payload)
        playSfx("close-call")
      }
    })

    const offCheer = onEvent("cheer", (payload) => {
      if (isCheerEvent(payload)) {
        spawnCheerPill(getOrCreateWorld(worldRef), payload)
        playSfx("cheer")
      }
    })

    const offGemPickup = onEvent("gemPickup", (payload) => {
      if (isGemPickupEvent(payload)) {
        spawnGemPickupEffects(getOrCreateWorld(worldRef), payload)
        playSfx(payload.kind === "gold" ? "gold-gem-pickup" : "gem-pickup")
      }
    })

    const offGemBurn = onEvent("gemBurn", (payload) => {
      if (isGemBurnEvent(payload)) {
        spawnGemBurnEffects(getOrCreateWorld(worldRef), payload)
      }
    })

    return () => {
      offSplash()
      offCloseCall()
      offCheer()
      offGemPickup()
      offGemBurn()
    }
  }, [onEvent, playSfx])

  useEffect(() => {
    let rafId = 0
    let lastTime = performance.now()

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000))
      lastTime = now
      const canvas = canvasRef.current
      const ctx = canvas?.getContext("2d")

      if (canvas && ctx) {
        const { width, height } = viewportRef.current
        const rawDpr = window.devicePixelRatio > 0 ? window.devicePixelRatio : 1
        const dpr = Math.min(rawDpr, 2)
        const backingW = Math.round(width * dpr)
        const backingH = Math.round(height * dpr)

        if (canvas.width !== backingW || canvas.height !== backingH) {
          canvas.width = backingW
          canvas.height = backingH
        }

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
        const world = getOrCreateWorld(worldRef)
        updateWorldPhysics(world, dt)
        renderCanvasScene(ctx, world, {
          players: playersRef.current,
          timeSec: now / 1000,
          dt,
          width,
          height,
        })
      }

      rafId = window.requestAnimationFrame(tick)
    }

    rafId = window.requestAnimationFrame(tick)

    return () => {
      window.cancelAnimationFrame(rafId)
    }
  }, [])

  const displayTime =
    timeLeft ?? eventTimeLeft ?? frame?.timeLeft ?? DEFAULT_FALLBACK_TIME
  const isFinalWave =
    (frame?.phase === "warning" || frame?.phase === "drop") && displayTime <= 0
  const aliveCount = countSurvivors(frame, players)
  const tier = getDifficultyMeta(frame?.difficulty ?? "standard")
  const displayRound = frame?.roundNumber ?? roundNumber
  const tierText = frame?.tierLabel ?? tier.label

  return (
    <div
      className="flex h-full max-h-[calc(100dvh-76px)] min-h-0 w-full flex-1 flex-col gap-1.5 rounded-2xl border border-orange-500/35 bg-slate-950/95 p-2 text-white shadow-2xl"
      onPointerDown={unlockBgm}
    >
      <div className="@container flex shrink-0 flex-nowrap items-center justify-between gap-2 overflow-hidden rounded-xl border border-white/10 bg-slate-900/90 px-3 py-1.5">
        <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
          <h2 className="shrink-0 text-base font-black tracking-tight sm:text-lg lg:text-xl">
            {floorIsLavaManifest.name}
          </h2>
          <span className="shrink-0 rounded-lg bg-white/10 px-2 py-0.5 text-xs font-extrabold text-amber-200 tabular-nums sm:text-sm">
            <span className="@[960px]:hidden">
              R{displayRound} · H{frame?.heatNumber ?? 1}/
              {frame?.totalHeats ?? 2}
            </span>
            <span className="hidden @[960px]:inline">
              Round {displayRound} · Heat {frame?.heatNumber ?? 1}/
              {frame?.totalHeats ?? 2}
            </span>
          </span>
          <span className="hidden truncate text-xs font-bold text-slate-200 sm:text-sm @[840px]:inline">
            {frame?.mapName ?? "Volcanic Arena"}
          </span>
          <span
            className={`hidden min-w-0 truncate rounded-full px-2 py-0.5 text-[10px] font-extrabold tracking-wide uppercase sm:text-xs @[560px]:inline-block ${tier.badgeClass}`}
          >
            {tierText}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <span className="hidden rounded-lg bg-white/10 px-2 py-0.5 text-xs font-bold text-sky-200 tabular-nums sm:inline sm:text-sm">
            <span className="@[960px]:hidden">W{frame?.wave ?? 1}</span>
            <span className="hidden @[960px]:inline">
              Wave {frame?.wave ?? 1}
            </span>
          </span>
          <span className="rounded-lg bg-emerald-500/20 px-2 py-0.5 text-xs font-bold text-emerald-200 tabular-nums ring-1 ring-emerald-400/40 sm:text-sm">
            {aliveCount}/{players.length}
            <span className="hidden @[960px]:inline"> Alive</span>
          </span>
          <div
            className={`rounded-lg px-2.5 py-0.5 font-black tabular-nums ring-1 ${
              isFinalWave
                ? "animate-pulse bg-rose-500/40 text-sm tracking-wide text-amber-100 ring-amber-300/80 sm:text-base lg:text-xl"
                : "bg-orange-500/25 text-lg text-amber-200 ring-orange-400/50 sm:text-xl"
            }`}
          >
            {isFinalWave
              ? "FINAL WAVE!"
              : `${Math.max(0, Math.ceil(displayTime))}s`}
          </div>
          <button
            type="button"
            onClick={toggleMute}
            aria-label={muted ? "Unmute game audio" : "Mute game audio"}
            className={`flex h-8 cursor-pointer items-center gap-1 rounded-lg border px-2 text-xs font-black tracking-wide transition ${
              muted
                ? "border-rose-400/45 bg-rose-500/20 text-rose-100 hover:bg-rose-500/30"
                : "border-white/15 bg-white/10 text-slate-100 hover:bg-white/20"
            }`}
          >
            <SpeakerIcon muted={muted} />
            <span className="hidden @[760px]:inline">
              {muted ? "OFF" : "ON"}
            </span>
          </button>
        </div>
      </div>

      <div
        ref={canvasWrapRef}
        className="relative min-h-[260px] w-full flex-1 overflow-hidden rounded-xl border-2 border-orange-500/40 bg-red-950 shadow-inner"
      >
        <canvas ref={canvasRef} className="block h-full w-full" />
      </div>
    </div>
  )
}

const PlayerArenaCanvas = ({
  me,
  players,
  worldRef,
  onEvent,
  localCheerSignal,
}: {
  me: MinigamePlayer
  players: MinigamePlayer[]
  worldRef: { current: CanvasWorld | null }
  onEvent: MinigamePlayerViewProps["onEvent"]
  localCheerSignal?: { id: number; label: string } | null
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const viewportRef = useRef<{ width: number; height: number }>({
    width: DEFAULT_PLAYER_VIEW_W,
    height: DEFAULT_PLAYER_VIEW_H,
  })
  const cameraRef = useRef<CameraState>({
    x: CANVAS_WIDTH / 2,
    y: ORIGIN_Y + BOARD_H / 2 + 4,
    zoom: 0.65,
    initialized: false,
  })
  const playersRef = useRef<MinigamePlayer[]>(players)
  const myClientIdRef = useRef<string>(me.clientId)

  useEffect(() => {
    if (!localCheerSignal) {
      return
    }

    const offsetX = ((localCheerSignal.id % 3) - 1) * 32
    getOrCreateWorld(worldRef).cheers.push({
      id: localCheerSignal.id,
      text: localCheerSignal.label,
      side: localCheerSignal.id % 2 === 0 ? -1 : 1,
      baseX: viewportRef.current.width / 2 + offsetX,
      y: Math.max(80, viewportRef.current.height - 96),
      life: 0,
      maxLife: 1.85,
    })
  }, [localCheerSignal, worldRef])

  useEffect(() => {
    myClientIdRef.current = me.clientId
  }, [me.clientId])

  useEffect(() => {
    playersRef.current = players
    preloadAvatarAssets(
      players.map((p) => p.avatar ?? "bloop"),
      players.map((p) => p.accessory ?? "none"),
    )
  }, [players])

  useEffect(() => {
    const container = containerRef.current

    if (!container) {
      return undefined
    }

    const applyRect = (rectWidth: number, rectHeight: number) => {
      if (rectWidth <= 0 && rectHeight <= 0) {
        return
      }

      viewportRef.current = {
        width: Math.max(MIN_PLAYER_VIEW_DIM, Math.round(rectWidth)),
        height: Math.max(MIN_PLAYER_VIEW_DIM, Math.round(rectHeight)),
      }
    }

    const initialRect = container.getBoundingClientRect()
    applyRect(initialRect.width, initialRect.height)

    if (typeof ResizeObserver === "undefined") {
      return undefined
    }

    const observer = new ResizeObserver((entries) => {
      const entry = entries.at(0)

      if (entry) {
        applyRect(entry.contentRect.width, entry.contentRect.height)
      }
    })
    observer.observe(container)

    return () => {
      observer.disconnect()
    }
  }, [])

  useEffect(() => {
    const offSplash = onEvent("splash", (payload) => {
      if (isWorldPointEvent(payload)) {
        const world = getOrCreateWorld(worldRef)
        spawnSplashEffects(world, payload)

        if (payload.clientId === myClientIdRef.current) {
          triggerEdgeFlash(world, "rgba(244, 63, 94, 0.75)", 0.7)

          if (
            typeof navigator !== "undefined" &&
            typeof navigator.vibrate === "function"
          ) {
            navigator.vibrate(60)
          }
        }
      }
    })

    const offCloseCall = onEvent("closeCall", (payload) => {
      if (isWorldPointEvent(payload)) {
        const world = getOrCreateWorld(worldRef)
        spawnCloseCallBadge(world, payload)

        if (payload.clientId === myClientIdRef.current) {
          triggerEdgeFlash(world, "rgba(52, 211, 153, 0.7)", 0.55)
        }
      }
    })

    const offGemPickup = onEvent("gemPickup", (payload) => {
      if (isGemPickupEvent(payload)) {
        const world = getOrCreateWorld(worldRef)
        spawnGemPickupEffects(world, payload)

        if (payload.clientId === myClientIdRef.current) {
          triggerEdgeFlash(
            world,
            payload.kind === "gold"
              ? "rgba(250, 204, 21, 0.75)"
              : "rgba(251, 113, 133, 0.55)",
            payload.kind === "gold" ? 0.55 : 0.35,
          )

          if (
            typeof navigator !== "undefined" &&
            typeof navigator.vibrate === "function"
          ) {
            navigator.vibrate(payload.kind === "gold" ? 35 : 20)
          }
        }
      }
    })

    const offGemBurn = onEvent("gemBurn", (payload) => {
      if (isGemBurnEvent(payload)) {
        spawnGemBurnEffects(getOrCreateWorld(worldRef), payload)
      }
    })

    return () => {
      offSplash()
      offCloseCall()
      offGemPickup()
      offGemBurn()
    }
  }, [onEvent, worldRef])

  useEffect(() => {
    let rafId = 0
    let lastTime = performance.now()

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000))
      lastTime = now
      const canvas = canvasRef.current
      const ctx = canvas?.getContext("2d")

      if (canvas && ctx) {
        const { width, height } = viewportRef.current
        const rawDpr = window.devicePixelRatio > 0 ? window.devicePixelRatio : 1
        const dpr = Math.min(rawDpr, 2)
        const backingW = Math.round(width * dpr)
        const backingH = Math.round(height * dpr)

        if (canvas.width !== backingW || canvas.height !== backingH) {
          canvas.width = backingW
          canvas.height = backingH
        }

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
        const world = getOrCreateWorld(worldRef)
        updateWorldPhysics(world, dt)
        renderPlayerCameraScene(ctx, world, {
          cam: cameraRef.current,
          myClientId: myClientIdRef.current,
          players: playersRef.current,
          timeSec: now / 1000,
          dt,
          width,
          height,
        })
      }

      rafId = window.requestAnimationFrame(tick)
    }

    rafId = window.requestAnimationFrame(tick)

    return () => {
      window.cancelAnimationFrame(rafId)
    }
  }, [worldRef])

  return (
    <div
      ref={containerRef}
      className="pointer-events-none absolute inset-0 overflow-hidden bg-red-950"
    >
      <canvas ref={canvasRef} className="block h-full w-full" />
    </div>
  )
}

const PlayerView = ({
  me,
  players,
  roundNumber,
  timeLeft,
  sendAction,
  onEvent,
}: MinigamePlayerViewProps) => {
  const arenaRef = useRef<HTMLDivElement | null>(null)
  const worldRef = useRef<CanvasWorld | null>(null)
  const cheerReadyAtRef = useRef(0)
  const cheerCooldownTimerRef = useRef<number | null>(null)
  const nextLocalCheerIdRef = useRef(1)
  const eventTimeLeft = useTimerEventState(onEvent)
  const frame = useThrottledFrame<FloorIsLavaFrame>({
    onEvent,
    isFrame: isFloorIsLavaFrame,
    getPhase: (f) =>
      `${f.heatNumber}:${f.phase}:${f.avatars[me.clientId]?.alive ? 1 : 0}`,
    onFrame: (payload) => {
      applyFrameEventToWorld(getOrCreateWorld(worldRef), payload)
    },
  })
  const [cheersSent, setCheersSent] = useState(0)
  const [coolingDown, setCoolingDown] = useState(false)
  const [lastTappedLabel, setLastTappedLabel] = useState<string | null>(null)
  const [localCheerSignal, setLocalCheerSignal] = useState<{
    id: number
    label: string
  } | null>(null)
  const myAvatar = frame?.avatars[me.clientId]
  const myAlive = myAvatar ? myAvatar.alive : true
  const myGems = myAvatar?.gemPoints ?? 0
  const phase: LavaPhase = frame?.phase ?? "scramble"
  const displayTime =
    timeLeft ?? eventTimeLeft ?? frame?.timeLeft ?? DEFAULT_FALLBACK_TIME
  const displaySec = Math.max(0, Math.ceil(displayTime))
  const displayRound = frame?.roundNumber ?? roundNumber
  const isFinalWave =
    (frame?.phase === "warning" || frame?.phase === "drop") && displayTime <= 0
  const aliveCount = players.filter(
    (p) => frame?.avatars[p.clientId]?.alive,
  ).length
  const canControl = phase !== "transition" && phase !== "celebrate" && myAlive
  const isSpectating =
    phase !== "transition" && phase !== "celebrate" && !myAlive
  const handleMove = useCallback(
    ({ dx, dy }: { dx: number; dy: number }) => {
      sendAction("move", { dx, dy })
    },
    [sendAction],
  )
  const { visual, hasMoved, handlers } = useVirtualThumbstick({
    containerRef: arenaRef,
    enabled: canControl,
    axis: "both",
    onMove: handleMove,
  })

  useEffect(
    () => () => {
      if (cheerCooldownTimerRef.current !== null) {
        window.clearTimeout(cheerCooldownTimerRef.current)
      }
    },
    [],
  )

  const handleCheer = (label: string) => {
    const now = performance.now()

    if (now < cheerReadyAtRef.current) {
      return
    }

    cheerReadyAtRef.current = now + CHEER_COOLDOWN_MS
    setCoolingDown(true)
    setLastTappedLabel(label)
    sendAction("cheer", { label })
    setCheersSent((prev) => prev + 1)
    const id = nextLocalCheerIdRef.current
    nextLocalCheerIdRef.current += 1
    setLocalCheerSignal({ id, label })

    if (cheerCooldownTimerRef.current !== null) {
      window.clearTimeout(cheerCooldownTimerRef.current)
    }

    cheerCooldownTimerRef.current = window.setTimeout(() => {
      cheerCooldownTimerRef.current = null
      setCoolingDown(false)
      setLastTappedLabel(null)
    }, CHEER_COOLDOWN_MS)
  }

  return (
    <div
      ref={arenaRef}
      role="application"
      aria-label="Floor Is Lava player arena"
      {...handlers}
      style={{
        touchAction: "none",
        overscrollBehavior: "none",
        WebkitUserSelect: "none",
        WebkitTouchCallout: "none",
      }}
      className={`relative flex h-full min-h-0 w-full flex-1 touch-none flex-col overflow-hidden overscroll-none bg-red-950 text-white select-none ${
        canControl ? "cursor-grab active:cursor-grabbing" : "cursor-default"
      }`}
    >
      <PlayerArenaCanvas
        me={me}
        players={players}
        worldRef={worldRef}
        onEvent={onEvent}
        localCheerSignal={localCheerSignal}
      />

      {!isSpectating && phase !== "transition" && phase !== "celebrate" ? (
        <div className="pointer-events-none absolute top-2 left-1/2 z-20 -translate-x-1/2">
          <div
            className={`flex items-center gap-2 rounded-full border px-3 py-0.5 text-[11px] font-black tracking-wide tabular-nums shadow-lg backdrop-blur-sm ${
              isFinalWave
                ? "animate-pulse border-amber-300/80 bg-rose-600/90 text-amber-100"
                : "border-white/20 bg-slate-950/75 text-white"
            }`}
          >
            <span className="text-amber-200">
              R{displayRound} H{frame?.heatNumber ?? 1}/{frame?.totalHeats ?? 2}
            </span>
            <span className="text-white/35">·</span>
            <span>{isFinalWave ? "FINAL WAVE!" : `${displaySec}s`}</span>
            <span className="text-white/35">·</span>
            <span className="flex items-center gap-1 text-rose-200">
              <svg
                viewBox="0 0 16 16"
                className="h-3 w-3 shrink-0 fill-rose-400"
                aria-hidden="true"
              >
                <path d="M8 1 13.5 6.5 8 15 2.5 6.5 8 1Z" />
              </svg>
              {myGems} {myGems === 1 ? "gem" : "gems"}
            </span>
          </div>
        </div>
      ) : null}

      {canControl ? (
        <VirtualThumbstickOverlay visual={visual} hasMoved={hasMoved} />
      ) : null}

      {isSpectating ? (
        <>
          <div className="pointer-events-none absolute inset-x-2.5 top-2 z-20 flex justify-center">
            <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 rounded-full border border-rose-400/50 bg-slate-950/85 px-3 py-1 text-[11px] font-bold tracking-wide text-white shadow-lg backdrop-blur-md">
              <span className="font-black text-rose-300">OUT</span>
              <span className="text-white/35">·</span>
              <span className="tabular-nums">{aliveCount} left</span>
              <span className="text-white/35">·</span>
              <span
                className={
                  isFinalWave
                    ? "animate-pulse font-black text-amber-200"
                    : "tabular-nums"
                }
              >
                {isFinalWave ? "FINAL WAVE" : `${displaySec}s`}
              </span>
              <span className="text-white/35">·</span>
              <span className="text-amber-200/90">
                {frame && frame.heatNumber < frame.totalHeats
                  ? "Back in Heat 2"
                  : "Back next round"}
              </span>
            </div>
          </div>

          <div
            onPointerDown={(event) => event.stopPropagation()}
            className="absolute inset-x-2.5 bottom-2.5 z-20 mx-auto flex max-w-sm flex-col gap-1.5 rounded-2xl border border-amber-400/35 bg-slate-950/82 p-2 shadow-xl backdrop-blur-md"
          >
            <div className="flex items-center justify-between px-1 text-[10px] font-bold tracking-wider uppercase">
              <span className="text-white/75">Cheer!</span>
              <span className="text-amber-200/90 tabular-nums">
                {cheersSent} sent
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {CHEER_LABELS.map((label) => {
                const isActive = coolingDown && lastTappedLabel === label

                return (
                  <button
                    key={label}
                    type="button"
                    disabled={coolingDown}
                    onClick={() => handleCheer(label)}
                    className={`rounded-xl px-2 py-2 text-xs font-black tracking-wide shadow transition ${
                      isActive
                        ? "scale-95 bg-amber-300 text-slate-950"
                        : "cursor-pointer bg-amber-400 text-slate-950 active:scale-95"
                    } ${coolingDown && !isActive ? "opacity-55" : ""}`}
                  >
                    {label}
                  </button>
                )
              })}
            </div>
          </div>
        </>
      ) : null}
    </div>
  )
}

export const floorIsLavaClientPlugin: MinigameClientPlugin = {
  manifest: floorIsLavaManifest,
  HostView,
  PlayerView,
}

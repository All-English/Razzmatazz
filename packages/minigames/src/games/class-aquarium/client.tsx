import {
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import type {
  MinigameClientPlugin,
  MinigamePlayerViewProps,
  MinigamePracticeHostViewProps,
} from "../../sdk/client-types"
import {
  AQUARIUM_CATALOG,
  getAquariumItem,
  isAquariumItemId,
  SHARK_SPRITE_PATH,
  type AquariumCatalogItem,
  type AquariumItemId,
  type AquariumMotionKind,
} from "./catalog"
import { classAquariumManifest } from "./manifest"
import type {
  AquariumContributor,
  AquariumOfferPayload,
  AquariumOfferTier,
  AquariumTankItem,
  ClassAquariumStateSnapshot,
} from "./server"

type AquariumSfxKey =
  | "water-fill"
  | "plant-plop"
  | "fish-splash"
  | "big-splash"
  | "reef-full"
  | "shark-patrol"

interface AudioSettings {
  volume: number
  muted: boolean
  lastNonZeroVolume: number
}

interface SplashRing {
  x: number
  strength: number
  age: number
}

interface BubbleParticle {
  x: number
  y: number
  z: number
  radius: number
  speed: number
  wobble: number
  ephemeral: boolean
}

interface DustSpeck {
  x: number
  y: number
  speed: number
  radius: number
  alpha: number
}

interface SandPebble {
  x: number
  z: number
  rx: number
  ry: number
  hue: number
  lit: number
}

interface RenderDecorActor {
  id: string
  itemId: AquariumItemId
  motion: AquariumMotionKind
  x: number
  z: number
  scale: number
  phase: number
  dropY: number
  pop: number
  bubbleCooldown: number
}

interface RenderCreatureActor {
  id: string
  itemId: AquariumItemId
  category: "small" | "big"
  motion: AquariumMotionKind
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  facing: number
  renderFacing: number
  scale: number
  phase: number
  targetTimer: number
  dropProgress: number
  startDropY: number
  tx: number
  ty: number
  tz: number
  gulped: boolean
}

interface SharkPatrolActor {
  sharkId: string
  targetIds: string[]
  gulpedIds: Set<string>
  elapsed: number
  duration: number
  fromLeft: boolean
  x: number
  y: number
  z: number
  facing: number
  chompPulse: number
}

interface CalloutBanner {
  id: number
  text: string
  subtext: string
  avatar?: string
  username?: string
  accent: "sky" | "emerald" | "amber" | "violet"
}

interface TankGeometry {
  width: number
  height: number
  fl: number
  fr: number
  ft: number
  fb: number
  fw: number
  fh: number
  bl: number
  br: number
  bt: number
  bb: number
  pxShift: number
}

interface ProjectedPoint {
  x: number
  y: number
  scale: number
}

interface DrawTargetRect {
  drawX: number
  drawY: number
  dw: number
  dh: number
}

interface TankSimulation {
  water: number
  targetWater: number
  reefOvercharge: number
  targetOvercharge: number
  time: number
  waveH: Float32Array
  waveV: Float32Array
  decor: Map<string, RenderDecorActor>
  creatures: Map<string, RenderCreatureActor>
  splashes: SplashRing[]
  bubbles: BubbleParticle[]
  dust: DustSpeck[]
  pebbles: SandPebble[]
  shark: SharkPatrolActor | null
}

const AUDIO_SETTINGS_KEY = "razzia_audio_settings"
const SFX_COOLDOWN_MS = 120
const WAVE_NODE_COUNT = 56
const OFFER_REVEAL_DELAY_MS = 1100
const HOLD_CONFIRM_MS = 1500
const PICK_CONFIRM_FLASH_MS = 600
const CALLOUT_DURATION_MS = 2800

const SFX_KEYS: readonly AquariumSfxKey[] = [
  "water-fill",
  "plant-plop",
  "fish-splash",
  "big-splash",
  "reef-full",
  "shark-patrol",
]

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value))

const lerp = (start: number, end: number, t: number): number =>
  start + (end - start) * t

const rand = (min: number, max: number): number =>
  min + Math.random() * (max - min)

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null

const isAquariumSnapshot = (
  payload: unknown,
): payload is ClassAquariumStateSnapshot =>
  isRecord(payload) &&
  typeof payload.waterLevel === "number" &&
  typeof payload.reefOvercharge === "number" &&
  Array.isArray(payload.items)

const isAquariumOfferPayload = (
  payload: unknown,
): payload is AquariumOfferPayload => {
  if (!isRecord(payload)) {
    return false
  }

  if (
    typeof payload.offerId !== "string" ||
    typeof payload.tier !== "string" ||
    !Array.isArray(payload.choices)
  ) {
    return false
  }

  return payload.choices.every(
    (entry) => typeof entry === "string" && isAquariumItemId(entry),
  )
}

const parseContributor = (value: unknown): AquariumContributor | null => {
  if (!isRecord(value)) {
    return null
  }

  if (
    typeof value.clientId !== "string" ||
    typeof value.username !== "string"
  ) {
    return null
  }

  return {
    clientId: value.clientId,
    username: value.username,
    avatar: typeof value.avatar === "string" ? value.avatar : undefined,
    accessory:
      typeof value.accessory === "string" ? value.accessory : undefined,
  }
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
    // Ignore storage write failures in private or restricted sessions.
  }
}

const useAquariumHostAudio = () => {
  const [settings, setSettings] = useState<AudioSettings>(() =>
    readAudioSettings(),
  )
  const settingsRef = useRef<AudioSettings>(settings)
  const sfxMapRef = useRef<Map<AquariumSfxKey, HTMLAudioElement>>(new Map())
  const lastPlayedRef = useRef<Map<AquariumSfxKey, number>>(new Map())

  useEffect(() => {
    settingsRef.current = settings
  }, [settings])

  useEffect(() => {
    if (typeof window === "undefined") {
      return undefined
    }

    const sfxMap = new Map<AquariumSfxKey, HTMLAudioElement>()

    for (const key of SFX_KEYS) {
      const el = new Audio(`/sounds/class-aquarium/${key}.mp3`)
      el.preload = "auto"
      sfxMap.set(key, el)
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

      for (const el of sfxMap.values()) {
        el.pause()
        el.currentTime = 0
        el.src = ""
      }

      sfxMap.clear()
      sfxMapRef.current = new Map()
    }
  }, [])

  const playSfx = useCallback((key: AquariumSfxKey) => {
    const { volume, muted } = settingsRef.current

    if (muted || volume <= 0) {
      return
    }

    const now = performance.now()
    const prevPlayed = lastPlayedRef.current.get(key) ?? 0

    if (now - prevPlayed < SFX_COOLDOWN_MS) {
      return
    }

    const el = sfxMapRef.current.get(key)

    if (!el) {
      return
    }

    lastPlayedRef.current.set(key, now)
    el.volume = clamp(volume, 0, 1) * 0.85
    el.currentTime = 0
    el.play().catch(() => undefined)
  }, [])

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
    setSettings(next)
    persistAudioSettings(next)
  }, [])

  return {
    muted: settings.muted || settings.volume <= 0,
    toggleMute,
    playSfx,
  }
}

const VolumeOnIcon = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    className="h-4 w-4"
    aria-hidden="true"
  >
    <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
    <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
    <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
  </svg>
)

const VolumeOffIcon = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    className="h-4 w-4"
    aria-hidden="true"
  >
    <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
    <line x1="22" y1="9" x2="16" y2="15" />
    <line x1="16" y1="9" x2="22" y2="15" />
  </svg>
)

const SparklesIcon = ({ className = "h-4 w-4" }: { className?: string }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <path d="M12 3l1.8 4.6L18.4 9l-4.6 1.8L12 15.4l-1.8-4.6L5.6 9l4.6-1.4L12 3z" />
    <path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15z" />
  </svg>
)

const CheckIcon = ({ className = "h-6 w-6" }: { className?: string }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2.8}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <polyline points="20 6 9 17 4 12" />
  </svg>
)

const CloseIcon = ({ className = "h-3.5 w-3.5" }: { className?: string }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2.4}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <line x1="18" y1="6" x2="6" y2="18" />
    <line x1="6" y1="6" x2="18" y2="18" />
  </svg>
)

const createInitialSimulation = (): TankSimulation => ({
  water: 0,
  targetWater: 0,
  reefOvercharge: 0,
  targetOvercharge: 0,
  time: 0,
  waveH: new Float32Array(WAVE_NODE_COUNT),
  waveV: new Float32Array(WAVE_NODE_COUNT),
  decor: new Map(),
  creatures: new Map(),
  splashes: [],
  bubbles: Array.from({ length: 34 }, () => ({
    x: rand(0.08, 0.92),
    y: rand(0, 1),
    z: rand(0.15, 0.9),
    radius: rand(2.2, 6.0),
    speed: rand(0.07, 0.18),
    wobble: rand(0, Math.PI * 2),
    ephemeral: false,
  })),
  dust: Array.from({ length: 24 }, () => ({
    x: rand(0.05, 0.95),
    y: rand(0.05, 0.95),
    speed: rand(0.008, 0.022),
    radius: rand(1.0, 2.1),
    alpha: rand(0.16, 0.44),
  })),
  pebbles: Array.from({ length: 18 }, () => ({
    x: rand(0.05, 0.95),
    z: rand(0.1, 0.92),
    rx: rand(7, 15),
    ry: rand(3.5, 6.8),
    hue: rand(28, 44),
    lit: rand(36, 58),
  })),
  shark: null,
})

const triggerTankSplash = (
  sim: TankSimulation,
  xNorm: number,
  strength: number,
): void => {
  const idx = clamp(
    Math.floor(xNorm * (WAVE_NODE_COUNT - 1)),
    1,
    WAVE_NODE_COUNT - 2,
  )

  sim.waveV[idx] = (sim.waveV[idx] ?? 0) - strength * 190
  sim.waveV[idx - 1] = (sim.waveV[idx - 1] ?? 0) - strength * 125
  sim.waveV[idx + 1] = (sim.waveV[idx + 1] ?? 0) - strength * 125
  sim.splashes.push({ x: xNorm, strength, age: 0 })

  if (sim.splashes.length > 8) {
    sim.splashes.shift()
  }

  for (let count = 0; count < 6; count += 1) {
    if (sim.bubbles.length < 95) {
      sim.bubbles.push({
        x: clamp(xNorm + rand(-0.06, 0.06), 0.06, 0.94),
        y: Math.max(0.04, sim.water - rand(0.02, 0.22)),
        z: rand(0.25, 0.78),
        radius: rand(2.4, 5.4),
        speed: rand(0.14, 0.28),
        wobble: rand(0, Math.PI * 2),
        ephemeral: true,
      })
    }
  }
}

const spawnBubbleBurst = (
  sim: TankSimulation,
  origin: { x: number; y: number; z: number },
  count: number,
): void => {
  for (let index = 0; index < count; index += 1) {
    if (sim.bubbles.length >= 110) {
      break
    }

    sim.bubbles.push({
      x: clamp(origin.x + rand(-0.05, 0.05), 0.06, 0.94),
      y: clamp(origin.y + rand(-0.03, 0.04), 0.03, Math.max(0.08, sim.water)),
      z: clamp(origin.z + rand(-0.08, 0.08), 0.14, 0.9),
      radius: rand(2.5, 6.8),
      speed: rand(0.12, 0.26),
      wobble: rand(0, Math.PI * 2),
      ephemeral: true,
    })
  }
}

const syncSimulationWithSnapshot = (
  sim: TankSimulation,
  snapshot: ClassAquariumStateSnapshot,
  animateNew: boolean,
): void => {
  sim.targetWater = clamp(snapshot.waterLevel, 0, 1)
  sim.targetOvercharge = clamp(snapshot.reefOvercharge, 0, 1)

  if (!animateNew && sim.water === 0 && sim.targetWater > 0) {
    sim.water = sim.targetWater
  }

  const nextIds = new Set(snapshot.items.map((item) => item.id))

  for (const existingId of [...sim.decor.keys()]) {
    if (!nextIds.has(existingId)) {
      sim.decor.delete(existingId)
    }
  }

  for (const existingId of [...sim.creatures.keys()]) {
    if (!nextIds.has(existingId)) {
      sim.creatures.delete(existingId)
    }
  }

  for (const item of snapshot.items) {
    const catalog = getAquariumItem(item.itemId)

    if (catalog === undefined) {
      continue
    }

    if (catalog.category === "decor" || catalog.motion === "chest") {
      if (!sim.decor.has(item.id)) {
        sim.decor.set(item.id, {
          id: item.id,
          itemId: item.itemId,
          motion: catalog.motion,
          x: item.x,
          z: item.z,
          scale: item.scale,
          phase: item.phase,
          dropY: animateNew ? 1.0 : 0,
          pop: animateNew ? 0.25 : 1,
          bubbleCooldown: rand(1.2, 3.2),
        })

        if (animateNew) {
          triggerTankSplash(
            sim,
            item.x,
            catalog.motion === "chest" ? 1.0 : 0.55,
          )
        }
      }

      continue
    }

    if (!sim.creatures.has(item.id)) {
      const isBig = catalog.category === "big"
      const dir = Math.random() < 0.5 ? 1 : -1
      const baseSpeed = isBig ? rand(0.08, 0.12) : rand(0.13, 0.21)
      const isCrab = catalog.motion === "crawl"
      const startY = isCrab ? 0 : Math.max(0.14, item.y)

      sim.creatures.set(item.id, {
        id: item.id,
        itemId: item.itemId,
        category: isBig ? "big" : "small",
        motion: catalog.motion,
        x: item.x,
        y: startY,
        z: item.z,
        vx: dir * (isCrab ? 0.06 : baseSpeed),
        vy: isCrab ? 0 : rand(-0.015, 0.015),
        vz: isCrab ? 0 : rand(-0.035, 0.035),
        facing: dir,
        renderFacing: dir,
        scale: item.scale,
        phase: item.phase,
        targetTimer: rand(1.6, 3.8),
        dropProgress: animateNew ? 0 : 1,
        startDropY: 1.15,
        tx: item.x,
        ty: startY,
        tz: item.z,
        gulped: false,
      })

      if (animateNew) {
        triggerTankSplash(sim, item.x, isBig ? 1.15 : 0.72)
      }
    }
  }
}

const computeTankGeometry = (
  width: number,
  height: number,
  time: number,
): TankGeometry => {
  const pxShift = Math.sin(time * 0.42) * width * 0.014
  const fl = width * 0.055
  const fr = width * 0.945
  const ft = height * 0.12
  const fb = height * 0.88

  return {
    width,
    height,
    fl,
    fr,
    ft,
    fb,
    fw: fr - fl,
    fh: fb - ft,
    bl: width * 0.125 - pxShift,
    br: width * 0.875 - pxShift,
    bt: height * 0.185,
    bb: height * 0.77,
    pxShift,
  }
}

const projectPoint = (
  geom: TankGeometry,
  coords: { x: number; y: number; z: number },
): ProjectedPoint => {
  const left = lerp(geom.bl, geom.fl, coords.z)
  const right = lerp(geom.br, geom.fr, coords.z)
  const top = lerp(geom.bt, geom.ft, coords.z)
  const bot = lerp(geom.bb, geom.fb, coords.z)

  return {
    x: lerp(left, right, coords.x),
    y: lerp(bot, top, coords.y),
    scale: lerp(0.68, 1.04, coords.z),
  }
}

const stepWaveNodes = (sim: TankSimulation, dt: number): void => {
  const stiffness = 115
  const damp = 0.18 ** dt
  const spread = 0.22

  for (let index = 0; index < WAVE_NODE_COUNT; index += 1) {
    const ambient =
      Math.sin(sim.time * 2.1 + index * 0.28) * 1.4 +
      Math.sin(sim.time * 3.4 - index * 0.45) * 0.7
    const curH = sim.waveH[index] ?? 0
    const curV = sim.waveV[index] ?? 0
    const nextV = (curV + -stiffness * (curH - ambient) * dt) * damp

    sim.waveV[index] = nextV
    sim.waveH[index] = curH + nextV * dt
  }

  for (let pass = 0; pass < 2; pass += 1) {
    for (let index = 1; index < WAVE_NODE_COUNT - 1; index += 1) {
      const center = sim.waveH[index] ?? 0
      const dl = spread * (center - (sim.waveH[index - 1] ?? 0))
      const dr = spread * (center - (sim.waveH[index + 1] ?? 0))

      sim.waveV[index - 1] = (sim.waveV[index - 1] ?? 0) + dl * 38 * dt
      sim.waveV[index + 1] = (sim.waveV[index + 1] ?? 0) + dr * 38 * dt
    }
  }
}

const getCreatureSpeed = (
  motion: AquariumMotionKind,
  isBig: boolean,
): number => {
  if (motion === "bob") {
    return 0.055
  }

  if (isBig) {
    return 0.092
  }

  return 0.175
}

const getCreatureBobAmp = (motion: AquariumMotionKind): number => {
  if (motion === "crawl") {
    return 0
  }

  if (motion === "bob") {
    return 0.022
  }

  return 0.011
}

const getCategoryBadgeLabel = (category: AquariumCatalogItem["category"]): string => {
  if (category === "big") {
    return "Big Creature"
  }

  if (category === "decor") {
    return "Reef Decor"
  }

  return "Tank Buddy"
}

const getCalloutCategoryMeta = (
  category: AquariumCatalogItem["category"],
): { subtext: string; accent: CalloutBanner["accent"] } => {
  if (category === "big") {
    return { subtext: "Big Centerpiece Splash", accent: "amber" }
  }

  if (category === "decor") {
    return { subtext: "Reef Decor Placed", accent: "emerald" }
  }

  return { subtext: "New Tank Buddy", accent: "sky" }
}

const getBannerAccentClass = (
  accent: CalloutBanner["accent"] | undefined,
): string => {
  if (accent === "amber") {
    return "border-amber-300/60 bg-slate-950/90 text-amber-50"
  }

  if (accent === "emerald") {
    return "border-emerald-300/60 bg-slate-950/90 text-emerald-50"
  }

  if (accent === "violet") {
    return "border-violet-300/60 bg-slate-950/90 text-violet-50"
  }

  return "border-sky-300/60 bg-slate-950/90 text-sky-50"
}

const getTankStatusText = (waterPercent: number): string => {
  if (waterPercent === 0) {
    return "Answer sentences to fill the tank"
  }

  if (waterPercent < 25) {
    return "Shallow water — plants & coral active (fish unlock at 25%)"
  }

  if (waterPercent >= 100) {
    return "Full Reef — aerators & bioluminescent glow active"
  }

  return "Reef alive — fish & ocean creatures unlocked"
}

const stepCreatureMotion = (
  creature: RenderCreatureActor,
  waterTop: number,
  dt: number,
): void => {
  const isBig = creature.category === "big"
  const phaseRate = isBig ? 2.5 : 6.0

  creature.phase += dt * phaseRate

  if (creature.dropProgress < 1) {
    creature.dropProgress = Math.min(1, creature.dropProgress + dt * 1.2)

    return
  }

  if (creature.motion === "crawl") {
    creature.y = 0
    creature.targetTimer -= dt

    if (creature.targetTimer <= 0 || Math.abs(creature.tx - creature.x) < 0.04) {
      creature.tx = rand(0.12, 0.88)
      creature.tz = rand(0.24, 0.84)
      creature.targetTimer = rand(2.4, 5.0)
    }

    const dx = creature.tx - creature.x
    const dz = creature.tz - creature.z
    const dist = Math.hypot(dx, dz) || 1
    const crabSpeed = 0.075

    creature.vx += ((dx / dist) * crabSpeed - creature.vx) * Math.min(1, dt * 3)
    creature.vz +=
      ((dz / dist) * crabSpeed * 0.5 - creature.vz) * Math.min(1, dt * 3)
    creature.x = clamp(creature.x + creature.vx * dt, 0.1, 0.9)
    creature.z = clamp(creature.z + creature.vz * dt, 0.2, 0.86)

    if (Math.abs(creature.vx) > 0.01) {
      creature.facing = creature.vx >= 0 ? 1 : -1
    }

    creature.renderFacing +=
      (creature.facing - creature.renderFacing) * Math.min(1, dt * 6)

    return
  }

  if (waterTop < 0.14) {
    creature.y += (0.08 - creature.y) * Math.min(1, dt * 4)

    return
  }

  creature.targetTimer -= dt

  const minY = isBig ? 0.2 : 0.14
  const maxY = Math.max(minY + 0.06, waterTop - (isBig ? 0.14 : 0.09))

  if (
    creature.targetTimer <= 0 ||
    Math.hypot(creature.tx - creature.x, creature.ty - creature.y) < 0.06
  ) {
    creature.tx = rand(0.14, 0.86)
    creature.ty = rand(minY, maxY)
    creature.tz = rand(0.18, 0.82)
    creature.targetTimer = rand(2.2, 4.8)
  }

  const dx = creature.tx - creature.x
  const dy = creature.ty - creature.y
  const dz = creature.tz - creature.z
  const dist = Math.hypot(dx, dy, dz) || 1
  const desiredSpeed = getCreatureSpeed(creature.motion, isBig)
  const steer = Math.min(1, dt * (isBig ? 1.4 : 2.3))

  creature.vx += ((dx / dist) * desiredSpeed - creature.vx) * steer
  creature.vy += ((dy / dist) * desiredSpeed * 0.55 - creature.vy) * steer
  creature.vz += ((dz / dist) * desiredSpeed * 0.6 - creature.vz) * steer
  creature.x = clamp(creature.x + creature.vx * dt, 0.1, 0.9)
  creature.y = clamp(creature.y + creature.vy * dt, minY, maxY)
  creature.z = clamp(creature.z + creature.vz * dt, 0.15, 0.85)

  if (Math.abs(creature.vx) > 0.012) {
    creature.facing = creature.vx >= 0 ? 1 : -1
  }

  creature.renderFacing +=
    (creature.facing - creature.renderFacing) * Math.min(1, dt * 6.5)
}

const stepSharkPatrol = (sim: TankSimulation, dt: number): void => {
  const { shark } = sim

  if (shark === null) {
    return
  }

  shark.elapsed += dt
  shark.chompPulse = Math.max(0, shark.chompPulse - dt * 3.8)

  const progress = clamp(shark.elapsed / shark.duration, 0, 1)
  const startX = shark.fromLeft ? -0.18 : 1.18
  const endX = shark.fromLeft ? 1.18 : -0.18

  shark.x = lerp(startX, endX, progress)
  shark.facing = shark.fromLeft ? 1 : -1

  // Aim shark smoothly toward the next un-gulped target fish along its path.
  let focusY = Math.max(0.28, Math.min(0.68, sim.water * 0.58))
  let focusZ = 0.58

  for (const targetId of shark.targetIds) {
    if (shark.gulpedIds.has(targetId)) {
      continue
    }

    const target = sim.creatures.get(targetId)

    if (target === undefined) {
      continue
    }

    focusY = Math.max(0.16, target.y)
    focusZ = target.z

    const dist = Math.hypot(shark.x - target.x, shark.y - target.y)

    if (dist < 0.12 || progress > 0.78) {
      shark.gulpedIds.add(targetId)
      shark.chompPulse = 1
      target.gulped = true
      spawnBubbleBurst(sim, { x: target.x, y: target.y, z: target.z }, 10)
      triggerTankSplash(sim, clamp(target.x, 0.1, 0.9), 0.45)
    }

    break
  }

  shark.y += (focusY - shark.y) * Math.min(1, dt * 4.5)
  shark.z += (focusZ - shark.z) * Math.min(1, dt * 4.0)

  if (shark.elapsed >= shark.duration) {
    sim.shark = null
  }
}

const stepSimulation = (sim: TankSimulation, dt: number): void => {
  sim.time += dt
  sim.water += (sim.targetWater - sim.water) * Math.min(1, dt * 4.2)

  if (Math.abs(sim.targetWater - sim.water) < 0.0008) {
    sim.water = sim.targetWater
  }

  sim.reefOvercharge +=
    (sim.targetOvercharge - sim.reefOvercharge) * Math.min(1, dt * 3.0)

  stepWaveNodes(sim, dt)

  for (const decor of sim.decor.values()) {
    if (decor.dropY > 0) {
      decor.dropY = Math.max(0, decor.dropY - dt * 2.2)
    }

    if (decor.pop < 1) {
      decor.pop = Math.min(1, decor.pop + dt * 3.4)
    }

    if (
      sim.water > 0.15 &&
      (decor.motion === "clam" || decor.motion === "chest")
    ) {
      decor.bubbleCooldown -= dt

      if (decor.bubbleCooldown <= 0) {
        decor.bubbleCooldown =
          decor.motion === "chest" ? rand(1.4, 2.8) : rand(2.6, 4.6)
        spawnBubbleBurst(
          sim,
          { x: decor.x, y: 0.06, z: decor.z },
          decor.motion === "chest" ? 5 : 3,
        )
      }
    }
  }

  for (const creature of sim.creatures.values()) {
    if (!creature.gulped) {
      stepCreatureMotion(creature, sim.water, dt)
    }
  }

  stepSharkPatrol(sim, dt)

  // Spawn steady dual corner aerator bubbles once the tank is full.
  if (sim.water >= 0.99 && Math.random() < dt * 11 && sim.bubbles.length < 105) {
    const leftSide = Math.random() < 0.5

    sim.bubbles.push({
      x: leftSide ? rand(0.08, 0.12) : rand(0.88, 0.92),
      y: 0.02,
      z: rand(0.22, 0.36),
      radius: rand(2.0, 4.6),
      speed: rand(0.14, 0.24),
      wobble: rand(0, Math.PI * 2),
      ephemeral: true,
    })
  }

  for (let index = sim.bubbles.length - 1; index >= 0; index -= 1) {
    const bubble = sim.bubbles[index]

    bubble.y += bubble.speed * dt

    if (bubble.y > sim.water) {
      if (bubble.ephemeral) {
        sim.bubbles.splice(index, 1)
      } else {
        bubble.y = rand(0, 0.06)
        bubble.x = rand(0.08, 0.92)
        bubble.speed = rand(0.07, 0.18)
      }
    }
  }

  for (let index = sim.splashes.length - 1; index >= 0; index -= 1) {
    const ring = sim.splashes[index]

    ring.age += dt

    if (ring.age > 2.2) {
      sim.splashes.splice(index, 1)
    }
  }
}

const drawSlicedSway = (
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  params: DrawTargetRect & { time: number; phase: number; swayAmp: number },
): void => {
  const slices = 16
  const sh = img.height / slices
  const dSlice = params.dh / slices

  for (let index = 0; index < slices; index += 1) {
    const frac = 1 - index / slices
    const sway =
      Math.sin(params.time * 1.85 + params.phase + frac * 3.0) *
      params.swayAmp *
      frac *
      frac

    ctx.drawImage(
      img,
      0,
      index * sh,
      img.width,
      sh + 0.5,
      params.drawX + sway,
      params.drawY + index * dSlice,
      params.dw,
      dSlice + 0.7,
    )
  }
}

const drawSlicedSwimmer = (
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  params: { dw: number; dh: number; phase: number; isBig: boolean },
): void => {
  const slices = 14
  const sw = img.width / slices
  const dSlice = params.dw / slices
  const amp = params.isBig ? params.dh * 0.044 : params.dh * 0.085

  for (let index = 0; index < slices; index += 1) {
    const tailWeight = (1 - index / slices) ** (params.isBig ? 1.5 : 1.9)
    const dy =
      Math.sin(params.phase - (1 - index / slices) * 2.8) * amp * tailWeight

    ctx.drawImage(
      img,
      index * sw,
      0,
      sw + 0.5,
      img.height,
      -params.dw / 2 + index * dSlice,
      -params.dh / 2 + dy,
      dSlice + 0.7,
      params.dh,
    )
  }
}

const getWaterSurfaceY = (
  geom: TankGeometry,
  sim: TankSimulation,
  sample: { index: number; z: number },
): number => {
  const topEdge = lerp(geom.bt, geom.ft, sample.z)
  const botEdge = lerp(geom.bb, geom.fb, sample.z)
  const base = lerp(botEdge, topEdge, sim.water)
  const waveScale = lerp(0.5, 1.0, sample.z)

  return base + (sim.waveH[sample.index] ?? 0) * waveScale
}

const drawRoomAndTankBack = (
  ctx: CanvasRenderingContext2D,
  geom: TankGeometry,
  sim: TankSimulation,
): void => {
  const { width, height, fl, fr, ft, fb, fw, fh, bl, br, bt, bb } = geom
  const wl = sim.water

  const roomBg = ctx.createRadialGradient(
    width * 0.5,
    height * 0.34,
    width * 0.08,
    width * 0.5,
    height * 0.5,
    width * 0.76,
  )

  roomBg.addColorStop(0, "#0e3148")
  roomBg.addColorStop(0.55, "#071b2a")
  roomBg.addColorStop(1, "#030c14")
  ctx.fillStyle = roomBg
  ctx.fillRect(0, 0, width, height)

  const hoodGlow = ctx.createRadialGradient(
    width * 0.5,
    ft,
    8,
    width * 0.5,
    ft + fh * 0.16,
    fw * 0.58,
  )
  const glowAlpha = lerp(0.22, 0.44, wl)

  hoodGlow.addColorStop(
    0,
    wl >= 0.99
      ? `rgba(186, 248, 255, ${glowAlpha + 0.08})`
      : `rgba(110, 231, 255, ${glowAlpha})`,
  )
  hoodGlow.addColorStop(1, "rgba(14, 165, 233, 0)")
  ctx.fillStyle = hoodGlow
  ctx.fillRect(0, 0, width, height)

  const standGrad = ctx.createLinearGradient(0, fb, 0, height)

  standGrad.addColorStop(0, "#10212e")
  standGrad.addColorStop(0.25, "#0b1620")
  standGrad.addColorStop(1, "#050b11")
  ctx.fillStyle = standGrad
  ctx.fillRect(fl - 10, fb + 4, fw + 20, height - fb)
  ctx.fillStyle = "rgba(56, 189, 248, 0.16)"
  ctx.fillRect(fl - 8, fb + 4, fw + 16, 2)

  const backGrad = ctx.createLinearGradient(0, bt, 0, bb)

  backGrad.addColorStop(0, wl > 0.05 ? "#0b4668" : "#112838")
  backGrad.addColorStop(0.55, wl > 0.05 ? "#08314d" : "#0d202e")
  backGrad.addColorStop(1, wl > 0.05 ? "#062338" : "#0a1924")
  ctx.fillStyle = backGrad
  ctx.fillRect(bl, bt, br - bl, bb - bt)

  if (wl > 0.05) {
    ctx.save()
    ctx.beginPath()
    ctx.moveTo(bl, bb)

    const ridgePts = [0.0, 0.14, 0.28, 0.42, 0.56, 0.72, 0.86, 1.0]
    const ridgeHeights = [0.28, 0.42, 0.24, 0.36, 0.22, 0.44, 0.31, 0.26]

    for (let index = 0; index < ridgePts.length; index += 1) {
      const rx = ridgePts[index] ?? 0
      const rh = ridgeHeights[index] ?? 0.25

      ctx.lineTo(lerp(bl, br, rx), lerp(bb, bt, rh))
    }

    ctx.lineTo(br, bb)
    ctx.closePath()
    ctx.fillStyle = `rgba(4, 24, 40, ${0.42 * clamp(wl * 1.4, 0, 1)})`
    ctx.fill()
    ctx.restore()
  }

  const sideL = ctx.createLinearGradient(fl, 0, bl, 0)

  sideL.addColorStop(0, "rgba(12, 74, 108, 0.58)")
  sideL.addColorStop(1, "rgba(6, 36, 56, 0.65)")
  ctx.fillStyle = sideL
  ctx.beginPath()
  ctx.moveTo(fl, ft)
  ctx.lineTo(bl, bt)
  ctx.lineTo(bl, bb)
  ctx.lineTo(fl, fb)
  ctx.closePath()
  ctx.fill()

  const sideR = ctx.createLinearGradient(fr, 0, br, 0)

  sideR.addColorStop(0, "rgba(12, 74, 108, 0.58)")
  sideR.addColorStop(1, "rgba(6, 36, 56, 0.65)")
  ctx.fillStyle = sideR
  ctx.beginPath()
  ctx.moveTo(fr, ft)
  ctx.lineTo(br, bt)
  ctx.lineTo(br, bb)
  ctx.lineTo(fr, fb)
  ctx.closePath()
  ctx.fill()
}

const drawWaterVolumeAndRays = (
  ctx: CanvasRenderingContext2D,
  geom: TankGeometry,
  sim: TankSimulation,
): void => {
  const wl = sim.water

  if (wl <= 0.008) {
    return
  }

  const { fl, fr, ft, fb, bl, br, bt, bb } = geom

  ctx.save()
  ctx.beginPath()
  ctx.moveTo(fl, ft)
  ctx.lineTo(fr, ft)
  ctx.lineTo(fr, fb)
  ctx.lineTo(fl, fb)
  ctx.closePath()
  ctx.clip()

  const backWaterY = lerp(bb, bt, wl)
  const waterGrad = ctx.createLinearGradient(0, backWaterY, 0, fb)
  const peakBoost = wl >= 0.99 ? 0.08 : 0

  waterGrad.addColorStop(0, `rgba(18, 178, 224, ${0.4 + peakBoost})`)
  waterGrad.addColorStop(0.32, `rgba(10, 128, 178, ${0.48 + peakBoost})`)
  waterGrad.addColorStop(1, `rgba(6, 60, 102, ${0.62 + peakBoost})`)
  ctx.fillStyle = waterGrad
  ctx.beginPath()
  ctx.moveTo(bl, backWaterY)

  for (let index = 0; index < WAVE_NODE_COUNT; index += 1) {
    const t = index / (WAVE_NODE_COUNT - 1)

    ctx.lineTo(lerp(bl, br, t), getWaterSurfaceY(geom, sim, { index, z: 0 }))
  }

  ctx.lineTo(fr, lerp(fb, ft, wl))
  ctx.lineTo(fr, fb)
  ctx.lineTo(fl, fb)
  ctx.lineTo(fl, lerp(fb, ft, wl))
  ctx.closePath()
  ctx.fill()

  const rayBase = lerp(fb, ft, wl)

  ctx.save()
  ctx.globalCompositeOperation = "screen"

  for (let ray = 0; ray < 5; ray += 1) {
    const rx =
      lerp(bl, br, 0.12 + ray * 0.19) + Math.sin(sim.time * 0.5 + ray * 1.4) * 18
    const rw = 36 + (ray % 2) * 28
    const tilt = 48 + Math.sin(sim.time * 0.4 + ray) * 10
    const rayGrad = ctx.createLinearGradient(rx, rayBase, rx + tilt, fb)

    if (wl >= 0.99 && ray % 2 === 1) {
      rayGrad.addColorStop(0, "rgba(254, 240, 138, 0.22)")
      rayGrad.addColorStop(0.55, "rgba(165, 243, 252, 0.09)")
      rayGrad.addColorStop(1, "rgba(56, 189, 248, 0)")
    } else {
      rayGrad.addColorStop(0, `rgba(165, 243, 252, ${0.13 + peakBoost * 0.7})`)
      rayGrad.addColorStop(0.65, "rgba(56, 189, 248, 0.045)")
      rayGrad.addColorStop(1, "rgba(56, 189, 248, 0)")
    }

    ctx.fillStyle = rayGrad
    ctx.beginPath()
    ctx.moveTo(rx - rw * 0.35, rayBase)
    ctx.lineTo(rx + rw * 0.35, rayBase)
    ctx.lineTo(rx + rw * 1.05 + tilt, fb)
    ctx.lineTo(rx - rw * 0.4 + tilt, fb)
    ctx.closePath()
    ctx.fill()
  }

  ctx.restore()
  ctx.restore()
}

const drawSandbedAndCaustics = (
  ctx: CanvasRenderingContext2D,
  geom: TankGeometry,
  sim: TankSimulation,
): void => {
  const { fl, fr, fb, bl, br, bb } = geom
  const wl = sim.water

  ctx.save()
  ctx.beginPath()
  ctx.moveTo(bl, bb)
  ctx.lineTo(br, bb)
  ctx.lineTo(fr, fb)
  ctx.lineTo(fl, fb)
  ctx.closePath()

  const sandGrad = ctx.createLinearGradient(0, bb, 0, fb)

  if (wl > 0.05) {
    sandGrad.addColorStop(0, "#75978d")
    sandGrad.addColorStop(0.35, "#b7aa86")
    sandGrad.addColorStop(0.75, "#d8c395")
    sandGrad.addColorStop(1, "#e6d2a2")
  } else {
    sandGrad.addColorStop(0, "#8f836a")
    sandGrad.addColorStop(0.5, "#bfa982")
    sandGrad.addColorStop(1, "#d9c297")
  }

  ctx.fillStyle = sandGrad
  ctx.fill()
  ctx.clip()

  if (wl > 0.05) {
    ctx.globalCompositeOperation = "screen"

    const causticsAlpha = clamp(wl * 1.3, 0, 1) * 0.28

    for (let index = 0; index < 16; index += 1) {
      const cx = lerp(
        fl,
        fr,
        ((index * 0.173 + sim.time * (0.025 + (index % 3) * 0.008)) % 1.15) -
          0.07,
      )
      const cy = lerp(
        bb,
        fb,
        0.12 + ((index * 0.29 + Math.sin(sim.time * 0.7 + index) * 0.04) % 0.85),
      )
      const rx = 24 + (index % 4) * 14 + Math.sin(sim.time * 1.8 + index) * 6

      ctx.strokeStyle = `rgba(186, 245, 255, ${causticsAlpha})`
      ctx.lineWidth = 2.2
      ctx.beginPath()
      ctx.ellipse(cx, cy, rx, rx * 0.24, 0, 0, Math.PI * 2)
      ctx.stroke()
    }

    ctx.globalCompositeOperation = "source-over"
  }

  for (const pebble of sim.pebbles) {
    const pt = projectPoint(geom, { x: pebble.x, y: 0, z: pebble.z })

    ctx.fillStyle = `hsl(${pebble.hue}, 18%, ${pebble.lit}%)`
    ctx.beginPath()
    ctx.ellipse(
      pt.x,
      pt.y - 3,
      pebble.rx * pt.scale,
      pebble.ry * pt.scale,
      0,
      0,
      Math.PI * 2,
    )
    ctx.fill()
    ctx.fillStyle = "rgba(255, 255, 255, 0.16)"
    ctx.beginPath()
    ctx.ellipse(
      pt.x - pebble.rx * 0.2 * pt.scale,
      pt.y - 4.5,
      pebble.rx * 0.45 * pt.scale,
      pebble.ry * 0.35 * pt.scale,
      0,
      0,
      Math.PI * 2,
    )
    ctx.fill()
  }

  ctx.restore()
}

const drawDepthSortedEntities = (
  ctx: CanvasRenderingContext2D,
  geom: TankGeometry,
  args: {
    sim: TankSimulation
    sprites: ReadonlyMap<string, HTMLImageElement>
  },
): void => {
  const { sim, sprites } = args
  const wl = sim.water
  const totalCount = sim.decor.size + sim.creatures.size
  const crowdScale = clamp(1 - (Math.max(0, totalCount - 10) / 48) * 0.28, 0.72, 1)

  if (wl > 0.05) {
    for (const creature of sim.creatures.values()) {
      if (creature.gulped) {
        continue
      }

      const pt = projectPoint(geom, { x: creature.x, y: 0, z: creature.z })
      const isBig = creature.category === "big"
      const heightFade = clamp(1 - creature.y * 0.65, 0.25, 0.85)
      const srx =
        (isBig ? 48 : 22) * pt.scale * creature.scale * crowdScale * heightFade

      ctx.fillStyle = `rgba(8, 32, 48, ${0.26 * heightFade})`
      ctx.beginPath()
      ctx.ellipse(pt.x, pt.y - 3, srx, srx * 0.24, 0, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  type RenderEntry =
    | { kind: "decor"; z: number; actor: RenderDecorActor }
    | { kind: "creature"; z: number; actor: RenderCreatureActor }
    | { kind: "shark"; z: number; actor: SharkPatrolActor }

  const drawList: RenderEntry[] = []

  for (const decor of sim.decor.values()) {
    drawList.push({ kind: "decor", z: decor.z, actor: decor })
  }

  for (const creature of sim.creatures.values()) {
    if (!creature.gulped) {
      drawList.push({ kind: "creature", z: creature.z, actor: creature })
    }
  }

  if (sim.shark !== null) {
    drawList.push({ kind: "shark", z: sim.shark.z, actor: sim.shark })
  }

  drawList.sort((left, right) => left.z - right.z)

  for (const entry of drawList) {
    if (entry.kind === "decor") {
      const decor = entry.actor
      const catalog = getAquariumItem(decor.itemId)
      const img = sprites.get(decor.itemId)
      const pt = projectPoint(geom, {
        x: decor.x,
        y: decor.dropY * 0.55,
        z: decor.z,
      })
      const baseH =
        geom.height *
        0.27 *
        (catalog?.sizeFactor ?? 1) *
        pt.scale *
        decor.scale *
        decor.pop *
        crowdScale

      // Bioluminescent glow around corals and anemones as reefOvercharge grows.
      if (
        sim.reefOvercharge > 0.02 &&
        (decor.itemId === "coral" || decor.itemId === "anemone")
      ) {
        const pulse = 0.78 + Math.sin(sim.time * 2.6 + decor.phase) * 0.22
        const auraRadius = baseH * 0.78
        const aura = ctx.createRadialGradient(
          pt.x,
          pt.y - baseH * 0.42,
          4,
          pt.x,
          pt.y - baseH * 0.42,
          auraRadius,
        )
        const auraAlpha = sim.reefOvercharge * 0.42 * pulse

        aura.addColorStop(
          0,
          decor.itemId === "anemone"
            ? `rgba(232, 121, 249, ${auraAlpha})`
            : `rgba(56, 239, 255, ${auraAlpha})`,
        )
        aura.addColorStop(1, "rgba(56, 189, 248, 0)")
        ctx.save()
        ctx.globalCompositeOperation = "screen"
        ctx.fillStyle = aura
        ctx.beginPath()
        ctx.arc(pt.x, pt.y - baseH * 0.42, auraRadius, 0, Math.PI * 2)
        ctx.fill()
        ctx.restore()
      }

      if (img === undefined || !img.complete || img.naturalWidth === 0) {
        ctx.fillStyle = "rgba(125, 211, 252, 0.3)"
        ctx.beginPath()
        ctx.ellipse(pt.x, pt.y - baseH * 0.35, baseH * 0.28, baseH * 0.3, 0, 0, Math.PI * 2)
        ctx.fill()

        continue
      }

      const ratio = img.naturalWidth / img.naturalHeight
      const dw = baseH * ratio
      const dh = baseH

      ctx.fillStyle = "rgba(8, 28, 42, 0.3)"
      ctx.beginPath()
      ctx.ellipse(pt.x, pt.y + 1, dw * 0.42, dw * 0.09, 0, 0, Math.PI * 2)
      ctx.fill()

      ctx.save()
      ctx.globalAlpha = 1 - clamp(1 - decor.z, 0, 1) * 0.08

      if (decor.motion === "sway") {
        drawSlicedSway(ctx, img, {
          drawX: pt.x - dw / 2,
          drawY: pt.y - dh + 6,
          dw,
          dh,
          time: sim.time,
          phase: decor.phase,
          swayAmp: wl > 0.05 ? 10 * pt.scale : 1.5,
        })
      } else if (decor.motion === "clam" || decor.motion === "chest") {
        const breath =
          1 + Math.sin(sim.time * (decor.motion === "chest" ? 2.1 : 1.6) + decor.phase) * 0.045

        ctx.translate(pt.x, pt.y + 4)
        ctx.scale(1, breath)
        ctx.drawImage(img, -dw / 2, -dh, dw, dh)
      } else {
        const swayX = wl > 0.05 ? Math.sin(sim.time * 1.1 + decor.phase) * 1.6 : 0

        ctx.drawImage(img, pt.x - dw / 2 + swayX, pt.y - dh + 9, dw, dh)
      }

      ctx.restore()

      continue
    }

    if (entry.kind === "creature") {
      const creature = entry.actor
      const catalog = getAquariumItem(creature.itemId)
      const img = sprites.get(creature.itemId)
      const isBig = creature.category === "big"
      const curY =
        creature.dropProgress < 1
          ? lerp(
              creature.startDropY,
              creature.y,
              1 - (1 - creature.dropProgress) ** 2.4,
            )
          : creature.y
      const bobAmp = getCreatureBobAmp(creature.motion)
      const bob =
        creature.dropProgress >= 1
          ? Math.sin(sim.time * (isBig ? 1.8 : 3.2) + creature.phase) * bobAmp
          : 0
      const pt = projectPoint(geom, {
        x: creature.x,
        y: curY + bob,
        z: creature.z,
      })
      const baseW =
        (isBig ? geom.width * 0.19 : geom.width * 0.095) *
        (catalog?.sizeFactor ?? 1) *
        pt.scale *
        creature.scale *
        crowdScale

      if (img === undefined || !img.complete || img.naturalWidth === 0) {
        ctx.fillStyle = "rgba(186, 230, 253, 0.35)"
        ctx.beginPath()
        ctx.ellipse(pt.x, pt.y, baseW * 0.35, baseW * 0.22, 0, 0, Math.PI * 2)
        ctx.fill()

        continue
      }

      const ratio = img.naturalHeight / img.naturalWidth
      const dw = baseW
      const dh = baseW * ratio
      const sx =
        Math.abs(creature.renderFacing) < 0.16
          ? 0.16 * (creature.renderFacing >= 0 ? 1 : -1)
          : creature.renderFacing

      ctx.save()
      ctx.translate(
        pt.x,
        creature.motion === "crawl" ? pt.y - dh * 0.38 : pt.y,
      )
      ctx.scale(sx, 1)

      if (creature.motion === "crawl") {
        const scuttleTilt = Math.sin(sim.time * 12 + creature.phase) * 0.08

        ctx.rotate(scuttleTilt)
        ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh)
      } else if (creature.motion === "bob") {
        const lean = clamp(creature.vx * 1.4, -0.18, 0.18)

        ctx.rotate(lean)
        ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh)
      } else {
        const tilt =
          clamp(creature.vy * 1.9, -0.26, 0.26) * (sx >= 0 ? 1 : -1)

        ctx.rotate(-tilt)
        ctx.globalAlpha = lerp(0.84, 1.0, creature.z)
        drawSlicedSwimmer(ctx, img, {
          dw,
          dh,
          phase: creature.phase,
          isBig,
        })
      }

      ctx.restore()

      continue
    }

    const shark = entry.actor
    const sharkImg = sprites.get("friendly-shark")

    if (sharkImg === undefined || !sharkImg.complete || sharkImg.naturalWidth === 0) {
      continue
    }

    const pt = projectPoint(geom, { x: shark.x, y: shark.y, z: shark.z })
    const dw = geom.width * 0.22 * pt.scale
    const dh = dw * (sharkImg.naturalHeight / sharkImg.naturalWidth)
    const chompScaleX = 1 + shark.chompPulse * 0.14
    const chompScaleY = 1 - shark.chompPulse * 0.1

    ctx.save()
    ctx.translate(pt.x, pt.y)
    ctx.scale(shark.facing * chompScaleX, chompScaleY)
    drawSlicedSwimmer(ctx, sharkImg, {
      dw,
      dh,
      phase: sim.time * 5.2,
      isBig: true,
    })
    ctx.restore()
  }
}

const drawForegroundGlassAndSurface = (
  ctx: CanvasRenderingContext2D,
  geom: TankGeometry,
  sim: TankSimulation,
): void => {
  const { fl, fr, ft, fb, fw, fh, bl, br, bt, bb, pxShift } = geom
  const wl = sim.water

  if (wl > 0.05) {
    for (const bubble of sim.bubbles) {
      const bx = bubble.x + Math.sin(sim.time * 2.2 + bubble.wobble) * 0.012
      const pt = projectPoint(geom, { x: bx, y: bubble.y, z: bubble.z })
      const radius = bubble.radius * pt.scale

      ctx.fillStyle = "rgba(186, 238, 255, 0.22)"
      ctx.strokeStyle = "rgba(224, 248, 255, 0.58)"
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = "rgba(255, 255, 255, 0.8)"
      ctx.beginPath()
      ctx.arc(
        pt.x - radius * 0.32,
        pt.y - radius * 0.32,
        radius * 0.26,
        0,
        Math.PI * 2,
      )
      ctx.fill()
    }

    ctx.fillStyle = "rgba(224, 247, 255, 0.45)"

    for (const speck of sim.dust) {
      const sy = (speck.y + sim.time * speck.speed * 0.35) % Math.max(0.08, wl)
      const sx = clamp(
        speck.x + Math.sin(sim.time * 0.5 + sy * 9) * 0.015,
        0.04,
        0.96,
      )
      const pt = projectPoint(geom, { x: sx, y: sy, z: 0.65 })

      ctx.globalAlpha = speck.alpha
      ctx.beginPath()
      ctx.arc(pt.x, pt.y, speck.radius, 0, Math.PI * 2)
      ctx.fill()
    }

    ctx.globalAlpha = 1
  }

  if (wl > 0.008) {
    ctx.save()

    const surfGrad = ctx.createLinearGradient(
      0,
      lerp(bb, bt, wl),
      0,
      lerp(fb, ft, wl),
    )

    surfGrad.addColorStop(0, "rgba(125, 238, 255, 0.34)")
    surfGrad.addColorStop(0.55, "rgba(56, 200, 240, 0.52)")
    surfGrad.addColorStop(1, "rgba(186, 246, 255, 0.66)")
    ctx.fillStyle = surfGrad
    ctx.beginPath()

    for (let index = 0; index < WAVE_NODE_COUNT; index += 1) {
      const t = index / (WAVE_NODE_COUNT - 1)
      const x = lerp(bl, br, t)
      const y = getWaterSurfaceY(geom, sim, { index, z: 0 })

      if (index === 0) {
        ctx.moveTo(x, y)
      } else {
        ctx.lineTo(x, y)
      }
    }

    for (let index = WAVE_NODE_COUNT - 1; index >= 0; index -= 1) {
      const t = index / (WAVE_NODE_COUNT - 1)

      ctx.lineTo(lerp(fl, fr, t), getWaterSurfaceY(geom, sim, { index, z: 1 }))
    }

    ctx.closePath()
    ctx.fill()

    ctx.strokeStyle = "rgba(224, 251, 255, 0.85)"
    ctx.lineWidth = 2.6
    ctx.beginPath()

    for (let index = 0; index < WAVE_NODE_COUNT; index += 1) {
      const t = index / (WAVE_NODE_COUNT - 1)
      const x = lerp(fl, fr, t)
      const y = getWaterSurfaceY(geom, sim, { index, z: 1 })

      if (index === 0) {
        ctx.moveTo(x, y)
      } else {
        ctx.lineTo(x, y)
      }
    }

    ctx.stroke()

    for (const ring of sim.splashes) {
      const progress = ring.age / 2.2
      const pt = projectPoint(geom, { x: ring.x, y: wl, z: 0.55 })

      ctx.strokeStyle = `rgba(224, 252, 255, ${(1 - progress) * 0.72})`
      ctx.lineWidth = 2.2 * (1 - progress * 0.5)
      ctx.beginPath()
      ctx.ellipse(
        pt.x,
        pt.y,
        16 + progress * 84 * ring.strength,
        4 + progress * 16 * ring.strength,
        0,
        0,
        Math.PI * 2,
      )
      ctx.stroke()
    }

    const frontTint = ctx.createLinearGradient(0, lerp(fb, ft, wl), 0, fb)

    frontTint.addColorStop(0, "rgba(56, 189, 248, 0.14)")
    frontTint.addColorStop(1, "rgba(6, 52, 88, 0.22)")
    ctx.fillStyle = frontTint
    ctx.beginPath()

    for (let index = 0; index < WAVE_NODE_COUNT; index += 1) {
      const t = index / (WAVE_NODE_COUNT - 1)
      const x = lerp(fl, fr, t)
      const y = getWaterSurfaceY(geom, sim, { index, z: 1 })

      if (index === 0) {
        ctx.moveTo(x, y)
      } else {
        ctx.lineTo(x, y)
      }
    }

    ctx.lineTo(fr, fb)
    ctx.lineTo(fl, fb)
    ctx.closePath()
    ctx.fill()
    ctx.restore()
  }

  ctx.strokeStyle = "rgba(186, 238, 255, 0.22)"
  ctx.lineWidth = 1.4
  ctx.beginPath()
  ctx.moveTo(bl, bt)
  ctx.lineTo(br, bt)
  ctx.lineTo(br, bb)
  ctx.lineTo(bl, bb)
  ctx.closePath()
  ctx.moveTo(fl, ft)
  ctx.lineTo(bl, bt)
  ctx.moveTo(fr, ft)
  ctx.lineTo(br, bt)
  ctx.moveTo(fl, fb)
  ctx.lineTo(bl, bb)
  ctx.moveTo(fr, fb)
  ctx.lineTo(br, bb)
  ctx.stroke()

  ctx.save()
  ctx.beginPath()
  ctx.rect(fl, ft, fw, fh)
  ctx.clip()

  const sheenX = fl + fw * 0.14 + pxShift * 0.7
  const sheen = ctx.createLinearGradient(sheenX, ft, sheenX + fw * 0.16, fb)

  sheen.addColorStop(0, "rgba(255, 255, 255, 0.08)")
  sheen.addColorStop(0.5, "rgba(255, 255, 255, 0.03)")
  sheen.addColorStop(1, "rgba(255, 255, 255, 0)")
  ctx.fillStyle = sheen
  ctx.beginPath()
  ctx.moveTo(sheenX, ft)
  ctx.lineTo(sheenX + fw * 0.11, ft)
  ctx.lineTo(sheenX - fw * 0.04, fb)
  ctx.lineTo(sheenX - fw * 0.12, fb)
  ctx.closePath()
  ctx.fill()
  ctx.restore()

  ctx.strokeStyle = "rgba(165, 240, 255, 0.42)"
  ctx.lineWidth = 3.5
  ctx.strokeRect(fl, ft, fw, fh)
  ctx.strokeStyle = "rgba(8, 30, 46, 0.85)"
  ctx.lineWidth = 1.5
  ctx.strokeRect(fl - 2, ft - 2, fw + 4, fh + 4)

  const hoodGrad = ctx.createLinearGradient(0, ft - 16, 0, ft + 2)

  hoodGrad.addColorStop(0, "#1d3547")
  hoodGrad.addColorStop(1, "#0d1f2d")
  ctx.fillStyle = hoodGrad
  ctx.beginPath()
  ctx.roundRect(fl - 6, ft - 14, fw + 12, 16, [8, 8, 2, 2])
  ctx.fill()
  ctx.fillStyle =
    wl > 0.05 ? "rgba(165, 243, 252, 0.9)" : "rgba(165, 243, 252, 0.35)"
  ctx.fillRect(fl + fw * 0.12, ft - 1, fw * 0.76, 2.5)
}

const ContributorAvatar = ({
  avatar,
  username,
}: {
  avatar?: string
  username?: string
}) => {
  const [failed, setFailed] = useState(false)
  const initial = (username?.trim().charAt(0) ?? "R").toUpperCase()

  if (!avatar || failed) {
    return (
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-sky-300/50 bg-sky-500/30 text-sm font-bold text-white">
        {initial}
      </div>
    )
  }

  return (
    <img
      src={`/avatars/${avatar}.png`}
      alt={username ?? "Student"}
      onError={() => setFailed(true)}
      className="h-8 w-8 shrink-0 rounded-full border border-sky-300/50 bg-slate-900/70 object-contain p-0.5"
    />
  )
}

const PracticeHostView = ({ onEvent }: MinigamePracticeHostViewProps) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const simRef = useRef<TankSimulation>(createInitialSimulation())
  const spritesRef = useRef<Map<string, HTMLImageElement>>(new Map())
  const calloutTimerRef = useRef<number | null>(null)
  const calloutSeqRef = useRef(1)
  const hasHydratedRef = useRef(false)

  const [hudState, setHudState] = useState({
    waterPercent: 0,
    overchargePercent: 0,
    itemCount: 0,
    sharkGulps: 0,
    openOceanCount: 0,
  })
  const [callout, setCallout] = useState<CalloutBanner | null>(null)

  const { muted, toggleMute, playSfx } = useAquariumHostAudio()
  const playSfxRef = useRef(playSfx)

  useEffect(() => {
    playSfxRef.current = playSfx
  }, [playSfx])

  const showCallout = useCallback((next: Omit<CalloutBanner, "id">) => {
    const id = calloutSeqRef.current

    calloutSeqRef.current += 1
    setCallout({ ...next, id })

    if (calloutTimerRef.current !== null) {
      window.clearTimeout(calloutTimerRef.current)
    }

    calloutTimerRef.current = window.setTimeout(() => {
      setCallout(null)
      calloutTimerRef.current = null
    }, CALLOUT_DURATION_MS)
  }, [])

  useEffect(() => {
    const map = new Map<string, HTMLImageElement>()

    for (const item of AQUARIUM_CATALOG) {
      const img = new Image()
      img.src = item.image
      map.set(item.id, img)
    }

    const sharkImg = new Image()
    sharkImg.src = SHARK_SPRITE_PATH
    map.set("friendly-shark", sharkImg)
    spritesRef.current = map

    return () => {
      if (calloutTimerRef.current !== null) {
        window.clearTimeout(calloutTimerRef.current)
      }
    }
  }, [])

  useEffect(() => {
    const offState = onEvent("state", (payload) => {
      if (!isAquariumSnapshot(payload)) {
        return
      }

      const animateNew = hasHydratedRef.current

      hasHydratedRef.current = true
      syncSimulationWithSnapshot(simRef.current, payload, animateNew)
      setHudState({
        waterPercent: Math.round(clamp(payload.waterLevel, 0, 1) * 100),
        overchargePercent: Math.round(clamp(payload.reefOvercharge, 0, 1) * 100),
        itemCount: payload.items.length,
        sharkGulps: payload.sharkGulps,
        openOceanCount: payload.openOceanCount,
      })
    })

    const offWater = onEvent("water-add", (payload) => {
      if (!isRecord(payload)) {
        return
      }

      if (typeof payload.waterLevel === "number") {
        simRef.current.targetWater = clamp(payload.waterLevel, 0, 1)
      }

      if (typeof payload.reefOvercharge === "number") {
        simRef.current.targetOvercharge = clamp(payload.reefOvercharge, 0, 1)
      }

      triggerTankSplash(simRef.current, rand(0.18, 0.82), 0.35)
      playSfxRef.current("water-fill")
    })

    const offItemAdded = onEvent("item-added", (payload) => {
      if (!isRecord(payload) || !isRecord(payload.item)) {
        return
      }

      const item = payload.item as Partial<AquariumTankItem>
      const catalog =
        typeof item.itemId === "string"
          ? getAquariumItem(item.itemId)
          : undefined
      const contributor = parseContributor(payload.addedBy)

      if (catalog === undefined) {
        return
      }

      if (catalog.category === "decor") {
        playSfxRef.current("plant-plop")
      } else if (catalog.category === "big") {
        playSfxRef.current("big-splash")
      } else {
        playSfxRef.current("fish-splash")
      }

      const name = contributor?.username ?? "A student"
      const meta = getCalloutCategoryMeta(catalog.category)

      showCallout({
        text: `${name} added ${catalog.name}!`,
        subtext: meta.subtext,
        avatar: contributor?.avatar,
        username: contributor?.username,
        accent: meta.accent,
      })
    })

    const offReefFull = onEvent("reef-full", () => {
      playSfxRef.current("reef-full")
      triggerTankSplash(simRef.current, 0.25, 0.9)
      triggerTankSplash(simRef.current, 0.75, 0.9)
      showCallout({
        text: "Class Aquarium 100% Full!",
        subtext: "Aerators and reef glow unlocked",
        accent: "amber",
      })
    })

    const offShark = onEvent("shark-patrol", (payload) => {
      if (!isRecord(payload) || !Array.isArray(payload.targetIds)) {
        return
      }

      const targetIds = payload.targetIds.filter(
        (id): id is string => typeof id === "string",
      )
      const sharkId =
        typeof payload.sharkId === "string" ? payload.sharkId : "shark-patrol"
      const fromLeft = Math.random() < 0.5

      simRef.current.shark = {
        sharkId,
        targetIds,
        gulpedIds: new Set(),
        elapsed: 0,
        duration: 2.2,
        fromLeft,
        x: fromLeft ? -0.18 : 1.18,
        y: Math.max(0.28, simRef.current.water * 0.55),
        z: 0.62,
        facing: fromLeft ? 1 : -1,
        chompPulse: 0,
      }
      playSfxRef.current("shark-patrol")
      showCallout({
        text: "Friendly Shark Patrol!",
        subtext: "Tidying up the crowded reef",
        accent: "violet",
      })
    })

    return () => {
      offState()
      offWater()
      offItemAdded()
      offReefFull()
      offShark()
    }
  }, [onEvent, showCallout])

  useEffect(() => {
    const canvas = canvasRef.current

    if (!canvas) {
      return undefined
    }

    const ctx = canvas.getContext("2d")

    if (!ctx) {
      return undefined
    }

    let width = 800
    let height = 500
    let dpr = 1

    const updateSize = () => {
      const { width: rectWidth, height: rectHeight } =
        canvas.getBoundingClientRect()

      if (rectWidth <= 0 || rectHeight <= 0) {
        return
      }

      dpr = Math.min(window.devicePixelRatio || 1, 2)
      width = rectWidth
      height = rectHeight
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
    }

    updateSize()

    const observer =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(() => updateSize())

    observer?.observe(canvas)

    let rafId = 0
    let lastTime = performance.now()

    const loop = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000))

      lastTime = now
      stepSimulation(simRef.current, dt)

      if (width > 0 && height > 0) {
        ctx.save()
        ctx.scale(dpr, dpr)

        const geom = computeTankGeometry(width, height, simRef.current.time)

        drawRoomAndTankBack(ctx, geom, simRef.current)
        drawWaterVolumeAndRays(ctx, geom, simRef.current)
        drawSandbedAndCaustics(ctx, geom, simRef.current)
        drawDepthSortedEntities(ctx, geom, {
          sim: simRef.current,
          sprites: spritesRef.current,
        })
        drawForegroundGlassAndSurface(ctx, geom, simRef.current)
        ctx.restore()
      }

      rafId = window.requestAnimationFrame(loop)
    }

    rafId = window.requestAnimationFrame(loop)

    return () => {
      window.cancelAnimationFrame(rafId)
      observer?.disconnect()
    }
  }, [])

  const bannerAccentClass = getBannerAccentClass(callout?.accent)
  const statusText = getTankStatusText(hudState.waterPercent)

  return (
    <div className="flex w-full flex-col overflow-hidden rounded-2xl border border-sky-400/25 bg-[#04101a] text-white shadow-2xl">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sky-400/15 bg-slate-950/85 px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex items-center gap-1.5 rounded-full border border-sky-400/35 bg-sky-500/15 px-3 py-1 text-xs font-bold text-sky-100 tabular-nums">
            <span>Water {hudState.waterPercent}%</span>
            <span className="h-2 w-14 overflow-hidden rounded-full bg-slate-900/90">
              <span
                className="block h-full rounded-full bg-gradient-to-r from-cyan-400 to-sky-300 transition-all duration-300"
                style={{ width: `${hudState.waterPercent}%` }}
              />
            </span>
          </div>

          {hudState.overchargePercent > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-300/40 bg-amber-400/15 px-2.5 py-1 text-xs font-bold text-amber-200 tabular-nums">
              <SparklesIcon className="h-3.5 w-3.5" />
              Reef Glow +{hudState.overchargePercent}%
            </span>
          )}

          <span className="rounded-full border border-white/15 bg-white/5 px-2.5 py-1 text-xs font-semibold text-slate-200 tabular-nums">
            {hudState.itemCount} in tank
          </span>

          {hudState.sharkGulps > 0 && (
            <span className="rounded-full border border-violet-300/30 bg-violet-500/15 px-2.5 py-1 text-xs font-semibold text-violet-200 tabular-nums">
              {hudState.sharkGulps} gulped
            </span>
          )}

          {hudState.openOceanCount > 0 && (
            <span className="rounded-full border border-teal-300/30 bg-teal-500/15 px-2.5 py-1 text-xs font-semibold text-teal-200 tabular-nums">
              {hudState.openOceanCount} open ocean
            </span>
          )}
        </div>

        <div className="flex items-center gap-3">
          <span className="hidden text-xs font-medium text-sky-200/75 lg:inline">
            {statusText}
          </span>
          <button
            type="button"
            onClick={toggleMute}
            aria-label={muted ? "Unmute aquarium sound effects" : "Mute aquarium sound effects"}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-bold transition-colors ${
              muted
                ? "border-rose-400/45 bg-rose-500/20 text-rose-100 hover:bg-rose-500/30"
                : "border-sky-300/35 bg-sky-500/15 text-sky-100 hover:bg-sky-500/25"
            }`}
          >
            {muted ? <VolumeOffIcon /> : <VolumeOnIcon />}
            <span>{muted ? "Muted" : "SFX On"}</span>
          </button>
        </div>
      </div>

      <div className="relative w-full bg-[#04101a]">
        <canvas
          ref={canvasRef}
          className="block aspect-[16/10] w-full max-h-[68vh] touch-none"
        />

        {callout !== null && (
          <div
            key={callout.id}
            className={`pointer-events-none absolute top-4 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2.5 rounded-full border px-4 py-1.5 shadow-xl backdrop-blur-md transition-all ${bannerAccentClass}`}
          >
            {callout.username !== undefined && (
              <ContributorAvatar
                avatar={callout.avatar}
                username={callout.username}
              />
            )}
            <div className="min-w-0 leading-tight">
              <p className="truncate text-sm font-extrabold">{callout.text}</p>
              <p className="truncate text-[11px] font-medium opacity-75">
                {callout.subtext}
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

const useHoldToConfirm = (onComplete: () => void, disabled: boolean) => {
  const [progress, setProgress] = useState(0)
  const [holding, setHolding] = useState(false)
  const rafRef = useRef<number | null>(null)
  const startTimeRef = useRef(0)
  const firedRef = useRef(false)
  const onCompleteRef = useRef(onComplete)

  useEffect(() => {
    onCompleteRef.current = onComplete
  }, [onComplete])

  const cancel = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }

    setHolding(false)
    setProgress(0)
  }, [])

  useEffect(() => () => cancel(), [cancel])

  const handlePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLButtonElement>) => {
      if (disabled) {
        return
      }

      event.preventDefault()

      if (typeof event.currentTarget.setPointerCapture === "function") {
        try {
          event.currentTarget.setPointerCapture(event.pointerId)
        } catch {
          // Ignore pointer capture errors on synthetic events.
        }
      }

      firedRef.current = false
      startTimeRef.current = performance.now()
      setHolding(true)
      setProgress(0.02)

      const step = (now: number) => {
        const nextProgress = clamp(
          (now - startTimeRef.current) / HOLD_CONFIRM_MS,
          0,
          1,
        )

        setProgress(nextProgress)

        if (nextProgress >= 1) {
          rafRef.current = null
          setHolding(false)

          if (!firedRef.current) {
            firedRef.current = true
            onCompleteRef.current()
          }

          return
        }

        rafRef.current = window.requestAnimationFrame(step)
      }

      rafRef.current = window.requestAnimationFrame(step)
    },
    [disabled],
  )

  return {
    progress,
    holding,
    handlers: {
      onPointerDown: handlePointerDown,
      onPointerUp: cancel,
      onPointerLeave: cancel,
      onPointerCancel: cancel,
      onContextMenu: (event: ReactPointerEvent<HTMLButtonElement>) => {
        event.preventDefault()
      },
    },
  }
}

const HoldChoiceCard = ({
  item,
  disabled,
  onConfirm,
}: {
  item: AquariumCatalogItem
  disabled: boolean
  onConfirm: (itemId: AquariumItemId) => void
}) => {
  const handleComplete = useCallback(() => {
    onConfirm(item.id)
  }, [item.id, onConfirm])

  const { progress, holding, handlers } = useHoldToConfirm(
    handleComplete,
    disabled,
  )
  const ringCircumference = 2 * Math.PI * 16
  const ringOffset = ringCircumference * (1 - progress)

  return (
    <button
      type="button"
      disabled={disabled}
      {...handlers}
      className={`group relative flex cursor-pointer touch-none flex-col items-center justify-between overflow-hidden rounded-3xl border-2 bg-gradient-to-b from-slate-800/95 via-slate-900/95 to-slate-950/95 p-4 text-center text-white shadow-xl transition-transform select-none ${
        holding
          ? "scale-[1.03] border-cyan-300 shadow-cyan-400/35"
          : "border-sky-300/30 hover:border-sky-300/65"
      }`}
    >
      <div
        className="pointer-events-none absolute inset-0 opacity-20 transition-opacity"
        style={{
          background: `radial-gradient(circle at 50% 30%, ${item.accent}, transparent 70%)`,
        }}
      />

      <div className="relative z-10 flex w-full items-center justify-between">
        <span className="rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[11px] font-bold tracking-wide text-sky-100 uppercase">
          {getCategoryBadgeLabel(item.category)}
        </span>

        <div className="relative flex h-10 w-10 items-center justify-center">
          <svg className="h-10 w-10 -rotate-90" viewBox="0 0 40 40">
            <circle
              cx="20"
              cy="20"
              r="16"
              fill="none"
              stroke="rgba(255,255,255,0.14)"
              strokeWidth="3.5"
            />
            <circle
              cx="20"
              cy="20"
              r="16"
              fill="none"
              stroke={item.accent}
              strokeWidth="3.5"
              strokeLinecap="round"
              strokeDasharray={ringCircumference}
              strokeDashoffset={ringOffset}
            />
          </svg>
          <span className="absolute text-[10px] font-extrabold text-white/85 tabular-nums">
            {holding ? `${Math.round(progress * 100)}%` : "HOLD"}
          </span>
        </div>
      </div>

      <div className="relative z-10 my-2 flex h-28 w-full items-center justify-center sm:h-32">
        <img
          src={item.image}
          alt={item.name}
          draggable={false}
          className={`max-h-full max-w-full object-contain drop-shadow-[0_10px_18px_rgba(0,0,0,0.45)] transition-transform duration-150 ${
            holding ? "scale-110" : "group-hover:scale-105"
          }`}
        />
      </div>

      <div className="relative z-10 w-full space-y-1">
        <h3 className="text-lg font-extrabold tracking-tight text-white">
          {item.name}
        </h3>
        <p className="line-clamp-2 text-xs text-sky-100/75">{item.tagline}</p>

        <div className="pt-2">
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/12">
            <div
              className="h-full rounded-full transition-[width] duration-75"
              style={{
                width: `${Math.round(progress * 100)}%`,
                backgroundColor: item.accent,
              }}
            />
          </div>
          <p className="mt-1.5 text-xs font-bold tracking-wide text-cyan-200">
            {holding ? "Keep holding to add..." : "Press and hold to add"}
          </p>
        </div>
      </div>
    </button>
  )
}

const HoldSkipButton = ({
  disabled,
  onSkip,
}: {
  disabled: boolean
  onSkip: () => void
}) => {
  const { progress, holding, handlers } = useHoldToConfirm(onSkip, disabled)

  return (
    <button
      type="button"
      disabled={disabled}
      {...handlers}
      className={`relative inline-flex cursor-pointer touch-none items-center gap-1.5 overflow-hidden rounded-full border px-3 py-1.5 text-xs font-bold transition-colors select-none ${
        holding
          ? "border-rose-300/75 bg-rose-500/25 text-white"
          : "border-white/20 bg-white/10 text-sky-100/80 hover:bg-white/15"
      }`}
    >
      <span
        className="pointer-events-none absolute inset-y-0 left-0 bg-rose-400/45"
        style={{ width: `${Math.round(progress * 100)}%` }}
      />
      <CloseIcon className="relative z-10 h-3.5 w-3.5" />
      <span className="relative z-10">
        {holding ? "Hold to skip..." : "Hold to skip"}
      </span>
    </button>
  )
}

const getTierHeading = (tier: AquariumOfferTier): { title: string; subtitle: string } => {
  if (tier === "big") {
    return {
      title: "Round Complete — Pick a Big Ocean Creature!",
      subtitle: "Press and hold your favorite centerpiece to splash it into the class tank.",
    }
  }

  if (tier === "decor") {
    return {
      title: "Build the Reef — Pick a Plant or Decor!",
      subtitle: "Press and hold to decorate the sandbed while the tank fills up.",
    }
  }

  return {
    title: "Nice Streak — Add to the Class Aquarium!",
    subtitle: "Press and hold your favorite creature or plant to splash it into the tank.",
  }
}

const PracticePlayerView = ({
  sendAction,
  onEvent,
}: MinigamePlayerViewProps) => {
  const [visibleOffer, setVisibleOffer] = useState<AquariumOfferPayload | null>(
    null,
  )
  const [confirmedItem, setConfirmedItem] =
    useState<AquariumCatalogItem | null>(null)
  const revealTimerRef = useRef<number | null>(null)
  const confirmTimerRef = useRef<number | null>(null)
  const activeOfferIdRef = useRef<string | null>(null)
  const submittedOfferIdRef = useRef<string | null>(null)
  const queuedAfterConfirmRef = useRef<AquariumOfferPayload | null>(null)

  const clearTimers = useCallback(() => {
    if (revealTimerRef.current !== null) {
      window.clearTimeout(revealTimerRef.current)
      revealTimerRef.current = null
    }

    if (confirmTimerRef.current !== null) {
      window.clearTimeout(confirmTimerRef.current)
      confirmTimerRef.current = null
    }
  }, [])

  useEffect(() => () => clearTimers(), [clearTimers])

  useEffect(() => {
    const offOffer = onEvent("offer", (payload) => {
      if (payload === null) {
        if (revealTimerRef.current !== null) {
          window.clearTimeout(revealTimerRef.current)
          revealTimerRef.current = null
        }

        activeOfferIdRef.current = null
        queuedAfterConfirmRef.current = null
        setVisibleOffer(null)

        return
      }

      if (!isAquariumOfferPayload(payload)) {
        return
      }

      if (activeOfferIdRef.current === payload.offerId) {
        return
      }

      activeOfferIdRef.current = payload.offerId

      if (confirmTimerRef.current !== null) {
        queuedAfterConfirmRef.current = payload

        return
      }

      if (revealTimerRef.current !== null) {
        window.clearTimeout(revealTimerRef.current)
        revealTimerRef.current = null
      }

      if (payload.restored) {
        setVisibleOffer(payload)

        return
      }

      revealTimerRef.current = window.setTimeout(() => {
        revealTimerRef.current = null
        setVisibleOffer(payload)
      }, OFFER_REVEAL_DELAY_MS)
    })

    return () => {
      offOffer()
    }
  }, [onEvent])

  const choiceItems = useMemo(() => {
    if (visibleOffer === null) {
      return []
    }

    const resolved: AquariumCatalogItem[] = []

    for (const id of visibleOffer.choices) {
      const item = getAquariumItem(id)

      if (item !== undefined) {
        resolved.push(item)
      }
    }

    return resolved
  }, [visibleOffer])

  const handleConfirmPick = useCallback(
    (itemId: AquariumItemId) => {
      if (visibleOffer === null) {
        return
      }

      if (submittedOfferIdRef.current === visibleOffer.offerId) {
        return
      }

      submittedOfferIdRef.current = visibleOffer.offerId
      sendAction("pick", { offerId: visibleOffer.offerId, itemId })

      const picked = getAquariumItem(itemId) ?? null

      setVisibleOffer(null)
      setConfirmedItem(picked)

      if (confirmTimerRef.current !== null) {
        window.clearTimeout(confirmTimerRef.current)
      }

      confirmTimerRef.current = window.setTimeout(() => {
        confirmTimerRef.current = null
        setConfirmedItem(null)

        const queued = queuedAfterConfirmRef.current

        queuedAfterConfirmRef.current = null

        if (queued !== null) {
          setVisibleOffer(queued)
        }
      }, PICK_CONFIRM_FLASH_MS)
    },
    [sendAction, visibleOffer],
  )

  const handleConfirmSkip = useCallback(() => {
    if (visibleOffer === null) {
      return
    }

    if (submittedOfferIdRef.current === visibleOffer.offerId) {
      return
    }

    submittedOfferIdRef.current = visibleOffer.offerId
    sendAction("skip", { offerId: visibleOffer.offerId })
    setVisibleOffer(null)
  }, [sendAction, visibleOffer])

  if (confirmedItem !== null) {
    return (
      <div className="fixed inset-0 z-50 flex touch-none items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm select-none">
        <div className="flex max-w-sm flex-col items-center gap-3 rounded-3xl border-2 border-cyan-300/60 bg-gradient-to-b from-sky-900/95 to-slate-950/95 px-8 py-6 text-center text-white shadow-2xl">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-400/20 text-emerald-300">
            <CheckIcon className="h-7 w-7" />
          </div>
          <img
            src={confirmedItem.image}
            alt={confirmedItem.name}
            draggable={false}
            className="h-24 w-24 object-contain drop-shadow-lg"
          />
          <p className="text-xl font-extrabold">Splashed into the tank!</p>
          <p className="text-sm font-medium text-sky-200">
            {confirmedItem.name} joined the Class Aquarium
          </p>
        </div>
      </div>
    )
  }

  if (visibleOffer === null || choiceItems.length === 0) {
    return null
  }

  const heading = getTierHeading(visibleOffer.tier)

  return (
    <div className="fixed inset-0 z-50 flex touch-none items-center justify-center bg-slate-950/80 p-3 backdrop-blur-md select-none sm:p-5">
      <div className="flex max-h-[94vh] w-full max-w-4xl flex-col gap-4 overflow-y-auto rounded-3xl border border-sky-300/35 bg-gradient-to-b from-[#07263d] via-[#061c2e] to-[#04111d] p-4 text-white shadow-2xl sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-cyan-300/35 bg-cyan-400/15 px-3 py-0.5 text-xs font-bold tracking-wide text-cyan-200 uppercase">
              <SparklesIcon className="h-3.5 w-3.5" />
              <span>Class Aquarium Unlock</span>
            </div>
            <h2 className="mt-1.5 text-xl font-extrabold tracking-tight sm:text-2xl">
              {heading.title}
            </h2>
            <p className="mt-0.5 text-xs text-sky-100/80 sm:text-sm">
              {heading.subtitle}
            </p>
          </div>

          <div className="shrink-0">
            <HoldSkipButton disabled={false} onSkip={handleConfirmSkip} />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">
          {choiceItems.map((item) => (
            <HoldChoiceCard
              key={`${visibleOffer.offerId}-${item.id}`}
              item={item}
              disabled={false}
              onConfirm={handleConfirmPick}
            />
          ))}
        </div>
      </div>
    </div>
  )
}

const IdleView = () => (
  <div className="mx-auto flex w-full max-w-xl flex-col items-center gap-2 rounded-2xl border border-sky-300/25 bg-slate-900/90 p-6 text-center text-white shadow-lg">
    <h2 className="text-xl font-bold">{classAquariumManifest.name}</h2>
    <p className="text-sm text-sky-100/75">
      Class Aquarium runs live during Practice Mode so every correct answer
      helps fill the shared reef.
    </p>
  </div>
)

export const classAquariumClientPlugin: MinigameClientPlugin = {
  manifest: classAquariumManifest,
  HostView: IdleView,
  PlayerView: IdleView,
  PracticeHostView,
  PracticePlayerView,
}

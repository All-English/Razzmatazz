import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import {
  useThrottledFrame,
  useVirtualThumbstick,
  VirtualThumbstickOverlay,
  type MinigameClientPlugin,
  type MinigameHostViewProps,
  type MinigamePlayerViewProps,
} from "../../sdk/client-types"
import { useMazeRelayHostAudio } from "./audio"
import { microMazeRelayManifest } from "./manifest"
import {
  DIR_DX,
  DIR_DY,
  getGateOtherCell,
  hasWall,
  isGateEdgeBetween,
  type MazeStage,
} from "./maze"
import {
  buildHostRelayBackdropCanvas,
  buildStageBackdropCanvas,
  computeHostRelayLayout,
  drawHostDynamicWorld,
  drawLawnPattern,
  drawParticles,
  drawPlayerRunner,
  drawStageDynamicItems,
  preloadMazeAssets,
  spawnBurst,
  spawnCelebrationConfetti,
  stepConfetti,
  stepParticles,
  stepTrails,
  type ConfettiPiece,
  type CullBounds,
  type FxParticle,
  type HostRelayLayout,
  type RenderRunnerState,
  type RunnerTrailPoint,
} from "./renderer"
import {
  BASE_MOVE_SPEED,
  BOOST_DURATION_MS,
  BOOST_MULTIPLIER,
  clampNumber,
  EXIT_REACH_RADIUS,
  formatOrdinalRank,
  formatRaceTimeMs,
  GATE_UNLOCK_RADIUS,
  getRunnerColor,
  isFramePayload,
  isInitPayload,
  isRelayFeedbackEvent,
  isRelayResyncPayload,
  KEY_PICKUP_RADIUS,
  RELAY_ACTIONS,
  RELAY_EVENTS,
  resolveReconnectedProgressSeq,
  SPEED_PAD_RADIUS,
  SPRITE_PATHS,
  type FacingDir,
  type FramePayload,
  type InitPayload,
  type PlayerFrameState,
  type RelayFeedbackEvent,
  type RelayPhase,
} from "./shared"

const PLAYER_RADIUS = 0.22
const CORNER_ASSIST_WINDOW = 0.44
const TURN_BUFFER_MS = 145
const PROGRESS_EMIT_MS = 100
const WALL_BUMP_COOLDOWN_MS = 350
const CLEAR_CONFIRM_TIMEOUT_MS = 2500
const MAX_SENT_HISTORY = 40
const IDLE_RECONCILE_SETTLE_MS = 600
const ACK_DRIFT_THRESHOLD_CELLS = 1.5
const ACK_DRIFT_CONFIRM_FRAMES = 3
const MIN_READABLE_AVATAR_PX = 24
const FOLLOW_TARGET_AVATAR_PX = 42
const MAX_TRAIL_POINTS = 7
const TRANSITION_FLASH_SEC = 0.38
const MAX_SUBSTEP_CELLS = 0.14

const clampDpr = (): number => {
  if (typeof window === "undefined") {
    return 1
  }

  return Math.min(window.devicePixelRatio > 0 ? window.devicePixelRatio : 1, 2)
}

const VolumeIcon = ({ muted }: { muted: boolean }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.4"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="size-5"
    aria-hidden="true"
  >
    <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
    {muted ? (
      <>
        <line x1="22" y1="9" x2="16" y2="15" />
        <line x1="16" y1="9" x2="22" y2="15" />
      </>
    ) : (
      <>
        <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
        <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
      </>
    )}
  </svg>
)

const FlagIcon = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.4"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="size-4 shrink-0"
    aria-hidden="true"
  >
    <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" />
    <line x1="4" y1="22" x2="4" y2="15" />
  </svg>
)

const ClockIcon = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.4"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="size-4 shrink-0"
    aria-hidden="true"
  >
    <circle cx="12" cy="12" r="9" />
    <polyline points="12 7 12 12 15 14" />
  </svg>
)

const sortStandings = (
  players: readonly PlayerFrameState[],
): PlayerFrameState[] => {
  // Preserve server order on ties so server wallBumps tie-breaks stay intact
  const indexed = players.map((player, index) => ({ player, index }))

  indexed.sort((left, right) => {
    const a = left.player
    const b = right.player
    const aFin = a.finishTimeMs !== null
    const bFin = b.finishTimeMs !== null

    if (aFin && bFin) {
      const rankDiff = (a.finishRank ?? 999) - (b.finishRank ?? 999)

      return rankDiff !== 0 ? rankDiff : left.index - right.index
    }

    if (aFin !== bFin) {
      return aFin ? -1 : 1
    }

    if (b.progressPct !== a.progressPct) {
      return b.progressPct - a.progressPct
    }

    if (b.stageIndex !== a.stageIndex) {
      return b.stageIndex - a.stageIndex
    }

    return left.index - right.index
  })

  return indexed.map((entry) => entry.player)
}

const vectorToCardinal = (
  dx: number,
  dy: number,
): "N" | "E" | "S" | "W" => {
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0 ? "E" : "W"
  }

  return dy >= 0 ? "S" : "N"
}

const getGateMidpoint = (stage: MazeStage): { x: number; y: number } | null => {
  if (stage.gateEdge === null) {
    return null
  }

  const other = getGateOtherCell(stage.gateEdge)

  return {
    x: (stage.gateEdge.x + other.x) * 0.5 + 0.5,
    y: (stage.gateEdge.y + other.y) * 0.5 + 0.5,
  }
}

const isEdgeBlocked = (
  stage: MazeStage,
  cell: { cx: number; cy: number },
  edge: { dir: "N" | "E" | "S" | "W"; unlockedGate: boolean },
): boolean => {
  const { cx, cy } = cell
  const { dir, unlockedGate } = edge

  if (!hasWall(stage, { x: cx, y: cy }, dir)) {
    return false
  }

  if (unlockedGate && stage.gateEdge !== null) {
    const nx = cx + DIR_DX[dir]
    const ny = cy + DIR_DY[dir]

    if (isGateEdgeBetween(stage.gateEdge, { x: cx, y: cy }, { x: nx, y: ny })) {
      return false
    }
  }

  return true
}

const extractEventCoords = (
  payload: unknown,
): { x: number; y: number } | null => {
  if (
    typeof payload === "object" &&
    payload !== null &&
    "x" in payload &&
    "y" in payload &&
    typeof payload.x === "number" &&
    typeof payload.y === "number" &&
    Number.isFinite(payload.x) &&
    Number.isFinite(payload.y)
  ) {
    return { x: payload.x, y: payload.y }
  }

  return null
}

const extractBoostRemainingMs = (payload: unknown): number | null => {
  if (
    typeof payload === "object" &&
    payload !== null &&
    "boostRemainingMs" in payload &&
    typeof payload.boostRemainingMs === "number" &&
    Number.isFinite(payload.boostRemainingMs)
  ) {
    return Math.max(0, payload.boostRemainingMs)
  }

  return null
}

const isLockedGateEdge = (
  stage: MazeStage,
  cell: { cx: number; cy: number },
  edge: { dir: "N" | "E" | "S" | "W"; unlockedGate: boolean },
): boolean => {
  if (edge.unlockedGate || stage.gateEdge === null) {
    return false
  }

  const nx = cell.cx + DIR_DX[edge.dir]
  const ny = cell.cy + DIR_DY[edge.dir]

  return isGateEdgeBetween(stage.gateEdge, { x: cell.cx, y: cell.cy }, { x: nx, y: ny })
}

const resolveAxisSubStep = (
  stage: MazeStage,
  pos: { x: number; y: number },
  motion: { dx: number; dy: number; unlockedGate: boolean },
): { x: number; y: number; bumped: boolean; lockedGateHit: boolean } => {
  let { x, y } = pos
  const { dx, dy, unlockedGate } = motion
  const primaryHorizontal = Math.abs(dx) >= Math.abs(dy)
  let bumped = false
  let lockedGateHit = false

  // Resolve horizontal motion against the PRE-STEP cell so boosted tablets never tunnel hedges.
  const prevCx = Math.floor(clampNumber(x, 0.01, stage.width - 0.01))
  const prevCy = Math.floor(clampNumber(y, 0.01, stage.height - 0.01))

  x += dx

  if (dx > 0 && isEdgeBlocked(stage, { cx: prevCx, cy: prevCy }, { dir: "E", unlockedGate })) {
    const maxRight = prevCx + 1 - PLAYER_RADIUS

    if (x > maxRight) {
      x = maxRight
      const hitGate = isLockedGateEdge(stage, { cx: prevCx, cy: prevCy }, { dir: "E", unlockedGate })
      let nudged = false

      // Doorway-edge corner nudge: slide TOWARD adjacent open E doorway if transverse wall is open
      const offY = prevCy + 0.5 - y

      if (Math.abs(offY) > 0.04) {
        const probeDir: "N" | "S" = offY < 0 ? "S" : "N"
        const probeY = prevCy + (probeDir === "S" ? 1 : -1)

        if (
          probeY >= 0 &&
          probeY < stage.height &&
          !isEdgeBlocked(stage, { cx: prevCx, cy: prevCy }, { dir: probeDir, unlockedGate }) &&
          !isEdgeBlocked(stage, { cx: prevCx, cy: probeY }, { dir: "E", unlockedGate })
        ) {
          y += Math.sign(probeY - prevCy) * Math.min(Math.abs(dx) * 0.65, 0.08)
          nudged = true
        }
      }

      if (hitGate) {
        lockedGateHit = true
      } else if (primaryHorizontal && !nudged) {
        bumped = true
      }
    }
  } else if (dx < 0 && isEdgeBlocked(stage, { cx: prevCx, cy: prevCy }, { dir: "W", unlockedGate })) {
    const minLeft = prevCx + PLAYER_RADIUS

    if (x < minLeft) {
      x = minLeft
      const hitGate = isLockedGateEdge(stage, { cx: prevCx, cy: prevCy }, { dir: "W", unlockedGate })
      let nudged = false

      const offY = prevCy + 0.5 - y

      if (Math.abs(offY) > 0.04) {
        const probeDir: "N" | "S" = offY < 0 ? "S" : "N"
        const probeY = prevCy + (probeDir === "S" ? 1 : -1)

        if (
          probeY >= 0 &&
          probeY < stage.height &&
          !isEdgeBlocked(stage, { cx: prevCx, cy: prevCy }, { dir: probeDir, unlockedGate }) &&
          !isEdgeBlocked(stage, { cx: prevCx, cy: probeY }, { dir: "W", unlockedGate })
        ) {
          y += Math.sign(probeY - prevCy) * Math.min(Math.abs(dx) * 0.65, 0.08)
          nudged = true
        }
      }

      if (hitGate) {
        lockedGateHit = true
      } else if (primaryHorizontal && !nudged) {
        bumped = true
      }
    }
  }

  // Smoothly center inside an open horizontal corridor
  if (Math.abs(dx) > Math.abs(dy) * 0.5 && Math.abs(dx) > 0.0001) {
    const lookDir = dx > 0 ? "E" : "W"
    const offY = prevCy + 0.5 - y

    if (
      Math.abs(offY) <= CORNER_ASSIST_WINDOW &&
      Math.abs(offY) > 0.02 &&
      !isEdgeBlocked(stage, { cx: prevCx, cy: prevCy }, { dir: lookDir, unlockedGate })
    ) {
      y += Math.sign(offY) * Math.min(Math.abs(offY), Math.abs(dx) * 0.72)
    }
  }

  // Resolve vertical motion against the PRE-STEP cell after horizontal clamp.
  const cxForY = Math.floor(clampNumber(x, 0.01, stage.width - 0.01))
  const cyForY = Math.floor(clampNumber(y, 0.01, stage.height - 0.01))

  y += dy

  if (dy > 0 && isEdgeBlocked(stage, { cx: cxForY, cy: cyForY }, { dir: "S", unlockedGate })) {
    const maxBottom = cyForY + 1 - PLAYER_RADIUS

    if (y > maxBottom) {
      y = maxBottom
      const hitGate = isLockedGateEdge(stage, { cx: cxForY, cy: cyForY }, { dir: "S", unlockedGate })
      let nudged = false

      const offX = cxForY + 0.5 - x

      if (Math.abs(offX) > 0.04) {
        const probeDir: "W" | "E" = offX < 0 ? "E" : "W"
        const probeX = cxForY + (probeDir === "E" ? 1 : -1)

        if (
          probeX >= 0 &&
          probeX < stage.width &&
          !isEdgeBlocked(stage, { cx: cxForY, cy: cyForY }, { dir: probeDir, unlockedGate }) &&
          !isEdgeBlocked(stage, { cx: probeX, cy: cyForY }, { dir: "S", unlockedGate })
        ) {
          x += Math.sign(probeX - cxForY) * Math.min(Math.abs(dy) * 0.65, 0.08)
          nudged = true
        }
      }

      if (hitGate) {
        lockedGateHit = true
      } else if (!primaryHorizontal && !nudged) {
        bumped = true
      }
    }
  } else if (dy < 0 && isEdgeBlocked(stage, { cx: cxForY, cy: cyForY }, { dir: "N", unlockedGate })) {
    const minTop = cyForY + PLAYER_RADIUS

    if (y < minTop) {
      y = minTop
      const hitGate = isLockedGateEdge(stage, { cx: cxForY, cy: cyForY }, { dir: "N", unlockedGate })
      let nudged = false

      const offX = cxForY + 0.5 - x

      if (Math.abs(offX) > 0.04) {
        const probeDir: "W" | "E" = offX < 0 ? "E" : "W"
        const probeX = cxForY + (probeDir === "E" ? 1 : -1)

        if (
          probeX >= 0 &&
          probeX < stage.width &&
          !isEdgeBlocked(stage, { cx: cxForY, cy: cyForY }, { dir: probeDir, unlockedGate }) &&
          !isEdgeBlocked(stage, { cx: probeX, cy: cyForY }, { dir: "N", unlockedGate })
        ) {
          x += Math.sign(probeX - cxForY) * Math.min(Math.abs(dy) * 0.65, 0.08)
          nudged = true
        }
      }

      if (hitGate) {
        lockedGateHit = true
      } else if (!primaryHorizontal && !nudged) {
        bumped = true
      }
    }
  }

  // Smoothly center inside an open vertical corridor
  if (Math.abs(dy) > Math.abs(dx) * 0.5 && Math.abs(dy) > 0.0001) {
    const lookDir = dy > 0 ? "S" : "N"
    const offX = cxForY + 0.5 - x

    if (
      Math.abs(offX) <= CORNER_ASSIST_WINDOW &&
      Math.abs(offX) > 0.02 &&
      !isEdgeBlocked(stage, { cx: cxForY, cy: cyForY }, { dir: lookDir, unlockedGate })
    ) {
      x += Math.sign(offX) * Math.min(Math.abs(offX), Math.abs(dy) * 0.72)
    }
  }

  x = clampNumber(x, PLAYER_RADIUS, stage.width - PLAYER_RADIUS)
  y = clampNumber(y, PLAYER_RADIUS, stage.height - PLAYER_RADIUS)

  return { x, y, bumped, lockedGateHit }
}

const resolveAxisAndAssist = (
  stage: MazeStage,
  pos: { x: number; y: number },
  motion: { dx: number; dy: number; unlockedGate: boolean },
): { x: number; y: number; bumped: boolean; lockedGateHit: boolean } => {
  const totalDist = Math.hypot(motion.dx, motion.dy)
  const steps = Math.max(1, Math.ceil(totalDist / MAX_SUBSTEP_CELLS))
  const stepDx = motion.dx / steps
  const stepDy = motion.dy / steps
  let curr = { x: pos.x, y: pos.y }
  let bumped = false
  let lockedGateHit = false

  for (let i = 0; i < steps; i += 1) {
    const next = resolveAxisSubStep(stage, curr, {
      dx: stepDx,
      dy: stepDy,
      unlockedGate: motion.unlockedGate,
    })

    curr = { x: next.x, y: next.y }

    if (next.bumped) {
      bumped = true
    }

    if (next.lockedGateHit) {
      lockedGateHit = true
    }
  }

  return { x: curr.x, y: curr.y, bumped, lockedGateHit }
}

const getTimerPillClass = (
  phase: RelayPhase | undefined,
  finalSprintActive: boolean,
  displayTime: number,
): string => {
  if (phase === "wrapping") {
    return "bg-emerald-500 text-slate-950"
  }

  if (finalSprintActive) {
    return "animate-pulse bg-rose-500 text-white"
  }

  if (displayTime <= 10 && phase === "racing") {
    return "bg-amber-400 text-slate-950"
  }

  return "bg-white/15 text-amber-200"
}

const getTimerPillLabel = (
  spec: {
    phase: RelayPhase | undefined
    finalSprintActive: boolean
    finalSprintLeft: number | null | undefined
    displayTime: number
    short?: boolean
  },
): string => {
  if (spec.phase === "wrapping") {
    return "DONE"
  }

  if (spec.finalSprintActive) {
    const secs = Math.ceil(spec.finalSprintLeft ?? spec.displayTime)

    return spec.short ? `SPRINT ${secs}s` : `FINAL SPRINT ${secs}s`
  }

  return `${spec.displayTime}s`
}

const getPlayerTimerClass = (
  phase: RelayPhase | undefined,
  finalSprintActive: boolean,
): string => {
  if (phase === "wrapping") {
    return "bg-emerald-500 text-slate-950"
  }

  if (finalSprintActive) {
    return "animate-pulse bg-rose-500 text-white"
  }

  return "bg-slate-900/80 text-white"
}

const getPodiumBadgeClass = (idx: number): string => {
  if (idx === 0) {
    return "bg-amber-400 text-slate-950"
  }

  if (idx === 1) {
    return "bg-slate-300 text-slate-950"
  }

  if (idx === 2) {
    return "bg-orange-400 text-slate-950"
  }

  return "bg-white/15 text-white"
}

const getStageDotClass = (
  idx: number,
  hudStageIdx: number,
  hudFinished: boolean,
): string => {
  if (idx < hudStageIdx || hudFinished) {
    return "bg-emerald-400"
  }

  if (idx === hudStageIdx) {
    return "bg-amber-300"
  }

  return "bg-white/30"
}

const getKeyPillMeta = (
  hudGateUnlocked: boolean,
  hudHasKey: boolean,
): { className: string; label: string } => {
  if (hudGateUnlocked) {
    return { className: "bg-emerald-500/90 text-slate-950", label: "OPEN" }
  }

  if (hudHasKey) {
    return { className: "bg-amber-300 text-slate-950", label: "OPEN GATE!" }
  }

  return { className: "bg-slate-900/80 text-amber-100", label: "GET KEY" }
}

const useInitPayload = (
  onEvent: MinigameHostViewProps["onEvent"],
  onSyncInit?: (payload: InitPayload) => void,
): InitPayload | null => {
  const [init, setInit] = useState<InitPayload | null>(null)
  const onSyncRef = useRef(onSyncInit)

  useEffect(() => {
    onSyncRef.current = onSyncInit
  }, [onSyncInit])

  useEffect(
    () =>
      onEvent(RELAY_EVENTS.init, (payload) => {
        if (isInitPayload(payload)) {
          onSyncRef.current?.(payload)
          setInit(payload)
        }
      }),
    [onEvent],
  )

  return init
}

interface InterpCoord {
  stageIndex: number
  x: number
  y: number
}

interface HostWorldRef {
  frame: FramePayload | null
  stages: MazeStage[]
  interpPos: Map<string, InterpCoord>
  trails: Map<string, RunnerTrailPoint[]>
  particles: FxParticle[]
  confetti: ConfettiPiece[]
  prevPhase: RelayPhase | null
  prevCountdownSec: number | null
  prevSprintTickSec: number | null
  lastSeenFeedbackId: number
  layout: HostRelayLayout | null
  backdropCanvas: HTMLCanvasElement | null
  backdropKey: string
}

const HostView = ({
  players,
  timeLeft,
  onEvent,
}: MinigameHostViewProps) => {
  const init = useInitPayload(onEvent, (nextInit) => {
    const world = worldRef.current

    world.stages = nextInit.stages
    world.backdropKey = ""
    world.interpPos.clear()
    world.trails.clear()
    world.particles = []
    world.confetti = []
    world.prevPhase = null
    world.prevCountdownSec = null
    world.prevSprintTickSec = null
    world.lastSeenFeedbackId = -1
  })
  const canvasWrapRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const worldRef = useRef<HostWorldRef>({
    frame: null,
    stages: [],
    interpPos: new Map(),
    trails: new Map(),
    particles: [],
    confetti: [],
    prevPhase: null,
    prevCountdownSec: null,
    prevSprintTickSec: null,
    lastSeenFeedbackId: -1,
    layout: null,
    backdropCanvas: null,
    backdropKey: "",
  })

  const [hudPhase, setHudPhase] = useState<RelayPhase>("countdown")
  const [hudFinalSprint, setHudFinalSprint] = useState(false)
  const [goBannerActive, setGoBannerActive] = useState(false)
  const [sprintBannerActive, setSprintBannerActive] = useState(false)
  const goBannerTimerRef = useRef<number | null>(null)
  const sprintBannerTimerRef = useRef<number | null>(null)
  const sprintSfxTimerRef = useRef<number | null>(null)
  const lastFinishFanfareMsRef = useRef(-Infinity)
  const { muted, toggleMute, playSfx, unlockBgm } = useMazeRelayHostAudio(
    hudPhase === "racing",
    hudPhase === "racing" && hudFinalSprint,
  )
  const playSfxRef = useRef(playSfx)

  useEffect(() => {
    playSfxRef.current = playSfx
  }, [playSfx])

  useEffect(
    () => () => {
      if (goBannerTimerRef.current !== null) {
        window.clearTimeout(goBannerTimerRef.current)
      }

      if (sprintBannerTimerRef.current !== null) {
        window.clearTimeout(sprintBannerTimerRef.current)
      }

      if (sprintSfxTimerRef.current !== null) {
        window.clearTimeout(sprintSfxTimerRef.current)
      }
    },
    [],
  )

  useEffect(() => {
    preloadMazeAssets(
      players.map((p) => p.avatar ?? "bloop"),
      players.map((p) => p.accessory ?? "none"),
    )
  }, [players])

  const hudFrame = useThrottledFrame<FramePayload>({
    onEvent,
    event: RELAY_EVENTS.frame,
    isFrame: isFramePayload,
    getPhase: (f) => f.phase,
    onFrame: (nextFrame) => {
      const world = worldRef.current

      // Trigger countdown ticks and phase fanfare SFX
      if (nextFrame.phase === "countdown") {
        const tick = Math.ceil(nextFrame.phaseTimeLeft)

        if (tick >= 1 && tick <= 3 && world.prevCountdownSec !== tick) {
          world.prevCountdownSec = tick
          playSfxRef.current("countdown-tick")
        }
      }

      if (world.prevPhase === "countdown" && nextFrame.phase === "racing") {
        playSfxRef.current("countdown-go")
        setGoBannerActive(true)

        if (goBannerTimerRef.current !== null) {
          window.clearTimeout(goBannerTimerRef.current)
        }

        goBannerTimerRef.current = window.setTimeout(() => {
          goBannerTimerRef.current = null
          setGoBannerActive(false)
        }, 650)
      }

      if (world.prevPhase !== "wrapping" && nextFrame.phase === "wrapping") {
        playSfxRef.current("celebrate")

        if (world.layout !== null) {
          // Append visible celebration burst instead of wiping active 1st-place confetti
          world.confetti.push(
            ...spawnCelebrationConfetti({
              width: world.layout.width,
              height: world.layout.height,
              count: 85,
              immediateBand: true,
            }),
          )
        }
      }

      // Trigger final-5s countdown ticks in ALL modes (full-clock, final-sprint, and late finishes)
      if (nextFrame.phase === "racing") {
        const remaining = nextFrame.finalSprintActive
          ? Math.min(nextFrame.timeLeft, nextFrame.finalSprintLeft ?? nextFrame.timeLeft)
          : nextFrame.timeLeft
        const sprintSec = Math.ceil(remaining)

        if (sprintSec >= 1 && sprintSec <= 5 && world.prevSprintTickSec !== sprintSec) {
          world.prevSprintTickSec = sprintSec
          playSfxRef.current("countdown-tick", nextFrame.finalSprintActive ? 1.12 : 1.04)
        }
      }

      if (nextFrame.phase === "countdown" && world.prevPhase !== "countdown") {
        world.confetti = []
        world.particles = []
        world.trails.clear()
        world.interpPos.clear()
        world.prevCountdownSec = null
        world.prevSprintTickSec = null
      }

      world.prevPhase = nextFrame.phase
      world.frame = nextFrame
      setHudPhase(nextFrame.phase)
      setHudFinalSprint(nextFrame.finalSprintActive)

      // Append trail points
      for (const p of nextFrame.players) {
        if (p.finishTimeMs !== null) {
          world.trails.delete(p.clientId)

          continue
        }

        let pts = world.trails.get(p.clientId)

        if (!pts) {
          pts = []
          world.trails.set(p.clientId, pts)
        }

        const last = pts.at(-1)

        if (last === undefined || last.stageIndex !== p.stageIndex) {
          pts.length = 0
          pts.push({ stageIndex: p.stageIndex, x: p.x, y: p.y, age: 0 })
        } else if (Math.hypot(p.x - last.x, p.y - last.y) >= 0.16) {
          pts.push({ stageIndex: p.stageIndex, x: p.x, y: p.y, age: 0 })

          if (pts.length > MAX_TRAIL_POINTS) {
            pts.shift()
          }
        }
      }
    },
  })

  useEffect(
    () =>
      onEvent(RELAY_EVENTS.feedback, (payload) => {
        if (!isRelayFeedbackEvent(payload)) {
          return
        }

        const world = worldRef.current

        if (payload.id <= world.lastSeenFeedbackId) {
          return
        }

        world.lastSeenFeedbackId = payload.id

        const event: RelayFeedbackEvent = payload
        const { layout } = world

        if (event.kind === "key-pickup") {
          playSfxRef.current("key-pickup", 0.96 + Math.random() * 0.1)
        } else if (event.kind === "gate-unlock") {
          playSfxRef.current("gate-unlock")
        } else if (event.kind === "speed-boost") {
          playSfxRef.current("speed-boost", 0.95 + Math.random() * 0.13)
        } else if (event.kind === "stage-clear") {
          playSfxRef.current("stage-clear", 1 + Math.min(6, event.stageIndex) * 0.06)
        } else if (event.kind === "final-sprint") {
          const sinceFanfare = performance.now() - lastFinishFanfareMsRef.current
          const delayMs = sinceFanfare < 360 ? Math.max(0, 380 - sinceFanfare) : 0

          if (delayMs > 0) {
            if (sprintSfxTimerRef.current !== null) {
              window.clearTimeout(sprintSfxTimerRef.current)
            }

            sprintSfxTimerRef.current = window.setTimeout(() => {
              sprintSfxTimerRef.current = null
              playSfxRef.current("countdown-go", 1.12)
            }, delayMs)
          } else {
            playSfxRef.current("countdown-go", 1.12)
          }

          setSprintBannerActive(true)

          if (sprintBannerTimerRef.current !== null) {
            window.clearTimeout(sprintBannerTimerRef.current)
          }

          sprintBannerTimerRef.current = window.setTimeout(() => {
            sprintBannerTimerRef.current = null
            setSprintBannerActive(false)
          }, 1900)
        } else {
          if (event.rank === 1) {
            lastFinishFanfareMsRef.current = performance.now()
          }

          playSfxRef.current(event.rank === 1 ? "finish-fanfare" : "stage-clear")

          if (layout !== null) {
            spawnBurst(
              world.particles,
              { x: layout.courtyard.cx, y: layout.courtyard.cy, color: "#FACC15" },
              22,
            )

            if (event.rank === 1 && world.confetti.length === 0) {
              world.confetti = spawnCelebrationConfetti({
                width: layout.width,
                height: layout.height,
                count: 65,
                immediateBand: true,
              })
            }
          }
        }

        if (layout !== null) {
          const box = layout.stages.find((s) => s.index === event.stageIndex)
          const stage = world.stages.find((s) => s.index === event.stageIndex)

          if (box !== undefined && stage !== undefined) {
            const eventCoords = extractEventCoords(event)
            let cellX: number | null = eventCoords?.x ?? null
            let cellY: number | null = eventCoords?.y ?? null

            if (cellX === null || cellY === null) {
              if (event.kind === "key-pickup" && stage.keyCell !== null) {
                cellX = stage.keyCell.x + 0.5
                cellY = stage.keyCell.y + 0.5
              } else if (event.kind === "gate-unlock") {
                const mid = getGateMidpoint(stage)

                cellX = mid?.x ?? box.w / (box.cellSize * 2)
                cellY = mid?.y ?? box.h / (box.cellSize * 2)
              } else if (event.kind === "stage-clear") {
                cellX = stage.exit.x + 0.5
                cellY = stage.exit.y + 0.5
              } else if (event.kind === "speed-boost") {
                const interp = world.interpPos.get(event.clientId)
                const firstPad = stage.speedPads.at(0)

                cellX = interp?.x ?? (firstPad ? firstPad.x + 0.5 : box.w / (box.cellSize * 2))
                cellY = interp?.y ?? (firstPad ? firstPad.y + 0.5 : box.h / (box.cellSize * 2))
              }
            }

            if (cellX !== null && cellY !== null) {
              const bx = box.x + cellX * box.cellSize
              const by = box.y + cellY * box.cellSize

              if (event.kind === "key-pickup") {
                spawnBurst(world.particles, { x: bx, y: by, color: "#FDE047" }, 12)
              } else if (event.kind === "gate-unlock") {
                spawnBurst(world.particles, { x: bx, y: by, color: "#34D399" }, 16)
              } else if (event.kind === "speed-boost") {
                spawnBurst(world.particles, { x: bx, y: by, color: "#22D3EE" }, 12)
              } else if (event.kind === "stage-clear") {
                spawnBurst(world.particles, { x: bx, y: by, color: "#FACC15" }, 16)
              }
            }
          }
        }
      }),
    [onEvent],
  )

  useEffect(() => {
    let rafId = 0
    let lastTime = performance.now()
    let elapsedSec = 0

    const loop = (now: number) => {
      const dtSec = clampNumber((now - lastTime) / 1000, 0, 0.05)

      lastTime = now
      elapsedSec += dtSec

      const wrap = canvasWrapRef.current
      const canvas = canvasRef.current
      const world = worldRef.current

      if (wrap !== null && canvas !== null) {
        const cssW = Math.max(320, wrap.clientWidth)
        const cssH = Math.max(220, wrap.clientHeight)
        const dpr = clampDpr()
        const targetW = Math.round(cssW * dpr)
        const targetH = Math.round(cssH * dpr)

        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW
          canvas.height = targetH
        }

        const ctx = canvas.getContext("2d")

        if (ctx !== null) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

          const key = `${cssW}x${cssH}x${dpr}x${world.stages.length}x${world.stages[0]?.width ?? 0}`

          if (world.stages.length > 0 && world.backdropKey !== key) {
            const layout = computeHostRelayLayout(world.stages, cssW, cssH)

            world.layout = layout
            world.backdropCanvas = buildHostRelayBackdropCanvas(
              world.stages,
              layout,
              dpr,
            )
            world.backdropKey = key
          }

          if (world.backdropCanvas !== null && world.layout !== null) {
            ctx.drawImage(world.backdropCanvas, 0, 0, cssW, cssH)
            world.particles = stepParticles(world.particles, dtSec)
            stepTrails(world.trails, dtSec)

            if (world.confetti.length > 0) {
              world.confetti = stepConfetti(world.confetti, dtSec, cssH)
            }

            const activeFrame = world.frame
            const lerpFactor = Math.min(1, dtSec * 14)
            const renderPlayers: RenderRunnerState[] = []

            for (const p of activeFrame?.players ?? []) {
              const prev = world.interpPos.get(p.clientId)

              if (
                prev === undefined ||
                prev.stageIndex !== p.stageIndex ||
                Math.hypot(p.x - prev.x, p.y - prev.y) > 3
              ) {
                world.interpPos.set(p.clientId, {
                  stageIndex: p.stageIndex,
                  x: p.x,
                  y: p.y,
                })
                renderPlayers.push({ ...p, renderX: p.x, renderY: p.y })
              } else {
                prev.x += (p.x - prev.x) * lerpFactor
                prev.y += (p.y - prev.y) * lerpFactor
                renderPlayers.push({ ...p, renderX: prev.x, renderY: prev.y })
              }
            }

            drawHostDynamicWorld({
              ctx,
              layout: world.layout,
              stages: world.stages,
              players: renderPlayers,
              trails: world.trails,
              particles: world.particles,
              confetti: world.confetti,
              serverTimeMs: activeFrame?.serverTimeMs ?? Date.now(),
              timeSec: elapsedSec,
              phase: activeFrame?.phase ?? "countdown",
            })
          } else {
            ctx.fillStyle = "#7BE495"
            ctx.fillRect(0, 0, cssW, cssH)
          }
        }
      }

      rafId = window.requestAnimationFrame(loop)
    }

    rafId = window.requestAnimationFrame(loop)

    return () => {
      window.cancelAnimationFrame(rafId)
    }
  }, [])

  const standings = useMemo(
    () => (hudFrame ? sortStandings(hudFrame.players).slice(0, 5) : []),
    [hudFrame],
  )

  const displayTime = Math.ceil(timeLeft ?? hudFrame?.timeLeft ?? init?.roundDuration ?? 55)
  const finishedCount = hudFrame?.finishedCount ?? 0
  const totalPlayers = hudFrame?.totalPlayers ?? players.length
  const countdownVal =
    hudFrame?.phase === "countdown" ? Math.max(1, Math.ceil(hudFrame.phaseTimeLeft)) : null
  const finalSprintActive = hudFrame?.finalSprintActive ?? false

  return (
    <div
      onPointerDown={unlockBgm}
      className="flex h-full min-h-0 w-full flex-1 flex-col overflow-hidden bg-[#7BE495] select-none"
    >
      {/* Top compact projector HUD bar */}
      <div className="flex shrink-0 items-center justify-between gap-3 bg-slate-900/95 px-4 py-2 text-white shadow-md">
        <div className="flex items-center gap-3">
          <h2 className="text-xl font-black tracking-tight text-amber-300">
            {microMazeRelayManifest.name}
          </h2>
          {init !== null && (
            <span className="rounded-full bg-emerald-600/80 px-2.5 py-0.5 text-xs font-extrabold uppercase tracking-wider">
              {init.stageCount} Stages
            </span>
          )}
          {hudFrame?.botAutopilot && (
            <span className="rounded-full bg-sky-500/85 px-2.5 py-0.5 text-xs font-extrabold uppercase tracking-wider">
              Bot Auto-Run
            </span>
          )}
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5 rounded-full bg-white/15 px-3.5 py-1 text-base font-extrabold tabular-nums">
            <FlagIcon />
            <span>
              {finishedCount} / {totalPlayers} Finished
            </span>
          </div>

          <div
            className={`flex items-center gap-1.5 rounded-full px-4 py-1 text-lg font-black tabular-nums ${getTimerPillClass(
              hudFrame?.phase,
              finalSprintActive,
              displayTime,
            )}`}
          >
            <ClockIcon />
            <span>
              {getTimerPillLabel({
                phase: hudFrame?.phase,
                finalSprintActive,
                finalSprintLeft: hudFrame?.finalSprintLeft,
                displayTime,
              })}
            </span>
          </div>

          <button
            type="button"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={toggleMute}
            aria-label={muted ? "Unmute audio" : "Mute audio"}
            className="flex size-9 items-center justify-center rounded-full bg-white/15 text-white transition hover:bg-white/25"
          >
            <VolumeIcon muted={muted} />
          </button>
        </div>
      </div>

      {/* Main full-bleed hedge garden relay canvas */}
      <div ref={canvasWrapRef} className="relative min-h-0 w-full flex-1 overflow-hidden">
        <canvas ref={canvasRef} className="block h-full w-full" />

        {countdownVal !== null && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="flex size-32 items-center justify-center rounded-full border-4 border-slate-900 bg-amber-300 text-6xl font-black text-slate-900 shadow-2xl">
              {countdownVal}
            </div>
          </div>
        )}

        {goBannerActive && countdownVal === null && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="rounded-full border-4 border-slate-900 bg-emerald-400 px-12 py-4 text-6xl font-black tracking-wider text-slate-950 shadow-2xl">
              GO!
            </div>
          </div>
        )}

        {sprintBannerActive && hudFrame?.phase === "racing" && (
          <div className="pointer-events-none absolute inset-x-0 top-5 flex justify-center">
            <div className="animate-pulse rounded-full border-4 border-slate-900 bg-rose-500 px-8 py-2 text-2xl font-black tracking-wider text-white shadow-2xl">
              FINAL SPRINT!
            </div>
          </div>
        )}

        {hudFrame?.phase === "wrapping" && (
          <div className="pointer-events-none absolute inset-x-0 top-5 flex justify-center">
            <div className="rounded-full border-4 border-slate-900 bg-amber-300 px-8 py-2 text-2xl font-black tracking-wide text-slate-900 shadow-xl">
              Relay Complete!
            </div>
          </div>
        )}
      </div>

      {/* Compact bottom leader / podium strip */}
      <div className="flex shrink-0 items-center justify-center gap-2.5 overflow-hidden bg-slate-900/95 px-4 py-2 text-white">
        {standings.length === 0 ? (
          <span className="text-sm font-bold tracking-wider text-white/75 uppercase">
            Waiting for racers to start...
          </span>
        ) : (
          standings.map((p, idx) => {
            const badgeColor = getPodiumBadgeClass(idx)

            return (
              <div
                key={p.clientId}
                className="flex min-w-0 items-center gap-2 rounded-full bg-white/12 px-3.5 py-1.5"
              >
                <span
                  className={`flex size-6 shrink-0 items-center justify-center rounded-full text-sm font-black ${badgeColor}`}
                >
                  {p.finishRank ?? idx + 1}
                </span>
                <span
                  className="size-3 shrink-0 rounded-full border border-white/80"
                  style={{ backgroundColor: getRunnerColor(p.colorIndex) }}
                />
                <span className="max-w-32 truncate text-base font-extrabold">
                  {p.username}
                </span>
                <span className="text-sm font-bold text-amber-300 tabular-nums">
                  {p.finishTimeMs !== null
                    ? formatRaceTimeMs(p.finishTimeMs)
                    : `S${Math.min(p.stageIndex + 1, init?.stageCount ?? 1)}`}
                </span>
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}

interface PendingClear {
  fromStage: number
  sentAtMs: number
}

interface SentProgressPoint {
  seq: number
  stageIndex: number
  x: number
  y: number
}

interface LocalPlayerSim {
  stageIndex: number
  x: number
  y: number
  facing: FacingDir
  moving: boolean
  hasKey: boolean
  gateUnlocked: boolean
  colorIndex: number
  driftFrames: number
  nextProgressSeq: number
  minValidRejectedSeq: number
  sentHistory: SentProgressPoint[]
  lastMoveTimeMs: number
  boostUntilMs: number
  wallBumps: number
  lastBumpMs: number
  stumbleUntilMs: number
  shakeLeftSec: number
  lastGateHintMs: number
  usedPads: Set<number>
  lastEmitMs: number
  lastEmitMoving: boolean
  awaitingInitialSync: boolean
  manualOverride: boolean
  pendingClear: PendingClear | null
  finished: boolean
  finishTimeMs: number | null
  finishRank: number | null
  transitionLeftSec: number
  particles: FxParticle[]
  inputDx: number
  inputDy: number
  queuedTurn: {
    dx: number
    dy: number
    dir: "N" | "E" | "S" | "W"
    untilMs: number
  } | null
  camX: number
  camY: number
  camReady: boolean
  backdropCanvas: HTMLCanvasElement | null
  backdropKey: string
  lawnCanvas: HTMLCanvasElement | null
  lawnKey: string
}

const createLocalSim = (): LocalPlayerSim => ({
  stageIndex: 0,
  x: 0.5,
  y: 0.5,
  facing: 1,
  moving: false,
  hasKey: false,
  gateUnlocked: false,
  colorIndex: 0,
  driftFrames: 0,
  nextProgressSeq: 0,
  minValidRejectedSeq: 0,
  sentHistory: [],
  lastMoveTimeMs: 0,
  boostUntilMs: 0,
  wallBumps: 0,
  lastBumpMs: -Infinity,
  stumbleUntilMs: 0,
  shakeLeftSec: 0,
  lastGateHintMs: -Infinity,
  usedPads: new Set<number>(),
  lastEmitMs: -Infinity,
  lastEmitMoving: false,
  awaitingInitialSync: true,
  manualOverride: false,
  pendingClear: null,
  finished: false,
  finishTimeMs: null,
  finishRank: null,
  transitionLeftSec: 0,
  particles: [],
  inputDx: 0,
  inputDy: 0,
  queuedTurn: null,
  camX: 0,
  camY: 0,
  camReady: false,
  backdropCanvas: null,
  backdropKey: "",
  lawnCanvas: null,
  lawnKey: "",
})

const resetSimToStage = (sim: LocalPlayerSim, stage: MazeStage): void => {
  sim.stageIndex = stage.index
  sim.x = stage.start.x + 0.5
  sim.y = stage.start.y + 0.5
  sim.facing = 1
  sim.moving = false
  sim.hasKey = false
  sim.gateUnlocked = false
  sim.usedPads.clear()
  sim.particles = []
  sim.camReady = false
  sim.backdropKey = ""
  sim.sentHistory = []
}

const PlayerView = ({
  me,
  timeLeft,
  sendAction,
  onEvent,
}: MinigamePlayerViewProps) => {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const simRef = useRef<LocalPlayerSim>(createLocalSim())
  const initRef = useRef<InitPayload | null>(null)
  const phaseRef = useRef<RelayPhase | null>(null)
  const botAutopilotRef = useRef(false)
  const sendActionRef = useRef(sendAction)
  const [hudStageIdx, setHudStageIdx] = useState(0)
  const [hudHasKey, setHudHasKey] = useState(false)
  const [hudGateUnlocked, setHudGateUnlocked] = useState(false)
  const [hudFinished, setHudFinished] = useState(false)
  const [hudRank, setHudRank] = useState<number | null>(null)
  const [hudFinishTime, setHudFinishTime] = useState<number | null>(null)
  const [goBannerActive, setGoBannerActive] = useState(false)
  const [stageToast, setStageToast] = useState<number | null>(null)
  const [sprintToastActive, setSprintToastActive] = useState(false)
  const [gateHintActive, setGateHintActive] = useState(false)
  const goBannerTimerRef = useRef<number | null>(null)
  const stageToastTimerRef = useRef<number | null>(null)
  const sprintToastTimerRef = useRef<number | null>(null)
  const gateHintTimerRef = useRef<number | null>(null)
  const prevFinalSprintRef = useRef(false)
  const cheerConfettiRef = useRef<ConfettiPiece[]>([])

  const init = useInitPayload(onEvent, (nextInit) => {
    // Synchronously update initRef so immediate frame events after init see stages
    initRef.current = nextInit
    phaseRef.current = null
    const sim = simRef.current

    if (nextInit.stages.length > 0) {
      resetSimToStage(sim, nextInit.stages[0])
      sim.finished = false
      sim.finishTimeMs = null
      sim.finishRank = null
      sim.boostUntilMs = 0
      sim.wallBumps = 0
      sim.awaitingInitialSync = true
      sim.manualOverride = false
      sim.pendingClear = null
      sim.driftFrames = 0
      sim.nextProgressSeq = 0
      sim.minValidRejectedSeq = 0
      sim.sentHistory = []
      sim.lastMoveTimeMs = 0
      prevFinalSprintRef.current = false
      cheerConfettiRef.current = []
      setSprintToastActive(false)
      setHudStageIdx(0)
      setHudHasKey(false)
      setHudGateUnlocked(false)
      setHudFinished(false)
      setHudRank(null)
      setHudFinishTime(null)
    }
  })

  useEffect(
    () => () => {
      if (goBannerTimerRef.current !== null) {
        window.clearTimeout(goBannerTimerRef.current)
      }

      if (stageToastTimerRef.current !== null) {
        window.clearTimeout(stageToastTimerRef.current)
      }

      if (sprintToastTimerRef.current !== null) {
        window.clearTimeout(sprintToastTimerRef.current)
      }

      if (gateHintTimerRef.current !== null) {
        window.clearTimeout(gateHintTimerRef.current)
      }
    },
    [],
  )

  // Reset per-player sync flags when Sandbox switches the previewed clientId in-place
  useEffect(() => {
    const sim = simRef.current

    sim.awaitingInitialSync = true
    sim.manualOverride = false
    sim.pendingClear = null
    sim.finished = false
    sim.finishTimeMs = null
    sim.finishRank = null
    sim.queuedTurn = null
    sim.nextProgressSeq = 0
    sim.minValidRejectedSeq = 0
    sim.sentHistory = []
    sim.lastMoveTimeMs = 0
    setHudFinished(false)
    setHudRank(null)
    setHudFinishTime(null)
  }, [me.clientId])

  // Listen for targeted server resync events after rejected progress packets
  useEffect(
    () =>
      onEvent(RELAY_EVENTS.resync, (payload) => {
        if (!isRelayResyncPayload(payload)) {
          return
        }

        const sim = simRef.current
        const rejectedSeq =
          typeof payload.rejectedSeq === "number" &&
          Number.isFinite(payload.rejectedSeq)
            ? payload.rejectedSeq
            : null

        // Ignore duplicate/stale resync bursts caused by already-superseded in-flight packets.
        if (rejectedSeq !== null && rejectedSeq <= sim.minValidRejectedSeq) {
          return
        }

        sim.minValidRejectedSeq = sim.nextProgressSeq
        sim.sentHistory = []

        const stages = initRef.current?.stages ?? []
        const targetStage = stages.at(payload.stageIndex)

        if (targetStage !== undefined && payload.stageIndex !== sim.stageIndex) {
          resetSimToStage(sim, targetStage)
          setHudStageIdx(payload.stageIndex)
        }

        sim.x = payload.x
        sim.y = payload.y
        sim.hasKey = payload.hasKey
        sim.gateUnlocked = payload.gateUnlocked
        sim.usedPads = new Set(payload.usedPads)
        sim.driftFrames = 0
        sim.pendingClear = null

        const boostRemain = extractBoostRemainingMs(payload)

        if (boostRemain !== null) {
          sim.boostUntilMs = boostRemain > 0 ? performance.now() + boostRemain : 0
        }

        setHudHasKey(payload.hasKey)
        setHudGateUnlocked(payload.gateUnlocked)
      }),
    [onEvent],
  )

  useEffect(() => {
    sendActionRef.current = sendAction
  }, [sendAction])

  useEffect(() => {
    preloadMazeAssets([me.avatar ?? "bloop"], [me.accessory ?? "none"])
  }, [me.avatar, me.accessory])

  const hudFrame = useThrottledFrame<FramePayload>({
    onEvent,
    event: RELAY_EVENTS.frame,
    isFrame: isFramePayload,
    getPhase: (f) => f.phase,
    onFrame: (nextFrame) => {
      const prevPhase = phaseRef.current

      if (prevPhase === "countdown" && nextFrame.phase === "racing") {
        setGoBannerActive(true)

        if (goBannerTimerRef.current !== null) {
          window.clearTimeout(goBannerTimerRef.current)
        }

        goBannerTimerRef.current = window.setTimeout(() => {
          goBannerTimerRef.current = null
          setGoBannerActive(false)
        }, 550)
      }

      phaseRef.current = nextFrame.phase
      const prevAutopilot = botAutopilotRef.current

      botAutopilotRef.current = nextFrame.botAutopilot

      if (prevAutopilot !== nextFrame.botAutopilot && nextFrame.botAutopilot) {
        simRef.current.manualOverride = false
      }

      if (
        nextFrame.phase === "racing" &&
        nextFrame.finalSprintActive &&
        !prevFinalSprintRef.current
      ) {
        prevFinalSprintRef.current = true
        setSprintToastActive(true)

        if (sprintToastTimerRef.current !== null) {
          window.clearTimeout(sprintToastTimerRef.current)
        }

        sprintToastTimerRef.current = window.setTimeout(() => {
          sprintToastTimerRef.current = null
          setSprintToastActive(false)
        }, 2200)
      }

      const meFrame = nextFrame.players.find((p) => p.clientId === me.clientId)
      const sim = simRef.current
      const stages = initRef.current?.stages ?? []
      const now = performance.now()

      if (meFrame === undefined || stages.length === 0) {
        return
      }

      sim.colorIndex = meFrame.colorIndex
      const stageCount = initRef.current?.stageCount ?? stages.length

      if (meFrame.finishTimeMs !== null) {
        sim.finished = true
        sim.finishTimeMs = meFrame.finishTimeMs
        sim.finishRank = meFrame.finishRank
        sim.pendingClear = null
        sim.awaitingInitialSync = false
        setHudStageIdx(Math.max(0, stageCount - 1))
        setHudFinished(true)
        setHudRank(meFrame.finishRank)
        setHudFinishTime(meFrame.finishTimeMs)

        return
      }

      const syncedSeq = resolveReconnectedProgressSeq(
        sim.nextProgressSeq,
        meFrame.lastAckSeq,
      )

      if (syncedSeq > sim.nextProgressSeq) {
        sim.nextProgressSeq = syncedSeq
        sim.minValidRejectedSeq = Math.max(sim.minValidRejectedSeq, syncedSeq)
      }

      // Mirror server autopilot smoothly when previewing a bot until user touches controls
      const mirrorAutopilot =
        nextFrame.botAutopilot &&
        me.clientId.startsWith("bot-") &&
        !sim.manualOverride

      if (sim.awaitingInitialSync || mirrorAutopilot) {
        sim.awaitingInitialSync = false

        if (meFrame.stageIndex !== sim.stageIndex && meFrame.stageIndex < stages.length) {
          resetSimToStage(sim, stages[meFrame.stageIndex])
          setHudStageIdx(meFrame.stageIndex)
        }

        sim.x = meFrame.x
        sim.y = meFrame.y
        sim.facing = meFrame.facing
        sim.moving = meFrame.moving
        sim.hasKey = meFrame.hasKey
        sim.gateUnlocked = meFrame.gateUnlocked
        sim.usedPads = new Set(meFrame.usedPads)
        sim.wallBumps = meFrame.wallBumps
        sim.driftFrames = 0
        sim.sentHistory = []
        const boostRemain = Math.max(0, meFrame.boostUntilMs - nextFrame.serverTimeMs)

        sim.boostUntilMs = boostRemain > 0 ? now + boostRemain : 0
        setHudHasKey(meFrame.hasKey)
        setHudGateUnlocked(meFrame.gateUnlocked)

        return
      }

      // Reconcile pending optimistic stage clear (confirm or roll back after timeout)
      if (sim.pendingClear !== null) {
        if (meFrame.stageIndex > sim.pendingClear.fromStage) {
          sim.pendingClear = null
        } else if (now - sim.pendingClear.sentAtMs >= CLEAR_CONFIRM_TIMEOUT_MS) {
          const rollbackStage = stages.at(meFrame.stageIndex)

          sim.pendingClear = null

          if (rollbackStage !== undefined) {
            resetSimToStage(sim, rollbackStage)
            sim.x = meFrame.x
            sim.y = meFrame.y
            sim.hasKey = meFrame.hasKey
            sim.gateUnlocked = meFrame.gateUnlocked
            sim.usedPads = new Set(meFrame.usedPads)
            sim.driftFrames = 0
            sim.sentHistory = []
            sim.minValidRejectedSeq = sim.nextProgressSeq
            setHudStageIdx(meFrame.stageIndex)
            setHudHasKey(meFrame.hasKey)
            setHudGateUnlocked(meFrame.gateUnlocked)
          }
        }
      } else if (
        meFrame.stageIndex !== sim.stageIndex &&
        meFrame.stageIndex < stages.length
      ) {
        if (nextFrame.phase === "countdown" || meFrame.stageIndex > sim.stageIndex) {
          resetSimToStage(sim, stages[meFrame.stageIndex])
          sim.x = meFrame.x
          sim.y = meFrame.y
          sim.hasKey = meFrame.hasKey
          sim.gateUnlocked = meFrame.gateUnlocked
          sim.usedPads = new Set(meFrame.usedPads)
          sim.driftFrames = 0
          sim.sentHistory = []
          sim.minValidRejectedSeq = sim.nextProgressSeq
          setHudStageIdx(meFrame.stageIndex)
          setHudHasKey(meFrame.hasKey)
          setHudGateUnlocked(meFrame.gateUnlocked)
        }
      } else if (nextFrame.phase === "racing") {
        // Ack-aware reconciliation: compare server pos against the acked packet (or when settled idle).
        const ackSeq =
          typeof meFrame.lastAckSeq === "number" &&
          Number.isFinite(meFrame.lastAckSeq)
            ? meFrame.lastAckSeq
            : 0
        const matched =
          ackSeq > 0
            ? sim.sentHistory.find(
                (entry) =>
                  entry.seq === ackSeq && entry.stageIndex === sim.stageIndex,
              )
            : undefined

        while (
          sim.sentHistory.length > 0 &&
          sim.sentHistory[0].seq < ackSeq
        ) {
          sim.sentHistory.shift()
        }

        const settledIdle =
          !sim.moving && now - sim.lastMoveTimeMs >= IDLE_RECONCILE_SETTLE_MS

        if (matched !== undefined || settledIdle) {
          const refX = matched === undefined ? sim.x : matched.x
          const refY = matched === undefined ? sim.y : matched.y
          const drift = Math.hypot(refX - meFrame.x, refY - meFrame.y)

          if (drift > ACK_DRIFT_THRESHOLD_CELLS) {
            sim.driftFrames += 1

            if (sim.driftFrames >= ACK_DRIFT_CONFIRM_FRAMES) {
              sim.x = meFrame.x
              sim.y = meFrame.y
              sim.usedPads = new Set(meFrame.usedPads)
              sim.sentHistory = []
              sim.minValidRejectedSeq = sim.nextProgressSeq
              sim.driftFrames = 0
            }
          } else {
            sim.driftFrames = 0
          }
        }
      }

      if (meFrame.stageIndex === sim.stageIndex) {
        if (meFrame.hasKey && !sim.hasKey) {
          sim.hasKey = true
          setHudHasKey(true)
        }

        if (meFrame.gateUnlocked && !sim.gateUnlocked) {
          sim.gateUnlocked = true
          setHudGateUnlocked(true)
        }
      }
    },
  })

  const canControl = hudFrame?.phase === "racing" && !hudFinished

  const handleMove = useCallback(({ dx, dy }: { dx: number; dy: number }) => {
    const sim = simRef.current

    if (Math.hypot(dx, dy) > 0.08) {
      sim.manualOverride = true
    }

    sim.inputDx = dx
    sim.inputDy = dy

    // Only queue a turn when steering into a currently blocked perpendicular edge
    const stage = initRef.current?.stages[sim.stageIndex]

    if (stage !== undefined && Math.hypot(dx, dy) > 0.25) {
      const cx = Math.floor(clampNumber(sim.x, 0.01, stage.width - 0.01))
      const cy = Math.floor(clampNumber(sim.y, 0.01, stage.height - 0.01))
      const desiredDir = vectorToCardinal(dx, dy)

      if (isEdgeBlocked(stage, { cx, cy }, { dir: desiredDir, unlockedGate: sim.gateUnlocked })) {
        sim.queuedTurn = {
          dx,
          dy,
          dir: desiredDir,
          untilMs: performance.now() + TURN_BUFFER_MS,
        }
      }
    }
  }, [])

  const { visual, hasMoved, handlers } = useVirtualThumbstick({
    containerRef,
    enabled: canControl,
    axis: "both",
    onMove: handleMove,
  })

  useEffect(() => {
    let rafId = 0
    let lastTime = performance.now()
    let elapsedSec = 0

    const stepAndRender = (now: number) => {
      const dtSec = clampNumber((now - lastTime) / 1000, 0, 0.05)

      lastTime = now
      elapsedSec += dtSec

      const wrap = containerRef.current
      const canvas = canvasRef.current
      const sim = simRef.current
      const activeInit = initRef.current
      const stage = activeInit?.stages[sim.stageIndex]

      if (sim.transitionLeftSec > 0) {
        sim.transitionLeftSec = Math.max(0, sim.transitionLeftSec - dtSec)
      }

      if (sim.shakeLeftSec > 0) {
        sim.shakeLeftSec = Math.max(0, sim.shakeLeftSec - dtSec)
      }

      if (stage !== undefined) {
        const isRacing = phaseRef.current === "racing" && !sim.finished
        const isBoosted = now < sim.boostUntilMs
        const isWaitingFinalClear =
          sim.pendingClear !== null &&
          sim.pendingClear.fromStage >= (activeInit?.stages.length ?? 1) - 1
        const isAutopilotMirror =
          !sim.manualOverride &&
          me.clientId.startsWith("bot-") &&
          botAutopilotRef.current

        if (isRacing && !isWaitingFinalClear && !isAutopilotMirror) {
          let moveDx = sim.inputDx
          let moveDy = sim.inputDy

          // Fire queued turn right as the blocked perpendicular doorway opens
          if (sim.queuedTurn !== null) {
            if (now > sim.queuedTurn.untilMs) {
              sim.queuedTurn = null
            } else {
              const cx = Math.floor(clampNumber(sim.x, 0.01, stage.width - 0.01))
              const cy = Math.floor(clampNumber(sim.y, 0.01, stage.height - 0.01))

              if (
                !isEdgeBlocked(
                  stage,
                  { cx, cy },
                  { dir: sim.queuedTurn.dir, unlockedGate: sim.gateUnlocked },
                )
              ) {
                moveDx = sim.queuedTurn.dx
                moveDy = sim.queuedTurn.dy
                sim.queuedTurn = null
              }
            }
          }

          const effectiveMag = Math.hypot(moveDx, moveDy)

          if (effectiveMag > 0.08) {
            const norm = Math.min(1, effectiveMag)
            const speed =
              BASE_MOVE_SPEED * (isBoosted ? BOOST_MULTIPLIER : 1) * norm
            const stepX = (moveDx / effectiveMag) * speed * dtSec
            const stepY = (moveDy / effectiveMag) * speed * dtSec

            const moved = resolveAxisAndAssist(
              stage,
              { x: sim.x, y: sim.y },
              { dx: stepX, dy: stepY, unlockedGate: sim.gateUnlocked },
            )

            sim.x = moved.x
            sim.y = moved.y
            sim.moving = true
            sim.lastMoveTimeMs = now

            if (Math.abs(moveDx) > 0.12) {
              sim.facing = moveDx >= 0 ? 1 : -1
            }

            if (
              moved.lockedGateHit &&
              !sim.hasKey &&
              now - sim.lastGateHintMs >= 1300
            ) {
              sim.lastGateHintMs = now
              setGateHintActive(true)

              if (gateHintTimerRef.current !== null) {
                window.clearTimeout(gateHintTimerRef.current)
              }

              gateHintTimerRef.current = window.setTimeout(() => {
                gateHintTimerRef.current = null
                setGateHintActive(false)
              }, 1200)
            } else if (moved.bumped && now - sim.lastBumpMs >= WALL_BUMP_COOLDOWN_MS) {
              sim.lastBumpMs = now
              sim.wallBumps += 1
              sim.stumbleUntilMs = now + 160
              sim.shakeLeftSec = 0.08
              spawnBurst(
                sim.particles,
                {
                  x: sim.x,
                  y: sim.y,
                  color: "#22C55E",
                  speedScale: 0.024,
                },
                7,
              )
            }
          } else {
            sim.moving = false
          }

          const flushProgress = () => {
            sim.lastEmitMs = now
            sim.lastEmitMoving = sim.moving
            sim.nextProgressSeq += 1
            sim.sentHistory.push({
              seq: sim.nextProgressSeq,
              stageIndex: sim.stageIndex,
              x: sim.x,
              y: sim.y,
            })

            if (sim.sentHistory.length > MAX_SENT_HISTORY) {
              sim.sentHistory.shift()
            }

            sendActionRef.current(RELAY_ACTIONS.progress, {
              stageIndex: sim.stageIndex,
              x: sim.x,
              y: sim.y,
              facing: sim.facing,
              moving: sim.moving,
              wallBumps: sim.wallBumps,
              seq: sim.nextProgressSeq,
            })
          }

          // Check Golden Key pickup
          if (stage.keyCell !== null && !sim.hasKey && !sim.gateUnlocked) {
            const distKey = Math.hypot(
              sim.x - (stage.keyCell.x + 0.5),
              sim.y - (stage.keyCell.y + 0.5),
            )

            if (distKey <= KEY_PICKUP_RADIUS) {
              sim.hasKey = true
              setHudHasKey(true)
              flushProgress()
              sendActionRef.current(RELAY_ACTIONS.pickupKey, {
                stageIndex: stage.index,
              })
              spawnBurst(
                sim.particles,
                {
                  x: stage.keyCell.x + 0.5,
                  y: stage.keyCell.y + 0.5,
                  color: "#FDE047",
                  speedScale: 0.032,
                },
                14,
              )
            }
          }

          // Auto-unlock Shortcut Gate when carrying key near gate
          if (sim.hasKey && !sim.gateUnlocked && stage.gateEdge !== null) {
            const mid = getGateMidpoint(stage)

            if (mid !== null && Math.hypot(sim.x - mid.x, sim.y - mid.y) <= GATE_UNLOCK_RADIUS) {
              sim.gateUnlocked = true
              setHudGateUnlocked(true)
              flushProgress()
              sendActionRef.current(RELAY_ACTIONS.unlockGate, {
                stageIndex: stage.index,
              })
              spawnBurst(
                sim.particles,
                { x: mid.x, y: mid.y, color: "#34D399", speedScale: 0.032 },
                16,
              )
            }
          }

          // Check single-use Speed Pad pickups per stage
          for (let i = 0; i < stage.speedPads.length; i += 1) {
            const pad = stage.speedPads[i]

            if (sim.usedPads.has(i)) {
              continue
            }

            if (Math.hypot(sim.x - (pad.x + 0.5), sim.y - (pad.y + 0.5)) <= SPEED_PAD_RADIUS) {
              sim.usedPads.add(i)
              sim.boostUntilMs = now + BOOST_DURATION_MS
              flushProgress()
              sendActionRef.current(RELAY_ACTIONS.hitBoost, {
                stageIndex: stage.index,
                padIndex: i,
              })
              spawnBurst(
                sim.particles,
                {
                  x: pad.x + 0.5,
                  y: pad.y + 0.5,
                  color: "#22D3EE",
                  speedScale: 0.032,
                },
                12,
              )
            }
          }

          // Check Exit Arch stage clear
          const distExit = Math.hypot(
            sim.x - (stage.exit.x + 0.5),
            sim.y - (stage.exit.y + 0.5),
          )

          if (distExit <= EXIT_REACH_RADIUS && sim.pendingClear === null) {
            flushProgress()
            sendActionRef.current(RELAY_ACTIONS.stageClear, {
              stageIndex: stage.index,
            })
            sim.pendingClear = { fromStage: stage.index, sentAtMs: now }
            sim.transitionLeftSec = TRANSITION_FLASH_SEC

            const nextStage = activeInit?.stages[stage.index + 1]

            if (nextStage !== undefined) {
              resetSimToStage(sim, nextStage)
              sim.lastEmitMoving = sim.moving
              setHudStageIdx(nextStage.index)
              setHudHasKey(false)
              setHudGateUnlocked(false)
              setStageToast(nextStage.index + 1)

              if (stageToastTimerRef.current !== null) {
                window.clearTimeout(stageToastTimerRef.current)
              }

              stageToastTimerRef.current = window.setTimeout(() => {
                stageToastTimerRef.current = null
                setStageToast(null)
              }, 850)
            } else {
              sim.moving = false
              sim.lastEmitMoving = false
            }
          } else {
            // Only emit periodic progress packets while actually moving (stops idle 10 Hz spam!)
            const moveChanged = sim.moving !== sim.lastEmitMoving

            if (moveChanged || (sim.moving && now - sim.lastEmitMs >= PROGRESS_EMIT_MS)) {
              flushProgress()
            }
          }
        } else if (!isAutopilotMirror) {
          sim.moving = false
        }

        // Update particles stored in cell space with real elapsed time
        sim.particles = stepParticles(sim.particles, dtSec, 3.2)
      }

      if (wrap !== null && canvas !== null) {
        const cssW = Math.max(240, wrap.clientWidth)
        const cssH = Math.max(200, wrap.clientHeight)
        const dpr = clampDpr()
        const targetW = Math.round(cssW * dpr)
        const targetH = Math.round(cssH * dpr)

        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW
          canvas.height = targetH
        }

        const ctx = canvas.getContext("2d")

        if (ctx !== null) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

          // Cached diagonal sunlit lawn stripes matching HostView
          const lawnKey = `${cssW}x${cssH}x${dpr}`

          if (sim.lawnKey !== lawnKey || sim.lawnCanvas === null) {
            const lawn = document.createElement("canvas")

            lawn.width = Math.max(1, targetW)
            lawn.height = Math.max(1, targetH)
            const lCtx = lawn.getContext("2d")

            if (lCtx !== null) {
              lCtx.setTransform(dpr, 0, 0, dpr, 0, 0)
              drawLawnPattern(lCtx, { width: cssW, height: cssH, stripeWidth: 48 })
            }

            sim.lawnCanvas = lawn
            sim.lawnKey = lawnKey
          }

          ctx.drawImage(sim.lawnCanvas, 0, 0, cssW, cssH)

          if (sim.shakeLeftSec > 0) {
            const mag = (sim.shakeLeftSec / 0.08) * 3.2

            ctx.translate(
              (Math.random() - 0.5) * mag * 2,
              (Math.random() - 0.5) * mag * 2,
            )
          }

          if (stage !== undefined) {
            const padX =
              cssW < 500
                ? Math.max(12, cssW * 0.03)
                : Math.max(24, cssW * 0.06)
            const padTop = 64
            const padBot = 36
            const fitCellSize = Math.min(
              (cssW - padX * 2) / stage.width,
              (cssH - padTop - padBot) / stage.height,
            )
            const fitAvatarPx = fitCellSize * 0.9
            const useFullMap = fitAvatarPx >= MIN_READABLE_AVATAR_PX
            const cellSize = useFullMap
              ? fitCellSize
              : Math.max(fitCellSize, FOLLOW_TARGET_AVATAR_PX / 0.9)

            const backdropKey = `${stage.index}x${Math.round(cellSize)}x${dpr}`

            if (sim.backdropKey !== backdropKey || sim.backdropCanvas === null) {
              sim.backdropCanvas = buildStageBackdropCanvas(stage, cellSize, dpr)
              sim.backdropKey = backdropKey
            }

            let originX = (cssW - stage.width * cellSize) * 0.5
            let originY = padTop + (cssH - padTop - padBot - stage.height * cellSize) * 0.5
            let cullBounds: CullBounds | undefined = undefined

            if (!useFullMap) {
              const targetCamX = sim.x * cellSize
              const targetCamY = sim.y * cellSize

              if (!sim.camReady) {
                sim.camX = targetCamX
                sim.camY = targetCamY
                sim.camReady = true
              } else {
                const lerp = Math.min(1, dtSec * 8)

                sim.camX += (targetCamX - sim.camX) * lerp
                sim.camY += (targetCamY - sim.camY) * lerp
              }

              const mapW = stage.width * cellSize
              const mapH = stage.height * cellSize

              // Center each axis independently when the zoomed map fits along it (avoids min > max clamp)
              originX =
                mapW + 36 <= cssW
                  ? (cssW - mapW) * 0.5
                  : clampNumber(cssW * 0.5 - sim.camX, cssW - mapW - 18, 18)
              originY =
                mapH + padTop + 18 <= cssH
                  ? padTop + (cssH - padTop - 18 - mapH) * 0.5
                  : clampNumber(cssH * 0.5 - sim.camY, cssH - mapH - 18, padTop)

              cullBounds = {
                minX: -originX / cellSize - 1,
                maxX: (cssW - originX) / cellSize + 1,
                minY: -originY / cellSize - 1,
                maxY: (cssH - originY) / cellSize + 1,
              }
            }

            const cachePad = Math.ceil(cellSize * 0.45)

            ctx.drawImage(
              sim.backdropCanvas,
              originX - cachePad,
              originY - cachePad,
              stage.width * cellSize + cachePad * 2,
              stage.height * cellSize + cachePad * 2,
            )

            ctx.save()
            ctx.translate(originX, originY)
            drawStageDynamicItems({
              ctx,
              stage,
              cellSize,
              timeSec: elapsedSec,
              unlockedGate: sim.gateUnlocked,
              keyPicked: sim.hasKey || sim.gateUnlocked,
              hasKey: sim.hasKey,
              isFinalStage: stage.index === (activeInit?.stageCount ?? 1) - 1,
              usedPads: sim.usedPads,
              cullBounds,
            })

            // Draw clamped cell-space particles so bursts stay crisp on big tablets
            if (sim.particles.length > 0) {
              drawParticles(
                ctx,
                sim.particles.map((p) => ({
                  ...p,
                  x: p.x * cellSize,
                  y: p.y * cellSize,
                  size: Math.min(10, p.size * (cellSize / 40)),
                })),
              )
            }

            drawPlayerRunner({
              ctx,
              avatarId: me.avatar,
              accessoryId: me.accessory,
              username: me.username,
              x: sim.x * cellSize,
              y: sim.y * cellSize,
              size: Math.max(24, cellSize * 0.94),
              facing: sim.facing,
              moving: sim.moving,
              boosted: now < sim.boostUntilMs,
              stumble: now < sim.stumbleUntilMs,
              hasKey: sim.hasKey,
              timeSec: elapsedSec,
              colorIndex: sim.colorIndex,
              showLabel: false,
            })

            ctx.restore()
          }

          if (cheerConfettiRef.current.length > 0) {
            cheerConfettiRef.current = stepConfetti(
              cheerConfettiRef.current,
              dtSec,
              cssH,
            )

            for (const c of cheerConfettiRef.current) {
              ctx.save()
              ctx.translate(c.x, c.y)
              ctx.rotate(c.rot)
              ctx.fillStyle = c.color
              ctx.fillRect(-c.w * 0.5, -c.h * 0.5, c.w, c.h)
              ctx.restore()
            }
          }

          if (sim.transitionLeftSec > 0) {
            ctx.fillStyle = `rgba(254, 240, 138, ${((sim.transitionLeftSec / TRANSITION_FLASH_SEC) * 0.45).toFixed(2)})`
            ctx.fillRect(0, 0, cssW, cssH)
          }
        }
      }

      rafId = window.requestAnimationFrame(stepAndRender)
    }

    rafId = window.requestAnimationFrame(stepAndRender)

    return () => {
      window.cancelAnimationFrame(rafId)
    }
  }, [me.avatar, me.accessory, me.username, me.clientId])

  const standings = useMemo(
    () => (hudFrame ? sortStandings(hudFrame.players) : []),
    [hudFrame],
  )
  const myRank = useMemo(() => {
    if (hudRank !== null) {
      return hudRank
    }

    const idx = standings.findIndex((p) => p.clientId === me.clientId)

    return idx >= 0 ? idx + 1 : 1
  }, [hudRank, standings, me.clientId])

  const stageCount = init?.stageCount ?? 5
  const currentStage = init?.stages[hudStageIdx]
  const stageHasKey = currentStage?.keyCell !== null && currentStage?.keyCell !== undefined
  const displayTime = Math.ceil(
    timeLeft ?? hudFrame?.timeLeft ?? init?.roundDuration ?? 55,
  )
  const countdownVal =
    hudFrame?.phase === "countdown"
      ? Math.max(1, Math.ceil(hudFrame.phaseTimeLeft))
      : null
  const finalSprintActive = hudFrame?.finalSprintActive ?? false

  return (
    <div
      ref={containerRef}
      {...handlers}
      style={{ touchAction: "none", overscrollBehavior: "none" }}
      className="relative flex h-full min-h-0 w-full flex-1 touch-none overflow-hidden overscroll-none bg-[#7BE495] select-none"
    >
      <canvas ref={canvasRef} className="block h-full w-full" />

      {/* Hide top HUD pills behind Finished/Wrap overlays to eliminate double-blur clipping */}
      {!hudFinished && hudFrame?.phase !== "wrapping" && (
        <div className="pointer-events-none absolute inset-x-0 top-2.5 z-10 flex items-center justify-between gap-2 px-3">
          <div className="flex items-center gap-2 rounded-full border-2 border-slate-900 bg-slate-900/90 px-3 py-1 text-white">
            <span className="text-xs font-black tracking-wide text-amber-300 uppercase">
              Stage {Math.min(hudStageIdx + 1, stageCount)}/{stageCount}
            </span>
            <div className="flex items-center gap-1">
              {Array.from({ length: stageCount }).map((_, idx) => {
                const colorClass = getStageDotClass(
                  idx,
                  hudStageIdx,
                  hudFinished,
                )

                return (
                  <span
                    key={idx}
                    className={`size-2 rounded-full ${colorClass}`}
                  />
                )
              })}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {stageHasKey && (() => {
              const keyPill = getKeyPillMeta(hudGateUnlocked, hudHasKey)

              return (
                <div
                  className={`flex items-center gap-1.5 rounded-full border-2 border-slate-900 px-2.5 py-1 text-xs font-black ${keyPill.className}`}
                >
                  <img
                    src={SPRITE_PATHS.goldenKey}
                    alt=""
                    className={`size-4 object-contain ${hudHasKey || hudGateUnlocked ? "" : "opacity-75 brightness-125 grayscale"}`}
                  />
                  <span>{keyPill.label}</span>
                </div>
              )
            })()}

            <div className="rounded-full border-2 border-slate-900 bg-slate-900/90 px-3 py-1 text-xs font-black text-amber-300 tabular-nums">
              {formatOrdinalRank(myRank)}
            </div>

            <div
              className={`rounded-full border-2 border-slate-900 px-3 py-1 text-xs font-black tabular-nums ${getPlayerTimerClass(
                hudFrame?.phase,
                finalSprintActive,
              )}`}
            >
              {getTimerPillLabel({
                phase: hudFrame?.phase,
                finalSprintActive,
                finalSprintLeft: hudFrame?.finalSprintLeft,
                displayTime,
                short: true,
              })}
            </div>
          </div>
        </div>
      )}

      {countdownVal !== null && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
          <div className="flex flex-col items-center gap-2">
            <div className="flex size-24 items-center justify-center rounded-full border-4 border-slate-900 bg-amber-300 text-5xl font-black text-slate-900 shadow-xl">
              {countdownVal}
            </div>
            <span className="rounded-full bg-slate-900/85 px-4 py-1 text-xs font-extrabold tracking-wider text-white uppercase">
              Get Ready to Race!
            </span>
          </div>
        </div>
      )}

      {goBannerActive && countdownVal === null && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
          <div className="rounded-full border-4 border-slate-900 bg-emerald-400 px-10 py-3 text-5xl font-black tracking-wider text-slate-950 shadow-2xl">
            GO!
          </div>
        </div>
      )}

      {hudFinished && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[1.5px]">
          <div className="pointer-events-auto flex w-full max-w-sm flex-col items-center gap-3 rounded-3xl border-4 border-slate-900 bg-amber-50 p-5 text-center text-slate-900 shadow-2xl">
            <img
              src={SPRITE_PATHS.courtyardTrophy}
              alt=""
              className="size-16 object-contain"
            />
            <div>
              <p className="text-xs font-black tracking-widest text-emerald-700 uppercase">
                {hudFrame?.phase === "wrapping"
                  ? "Relay Complete!"
                  : `Finished! · ${hudFrame?.finishedCount ?? 1}/${hudFrame?.totalPlayers ?? 1} Done · ${displayTime}s`}
              </p>
              <p className="text-4xl font-black text-slate-900">
                {formatOrdinalRank(myRank)} Place
              </p>
              {hudFinishTime !== null && (
                <p className="mt-0.5 text-lg font-extrabold text-amber-700 tabular-nums">
                  {formatRaceTimeMs(hudFinishTime)}
                </p>
              )}
            </div>

            {standings.length > 0 && (
              <div className="w-full space-y-1 rounded-2xl bg-amber-100/90 p-3 text-left">
                <p className="text-[11px] font-black tracking-wider text-slate-600 uppercase">
                  Live Standings
                </p>
                {(() => {
                  const topRows = standings.slice(0, 4)
                  const hasMe = topRows.some((p) => p.clientId === me.clientId)
                  const myEntry = hasMe
                    ? undefined
                    : standings.find((p) => p.clientId === me.clientId)
                  const displayRows = myEntry ? [...topRows, myEntry] : topRows

                  return displayRows.map((p, idx) => {
                    const isMe = p.clientId === me.clientId

                    return (
                      <div
                        key={p.clientId}
                        className={`flex items-center justify-between rounded-lg px-2 py-0.5 text-xs font-extrabold ${
                          isMe ? "bg-amber-300/80 text-slate-950" : ""
                        }`}
                      >
                        <span className="truncate pr-2">
                          {p.finishRank ?? idx + 1}. {p.username}
                          {isMe ? " (You)" : ""}
                        </span>
                        <span className="shrink-0 text-emerald-700 tabular-nums">
                          {p.finishTimeMs !== null
                            ? formatRaceTimeMs(p.finishTimeMs)
                            : `${Math.round(p.progressPct)}%`}
                        </span>
                      </div>
                    )
                  })
                })()}
              </div>
            )}

            <button
              type="button"
              onPointerDown={(event) => event.stopPropagation()}
              onClick={() => {
                const wrap = containerRef.current
                const w = wrap?.clientWidth ?? 640
                const h = wrap?.clientHeight ?? 480

                cheerConfettiRef.current = spawnCelebrationConfetti({
                  width: w,
                  height: h,
                  count: 55,
                  immediateBand: true,
                })
              }}
              className="cursor-pointer rounded-full border-3 border-slate-900 bg-emerald-400 px-6 py-2 text-sm font-black tracking-wide text-slate-950 shadow-md transition hover:bg-emerald-300 active:scale-95"
            >
              Cheer Confetti!
            </button>
          </div>
        </div>
      )}

      {sprintToastActive && !hudFinished && hudFrame?.phase === "racing" && (
        <div className="pointer-events-none absolute inset-x-0 top-14 z-20 flex justify-center">
          <div className="animate-pulse rounded-full border-3 border-slate-900 bg-rose-500 px-6 py-1.5 text-base font-black tracking-wide text-white shadow-xl">
            FINAL SPRINT! {Math.ceil(hudFrame.finalSprintLeft ?? 12)}s LEFT!
          </div>
        </div>
      )}

      {stageToast !== null && !sprintToastActive && !hudFinished && hudFrame?.phase === "racing" && (
        <div className="pointer-events-none absolute inset-x-0 top-14 z-20 flex justify-center">
          <div className="rounded-full border-3 border-slate-900 bg-amber-300 px-6 py-1.5 text-lg font-black tracking-wide text-slate-900 shadow-xl">
            Stage {stageToast}!
          </div>
        </div>
      )}

      {gateHintActive && !sprintToastActive && stageToast === null && !hudFinished && hudFrame?.phase === "racing" && (
        <div className="pointer-events-none absolute inset-x-0 top-14 z-20 flex justify-center">
          <div className="flex items-center gap-2 rounded-full border-3 border-slate-900 bg-amber-200 px-5 py-1.5 text-sm font-black tracking-wide text-slate-950 shadow-xl">
            <img
              src={SPRITE_PATHS.goldenKey}
              alt=""
              className="size-5 object-contain"
            />
            <span>Need Golden Key!</span>
          </div>
        </div>
      )}

      {hudFrame?.phase === "wrapping" && !hudFinished && (() => {
        const myFrame = standings.find((p) => p.clientId === me.clientId)
        const pct = Math.round(myFrame?.progressPct ?? 0)

        return (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[2px]">
            <div className="flex flex-col items-center gap-2 rounded-3xl border-4 border-slate-900 bg-amber-50 px-8 py-6 text-center text-slate-900 shadow-2xl">
              <img
                src={SPRITE_PATHS.compassStar}
                alt=""
                className="size-16 object-contain"
              />
              <p className="text-3xl font-black">Time's Up!</p>
              <p className="text-base font-extrabold text-emerald-700">
                Relay Complete!
              </p>
              <p className="mt-1 rounded-full bg-amber-200/90 px-4 py-1 text-sm font-black text-slate-900 tabular-nums">
                {formatOrdinalRank(myRank)} Place · Stage {Math.min(hudStageIdx + 1, stageCount)}/{stageCount} · {pct}% Complete
              </p>
            </div>
          </div>
        )
      })()}

      {!hudFinished && hudFrame?.phase !== "wrapping" && (
        <VirtualThumbstickOverlay
          visual={visual}
          hasMoved={hasMoved}
          hint="Drag anywhere to move"
        />
      )}
    </div>
  )
}

export const microMazeRelayClientPlugin: MinigameClientPlugin = {
  manifest: microMazeRelayManifest,
  HostView,
  PlayerView,
}

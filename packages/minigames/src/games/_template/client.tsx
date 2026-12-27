import { useEffect, useState } from "react"
import type {
  MinigameClientPlugin,
  MinigameHostViewProps,
  MinigamePlayerViewProps,
  MinigamePracticeHostViewProps,
} from "../../sdk/client-types"
import { templateManifest } from "./manifest"

interface TemplateSnapshot {
  roundNumber: number
  timeLeft: number
  totalTapsByClient: Record<string, number>
  roundTapsByClient: Record<string, number>
  teamByClient: Record<string, string>
  teamTaps: Record<string, number>
  practiceAnswers: number
  practiceCorrect: number
  isPractice: boolean
}

const TEAM_AMBER = "Team Amber"
const TEAM_TEAL = "Team Teal"

const isTemplateSnapshot = (payload: unknown): payload is TemplateSnapshot =>
  typeof payload === "object" &&
  payload !== null &&
  "teamTaps" in payload &&
  "totalTapsByClient" in payload &&
  "roundTapsByClient" in payload

const useTemplateSnapshot = (
  onEvent: MinigameHostViewProps["onEvent"],
): TemplateSnapshot | null => {
  const [snapshot, setSnapshot] = useState<TemplateSnapshot | null>(null)

  useEffect(() => {
    const offState = onEvent("state", (payload) => {
      if (isTemplateSnapshot(payload)) {
        setSnapshot(payload)
      }
    })

    return () => {
      offState()
    }
  }, [onEvent])

  return snapshot
}

const HostView = ({
  players,
  roundNumber,
  timeLeft,
  onEvent,
}: MinigameHostViewProps) => {
  const snapshot = useTemplateSnapshot(onEvent)
  const amberTaps = snapshot?.teamTaps[TEAM_AMBER] ?? 0
  const tealTaps = snapshot?.teamTaps[TEAM_TEAL] ?? 0
  const maxTaps = Math.max(1, amberTaps, tealTaps)
  const displayTime = timeLeft ?? snapshot?.timeLeft ?? 0

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 rounded-2xl border border-white/10 bg-slate-900/90 p-6 text-white shadow-xl">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-xs font-semibold tracking-wider text-amber-300 uppercase">
            Round {roundNumber}
          </p>
          <h2 className="text-3xl font-bold">
            {templateManifest.icon} {templateManifest.name}
          </h2>
        </div>
        <div className="rounded-xl bg-white/10 px-4 py-2 text-2xl font-bold tabular-nums">
          {Math.ceil(displayTime)}s
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 p-4">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-amber-300">{TEAM_AMBER}</span>
            <span className="text-2xl font-bold tabular-nums">{amberTaps}</span>
          </div>
          <div className="mt-3 h-3 overflow-hidden rounded-full bg-black/30">
            <div
              className="h-full rounded-full bg-amber-400 transition-all duration-100"
              style={{ width: `${(amberTaps / maxTaps) * 100}%` }}
            />
          </div>
        </div>

        <div className="rounded-xl border border-teal-400/30 bg-teal-500/10 p-4">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-teal-300">{TEAM_TEAL}</span>
            <span className="text-2xl font-bold tabular-nums">{tealTaps}</span>
          </div>
          <div className="mt-3 h-3 overflow-hidden rounded-full bg-black/30">
            <div
              className="h-full rounded-full bg-teal-400 transition-all duration-100"
              style={{ width: `${(tealTaps / maxTaps) * 100}%` }}
            />
          </div>
        </div>
      </div>

      <div className="grid gap-2 sm:grid-cols-2 md:grid-cols-3">
        {players.map((player) => {
          const teamId =
            snapshot?.teamByClient[player.clientId] ?? player.teamId
          const total = snapshot?.totalTapsByClient[player.clientId] ?? 0
          const round = snapshot?.roundTapsByClient[player.clientId] ?? 0

          return (
            <div
              key={player.clientId}
              className="flex items-center justify-between rounded-lg bg-white/5 px-3 py-2 text-sm"
            >
              <div className="min-w-0">
                <p className="truncate font-medium">{player.username}</p>
                <p className="text-xs text-white/60">
                  {teamId ?? "Unassigned"}
                </p>
              </div>
              <div className="text-right tabular-nums">
                <p className="font-bold">{total}</p>
                <p className="text-xs text-white/60">+{round} rnd</p>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

const PlayerView = ({
  me,
  roundNumber,
  timeLeft,
  sendAction,
  onEvent,
}: MinigamePlayerViewProps) => {
  const snapshot = useTemplateSnapshot(onEvent)
  const myTeam = snapshot?.teamByClient[me.clientId] ?? me.teamId ?? TEAM_AMBER
  const myRoundTaps = snapshot?.roundTapsByClient[me.clientId] ?? 0
  const myTotalTaps = snapshot?.totalTapsByClient[me.clientId] ?? 0
  const displayTime = timeLeft ?? snapshot?.timeLeft ?? 0
  const isAmber = myTeam === TEAM_AMBER
  const surfaceClass = isAmber
    ? "bg-amber-950 active:bg-amber-900"
    : "bg-teal-950 active:bg-teal-900"
  const badgeClass = isAmber ? "text-amber-300" : "text-teal-300"

  const handleTap = () => {
    sendAction("tap", { amount: 1 })
  }

  return (
    <div
      role="button"
      tabIndex={0}
      onPointerDown={handleTap}
      onKeyDown={(event) => {
        if (event.repeat) {
          return
        }

        if (event.code === "Space" || event.key === "Enter") {
          event.preventDefault()
          handleTap()
        }
      }}
      style={{
        touchAction: "none",
        overscrollBehavior: "none",
        WebkitUserSelect: "none",
        WebkitTouchCallout: "none",
      }}
      className={`flex h-full min-h-0 w-full flex-1 cursor-pointer touch-none flex-col items-center justify-between overflow-hidden overscroll-none p-6 text-center text-white transition-colors select-none ${surfaceClass}`}
    >
      <div className="pointer-events-none flex w-full items-center justify-between text-sm font-semibold text-white/75">
        <span>Round {roundNumber}</span>
        <span className="tabular-nums">{Math.ceil(displayTime)}s</span>
      </div>

      <div className="pointer-events-none space-y-3">
        <p className={`text-xs font-bold tracking-wider uppercase ${badgeClass}`}>
          {myTeam}
        </p>
        <h2 className="text-3xl font-extrabold">{me.username}</h2>
        <p className={`text-4xl font-black tracking-wide uppercase ${badgeClass}`}>
          Tap anywhere!
        </p>
      </div>

      <div className="pointer-events-none grid w-full max-w-md grid-cols-2 gap-3 text-center">
        <div className="rounded-xl bg-white/10 p-3">
          <p className="text-xs text-white/70">This Round</p>
          <p className="text-2xl font-bold tabular-nums">{myRoundTaps}</p>
        </div>
        <div className="rounded-xl bg-white/10 p-3">
          <p className="text-xs text-white/70">Total</p>
          <p className="text-2xl font-bold tabular-nums">{myTotalTaps}</p>
        </div>
      </div>
    </div>
  )
}

const PracticeHostView = ({
  players,
  onEvent,
}: MinigamePracticeHostViewProps) => {
  const snapshot = useTemplateSnapshot(onEvent)
  const practiceAnswers = snapshot?.practiceAnswers ?? 0
  const practiceCorrect = snapshot?.practiceCorrect ?? 0
  const amberTaps = snapshot?.teamTaps[TEAM_AMBER] ?? 0
  const tealTaps = snapshot?.teamTaps[TEAM_TEAL] ?? 0

  return (
    <div className="flex w-full flex-col gap-4 rounded-2xl border border-white/10 bg-slate-900/90 p-5 text-white shadow-lg">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-bold">
          {templateManifest.icon} {templateManifest.name} — Practice Counter
        </h3>
        <span className="rounded-full bg-white/10 px-3 py-1 text-xs font-semibold">
          {players.length} players
        </span>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl bg-white/5 p-3">
          <p className="text-xs text-white/60">Answers</p>
          <p className="text-2xl font-bold tabular-nums">{practiceAnswers}</p>
        </div>
        <div className="rounded-xl bg-white/5 p-3">
          <p className="text-xs text-white/60">Correct</p>
          <p className="text-2xl font-bold text-emerald-300 tabular-nums">
            {practiceCorrect}
          </p>
        </div>
        <div className="rounded-xl bg-amber-500/15 p-3">
          <p className="text-xs text-amber-200">{TEAM_AMBER}</p>
          <p className="text-2xl font-bold tabular-nums">{amberTaps}</p>
        </div>
        <div className="rounded-xl bg-teal-500/15 p-3">
          <p className="text-xs text-teal-200">{TEAM_TEAL}</p>
          <p className="text-2xl font-bold tabular-nums">{tealTaps}</p>
        </div>
      </div>
    </div>
  )
}

export const templateClientPlugin: MinigameClientPlugin = {
  manifest: templateManifest,
  HostView,
  PlayerView,
  PracticeHostView,
}

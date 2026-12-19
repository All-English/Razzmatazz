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
  const accentClass = isAmber
    ? "bg-amber-500 hover:bg-amber-400 active:bg-amber-600 text-slate-950"
    : "bg-teal-500 hover:bg-teal-400 active:bg-teal-600 text-slate-950"

  return (
    <div className="mx-auto flex w-full max-w-md flex-col items-center gap-5 rounded-2xl border border-white/10 bg-slate-900/90 p-6 text-center text-white shadow-xl">
      <div className="flex w-full items-center justify-between text-sm text-white/70">
        <span>Round {roundNumber}</span>
        <span className="font-semibold tabular-nums">
          {Math.ceil(displayTime)}s
        </span>
      </div>

      <div>
        <p className="text-xs tracking-wider text-white/60 uppercase">
          {myTeam}
        </p>
        <h2 className="mt-1 text-2xl font-bold">{me.username}</h2>
      </div>

      <button
        type="button"
        onClick={() => sendAction("tap", { amount: 1 })}
        className={`h-44 w-44 cursor-pointer rounded-full text-2xl font-extrabold shadow-lg transition-transform active:scale-95 ${accentClass}`}
      >
        TAP!
      </button>

      <div className="grid w-full grid-cols-2 gap-3 text-center">
        <div className="rounded-xl bg-white/5 p-3">
          <p className="text-xs text-white/60">This Round</p>
          <p className="text-2xl font-bold tabular-nums">{myRoundTaps}</p>
        </div>
        <div className="rounded-xl bg-white/5 p-3">
          <p className="text-xs text-white/60">Total</p>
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

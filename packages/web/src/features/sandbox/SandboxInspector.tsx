import type { MinigamePlayer } from "@razzia/common/types/game"
import type { SandboxEventLogEntry } from "@razzia/common/types/game/socket"
import clsx from "clsx"
import {
  Activity,
  Bot,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Eraser,
  Filter,
  Pause,
  Play,
  Search,
  Smartphone,
  Trash2,
  Users,
  X,
} from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { getTeamBadgeClass } from "./teamBadge"

interface SandboxInspectorProps {
  sandboxId?: string | null
  eventLog: SandboxEventLogEntry[]
  players: MinigamePlayer[]
  bots: MinigamePlayer[]
  onRemoveBot: (_botId: string) => void
}

interface CapturedEventEntry {
  seq: number
  entry: SandboxEventLogEntry
  serializedPayload: string
}

type InspectorTab = "events" | "players"
type DirectionFilter = "all" | "s2c" | "c2s"

const MAX_CAPTURED_ENTRIES = 250
const HIGH_FREQUENCY_EVENTS = new Set(["state", "frame", "tick"])

const formatTimestamp = (ts: number): string => {
  const date = new Date(ts)
  const hh = String(date.getHours()).padStart(2, "0")
  const mm = String(date.getMinutes()).padStart(2, "0")
  const ss = String(date.getSeconds()).padStart(2, "0")
  const ms = String(date.getMilliseconds()).padStart(3, "0")

  return `${hh}:${mm}:${ss}.${ms}`
}

const serializePayload = (payload: unknown): string => {
  if (payload === undefined) {
    return ""
  }

  try {
    return JSON.stringify(payload)
  } catch {
    return "[unserializable]"
  }
}

const formatPrettyPayload = (payload: unknown): string => {
  if (payload === undefined) {
    return "undefined"
  }

  try {
    return JSON.stringify(payload, null, 2)
  } catch {
    return "[unserializable]"
  }
}

const truncatePayload = (serialized: string): string =>
  serialized.length > 220 ? `${serialized.slice(0, 220)}…` : serialized

export const isHighFrequencyEvent = (eventName: string): boolean => {
  const baseName = eventName.split(" -> ")[0].trim().toLowerCase()

  return HIGH_FREQUENCY_EVENTS.has(baseName)
}

export interface SnapshotItem {
  ts: number
  dir: SandboxEventLogEntry["dir"]
  event: string
  serialized: string
}

const isSameSnapshotItem = (a: SnapshotItem, b: SnapshotItem): boolean =>
  a.ts === b.ts &&
  a.dir === b.dir &&
  a.event === b.event &&
  a.serialized === b.serialized

export const findSnapshotOverlap = (
  prev: SnapshotItem[],
  next: SnapshotItem[],
): number => {
  const maxOverlap = Math.min(prev.length, next.length)

  for (let overlap = maxOverlap; overlap > 0; overlap -= 1) {
    const startOffset = prev.length - overlap
    let matches = true

    for (let i = 0; i < overlap; i += 1) {
      if (!isSameSnapshotItem(prev[startOffset + i], next[i])) {
        matches = false

        break
      }
    }

    if (matches) {
      return overlap
    }
  }

  return 0
}

export const SandboxInspector = ({
  sandboxId,
  eventLog,
  players,
  bots,
  onRemoveBot,
}: SandboxInspectorProps) => {
  const { t } = useTranslation(["manager"])
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<InspectorTab>("events")
  const [dirFilter, setDirFilter] = useState<DirectionFilter>("all")
  const [paused, setPaused] = useState(false)
  const [hideTicks, setHideTicks] = useState(false)
  const [searchQuery, setSearchQuery] = useState("")
  const [capturedEntries, setCapturedEntries] = useState<CapturedEventEntry[]>(
    [],
  )
  const [clearedBeforeSeq, setClearedBeforeSeq] = useState(0)
  const [expandedSeqs, setExpandedSeqs] = useState<Set<number>>(() => new Set())

  const nextSeqRef = useRef(0)
  const prevSnapshotRef = useRef<SnapshotItem[]>([])
  const lastSandboxIdRef = useRef<string | null | undefined>(sandboxId)

  useEffect(() => {
    if (lastSandboxIdRef.current !== sandboxId) {
      lastSandboxIdRef.current = sandboxId
      prevSnapshotRef.current = []
      setCapturedEntries([])
      setClearedBeforeSeq(nextSeqRef.current)
      setExpandedSeqs(new Set())
    }
  }, [sandboxId])

  useEffect(() => {
    if (paused || !open) {
      return
    }

    if (eventLog.length === 0) {
      if (prevSnapshotRef.current.length > 0) {
        prevSnapshotRef.current = []
        setCapturedEntries([])
        setClearedBeforeSeq(nextSeqRef.current)
        setExpandedSeqs(new Set())
      }

      return
    }

    const nextSnapshot: SnapshotItem[] = eventLog.map((entry) => ({
      ts: entry.ts,
      dir: entry.dir,
      event: entry.event,
      serialized: serializePayload(entry.payload),
    }))

    const overlap = findSnapshotOverlap(prevSnapshotRef.current, nextSnapshot)
    const addedCount = nextSnapshot.length - overlap

    prevSnapshotRef.current = nextSnapshot

    if (addedCount <= 0) {
      return
    }

    const appended: CapturedEventEntry[] = []

    for (let i = overlap; i < eventLog.length; i += 1) {
      nextSeqRef.current += 1
      appended.push({
        seq: nextSeqRef.current,
        entry: eventLog[i],
        serializedPayload: nextSnapshot[i].serialized,
      })
    }

    setCapturedEntries((prev) => {
      const merged = [...prev, ...appended]

      if (merged.length > MAX_CAPTURED_ENTRIES) {
        return merged.slice(merged.length - MAX_CAPTURED_ENTRIES)
      }

      return merged
    })
  }, [eventLog, paused, open])

  const visibleEntries = useMemo(
    () =>
      open ? capturedEntries.filter((item) => item.seq > clearedBeforeSeq) : [],
    [capturedEntries, clearedBeforeSeq, open],
  )

  const normalizedSearch = searchQuery.trim().toLowerCase()

  const filteredEvents = useMemo(
    () =>
      open
        ? [...visibleEntries].reverse().filter((item) => {
            if (dirFilter !== "all" && item.entry.dir !== dirFilter) {
              return false
            }

            if (hideTicks && isHighFrequencyEvent(item.entry.event)) {
              return false
            }

            if (normalizedSearch.length > 0) {
              const matchesEvent = item.entry.event
                .toLowerCase()
                .includes(normalizedSearch)
              const matchesPayload = item.serializedPayload
                .toLowerCase()
                .includes(normalizedSearch)

              return matchesEvent || matchesPayload
            }

            return true
          })
        : [],
    [open, visibleEntries, dirFilter, hideTicks, normalizedSearch],
  )

  const handleClearLog = () => {
    setClearedBeforeSeq(nextSeqRef.current)
    setExpandedSeqs(new Set())
  }

  const toggleExpanded = (seq: number) => {
    setExpandedSeqs((prev) => {
      const next = new Set(prev)

      if (next.has(seq)) {
        next.delete(seq)
      } else {
        next.add(seq)
      }

      return next
    })
  }

  const botIds = new Set(bots.map((bot) => bot.id))
  const botClientIds = new Set(bots.map((bot) => bot.clientId))

  return (
    <section className="shrink-0 border-t border-white/10 bg-zinc-950/95">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="flex w-full items-center justify-between px-4 py-2.5 text-left transition-colors hover:bg-white/[0.04]"
      >
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold tracking-wider text-zinc-200 uppercase">
            <Activity className="text-primary size-3.5" />
            {t(
              "manager:sandbox.inspectorTitle",
              "Live Event & State Inspector",
            )}
          </span>
          <span className="rounded-md bg-white/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-zinc-300 tabular-nums">
            {open ? visibleEntries.length : eventLog.length}{" "}
            {t("manager:sandbox.eventsCount", "events")}
          </span>
          {paused && (
            <span className="rounded-md border border-amber-400/35 bg-amber-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-200 uppercase">
              {t("manager:sandbox.inspectorPaused", "Paused")}
            </span>
          )}
          <span className="rounded-md bg-white/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-zinc-300 tabular-nums">
            {players.length} {t("manager:sandbox.playersCount", "players")}
          </span>
        </div>
        {open ? (
          <ChevronDown className="size-4 text-zinc-400" />
        ) : (
          <ChevronUp className="size-4 text-zinc-400" />
        )}
      </button>

      {open && (
        <div className="flex h-64 flex-col border-t border-white/10">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-2">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setTab("events")}
                className={clsx(
                  "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors",
                  tab === "events"
                    ? "bg-white/15 text-white"
                    : "text-zinc-400 hover:bg-white/5 hover:text-white",
                )}
              >
                <Activity className="size-3.5" />
                {t("manager:sandbox.inspectorEventsTab", "Event Log")}
              </button>
              <button
                type="button"
                onClick={() => setTab("players")}
                className={clsx(
                  "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors",
                  tab === "players"
                    ? "bg-white/15 text-white"
                    : "text-zinc-400 hover:bg-white/5 hover:text-white",
                )}
              >
                <Users className="size-3.5" />
                {t("manager:sandbox.inspectorPlayersTab", "Players & Bots")} (
                {players.length})
              </button>
            </div>

            {tab === "events" && (
              <div className="flex flex-wrap items-center gap-1.5">
                <div className="relative flex items-center">
                  <Search className="pointer-events-none absolute left-2 size-3 text-zinc-500" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={t(
                      "manager:sandbox.inspectorSearchPlaceholder",
                      "Filter event or payload…",
                    )}
                    aria-label={t(
                      "manager:sandbox.inspectorSearchPlaceholder",
                      "Filter event or payload…",
                    )}
                    className="w-44 rounded-lg border border-white/10 bg-black/40 py-1 pr-6 pl-7 text-[11px] text-zinc-100 placeholder:text-zinc-500 focus:border-white/30 focus:outline-none sm:w-52"
                  />
                  {searchQuery.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery("")}
                      className="absolute right-1.5 rounded p-0.5 text-zinc-400 hover:text-white"
                      aria-label={t(
                        "manager:sandbox.inspectorClearSearch",
                        "Clear filter",
                      )}
                    >
                      <X className="size-3" />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  aria-pressed={hideTicks}
                  onClick={() => setHideTicks((prev) => !prev)}
                  className={clsx(
                    "inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition-colors",
                    hideTicks
                      ? "border-violet-400/40 bg-violet-500/20 text-violet-100"
                      : "border-white/10 bg-black/40 text-zinc-400 hover:text-white",
                  )}
                  title={t(
                    "manager:sandbox.inspectorHideTicksHint",
                    "Hide high-frequency state, frame, and tick events",
                  )}
                >
                  <Filter className="size-3" />
                  {t("manager:sandbox.inspectorHideTicks", "Hide Ticks")}
                </button>

                <button
                  type="button"
                  aria-pressed={paused}
                  onClick={() => setPaused((prev) => !prev)}
                  className={clsx(
                    "inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition-colors",
                    paused
                      ? "border-amber-400/40 bg-amber-500/20 text-amber-100"
                      : "border-white/10 bg-black/40 text-zinc-300 hover:text-white",
                  )}
                >
                  {paused ? (
                    <Play className="size-3 fill-current" />
                  ) : (
                    <Pause className="size-3" />
                  )}
                  {paused
                    ? t("manager:sandbox.inspectorResume", "Resume")
                    : t("manager:sandbox.inspectorPause", "Pause")}
                </button>

                <button
                  type="button"
                  disabled={visibleEntries.length === 0}
                  onClick={handleClearLog}
                  className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-black/40 px-2 py-1 text-[11px] font-semibold text-zinc-300 transition-colors hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Eraser className="size-3" />
                  {t("manager:sandbox.inspectorClear", "Clear")}
                </button>

                <div className="flex items-center gap-1 rounded-lg border border-white/10 bg-black/40 p-0.5 text-[11px]">
                  {(["all", "s2c", "c2s"] as const).map((filter) => (
                    <button
                      key={filter}
                      type="button"
                      onClick={() => setDirFilter(filter)}
                      className={clsx(
                        "rounded-md px-2 py-0.5 font-semibold uppercase transition-colors",
                        dirFilter === filter
                          ? "bg-white/15 text-white"
                          : "text-zinc-400 hover:text-white",
                      )}
                    >
                      {filter === "all" &&
                        t("manager:sandbox.filterAll", "All")}
                      {filter === "s2c" && "S→C"}
                      {filter === "c2s" && "C→S"}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-2 font-mono text-xs">
            {tab === "events" && filteredEvents.length === 0 && (
              <p className="py-8 text-center font-sans text-xs text-zinc-500">
                {visibleEntries.length > 0
                  ? t(
                      "manager:sandbox.noMatchingEvents",
                      "No events match the current filters.",
                    )
                  : t(
                      "manager:sandbox.noEvents",
                      "No events logged yet. Start a round or send an action.",
                    )}
              </p>
            )}

            {tab === "events" && filteredEvents.length > 0 && (
              <div className="space-y-1">
                {filteredEvents.map((item) => {
                  const isExpanded = expandedSeqs.has(item.seq)

                  return (
                    <div
                      key={item.seq}
                      className="rounded-lg border border-white/5 bg-white/[0.02] transition-colors hover:border-white/10"
                    >
                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        onClick={() => toggleExpanded(item.seq)}
                        className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left"
                      >
                        {isExpanded ? (
                          <ChevronDown className="size-3 shrink-0 text-zinc-500" />
                        ) : (
                          <ChevronRight className="size-3 shrink-0 text-zinc-500" />
                        )}
                        <span className="shrink-0 text-[10px] text-zinc-500 tabular-nums">
                          {formatTimestamp(item.entry.ts)}
                        </span>
                        <span
                          className={clsx(
                            "shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase",
                            item.entry.dir === "s2c"
                              ? "bg-emerald-500/20 text-emerald-300"
                              : "bg-sky-500/20 text-sky-300",
                          )}
                        >
                          {item.entry.dir === "s2c" ? "S→C" : "C→S"}
                        </span>
                        <span className="shrink-0 font-semibold text-amber-200">
                          {item.entry.event}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-[11px] text-zinc-400">
                          {truncatePayload(item.serializedPayload)}
                        </span>
                      </button>

                      {isExpanded && (
                        <div className="border-t border-white/5 px-2.5 pt-1.5 pb-2">
                          <pre className="max-h-56 overflow-auto rounded-md border border-white/10 bg-black/50 p-2.5 text-[11px] leading-relaxed break-all whitespace-pre-wrap text-zinc-200 select-text">
                            {formatPrettyPayload(item.entry.payload)}
                          </pre>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}

            {tab === "players" && players.length === 0 && (
              <p className="py-8 text-center font-sans text-xs text-zinc-500">
                {t(
                  "manager:sandbox.noPlayers",
                  "No bots or live players connected yet.",
                )}
              </p>
            )}

            {tab === "players" && players.length > 0 && (
              <div className="grid gap-2 font-sans sm:grid-cols-2 lg:grid-cols-3">
                {players.map((player) => {
                  const isBot =
                    botIds.has(player.id) || botClientIds.has(player.clientId)

                  return (
                    <div
                      key={player.clientId}
                      className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          className={clsx(
                            "size-2 shrink-0 rounded-full",
                            player.connected ? "bg-emerald-400" : "bg-rose-400",
                          )}
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <p className="truncate text-xs font-bold text-white">
                              {player.username}
                            </p>
                            <span
                              className={clsx(
                                "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold",
                                isBot
                                  ? "bg-sky-500/20 text-sky-200"
                                  : "bg-emerald-500/20 text-emerald-200",
                              )}
                            >
                              {isBot ? (
                                <Bot className="size-2.5" />
                              ) : (
                                <Smartphone className="size-2.5" />
                              )}
                              {isBot
                                ? t("manager:sandbox.botTag", "Bot")
                                : t("manager:sandbox.liveTag", "Live")}
                            </span>
                          </div>
                          <p className="truncate font-mono text-[10px] text-zinc-500">
                            {player.clientId}
                          </p>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {player.teamId && (
                          <span
                            className={clsx(
                              "rounded-md border px-1.5 py-0.5 text-[10px] font-bold",
                              getTeamBadgeClass(player.teamId),
                            )}
                          >
                            {player.teamId}
                          </span>
                        )}
                        {isBot && (
                          <button
                            type="button"
                            onClick={() => onRemoveBot(player.id)}
                            className="rounded-lg p-1 text-zinc-400 transition-colors hover:bg-rose-500/20 hover:text-rose-300"
                            title={t("manager:sandbox.removeBot", "Remove bot")}
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  )
}

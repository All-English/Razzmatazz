import type { MinigamePlayer } from "@razzia/common/types/game"
import type { SandboxEventLogEntry } from "@razzia/common/types/game/socket"
import clsx from "clsx"
import {
  Activity,
  Bot,
  ChevronDown,
  ChevronUp,
  Smartphone,
  Trash2,
  Users,
} from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { getTeamBadgeClass } from "./teamBadge"

interface SandboxInspectorProps {
  eventLog: SandboxEventLogEntry[]
  players: MinigamePlayer[]
  bots: MinigamePlayer[]
  onRemoveBot: (_botId: string) => void
}

type InspectorTab = "events" | "players"
type DirectionFilter = "all" | "s2c" | "c2s"

const formatTimestamp = (ts: number): string => {
  const date = new Date(ts)
  const hh = String(date.getHours()).padStart(2, "0")
  const mm = String(date.getMinutes()).padStart(2, "0")
  const ss = String(date.getSeconds()).padStart(2, "0")
  const ms = String(date.getMilliseconds()).padStart(3, "0")

  return `${hh}:${mm}:${ss}.${ms}`
}

const formatPayload = (payload: unknown): string => {
  if (payload === undefined) {
    return ""
  }

  try {
    const serialized = JSON.stringify(payload)

    return serialized.length > 220 ? `${serialized.slice(0, 220)}…` : serialized
  } catch {
    return "[unserializable]"
  }
}

export const SandboxInspector = ({
  eventLog,
  players,
  bots,
  onRemoveBot,
}: SandboxInspectorProps) => {
  const { t } = useTranslation(["manager"])
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<InspectorTab>("events")
  const [dirFilter, setDirFilter] = useState<DirectionFilter>("all")

  const botIds = new Set(bots.map((bot) => bot.id))
  const botClientIds = new Set(bots.map((bot) => bot.clientId))
  const filteredEvents = [...eventLog]
    .reverse()
    .filter((entry) => dirFilter === "all" || entry.dir === dirFilter)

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
            {eventLog.length} {t("manager:sandbox.eventsCount", "events")}
          </span>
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
                    {filter === "all" && t("manager:sandbox.filterAll", "All")}
                    {filter === "s2c" && "S→C"}
                    {filter === "c2s" && "C→S"}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-2 font-mono text-xs">
            {tab === "events" && filteredEvents.length === 0 && (
              <p className="py-8 text-center font-sans text-xs text-zinc-500">
                {t(
                  "manager:sandbox.noEvents",
                  "No events logged yet. Start a round or send an action.",
                )}
              </p>
            )}

            {tab === "events" && filteredEvents.length > 0 && (
              <div className="space-y-1">
                {filteredEvents.map((entry, index) => (
                  <div
                    key={`${entry.ts}-${entry.event}-${index}`}
                    className="flex items-start gap-2 rounded-lg border border-white/5 bg-white/[0.02] px-2.5 py-1.5"
                  >
                    <span className="shrink-0 text-[10px] text-zinc-500 tabular-nums">
                      {formatTimestamp(entry.ts)}
                    </span>
                    <span
                      className={clsx(
                        "shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase",
                        entry.dir === "s2c"
                          ? "bg-emerald-500/20 text-emerald-300"
                          : "bg-sky-500/20 text-sky-300",
                      )}
                    >
                      {entry.dir === "s2c" ? "S→C" : "C→S"}
                    </span>
                    <span className="shrink-0 font-semibold text-amber-200">
                      {entry.event}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[11px] text-zinc-400">
                      {formatPayload(entry.payload)}
                    </span>
                  </div>
                ))}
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

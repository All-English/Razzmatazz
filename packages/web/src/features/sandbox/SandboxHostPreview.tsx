import type { MinigameManifest } from "@razzia/common/types/game"
import type { SandboxState } from "@razzia/common/types/game/socket"
import type {
  MinigameClientPlugin,
  MinigameEventHandler,
} from "@razzia/minigames/sdk/client-types"
import AwardBadgeIcon from "@razzia/web/components/AwardBadgeIcon"
import AwardCeremony from "@razzia/web/features/game/components/states/AwardCeremony"
import clsx from "clsx"
import {
  Expand,
  Maximize2,
  Minimize2,
  Monitor,
  Play,
  Shrink,
  Trophy,
} from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { SandboxErrorBoundary } from "./SandboxErrorBoundary"
import { PROJECTOR_VIEWPORT, ScaledViewportFrame } from "./ScaledViewportFrame"
import { getTeamBadgeClass } from "./teamBadge"

interface SandboxHostPreviewProps {
  manifest: MinigameManifest | null
  plugin: MinigameClientPlugin | undefined
  state: SandboxState | null
  mode: "versus" | "practice"
  focused?: boolean
  onToggleFocus?: () => void
  onEvent: (_event: string, _handler: MinigameEventHandler) => () => void
  onHostAction: (_type: string, _payload?: unknown) => void
  onStartRound: () => void
  onPreviewAwards: () => void
  onAwardsComplete: () => void
  className?: string
}

export const SandboxHostPreview = ({
  manifest,
  plugin,
  state,
  mode,
  focused = false,
  onToggleFocus,
  onEvent,
  onHostAction,
  onStartRound,
  onPreviewAwards,
  onAwardsComplete,
  className,
}: SandboxHostPreviewProps) => {
  const { t } = useTranslation(["manager"])
  const [liveScale, setLiveScale] = useState(0)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const stageRef = useRef<HTMLDivElement>(null)

  const canFullscreen = document.fullscreenEnabled

  useEffect(() => {
    if (typeof document === "undefined") {
      return undefined
    }

    const handleFullscreenChange = () => {
      setIsFullscreen(
        stageRef.current !== null &&
          document.fullscreenElement === stageRef.current,
      )
    }

    document.addEventListener("fullscreenchange", handleFullscreenChange)

    return () => {
      document.removeEventListener("fullscreenchange", handleFullscreenChange)
    }
  }, [])

  const handleToggleFullscreen = useCallback(() => {
    const el = stageRef.current

    if (!el || typeof document === "undefined") {
      return
    }

    if (document.fullscreenElement === el) {
      void document.exitFullscreen()
    } else {
      void el.requestFullscreen()
    }
  }, [])

  const handleScaleChange = useCallback((scale: number) => {
    setLiveScale(scale)
  }, [])

  const scalePercent = liveScale > 0 ? Math.round(liveScale * 100) : null

  const phase = state?.phase ?? "idle"
  const players = state?.players ?? []
  const bots = state?.bots ?? []
  const botCount = bots.length
  const liveCount = Math.max(0, players.length - botCount)
  const resetKey = `${manifest?.id ?? "none"}-${mode}-${state?.roundNumber ?? 0}-${phase}`
  const lastResult = state?.lastResult

  const renderContent = () => {
    if (!manifest || !state) {
      return (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-white/15 bg-white/[0.02] p-8 text-center text-zinc-400">
          <Monitor className="size-8 opacity-50" />
          <p className="text-sm font-medium">
            {t("manager:sandbox.connecting", "Initializing sandbox room…")}
          </p>
        </div>
      )
    }

    if (phase === "idle") {
      return (
        <div className="flex flex-1 flex-col items-center justify-center gap-5 rounded-2xl border border-dashed border-white/15 bg-gradient-to-b from-white/[0.04] to-transparent p-8 text-center">
          {manifest.icon && (
            <div className="flex size-20 items-center justify-center rounded-3xl border border-white/15 bg-white/5 text-5xl shadow-xl">
              <AwardBadgeIcon
                icon={manifest.icon}
                imgClassName="h-14 w-14"
                className="text-5xl"
              />
            </div>
          )}
          <div className="max-w-md space-y-1.5">
            <h3 className="text-2xl font-extrabold text-white">
              {manifest.name}
            </h3>
            <p className="text-sm text-zinc-400">{manifest.description}</p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 text-xs">
            <span className="rounded-lg bg-white/10 px-2.5 py-1 font-semibold text-zinc-200 uppercase">
              {manifest.kind === "persistent"
                ? t("manager:sandbox.kindPersistent", "Persistent")
                : t("manager:sandbox.kindIntermission", "Intermission")}
            </span>
            <span className="rounded-lg bg-sky-500/15 px-2.5 py-1 font-semibold text-sky-200">
              {t("manager:sandbox.botsSummary", {
                defaultValue: "{{count}} bots",
                count: botCount,
              })}
            </span>
            <span className="rounded-lg bg-emerald-500/15 px-2.5 py-1 font-semibold text-emerald-200">
              {t("manager:sandbox.liveSummary", {
                defaultValue: "{{count}} live devices",
                count: liveCount,
              })}
            </span>
          </div>
          <button
            type="button"
            onClick={onStartRound}
            className={clsx(
              "inline-flex items-center gap-2 rounded-xl px-6 py-3 text-sm font-extrabold text-white shadow-lg transition-all hover:scale-[1.02] active:scale-95",
              mode === "practice"
                ? "bg-emerald-500 shadow-emerald-500/20"
                : "bg-primary shadow-primary/20",
            )}
          >
            <Play className="size-4 fill-current" />
            {mode === "practice"
              ? t("manager:sandbox.startPractice", "Start Practice")
              : t("manager:sandbox.startRound", "Start Round")}
          </button>
        </div>
      )
    }

    if (phase === "active") {
      if (!plugin) {
        return (
          <div className="flex flex-1 items-center justify-center rounded-2xl border border-rose-500/30 bg-rose-950/30 p-6 text-center text-sm text-rose-200">
            {t("manager:sandbox.pluginMissing", {
              defaultValue:
                'Client plugin "{{id}}" is not registered in client-registry.ts.',
              id: manifest.id,
            })}
          </div>
        )
      }

      if (mode === "practice") {
        const PracticeView = plugin.PracticeHostView

        if (!PracticeView) {
          return (
            <div className="flex flex-1 items-center justify-center rounded-2xl border border-amber-400/30 bg-amber-950/30 p-6 text-center text-sm text-amber-200">
              {t(
                "manager:sandbox.noPracticeView",
                "This plugin does not export a PracticeHostView component.",
              )}
            </div>
          )
        }

        return (
          <ScaledViewportFrame
            logicalWidth={PROJECTOR_VIEWPORT.width}
            logicalHeight={PROJECTOR_VIEWPORT.height}
            chrome="projector"
            onScaleChange={handleScaleChange}
          >
            <SandboxErrorBoundary
              key={resetKey}
              viewLabel={`${manifest.name} · PracticeHostView`}
              errorTitle={t(
                "manager:sandbox.pluginCrashTitle",
                "Mini-game view crashed",
              )}
              retryLabel={t("manager:sandbox.retryRender", "Retry Render")}
            >
              <PracticeView
                players={players}
                roundNumber={state.roundNumber}
                timeLeft={null}
                sendAction={onHostAction}
                onEvent={onEvent}
              />
            </SandboxErrorBoundary>
          </ScaledViewportFrame>
        )
      }

      const { HostView } = plugin

      return (
        <ScaledViewportFrame
          logicalWidth={PROJECTOR_VIEWPORT.width}
          logicalHeight={PROJECTOR_VIEWPORT.height}
          chrome="projector"
          onScaleChange={handleScaleChange}
        >
          <SandboxErrorBoundary
            key={resetKey}
            viewLabel={`${manifest.name} · HostView`}
            errorTitle={t(
              "manager:sandbox.pluginCrashTitle",
              "Mini-game view crashed",
            )}
            retryLabel={t("manager:sandbox.retryRender", "Retry Render")}
          >
            <HostView
              players={players}
              roundNumber={state.roundNumber}
              timeLeft={null}
              sendAction={onHostAction}
              onEvent={onEvent}
            />
          </SandboxErrorBoundary>
        </ScaledViewportFrame>
      )
    }

    if (phase === "summary") {
      const leaderboard = lastResult?.leaderboard ?? []
      const awards = lastResult?.awards ?? []

      return (
        <div className="flex flex-1 flex-col gap-5 rounded-2xl border border-white/10 bg-zinc-900/70 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
            <div>
              <p className="text-[11px] font-bold tracking-wider text-amber-300 uppercase">
                {t("manager:sandbox.summaryLabel", "Round Summary")}
              </p>
              <h3 className="flex items-center gap-2 text-xl font-extrabold text-white">
                {!lastResult?.summaryTitle && manifest.icon && (
                  <AwardBadgeIcon
                    icon={manifest.icon}
                    imgClassName="h-7 w-7 shrink-0"
                    className="text-xl"
                  />
                )}
                <span>{lastResult?.summaryTitle ?? manifest.name}</span>
              </h3>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onStartRound}
                className="bg-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white transition-all hover:brightness-110"
              >
                <Play className="size-3.5 fill-current" />
                {t("manager:sandbox.nextRound", "Next Round")}
              </button>
              <button
                type="button"
                onClick={onPreviewAwards}
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/30 bg-amber-500/15 px-3.5 py-2 text-xs font-bold text-amber-200 transition-colors hover:bg-amber-500/25"
              >
                <Trophy className="size-3.5" />
                {t("manager:sandbox.previewAwards", "Preview Awards")}
              </button>
            </div>
          </div>

          {leaderboard.length > 0 && (
            <div className="space-y-2">
              <p className="text-[11px] font-bold tracking-wider text-zinc-400 uppercase">
                {t("manager:sandbox.leaderboardLabel", "Leaderboard")}
              </p>
              <div className="space-y-1.5">
                {leaderboard.map((entry) => (
                  <div
                    key={`${entry.playerId}-${entry.rank}`}
                    className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2.5 text-sm"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex size-6 shrink-0 items-center justify-center rounded-lg bg-white/10 text-xs font-bold text-white tabular-nums">
                        {entry.rank}
                      </span>
                      <span className="truncate font-semibold text-white">
                        {entry.username}
                      </span>
                      {entry.teamId && (
                        <span
                          className={clsx(
                            "shrink-0 rounded-md border px-1.5 py-0.5 text-[10px] font-bold",
                            getTeamBadgeClass(entry.teamId),
                          )}
                        >
                          {entry.teamId}
                        </span>
                      )}
                    </div>
                    <span className="shrink-0 font-bold text-amber-200 tabular-nums">
                      {entry.scoreLabel ?? entry.score}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {awards.length > 0 && (
            <div className="space-y-2">
              <p className="text-[11px] font-bold tracking-wider text-zinc-400 uppercase">
                {t("manager:sandbox.roundAwardsLabel", "Round Awards")}
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                {awards.map((award) => (
                  <div
                    key={award.id}
                    className="rounded-xl border border-amber-400/25 bg-amber-500/10 p-3.5"
                  >
                    <div className="flex items-center gap-2">
                      <AwardBadgeIcon
                        icon={award.icon}
                        imgClassName="h-10 w-10 shrink-0"
                        className="text-2xl"
                      />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-amber-100">
                          {award.title}
                        </p>
                        {award.subtitle && (
                          <p className="truncate text-xs text-amber-200/70">
                            {award.subtitle}
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {award.winners.map((winner) => (
                        <span
                          key={`${award.id}-${winner.clientId}`}
                          className="rounded-lg bg-black/30 px-2 py-1 text-xs font-semibold text-white"
                        >
                          {winner.username}{" "}
                          <span className="text-amber-300">
                            ({winner.valueLabel})
                          </span>
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {leaderboard.length === 0 && awards.length === 0 && (
            <p className="py-6 text-center text-sm text-zinc-400">
              {t(
                "manager:sandbox.emptySummary",
                "Round ended with no leaderboard entries or awards.",
              )}
            </p>
          )}
        </div>
      )
    }

    return (
      <SandboxErrorBoundary
        key={resetKey}
        viewLabel={`${manifest.name} · AwardCeremony`}
        errorTitle={t(
          "manager:sandbox.pluginCrashTitle",
          "Mini-game view crashed",
        )}
        retryLabel={t("manager:sandbox.retryRender", "Retry Render")}
      >
        <div className="overflow-hidden rounded-2xl border border-amber-400/25 bg-zinc-900/80">
          <AwardCeremony
            embedded
            subject={manifest.name}
            awards={state.awards ?? []}
            onComplete={onAwardsComplete}
          />
        </div>
      </SandboxErrorBoundary>
    )
  }

  return (
    <section
      className={clsx(
        "flex min-h-0 flex-1 flex-col gap-2 rounded-2xl border border-white/10 bg-zinc-900/50 p-2.5",
        className,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Monitor className="text-primary size-3.5 shrink-0" />
          <h2 className="truncate text-[11px] font-bold tracking-wider text-zinc-200 uppercase">
            {mode === "practice"
              ? t(
                  "manager:sandbox.practiceHostHeader",
                  "Host Projector Preview (Practice)",
                )
              : t("manager:sandbox.hostHeader", "Host Projector Preview")}
          </h2>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="rounded-md border border-white/10 bg-white/5 px-2 py-0.5 font-mono text-[10px] font-semibold text-zinc-300 tabular-nums">
            1920×1080 · 16:9
            {scalePercent !== null && phase === "active"
              ? ` · ${scalePercent}%`
              : ""}
          </span>
          {state && (
            <span className="rounded-md bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-zinc-300 tabular-nums">
              {t("manager:sandbox.playersConnected", {
                defaultValue: "{{count}} connected",
                count: players.length,
              })}
            </span>
          )}
          {canFullscreen && phase === "active" && (
            <button
              type="button"
              onClick={handleToggleFullscreen}
              title={
                isFullscreen
                  ? t("manager:sandbox.exitFullscreen", "Exit fullscreen")
                  : t("manager:sandbox.fullscreen", "Fullscreen")
              }
              aria-label={
                isFullscreen
                  ? t("manager:sandbox.exitFullscreen", "Exit fullscreen")
                  : t("manager:sandbox.fullscreen", "Fullscreen")
              }
              className="inline-flex size-6 items-center justify-center rounded-md border border-white/10 bg-white/5 text-zinc-300 transition-colors hover:bg-white/15 hover:text-white"
            >
              {isFullscreen ? (
                <Shrink className="size-3.5" />
              ) : (
                <Expand className="size-3.5" />
              )}
            </button>
          )}
          {onToggleFocus && (
            <button
              type="button"
              onClick={onToggleFocus}
              aria-pressed={focused}
              title={
                focused
                  ? t("manager:sandbox.exitFocus", "Exit focus")
                  : t("manager:sandbox.focusPane", "Focus view")
              }
              aria-label={
                focused
                  ? t("manager:sandbox.exitFocus", "Exit focus")
                  : t("manager:sandbox.focusPane", "Focus view")
              }
              className={clsx(
                "hidden size-6 items-center justify-center rounded-md border transition-colors lg:inline-flex",
                focused
                  ? "border-primary/50 bg-primary/20 text-primary"
                  : "border-white/10 bg-white/5 text-zinc-300 hover:bg-white/15 hover:text-white",
              )}
            >
              {focused ? (
                <Minimize2 className="size-3.5" />
              ) : (
                <Maximize2 className="size-3.5" />
              )}
            </button>
          )}
        </div>
      </div>

      <div
        ref={stageRef}
        className={clsx(
          "flex min-h-0 flex-1 flex-col",
          phase === "active" ? "overflow-hidden" : "overflow-y-auto",
          isFullscreen && "bg-zinc-950 p-2",
        )}
      >
        {renderContent()}
      </div>
    </section>
  )
}

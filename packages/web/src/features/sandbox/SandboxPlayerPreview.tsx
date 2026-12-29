import type {
  MinigameAward,
  MinigameManifest,
  MinigamePlayer,
} from "@razzia/common/types/game"
import type { SandboxState } from "@razzia/common/types/game/socket"
import type {
  MinigameClientPlugin,
  MinigameEventHandler,
} from "@razzia/minigames/sdk/client-types"
import AvatarCharacter from "@razzia/web/components/AvatarCharacter"
import AwardBadgeIcon from "@razzia/web/components/AwardBadgeIcon"
import clsx from "clsx"
import {
  Award,
  Bot,
  CheckCircle2,
  Columns2,
  Maximize2,
  Minimize2,
  Plus,
  Smartphone,
  Square,
  Tablet,
  X,
  XCircle,
} from "lucide-react"
import { useCallback, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import { SandboxErrorBoundary } from "./SandboxErrorBoundary"
import {
  PHONE_VIEWPORT,
  ScaledViewportFrame,
  TABLET_DENSITY_ORDER,
  TABLET_DENSITY_PRESETS,
  type TabletDensityId,
} from "./ScaledViewportFrame"
import { getTeamBadgeClass } from "./teamBadge"

type PreviewViewport = "tablet" | "phone"

const TABLET_DENSITY_STORAGE_KEY = "razzia:sandbox:tabletDensity"

const readInitialTabletDensity = (): TabletDensityId => {
  if (typeof window === "undefined") {
    return "1.5x"
  }

  try {
    const stored = window.localStorage.getItem(TABLET_DENSITY_STORAGE_KEY)

    if (stored === "1.5x" || stored === "2x" || stored === "1x") {
      return stored
    }
  } catch {
    // Ignore storage access errors.
  }

  return "1.5x"
}

const EMPTY_PLAYERS: MinigamePlayer[] = []

const findWinnerByClientId = (
  winners: MinigameAward["winners"],
  clientId: string,
) => winners.find((winner) => winner.clientId === clientId)

interface SandboxPlayerPreviewProps {
  manifest: MinigameManifest | null
  plugin: MinigameClientPlugin | undefined
  state: SandboxState | null
  mode: "versus" | "practice"
  selectedBotId: string
  focused?: boolean
  onToggleFocus?: () => void
  onSelectBot: (_botId: string) => void
  onPlayerEvent: (
    _playerId: string,
  ) => (_event: string, _handler: MinigameEventHandler) => () => void
  onBotAction: (_botId: string, _type: string, _payload?: unknown) => void
  onAddBot: () => void
  onRemoveBot: (_botId: string) => void
  onSimulatePractice: (
    _correct: boolean,
    _bot?: MinigamePlayer,
    _roundCompleted?: boolean,
  ) => void
  className?: string
}

export const SandboxPlayerPreview = ({
  manifest,
  plugin,
  state,
  mode,
  selectedBotId,
  focused = false,
  onToggleFocus,
  onSelectBot,
  onPlayerEvent,
  onBotAction,
  onAddBot,
  onRemoveBot,
  onSimulatePractice,
  className,
}: SandboxPlayerPreviewProps) => {
  const { t } = useTranslation(["manager"])
  const [splitMode, setSplitMode] = useState(false)
  const [viewport, setViewport] = useState<PreviewViewport>("tablet")
  const [tabletDensity, setTabletDensity] = useState<TabletDensityId>(
    readInitialTabletDensity,
  )
  const [liveScale, setLiveScale] = useState(0)

  const handleCycleDensity = useCallback(() => {
    setTabletDensity((prev) => {
      const idx = TABLET_DENSITY_ORDER.indexOf(prev)
      const next =
        TABLET_DENSITY_ORDER[(idx + 1) % TABLET_DENSITY_ORDER.length] ?? "1.5x"

      if (typeof window !== "undefined") {
        try {
          window.localStorage.setItem(TABLET_DENSITY_STORAGE_KEY, next)
        } catch {
          // Ignore storage access errors.
        }
      }

      return next
    })
  }, [])

  const handleScaleChange = useCallback((scale: number) => {
    setLiveScale(scale)
  }, [])

  const activePreset = TABLET_DENSITY_PRESETS[tabletDensity]
  const logicalWidth =
    viewport === "tablet" ? activePreset.logicalWidth : PHONE_VIEWPORT.width
  const logicalHeight =
    viewport === "tablet" ? activePreset.logicalHeight : PHONE_VIEWPORT.height
  const scalePercent = liveScale > 0 ? Math.round(liveScale * 100) : null

  const bots = state?.bots ?? EMPTY_PLAYERS
  const players = state?.players ?? EMPTY_PLAYERS
  const phase = state?.phase ?? "idle"

  const botIdsKey = bots.map((bot) => bot.id).join("\0")

  const botSendActions = useMemo(() => {
    const map = new Map<string, (_type: string, _payload?: unknown) => void>()

    if (!botIdsKey) {
      return map
    }

    for (const botId of botIdsKey.split("\0")) {
      map.set(botId, (type: string, payload?: unknown) => {
        onBotAction(botId, type, payload)
      })
    }

    return map
  }, [botIdsKey, onBotAction])

  const getBotSendAction = (botId: string) =>
    botSendActions.get(botId) ??
    ((type: string, payload?: unknown) => onBotAction(botId, type, payload))

  const primaryBot: MinigamePlayer | undefined =
    bots.find((bot) => bot.id === selectedBotId) ?? bots.at(0)
  const secondaryBot =
    splitMode && bots.length >= 2 && primaryBot !== undefined
      ? bots.find((bot) => bot.id !== primaryBot.id)
      : undefined

  const resolveFreshPlayer = (bot: MinigamePlayer): MinigamePlayer =>
    players.find((player) => player.clientId === bot.clientId) ?? bot

  const renderBotCard = (bot: MinigamePlayer, showBotHeader: boolean) => {
    if (!manifest || !state || !plugin) {
      return null
    }

    const freshBot = resolveFreshPlayer(bot)
    const { PlayerView } = plugin
    const resetKey = `${manifest.id}-${state.roundNumber}-${bot.id}-${phase}`

    const frame = (
      <ScaledViewportFrame
        logicalWidth={logicalWidth}
        logicalHeight={logicalHeight}
        chrome={viewport}
        scrollable
        onScaleChange={showBotHeader ? undefined : handleScaleChange}
      >
        <SandboxErrorBoundary
          key={resetKey}
          viewLabel={`${manifest.name} · PlayerView (${freshBot.username})`}
          errorTitle={t(
            "manager:sandbox.pluginCrashTitle",
            "Mini-game view crashed",
          )}
          retryLabel={t("manager:sandbox.retryRender", "Retry Render")}
        >
          <PlayerView
            me={freshBot}
            players={players}
            roundNumber={state.roundNumber}
            timeLeft={null}
            sendAction={getBotSendAction(bot.id)}
            onEvent={onPlayerEvent(bot.id)}
          />
        </SandboxErrorBoundary>
      </ScaledViewportFrame>
    )

    if (!showBotHeader) {
      return (
        <div key={bot.id} className="flex min-h-0 min-w-0 flex-1 flex-col">
          {frame}
        </div>
      )
    }

    return (
      <div
        key={bot.id}
        className="flex min-h-0 min-w-0 flex-1 flex-col gap-1.5 rounded-xl border border-white/10 bg-black/25 p-2"
      >
        <div className="flex shrink-0 items-center justify-between gap-2 px-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <AvatarCharacter
              avatar={freshBot.avatar}
              accessory={freshBot.accessory}
              size={20}
              animated={false}
            />
            <span className="truncate text-[11px] font-bold text-white">
              {freshBot.username}
            </span>
          </div>
          {freshBot.teamId && (
            <span
              className={clsx(
                "shrink-0 rounded border px-1.5 py-0.5 text-[9px] font-bold",
                getTeamBadgeClass(freshBot.teamId),
              )}
            >
              {freshBot.teamId}
            </span>
          )}
        </div>
        {frame}
      </div>
    )
  }

  const renderBotSummaryCard = (
    bot: MinigamePlayer,
    showBotHeader: boolean,
  ) => {
    const freshBot = resolveFreshPlayer(bot)
    const botEntry = state?.lastResult?.leaderboard?.find(
      (entry) => entry.clientId === bot.clientId || entry.playerId === bot.id,
    )
    const botAwards = (state?.lastResult?.awards ?? []).filter(
      (award) =>
        findWinnerByClientId(award.winners, bot.clientId) !== undefined,
    )

    const summaryFrame = (
      <ScaledViewportFrame
        logicalWidth={logicalWidth}
        logicalHeight={logicalHeight}
        chrome={viewport}
        scrollable
        onScaleChange={showBotHeader ? undefined : handleScaleChange}
      >
        <div className="flex flex-1 flex-col gap-4 p-6">
          <div className="flex items-center gap-3 text-base font-bold text-zinc-200">
            {manifest?.icon ? (
              <AwardBadgeIcon
                icon={manifest.icon}
                imgClassName="h-12 w-12"
                className="text-4xl"
              />
            ) : null}
            <span>
              {t("manager:sandbox.playerRoundOver", "Round Complete")}
            </span>
          </div>

          <div className="space-y-3 rounded-2xl border border-amber-300/25 bg-amber-500/10 p-5">
            <div className="flex items-center gap-2 text-sm font-black tracking-wider text-amber-200 uppercase">
              <Award className="size-4 text-amber-300" />
              <span>
                {t("manager:sandbox.playerYourAwards", "Your Awards")}
              </span>
            </div>

            {botAwards.length > 0 ? (
              <div className="flex flex-wrap items-stretch justify-center gap-3">
                {botAwards.map((award) => {
                  const winner = findWinnerByClientId(
                    award.winners,
                    bot.clientId,
                  )

                  return (
                    <div
                      key={`${bot.id}-${award.id}`}
                      className="flex max-w-[210px] min-w-[140px] flex-1 basis-[150px] flex-col items-center justify-between gap-2 rounded-xl border border-amber-200/20 bg-black/35 p-3.5 text-center"
                    >
                      <AwardBadgeIcon
                        icon={award.icon}
                        imgClassName="h-12 w-12 shrink-0"
                        className="text-3xl"
                      />
                      <span className="text-sm leading-tight font-black text-white">
                        {award.title}
                      </span>
                      {winner && (
                        <span className="shrink-0 rounded-full border border-cyan-300/35 bg-cyan-400/20 px-2.5 py-0.5 text-xs font-bold text-cyan-100">
                          {winner.valueLabel}
                        </span>
                      )}
                    </div>
                  )
                })}
              </div>
            ) : (
              <p className="text-sm text-zinc-300">
                {t(
                  "manager:sandbox.playerNoAwards",
                  "Nice effort — ready for the next round!",
                )}
              </p>
            )}
          </div>
        </div>
      </ScaledViewportFrame>
    )

    if (!showBotHeader) {
      return (
        <div
          key={bot.id}
          className="flex min-h-0 min-w-0 flex-1 flex-col gap-1.5"
        >
          {botEntry && (
            <div className="flex shrink-0 items-center justify-end px-1">
              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-cyan-300/40 bg-cyan-400/15 px-2.5 py-0.5 text-[11px] font-black text-cyan-100 tabular-nums">
                <span>#{botEntry.rank}</span>
                <span className="text-white/80">
                  {botEntry.scoreLabel ?? botEntry.score}
                </span>
              </span>
            </div>
          )}
          {summaryFrame}
        </div>
      )
    }

    return (
      <div
        key={bot.id}
        className="flex min-h-0 min-w-0 flex-1 flex-col gap-1.5 rounded-xl border border-white/10 bg-black/25 p-2"
      >
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 px-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <AvatarCharacter
              avatar={freshBot.avatar}
              accessory={freshBot.accessory}
              size={20}
              animated={false}
            />
            <span className="truncate text-[11px] font-bold text-white">
              {freshBot.username}
            </span>
            {freshBot.teamId && (
              <span
                className={clsx(
                  "shrink-0 rounded border px-1.5 py-0.5 text-[9px] font-bold",
                  getTeamBadgeClass(freshBot.teamId),
                )}
              >
                {freshBot.teamId}
              </span>
            )}
          </div>
          {botEntry && (
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-cyan-300/40 bg-cyan-400/15 px-2 py-0.5 text-[10px] font-black text-cyan-100 tabular-nums">
              <span>#{botEntry.rank}</span>
              <span className="text-white/80">
                {botEntry.scoreLabel ?? botEntry.score}
              </span>
            </span>
          )}
        </div>
        {summaryFrame}
      </div>
    )
  }

  const renderVersusBody = () => {
    if (bots.length === 0) {
      return (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-white/15 bg-white/[0.02] p-6 text-center">
          <Bot className="size-8 text-zinc-500" />
          <p className="text-sm text-zinc-400">
            {t(
              "manager:sandbox.noBotsPrompt",
              "Add a simulated bot to preview PlayerView controls here.",
            )}
          </p>
          <button
            type="button"
            onClick={onAddBot}
            className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-sky-400"
          >
            <Plus className="size-3.5" />
            {t("manager:sandbox.addBot", "Add Bot")}
          </button>
        </div>
      )
    }

    if (phase === "idle") {
      const IdleDeviceIcon = viewport === "tablet" ? Tablet : Smartphone

      return (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-white/15 bg-white/[0.02] p-6 text-center">
          <IdleDeviceIcon className="size-8 text-zinc-500" />
          <p className="text-sm font-medium text-zinc-300">
            {t(
              "manager:sandbox.waitingForRound",
              "Waiting for the round to start",
            )}
          </p>
          <p className="text-xs text-zinc-500">
            {t(
              "manager:sandbox.waitingForRoundHint",
              "Click Start Round to mount the interactive PlayerView for your selected bot.",
            )}
          </p>
        </div>
      )
    }

    if (phase === "summary" || phase === "awards") {
      if (!primaryBot) {
        return null
      }

      if (secondaryBot) {
        return (
          <div className="@container grid min-h-0 flex-1 grid-cols-1 gap-2 @[680px]:grid-cols-2">
            {renderBotSummaryCard(primaryBot, true)}
            {renderBotSummaryCard(secondaryBot, true)}
          </div>
        )
      }

      return (
        <div className="flex min-h-0 flex-1 flex-col">
          {renderBotSummaryCard(primaryBot, false)}
        </div>
      )
    }

    if (!plugin) {
      return (
        <div className="flex flex-1 items-center justify-center rounded-2xl border border-rose-500/30 bg-rose-950/30 p-6 text-center text-sm text-rose-200">
          {t("manager:sandbox.pluginMissing", {
            defaultValue:
              'Client plugin "{{id}}" is not registered in client-registry.ts.',
            id: manifest?.id ?? "",
          })}
        </div>
      )
    }

    if (!primaryBot) {
      return null
    }

    if (secondaryBot) {
      return (
        <div className="@container grid min-h-0 flex-1 grid-cols-1 gap-2 @[680px]:grid-cols-2">
          {renderBotCard(primaryBot, true)}
          {renderBotCard(secondaryBot, true)}
        </div>
      )
    }

    return (
      <div className="flex min-h-0 flex-1 flex-col">
        {renderBotCard(primaryBot, false)}
      </div>
    )
  }

  const renderPracticeBody = () => {
    const isActive = phase === "active"
    const practiceCount = state?.practiceCount ?? 0
    const PracticePlayerView = plugin?.PracticePlayerView
    const freshPrimaryBot = primaryBot
      ? resolveFreshPlayer(primaryBot)
      : undefined
    const showPracticeOverlay =
      isActive &&
      PracticePlayerView !== undefined &&
      primaryBot !== undefined &&
      freshPrimaryBot !== undefined &&
      manifest !== null &&
      state !== null

    return (
      <div
        className={clsx(
          "flex flex-1 flex-col items-center gap-5 rounded-2xl border border-white/10 bg-black/30 p-6 text-center",
          showPracticeOverlay ? "justify-start" : "justify-center",
        )}
      >
        <div className="space-y-1">
          <p className="text-[11px] font-bold tracking-wider text-emerald-300 uppercase">
            {t(
              "manager:sandbox.practiceSimTitle",
              "Simulated Practice Student",
            )}
          </p>
          <p className="text-2xl font-extrabold text-white tabular-nums">
            {practiceCount}
          </p>
          <p className="text-xs text-zinc-400">
            {t(
              "manager:sandbox.practiceCountLabel",
              "Simulated answers submitted",
            )}
          </p>
        </div>

        <div className="grid w-full max-w-lg grid-cols-1 gap-3 sm:grid-cols-3">
          <button
            type="button"
            disabled={!isActive}
            onClick={() => onSimulatePractice(true, primaryBot)}
            className="flex flex-col items-center gap-2 rounded-2xl border border-emerald-400/30 bg-emerald-500/20 px-4 py-4 font-bold text-emerald-100 transition-all hover:bg-emerald-500/30 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <CheckCircle2 className="size-7 text-emerald-300" />
            <span className="text-xs sm:text-sm">
              {t("manager:sandbox.simCorrect", "Simulate Correct")}
            </span>
          </button>

          <button
            type="button"
            disabled={!isActive}
            onClick={() => onSimulatePractice(false, primaryBot)}
            className="flex flex-col items-center gap-2 rounded-2xl border border-rose-400/30 bg-rose-500/20 px-4 py-4 font-bold text-rose-100 transition-all hover:bg-rose-500/30 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <XCircle className="size-7 text-rose-300" />
            <span className="text-xs sm:text-sm">
              {t("manager:sandbox.simWrong", "Simulate Wrong")}
            </span>
          </button>

          <button
            type="button"
            disabled={!isActive}
            onClick={() => onSimulatePractice(true, primaryBot, true)}
            className="flex flex-col items-center gap-2 rounded-2xl border border-cyan-400/35 bg-cyan-500/20 px-4 py-4 font-bold text-cyan-100 transition-all hover:bg-cyan-500/30 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Award className="size-7 text-cyan-300" />
            <span className="text-xs sm:text-sm">
              {t("manager:sandbox.simFinishRound", "Finish Round (Big Pick)")}
            </span>
          </button>
        </div>

        {!isActive && (
          <p className="text-xs text-zinc-500">
            {t(
              "manager:sandbox.startPracticeHint",
              "Press Start Practice to trigger onPracticeAnswer events.",
            )}
          </p>
        )}

        {showPracticeOverlay && (
          <div className="flex w-full min-w-0 flex-1 flex-col gap-2 border-t border-white/10 pt-4 text-left">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <AvatarCharacter
                  avatar={freshPrimaryBot.avatar}
                  accessory={freshPrimaryBot.accessory}
                  size={24}
                  animated={false}
                />
                <span className="truncate text-xs font-bold text-white">
                  {freshPrimaryBot.username}
                </span>
              </div>
              <span className="text-[11px] font-semibold text-zinc-400">
                {t(
                  "manager:sandbox.practicePlayerOverlay",
                  "Practice Player Overlay",
                )}
              </span>
            </div>

            <div className="flex min-h-[280px] flex-1 flex-col">
              <ScaledViewportFrame
                logicalWidth={logicalWidth}
                logicalHeight={logicalHeight}
                chrome={viewport}
                scrollable
                onScaleChange={handleScaleChange}
              >
                <SandboxErrorBoundary
                  key={`${manifest.id}-practice-${state.roundNumber}-${primaryBot.id}`}
                  viewLabel={`${manifest.name} · PracticePlayerView (${freshPrimaryBot.username})`}
                  errorTitle={t(
                    "manager:sandbox.pluginCrashTitle",
                    "Mini-game view crashed",
                  )}
                  retryLabel={t("manager:sandbox.retryRender", "Retry Render")}
                >
                  <PracticePlayerView
                    me={freshPrimaryBot}
                    players={players}
                    roundNumber={state.roundNumber}
                    timeLeft={null}
                    sendAction={getBotSendAction(primaryBot.id)}
                    onEvent={onPlayerEvent(primaryBot.id)}
                  />
                </SandboxErrorBoundary>
              </ScaledViewportFrame>
            </div>
          </div>
        )}
      </div>
    )
  }

  const HeaderDeviceIcon = viewport === "tablet" ? Tablet : Smartphone
  const showViewportSwitcher =
    mode === "versus" || Boolean(plugin?.PracticePlayerView)
  const isVersusOverflowHidden = mode === "versus" && phase !== "idle"

  return (
    <section
      className={clsx(
        "flex min-h-0 flex-1 flex-col gap-2 rounded-2xl border border-white/10 bg-zinc-900/50 p-2.5",
        className,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <div className="flex items-center gap-1.5 pr-1">
            <HeaderDeviceIcon className="size-3.5 shrink-0 text-sky-400" />
            <h2 className="truncate text-[11px] font-bold tracking-wider text-zinc-200 uppercase">
              {mode === "practice"
                ? t(
                    "manager:sandbox.practicePlayerHeader",
                    "Simulated Practice Input",
                  )
                : t(
                    "manager:sandbox.playerHeader",
                    "Interactive Player Preview",
                  )}
            </h2>
          </div>

          {bots.length > 0 && (
            <div className="flex flex-wrap items-center gap-1">
              {bots.map((bot) => {
                const freshBot = resolveFreshPlayer(bot)
                const isSelected = primaryBot?.id === bot.id

                return (
                  <div
                    key={bot.id}
                    className={clsx(
                      "inline-flex items-center gap-0.5 rounded-lg border text-[11px] transition-all",
                      isSelected
                        ? "border-sky-400/50 bg-sky-500/20 text-white"
                        : "border-white/10 bg-white/[0.04] text-zinc-300 hover:bg-white/[0.08]",
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectBot(bot.id)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 font-semibold"
                    >
                      <AvatarCharacter
                        avatar={freshBot.avatar}
                        accessory={freshBot.accessory}
                        size={16}
                        animated={false}
                      />
                      <span>{freshBot.username}</span>
                      {freshBot.teamId && (
                        <span
                          className={clsx(
                            "rounded border px-1 py-0.5 text-[9px] leading-none font-bold",
                            getTeamBadgeClass(freshBot.teamId),
                          )}
                        >
                          {freshBot.teamId}
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveBot(bot.id)}
                      className="mr-0.5 rounded p-0.5 text-zinc-400 transition-colors hover:bg-rose-500/20 hover:text-rose-300"
                      title={t("manager:sandbox.removeBot", "Remove bot")}
                    >
                      <X className="size-2.5" />
                    </button>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {showViewportSwitcher && (
            <>
              <div className="inline-flex items-center rounded-lg border border-white/10 bg-white/5 p-0.5">
                <button
                  type="button"
                  onClick={() => setViewport("tablet")}
                  aria-pressed={viewport === "tablet"}
                  className={clsx(
                    "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold transition-colors",
                    viewport === "tablet"
                      ? "bg-sky-500/25 text-sky-100"
                      : "text-zinc-400 hover:text-zinc-200",
                  )}
                >
                  <Tablet className="size-3" />
                  {t("manager:sandbox.viewportTablet", "Tablet")}
                </button>
                <button
                  type="button"
                  onClick={() => setViewport("phone")}
                  aria-pressed={viewport === "phone"}
                  className={clsx(
                    "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold transition-colors",
                    viewport === "phone"
                      ? "bg-sky-500/25 text-sky-100"
                      : "text-zinc-400 hover:text-zinc-200",
                  )}
                >
                  <Smartphone className="size-3" />
                  {t("manager:sandbox.viewportPhone", "Phone")}
                </button>
              </div>

              {viewport === "tablet" ? (
                <button
                  type="button"
                  onClick={handleCycleDensity}
                  title={`${t(
                    "manager:sandbox.tabletDensityHint",
                    "Cycle 1920×1200 (16:10) display density",
                  )} (${activePreset.logicalWidth}×${activePreset.logicalHeight} CSS px)`}
                  className="rounded-md border border-white/10 bg-white/5 px-2 py-0.5 font-mono text-[10px] font-semibold text-zinc-300 tabular-nums transition-colors hover:border-sky-400/40 hover:bg-sky-500/15 hover:text-sky-100"
                >
                  {activePreset.physicalLabel} · {activePreset.label}
                  {scalePercent !== null && !secondaryBot && phase === "active"
                    ? ` · ${scalePercent}%`
                    : ""}
                </button>
              ) : (
                <span className="rounded-md border border-white/10 bg-white/5 px-2 py-0.5 font-mono text-[10px] font-semibold text-zinc-300 tabular-nums">
                  {PHONE_VIEWPORT.width}×{PHONE_VIEWPORT.height}
                  {scalePercent !== null && !secondaryBot && phase === "active"
                    ? ` · ${scalePercent}%`
                    : ""}
                </span>
              )}

              {mode === "versus" && bots.length >= 2 && (
                <button
                  type="button"
                  onClick={() => setSplitMode((prev) => !prev)}
                  className={clsx(
                    "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-semibold transition-colors",
                    splitMode
                      ? "border-sky-400/40 bg-sky-500/20 text-sky-200"
                      : "border-white/10 bg-white/5 text-zinc-300 hover:bg-white/10",
                  )}
                >
                  {splitMode ? (
                    <Square className="size-3" />
                  ) : (
                    <Columns2 className="size-3" />
                  )}
                  {splitMode
                    ? t("manager:sandbox.singleBotView", "Single Bot")
                    : t("manager:sandbox.splitBotView", "Split 2 Bots")}
                </button>
              )}
            </>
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
                  ? "border-sky-400/50 bg-sky-500/20 text-sky-200"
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
        className={clsx(
          "flex min-h-0 flex-1 flex-col",
          isVersusOverflowHidden ? "overflow-hidden" : "overflow-y-auto",
        )}
      >
        {mode === "practice" ? renderPracticeBody() : renderVersusBody()}
      </div>
    </section>
  )
}

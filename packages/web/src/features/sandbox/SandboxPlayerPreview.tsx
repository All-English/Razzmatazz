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
  Plus,
  Smartphone,
  Square,
  Tablet,
  X,
  XCircle,
} from "lucide-react"
import { type ReactNode, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import { SandboxErrorBoundary } from "./SandboxErrorBoundary"
import { getTeamBadgeClass } from "./teamBadge"

type PreviewViewport = "tablet" | "phone"

interface DevicePreviewFrameProps {
  viewport: PreviewViewport
  children: ReactNode
}

const DevicePreviewFrame = ({
  viewport,
  children,
}: DevicePreviewFrameProps) => {
  if (viewport === "phone") {
    return (
      <div className="flex min-h-0 flex-1 items-start justify-center py-1">
        <div className="flex w-full max-w-[300px] flex-col rounded-[28px] border-2 border-zinc-700/90 bg-zinc-950 px-2.5 py-2.5 shadow-[0_14px_40px_rgba(0,0,0,0.6)] ring-1 ring-white/10">
          <div
            aria-hidden="true"
            className="mx-auto mb-2 h-1 w-12 rounded-full bg-zinc-700/80"
          />
          <div className="relative flex aspect-[9/16] min-h-0 w-full flex-col overflow-hidden rounded-[18px] border border-white/10 bg-zinc-900">
            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
              {children}
            </div>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="flex min-h-0 flex-1 items-center justify-center py-1">
      <div className="flex w-full max-w-[720px] items-center gap-2 rounded-[26px] border-2 border-zinc-700/90 bg-zinc-950 px-3 py-2.5 shadow-[0_14px_40px_rgba(0,0,0,0.6)] ring-1 ring-white/10">
        <div
          aria-hidden="true"
          className="hidden h-2 w-2 shrink-0 rounded-full bg-zinc-700/90 sm:block"
        />
        <div className="relative flex aspect-[4/3] min-h-0 w-full flex-1 flex-col overflow-hidden rounded-[16px] border border-white/10 bg-zinc-900">
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
            {children}
          </div>
        </div>
        <div
          aria-hidden="true"
          className="hidden h-10 w-1 shrink-0 rounded-full bg-zinc-700/80 sm:block"
        />
      </div>
    </div>
  )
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
}

export const SandboxPlayerPreview = ({
  manifest,
  plugin,
  state,
  mode,
  selectedBotId,
  onSelectBot,
  onPlayerEvent,
  onBotAction,
  onAddBot,
  onRemoveBot,
  onSimulatePractice,
}: SandboxPlayerPreviewProps) => {
  const { t } = useTranslation(["manager"])
  const [splitMode, setSplitMode] = useState(false)
  const [viewport, setViewport] = useState<PreviewViewport>("tablet")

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

  const renderBotCard = (bot: MinigamePlayer) => {
    if (!manifest || !state || !plugin) {
      return null
    }

    const freshBot = resolveFreshPlayer(bot)
    const { PlayerView } = plugin
    const resetKey = `${manifest.id}-${state.roundNumber}-${bot.id}-${phase}`

    return (
      <div
        key={bot.id}
        className="flex min-w-0 flex-1 flex-col gap-2 rounded-2xl border border-white/10 bg-black/30 p-3"
      >
        <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2">
          <div className="flex min-w-0 items-center gap-2">
            <AvatarCharacter
              avatar={freshBot.avatar}
              accessory={freshBot.accessory}
              size={28}
              animated={false}
            />
            <span className="truncate text-xs font-bold text-white">
              {freshBot.username}
            </span>
          </div>
          {freshBot.teamId && (
            <span
              className={clsx(
                "shrink-0 rounded-md border px-1.5 py-0.5 text-[10px] font-bold",
                getTeamBadgeClass(freshBot.teamId),
              )}
            >
              {freshBot.teamId}
            </span>
          )}
        </div>
        <DevicePreviewFrame viewport={viewport}>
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
        </DevicePreviewFrame>
      </div>
    )
  }

  const renderBotSummaryCard = (bot: MinigamePlayer) => {
    const freshBot = resolveFreshPlayer(bot)
    const botEntry = state?.lastResult?.leaderboard?.find(
      (entry) => entry.clientId === bot.clientId || entry.playerId === bot.id,
    )
    const botAwards = (state?.lastResult?.awards ?? []).filter(
      (award) =>
        findWinnerByClientId(award.winners, bot.clientId) !== undefined,
    )

    return (
      <div
        key={bot.id}
        className="flex min-w-0 flex-1 flex-col gap-3 rounded-2xl border border-white/10 bg-black/30 p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <AvatarCharacter
              avatar={freshBot.avatar}
              accessory={freshBot.accessory}
              size={28}
              animated={false}
            />
            <span className="truncate text-sm font-bold text-white">
              {freshBot.username}
            </span>
            {freshBot.teamId && (
              <span
                className={clsx(
                  "shrink-0 rounded-md border px-1.5 py-0.5 text-[10px] font-bold",
                  getTeamBadgeClass(freshBot.teamId),
                )}
              >
                {freshBot.teamId}
              </span>
            )}
          </div>
          {botEntry && (
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-cyan-300/40 bg-cyan-400/15 px-2.5 py-0.5 text-xs font-black text-cyan-100 tabular-nums">
              <span>#{botEntry.rank}</span>
              <span className="text-white/80">
                {botEntry.scoreLabel ?? botEntry.score}
              </span>
            </span>
          )}
        </div>

        <DevicePreviewFrame viewport={viewport}>
          <div className="flex flex-1 flex-col gap-3 p-4">
            <div className="flex items-center gap-2 text-xs font-bold text-zinc-300">
              {manifest?.icon ? (
                <AwardBadgeIcon
                  icon={manifest.icon}
                  imgClassName="h-10 w-10"
                  className="text-4xl"
                />
              ) : null}
              <span>
                {t("manager:sandbox.playerRoundOver", "Round Complete")}
              </span>
            </div>

            <div className="space-y-2 rounded-xl border border-amber-300/25 bg-amber-500/10 p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-black tracking-wider text-amber-200 uppercase">
                <Award className="size-3.5 text-amber-300" />
                <span>
                  {t("manager:sandbox.playerYourAwards", "Your Awards")}
                </span>
              </div>

              {botAwards.length > 0 ? (
                <div className="flex flex-col gap-2">
                  {botAwards.map((award) => {
                    const winner = findWinnerByClientId(
                      award.winners,
                      bot.clientId,
                    )

                    return (
                      <div
                        key={`${bot.id}-${award.id}`}
                        className="flex items-center justify-between gap-2 rounded-lg border border-amber-200/20 bg-black/35 px-3 py-2"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <AwardBadgeIcon
                            icon={award.icon}
                            imgClassName="h-10 w-10 shrink-0"
                            className="text-2xl"
                          />
                          <span className="truncate text-xs font-black text-white">
                            {award.title}
                          </span>
                        </div>
                        {winner && (
                          <span className="shrink-0 rounded-full border border-cyan-300/35 bg-cyan-400/20 px-2 py-0.5 text-[11px] font-bold text-cyan-100">
                            {winner.valueLabel}
                          </span>
                        )}
                      </div>
                    )
                  })}
                </div>
              ) : (
                <p className="text-xs text-zinc-300">
                  {t(
                    "manager:sandbox.playerNoAwards",
                    "Nice effort — ready for the next round!",
                  )}
                </p>
              )}
            </div>
          </div>
        </DevicePreviewFrame>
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
          <div
            className={
              viewport === "tablet"
                ? "flex min-h-0 flex-1 flex-col gap-3"
                : "grid min-h-0 flex-1 gap-3 xl:grid-cols-2"
            }
          >
            {renderBotSummaryCard(primaryBot)}
            {renderBotSummaryCard(secondaryBot)}
          </div>
        )
      }

      return (
        <div className="flex min-h-0 flex-1 flex-col">
          {renderBotSummaryCard(primaryBot)}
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
        <div
          className={
            viewport === "tablet"
              ? "flex min-h-0 flex-1 flex-col gap-3"
              : "grid min-h-0 flex-1 gap-3 xl:grid-cols-2"
          }
        >
          {renderBotCard(primaryBot)}
          {renderBotCard(secondaryBot)}
        </div>
      )
    }

    return (
      <div className="flex min-h-0 flex-1 flex-col">
        {renderBotCard(primaryBot)}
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

            <DevicePreviewFrame viewport={viewport}>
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
            </DevicePreviewFrame>
          </div>
        )}
      </div>
    )
  }

  const HeaderDeviceIcon = viewport === "tablet" ? Tablet : Smartphone
  const showViewportSwitcher =
    mode === "versus" || Boolean(plugin?.PracticePlayerView)

  return (
    <section className="flex min-h-0 flex-1 flex-col gap-3 rounded-2xl border border-white/10 bg-zinc-900/50 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <HeaderDeviceIcon className="size-4 text-sky-400" />
          <h2 className="text-xs font-bold tracking-wider text-zinc-200 uppercase">
            {mode === "practice"
              ? t(
                  "manager:sandbox.practicePlayerHeader",
                  "Simulated Practice Input",
                )
              : t("manager:sandbox.playerHeader", "Interactive Player Preview")}
          </h2>
        </div>

        {showViewportSwitcher && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-lg border border-white/10 bg-white/5 p-0.5">
              <button
                type="button"
                onClick={() => setViewport("tablet")}
                aria-pressed={viewport === "tablet"}
                className={clsx(
                  "inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors",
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
                  "inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors",
                  viewport === "phone"
                    ? "bg-sky-500/25 text-sky-100"
                    : "text-zinc-400 hover:text-zinc-200",
                )}
              >
                <Smartphone className="size-3" />
                {t("manager:sandbox.viewportPhone", "Phone")}
              </button>
            </div>

            {mode === "versus" && bots.length >= 2 && (
              <button
                type="button"
                onClick={() => setSplitMode((prev) => !prev)}
                className={clsx(
                  "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors",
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
          </div>
        )}
      </div>

      {bots.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {bots.map((bot) => {
            const freshBot = resolveFreshPlayer(bot)
            const isSelected = primaryBot?.id === bot.id

            return (
              <div
                key={bot.id}
                className={clsx(
                  "inline-flex items-center gap-1 rounded-xl border text-xs transition-all",
                  isSelected
                    ? "border-sky-400/50 bg-sky-500/20 text-white"
                    : "border-white/10 bg-white/[0.04] text-zinc-300 hover:bg-white/[0.08]",
                )}
              >
                <button
                  type="button"
                  onClick={() => onSelectBot(bot.id)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 font-semibold"
                >
                  <Bot className="size-3 text-sky-300" />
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
                  className="mr-1 rounded-lg p-1 text-zinc-400 transition-colors hover:bg-rose-500/20 hover:text-rose-300"
                  title={t("manager:sandbox.removeBot", "Remove bot")}
                >
                  <X className="size-3" />
                </button>
              </div>
            )
          })}
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        {mode === "practice" ? renderPracticeBody() : renderVersusBody()}
      </div>
    </section>
  )
}

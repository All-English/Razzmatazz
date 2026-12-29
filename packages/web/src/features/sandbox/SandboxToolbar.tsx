import * as AlertDialog from "@radix-ui/react-alert-dialog"
import type {
  MinigameManifest,
  MinigameSettingsValues,
  MinigameSettingValue,
} from "@razzia/common/types/game"
import type { SandboxState } from "@razzia/common/types/game/socket"
import MinigameSettingsPanel from "@razzia/web/features/game/components/MinigameSettingsPanel"
import { resolveJoinOrigin } from "@razzia/web/lib/join-url"
import clsx from "clsx"
import {
  ArrowLeft,
  CheckCircle2,
  Columns2,
  FastForward,
  PanelLeftOpen,
  Play,
  Plus,
  QrCode,
  RotateCcw,
  Rows2,
  SlidersHorizontal,
  Square,
  Trophy,
  X,
  XCircle,
  Zap,
} from "lucide-react"
import { QRCodeSVG } from "qrcode.react"
import { useCallback, useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

export type SandboxLayout = "stacked" | "side-by-side"

export type SandboxFocusedPane = "none" | "host" | "player"

interface SandboxToolbarProps {
  manifest: MinigameManifest | null
  state: SandboxState | null
  mode: "versus" | "practice"
  gameSettings: MinigameSettingsValues
  sidebarCollapsed: boolean
  onToggleSidebar: () => void
  onBack: () => void
  layout: SandboxLayout
  onLayoutChange: (_next: SandboxLayout) => void
  focusedPane: SandboxFocusedPane
  onClearFocus: () => void
  onSettingChange: (_settingId: string, _value: MinigameSettingValue) => void
  onModeChange: (_nextMode: "versus" | "practice") => void
  onStartRound: () => void
  onSkipRound: () => void
  onResetSession: () => void
  onPreviewAwards: () => void
  onAddBot: () => void
  onSimulatePractice: (_correct: boolean) => void
  onHostAction: (_type: string, _payload?: unknown) => void
}

export const SandboxToolbar = ({
  manifest,
  state,
  mode,
  gameSettings,
  sidebarCollapsed,
  onToggleSidebar,
  onBack,
  layout,
  onLayoutChange,
  focusedPane,
  onClearFocus,
  onSettingChange,
  onModeChange,
  onStartRound,
  onSkipRound,
  onResetSession,
  onPreviewAwards,
  onAddBot,
  onSimulatePractice,
  onHostAction,
}: SandboxToolbarProps) => {
  const { t } = useTranslation(["manager", "common"])
  const [qrOpen, setQrOpen] = useState(false)
  const [openSettingsGameId, setOpenSettingsGameId] = useState<string | null>(
    null,
  )
  const settingsRef = useRef<HTMLDivElement>(null)

  const settingsOpen =
    openSettingsGameId !== null && openSettingsGameId === manifest?.id

  const closeQr = useCallback(() => setQrOpen(false), [])

  useEffect(() => {
    if (!settingsOpen) {
      return
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpenSettingsGameId(null)
      }
    }

    const handleMouseDown = (event: MouseEvent) => {
      const target = event.target as Node | null

      if (
        target?.isConnected &&
        settingsRef.current &&
        !settingsRef.current.contains(target)
      ) {
        setOpenSettingsGameId(null)
      }
    }

    document.addEventListener("keydown", handleKeyDown)
    document.addEventListener("mousedown", handleMouseDown)

    return () => {
      document.removeEventListener("keydown", handleKeyDown)
      document.removeEventListener("mousedown", handleMouseDown)
    }
  }, [settingsOpen])

  const { joinOrigin: origin, isLocalhost } = resolveJoinOrigin({
    windowOrigin: typeof window === "undefined" ? "" : window.location.origin,
    publicJoinUrl: state?.publicJoinUrl,
    lanIp: state?.lanIp,
  })
  const inviteCode = state?.inviteCode ?? ""
  const joinUrl = inviteCode ? `${origin}?pin=${inviteCode}` : origin
  const phase = state?.phase ?? "idle"
  const isReady = state !== null
  const isActive = phase === "active"
  const supportsVersus = manifest?.supportsVersus ?? false
  const supportsPractice = manifest?.supportsPractice ?? false
  const hasSettings = (manifest?.settings?.length ?? 0) > 0
  const sandboxActions = manifest?.sandboxActions ?? []
  const startLabel =
    phase === "summary" || phase === "awards"
      ? t("manager:sandbox.nextRound", "Next Round")
      : t("manager:sandbox.startRound", "Start Round")

  return (
    <header className="relative z-20 flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-zinc-900/90 px-3 py-2 backdrop-blur-md">
      <div className="flex flex-wrap items-center gap-1.5">
        {sidebarCollapsed && (
          <div className="hidden items-center gap-1.5 lg:flex">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex size-8 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/5 text-zinc-200 transition-colors hover:bg-white/10 hover:text-white"
              title={t("manager:sandbox.backToManager", "Back")}
              aria-label={t("manager:sandbox.backToManager", "Back")}
            >
              <ArrowLeft className="size-3.5" />
            </button>
            <button
              type="button"
              onClick={onToggleSidebar}
              className="inline-flex max-w-44 items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs font-bold text-white transition-colors hover:bg-white/10"
              title={t("manager:sandbox.expandSidebar", "Show games")}
            >
              <PanelLeftOpen className="text-primary size-3.5 shrink-0" />
              <span className="truncate">
                {manifest?.name ??
                  t("manager:sandbox.expandSidebar", "Show games")}
              </span>
            </button>
            <div className="mx-0.5 h-5 w-px bg-white/10" />
          </div>
        )}

        <div className="flex items-center rounded-xl border border-white/10 bg-black/40 p-0.5">
          <button
            type="button"
            disabled={!supportsVersus}
            onClick={() => onModeChange("versus")}
            className={clsx(
              "rounded-lg px-3 py-1.5 text-xs font-bold transition-all",
              mode === "versus"
                ? "bg-primary text-white shadow"
                : "text-zinc-400 hover:text-white",
              !supportsVersus && "cursor-not-allowed opacity-40",
            )}
          >
            {t("manager:sandbox.modeVersus", "Versus")}
          </button>
          <button
            type="button"
            disabled={!supportsPractice}
            onClick={() => onModeChange("practice")}
            className={clsx(
              "rounded-lg px-3 py-1.5 text-xs font-bold transition-all",
              mode === "practice"
                ? "bg-emerald-500 text-white shadow"
                : "text-zinc-400 hover:text-white",
              !supportsPractice && "cursor-not-allowed opacity-40",
            )}
          >
            {t("manager:sandbox.modePractice", "Practice")}
          </button>
        </div>

        <div className="h-6 w-px bg-white/10" />

        {mode === "versus" ? (
          <>
            <button
              type="button"
              disabled={!isReady || isActive}
              onClick={onStartRound}
              className="bg-primary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold text-white shadow transition-all hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Play className="size-3.5 fill-current" />
              {startLabel}
            </button>
            <button
              type="button"
              disabled={!isReady || !isActive}
              onClick={onSkipRound}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <FastForward className="size-3.5" />
              {t("manager:sandbox.skipRound", "Skip Round")}
            </button>
            <button
              type="button"
              disabled={!isReady}
              onClick={onPreviewAwards}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/30 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-200 transition-colors hover:bg-amber-500/25 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Trophy className="size-3.5" />
              {t("manager:sandbox.previewAwards", "Preview Awards")}
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              disabled={!isReady || isActive}
              onClick={onStartRound}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-bold text-white shadow transition-all hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Play className="size-3.5 fill-current" />
              {t("manager:sandbox.startPractice", "Start Practice")}
            </button>
            <button
              type="button"
              disabled={!isReady || !isActive}
              onClick={onSkipRound}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Square className="size-3 fill-current" />
              {t("manager:sandbox.stopPractice", "Stop Practice")}
            </button>
            <button
              type="button"
              disabled={!isReady || !isActive}
              onClick={() => onSimulatePractice(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/30 bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-200 transition-colors hover:bg-emerald-500/25 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <CheckCircle2 className="size-3.5" />
              {t("manager:sandbox.simCorrect", "Simulate Correct")}
            </button>
            <button
              type="button"
              disabled={!isReady || !isActive}
              onClick={() => onSimulatePractice(false)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-400/30 bg-rose-500/15 px-3 py-2 text-xs font-semibold text-rose-200 transition-colors hover:bg-rose-500/25 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <XCircle className="size-3.5" />
              {t("manager:sandbox.simWrong", "Simulate Wrong")}
            </button>
            <button
              type="button"
              disabled={!isReady}
              onClick={onPreviewAwards}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/30 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-200 transition-colors hover:bg-amber-500/25 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Trophy className="size-3.5" />
              {t("manager:sandbox.previewAwards", "Preview Awards")}
            </button>
          </>
        )}

        {sandboxActions.map((action) => (
          <button
            key={action.id}
            type="button"
            disabled={!isReady || !isActive}
            onClick={() => onHostAction(action.id, action.payload)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-violet-400/30 bg-violet-500/15 px-3 py-2 text-xs font-semibold text-violet-200 transition-colors hover:bg-violet-500/25 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Zap className="size-3.5" />
            {action.label}
          </button>
        ))}

        {hasSettings && manifest && (
          <div ref={settingsRef} className="relative">
            <button
              type="button"
              disabled={!isReady}
              aria-expanded={settingsOpen}
              aria-haspopup="dialog"
              onClick={() =>
                setOpenSettingsGameId((prev) =>
                  prev === manifest.id ? null : manifest.id,
                )
              }
              className={clsx(
                "inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40",
                settingsOpen
                  ? "border-amber-400/50 bg-amber-500/20 text-amber-100"
                  : "border-white/15 bg-white/5 text-zinc-200 hover:bg-white/10 hover:text-white",
              )}
            >
              <SlidersHorizontal className="size-3.5" />
              {t("manager:sandbox.settings", "Settings")}
            </button>

            {settingsOpen && (
              <div
                role="dialog"
                aria-label={t("manager:sandbox.settings", "Settings")}
                className="absolute top-full left-0 z-40 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-2xl border border-white/15 bg-zinc-900/95 p-3 shadow-2xl backdrop-blur-xl"
              >
                <MinigameSettingsPanel
                  manifest={manifest}
                  values={gameSettings}
                  onChange={onSettingChange}
                />
              </div>
            )}
          </div>
        )}

        <button
          type="button"
          disabled={!isReady}
          onClick={onResetSession}
          className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-zinc-200 transition-colors hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
        >
          <RotateCcw className="size-3.5" />
          {t("manager:sandbox.resetSession", "Reset Session")}
        </button>

        <button
          type="button"
          disabled={!isReady}
          onClick={onAddBot}
          className="inline-flex items-center gap-1.5 rounded-xl border border-sky-400/30 bg-sky-500/15 px-3 py-2 text-xs font-semibold text-sky-200 transition-colors hover:bg-sky-500/25 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Plus className="size-3.5" />
          {t("manager:sandbox.addBot", "Add Bot")}
        </button>
      </div>

      <div className="flex items-center gap-2">
        <div
          className="hidden items-center rounded-xl border border-white/10 bg-black/40 p-0.5 lg:inline-flex"
          role="group"
        >
          <button
            type="button"
            onClick={() => {
              onLayoutChange("stacked")
              onClearFocus()
            }}
            aria-pressed={focusedPane === "none" && layout === "stacked"}
            title={t("manager:sandbox.layoutStacked", "Stacked")}
            aria-label={t("manager:sandbox.layoutStacked", "Stacked")}
            className={clsx(
              "inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors",
              focusedPane === "none" && layout === "stacked"
                ? "bg-white/15 text-white"
                : "text-zinc-400 hover:text-white",
            )}
          >
            <Rows2 className="size-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              onLayoutChange("side-by-side")
              onClearFocus()
            }}
            aria-pressed={focusedPane === "none" && layout === "side-by-side"}
            title={t("manager:sandbox.layoutSideBySide", "Side-by-side")}
            aria-label={t("manager:sandbox.layoutSideBySide", "Side-by-side")}
            className={clsx(
              "inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors",
              focusedPane === "none" && layout === "side-by-side"
                ? "bg-white/15 text-white"
                : "text-zinc-400 hover:text-white",
            )}
          >
            <Columns2 className="size-3.5" />
          </button>
        </div>

        {state && (
          <div className="hidden items-center gap-2 rounded-xl border border-white/10 bg-black/30 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-300 sm:flex">
            <span className="text-zinc-500 uppercase">
              {t("manager:sandbox.phaseLabel", "Phase")}
            </span>
            <span className="rounded bg-white/10 px-1.5 py-0.5 text-white uppercase">
              {phase}
            </span>
            <span className="text-zinc-500">•</span>
            <span className="text-white tabular-nums">
              {t("manager:sandbox.roundLabel", {
                defaultValue: "R{{round}}",
                round: state.roundNumber,
              })}
            </span>
          </div>
        )}

        <AlertDialog.Root open={qrOpen} onOpenChange={setQrOpen}>
          <AlertDialog.Trigger asChild>
            <button
              type="button"
              disabled={!inviteCode}
              className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-bold text-white transition-colors hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-40"
              title={t(
                "manager:sandbox.scanToJoin",
                "Scan with a real phone to test touch UX",
              )}
            >
              <QrCode className="text-primary size-4" />
              <span className="text-[10px] tracking-wider text-zinc-300 uppercase">
                {t("manager:sandbox.pinLabel", "PIN")}
              </span>
              <span className="text-primary font-mono text-sm tracking-widest">
                {inviteCode || "----"}
              </span>
            </button>
          </AlertDialog.Trigger>

          <AlertDialog.Portal>
            <AlertDialog.Overlay
              onClick={closeQr}
              className="animate-fade-in fixed inset-0 z-50 bg-black/75 backdrop-blur-sm"
            />
            <AlertDialog.Content
              onEscapeKeyDown={closeQr}
              className="animate-scale-in fixed top-1/2 left-1/2 z-50 flex w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-4 rounded-3xl bg-white p-7 text-center text-gray-900 shadow-2xl"
            >
              <button
                type="button"
                onClick={closeQr}
                aria-label={t("common:close", "Close")}
                className="absolute -top-3 -right-3 rounded-full bg-white p-2 text-gray-700 shadow-lg transition-colors hover:bg-gray-100"
              >
                <X className="size-5" />
              </button>

              <AlertDialog.Title className="text-xl font-bold">
                {t("manager:sandbox.qrTitle", "Join Sandbox on a Device")}
              </AlertDialog.Title>
              <AlertDialog.Description className="text-xs text-gray-500">
                {t(
                  "manager:sandbox.qrDesc",
                  "Scan this QR code or enter the PIN to test real touch controls live.",
                )}
              </AlertDialog.Description>

              <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-inner">
                <QRCodeSVG value={joinUrl} className="size-56 sm:size-64" />
              </div>

              <div>
                <p className="text-[11px] font-bold tracking-wider text-gray-400 uppercase">
                  {t("manager:sandbox.pinLabel", "PIN")}
                </p>
                <p className="text-primary font-mono text-4xl font-black tracking-widest">
                  {inviteCode}
                </p>
                <p className="mt-1 font-mono text-xs break-all text-gray-500">
                  {joinUrl}
                </p>
              </div>

              {isLocalhost && (
                <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-snug text-amber-800">
                  {t(
                    "manager:sandbox.localhostHint",
                    "Open the manager using your LAN IP address instead of localhost so mobile devices can connect.",
                  )}
                </p>
              )}
            </AlertDialog.Content>
          </AlertDialog.Portal>
        </AlertDialog.Root>
      </div>
    </header>
  )
}

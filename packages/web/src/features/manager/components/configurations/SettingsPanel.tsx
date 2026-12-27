import * as Select from "@radix-ui/react-select"
import LanguageSwitcher from "@razzia/web/components/LanguageSwitcher"
import GithubIcon from "@razzia/web/components/GithubIcon"
import { useSocket } from "@razzia/web/features/game/contexts/socket-context"
import { useManagerApi } from "@razzia/web/features/manager/contexts/manager-api-context"
import {
  Database,
  ExternalLink,
  Globe,
  LogOut,
  ShieldAlert,
  SunMoon,
  Wifi,
} from "lucide-react"
import { type KeyboardEvent, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

interface Props {
  theme: "system" | "light" | "dark"
  onChangeTheme: (_theme: "system" | "light" | "dark") => void
}

const SettingsPanel = ({ theme, onChangeTheme }: Props) => {
  const { t } = useTranslation()
  const { isConnected } = useSocket()
  const {
    mode,
    workspaceCode,
    socketAuthenticated,
    socketAuthFailed,
    signInWithWorkspace,
    createWorkspace,
    signOut,
    updateSettings,
  } = useManagerApi()
  const [showSwitchForm, setShowSwitchForm] = useState(false)
  const [switchMode, setSwitchMode] = useState<"signin" | "create">("signin")
  const [syncCode, setSyncCode] = useState("")
  const [pin, setPin] = useState("")
  const [isSubmitting, setIsSubmitting] = useState(false)

  const handleWorkspaceSubmit = async () => {
    if (isSubmitting) {
      return
    }

    const trimmedCode = syncCode.trim()

    if (!trimmedCode) {
      toast.error(t("errors:manager.invalidSyncCode"))

      return
    }

    setIsSubmitting(true)

    try {
      const result =
        switchMode === "create"
          ? await createWorkspace(trimmedCode, pin.trim())
          : await signInWithWorkspace(trimmedCode, pin.trim())

      if (!result.ok) {
        toast.error(t(result.errorKey, result.message ?? result.errorKey))

        return
      }

      toast.success(
        switchMode === "create"
          ? t("manager:workspace.created")
          : t("manager:workspace.switched"),
      )
      setSyncCode("")
      setPin("")
      setShowSwitchForm(false)
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleWorkspaceKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      void handleWorkspaceSubmit()
    }
  }

  let connectionLabel = t("manager:settings.disconnected")
  let connectionColorClass = "text-red-600 dark:text-red-400"
  let connectionIconClass = "text-red-500"

  if (isConnected && socketAuthenticated) {
    connectionLabel = t("manager:settings.connected")
    connectionColorClass = "text-emerald-600 dark:text-emerald-400"
    connectionIconClass = "text-emerald-500"
  } else if (isConnected && !socketAuthFailed) {
    connectionLabel = t("manager:settings.authenticating")
    connectionColorClass = "text-amber-600 dark:text-amber-400"
    connectionIconClass = "text-amber-500"
  } else if (mode === "convex") {
    connectionLabel = t("manager:settings.offline")
  }

  let workspaceSubmitLabel = t("manager:workspace.signIn")

  if (switchMode === "create") {
    workspaceSubmitLabel = isSubmitting
      ? t("manager:workspace.creating")
      : t("manager:workspace.createAction")
  } else if (isSubmitting) {
    workspaceSubmitLabel = t("manager:workspace.signingIn")
  }

  const THEMES = [
    { code: "system", label: t("manager:settings.themeOptions.system") },
    { code: "light", label: t("manager:settings.themeOptions.light") },
    { code: "dark", label: t("manager:settings.themeOptions.dark") },
  ]

  return (
    <div className="flex h-full flex-1 flex-col overflow-y-auto bg-white p-4 select-none sm:p-8 dark:bg-zinc-950">
      {/* Header */}
      <div className="mb-6 border-b border-gray-100 pb-4 dark:border-zinc-800">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-zinc-100">
          {t("manager:nav.settings")}
        </h1>
        <p className="text-sm text-gray-500 dark:text-zinc-400">
          {t("manager:settings.subtitle")}
        </p>
      </div>

      {/* Settings Grid */}
      <div className="max-w-2xl space-y-6">
        {/* Language Switcher Setting */}
        <div className="flex items-center justify-between rounded-xl border border-gray-200 bg-gray-50/30 p-5 transition-all dark:border-zinc-800 dark:bg-zinc-900/20">
          <div className="flex gap-3">
            <Globe className="mt-0.5 size-5 text-gray-400 dark:text-zinc-500" />
            <div>
              <p className="font-semibold text-gray-900 dark:text-zinc-100">
                Language / 언어 / 言語
              </p>
              <p className="mt-0.5 text-xs text-gray-500 dark:text-zinc-400">
                {t("manager:settings.selectLanguage")}
              </p>
            </div>
          </div>
          <div>
            <LanguageSwitcher
              onLanguageChange={(lang) => {
                void updateSettings({ language: lang }).catch(
                  (err: unknown) => {
                    toast.error(
                      t(
                        err instanceof Error
                          ? err.message
                          : "errors:invalidRequest",
                      ),
                    )
                  },
                )
              }}
            />
          </div>
        </div>

        {/* Theme Setting */}
        <div className="flex items-center justify-between rounded-xl border border-gray-200 bg-gray-50/30 p-5 transition-all dark:border-zinc-800 dark:bg-zinc-900/20">
          <div className="flex gap-3">
            <SunMoon className="mt-0.5 size-5 text-gray-400 dark:text-zinc-500" />
            <div>
              <p className="font-semibold text-gray-900 dark:text-zinc-100">
                {t("manager:settings.theme")}
              </p>
              <p className="mt-0.5 text-xs text-gray-500 dark:text-zinc-400">
                {t("manager:settings.selectTheme")}
              </p>
            </div>
          </div>
          <div>
            <Select.Root
              value={theme}
              onValueChange={(val) =>
                onChangeTheme(val as "system" | "light" | "dark")
              }
            >
              <Select.Trigger className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm font-semibold text-gray-600 hover:border-gray-300 focus:outline-none dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-zinc-700">
                <SunMoon className="size-4 text-gray-500 dark:text-zinc-400" />
                <Select.Value />
              </Select.Trigger>

              <Select.Portal>
                <Select.Content
                  position="popper"
                  sideOffset={4}
                  className="z-50 min-w-32 overflow-hidden rounded-lg border border-gray-200 bg-white shadow-md dark:border-zinc-800 dark:bg-zinc-900"
                >
                  <Select.Viewport className="p-1">
                    {THEMES.map((item) => (
                      <Select.Item
                        key={item.code}
                        value={item.code}
                        className="flex cursor-pointer items-center rounded-sm px-3 py-1.5 text-sm text-gray-700 outline-none hover:bg-gray-100 focus:bg-gray-100 data-[state=checked]:font-semibold dark:text-zinc-300 dark:hover:bg-zinc-800 dark:focus:bg-zinc-800"
                      >
                        <Select.ItemText>{item.label}</Select.ItemText>
                      </Select.Item>
                    ))}
                  </Select.Viewport>
                </Select.Content>
              </Select.Portal>
            </Select.Root>
          </div>
        </div>

        {/* Cloud Workspace Card (Convex mode only) */}
        {mode === "convex" && (
          <div className="space-y-4 rounded-xl border border-gray-200 bg-gray-50/30 p-5 transition-all dark:border-zinc-800 dark:bg-zinc-900/20">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex gap-3">
                <Database className="text-primary mt-0.5 size-5 shrink-0" />
                <div>
                  <p className="font-semibold text-gray-900 dark:text-zinc-100">
                    {t("manager:settings.workspaceCardTitle")}
                  </p>
                  <p className="mt-0.5 text-xs text-gray-500 dark:text-zinc-400">
                    {t("manager:settings.workspaceCardSubtitle")}
                  </p>
                  {workspaceCode && (
                    <p className="mt-1.5 text-xs text-gray-600 dark:text-zinc-300">
                      {t("manager:settings.workspaceCode")}:{" "}
                      <span className="font-mono font-semibold text-gray-900 dark:text-zinc-100">
                        {workspaceCode}
                      </span>
                    </p>
                  )}
                </div>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowSwitchForm((prev) => !prev)}
                  className="cursor-pointer rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:border-gray-300 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:border-zinc-700"
                >
                  {showSwitchForm
                    ? t("manager:settings.cancelSwitch")
                    : t("manager:settings.switchWorkspace")}
                </button>
                <button
                  type="button"
                  onClick={signOut}
                  className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50 dark:border-red-900/50 dark:bg-zinc-900 dark:text-red-400 dark:hover:bg-red-950/30"
                >
                  <LogOut className="size-3.5" />
                  <span>{t("manager:settings.signOut")}</span>
                </button>
              </div>
            </div>

            {showSwitchForm && (
              <div className="space-y-3 border-t border-gray-100 pt-4 dark:border-zinc-800">
                <div className="grid max-w-xs grid-cols-2 gap-1 rounded-lg bg-gray-100 p-1 dark:bg-zinc-900">
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => setSwitchMode("signin")}
                    className={`cursor-pointer rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                      switchMode === "signin"
                        ? "bg-white text-gray-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100"
                        : "text-gray-500 hover:text-gray-700 dark:text-zinc-400 dark:hover:text-zinc-200"
                    }`}
                  >
                    {t("manager:workspace.tabSignIn")}
                  </button>
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => setSwitchMode("create")}
                    className={`cursor-pointer rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                      switchMode === "create"
                        ? "bg-white text-gray-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100"
                        : "text-gray-500 hover:text-gray-700 dark:text-zinc-400 dark:hover:text-zinc-200"
                    }`}
                  >
                    {t("manager:workspace.tabCreate")}
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-gray-600 dark:text-zinc-400">
                      {t("manager:workspace.syncCodeLabel")}
                    </label>
                    <input
                      type="text"
                      autoComplete="username"
                      value={syncCode}
                      disabled={isSubmitting}
                      onChange={(e) => setSyncCode(e.target.value)}
                      onKeyDown={handleWorkspaceKeyDown}
                      placeholder={t("manager:workspace.syncCodePlaceholder")}
                      className="focus:border-primary w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 outline-none dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-gray-600 dark:text-zinc-400">
                      {t("manager:workspace.pinLabel")}
                    </label>
                    <input
                      type="password"
                      inputMode="numeric"
                      maxLength={4}
                      autoComplete={
                        switchMode === "create"
                          ? "new-password"
                          : "current-password"
                      }
                      value={pin}
                      disabled={isSubmitting}
                      onChange={(e) => setPin(e.target.value)}
                      onKeyDown={handleWorkspaceKeyDown}
                      placeholder={t("manager:workspace.pinPlaceholder")}
                      className="focus:border-primary w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 outline-none dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                    />
                  </div>
                </div>

                {switchMode === "create" && (
                  <p className="text-xs text-gray-500 dark:text-zinc-400">
                    {t("manager:workspace.pinHint")}
                  </p>
                )}

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => void handleWorkspaceSubmit()}
                    className="bg-primary hover:bg-primary/90 cursor-pointer rounded-lg px-4 py-2 text-xs font-semibold text-white transition-colors disabled:opacity-60"
                  >
                    {workspaceSubmitLabel}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* GitHub Link */}
        <a
          href="https://github.com/All-English/Razzmatazz"
          target="_blank"
          rel="noopener noreferrer"
          className="group flex items-center justify-between rounded-xl border border-gray-200 bg-gray-50/30 p-5 transition-all hover:bg-gray-50/80 dark:border-zinc-800 dark:bg-zinc-900/20 dark:hover:bg-zinc-900/40"
        >
          <div className="flex gap-3">
            <GithubIcon
              size={20}
              className="mt-0.5 text-gray-400 transition-colors group-hover:text-gray-600 dark:text-zinc-500 dark:group-hover:text-zinc-300"
            />
            <div>
              <p className="group-hover:text-primary font-semibold text-gray-900 transition-colors dark:text-zinc-100">
                {t("manager:settings.githubRepository", "GitHub Repository")}
              </p>
              <p className="mt-0.5 text-xs text-gray-500 dark:text-zinc-400">
                {t(
                  "manager:settings.githubSubtitle",
                  "View the source code and contribute",
                )}
              </p>
            </div>
          </div>
          <ExternalLink className="size-4 text-gray-400 transition-colors group-hover:text-gray-500 dark:text-zinc-600 dark:group-hover:text-zinc-400" />
        </a>

        {/* System Status Setting */}
        <div className="space-y-4 rounded-xl border border-gray-200 bg-gray-50/30 p-5 dark:border-zinc-800 dark:bg-zinc-900/20">
          <h2 className="flex items-center gap-2 text-sm font-bold text-gray-900 dark:text-zinc-100">
            <ShieldAlert className="size-4 text-gray-400 dark:text-zinc-500" />
            <span>{t("manager:settings.systemInfo")}</span>
          </h2>

          <div className="grid grid-cols-1 gap-4 border-t border-gray-100 pt-3 text-sm sm:grid-cols-2 dark:border-zinc-800">
            <div className="space-y-1">
              <span className="text-xs font-semibold tracking-wider text-gray-400 uppercase dark:text-zinc-500">
                {t("manager:settings.storageMode")}
              </span>
              <div className="flex items-center gap-2 font-medium text-gray-700 dark:text-zinc-300">
                <Database className="text-primary size-4" />
                <span>
                  {mode === "convex"
                    ? t("manager:settings.convexWorkspace")
                    : t("manager:settings.localServer")}
                </span>
              </div>
              {mode === "convex" && workspaceCode && (
                <div className="text-xs text-gray-500 dark:text-zinc-400">
                  {t("manager:settings.workspaceCode")}:{" "}
                  <span className="font-mono font-semibold text-gray-700 dark:text-zinc-200">
                    {workspaceCode}
                  </span>
                </div>
              )}
            </div>

            <div className="space-y-1">
              <span className="text-xs font-semibold tracking-wider text-gray-400 uppercase dark:text-zinc-500">
                {t("manager:settings.gameServerConnection")}
              </span>
              <div className="flex items-center gap-2 font-medium">
                <Wifi className={`size-4 ${connectionIconClass}`} />
                <span className={connectionColorClass}>{connectionLabel}</span>
              </div>
            </div>

            <div className="space-y-1">
              <span className="text-xs font-semibold tracking-wider text-gray-400 uppercase dark:text-zinc-500">
                {t("manager:settings.appVersion")}
              </span>
              <div className="font-medium text-gray-700 dark:text-zinc-300">
                v{__APP_VERSION__}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

export default SettingsPanel

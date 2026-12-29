import type { MinigameManifest } from "@razzia/common/types/game"
import AwardBadgeIcon from "@razzia/web/components/AwardBadgeIcon"
import clsx from "clsx"
import { ArrowLeft, FlaskConical, PanelLeftClose } from "lucide-react"
import { useTranslation } from "react-i18next"

interface SandboxSidebarProps {
  manifests: MinigameManifest[]
  selectedId: string
  collapsed?: boolean
  onToggleCollapse?: () => void
  onSelect: (_manifest: MinigameManifest) => void
  onBack: () => void
}

export const SandboxSidebar = ({
  manifests,
  selectedId,
  collapsed = false,
  onToggleCollapse,
  onSelect,
  onBack,
}: SandboxSidebarProps) => {
  const { t } = useTranslation(["manager"])

  return (
    <aside
      className={clsx(
        "flex w-full shrink-0 flex-col border-b border-white/10 bg-zinc-950/90 lg:w-68 lg:border-r lg:border-b-0",
        collapsed && "lg:hidden",
      )}
    >
      <div className="flex items-center justify-between gap-2 border-b border-white/10 px-3 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <div className="bg-primary/20 text-primary border-primary/30 flex size-8 shrink-0 items-center justify-center rounded-xl border">
            <FlaskConical className="size-4" />
          </div>
          <div className="min-w-0">
            <h1 className="truncate text-sm font-bold text-white">
              {t("manager:sandbox.title", "Mini-Game Sandbox")}
            </h1>
            <p className="truncate text-[10px] text-zinc-400">
              {t("manager:sandbox.subtitle", "Isolated live preview")}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 py-1.5 text-xs font-semibold text-zinc-200 transition-colors hover:bg-white/10 hover:text-white"
            title={t("manager:sandbox.backToManager", "Back")}
          >
            <ArrowLeft className="size-3.5" />
            <span className="hidden sm:inline lg:hidden xl:inline">
              {t("manager:sandbox.backToManager", "Back")}
            </span>
          </button>
          {onToggleCollapse && (
            <button
              type="button"
              onClick={onToggleCollapse}
              className="hidden shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/5 p-1.5 text-zinc-300 transition-colors hover:bg-white/10 hover:text-white lg:inline-flex"
              title={t("manager:sandbox.collapseSidebar", "Hide games")}
              aria-label={t("manager:sandbox.collapseSidebar", "Hide games")}
            >
              <PanelLeftClose className="size-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-2 overflow-x-auto p-3 lg:flex-1 lg:overflow-x-hidden lg:overflow-y-auto">
        <p className="px-1 text-[10px] font-bold tracking-wider text-zinc-500 uppercase">
          {t("manager:sandbox.gamesLabel", "Registered Mini-Games")} (
          {manifests.length})
        </p>

        {manifests.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/15 bg-white/5 p-4 text-center text-xs text-zinc-400">
            {t(
              "manager:sandbox.noGames",
              "No mini-games are registered in client-registry.ts yet.",
            )}
          </div>
        ) : (
          <div className="flex flex-row gap-2 lg:flex-col">
            {manifests.map((manifest) => {
              const isSelected = manifest.id === selectedId

              return (
                <button
                  key={manifest.id}
                  type="button"
                  onClick={() => onSelect(manifest)}
                  className={clsx(
                    "flex min-w-[220px] flex-col gap-2 rounded-xl border p-3 text-left transition-all lg:min-w-0",
                    isSelected
                      ? "border-primary bg-primary/10 shadow-primary/10 shadow-lg"
                      : "border-white/10 bg-white/[0.03] hover:border-white/20 hover:bg-white/[0.06]",
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      {manifest.icon && (
                        <AwardBadgeIcon
                          icon={manifest.icon}
                          className="shrink-0 text-xl leading-none"
                          imgClassName="h-6 w-6 shrink-0"
                        />
                      )}
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-white">
                          {manifest.name}
                        </p>
                        <p className="truncate font-mono text-[10px] text-zinc-400">
                          {manifest.id}
                        </p>
                      </div>
                    </div>
                    {manifest.devOnly && (
                      <span className="shrink-0 rounded-md border border-amber-400/40 bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-amber-300 uppercase">
                        {t("manager:sandbox.devBadge", "DEV")}
                      </span>
                    )}
                  </div>

                  <p className="line-clamp-2 text-xs leading-snug text-zinc-400">
                    {manifest.description}
                  </p>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded-md bg-white/10 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-200 uppercase">
                      {manifest.kind === "persistent"
                        ? t("manager:sandbox.kindPersistent", "Persistent")
                        : t("manager:sandbox.kindIntermission", "Intermission")}
                    </span>
                    {manifest.supportsVersus && (
                      <span className="rounded-md border border-orange-400/30 bg-orange-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-orange-200">
                        {t("manager:sandbox.modeVersus", "Versus")}
                      </span>
                    )}
                    {manifest.supportsPractice && (
                      <span className="rounded-md border border-emerald-400/30 bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-200">
                        {t("manager:sandbox.modePractice", "Practice")}
                      </span>
                    )}
                  </div>
                </button>
              )
            })}
          </div>
        )}
      </div>
    </aside>
  )
}

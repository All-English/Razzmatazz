import * as AlertDialog from "@radix-ui/react-alert-dialog"
import type {
  LobbyPollKind,
  LobbyPollOptionInput,
  MinigameManifest,
} from "@razzia/common/types/game"
import clsx from "clsx"
import { BarChart3, Check, Gamepad2, Swords, X } from "lucide-react"
import { useMemo, useState } from "react"
import { useTranslation } from "react-i18next"

interface LobbyPollModalProps {
  open: boolean
  onOpenChange: (_open: boolean) => void
  versusGames: MinigameManifest[]
  partyMixCount: number
  onStartPoll: (_payload: {
    kind: LobbyPollKind
    title: string
    options: LobbyPollOptionInput[]
  }) => void
}

const LobbyPollModal = ({
  open,
  onOpenChange,
  versusGames,
  partyMixCount,
  onStartPoll,
}: LobbyPollModalProps) => {
  const { t } = useTranslation()
  const [tab, setTab] = useState<LobbyPollKind>("mode")
  const [uncheckedIds, setUncheckedIds] = useState<Set<string>>(() => new Set())

  const modeOptions = useMemo<LobbyPollOptionInput[]>(() => {
    if (versusGames.length > 0) {
      return [
        {
          id: "mode:versus-classic",
          label: t("game:lobby.pollOptionVersusClassic", "Versus (Classic)"),
        },
        {
          id: "mode:versus-minigames",
          label: t(
            "game:lobby.pollOptionVersusMinigames",
            "Versus + Mini-Games",
          ),
        },
        {
          id: "mode:practice",
          label: t("game:lobby.pollOptionPractice", "Practice"),
        },
        {
          id: "mode:race",
          label: t("game:lobby.pollOptionRace", "Race"),
        },
      ]
    }

    return [
      {
        id: "mode:versus",
        label: t("game:lobby.pollOptionVersus", "Versus"),
      },
      {
        id: "mode:practice",
        label: t("game:lobby.pollOptionPractice", "Practice"),
      },
      {
        id: "mode:race",
        label: t("game:lobby.pollOptionRace", "Race"),
      },
    ]
  }, [versusGames.length, t])

  const minigameOptions = useMemo<LobbyPollOptionInput[]>(() => {
    if (versusGames.length === 0) {
      return []
    }

    const items: LobbyPollOptionInput[] = versusGames.map((game) => ({
      id: `minigame:${game.id}`,
      label: game.name,
    }))

    if (partyMixCount > 0) {
      items.push({
        id: "minigame:random",
        label: t("game:lobby.partyMix", "Party Mix (Random)"),
      })
    }

    items.push({
      id: "minigame:none",
      label: t("game:lobby.minigameNone", "None (Classic)"),
    })

    return items
  }, [versusGames, partyMixCount, t])

  const activeOptions = tab === "mode" ? modeOptions : minigameOptions
  const selectedOptions = activeOptions.filter(
    (option) => !uncheckedIds.has(option.id),
  )
  const canSend = selectedOptions.length >= 2

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setUncheckedIds(new Set())
    }

    onOpenChange(nextOpen)
  }

  const handleToggleOption = (optionId: string) => {
    setUncheckedIds((prev) => {
      const next = new Set(prev)

      if (next.has(optionId)) {
        next.delete(optionId)
      } else {
        next.add(optionId)
      }

      return next
    })
  }

  const handleSend = () => {
    if (!canSend) {
      return
    }

    const title =
      tab === "mode"
        ? t("game:lobby.pollTitleMode", "Vote: Game Mode")
        : t("game:lobby.pollTitleMinigame", "Vote: Mini-Game")

    onStartPoll({
      kind: tab,
      title,
      options: selectedOptions,
    })
    setUncheckedIds(new Set())
    onOpenChange(false)
  }

  return (
    <AlertDialog.Root open={open} onOpenChange={handleOpenChange}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="animate-fade-in fixed inset-0 z-50 bg-black/70 backdrop-blur-sm" />
        <AlertDialog.Content className="animate-scale-in fixed top-1/2 left-1/2 z-50 flex max-h-[85vh] w-[94vw] max-w-lg -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-3xl border border-white/15 bg-slate-900 text-white shadow-2xl">
          {/* Header */}
          <div className="flex items-start justify-between gap-4 border-b border-white/10 bg-slate-950/60 px-5 py-4">
            <div className="flex items-center gap-3">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-amber-400/30 bg-amber-400/15 text-amber-300">
                <BarChart3 className="size-5" />
              </div>
              <div>
                <AlertDialog.Title className="text-lg font-black text-white">
                  {t("game:lobby.pollModalTitle", "Poll the Class")}
                </AlertDialog.Title>
                <AlertDialog.Description className="text-xs font-medium text-white/60">
                  {t(
                    "game:lobby.pollModalSubtitle",
                    "Ask students what they want to play next. You stay in control.",
                  )}
                </AlertDialog.Description>
              </div>
            </div>

            <button
              type="button"
              onClick={() => handleOpenChange(false)}
              className="rounded-full bg-white/10 p-2 text-white/75 transition-colors hover:bg-white/20 hover:text-white"
              aria-label={t("common:close", "Close")}
            >
              <X className="size-5" />
            </button>
          </div>

          {/* Preset Tabs */}
          <div className="flex items-center gap-2 border-b border-white/10 px-5 py-3">
            <button
              type="button"
              onClick={() => setTab("mode")}
              className={clsx(
                "flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition-all",
                tab === "mode"
                  ? "bg-primary text-white shadow-md"
                  : "bg-white/5 text-white/70 hover:bg-white/10 hover:text-white",
              )}
            >
              <Swords className="size-4" />
              <span>{t("game:lobby.pollTabMode", "Game Mode")}</span>
            </button>
            <button
              type="button"
              onClick={() => setTab("minigame")}
              className={clsx(
                "flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition-all",
                tab === "minigame"
                  ? "bg-primary text-white shadow-md"
                  : "bg-white/5 text-white/70 hover:bg-white/10 hover:text-white",
              )}
            >
              <Gamepad2 className="size-4" />
              <span>{t("game:lobby.pollTabMinigame", "Mini-Game")}</span>
            </button>
          </div>

          {/* Options Checklist */}
          <div className="min-h-0 flex-1 overflow-y-auto p-5">
            {activeOptions.length === 0 ? (
              <p className="rounded-2xl border border-amber-300/20 bg-amber-400/10 p-4 text-center text-sm font-medium text-amber-100">
                {t(
                  "game:lobby.pollNoMinigamesHint",
                  "Install at least one Versus mini-game to run a Mini-Game poll.",
                )}
              </p>
            ) : (
              <div className="flex flex-col gap-2">
                {activeOptions.map((option) => {
                  const checked = !uncheckedIds.has(option.id)

                  return (
                    <label
                      key={option.id}
                      className={clsx(
                        "flex cursor-pointer items-center gap-3 rounded-xl border px-4 py-3 text-sm font-bold transition-all select-none",
                        checked
                          ? "border-amber-400/40 bg-amber-400/10 text-white"
                          : "border-white/10 bg-white/5 text-white/60 hover:bg-white/10",
                      )}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => handleToggleOption(option.id)}
                        className="sr-only"
                      />
                      <span
                        className={clsx(
                          "flex size-5 shrink-0 items-center justify-center rounded-md border transition-colors",
                          checked
                            ? "border-amber-400 bg-amber-400 text-slate-950"
                            : "border-white/30 bg-transparent",
                        )}
                      >
                        {checked && <Check className="size-3.5 stroke-[3]" />}
                      </span>
                      <span className="truncate">{option.label}</span>
                    </label>
                  )
                })}

                {!canSend && (
                  <p className="pt-1 text-xs font-semibold text-rose-300">
                    {t(
                      "game:lobby.pollMinOptionsHint",
                      "Select at least 2 options to start a poll.",
                    )}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="flex items-center justify-end gap-2.5 border-t border-white/10 bg-slate-950/50 px-5 py-3">
            <AlertDialog.Cancel asChild>
              <button
                type="button"
                className="cursor-pointer rounded-xl border border-white/15 bg-white/10 px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-white/20"
              >
                {t("game:cancel", "Cancel")}
              </button>
            </AlertDialog.Cancel>
            <button
              type="button"
              onClick={handleSend}
              disabled={!canSend}
              className={clsx(
                "rounded-xl px-5 py-2 text-sm font-black transition-all",
                canSend
                  ? "cursor-pointer bg-amber-400 text-slate-950 shadow-md hover:brightness-105 active:scale-95"
                  : "cursor-not-allowed bg-white/10 text-white/30",
              )}
            >
              {t("game:lobby.sendPoll", "Send Poll")}
            </button>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  )
}

export default LobbyPollModal

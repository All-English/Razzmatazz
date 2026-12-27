import * as AlertDialog from "@radix-ui/react-alert-dialog"
import {
  BUILTIN_ACCESSORIES,
  BUILTIN_AVATARS,
  type AvatarCategory,
  getAvatarById,
  pickRandomAccessoryId,
  pickRandomAvatarId,
} from "@razzia/common/avatars"
import { EVENTS } from "@razzia/common/constants"
import AvatarCharacter from "@razzia/web/components/AvatarCharacter"
import { useSocket } from "@razzia/web/features/game/contexts/socket-context"
import { usePlayerStore } from "@razzia/web/features/game/stores/player"
import clsx from "clsx"
import { Check, Shuffle, Sparkles, UserRound, X } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"

interface AvatarPickerModalProps {
  open: boolean
  onOpenChange: (_open: boolean) => void
  onDoneAndReady?: () => void
}

type PickerTab = "characters" | "accessories"
type CategoryFilter = "all" | AvatarCategory

const AvatarPickerModal = ({
  open,
  onOpenChange,
  onDoneAndReady,
}: AvatarPickerModalProps) => {
  const { t } = useTranslation()
  const { socket } = useSocket()
  const { gameId, player, setPlayer } = usePlayerStore()
  const [tab, setTab] = useState<PickerTab>("characters")
  const [category, setCategory] = useState<CategoryFilter>("all")

  const currentAvatar = player?.avatar ?? BUILTIN_AVATARS[0].id
  const currentAccessory = player?.accessory ?? "none"
  const activeDef = getAvatarById(currentAvatar)

  const filteredAvatars =
    category === "all"
      ? BUILTIN_AVATARS
      : BUILTIN_AVATARS.filter((item) => item.category === category)

  const hasMultipleCategories =
    new Set(BUILTIN_AVATARS.map((item) => item.category)).size > 1

  const applySelection = (next: { avatar?: string; accessory?: string }) => {
    setPlayer({
      ...player,
      ...(next.avatar !== undefined ? { avatar: next.avatar } : {}),
      ...(next.accessory !== undefined ? { accessory: next.accessory } : {}),
    })

    if (gameId) {
      socket.emit(EVENTS.PLAYER.UPDATE_AVATAR, {
        gameId,
        data: next,
      })
    }
  }

  const handleRandomize = () => {
    const nextAvatar = pickRandomAvatarId([currentAvatar])
    const nextAccessory = pickRandomAccessoryId(true)
    applySelection({ avatar: nextAvatar, accessory: nextAccessory })
  }

  return (
    <AlertDialog.Root open={open} onOpenChange={onOpenChange}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="animate-fade-in fixed inset-0 z-50 bg-black/70 backdrop-blur-sm" />
        <AlertDialog.Content className="animate-scale-in fixed top-1/2 left-1/2 z-50 flex max-h-[88vh] w-[94vw] max-w-2xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-3xl border border-white/15 bg-slate-900 text-white shadow-2xl">
          {/* Header with live animated preview */}
          <div className="flex items-center justify-between gap-4 border-b border-white/10 bg-slate-950/60 px-5 py-4">
            <div className="flex items-center gap-4">
              <div className="flex size-22 shrink-0 items-center justify-center rounded-2xl border border-white/15 bg-slate-800/80 shadow-inner">
                <AvatarCharacter
                  avatar={currentAvatar}
                  accessory={currentAccessory}
                  size={78}
                  pose="celebrate"
                />
              </div>
              <div className="min-w-0">
                <AlertDialog.Title className="text-xl font-black text-white">
                  {t("game:avatar.pickerTitle", "Customize Your Character")}
                </AlertDialog.Title>
                <AlertDialog.Description className="text-sm font-semibold text-amber-300">
                  {activeDef.name}
                  {player?.username ? ` · ${player.username}` : ""}
                </AlertDialog.Description>
                <button
                  type="button"
                  onClick={handleRandomize}
                  className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/10 px-3 py-1 text-xs font-bold text-white transition-colors hover:bg-white/20 active:scale-95"
                >
                  <Shuffle className="size-3.5" />
                  <span>{t("game:avatar.randomize", "Randomize")}</span>
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="rounded-full bg-white/10 p-2 text-white/75 transition-colors hover:bg-white/20 hover:text-white"
              aria-label={t("common:close", "Close")}
            >
              <X className="size-5" />
            </button>
          </div>

          {/* Primary Tabs */}
          <div
            role="tablist"
            className="flex items-center gap-2 border-b border-white/10 px-5 py-3"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === "characters"}
              onClick={() => setTab("characters")}
              className={clsx(
                "flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition-all",
                tab === "characters"
                  ? "bg-primary text-slate-950 shadow-md"
                  : "bg-white/5 text-white/70 hover:bg-white/10 hover:text-white",
              )}
            >
              <UserRound className="size-4" />
              <span>{t("game:avatar.charactersTab", "Characters")}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "accessories"}
              onClick={() => setTab("accessories")}
              className={clsx(
                "flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition-all",
                tab === "accessories"
                  ? "bg-primary text-slate-950 shadow-md"
                  : "bg-white/5 text-white/70 hover:bg-white/10 hover:text-white",
              )}
            >
              <Sparkles className="size-4" />
              <span>{t("game:avatar.accessoriesTab", "Accessories")}</span>
            </button>
          </div>

          {/* Scrollable Grid Body */}
          <div className="min-h-0 flex-1 overflow-y-auto p-5">
            {tab === "characters" ? (
              <div className="flex flex-col gap-4">
                {hasMultipleCategories && (
                  <div className="flex flex-wrap gap-2">
                    {(
                      [
                        {
                          id: "all",
                          label: t("game:avatar.categoryAll", "All"),
                        },
                        {
                          id: "alien",
                          label: t("game:avatar.categoryAlien", "Aliens"),
                        },
                        {
                          id: "odd",
                          label: t("game:avatar.categoryOdd", "Odd Animals"),
                        },
                        {
                          id: "classic",
                          label: t("game:avatar.categoryClassic", "Classics"),
                        },
                      ] as const
                    ).map((cat) => (
                      <button
                        key={cat.id}
                        type="button"
                        aria-pressed={category === cat.id}
                        onClick={() => setCategory(cat.id)}
                        className={clsx(
                          "rounded-full border px-3 py-1 text-xs font-bold transition-colors",
                          category === cat.id
                            ? "border-primary bg-primary/20 text-amber-200"
                            : "border-white/10 bg-white/5 text-white/70 hover:bg-white/10",
                        )}
                      >
                        {cat.label}
                      </button>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4 md:grid-cols-5">
                  {filteredAvatars.map((item) => {
                    const selected = item.id === currentAvatar

                    return (
                      <button
                        key={item.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => applySelection({ avatar: item.id })}
                        className={clsx(
                          "flex flex-col items-center gap-1 rounded-2xl border p-2.5 transition-all active:scale-95",
                          selected
                            ? "border-primary bg-primary/20 ring-primary shadow-lg ring-2"
                            : "border-white/10 bg-white/5 hover:border-white/25 hover:bg-white/10",
                        )}
                      >
                        <AvatarCharacter
                          avatar={item.id}
                          accessory="none"
                          size={58}
                          animated={false}
                        />
                        <span className="truncate text-xs font-bold text-white">
                          {item.name}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4 md:grid-cols-5">
                {BUILTIN_ACCESSORIES.map((item) => {
                  const selected = item.id === currentAccessory

                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => applySelection({ accessory: item.id })}
                      className={clsx(
                        "flex flex-col items-center gap-1 rounded-2xl border p-2.5 transition-all active:scale-95",
                        selected
                          ? "border-primary bg-primary/20 ring-primary shadow-lg ring-2"
                          : "border-white/10 bg-white/5 hover:border-white/25 hover:bg-white/10",
                      )}
                    >
                      <AvatarCharacter
                        avatar={currentAvatar}
                        accessory={item.id}
                        size={58}
                        animated={false}
                      />
                      <span className="truncate text-xs font-bold text-white">
                        {item.id === "none"
                          ? t("game:avatar.noneAccessory", "None")
                          : item.name}
                      </span>
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-white/10 bg-slate-950/50 px-5 py-3">
            <AlertDialog.Cancel asChild>
              <button
                type="button"
                className={clsx(
                  "rounded-xl px-5 py-2 text-sm font-black transition-all active:scale-95",
                  onDoneAndReady
                    ? "border border-white/15 bg-white/10 text-white hover:bg-white/20"
                    : "bg-primary text-white shadow-md hover:brightness-110",
                )}
              >
                {t("game:avatar.done", "Done")}
              </button>
            </AlertDialog.Cancel>

            {onDoneAndReady && (
              <button
                type="button"
                onClick={() => {
                  onDoneAndReady()
                  onOpenChange(false)
                }}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-emerald-500 px-5 py-2 text-sm font-black text-white shadow-md shadow-emerald-500/25 transition-all hover:bg-emerald-400 active:scale-95"
              >
                <Check className="size-4 stroke-[3]" />
                <span>{t("game:avatar.doneAndReady", "Done & Ready")}</span>
              </button>
            )}
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  )
}

export default AvatarPickerModal

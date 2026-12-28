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
import AvatarCharacter, {
  AvatarPeekHands,
} from "@razzia/web/components/AvatarCharacter"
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
        <AlertDialog.Overlay className="animate-fade-in fixed inset-0 z-50 bg-black/65 backdrop-blur-sm" />
        <AlertDialog.Content className="fixed top-1/2 left-1/2 z-50 flex w-[94vw] max-w-2xl -translate-x-1/2 -translate-y-1/2 flex-col items-center outline-none">
          <AlertDialog.Title className="sr-only">
            {t("game:avatar.pickerTitle", "Customize Your Character")}
          </AlertDialog.Title>
          <AlertDialog.Description className="sr-only">
            {activeDef.name}
            {player?.username ? ` · ${player.username}` : ""}
          </AlertDialog.Description>

          {/* Peeking character seated behind the top border */}
          <div className="pointer-events-none relative z-0 -mb-7 flex flex-col items-center">
            <div
              key={`${currentAvatar}-${currentAccessory}`}
              className="animate-scale-in"
            >
              <AvatarCharacter
                avatar={currentAvatar}
                accessory={currentAccessory}
                bodyMode="peek"
                outfit="casual"
                size={156}
                animated={false}
              />
            </div>
          </div>

          {/* Crisp white picker card */}
          <div className="animate-scale-in relative z-10 flex max-h-[68vh] w-full flex-col overflow-visible rounded-3xl bg-white text-slate-900 shadow-2xl">
            {/* Character-colored chibi hands resting on the top border */}
            <AvatarPeekHands
              avatar={currentAvatar}
              outfit="casual"
              className="absolute -top-4 left-1/2 z-20 h-10 w-39 -translate-x-1/2"
            />

            <div className="flex max-h-[68vh] w-full flex-col overflow-hidden rounded-3xl">
              {/* Top control row: Randomize + Centered 2-Tab Segmented Switch + Close */}
              <div className="flex items-center justify-between gap-2 px-4 pt-5 pb-3 sm:px-6">
                <button
                  type="button"
                  onClick={handleRandomize}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-700 transition-colors hover:bg-slate-200 active:scale-95"
                >
                  <Shuffle className="size-3.5" />
                  <span className="hidden sm:inline">
                    {t("game:avatar.randomize", "Randomize")}
                  </span>
                </button>

                <div
                  role="tablist"
                  className="flex items-center rounded-xl border border-slate-200 bg-slate-100 p-1"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === "characters"}
                    onClick={() => setTab("characters")}
                    className={clsx(
                      "inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-4 py-1.5 text-sm font-bold transition-all",
                      tab === "characters"
                        ? "bg-white text-slate-900 shadow-sm"
                        : "text-slate-500 hover:text-slate-800",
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
                      "inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-4 py-1.5 text-sm font-bold transition-all",
                      tab === "accessories"
                        ? "bg-white text-slate-900 shadow-sm"
                        : "text-slate-500 hover:text-slate-800",
                    )}
                  >
                    <Sparkles className="size-4" />
                    <span>
                      {t("game:avatar.accessoriesTab", "Accessories")}
                    </span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => onOpenChange(false)}
                  className="cursor-pointer rounded-full bg-slate-100 p-2 text-slate-500 transition-colors hover:bg-slate-200 hover:text-slate-800"
                  aria-label={t("common:close", "Close")}
                >
                  <X className="size-4.5" />
                </button>
              </div>

              {/* Scrollable Grid Body */}
              <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4 sm:px-6">
                {tab === "characters" ? (
                  <div className="flex flex-col gap-3">
                    {hasMultipleCategories && (
                      <div className="flex flex-wrap justify-center gap-1.5">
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
                              label: t(
                                "game:avatar.categoryOdd",
                                "Odd Animals",
                              ),
                            },
                            {
                              id: "classic",
                              label: t(
                                "game:avatar.categoryClassic",
                                "Classics",
                              ),
                            },
                          ] as const
                        ).map((cat) => (
                          <button
                            key={cat.id}
                            type="button"
                            aria-pressed={category === cat.id}
                            onClick={() => setCategory(cat.id)}
                            className={clsx(
                              "cursor-pointer rounded-full border px-3 py-1 text-xs font-bold transition-colors",
                              category === cat.id
                                ? "border-slate-900 bg-slate-900 text-white"
                                : "border-slate-200 bg-slate-100 text-slate-600 hover:bg-slate-200",
                            )}
                          >
                            {cat.label}
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-5">
                      {filteredAvatars.map((item) => {
                        const selected = item.id === currentAvatar

                        return (
                          <button
                            key={item.id}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => applySelection({ avatar: item.id })}
                            className={clsx(
                              "flex cursor-pointer flex-col items-center gap-1 rounded-2xl border-2 p-2 transition-all active:scale-95",
                              selected
                                ? "border-amber-500 bg-amber-50 shadow-sm ring-2 ring-amber-400/50"
                                : "border-transparent bg-slate-100 hover:bg-slate-200/75",
                            )}
                          >
                            <AvatarCharacter
                              avatar={item.id}
                              accessory="none"
                              size={58}
                              animated={false}
                            />
                            <span className="max-w-full truncate text-xs font-bold text-slate-700">
                              {item.name}
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-5">
                    {BUILTIN_ACCESSORIES.map((item) => {
                      const selected = item.id === currentAccessory

                      return (
                        <button
                          key={item.id}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => applySelection({ accessory: item.id })}
                          className={clsx(
                            "flex cursor-pointer flex-col items-center gap-1 rounded-2xl border-2 p-2 transition-all active:scale-95",
                            selected
                              ? "border-amber-500 bg-amber-50 shadow-sm ring-2 ring-amber-400/50"
                              : "border-transparent bg-slate-100 hover:bg-slate-200/75",
                          )}
                        >
                          <AvatarCharacter
                            avatar={currentAvatar}
                            accessory={item.id}
                            size={58}
                            animated={false}
                          />
                          <span className="max-w-full truncate text-xs font-bold text-slate-700">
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

              {/* Bottom action bar */}
              <div className="flex flex-wrap items-center justify-center gap-2.5 border-t border-slate-200 bg-slate-50 px-5 py-3">
                <AlertDialog.Cancel asChild>
                  <button
                    type="button"
                    className={clsx(
                      "min-w-28 cursor-pointer rounded-xl px-5 py-2 text-sm font-black transition-all active:scale-95",
                      onDoneAndReady
                        ? "border border-slate-300 bg-white text-slate-800 hover:bg-slate-100"
                        : "bg-slate-900 text-white shadow-sm hover:bg-slate-800",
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
                    className="inline-flex min-w-36 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-5 py-2 text-sm font-black text-white shadow-md shadow-emerald-500/25 transition-all hover:bg-emerald-400 active:scale-95"
                  >
                    <Check className="size-4 stroke-[3]" />
                    <span>{t("game:avatar.doneAndReady", "Done & Ready")}</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  )
}

export default AvatarPickerModal

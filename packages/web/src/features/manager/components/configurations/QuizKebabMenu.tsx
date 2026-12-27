import {
  Copy,
  Download,
  FolderInput,
  MoreVertical,
  Pencil,
  Rocket,
  Star,
  Trash2,
} from "lucide-react"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { useTranslation } from "react-i18next"

const MENU_WIDTH = 176
const ESTIMATED_MENU_HEIGHT = 272
const VIEWPORT_PADDING = 8

interface Props {
  isFavorite: boolean
  onFavorite: () => void
  onMove: () => void
  onDuplicate: () => void
  onDelete: () => void
  onHost: () => void
  onEdit: () => void
  onExport: () => void
}

const QuizKebabMenu = ({
  isFavorite,
  onFavorite,
  onDuplicate,
  onMove,
  onDelete,
  onHost,
  onEdit,
  onExport,
}: Props) => {
  const { t } = useTranslation()
  const [isOpen, setIsOpen] = useState(false)
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(
    null,
  )
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    if (!isOpen || !buttonRef.current) {
      return
    }

    const updatePosition = () => {
      const btn = buttonRef.current

      if (!btn) {
        return
      }

      const rect = btn.getBoundingClientRect()
      const menuHeight = menuRef.current?.offsetHeight ?? ESTIMATED_MENU_HEIGHT
      const menuWidth = menuRef.current?.offsetWidth ?? MENU_WIDTH

      const spaceBelow = window.innerHeight - rect.bottom - VIEWPORT_PADDING
      const openAbove =
        spaceBelow < menuHeight && rect.top - VIEWPORT_PADDING > menuHeight

      const rawTop = openAbove ? rect.top - menuHeight - 4 : rect.bottom + 4
      const clampedTop = Math.max(
        VIEWPORT_PADDING,
        Math.min(rawTop, window.innerHeight - menuHeight - VIEWPORT_PADDING),
      )

      const rawLeft = rect.right - menuWidth
      const clampedLeft = Math.max(
        VIEWPORT_PADDING,
        Math.min(rawLeft, window.innerWidth - menuWidth - VIEWPORT_PADDING),
      )

      setCoords({ top: clampedTop, left: clampedLeft })
    }

    updatePosition()
    window.addEventListener("resize", updatePosition)
    window.addEventListener("scroll", updatePosition, true)

    return () => {
      window.removeEventListener("resize", updatePosition)
      window.removeEventListener("scroll", updatePosition, true)
    }
  }, [isOpen])

  useEffect(() => {
    if (!isOpen) {
      return
    }

    const handleOutsideClick = (event: MouseEvent) => {
      const target = event.target as Node | null

      if (
        menuRef.current?.contains(target) ||
        buttonRef.current?.contains(target)
      ) {
        return
      }

      setIsOpen(false)
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsOpen(false)
      }
    }

    document.addEventListener("mousedown", handleOutsideClick)
    window.addEventListener("keydown", handleKeyDown)

    return () => {
      document.removeEventListener("mousedown", handleOutsideClick)
      window.removeEventListener("keydown", handleKeyDown)
    }
  }, [isOpen])

  return (
    <div className="relative">
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-label={t("manager:quizz.actions")}
        onClick={(e) => {
          e.stopPropagation()
          setIsOpen((prev) => !prev)
        }}
        className="rounded-lg p-2 text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-700 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
      >
        <MoreVertical className="size-4 shrink-0" />
      </button>

      {isOpen &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            style={
              coords
                ? { top: `${coords.top}px`, left: `${coords.left}px` }
                : { visibility: "hidden", top: 0, left: 0 }
            }
            className="animate-fade-in fixed z-50 w-44 divide-y divide-gray-50 rounded-xl border border-gray-200 bg-white py-1 shadow-xl dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900"
            onClick={(e) => {
              e.stopPropagation()
              setIsOpen(false)
            }}
          >
            <div className="py-1">
              {/* Host */}
              <button
                type="button"
                role="menuitem"
                onClick={onHost}
                className="hover:bg-primary/5 hover:text-primary flex w-full items-center gap-2.5 px-3.5 py-1.5 text-left text-xs font-medium text-gray-700 transition-colors dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                <Rocket className="size-4 shrink-0 text-gray-400 dark:text-zinc-400" />
                <span>{t("manager:quizz.host")}</span>
              </button>

              {/* Edit */}
              <button
                type="button"
                role="menuitem"
                onClick={onEdit}
                className="hover:bg-primary/5 hover:text-primary flex w-full items-center gap-2.5 px-3.5 py-1.5 text-left text-xs font-medium text-gray-700 transition-colors dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                <Pencil className="size-4 shrink-0 text-gray-400 dark:text-zinc-400" />
                <span>{t("manager:quizz.edit")}</span>
              </button>

              <hr className="my-1 border-gray-100 dark:border-zinc-800" />

              {/* Favorite / Unfavorite */}
              <button
                type="button"
                role="menuitem"
                onClick={onFavorite}
                className="hover:bg-primary/5 hover:text-primary flex w-full items-center gap-2.5 px-3.5 py-1.5 text-left text-xs font-medium text-gray-700 transition-colors dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                <Star
                  className={`size-4 shrink-0 ${isFavorite ? "fill-primary text-primary" : "text-gray-400 dark:text-zinc-400"}`}
                />
                <span>
                  {isFavorite
                    ? t("manager:quizz.unfavorite")
                    : t("manager:quizz.favorite")}
                </span>
              </button>

              {/* Move to folder */}
              <button
                type="button"
                role="menuitem"
                onClick={onMove}
                className="hover:bg-primary/5 hover:text-primary flex w-full items-center gap-2.5 px-3.5 py-1.5 text-left text-xs font-medium text-gray-700 transition-colors dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                <FolderInput className="size-4 shrink-0 text-gray-400 dark:text-zinc-400" />
                <span>{t("manager:quizz.moveToFolder")}</span>
              </button>

              {/* Duplicate */}
              <button
                type="button"
                role="menuitem"
                onClick={onDuplicate}
                className="hover:bg-primary/5 hover:text-primary flex w-full items-center gap-2.5 px-3.5 py-1.5 text-left text-xs font-medium text-gray-700 transition-colors dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                <Copy className="size-4 shrink-0 text-gray-400 dark:text-zinc-400" />
                <span>{t("manager:quizz.duplicate")}</span>
              </button>

              {/* Export as JSON */}
              <button
                type="button"
                role="menuitem"
                onClick={onExport}
                className="hover:bg-primary/5 hover:text-primary flex w-full items-center gap-2.5 px-3.5 py-1.5 text-left text-xs font-medium text-gray-700 transition-colors dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                <Download className="size-4 shrink-0 text-gray-400 dark:text-zinc-400" />
                <span>{t("manager:quizz.export")}</span>
              </button>
            </div>

            {/* Delete */}
            <div className="py-1">
              <button
                type="button"
                role="menuitem"
                onClick={onDelete}
                className="flex w-full items-center gap-2.5 px-3.5 py-1.5 text-left text-xs font-semibold text-red-500 transition-colors hover:bg-red-50 dark:hover:bg-red-950/20"
              >
                <Trash2 className="size-4 shrink-0 text-red-400" />
                <span>{t("common:delete")}</span>
              </button>
            </div>
          </div>,
          document.body,
        )}
    </div>
  )
}

export default QuizKebabMenu

import { Undo2 } from "lucide-react"
import toast from "react-hot-toast"

export const EDITOR_UNDO_TOAST_ID = "quizz-editor-undo"

export const dismissEditorUndoToast = () => {
  toast.dismiss(EDITOR_UNDO_TOAST_ID)
}

interface ShowEditorUndoToastOptions {
  label: string
  undoLabel: string
  onUndo: () => void
}

export const showEditorUndoToast = ({
  label,
  undoLabel,
  onUndo,
}: ShowEditorUndoToastOptions) => {
  toast(
    (t) => (
      <div className="flex items-center gap-3">
        <span className="text-sm font-semibold text-gray-800">{label}</span>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onUndo()
            toast.dismiss(t.id)
          }}
          className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md bg-indigo-50 px-2.5 py-1 text-xs font-bold text-indigo-700 transition-colors hover:bg-indigo-100 active:scale-95"
        >
          <Undo2 className="size-3.5" />
          {undoLabel}
        </button>
      </div>
    ),
    { id: EDITOR_UNDO_TOAST_ID, duration: 8000 },
  )
}

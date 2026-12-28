import * as RadixAlertDialog from "@radix-ui/react-alert-dialog"
import Button from "@razzia/web/components/Button"
import { useConfig } from "@razzia/web/features/manager/contexts/config-context"
import { Folder, Home, X } from "lucide-react"
import { useMemo } from "react"
import { useTranslation } from "react-i18next"

import { buildFolderTree, type FolderNode } from "./FolderSidebar"

interface Props {
  isOpen: boolean
  onClose: () => void
  onMove: (_folder: string) => void
}

const MoveToFolderModal = ({ isOpen, onClose, onMove }: Props) => {
  const { folders } = useConfig()
  const { t } = useTranslation()

  const folderTree = useMemo(
    () => (isOpen ? buildFolderTree(folders) : []),
    [isOpen, folders],
  )

  const handleSelect = (folderName: string) => {
    onMove(folderName)
    onClose()
  }

  const renderFolderOption = (node: FolderNode, depth: number) => (
    <div key={node.path}>
      <button
        type="button"
        onClick={() => handleSelect(node.path)}
        className="hover:bg-primary/5 hover:border-primary/20 hover:text-primary dark:hover:bg-primary/10 mb-1 flex w-full items-center gap-3 rounded-lg border border-gray-100 bg-gray-50/50 py-3 pr-4 text-left text-sm font-medium text-gray-700 transition-all dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200"
        style={{ paddingLeft: `${16 + depth * 16}px` }}
      >
        <Folder className="group-hover:text-primary size-4 shrink-0 text-gray-500 dark:text-zinc-400" />
        <span>{node.name}</span>
      </button>
      {node.children.map((child) => renderFolderOption(child, depth + 1))}
    </div>
  )

  return (
    <RadixAlertDialog.Root
      open={isOpen}
      onOpenChange={(open) => !open && onClose()}
    >
      <RadixAlertDialog.Portal>
        <RadixAlertDialog.Overlay className="animate-fade-in fixed inset-0 z-50 bg-black/40 backdrop-blur-xs" />
        <RadixAlertDialog.Content className="animate-show fixed top-1/2 left-1/2 z-50 w-full max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl border border-gray-100 bg-white p-6 shadow-xl dark:border-zinc-800 dark:bg-zinc-950">
          <div className="flex items-center justify-between border-b border-gray-200 pb-3 dark:border-zinc-800">
            <RadixAlertDialog.Title className="flex items-center gap-2 text-lg font-bold text-gray-900 dark:text-zinc-100">
              <Folder className="text-primary size-5" />
              <span>{t("manager:quizz.moveToFolder")}</span>
            </RadixAlertDialog.Title>
            <button
              type="button"
              onClick={onClose}
              aria-label={t("common:close")}
              className="rounded-md p-1 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
            >
              <X className="size-5" />
            </button>
          </div>

          <div className="my-4 max-h-[300px] space-y-1 overflow-y-auto pr-1">
            {/* Root/No Folder Option */}
            <button
              type="button"
              onClick={() => handleSelect("")}
              className="hover:bg-primary/5 hover:border-primary/20 hover:text-primary dark:hover:bg-primary/10 mb-1 flex w-full items-center gap-3 rounded-lg border border-gray-100 bg-gray-50/50 px-4 py-3 text-left text-sm font-medium text-gray-700 transition-all dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200"
            >
              <Home className="group-hover:text-primary size-4 shrink-0 text-gray-500 dark:text-zinc-400" />
              <span>{t("manager:quizz.noFolder")}</span>
            </button>

            {folderTree.map((node) => renderFolderOption(node, 0))}

            {folders.length === 0 && (
              <p className="py-6 text-center text-sm text-gray-400 italic dark:text-zinc-500">
                {t("manager:quizz.none")}
              </p>
            )}
          </div>

          <div className="flex justify-end gap-2 border-t border-gray-200 pt-3 dark:border-zinc-800">
            <RadixAlertDialog.Cancel asChild>
              <Button
                onClick={onClose}
                className="border border-gray-200 bg-gray-100 px-4 py-2 text-sm font-semibold text-gray-600 hover:bg-gray-200 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700"
              >
                {t("common:cancel")}
              </Button>
            </RadixAlertDialog.Cancel>
          </div>
        </RadixAlertDialog.Content>
      </RadixAlertDialog.Portal>
    </RadixAlertDialog.Root>
  )
}

export default MoveToFolderModal

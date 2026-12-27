import AlertDialog from "@razzia/web/components/AlertDialog"
import { useConfig } from "@razzia/web/features/manager/contexts/config-context"
import { useManagerApi } from "@razzia/web/features/manager/contexts/manager-api-context"
import {
  Folder,
  FolderHeart,
  FolderOpen,
  FolderPlus,
  MoreVertical,
  Pencil,
  Trash2,
} from "lucide-react"
import { type SyntheticEvent, useEffect, useRef, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

const RESERVED_FOLDER_NAMES = new Set(["all", "favorites", "trash"])

export interface FolderNode {
  name: string
  path: string
  children: FolderNode[]
}

export function buildFolderTree(folders: string[]): FolderNode[] {
  const root: FolderNode[] = []

  const addPath = (fullPath: string) => {
    const parts = fullPath.split("/")
    let currentLevel = root
    let currentPath = ""

    for (const part of parts) {
      currentPath = currentPath ? `${currentPath}/${part}` : part
      const targetPath = currentPath

      let node = currentLevel.find((n) => n.path === targetPath)

      if (!node) {
        node = {
          name: part,
          path: targetPath,
          children: [],
        }
        currentLevel.push(node)
      }

      currentLevel = node.children
    }
  }

  for (const folder of folders) {
    addPath(folder)
  }

  const sortTree = (nodes: FolderNode[]) => {
    nodes.sort((a, b) =>
      a.name.localeCompare(b.name, undefined, {
        sensitivity: "base",
        numeric: true,
      }),
    )

    for (const node of nodes) {
      sortTree(node.children)
    }
  }

  sortTree(root)

  return root
}

export type FolderSelection = "all" | "favorites" | "trash" | (string & {})

interface Props {
  selectedFolder: FolderSelection
  onSelectFolder: (
    _folder: FolderSelection,
    _options?: { pending?: boolean },
  ) => void
}

const FolderSidebar = ({ selectedFolder, onSelectFolder }: Props) => {
  const { folders } = useConfig()
  const { createFolder, renameFolder, deleteFolder } = useManagerApi()
  const { t } = useTranslation()

  // Folder creation state
  const [isCreating, setIsCreating] = useState(false)
  const [newFolderName, setNewFolderName] = useState("")
  const createInputRef = useRef<HTMLInputElement>(null)

  // Subfolder creation state
  const [creatingSubfolderOf, setCreatingSubfolderOf] = useState<string | null>(
    null,
  )
  const [newSubfolderName, setNewSubfolderName] = useState("")
  const subfolderInputRef = useRef<HTMLInputElement>(null)

  // Folder renaming state
  const [editingFolderName, setEditingFolderName] = useState<string | null>(
    null,
  )
  const [renameValue, setRenameValue] = useState("")
  const renameInputRef = useRef<HTMLInputElement>(null)

  // Menu popover state
  const [openMenuFolder, setOpenMenuFolder] = useState<string | null>(null)
  const [folderMenuPlacement, setFolderMenuPlacement] = useState<
    "bottom" | "top"
  >("bottom")
  const menuRef = useRef<HTMLDivElement>(null)

  // Folder to delete state
  const [folderToDelete, setFolderToDelete] = useState<string | null>(null)

  useEffect(() => {
    if (isCreating && createInputRef.current) {
      createInputRef.current.focus()
    }
  }, [isCreating])

  useEffect(() => {
    if (creatingSubfolderOf && subfolderInputRef.current) {
      subfolderInputRef.current.focus()
    }
  }, [creatingSubfolderOf])

  useEffect(() => {
    if (editingFolderName && renameInputRef.current) {
      renameInputRef.current.focus()
      renameInputRef.current.select()
    }
  }, [editingFolderName])

  // Close menu when clicking outside
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpenMenuFolder(null)
      }
    }
    document.addEventListener("mousedown", handleOutsideClick)

    return () => document.removeEventListener("mousedown", handleOutsideClick)
  }, [])

  // Auto-flipping calculation for folder menu
  useEffect(() => {
    if (openMenuFolder && menuRef.current) {
      const rect = menuRef.current.getBoundingClientRect()
      const spaceBelow = window.innerHeight - rect.bottom
      // Approximate height of folder menu (create/rename/delete)
      const menuHeight = 130

      if (spaceBelow < menuHeight && rect.top > menuHeight) {
        setFolderMenuPlacement("top")
      } else {
        setFolderMenuPlacement("bottom")
      }
    }
  }, [openMenuFolder])

  const validateSegmentName = (segment: string): boolean => {
    if (segment.includes("/")) {
      toast.error(t("manager:sidebar.invalidFolderSlash"))

      return false
    }

    if (RESERVED_FOLDER_NAMES.has(segment.toLowerCase())) {
      toast.error(t("manager:sidebar.reservedFolderName", { name: segment }))

      return false
    }

    return true
  }

  const handleCreateFolder = async (e: SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault()
    const name = newFolderName.trim()

    if (!name) {
      setNewFolderName("")
      setIsCreating(false)

      return
    }

    if (!validateSegmentName(name)) {
      return
    }

    if (folders.includes(name)) {
      onSelectFolder(name)
      setNewFolderName("")
      setIsCreating(false)

      return
    }

    const previousFolder = selectedFolder
    setNewFolderName("")
    setIsCreating(false)
    onSelectFolder(name, { pending: true })

    try {
      await createFolder(name)
    } catch (err: unknown) {
      onSelectFolder(previousFolder)
      toast.error(
        t(err instanceof Error ? err.message : "errors:invalidRequest"),
      )
    }
  }

  const handleCreateSubfolder =
    (parentPath: string) => async (e: SyntheticEvent<HTMLFormElement>) => {
      e.preventDefault()
      const name = newSubfolderName.trim()

      if (!name) {
        setNewSubfolderName("")
        setCreatingSubfolderOf(null)

        return
      }

      if (!validateSegmentName(name)) {
        return
      }

      const fullPath = `${parentPath}/${name}`

      if (folders.includes(fullPath)) {
        onSelectFolder(fullPath)
        setNewSubfolderName("")
        setCreatingSubfolderOf(null)

        return
      }

      const previousFolder = selectedFolder
      setNewSubfolderName("")
      setCreatingSubfolderOf(null)
      onSelectFolder(fullPath, { pending: true })

      try {
        await createFolder(fullPath)
      } catch (err: unknown) {
        onSelectFolder(previousFolder)
        toast.error(
          t(err instanceof Error ? err.message : "errors:invalidRequest"),
        )
      }
    }

  const handleRenameFolder =
    (oldPath: string) => async (e: SyntheticEvent<HTMLFormElement>) => {
      e.preventDefault()
      const newSegmentName = renameValue.trim()

      if (!newSegmentName) {
        setEditingFolderName(null)
        setRenameValue("")

        return
      }

      if (!validateSegmentName(newSegmentName)) {
        return
      }

      const parts = oldPath.split("/")
      parts[parts.length - 1] = newSegmentName
      const newPath = parts.join("/")

      if (newPath === oldPath) {
        setEditingFolderName(null)
        setRenameValue("")

        return
      }

      if (folders.includes(newPath)) {
        toast.error(
          t("manager:sidebar.folderAlreadyExists", { name: newSegmentName }),
        )

        return
      }

      const previousFolder = selectedFolder
      let nextSelectedFolder: FolderSelection | null = null

      if (selectedFolder === oldPath) {
        nextSelectedFolder = newPath
      } else if (selectedFolder.startsWith(`${oldPath}/`)) {
        nextSelectedFolder = `${newPath}${selectedFolder.slice(oldPath.length)}`
      }

      setEditingFolderName(null)
      setRenameValue("")

      if (nextSelectedFolder) {
        onSelectFolder(nextSelectedFolder, { pending: true })
      }

      try {
        await renameFolder(oldPath, newPath)
      } catch (err: unknown) {
        if (nextSelectedFolder) {
          onSelectFolder(previousFolder)
        }

        toast.error(
          t(err instanceof Error ? err.message : "errors:invalidRequest"),
        )
      }
    }

  const handleDeleteFolder = (name: string) => {
    void deleteFolder(name).catch((err: unknown) => {
      toast.error(
        t(err instanceof Error ? err.message : "errors:invalidRequest"),
      )
    })

    if (selectedFolder === name || selectedFolder.startsWith(`${name}/`)) {
      onSelectFolder("all")
    }

    setOpenMenuFolder(null)
  }

  const renderFolderNode = (node: FolderNode, depth: number) => {
    const isSelected = selectedFolder === node.path
    const isEditing = editingFolderName === node.path

    if (isEditing) {
      return (
        <form
          key={node.path}
          onSubmit={(e) => {
            void handleRenameFolder(node.path)(e)
          }}
          className="py-1 pr-3"
          style={{ paddingLeft: `${12 + depth * 16}px` }}
        >
          <input
            ref={renameInputRef}
            type="text"
            value={renameValue}
            onChange={(e) => setRenameValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setEditingFolderName(null)
                setRenameValue("")
              }
            }}
            onBlur={() => setEditingFolderName(null)}
            className="focus:border-primary focus:ring-primary w-full rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm text-gray-900 outline-none focus:ring-1 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
          />
        </form>
      )
    }

    return (
      <div key={node.path}>
        <div
          className={`group relative flex w-full items-center justify-between rounded-lg py-2 pr-3 text-sm transition-all duration-200 ${
            isSelected
              ? "bg-primary/5 dark:bg-primary/10 text-primary font-semibold"
              : "text-gray-700 hover:bg-gray-50 dark:text-zinc-300 dark:hover:bg-zinc-900/50"
          }`}
          style={{ paddingLeft: `${12 + depth * 16}px` }}
        >
          <button
            onClick={() => onSelectFolder(node.path)}
            className="flex min-w-0 flex-1 items-center gap-3"
          >
            <Folder
              className={`size-4 shrink-0 ${isSelected ? "text-primary" : "text-gray-500 dark:text-zinc-400"}`}
            />
            <span className="truncate pr-4 text-left">{node.name}</span>
          </button>

          {/* Kebab Options */}
          <div
            className={`absolute top-1.5 right-2 transition-opacity ${
              openMenuFolder === node.path
                ? "opacity-100"
                : "opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100"
            }`}
          >
            <button
              type="button"
              onClick={() =>
                setOpenMenuFolder(
                  openMenuFolder === node.path ? null : node.path,
                )
              }
              className="rounded-md p-1 text-gray-400 hover:bg-gray-200 hover:text-gray-700 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-300"
            >
              <MoreVertical className="size-4" />
            </button>
            {openMenuFolder === node.path && (
              <div
                ref={menuRef}
                className={`absolute right-0 z-20 w-36 rounded-lg border border-gray-200 bg-white py-1 shadow-lg dark:border-zinc-800 dark:bg-zinc-900 ${
                  folderMenuPlacement === "top"
                    ? "bottom-full mb-1"
                    : "top-full mt-1"
                }`}
              >
                <button
                  onClick={() => {
                    setCreatingSubfolderOf(node.path)
                    setNewSubfolderName("")
                    setOpenMenuFolder(null)
                  }}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-gray-600 hover:bg-gray-50 dark:text-zinc-300 dark:hover:bg-zinc-800"
                >
                  <FolderPlus className="size-3.5" />
                  <span>{t("manager:sidebar.newSubfolder")}</span>
                </button>
                <hr className="my-1 border-gray-100 dark:border-zinc-800" />
                <button
                  onClick={() => {
                    setEditingFolderName(node.path)
                    setRenameValue(node.name)
                    setOpenMenuFolder(null)
                  }}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-gray-600 hover:bg-gray-50 dark:text-zinc-300 dark:hover:bg-zinc-800"
                >
                  <Pencil className="size-3.5" />
                  <span>{t("manager:sidebar.renameFolder")}</span>
                </button>
                <hr className="my-1 border-gray-100 dark:border-zinc-800" />
                <button
                  onClick={() => {
                    setFolderToDelete(node.path)
                    setOpenMenuFolder(null)
                  }}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-red-500 hover:bg-red-50 dark:hover:bg-red-950/20"
                >
                  <Trash2 className="size-3.5" />
                  <span>{t("manager:sidebar.deleteFolder")}</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {creatingSubfolderOf === node.path && (
          <form
            onSubmit={(e) => {
              void handleCreateSubfolder(node.path)(e)
            }}
            className="py-1 pr-3"
            style={{ paddingLeft: `${12 + (depth + 1) * 16}px` }}
          >
            <input
              ref={subfolderInputRef}
              type="text"
              placeholder={`${t("manager:sidebar.newSubfolder")}...`}
              value={newSubfolderName}
              onChange={(e) => setNewSubfolderName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setCreatingSubfolderOf(null)
                  setNewSubfolderName("")
                }
              }}
              onBlur={() => {
                setTimeout(() => {
                  if (!newSubfolderName.trim()) {
                    setCreatingSubfolderOf(null)
                  }
                }, 200)
              }}
              className="focus:border-primary focus:ring-primary w-full rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm text-gray-900 outline-none focus:ring-1 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
            />
          </form>
        )}

        {node.children.map((child) => renderFolderNode(child, depth + 1))}
      </div>
    )
  }

  return (
    <div className="hidden h-full w-[240px] shrink-0 flex-col justify-between border-r border-gray-200 bg-white p-4 select-none lg:flex dark:border-zinc-800 dark:bg-zinc-950">
      <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto pr-1">
        {/* Section Title */}
        <div className="flex items-center justify-between px-2 text-xs font-bold tracking-wider text-gray-500 uppercase dark:text-zinc-400">
          <span>{t("manager:nav.library")}</span>
        </div>

        {/* Main List */}
        <div className="flex flex-col gap-1.5">
          {/* All Quizzes */}
          <button
            onClick={() => onSelectFolder("all")}
            className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm transition-all duration-200 ${
              selectedFolder === "all"
                ? "bg-primary/5 dark:bg-primary/10 text-primary font-semibold"
                : "text-gray-700 hover:bg-gray-50 dark:text-zinc-300 dark:hover:bg-zinc-900/50"
            }`}
          >
            <FolderOpen
              className={`size-4 shrink-0 ${selectedFolder === "all" ? "text-primary" : "text-gray-500 dark:text-zinc-400"}`}
            />
            <span className="truncate">{t("manager:sidebar.allQuizzes")}</span>
          </button>

          {/* Favorites */}
          <button
            onClick={() => onSelectFolder("favorites")}
            className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm transition-all duration-200 ${
              selectedFolder === "favorites"
                ? "bg-primary/5 dark:bg-primary/10 text-primary font-semibold"
                : "text-gray-700 hover:bg-gray-50 dark:text-zinc-300 dark:hover:bg-zinc-900/50"
            }`}
          >
            <FolderHeart
              className={`size-4 shrink-0 ${selectedFolder === "favorites" ? "text-primary" : "text-gray-500 dark:text-zinc-400"}`}
            />
            <span className="truncate">{t("manager:sidebar.favorites")}</span>
          </button>
        </div>

        {/* User Folders Header */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between px-2 text-xs font-bold tracking-wider text-gray-500 uppercase dark:text-zinc-400">
            <span>{t("manager:sidebar.yourFolders")}</span>
            <button
              onClick={() => setIsCreating(true)}
              className="rounded-md p-1 text-gray-500 transition-colors hover:bg-gray-200 hover:text-gray-700 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
              title={t("manager:sidebar.newFolder")}
            >
              <FolderPlus className="size-4" />
            </button>
          </div>

          {/* Folder List */}
          <div className="flex flex-col gap-1">
            {isCreating && (
              <form
                onSubmit={(e) => {
                  void handleCreateFolder(e)
                }}
                className="px-2 py-1"
              >
                <input
                  ref={createInputRef}
                  type="text"
                  placeholder={`${t("manager:sidebar.newFolder")}...`}
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      setIsCreating(false)
                      setNewFolderName("")
                    }
                  }}
                  onBlur={() => {
                    setTimeout(() => {
                      if (!newFolderName.trim()) {
                        setIsCreating(false)
                      }
                    }, 200)
                  }}
                  className="focus:border-primary focus:ring-primary w-full rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm text-gray-900 outline-none focus:ring-1 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                />
              </form>
            )}

            {buildFolderTree(folders).map((node) => renderFolderNode(node, 0))}

            {folders.length === 0 && !isCreating && (
              <p className="px-2 py-4 text-center text-xs text-gray-500 italic dark:text-zinc-400">
                {t("manager:quizz.none")}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Bottom: Trash */}
      <div className="mt-4 shrink-0 border-t border-gray-200/60 pt-4 dark:border-zinc-800">
        <button
          onClick={() => onSelectFolder("trash")}
          className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm transition-all duration-200 ${
            selectedFolder === "trash"
              ? "bg-red-50 font-semibold text-red-700 dark:bg-red-950/20 dark:text-red-400"
              : "text-gray-700 hover:bg-red-50/50 hover:text-red-600 dark:text-zinc-300 dark:hover:bg-red-950/10 dark:hover:text-red-400"
          }`}
        >
          <Trash2
            className={`size-4 shrink-0 ${selectedFolder === "trash" ? "text-red-500" : "text-gray-500 dark:text-zinc-400"}`}
          />
          <span className="truncate">{t("manager:sidebar.trash")}</span>
        </button>
      </div>

      {folderToDelete && (
        <AlertDialog
          open={Boolean(folderToDelete)}
          onOpenChange={(open) => {
            if (!open) {
              setFolderToDelete(null)
            }
          }}
          title={t("manager:sidebar.deleteFolder")}
          description={t("manager:sidebar.deleteFolderConfirm", {
            name: folderToDelete,
          })}
          confirmLabel={t("common:delete")}
          onConfirm={() => {
            handleDeleteFolder(folderToDelete)
            setFolderToDelete(null)
          }}
        />
      )}
    </div>
  )
}

export default FolderSidebar

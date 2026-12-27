import { EVENTS } from "@razzia/common/constants"
import type {
  MinigameManifest,
  MinigamePlayer,
  MinigameSettingsValues,
  MinigameSettingValue,
} from "@razzia/common/types/game"
import type { SandboxState } from "@razzia/common/types/game/socket"
import {
  getClientMinigame,
  listClientMinigameManifests,
  preloadClientMinigame,
  resolveMinigameSettings,
} from "@razzia/minigames/client-registry"
import {
  useEvent,
  useSocket,
} from "@razzia/web/features/game/contexts/socket-context"
import { useManagerApi } from "@razzia/web/features/manager/contexts/manager-api-context"
import { useNavigate } from "@tanstack/react-router"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"
import { SandboxHostPreview } from "./SandboxHostPreview"
import { SandboxInspector } from "./SandboxInspector"
import { SandboxPlayerPreview } from "./SandboxPlayerPreview"
import { SandboxSidebar } from "./SandboxSidebar"
import { SandboxToolbar } from "./SandboxToolbar"
import { useMinigameEventBus } from "./useMinigameEventBus"

const DEFAULT_BOT_COUNT = 2
const INITIAL_SYNC_FALLBACK_MS = 250

const getDefaultMode = (manifest: MinigameManifest): "versus" | "practice" => {
  if (manifest.supportsVersus) {
    return "versus"
  }

  return "practice"
}

export const SandboxWorkspace = () => {
  const { t } = useTranslation(["manager", "errors"])
  const { socket, isConnected } = useSocket()
  const { mode: backendMode, socketAuthenticated } = useManagerApi()
  const navigate = useNavigate()
  const { dispatch, onEvent, onPlayerEvent, clearCaches, evictPlayer, clear } =
    useMinigameEventBus()

  const manifests = useMemo(() => listClientMinigameManifests(true), [])
  const [selectedId, setSelectedId] = useState<string>(
    () => manifests.at(0)?.id ?? "",
  )
  const [mode, setMode] = useState<"versus" | "practice">(() => {
    const first = manifests.at(0)

    return first ? getDefaultMode(first) : "versus"
  })
  const [gameSettings, setGameSettings] = useState<MinigameSettingsValues>(
    () => {
      const first = manifests.at(0)

      return first ? resolveMinigameSettings(first) : {}
    },
  )
  const [selectedBotId, setSelectedBotId] = useState<string>("")
  const [sandboxState, setSandboxState] = useState<SandboxState | null>(null)

  const sandboxIdRef = useRef<string | null>(null)
  const selectedIdRef = useRef<string>(selectedId)
  const modeRef = useRef<"versus" | "practice">(mode)
  const gameSettingsRef = useRef<MinigameSettingsValues>(gameSettings)
  const awaitingInitialSyncRef = useRef<boolean>(false)
  const hasMountedSyncRef = useRef<boolean>(false)
  const initialSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const isSocketReady =
    isConnected && (backendMode !== "convex" || socketAuthenticated)

  useEffect(() => {
    selectedIdRef.current = selectedId
  }, [selectedId])

  useEffect(() => {
    modeRef.current = mode
  }, [mode])

  useEffect(() => {
    gameSettingsRef.current = gameSettings
  }, [gameSettings])

  useEffect(() => {
    if (selectedId) {
      void preloadClientMinigame(selectedId)
    }
  }, [selectedId])

  const selectedManifest =
    manifests.find((item) => item.id === selectedId) ?? null
  const selectedPlugin = selectedId ? getClientMinigame(selectedId) : undefined

  const selectedBot = useMemo(() => {
    const bots = sandboxState?.bots ?? []

    return bots.find((bot) => bot.id === selectedBotId) ?? bots.at(0)
  }, [sandboxState?.bots, selectedBotId])

  const clearInitialSyncTimer = useCallback(() => {
    if (initialSyncTimerRef.current !== null) {
      clearTimeout(initialSyncTimerRef.current)
      initialSyncTimerRef.current = null
    }
  }, [])

  const syncSettingsFromState = useCallback(
    (state: SandboxState) => {
      const manifest = manifests.find((item) => item.id === state.minigameId)

      if (!manifest) {
        return
      }

      const resolved = resolveMinigameSettings(manifest, state.gameSettings)

      gameSettingsRef.current = resolved
      setGameSettings(resolved)
    },
    [manifests],
  )

  const createSandbox = useCallback(
    (
      minigameId: string,
      nextMode: "versus" | "practice",
      nextSettings?: MinigameSettingsValues,
    ) => {
      if (!minigameId) {
        return
      }

      clearInitialSyncTimer()
      awaitingInitialSyncRef.current = false
      sandboxIdRef.current = null
      selectedIdRef.current = minigameId
      modeRef.current = nextMode
      clear()
      setSandboxState(null)
      setSelectedBotId("")
      socket.emit(EVENTS.SANDBOX.CREATE, {
        minigameId,
        mode: nextMode,
        botCount: DEFAULT_BOT_COUNT,
        ...(nextSettings ? { gameSettings: nextSettings } : {}),
      })
    },
    [socket, clear, clearInitialSyncTimer],
  )

  useEffect(() => {
    if (!isSocketReady) {
      return
    }

    const first = manifests.at(0)

    if (!first) {
      return
    }

    if (!hasMountedSyncRef.current) {
      hasMountedSyncRef.current = true
      awaitingInitialSyncRef.current = true
      socket.emit(EVENTS.SANDBOX.SYNC)

      initialSyncTimerRef.current = setTimeout(() => {
        initialSyncTimerRef.current = null

        if (!awaitingInitialSyncRef.current || sandboxIdRef.current) {
          return
        }

        createSandbox(
          selectedIdRef.current || first.id,
          modeRef.current,
          gameSettingsRef.current,
        )
      }, INITIAL_SYNC_FALLBACK_MS)

      return
    }

    socket.emit(EVENTS.SANDBOX.SYNC)
  }, [isSocketReady, manifests, socket, createSandbox])

  useEffect(
    () => () => {
      clearInitialSyncTimer()

      const currentSandboxId = sandboxIdRef.current

      if (currentSandboxId && socket.connected) {
        socket.emit(EVENTS.SANDBOX.DESTROY, { sandboxId: currentSandboxId })
      }

      sandboxIdRef.current = null
      clear()
    },
    [socket, clear, clearInitialSyncTimer],
  )

  useEvent(EVENTS.SANDBOX.CREATED, (state) => {
    if (state.minigameId !== selectedIdRef.current) {
      return
    }

    clearInitialSyncTimer()
    awaitingInitialSyncRef.current = false
    sandboxIdRef.current = state.sandboxId
    setSandboxState(state)
    syncSettingsFromState(state)
  })

  useEvent(EVENTS.SANDBOX.STATE, (state) => {
    if (awaitingInitialSyncRef.current) {
      const matchedManifest = manifests.find(
        (item) => item.id === state.minigameId,
      )

      if (!matchedManifest) {
        return
      }

      clearInitialSyncTimer()
      awaitingInitialSyncRef.current = false
      selectedIdRef.current = state.minigameId
      modeRef.current = state.mode
      sandboxIdRef.current = state.sandboxId
      setSelectedId(state.minigameId)
      setMode(state.mode)
      setSandboxState(state)
      syncSettingsFromState(state)

      return
    }

    if (state.minigameId !== selectedIdRef.current) {
      return
    }

    if (sandboxIdRef.current && state.sandboxId !== sandboxIdRef.current) {
      return
    }

    sandboxIdRef.current = state.sandboxId
    setSandboxState(state)

    if (state.gameSettings !== undefined) {
      syncSettingsFromState(state)
    }
  })

  useEvent(EVENTS.MINIGAME.EVENT, (data) => {
    if (data.minigameId !== selectedIdRef.current) {
      return
    }

    dispatch(data.event, data.payload, data.targetPlayerId)
  })

  useEvent(EVENTS.MANAGER.ERROR_MESSAGE, (message) => {
    toast.error(t(message))
  })

  const handleSelectGame = useCallback(
    (manifest: MinigameManifest) => {
      let nextMode = modeRef.current

      if (nextMode === "versus" && !manifest.supportsVersus) {
        nextMode = "practice"
      } else if (nextMode === "practice" && !manifest.supportsPractice) {
        nextMode = "versus"
      }

      const nextSettings = resolveMinigameSettings(manifest)

      void preloadClientMinigame(manifest.id)
      gameSettingsRef.current = nextSettings
      setSelectedId(manifest.id)
      setMode(nextMode)
      setGameSettings(nextSettings)
      createSandbox(manifest.id, nextMode, nextSettings)
    },
    [createSandbox],
  )

  const handleModeChange = useCallback(
    (nextMode: "versus" | "practice") => {
      if (!selectedManifest || nextMode === modeRef.current) {
        return
      }

      if (nextMode === "versus" && !selectedManifest.supportsVersus) {
        return
      }

      if (nextMode === "practice" && !selectedManifest.supportsPractice) {
        return
      }

      setMode(nextMode)
      createSandbox(selectedManifest.id, nextMode, gameSettingsRef.current)
    },
    [selectedManifest, createSandbox],
  )

  const handleSettingChange = useCallback(
    (settingId: string, value: MinigameSettingValue) => {
      if (!selectedManifest) {
        return
      }

      const next = resolveMinigameSettings(selectedManifest, {
        ...gameSettingsRef.current,
        [settingId]: value,
      })

      gameSettingsRef.current = next
      setGameSettings(next)

      const id = sandboxIdRef.current

      if (id) {
        socket.emit(EVENTS.SANDBOX.UPDATE_SETTINGS, {
          sandboxId: id,
          gameSettings: next,
        })
      }
    },
    [selectedManifest, socket],
  )

  const handleStartRound = useCallback(() => {
    const id = sandboxIdRef.current

    if (!id) {
      return
    }

    clearCaches()
    socket.emit(EVENTS.SANDBOX.START_ROUND, {
      sandboxId: id,
      minigameId: selectedIdRef.current,
    })
  }, [socket, clearCaches])

  const handleSkipRound = useCallback(() => {
    const id = sandboxIdRef.current

    if (!id) {
      return
    }

    clearCaches()
    socket.emit(EVENTS.MINIGAME.SKIP, { gameId: id })
  }, [socket, clearCaches])

  const handleResetSession = useCallback(() => {
    const id = sandboxIdRef.current

    if (!id) {
      return
    }

    clearCaches()
    socket.emit(EVENTS.SANDBOX.RESET_SESSION, { sandboxId: id })
  }, [socket, clearCaches])

  const handlePreviewAwards = useCallback(() => {
    const id = sandboxIdRef.current

    if (!id) {
      return
    }

    socket.emit(EVENTS.SANDBOX.PREVIEW_AWARDS, { sandboxId: id })
  }, [socket])

  const handleAddBot = useCallback(() => {
    const id = sandboxIdRef.current

    if (!id) {
      return
    }

    socket.emit(EVENTS.SANDBOX.ADD_BOT, { sandboxId: id })
  }, [socket])

  const handleRemoveBot = useCallback(
    (botId: string) => {
      const id = sandboxIdRef.current

      if (!id) {
        return
      }

      evictPlayer(botId)
      setSelectedBotId((prev) => (prev === botId ? "" : prev))
      socket.emit(EVENTS.SANDBOX.REMOVE_BOT, { sandboxId: id, botId })
    },
    [socket, evictPlayer],
  )

  const handleBotAction = useCallback(
    (botId: string, type: string, payload?: unknown) => {
      const id = sandboxIdRef.current

      if (!id) {
        return
      }

      socket.emit(EVENTS.SANDBOX.BOT_ACTION, {
        sandboxId: id,
        botId,
        type,
        payload,
      })
    },
    [socket],
  )

  const handleHostAction = useCallback(
    (type: string, payload?: unknown) => {
      const id = sandboxIdRef.current

      if (!id) {
        return
      }

      socket.emit(EVENTS.MINIGAME.HOST_ACTION, {
        gameId: id,
        data: { type, payload },
      })
    },
    [socket],
  )

  const handleSimulatePractice = useCallback(
    (correct: boolean, bot?: MinigamePlayer, roundCompleted?: boolean) => {
      const id = sandboxIdRef.current

      if (!id) {
        return
      }

      socket.emit(EVENTS.SANDBOX.SIMULATE_PRACTICE_ANSWER, {
        sandboxId: id,
        correct,
        playerId: bot?.id,
        username: bot?.username,
        ...(roundCompleted ? { roundCompleted: true } : {}),
      })
    },
    [socket],
  )

  const handleToolbarSimulatePractice = useCallback(
    (correct: boolean) => {
      handleSimulatePractice(correct, selectedBot)
    },
    [handleSimulatePractice, selectedBot],
  )

  const handleAwardsComplete = useCallback(() => {
    toast.success(
      t("manager:sandbox.awardsComplete", "Award ceremony preview finished"),
    )
  }, [t])

  const handleBack = useCallback(() => {
    void navigate({ to: "/manager/config" })
  }, [navigate])

  return (
    <div className="font-display flex h-svh w-screen flex-col overflow-hidden bg-zinc-950 text-zinc-100 lg:flex-row">
      <SandboxSidebar
        manifests={manifests}
        selectedId={selectedId}
        onSelect={handleSelectGame}
        onBack={handleBack}
      />

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <SandboxToolbar
          manifest={selectedManifest}
          state={sandboxState}
          mode={mode}
          gameSettings={gameSettings}
          onSettingChange={handleSettingChange}
          onModeChange={handleModeChange}
          onStartRound={handleStartRound}
          onSkipRound={handleSkipRound}
          onResetSession={handleResetSession}
          onPreviewAwards={handlePreviewAwards}
          onAddBot={handleAddBot}
          onSimulatePractice={handleToolbarSimulatePractice}
          onHostAction={handleHostAction}
        />

        <main className="grid min-h-0 flex-1 gap-4 overflow-y-auto bg-[radial-gradient(circle_at_top,_rgba(255,153,0,0.08),_transparent_50%)] p-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] lg:overflow-hidden">
          <SandboxHostPreview
            manifest={selectedManifest}
            plugin={selectedPlugin}
            state={sandboxState}
            mode={mode}
            onEvent={onEvent}
            onHostAction={handleHostAction}
            onStartRound={handleStartRound}
            onPreviewAwards={handlePreviewAwards}
            onAwardsComplete={handleAwardsComplete}
          />

          <SandboxPlayerPreview
            manifest={selectedManifest}
            plugin={selectedPlugin}
            state={sandboxState}
            mode={mode}
            selectedBotId={selectedBot?.id ?? ""}
            onSelectBot={setSelectedBotId}
            onPlayerEvent={onPlayerEvent}
            onBotAction={handleBotAction}
            onAddBot={handleAddBot}
            onRemoveBot={handleRemoveBot}
            onSimulatePractice={handleSimulatePractice}
          />
        </main>

        <SandboxInspector
          sandboxId={sandboxState?.sandboxId ?? null}
          eventLog={sandboxState?.eventLog ?? []}
          players={sandboxState?.players ?? []}
          bots={sandboxState?.bots ?? []}
          onRemoveBot={handleRemoveBot}
        />
      </div>
    </div>
  )
}

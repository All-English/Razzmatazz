import { EVENTS } from "@razzia/common/constants"
import type {
  MinigameManifest,
  MinigamePlayer,
} from "@razzia/common/types/game"
import type { SandboxState } from "@razzia/common/types/game/socket"
import {
  getClientMinigame,
  listClientMinigameManifests,
} from "@razzia/minigames/client-registry"
import {
  useEvent,
  useSocket,
} from "@razzia/web/features/game/contexts/socket-context"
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

const getDefaultMode = (manifest: MinigameManifest): "versus" | "practice" => {
  if (manifest.supportsVersus) {
    return "versus"
  }

  return "practice"
}

export const SandboxWorkspace = () => {
  const { t } = useTranslation(["manager"])
  const { socket } = useSocket()
  const navigate = useNavigate()
  const { dispatch, onEvent, onPlayerEvent, clear } = useMinigameEventBus()

  const manifests = useMemo(() => listClientMinigameManifests(true), [])
  const [selectedId, setSelectedId] = useState<string>(
    () => manifests.at(0)?.id ?? "",
  )
  const [mode, setMode] = useState<"versus" | "practice">(() => {
    const first = manifests.at(0)

    return first ? getDefaultMode(first) : "versus"
  })
  const [sandboxState, setSandboxState] = useState<SandboxState | null>(null)
  const sandboxIdRef = useRef<string | null>(null)
  const selectedIdRef = useRef<string>(selectedId)

  useEffect(() => {
    selectedIdRef.current = selectedId
  }, [selectedId])

  const selectedManifest =
    manifests.find((item) => item.id === selectedId) ?? null
  const selectedPlugin = selectedId ? getClientMinigame(selectedId) : undefined

  const createSandbox = useCallback(
    (minigameId: string, nextMode: "versus" | "practice") => {
      if (!minigameId) {
        return
      }

      clear()
      setSandboxState(null)
      socket.emit(EVENTS.SANDBOX.CREATE, {
        minigameId,
        mode: nextMode,
        botCount: DEFAULT_BOT_COUNT,
      })
    },
    [socket, clear],
  )

  useEffect(() => {
    const first = manifests.at(0)

    if (!first) {
      return
    }

    socket.emit(EVENTS.SANDBOX.CREATE, {
      minigameId: first.id,
      mode: getDefaultMode(first),
      botCount: DEFAULT_BOT_COUNT,
    })

    return () => {
      const currentSandboxId = sandboxIdRef.current

      if (currentSandboxId) {
        socket.emit(EVENTS.SANDBOX.DESTROY, { sandboxId: currentSandboxId })
        sandboxIdRef.current = null
      }

      clear()
    }
  }, [manifests, socket, clear])

  useEvent(EVENTS.SANDBOX.CREATED, (state) => {
    sandboxIdRef.current = state.sandboxId
    setSandboxState(state)
  })

  useEvent(EVENTS.SANDBOX.STATE, (state) => {
    if (sandboxIdRef.current && state.sandboxId !== sandboxIdRef.current) {
      return
    }

    sandboxIdRef.current = state.sandboxId
    setSandboxState(state)
  })

  useEvent(EVENTS.MINIGAME.EVENT, (data) => {
    if (data.minigameId !== selectedIdRef.current) {
      return
    }

    dispatch(data.event, data.payload, data.targetPlayerId)
  })

  useEvent(EVENTS.MANAGER.ERROR_MESSAGE, (message) => {
    toast.error(message)
  })

  const handleSelectGame = (manifest: MinigameManifest) => {
    let nextMode = mode

    if (nextMode === "versus" && !manifest.supportsVersus) {
      nextMode = "practice"
    } else if (nextMode === "practice" && !manifest.supportsPractice) {
      nextMode = "versus"
    }

    setSelectedId(manifest.id)
    setMode(nextMode)
    createSandbox(manifest.id, nextMode)
  }

  const handleModeChange = (nextMode: "versus" | "practice") => {
    if (!selectedManifest || nextMode === mode) {
      return
    }

    if (nextMode === "versus" && !selectedManifest.supportsVersus) {
      return
    }

    if (nextMode === "practice" && !selectedManifest.supportsPractice) {
      return
    }

    setMode(nextMode)
    createSandbox(selectedManifest.id, nextMode)
  }

  const handleStartRound = () => {
    const id = sandboxState?.sandboxId

    if (!id) {
      return
    }

    socket.emit(EVENTS.SANDBOX.START_ROUND, {
      sandboxId: id,
      minigameId: selectedId,
    })
  }

  const handleSkipRound = () => {
    const id = sandboxState?.sandboxId

    if (!id) {
      return
    }

    socket.emit(EVENTS.MINIGAME.SKIP, { gameId: id })
  }

  const handleResetSession = () => {
    const id = sandboxState?.sandboxId

    if (!id) {
      return
    }

    socket.emit(EVENTS.SANDBOX.RESET_SESSION, { sandboxId: id })
  }

  const handlePreviewAwards = () => {
    const id = sandboxState?.sandboxId

    if (!id) {
      return
    }

    socket.emit(EVENTS.SANDBOX.PREVIEW_AWARDS, { sandboxId: id })
  }

  const handleAddBot = () => {
    const id = sandboxState?.sandboxId

    if (!id) {
      return
    }

    socket.emit(EVENTS.SANDBOX.ADD_BOT, { sandboxId: id })
  }

  const handleRemoveBot = (botId: string) => {
    const id = sandboxState?.sandboxId

    if (!id) {
      return
    }

    socket.emit(EVENTS.SANDBOX.REMOVE_BOT, { sandboxId: id, botId })
  }

  const handleBotAction = (botId: string, type: string, payload?: unknown) => {
    const id = sandboxState?.sandboxId

    if (!id) {
      return
    }

    socket.emit(EVENTS.SANDBOX.BOT_ACTION, {
      sandboxId: id,
      botId,
      type,
      payload,
    })
  }

  const handleHostAction = (type: string, payload?: unknown) => {
    const id = sandboxState?.sandboxId

    if (!id) {
      return
    }

    socket.emit(EVENTS.MINIGAME.HOST_ACTION, {
      gameId: id,
      data: { type, payload },
    })
  }

  const handleSimulatePractice = (
    correct: boolean,
    bot?: MinigamePlayer,
    roundCompleted?: boolean,
  ) => {
    const id = sandboxState?.sandboxId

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
  }

  const handleAwardsComplete = () => {
    toast.success(
      t("manager:sandbox.awardsComplete", "Award ceremony preview finished"),
    )
  }

  return (
    <div className="font-display flex h-svh w-screen flex-col overflow-hidden bg-zinc-950 text-zinc-100 lg:flex-row">
      <SandboxSidebar
        manifests={manifests}
        selectedId={selectedId}
        onSelect={handleSelectGame}
        onBack={() => navigate({ to: "/manager/config" })}
      />

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <SandboxToolbar
          manifest={selectedManifest}
          state={sandboxState}
          mode={mode}
          onModeChange={handleModeChange}
          onStartRound={handleStartRound}
          onSkipRound={handleSkipRound}
          onResetSession={handleResetSession}
          onPreviewAwards={handlePreviewAwards}
          onAddBot={handleAddBot}
          onSimulatePractice={(correct) => handleSimulatePractice(correct)}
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
            onPlayerEvent={onPlayerEvent}
            onBotAction={handleBotAction}
            onAddBot={handleAddBot}
            onRemoveBot={handleRemoveBot}
            onSimulatePractice={handleSimulatePractice}
          />
        </main>

        <SandboxInspector
          eventLog={sandboxState?.eventLog ?? []}
          players={sandboxState?.players ?? []}
          bots={sandboxState?.bots ?? []}
          onRemoveBot={handleRemoveBot}
        />
      </div>
    </div>
  )
}

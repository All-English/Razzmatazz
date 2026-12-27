import { EVENTS } from "@razzia/common/constants"
import { DEFAULT_TEAM_CONFIG } from "@razzia/common/utils/teams"
import { STATUS } from "@razzia/common/types/game/status"
import AlertDialog from "@razzia/web/components/AlertDialog"
import Loader from "@razzia/web/components/Loader"
import GameWrapper from "@razzia/web/features/game/components/GameWrapper"
import {
  clearMinigamePacketBuffer,
  installMinigamePacketBuffer,
} from "@razzia/web/features/game/components/states/useMinigameBridge"
import {
  socketClient,
  useEvent,
  useSocket,
} from "@razzia/web/features/game/contexts/socket-context"
import { useGameModeStore } from "@razzia/web/features/game/stores/gameMode"
import { useManagerStore } from "@razzia/web/features/game/stores/manager"
import { useQuestionStore } from "@razzia/web/features/game/stores/question"
import {
  GAME_STATE_COMPONENTS_MANAGER,
  MANAGER_SKIP_EVENTS,
  isKeyOf,
} from "@razzia/web/features/game/utils/constants"
import { ConfigProvider } from "@razzia/web/features/manager/contexts/config-context"
import { useManagerApi } from "@razzia/web/features/manager/contexts/manager-api-context"
import { createFileRoute, useNavigate, useParams } from "@tanstack/react-router"
import { useEffect, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

const ManagerGamePage = () => {
  const navigate = useNavigate()
  const { gameId: gameIdParam } = useParams({ from: "/party/manager/$gameId" })
  const { socket, isConnected } = useSocket()
  const { mode: backendMode, config, socketAuthenticated } = useManagerApi()
  const {
    gameId,
    status,
    setGameId,
    setInviteCode,
    setStatus,
    setPlayers,
    resetGame,
    setActiveQuizzId,
    setSessionTimer,
    setLobbyPoll,
    setLocked,
    setAutoAdvance,
    setTeamConfig,
    setJoinUrlInfo,
  } = useManagerStore()
  const { setQuestionStates } = useQuestionStore()
  const { setMode, setMinigameOptions, setRaceOptions } = useGameModeStore()
  const { t } = useTranslation()

  useEffect(() => {
    installMinigamePacketBuffer(socket)
  }, [socket])

  useEvent(EVENTS.GAME.STATUS, ({ name, data }) => {
    if (name in GAME_STATE_COMPONENTS_MANAGER) {
      setStatus(name, data)

      if (name === STATUS.SHOW_ROOM) {
        if ("locked" in data && typeof data.locked === "boolean") {
          setLocked(data.locked)
        }

        const roomPublicJoinUrl =
          "publicJoinUrl" in data && typeof data.publicJoinUrl === "string"
            ? data.publicJoinUrl
            : undefined
        const roomLanIp =
          "lanIp" in data && typeof data.lanIp === "string"
            ? data.lanIp
            : undefined

        if (roomPublicJoinUrl !== undefined || roomLanIp !== undefined) {
          setJoinUrlInfo({
            ...(roomPublicJoinUrl !== undefined
              ? { publicJoinUrl: roomPublicJoinUrl }
              : {}),
            ...(roomLanIp !== undefined ? { lanIp: roomLanIp } : {}),
          })
        }
      }

      if (name === STATUS.SHOW_ROOM || name === STATUS.FINISHED) {
        setSessionTimer(null)
        setAutoAdvance({ enabled: false, remainingMs: null })
      }

      if (
        name === STATUS.RACE_PROGRESS ||
        (name === STATUS.FINISHED && "raceSummary" in data && data.raceSummary)
      ) {
        setQuestionStates(null)
      }

      if (name !== STATUS.SHOW_ROOM) {
        setLobbyPoll(null)
      }

      if (
        name !== STATUS.MINIGAME_ACTIVE &&
        name !== STATUS.PRACTICE_PROGRESS
      ) {
        clearMinigamePacketBuffer()
      }
    }
  })

  useEvent(EVENTS.GAME.SESSION_TIMER, (timer) => {
    setSessionTimer(timer)
  })

  useEvent(EVENTS.GAME.LOBBY_POLL, (poll) => {
    setLobbyPoll(poll)
  })

  useEvent(EVENTS.GAME.ROOM_LOCK_CHANGED, (locked) => {
    setLocked(locked)
  })

  useEvent(EVENTS.GAME.AUTO_ADVANCE, (state) => {
    setAutoAdvance(state)
  })

  useEvent(EVENTS.GAME.TEAM_CONFIG, (teamConfig) => {
    setTeamConfig(teamConfig)
  })

  useEffect(() => {
    if (
      isConnected &&
      gameIdParam &&
      (backendMode !== "convex" || socketAuthenticated)
    ) {
      clearMinigamePacketBuffer()
      socket.emit(EVENTS.MANAGER.RECONNECT, { gameId: gameIdParam })
    }
  }, [isConnected, gameIdParam, backendMode, socketAuthenticated, socket])

  useEffect(() => {
    if (backendMode === "local" && isConnected) {
      socket.emit(EVENTS.MANAGER.GET_CONFIG)
    }
  }, [backendMode, isConnected, socket])

  useEvent(
    EVENTS.MANAGER.SUCCESS_RECONNECT,
    ({
      gameId: reconnectGameId,
      inviteCode,
      status: reconnectStatus,
      players,
      currentQuestion,
      quizzId,
      mode: reconnectMode,
      sessionTimer,
      lobbyPoll,
      locked,
      autoAdvance,
      teamConfig,
      minigameOptions,
      raceOptions,
      canReverseRace,
      publicJoinUrl,
      lanIp,
    }) => {
      let nextStatusData = reconnectStatus.data

      let resolvedPublicJoinUrl: string | undefined = undefined

      if (typeof publicJoinUrl === "string") {
        resolvedPublicJoinUrl = publicJoinUrl
      } else if (
        reconnectStatus.name === STATUS.SHOW_ROOM &&
        "publicJoinUrl" in reconnectStatus.data &&
        typeof reconnectStatus.data.publicJoinUrl === "string"
      ) {
        resolvedPublicJoinUrl = reconnectStatus.data.publicJoinUrl
      }

      let resolvedLanIp: string | undefined = undefined

      if (typeof lanIp === "string") {
        resolvedLanIp = lanIp
      } else if (
        reconnectStatus.name === STATUS.SHOW_ROOM &&
        "lanIp" in reconnectStatus.data &&
        typeof reconnectStatus.data.lanIp === "string"
      ) {
        resolvedLanIp = reconnectStatus.data.lanIp
      }

      if (
        reconnectStatus.name === STATUS.SHOW_ROOM &&
        typeof canReverseRace === "boolean" &&
        (!("canReverseRace" in reconnectStatus.data) ||
          reconnectStatus.data.canReverseRace === undefined)
      ) {
        nextStatusData = {
          ...reconnectStatus.data,
          canReverseRace,
        }
      }

      setGameId(reconnectGameId)
      setInviteCode(inviteCode)
      setStatus(reconnectStatus.name, nextStatusData)
      setPlayers(players)
      setQuestionStates(
        reconnectStatus.name === STATUS.RACE_PROGRESS ||
          (reconnectStatus.name === STATUS.FINISHED &&
            "raceSummary" in reconnectStatus.data &&
            reconnectStatus.data.raceSummary)
          ? null
          : currentQuestion,
      )
      setActiveQuizzId(quizzId)
      setSessionTimer(sessionTimer ?? null)
      setLobbyPoll(lobbyPoll ?? null)
      setAutoAdvance(autoAdvance ?? { enabled: false, remainingMs: null })
      setTeamConfig(teamConfig ?? { ...DEFAULT_TEAM_CONFIG })
      setJoinUrlInfo({
        ...(resolvedPublicJoinUrl !== undefined
          ? { publicJoinUrl: resolvedPublicJoinUrl }
          : {}),
        ...(resolvedLanIp !== undefined ? { lanIp: resolvedLanIp } : {}),
      })

      let reconnectLocked = false

      if (typeof locked === "boolean") {
        reconnectLocked = locked
      } else if (
        "locked" in reconnectStatus.data &&
        typeof reconnectStatus.data.locked === "boolean"
      ) {
        reconnectLocked = reconnectStatus.data.locked
      }

      setLocked(reconnectLocked)

      if (reconnectMode) {
        setMode(reconnectMode)
      }

      if (minigameOptions !== undefined) {
        setMinigameOptions(minigameOptions)
      }

      if (raceOptions) {
        setRaceOptions(raceOptions)
      }
    },
  )

  useEvent(EVENTS.GAME.RESET, (message) => {
    clearMinigamePacketBuffer()
    navigate({ to: "/manager/config" })
    resetGame()
    setQuestionStates(null)
    toast.error(t(message))
  })

  const [showExitConfirm, setShowExitConfirm] = useState(false)

  const handleSkip = () => {
    if (!status || !gameId) {
      return
    }

    if (isKeyOf(MANAGER_SKIP_EVENTS, status.name)) {
      socket.emit(MANAGER_SKIP_EVENTS[status.name], { gameId })
    }
  }

  const triggerExitConfirmation = () => {
    setShowExitConfirm(true)
  }

  const handleConfirmExit = () => {
    setShowExitConfirm(false)
    clearMinigamePacketBuffer()

    if (gameId) {
      socket.emit(EVENTS.MANAGER.EXIT_GAME, { gameId })
    }

    navigate({ to: "/manager/config" })
    resetGame()
    setQuestionStates(null)
  }

  const handleEndEarly = () => {
    if (gameId) {
      socket.emit(EVENTS.MANAGER.END_GAME_EARLY, { gameId })
    }
  }

  const CurrentComponent =
    status && isKeyOf(GAME_STATE_COMPONENTS_MANAGER, status.name)
      ? GAME_STATE_COMPONENTS_MANAGER[status.name]
      : null

  const defaultMockConfig = { quizz: [], results: [], folders: [], trash: [] }

  if (!status) {
    return (
      <ConfigProvider data={config ?? defaultMockConfig}>
        <GameWrapper statusName={undefined} manager>
          <div className="flex flex-1 flex-col items-center justify-center gap-3 px-4">
            <Loader className="h-24" />
            <p className="text-2xl font-bold text-white drop-shadow-md">
              {isConnected ? t("common:reconnecting") : t("common:connecting")}
            </p>
          </div>
        </GameWrapper>
      </ConfigProvider>
    )
  }

  return (
    <ConfigProvider data={config ?? defaultMockConfig}>
      <GameWrapper
        statusName={status.name}
        onNext={handleSkip}
        onBack={
          status.name === STATUS.SHOW_ROOM ||
          status.name === STATUS.PRACTICE_PROGRESS ||
          status.name === STATUS.RACE_PROGRESS
            ? triggerExitConfirmation
            : undefined
        }
        onExit={
          status.name === STATUS.FINISHED ? triggerExitConfirmation : undefined
        }
        onEndEarly={
          status.name !== STATUS.FINISHED &&
          status.name !== STATUS.SHOW_ROOM &&
          status.name !== STATUS.RACE_PROGRESS
            ? handleEndEarly
            : undefined
        }
        manager
      >
        {CurrentComponent && (
          <CurrentComponent data={status.data as never} manager />
        )}
      </GameWrapper>

      <AlertDialog
        open={showExitConfirm}
        onOpenChange={setShowExitConfirm}
        title={t("manager:exitGameTitle", "Exit Game?")}
        description={t(
          "manager:exitGameDescription",
          "Are you sure you want to exit? The game will be closed and all players will be disconnected.",
        )}
        confirmLabel={t("manager:exitConfirmLabel", "Exit Game")}
        onConfirm={handleConfirmExit}
      />
    </ConfigProvider>
  )
}

export const Route = createFileRoute("/party/manager/$gameId")({
  component: ManagerGamePage,
  onLeave: ({ params: { gameId } }) => {
    clearMinigamePacketBuffer()
    socketClient.emit(EVENTS.MANAGER.LEAVE, { gameId })
    useManagerStore.getState().resetGame()
    useQuestionStore.getState().setQuestionStates(null)
  },
})

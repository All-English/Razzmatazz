import { EVENTS } from "@razzia/common/constants"
import type { MinigamePlayer } from "@razzia/common/types/game"
import { DEFAULT_TEAM_CONFIG } from "@razzia/common/utils/teams"
import { STATUS } from "@razzia/common/types/game/status"
import { getClientMinigame } from "@razzia/minigames/client-registry"
import Loader from "@razzia/web/components/Loader"
import GameWrapper from "@razzia/web/features/game/components/GameWrapper"
import MinigameErrorBoundary from "@razzia/web/features/game/components/states/MinigameErrorBoundary"
import {
  clearMinigamePacketBuffer,
  installMinigamePacketBuffer,
  useMinigameBridge,
} from "@razzia/web/features/game/components/states/useMinigameBridge"
import {
  socketClient,
  useEvent,
  useSocket,
} from "@razzia/web/features/game/contexts/socket-context"
import { usePlayerStore } from "@razzia/web/features/game/stores/player"
import { useQuestionStore } from "@razzia/web/features/game/stores/question"
import {
  GAME_STATE_COMPONENTS,
  isKeyOf,
} from "@razzia/web/features/game/utils/constants"
import {
  GAME_PIN_STORAGE_KEY,
  RECONNECT_TOKEN_STORAGE_KEY,
  safeLocalStorageGet,
  safeLocalStorageRemove,
  safeLocalStorageSet,
} from "@razzia/web/lib/storage"
import { createFileRoute, useNavigate, useParams } from "@tanstack/react-router"
import { useCallback, useEffect, useMemo } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

const EMPTY_PLAYERS: MinigamePlayer[] = []

interface PracticePlayerOverlayProps {
  practiceMinigameId: string
}

const PracticePlayerOverlay = ({
  practiceMinigameId,
}: PracticePlayerOverlayProps) => {
  const { socket, clientId } = useSocket()
  const { gameId, player } = usePlayerStore()
  const plugin = getClientMinigame(practiceMinigameId)
  const { onEvent, timeLeft } = useMinigameBridge(practiceMinigameId)

  const sendAction = useCallback(
    (type: string, payload?: unknown) => {
      if (!gameId) {
        return
      }

      socket.emit(EVENTS.MINIGAME.PLAYER_ACTION, {
        gameId,
        data: { type, payload },
      })
    },
    [gameId, socket],
  )

  const username = player?.username ?? ""
  const avatar = player?.avatar
  const accessory = player?.accessory
  const teamId = player?.teamId

  const me = useMemo<MinigamePlayer>(
    () => ({
      id: socket.id ?? clientId,
      clientId,
      username,
      connected: true,
      ...(avatar ? { avatar } : {}),
      ...(accessory ? { accessory } : {}),
      ...(teamId ? { teamId } : {}),
    }),
    [socket.id, clientId, username, avatar, accessory, teamId],
  )

  if (!plugin?.PracticePlayerView) {
    return null
  }

  const { PracticePlayerView } = plugin

  return (
    <MinigameErrorBoundary
      minigameName={plugin.manifest.name}
      resetKey={practiceMinigameId}
    >
      <PracticePlayerView
        me={me}
        players={EMPTY_PLAYERS}
        roundNumber={player?.practiceRound ?? 1}
        timeLeft={timeLeft}
        sendAction={sendAction}
        onEvent={onEvent}
      />
    </MinigameErrorBoundary>
  )
}

const PlayerGamePage = () => {
  const navigate = useNavigate()
  const { socket, isConnected } = useSocket()
  const { gameId: gameIdParam } = useParams({ from: "/party/$gameId" })
  const {
    status,
    practiceMinigameId,
    setPlayer,
    setGameId,
    setInviteCode,
    setStatus,
    setLobbyPoll,
    setTeamConfig,
    setPracticeMinigameId,
    reset,
    resetPracticeStats,
  } = usePlayerStore()
  const { setQuestionStates } = useQuestionStore()
  const { t } = useTranslation()

  useEffect(() => {
    installMinigamePacketBuffer(socket)
  }, [socket])

  useEffect(() => {
    if (isConnected && gameIdParam) {
      clearMinigamePacketBuffer()
      const reconnectToken = safeLocalStorageGet(RECONNECT_TOKEN_STORAGE_KEY)

      socket.emit(EVENTS.PLAYER.RECONNECT, {
        gameId: gameIdParam,
        ...(reconnectToken ? { reconnectToken } : {}),
      })
    }
  }, [isConnected, gameIdParam, socket])

  useEvent(
    EVENTS.PLAYER.SUCCESS_RECONNECT,
    ({
      gameId: reconnectGameId,
      inviteCode,
      status: reconnectStatus,
      player,
      currentQuestion,
      lobbyPoll,
      teamConfig,
      practiceMinigameId: reconnectPracticeMinigameId,
      practiceRound,
      reconnectToken,
    }) => {
      if (reconnectToken) {
        safeLocalStorageSet(RECONNECT_TOKEN_STORAGE_KEY, reconnectToken)
      }

      setGameId(reconnectGameId)
      setInviteCode(inviteCode)
      setStatus(reconnectStatus.name, reconnectStatus.data)
      setPlayer({
        ...player,
        ...(practiceRound !== undefined ? { practiceRound } : {}),
      })
      setQuestionStates(currentQuestion)
      setLobbyPoll(lobbyPoll ?? null)
      setTeamConfig(teamConfig ?? { ...DEFAULT_TEAM_CONFIG })
      setPracticeMinigameId(reconnectPracticeMinigameId ?? null)
    },
  )

  useEvent(EVENTS.GAME.LOBBY_POLL, (poll) => {
    setLobbyPoll(poll)
  })

  useEvent(EVENTS.GAME.TEAM_CONFIG, (teamConfig) => {
    setTeamConfig(teamConfig)
  })

  useEvent(EVENTS.PLAYER.UPDATE, (updatedPlayer) => {
    setPlayer(updatedPlayer)
  })

  useEvent(EVENTS.GAME.STATUS, ({ name, data }) => {
    if (name in GAME_STATE_COMPONENTS) {
      setStatus(name, data)
    }

    if (name !== STATUS.WAIT) {
      setLobbyPoll(null)
    }

    if (
      (name === STATUS.BUILD_SENTENCE || name === STATUS.FINISHED) &&
      "practiceMinigameId" in data &&
      data.practiceMinigameId !== undefined
    ) {
      setPracticeMinigameId(data.practiceMinigameId)
    } else if (
      name === STATUS.WAIT ||
      name === STATUS.SHOW_START ||
      name === STATUS.SHOW_ROOM
    ) {
      clearMinigamePacketBuffer()
      setPracticeMinigameId(null)
    } else if (
      name === STATUS.MINIGAME_INTRO ||
      name === STATUS.MINIGAME_SUMMARY
    ) {
      clearMinigamePacketBuffer()
    }

    // New game starting — reset practice stats from previous session
    if (name === STATUS.SHOW_START) {
      resetPracticeStats()
    }
  })

  useEvent(EVENTS.GAME.RESET, (message) => {
    clearMinigamePacketBuffer()
    safeLocalStorageRemove(GAME_PIN_STORAGE_KEY)
    safeLocalStorageRemove(RECONNECT_TOKEN_STORAGE_KEY)
    navigate({ to: "/" })
    reset()
    setQuestionStates(null)
    toast.error(t(message))
  })

  if (!gameIdParam) {
    return null
  }

  const CurrentComponent =
    status && isKeyOf(GAME_STATE_COMPONENTS, status.name)
      ? GAME_STATE_COMPONENTS[status.name]
      : null

  if (!status) {
    return (
      <GameWrapper statusName={undefined}>
        <div className="flex flex-1 flex-col items-center justify-center gap-3 px-4">
          <Loader className="h-24" />
          <p className="text-2xl font-bold text-white drop-shadow-md">
            {isConnected ? t("common:reconnecting") : t("common:connecting")}
          </p>
        </div>
      </GameWrapper>
    )
  }

  return (
    <>
      <GameWrapper statusName={status.name}>
        {CurrentComponent && <CurrentComponent data={status.data as never} />}
      </GameWrapper>
      {practiceMinigameId && (
        <PracticePlayerOverlay practiceMinigameId={practiceMinigameId} />
      )}
    </>
  )
}

export const Route = createFileRoute("/party/$gameId")({
  component: PlayerGamePage,
  onLeave: ({ params: { gameId } }) => {
    clearMinigamePacketBuffer()
    socketClient.emit(EVENTS.PLAYER.LEAVE, { gameId })
    usePlayerStore.getState().reset()
    useQuestionStore.getState().setQuestionStates(null)
  },
})

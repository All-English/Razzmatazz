import { EVENTS } from "@razzia/common/constants"
import type { MinigamePlayer } from "@razzia/common/types/game"
import { STATUS } from "@razzia/common/types/game/status"
import { getClientMinigame } from "@razzia/minigames/client-registry"
import type { MinigameEventHandler } from "@razzia/minigames/sdk/client-types"
import GameWrapper from "@razzia/web/features/game/components/GameWrapper"
import MinigameErrorBoundary from "@razzia/web/features/game/components/states/MinigameErrorBoundary"
import { useMinigameBridge } from "@razzia/web/features/game/components/states/useMinigameBridge"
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
import { createFileRoute, useNavigate, useParams } from "@tanstack/react-router"
import {
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
} from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

interface BufferedMinigamePacket {
  minigameId: string
  event: string
  payload: unknown
}

const EMPTY_PLAYERS: MinigamePlayer[] = []
const MAX_BUFFERED_PACKETS = 16

interface PracticePlayerOverlayProps {
  practiceMinigameId: string
  bufferedPacketsRef: RefObject<BufferedMinigamePacket[]>
  overlayMountedRef: RefObject<boolean>
}

const PracticePlayerOverlay = ({
  practiceMinigameId,
  bufferedPacketsRef,
  overlayMountedRef,
}: PracticePlayerOverlayProps) => {
  const { socket, clientId } = useSocket()
  const { gameId, player } = usePlayerStore()
  const plugin = getClientMinigame(practiceMinigameId)
  const { onEvent, timeLeft } = useMinigameBridge(practiceMinigameId)

  useEffect(() => {
    overlayMountedRef.current = true

    return () => {
      overlayMountedRef.current = false
    }
  }, [overlayMountedRef])

  const onEventWithReplay = useCallback(
    (event: string, handler: MinigameEventHandler) => {
      const unsubscribe = onEvent(event, handler)
      const pending = bufferedPacketsRef.current
      const remaining: BufferedMinigamePacket[] = []
      const matched: BufferedMinigamePacket[] = []

      for (const packet of pending) {
        if (
          packet.minigameId === practiceMinigameId &&
          packet.event === event
        ) {
          matched.push(packet)
        } else {
          remaining.push(packet)
        }
      }

      if (matched.length > 0) {
        bufferedPacketsRef.current = remaining

        for (const packet of matched) {
          handler(packet.payload)
        }
      }

      return unsubscribe
    },
    [bufferedPacketsRef, onEvent, practiceMinigameId],
  )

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

  const me = useMemo<MinigamePlayer>(
    () => ({
      id: socket.id ?? clientId,
      clientId,
      username,
      connected: true,
      ...(avatar ? { avatar } : {}),
      ...(accessory ? { accessory } : {}),
    }),
    [socket.id, clientId, username, avatar, accessory],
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
        onEvent={onEventWithReplay}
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
    setPracticeMinigameId,
    reset,
    resetPracticeStats,
  } = usePlayerStore()
  const { setQuestionStates } = useQuestionStore()
  const { t } = useTranslation()
  const bufferedPacketsRef = useRef<BufferedMinigamePacket[]>([])
  const overlayMountedRef = useRef(false)

  useEffect(() => {
    if (isConnected && gameIdParam) {
      socket.emit(EVENTS.PLAYER.RECONNECT, { gameId: gameIdParam })
    }
  }, [isConnected, gameIdParam, socket])

  useEvent(EVENTS.MINIGAME.EVENT, (packet) => {
    if (overlayMountedRef.current) {
      return
    }

    const next = [...bufferedPacketsRef.current, packet]

    if (next.length > MAX_BUFFERED_PACKETS) {
      next.shift()
    }

    bufferedPacketsRef.current = next
  })

  useEvent(
    EVENTS.PLAYER.SUCCESS_RECONNECT,
    ({
      gameId: reconnectGameId,
      inviteCode,
      status: reconnectStatus,
      player,
      currentQuestion,
      lobbyPoll,
      practiceMinigameId: reconnectPracticeMinigameId,
    }) => {
      setGameId(reconnectGameId)
      setInviteCode(inviteCode)
      setStatus(reconnectStatus.name, reconnectStatus.data)
      setPlayer(player)
      setQuestionStates(currentQuestion)
      setLobbyPoll(lobbyPoll ?? null)
      setPracticeMinigameId(reconnectPracticeMinigameId ?? null)
    },
  )

  useEvent(EVENTS.GAME.LOBBY_POLL, (poll) => {
    setLobbyPoll(poll)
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
      bufferedPacketsRef.current = []
      setPracticeMinigameId(null)
    }

    // New game starting — reset practice stats from previous session
    if (name === STATUS.SHOW_START) {
      resetPracticeStats()
    }
  })

  useEvent(EVENTS.GAME.RESET, (message) => {
    bufferedPacketsRef.current = []
    localStorage.removeItem("game_pin")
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
    return null
  }

  return (
    <>
      <GameWrapper statusName={status.name}>
        {CurrentComponent && <CurrentComponent data={status.data as never} />}
      </GameWrapper>
      {practiceMinigameId && (
        <PracticePlayerOverlay
          practiceMinigameId={practiceMinigameId}
          bufferedPacketsRef={bufferedPacketsRef}
          overlayMountedRef={overlayMountedRef}
        />
      )}
    </>
  )
}

export const Route = createFileRoute("/party/$gameId")({
  component: PlayerGamePage,
  onLeave: ({ params: { gameId } }) => {
    socketClient.emit(EVENTS.PLAYER.LEAVE, { gameId })
  },
})

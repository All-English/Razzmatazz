import { EVENTS } from "@razzia/common/constants"
import type { CommonStatusDataMap } from "@razzia/common/types/game/status"
import { getClientMinigame } from "@razzia/minigames/client-registry"
import MinigameErrorBoundary from "@razzia/web/features/game/components/states/MinigameErrorBoundary"
import { useMinigameBridge } from "@razzia/web/features/game/components/states/useMinigameBridge"
import { useSocket } from "@razzia/web/features/game/contexts/socket-context"
import { usePlayerStore } from "@razzia/web/features/game/stores/player"
import { AlertCircle } from "lucide-react"
import { useCallback, useMemo } from "react"
import { useTranslation } from "react-i18next"

interface Props {
  data: CommonStatusDataMap["MINIGAME_ACTIVE"]
}

const MinigamePlayer = ({ data }: Props) => {
  const { t } = useTranslation()
  const { socket, clientId } = useSocket()
  const { gameId, player } = usePlayerStore()
  const plugin = getClientMinigame(data.minigameId)
  const { onEvent, timeLeft } = useMinigameBridge(data.minigameId)

  const username = player?.username

  const me = useMemo(() => {
    const byClient = data.players.find((p) => p.clientId === clientId)

    if (byClient) {
      return byClient
    }

    if (username) {
      const byName = data.players.find((p) => p.username === username)

      if (byName) {
        return byName
      }
    }

    return null
  }, [data.players, clientId, username])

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

  if (!plugin) {
    return (
      <section className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center px-4 py-8">
        <div className="flex w-full flex-col items-center gap-3 rounded-2xl border border-amber-400/30 bg-slate-900/90 p-6 text-center text-white shadow-xl backdrop-blur-md">
          <AlertCircle className="size-10 text-amber-300" />
          <h2 className="text-lg font-black">
            {t("game:minigameMissingTitle", "Mini-game not found")}
          </h2>
          <p className="text-sm text-white/70">
            {t("game:waitingForHost", "Waiting for the host…")}
          </p>
        </div>
      </section>
    )
  }

  if (!me) {
    return (
      <section className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center px-4 py-8">
        <div className="flex w-full flex-col items-center gap-3 rounded-2xl border border-white/15 bg-black/40 p-6 text-center text-white shadow-xl backdrop-blur-md">
          <h2 className="text-xl font-black">{data.name}</h2>
          <p className="animate-pulse text-sm text-white/70">
            {t("game:minigameSyncingPlayer", "Syncing player state…")}
          </p>
        </div>
      </section>
    )
  }

  const { PlayerView } = plugin

  return (
    <section className="mx-auto flex min-h-0 w-full max-w-5xl flex-1 flex-col items-center justify-center px-2 py-2 sm:px-4 sm:py-3">
      <MinigameErrorBoundary
        minigameName={plugin.manifest.name}
        resetKey={`${data.minigameId}-${data.roundNumber}`}
      >
        <PlayerView
          players={data.players}
          me={me}
          roundNumber={data.roundNumber}
          timeLeft={timeLeft}
          sendAction={sendAction}
          onEvent={onEvent}
        />
      </MinigameErrorBoundary>
    </section>
  )
}

export default MinigamePlayer

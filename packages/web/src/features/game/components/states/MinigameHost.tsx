import { EVENTS } from "@razzia/common/constants"
import type { CommonStatusDataMap } from "@razzia/common/types/game/status"
import { getClientMinigame } from "@razzia/minigames/client-registry"
import MinigameErrorBoundary from "@razzia/web/features/game/components/states/MinigameErrorBoundary"
import { useMinigameBridge } from "@razzia/web/features/game/components/states/useMinigameBridge"
import { useSocket } from "@razzia/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzia/web/features/game/stores/manager"
import { AlertCircle, SkipForward } from "lucide-react"
import { useCallback } from "react"
import { useTranslation } from "react-i18next"

interface Props {
  data: CommonStatusDataMap["MINIGAME_ACTIVE"]
  manager?: boolean
}

const MinigameHost = ({ data }: Props) => {
  const { t } = useTranslation()
  const { socket } = useSocket()
  const { gameId } = useManagerStore()
  const plugin = getClientMinigame(data.minigameId)
  const { onEvent, timeLeft } = useMinigameBridge(data.minigameId)

  const handleSkip = useCallback(() => {
    if (!gameId) {
      return
    }

    socket.emit(EVENTS.MINIGAME.SKIP, { gameId })
  }, [gameId, socket])

  const sendAction = useCallback(
    (type: string, payload?: unknown) => {
      if (!gameId) {
        return
      }

      socket.emit(EVENTS.MINIGAME.HOST_ACTION, {
        gameId,
        data: { type, payload },
      })
    },
    [gameId, socket],
  )

  if (!plugin) {
    return (
      <section className="mx-auto flex w-full max-w-lg flex-1 flex-col items-center justify-center px-4 py-8">
        <div className="flex w-full flex-col items-center gap-4 rounded-2xl border border-amber-400/30 bg-slate-900/90 p-6 text-center text-white shadow-2xl backdrop-blur-md">
          <div className="flex size-14 items-center justify-center rounded-full bg-amber-500/20 text-amber-300">
            <AlertCircle className="size-8" />
          </div>
          <h2 className="text-xl font-black">
            {t("game:minigameMissingTitle", "Mini-game not found")}
          </h2>
          <p className="text-sm text-white/70">
            {t("game:minigameMissingDesc", {
              defaultValue: 'Could not load client UI for "{{name}}" ({{id}}).',
              name: data.name,
              id: data.minigameId,
            })}
          </p>
          <button
            type="button"
            onClick={handleSkip}
            className="flex cursor-pointer items-center gap-1.5 rounded-xl bg-amber-500 px-5 py-2.5 text-sm font-bold text-slate-950 shadow-lg transition-all hover:bg-amber-400 active:scale-95"
          >
            <SkipForward className="size-4" />
            {t("game:minigameSkip", "Skip Mini-Game")}
          </button>
        </div>
      </section>
    )
  }

  const { HostView } = plugin

  return (
    <section className="mx-auto flex min-h-0 w-full max-w-[1680px] flex-1 flex-col items-center justify-center px-3 pt-0 pb-3 sm:px-5">
      <MinigameErrorBoundary
        minigameName={plugin.manifest.name}
        onSkip={handleSkip}
        resetKey={`${data.minigameId}-${data.roundNumber}`}
      >
        <HostView
          players={data.players}
          roundNumber={data.roundNumber}
          timeLeft={timeLeft}
          sendAction={sendAction}
          onEvent={onEvent}
        />
      </MinigameErrorBoundary>
    </section>
  )
}

export default MinigameHost

import { EVENTS } from "@razzia/common/constants"
import Reconnect from "@razzia/web/features/game/components/join/Reconnect"
import Room from "@razzia/web/features/game/components/join/Room"
import Username from "@razzia/web/features/game/components/join/Username"
import {
  useEvent,
  useSocket,
} from "@razzia/web/features/game/contexts/socket-context"
import { usePlayerStore } from "@razzia/web/features/game/stores/player"
import {
  GAME_PIN_STORAGE_KEY,
  RECONNECT_TOKEN_STORAGE_KEY,
  safeLocalStorageRemove,
} from "@razzia/web/lib/storage"
import { createFileRoute, useSearch } from "@tanstack/react-router"
import { useEffect } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

const PlayerAuthPage = () => {
  const { connect } = useSocket()
  const { player, gameId, reset } = usePlayerStore()
  const { pin } = useSearch({ from: "/(auth)/" })
  const { t } = useTranslation()

  const normalizedPin = pin?.replace(/\s/gu, "") ?? ""
  const isInvalidPlayer = Boolean(
    player && (!gameId || Boolean(player.username)),
  )

  useEffect(() => {
    connect()
  }, [connect])

  useEffect(() => {
    if (isInvalidPlayer) {
      reset()
    }
  }, [isInvalidPlayer, reset])

  // Only reset an existing pending player when a new/different ?pin= arrives in the URL
  // (never revert a fresh manual PIN entry while an old ?pin= is still clearing).
  useEffect(() => {
    if (!normalizedPin) {
      return
    }

    const state = usePlayerStore.getState()

    if (state.player && state.inviteCode !== normalizedPin) {
      state.reset()
    }
  }, [normalizedPin])

  useEvent(EVENTS.GAME.ERROR_MESSAGE, (message) => {
    toast.error(t(message))
  })

  useEvent(EVENTS.GAME.RESET, (message) => {
    safeLocalStorageRemove(GAME_PIN_STORAGE_KEY)
    safeLocalStorageRemove(RECONNECT_TOKEN_STORAGE_KEY)
    reset()
    toast.error(t(message))
  })

  if (player && !isInvalidPlayer) {
    return <Username />
  }

  return (
    <>
      <Room />
      <Reconnect />
    </>
  )
}

export const Route = createFileRoute("/(auth)/")({
  component: PlayerAuthPage,
})

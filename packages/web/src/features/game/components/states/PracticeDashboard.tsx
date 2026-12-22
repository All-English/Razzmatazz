import { EVENTS } from "@razzia/common/constants"
import type {
  MinigamePlayer,
  PracticeProgress,
} from "@razzia/common/types/game"
import type { ManagerStatusDataMap } from "@razzia/common/types/game/status"
import { getClientMinigame } from "@razzia/minigames/client-registry"
import MinigameErrorBoundary from "@razzia/web/features/game/components/states/MinigameErrorBoundary"
import { useMinigameBridge } from "@razzia/web/features/game/components/states/useMinigameBridge"
import {
  useEvent,
  useSocket,
} from "@razzia/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzia/web/features/game/stores/manager"
import { useManagerApi } from "@razzia/web/features/manager/contexts/manager-api-context"
import { SFX } from "@razzia/web/features/game/utils/constants"
import { ListFilter, X } from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import useSound from "use-sound"

interface Props {
  data: ManagerStatusDataMap["PRACTICE_PROGRESS"]
}

const PracticeDashboard = ({
  data: {
    students: initialStudents,
    subject,
    practiceMinigameId: initialMinigameId,
  },
}: Props) => {
  const { t } = useTranslation()
  const { socket } = useSocket()
  const { gameId, players: managerPlayers, sessionTimer } = useManagerStore()
  const { settings, updateSettings } = useManagerApi()
  const lastSyncedShowProgressRef = useRef<boolean | undefined>(undefined)
  const [liveStudents, setLiveStudents] = useState<{
    base: PracticeProgress[]
    value: PracticeProgress[]
  } | null>(null)
  const [liveMinigame, setLiveMinigame] = useState<{
    base: string | undefined
    value: string | undefined
  } | null>(null)
  const [drawerOpen, setDrawerOpen] = useState(false)

  const students =
    liveStudents?.base === initialStudents
      ? liveStudents.value
      : initialStudents
  const practiceMinigameId =
    liveMinigame !== null && liveMinigame.base === initialMinigameId
      ? liveMinigame.value
      : initialMinigameId

  const [showProgress, setShowProgress] = useState<boolean>(
    () => localStorage.getItem("razzia_show_practice_progress") !== "false",
  )

  useEffect(() => {
    if (
      settings?.showPracticeProgress !== undefined &&
      settings.showPracticeProgress !== lastSyncedShowProgressRef.current
    ) {
      lastSyncedShowProgressRef.current = settings.showPracticeProgress
      setShowProgress(settings.showPracticeProgress)
      localStorage.setItem(
        "razzia_show_practice_progress",
        String(settings.showPracticeProgress),
      )
    }
  }, [settings?.showPracticeProgress])

  const toggleShowProgress = () => {
    const nextVal = !showProgress

    lastSyncedShowProgressRef.current = nextVal
    setShowProgress(nextVal)
    localStorage.setItem("razzia_show_practice_progress", String(nextVal))
    void updateSettings({ showPracticeProgress: nextVal })
  }

  const [playMusic, { stop: stopMusic }] = useSound(SFX.ANSWERS.MUSIC, {
    volume: 0.2,
    interrupt: true,
    loop: true,
  })

  useEffect(() => {
    playMusic()
  }, [playMusic])

  const stopMusicRef = useRef(stopMusic)
  useEffect(() => {
    stopMusicRef.current = stopMusic
  }, [stopMusic])

  useEffect(() => {
    return () => {
      stopMusicRef.current()
    }
  }, [])

  useEvent(
    EVENTS.MANAGER.PRACTICE_PROGRESS,
    ({ students: updated, practiceMinigameId: updatedMinigameId }) => {
      setLiveStudents({ base: initialStudents, value: updated })

      if (updatedMinigameId !== undefined) {
        setLiveMinigame({ base: initialMinigameId, value: updatedMinigameId })
      }
    },
  )

  const activeMinigameId = practiceMinigameId ?? ""
  const { onEvent, timeLeft } = useMinigameBridge(activeMinigameId)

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

  const practicePlugin = activeMinigameId
    ? getClientMinigame(activeMinigameId)
    : undefined

  const minigamePlayers = useMemo<MinigamePlayer[]>(() => {
    if (managerPlayers.length > 0) {
      return managerPlayers.map((p) => ({
        id: p.id,
        clientId: p.clientId,
        username: p.username,
        connected: p.connected,
        avatar: p.avatar,
      }))
    }

    return students.map((s) => ({
      id: s.playerId,
      clientId: s.playerId,
      username: s.username,
      connected: true,
    }))
  }, [managerPlayers, students])

  const allComplete =
    students.length > 0 && students.every((s) => s.completed === s.total)
  const isTimeUp = Boolean(sessionTimer?.expired)

  const handleBackToLobby = () => {
    if (gameId) {
      socket.emit(EVENTS.MANAGER.PLAY_AGAIN, { gameId })
    }
  }

  const renderProgressList = () => (
    <div className="w-full space-y-3">
      {students.map((student) => {
        const pct =
          student.total > 0
            ? Math.round((student.completed / student.total) * 100)
            : 0
        const isComplete = student.completed === student.total

        return (
          <div
            key={student.playerId}
            className="flex items-center gap-4 rounded-2xl bg-white/10 px-5 py-4 backdrop-blur-sm"
          >
            <div className="flex min-w-[120px] items-center gap-2">
              <p className="text-lg font-bold text-white">{student.username}</p>
              {showProgress && student.practiceRound > 1 && (
                <span className="rounded-full bg-blue-500/20 px-2 py-0.5 text-xs font-bold tracking-wider text-blue-200 uppercase">
                  Round {student.practiceRound}
                </span>
              )}
            </div>

            <div className="flex-1">
              {showProgress ? (
                <div className="h-4 w-full overflow-hidden rounded-full bg-black/30">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${
                      isComplete ? "bg-emerald-500" : "bg-primary"
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              ) : (
                <div className="flex items-center gap-2 text-sm text-emerald-400 italic">
                  <span className="relative flex h-2 w-2">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75"></span>
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400"></span>
                  </span>
                  {t("game:studentActive", "Active")}
                </div>
              )}
            </div>

            {showProgress && (
              <>
                <div className="min-w-[60px] text-right">
                  <span
                    className={`text-lg font-bold ${
                      isComplete ? "text-emerald-400" : "text-white"
                    }`}
                  >
                    {student.completed}/{student.total}
                  </span>
                </div>

                {isComplete && (
                  <span className="text-2xl" title="Complete">
                    ✅
                  </span>
                )}
              </>
            )}
          </div>
        )
      })}
    </div>
  )

  if (practicePlugin?.PracticeHostView) {
    const { PracticeHostView: ActivePracticeHostView } = practicePlugin

    return (
      <section className="relative mx-auto flex w-full max-w-6xl flex-1 flex-col items-center justify-start gap-5 px-4 py-6">
        <div className="flex w-full flex-col items-center gap-1 text-center">
          <h1 className="text-3xl font-black text-white drop-shadow-md md:text-4xl">
            {subject}
          </h1>
          <p className="text-sm font-semibold text-white/75">
            {practicePlugin.manifest.icon} {practicePlugin.manifest.name}
          </p>
        </div>

        {/* Live Practice Projector Game */}
        <div className="w-full flex-1">
          <MinigameErrorBoundary
            minigameName={practicePlugin.manifest.name}
            resetKey={practicePlugin.manifest.id}
          >
            <ActivePracticeHostView
              players={minigamePlayers}
              roundNumber={1}
              timeLeft={timeLeft}
              sendAction={sendAction}
              onEvent={onEvent}
            />
          </MinigameErrorBoundary>
        </div>

        {isTimeUp && (
          <div className="w-full rounded-2xl border border-amber-300/40 bg-amber-500/25 px-6 py-3 text-center backdrop-blur-sm">
            <p className="text-lg font-bold text-amber-100 md:text-xl">
              ⏱{" "}
              {t(
                "game:practiceTimeUpBanner",
                "Time's up! Students can finish their current round, or head back to the lobby anytime.",
              )}
            </p>
          </div>
        )}

        {allComplete && (
          <div className="w-full rounded-2xl bg-emerald-500/30 px-6 py-3 text-center backdrop-blur-sm">
            <p className="text-xl font-bold text-white">
              🎉 {t("game:allStudentsComplete")}
            </p>
          </div>
        )}

        {/* Controls alongside Back to Lobby */}
        <div className="flex w-full flex-wrap items-center justify-center gap-3 pb-2">
          <button
            type="button"
            onClick={() => setDrawerOpen((prev) => !prev)}
            className="flex cursor-pointer items-center gap-2 rounded-2xl border border-white/20 bg-white/15 px-6 py-3 text-base font-black text-white shadow-lg backdrop-blur-md transition-all hover:bg-white/25 active:scale-95"
          >
            <ListFilter className="size-5" />
            <span>
              {drawerOpen
                ? t("game:hideProgressList", "Hide Progress")
                : t("game:showProgressList", "Show Progress")}
            </span>
          </button>

          <button
            type="button"
            onClick={handleBackToLobby}
            className={`cursor-pointer rounded-2xl border px-8 py-3 text-base font-black shadow-lg transition-all active:scale-95 ${
              allComplete || isTimeUp
                ? "border-white/30 bg-white text-black hover:bg-gray-100"
                : "border-white/20 bg-white/10 text-white hover:bg-white/20"
            }`}
          >
            🏠 {t("game:backToLobby")}
          </button>
        </div>

        {/* Overlay Drawer for Student Progress List */}
        {drawerOpen && (
          <div className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-xs">
            <div className="flex h-full w-full max-w-md flex-col gap-4 overflow-y-auto border-l border-white/15 bg-slate-900/95 p-5 shadow-2xl">
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <h3 className="text-lg font-black text-white">
                  {t("game:studentProgressTitle", "Student Progress")}
                </h3>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  className="cursor-pointer rounded-full p-1.5 text-white/70 hover:bg-white/10 hover:text-white"
                  aria-label={t("common:close", "Close")}
                >
                  <X className="size-5" />
                </button>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={toggleShowProgress}
                  className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-bold shadow-sm transition-all active:scale-95 ${
                    showProgress
                      ? "border-emerald-400 bg-emerald-500/20 text-emerald-100"
                      : "border-white/20 bg-white/10 text-white/80"
                  }`}
                >
                  <span>
                    {showProgress
                      ? `👁️ ${t("game:progressVisible", "Progress: Visible")}`
                      : `🙈 ${t("game:progressHidden", "Progress: Hidden")}`}
                  </span>
                </button>
              </div>

              {renderProgressList()}
            </div>
          </div>
        )}
      </section>
    )
  }

  return (
    <section className="relative mx-auto flex w-full max-w-4xl flex-1 flex-col items-center justify-start px-4 py-8">
      <h1 className="mb-2 text-center text-4xl font-black text-white drop-shadow-md md:text-5xl">
        {subject}
      </h1>
      <h2 className="mb-2 text-2xl font-bold text-white/90 drop-shadow-lg md:text-3xl">
        📖 {t("game:practiceMode")}
      </h2>
      <p className="mb-8 text-lg text-white/70">
        {t("game:practiceModeDescription")}
      </p>

      {/* Visibility Toggle Button */}
      <div className="mb-4 flex w-full justify-end">
        <button
          type="button"
          onClick={toggleShowProgress}
          className={`flex items-center gap-2 rounded-xl border px-4 py-2 text-sm font-bold shadow-sm transition-all active:scale-95 ${
            showProgress
              ? "border-emerald-400 bg-emerald-500/20 text-emerald-100"
              : "border-white/20 bg-white/10 text-white/80"
          }`}
        >
          <span>
            {showProgress
              ? `👁️ ${t("game:progressVisible", "Progress: Visible")}`
              : `🙈 ${t("game:progressHidden", "Progress: Hidden")}`}
          </span>
        </button>
      </div>

      {renderProgressList()}

      {isTimeUp && (
        <div className="mt-8 w-full rounded-2xl border border-amber-300/40 bg-amber-500/25 px-8 py-4 text-center backdrop-blur-sm">
          <p className="text-xl font-bold text-amber-100 md:text-2xl">
            ⏱{" "}
            {t(
              "game:practiceTimeUpBanner",
              "Time's up! Students can finish their current round, or head back to the lobby anytime.",
            )}
          </p>
        </div>
      )}

      {allComplete && (
        <div className="mt-8 rounded-2xl bg-emerald-500/30 px-8 py-4 text-center backdrop-blur-sm">
          <p className="text-2xl font-bold text-white">
            🎉 {t("game:allStudentsComplete")}
          </p>
        </div>
      )}

      {/* Play Again — always available so manager can switch modes at any time */}
      <div className="mt-8 flex w-full justify-center">
        <button
          type="button"
          onClick={handleBackToLobby}
          className={`rounded-2xl border px-8 py-3 text-lg font-black shadow-lg transition-all active:scale-95 ${
            allComplete || isTimeUp
              ? "border-white/30 bg-white text-black hover:bg-gray-100"
              : "border-white/20 bg-white/10 text-white hover:bg-white/20"
          }`}
        >
          🏠 {t("game:backToLobby")}
        </button>
      </div>
    </section>
  )
}

export default PracticeDashboard

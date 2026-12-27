import { EVENTS } from "@razzia/common/constants"
import type {
  MinigamePlayer,
  PracticeProgress,
} from "@razzia/common/types/game"
import type { ManagerStatusDataMap } from "@razzia/common/types/game/status"
import { getClientMinigame } from "@razzia/minigames/client-registry"
import AlertDialog from "@razzia/web/components/AlertDialog"
import MinigameErrorBoundary from "@razzia/web/features/game/components/states/MinigameErrorBoundary"
import { useMinigameBridge } from "@razzia/web/features/game/components/states/useMinigameBridge"
import {
  useEvent,
  useSocket,
} from "@razzia/web/features/game/contexts/socket-context"
import { useAudioStore } from "@razzia/web/features/game/stores/audio"
import { useManagerStore } from "@razzia/web/features/game/stores/manager"
import { useManagerApi } from "@razzia/web/features/manager/contexts/manager-api-context"
import { SFX } from "@razzia/web/features/game/utils/constants"
import {
  safeLocalStorageGet,
  safeLocalStorageSet,
} from "@razzia/web/lib/storage"
import clsx from "clsx"
import { Flag, ListFilter, X } from "lucide-react"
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
  const [showFinishConfirm, setShowFinishConfirm] = useState(false)

  const students =
    liveStudents?.base === initialStudents
      ? liveStudents.value
      : initialStudents
  const practiceMinigameId =
    liveMinigame !== null && liveMinigame.base === initialMinigameId
      ? liveMinigame.value
      : initialMinigameId

  const [showProgress, setShowProgress] = useState<boolean>(
    () => safeLocalStorageGet("razzia_show_practice_progress") !== "false",
  )

  useEffect(() => {
    if (
      settings?.showPracticeProgress !== undefined &&
      settings.showPracticeProgress !== lastSyncedShowProgressRef.current
    ) {
      lastSyncedShowProgressRef.current = settings.showPracticeProgress
      setShowProgress(settings.showPracticeProgress)
      safeLocalStorageSet(
        "razzia_show_practice_progress",
        String(settings.showPracticeProgress),
      )
    }
  }, [settings?.showPracticeProgress])

  const toggleShowProgress = () => {
    const nextVal = !showProgress

    lastSyncedShowProgressRef.current = nextVal
    setShowProgress(nextVal)
    safeLocalStorageSet("razzia_show_practice_progress", String(nextVal))
    void updateSettings({ showPracticeProgress: nextVal })
  }

  const [playMusic, { stop: stopMusic }] = useSound(SFX.ANSWERS.MUSIC, {
    volume: 0.2,
    interrupt: true,
    loop: true,
    onload: () => {
      useAudioStore.getState().syncHowler()
    },
  })

  useEffect(() => {
    playMusic()
  }, [playMusic])

  const stopMusicRef = useRef(stopMusic)
  useEffect(() => {
    stopMusicRef.current = stopMusic
  }, [stopMusic])

  useEffect(
    () => () => {
      stopMusicRef.current()
    },
    [],
  )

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
      connected: s.connected ?? true,
    }))
  }, [managerPlayers, students])

  const allComplete =
    students.length > 0 &&
    students.every((s) => s.total > 0 && s.completed >= s.total)
  const isTimeUp = Boolean(sessionTimer?.expired)

  const handleBackToLobby = () => {
    if (gameId) {
      socket.emit(EVENTS.MANAGER.PLAY_AGAIN, { gameId })
    }
  }

  const handleFinishSession = () => {
    setShowFinishConfirm(false)

    if (gameId) {
      socket.emit(EVENTS.MANAGER.END_GAME_EARLY, { gameId })
    }
  }

  const renderProgressList = () => (
    <div className="w-full space-y-3">
      {students.map((student) => {
        const pct =
          student.total > 0
            ? Math.min(
                100,
                Math.round((student.completed / student.total) * 100),
              )
            : 0
        const isComplete =
          student.total > 0 && student.completed >= student.total
        const isAway = student.connected === false

        const renderStudentStatus = () => {
          if (showProgress) {
            return (
              <div className="h-4 w-full overflow-hidden rounded-full bg-black/30">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${
                    isComplete ? "bg-emerald-500" : "bg-primary"
                  }`}
                  style={{ width: `${pct}%` }}
                />
              </div>
            )
          }

          if (isAway) {
            return (
              <div className="flex items-center gap-2 text-sm text-amber-300/85 italic">
                <span className="inline-flex h-2 w-2 rounded-full bg-amber-300" />
                {t("game:awayBadge", "Away")}
              </div>
            )
          }

          return (
            <div className="flex items-center gap-2 text-sm text-emerald-400 italic">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400"></span>
              </span>
              {t("game:studentActive", "Active")}
            </div>
          )
        }

        return (
          <div
            key={student.playerId}
            className={clsx(
              "flex items-center gap-4 rounded-2xl px-5 py-4 backdrop-blur-sm transition-opacity",
              isAway
                ? "border border-dashed border-white/25 bg-white/5 opacity-60"
                : "bg-white/10",
            )}
          >
            <div className="flex min-w-[120px] flex-wrap items-center gap-2">
              <p className="text-lg font-bold text-white">{student.username}</p>
              {isAway && (
                <span className="inline-flex items-center gap-1 rounded-full border border-amber-300/40 bg-amber-500/20 px-2 py-0.5 text-[11px] font-bold tracking-wide text-amber-200 uppercase">
                  <span className="size-1.5 rounded-full bg-amber-300" />
                  <span>{t("game:awayBadge", "Away")}</span>
                </span>
              )}
              {showProgress && student.practiceRound > 1 && (
                <span className="rounded-full bg-blue-500/20 px-2 py-0.5 text-xs font-bold tracking-wider text-blue-200 uppercase">
                  Round {student.practiceRound}
                </span>
              )}
            </div>

            <div className="flex-1">{renderStudentStatus()}</div>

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

  const finishConfirmDialog = (
    <AlertDialog
      open={showFinishConfirm}
      onOpenChange={setShowFinishConfirm}
      title={t("game:finishSessionTitle", "Finish Practice Session?")}
      description={t(
        "game:finishSessionDescription",
        "End practice now and show final results and awards to all students.",
      )}
      confirmLabel={t("game:endPracticeYes", "Yes, Finish")}
      onConfirm={handleFinishSession}
    />
  )

  if (practicePlugin?.PracticeHostView) {
    const { PracticeHostView: ActivePracticeHostView } = practicePlugin

    return (
      <section className="fixed inset-0 z-10 h-dvh w-screen overflow-hidden">
        {/* Live Practice Projector Game */}
        <div className="flex h-full w-full flex-col">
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

        {(isTimeUp || allComplete) && (
          <div className="pointer-events-none fixed inset-x-0 bottom-20 z-30 flex flex-col items-center gap-2 px-4">
            {isTimeUp && (
              <div className="rounded-2xl border border-amber-300/40 bg-amber-500/35 px-6 py-2.5 text-center shadow-xl backdrop-blur-md">
                <p className="text-base font-bold text-amber-50 md:text-lg">
                  ⏱{" "}
                  {t(
                    "game:practiceTimeUpBanner",
                    "Time's up! Students can finish their current round, or head back to the lobby anytime.",
                  )}
                </p>
              </div>
            )}

            {allComplete && (
              <div className="rounded-2xl border border-emerald-300/40 bg-emerald-500/35 px-6 py-2.5 text-center shadow-xl backdrop-blur-md">
                <p className="text-lg font-bold text-white">
                  🎉 {t("game:allStudentsComplete")}
                </p>
              </div>
            )}
          </div>
        )}

        {/* Controls alongside Back to Lobby */}
        <div className="fixed bottom-4 left-4 z-30 flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setDrawerOpen((prev) => !prev)}
            className="flex cursor-pointer items-center gap-2 rounded-2xl border border-white/20 bg-slate-950/75 px-5 py-2.5 text-sm font-black text-white shadow-lg backdrop-blur-md transition-all hover:bg-slate-900/90 active:scale-95"
          >
            <ListFilter className="size-4" />
            <span>
              {drawerOpen
                ? t("game:hideProgressList", "Hide Progress")
                : t("game:showProgressList", "Show Progress")}
            </span>
          </button>

          <button
            type="button"
            onClick={handleBackToLobby}
            className={`cursor-pointer rounded-2xl border px-6 py-2.5 text-sm font-black shadow-lg backdrop-blur-md transition-all active:scale-95 ${
              allComplete || isTimeUp
                ? "border-white/40 bg-white/95 text-black hover:bg-white"
                : "border-white/20 bg-slate-950/75 text-white hover:bg-slate-900/90"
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

              <div className="mt-auto border-t border-white/10 pt-3">
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false)
                    setShowFinishConfirm(true)
                  }}
                  className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-amber-300/40 bg-amber-500/85 px-4 py-2.5 text-sm font-black text-slate-950 shadow-md transition-all hover:bg-amber-400 active:scale-95"
                >
                  <Flag className="size-4 shrink-0" />
                  <span>{t("game:finishSession", "Finish Session")}</span>
                </button>
              </div>
            </div>
          </div>
        )}
        {finishConfirmDialog}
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

      {/* Session actions: Finish Session (shows final results/awards) & Back to Lobby */}
      <div className="mt-8 flex w-full flex-wrap items-center justify-center gap-3">
        <button
          type="button"
          onClick={() => setShowFinishConfirm(true)}
          className={clsx(
            "inline-flex cursor-pointer items-center gap-2 rounded-2xl border px-7 py-3 text-lg font-black shadow-lg transition-all active:scale-95",
            allComplete || isTimeUp
              ? "border-emerald-300/60 bg-emerald-500 text-white hover:bg-emerald-400"
              : "border-amber-300/40 bg-amber-500/85 text-slate-950 hover:bg-amber-400",
          )}
        >
          <Flag className="size-5 shrink-0" />
          <span>{t("game:finishSession", "Finish Session")}</span>
        </button>

        <button
          type="button"
          onClick={handleBackToLobby}
          className="cursor-pointer rounded-2xl border border-white/20 bg-white/10 px-7 py-3 text-lg font-black text-white shadow-lg transition-all hover:bg-white/20 active:scale-95"
        >
          🏠 {t("game:backToLobby")}
        </button>
      </div>

      {finishConfirmDialog}
    </section>
  )
}

export default PracticeDashboard

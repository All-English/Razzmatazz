import { EVENTS } from "@razzia/common/constants"
import type {
  AutoAdvanceState,
  SessionTimerState,
} from "@razzia/common/types/game"
import { type Status, STATUS } from "@razzia/common/types/game/status"
import AvatarCharacter from "@razzia/web/components/AvatarCharacter"
import background from "@razzia/web/assets/background.png"
import Button from "@razzia/web/components/Button"
import {
  ChevronDown,
  Clock,
  FastForward,
  Flag,
  Lock,
  LockOpen,
  Maximize2,
  Volume1,
  Volume2,
  VolumeX,
  X,
} from "lucide-react"
import { QRCodeSVG } from "qrcode.react"
import * as RadixAlertDialog from "@radix-ui/react-alert-dialog"
import Loader from "@razzia/web/components/Loader"
import {
  useEvent,
  useSocket,
} from "@razzia/web/features/game/contexts/socket-context"
import { useAudioStore } from "@razzia/web/features/game/stores/audio"
import { useGameModeStore } from "@razzia/web/features/game/stores/gameMode"
import { usePlayerStore } from "@razzia/web/features/game/stores/player"
import { useManagerStore } from "@razzia/web/features/game/stores/manager"
import { useQuestionStore } from "@razzia/web/features/game/stores/question"
import { MANAGER_SKIP_BTN } from "@razzia/web/features/game/utils/constants"
import { useOnClickOutside } from "@razzia/web/hooks/useOnClickOutside"
import { resolveJoinOrigin } from "@razzia/web/lib/join-url"
import clsx from "clsx"
import {
  type PropsWithChildren,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

type Props = PropsWithChildren & {
  statusName: Status | undefined
  onNext?: () => void
  onBack?: () => void
  onEndEarly?: () => void
  onExit?: () => void
  manager?: boolean
}

interface HowlerGlobalWindow {
  Howler?: {
    ctx?: AudioContext
  }
}

const HOST_SOUND_URLS = [
  "/sounds/answersMusic.mp3",
  "/sounds/answersSound.mp3",
  "/sounds/three.mp3",
  "/sounds/second.mp3",
  "/sounds/first.mp3",
  "/sounds/snearRoll.mp3",
  "/sounds/results.mp3",
  "/sounds/show.mp3",
  "/sounds/boump.mp3",
] as const

const PLAYER_SOUND_URLS = [
  "/sounds/answersSound.mp3",
  "/sounds/results.mp3",
  "/sounds/show.mp3",
  "/sounds/boump.mp3",
] as const

const getHowlerGlobal = () => (window as unknown as HowlerGlobalWindow).Howler

const VolumeIcon = ({
  isMuted,
  effectiveVolume,
  className,
}: {
  isMuted: boolean
  effectiveVolume: number
  className: string
}) => {
  if (isMuted) {
    return <VolumeX className={className} />
  }

  if (effectiveVolume < 0.5) {
    return <Volume1 className={className} />
  }

  return <Volume2 className={className} />
}

const formatSessionTimer = (totalSeconds: number): string => {
  const safeSec = Math.max(0, totalSeconds)
  const mins = Math.floor(safeSec / 60)
  const secs = safeSec % 60

  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`
}

const GameWrapper = ({
  children,
  statusName,
  onNext,
  onBack,
  onEndEarly,
  onExit,
  manager,
}: Props) => {
  const { socket, isConnected } = useSocket()
  const { player, inviteCode: playerInviteCode } = usePlayerStore()
  const {
    gameId,
    inviteCode: managerInviteCode,
    status,
    sessionTimer,
    locked,
    autoAdvance,
    joinUrlInfo,
  } = useManagerStore()
  const { joinOrigin } = resolveJoinOrigin({
    windowOrigin: typeof window === "undefined" ? "" : window.location.origin,
    publicJoinUrl: joinUrlInfo.publicJoinUrl,
    lanIp: joinUrlInfo.lanIp,
  })
  const mode = useGameModeStore((state) => state.mode)
  const { questionStates, setQuestionStates } = useQuestionStore()
  const { t } = useTranslation()
  const [statusUi, setStatusUi] = useState<{
    statusName: Status | undefined
    status: typeof status
    isDisabled: boolean
    isConfirmingEnd: boolean
    totalAnswers: number
  }>({
    statusName,
    status,
    isDisabled: false,
    isConfirmingEnd: false,
    totalAnswers: 0,
  })
  const isCurrentStatusScope =
    statusUi.statusName === statusName && statusUi.status === status
  const isDisabled = isCurrentStatusScope ? statusUi.isDisabled : false
  const isConfirmingEnd = isCurrentStatusScope
    ? statusUi.isConfirmingEnd
    : false
  const totalAnswers = isCurrentStatusScope ? statusUi.totalAnswers : 0

  const updateStatusUi = useCallback(
    (
      patch: Partial<{
        isDisabled: boolean
        isConfirmingEnd: boolean
        totalAnswers: number
      }>,
    ) => {
      setStatusUi((prev) => {
        const sameScope =
          prev.statusName === statusName && prev.status === status

        return {
          statusName,
          status,
          isDisabled: sameScope ? prev.isDisabled : false,
          isConfirmingEnd: sameScope ? prev.isConfirmingEnd : false,
          totalAnswers: sameScope ? prev.totalAnswers : 0,
          ...patch,
        }
      })
    },
    [statusName, status],
  )

  const [qrOpen, setQrOpen] = useState(false)
  const [volumeOpen, setVolumeOpen] = useState(false)
  const volumeContainerRef = useRef<HTMLDivElement>(null)
  const next = statusName ? MANAGER_SKIP_BTN[statusName] : null
  const [audioSuspended, setAudioSuspended] = useState(false)
  const [timerTick, setTimerTick] = useState<{
    source: SessionTimerState
    sec: number
  } | null>(null)
  const [autoAdvanceTick, setAutoAdvanceTick] = useState<{
    source: AutoAdvanceState
    sec: number
  } | null>(null)

  useOnClickOutside({
    ref: volumeContainerRef,
    handler: () => setVolumeOpen(false),
  })

  useEffect(() => {
    if (!volumeOpen) {
      return undefined
    }

    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setVolumeOpen(false)
      }
    }

    window.addEventListener("keydown", handleEscape)

    return () => window.removeEventListener("keydown", handleEscape)
  }, [volumeOpen])

  useEffect(() => {
    if (!manager || !sessionTimer || sessionTimer.expired) {
      return
    }

    const anchorEndsAt = Date.now() + sessionTimer.remainingMs
    const interval = setInterval(() => {
      const nextSec = Math.max(0, Math.ceil((anchorEndsAt - Date.now()) / 1000))

      setTimerTick({ source: sessionTimer, sec: nextSec })
    }, 250)

    return () => clearInterval(interval)
  }, [manager, sessionTimer])

  const remainingSec = (() => {
    if (!manager || !sessionTimer) {
      return null
    }

    if (sessionTimer.expired) {
      return 0
    }

    if (timerTick?.source === sessionTimer) {
      return timerTick.sec
    }

    return Math.max(0, Math.ceil(sessionTimer.remainingMs / 1000))
  })()

  useEffect(() => {
    if (!manager || !autoAdvance.enabled || autoAdvance.remainingMs === null) {
      return
    }

    const anchorEndsAt = Date.now() + autoAdvance.remainingMs
    const interval = setInterval(() => {
      const nextSec = Math.max(0, Math.ceil((anchorEndsAt - Date.now()) / 1000))

      setAutoAdvanceTick({ source: autoAdvance, sec: nextSec })
    }, 250)

    return () => clearInterval(interval)
  }, [manager, autoAdvance])

  const autoAdvanceSec = (() => {
    if (!manager || !autoAdvance.enabled || autoAdvance.remainingMs === null) {
      return null
    }

    if (autoAdvanceTick?.source === autoAdvance) {
      return autoAdvanceTick.sec
    }

    return Math.max(0, Math.ceil(autoAdvance.remainingMs / 1000))
  })()

  const { volume, muted, setVolume, toggleMute, syncHowler } = useAudioStore()
  const isMuted = muted || volume === 0
  const effectiveVolume = isMuted ? 0 : volume
  const hasSyncedHowlerRef = useRef(false)

  useEffect(() => {
    syncHowler()
  }, [volume, muted, syncHowler])

  useEffect(() => {
    let interval: ReturnType<typeof setInterval> | null = setInterval(() => {
      checkAudio()
    }, 1000)

    const stopPolling = () => {
      if (interval !== null) {
        clearInterval(interval)
        interval = null
      }
    }

    const checkAudio = () => {
      const howlerGlobal = getHowlerGlobal()

      if (howlerGlobal && !hasSyncedHowlerRef.current) {
        hasSyncedHowlerRef.current = true
        useAudioStore.getState().syncHowler()
      }

      const ctx = howlerGlobal?.ctx

      if (ctx?.state === "suspended") {
        setAudioSuspended(true)
      } else {
        setAudioSuspended(false)

        if (ctx?.state === "running") {
          stopPolling()
        }
      }
    }

    checkAudio()

    const handleInteraction = () => {
      const howlerGlobal = getHowlerGlobal()
      const ctx = howlerGlobal?.ctx

      if (ctx?.state === "suspended") {
        ctx
          .resume()
          .then(() => {
            setAudioSuspended(false)
            useAudioStore.getState().syncHowler()
            stopPolling()
          })
          .catch((err: unknown) =>
            console.warn("Failed to resume AudioContext:", err),
          )
      } else {
        setAudioSuspended(false)

        if (ctx?.state === "running") {
          stopPolling()
        }
      }
    }

    window.addEventListener("click", handleInteraction)
    window.addEventListener("touchstart", handleInteraction)
    window.addEventListener("keydown", handleInteraction)

    return () => {
      stopPolling()
      window.removeEventListener("click", handleInteraction)
      window.removeEventListener("touchstart", handleInteraction)
      window.removeEventListener("keydown", handleInteraction)
    }
  }, [])

  useEffect(() => {
    // Eagerly preload role-appropriate game sound assets into the browser cache
    const soundUrls = manager ? HOST_SOUND_URLS : PLAYER_SOUND_URLS
    const preloadedAudios = soundUrls.map((url) => {
      const audio = new Audio()
      audio.src = url
      audio.preload = "auto"
      audio.load()

      return audio
    })

    return () => {
      for (const audio of preloadedAudios) {
        audio.pause()
        audio.removeAttribute("src")
        audio.load()
      }
    }
  }, [manager])

  const onNextRef = useRef(onNext)
  useEffect(() => {
    onNextRef.current = onNext
  })

  const inviteCode = manager ? managerInviteCode : playerInviteCode

  useEvent(EVENTS.GAME.UPDATE_QUESTION, (payload) => {
    if (!payload) {
      setQuestionStates(null)

      return
    }

    const { current, total } = payload
    setQuestionStates({
      current,
      total,
    })
  })

  useEvent(EVENTS.GAME.ERROR_MESSAGE, (message) => {
    toast.error(t(message))
    updateStatusUi({ isDisabled: false })
  })

  useEvent(EVENTS.GAME.PLAYER_ANSWER, (count) => {
    updateStatusUi({ totalAnswers: count })
  })

  useEffect(() => {
    const isShortcutDisabled =
      statusName === STATUS.MINIGAME_INTRO ||
      statusName === STATUS.MINIGAME_ACTIVE ||
      statusName === STATUS.FINISHED

    if (
      !manager ||
      !next ||
      isShortcutDisabled ||
      qrOpen ||
      volumeOpen ||
      isConfirmingEnd
    ) {
      return undefined
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) {
        return
      }

      if (
        e.code === "Space" ||
        e.code === "ArrowRight" ||
        e.code === "ArrowDown"
      ) {
        if (document.querySelector('[role="dialog"], [role="alertdialog"]')) {
          return
        }

        const target = e.target as HTMLElement | null

        if (target) {
          const tag = target.tagName

          if (
            tag === "INPUT" ||
            tag === "TEXTAREA" ||
            tag === "SELECT" ||
            tag === "BUTTON" ||
            tag === "A" ||
            target.isContentEditable ||
            target.closest(
              'button, a, input, textarea, select, [contenteditable="true"], [role="dialog"], [role="alertdialog"]',
            )
          ) {
            return
          }
        }

        e.preventDefault()

        if (!isDisabled) {
          updateStatusUi({ isDisabled: true })
          onNextRef.current?.()
        }
      }
    }

    window.addEventListener("keydown", handleKeyDown)

    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [
    manager,
    next,
    isDisabled,
    statusName,
    qrOpen,
    volumeOpen,
    isConfirmingEnd,
    updateStatusUi,
  ])

  const handleToggleLock = () => {
    if (!gameId) {
      return
    }

    socket.emit(EVENTS.MANAGER.SET_ROOM_LOCK, {
      gameId,
      locked: !locked,
    })
  }

  const handleToggleAutoAdvance = () => {
    if (!gameId) {
      return
    }

    socket.emit(EVENTS.MANAGER.SET_AUTO_ADVANCE, {
      gameId,
      enabled: !autoAdvance.enabled,
    })
  }

  const handleNext = () => {
    updateStatusUi({ isDisabled: true })
    onNext?.()
  }

  let buttonText = ""

  if (statusName === STATUS.BUILD_SENTENCE && totalAnswers > 0) {
    buttonText = t("game:hud.endNow")
  } else if (next) {
    buttonText = t(next)
  }

  const isAutoAdvancePhase =
    statusName === STATUS.SHOW_RESPONSES ||
    statusName === STATUS.SHOW_LEADERBOARD ||
    statusName === STATUS.MINIGAME_SUMMARY

  if (autoAdvanceSec !== null && next && isAutoAdvancePhase) {
    buttonText = `${buttonText} (${autoAdvanceSec}s)`
  }

  const showAutoAdvanceToggle = Boolean(
    manager &&
    gameId &&
    mode === "versus" &&
    statusName !== STATUS.SHOW_ROOM &&
    statusName !== STATUS.FINISHED &&
    statusName !== STATUS.PRACTICE_PROGRESS,
  )

  const showSessionTimer = Boolean(
    manager &&
    sessionTimer &&
    statusName !== STATUS.SHOW_ROOM &&
    statusName !== STATUS.FINISHED &&
    statusName !== STATUS.SHOW_START,
  )
  const isTimerExpired =
    (sessionTimer?.expired ?? false) ||
    (remainingSec !== null && remainingSec <= 0)
  const isTimerCritical =
    !isTimerExpired && remainingSec !== null && remainingSec <= 15
  const isTimerWarning =
    !isTimerExpired &&
    !isTimerCritical &&
    remainingSec !== null &&
    remainingSec <= 60
  const expiredTimerLabel =
    statusName === STATUS.PRACTICE_PROGRESS
      ? t("game:hud.timesUp", "Time's Up")
      : t("game:hud.finalRound", "Final Round")
  const isMobileMinigameActive =
    !manager && statusName === STATUS.MINIGAME_ACTIVE

  return (
    <section
      className={clsx(
        "relative flex",
        isMobileMinigameActive
          ? "h-dvh overflow-hidden overscroll-none"
          : "min-h-dvh",
      )}
    >
      <div className="fixed top-0 left-0 h-full w-full">
        <img
          className="pointer-events-none h-full w-full object-cover select-none"
          src={background}
          alt="background"
        />
      </div>

      <div
        className={clsx(
          "z-10 flex w-full flex-1 flex-col justify-between",
          isMobileMinigameActive && "min-h-0",
        )}
      >
        {!isConnected && !statusName ? (
          <div className="flex h-full w-full flex-1 flex-col items-center justify-center">
            <Loader className="h-30" />
            <h1 className="text-4xl font-bold text-white">
              {t("common:connecting")}
            </h1>
          </div>
        ) : (
          <>
            {!isMobileMinigameActive && (
              <div className="pointer-events-none relative z-20 flex w-full justify-between p-4">
                <div className="pointer-events-auto flex gap-2">
                  {questionStates &&
                    statusName !== STATUS.SHOW_ROOM &&
                    statusName !== STATUS.WAIT &&
                    statusName !== STATUS.SPRINT_PROGRESS &&
                    statusName !== STATUS.MINIGAME_INTRO &&
                    statusName !== STATUS.MINIGAME_ACTIVE &&
                    statusName !== STATUS.MINIGAME_SUMMARY &&
                    (!manager || statusName !== STATUS.PRACTICE_PROGRESS) && (
                      <div className="flex items-center rounded-md bg-white p-2 px-4 text-lg font-bold text-black shadow-md">
                        {`${questionStates.current} / ${questionStates.total}`}
                      </div>
                    )}

                  {inviteCode && manager && statusName !== STATUS.SHOW_ROOM && (
                    <div className="flex items-center gap-2">
                      <div className="flex h-11 items-center rounded-md border border-white/20 bg-white/90 px-4 text-lg font-bold text-black shadow-md backdrop-blur-md">
                        {t("game:pinLabel")}:{" "}
                        <span className="ml-1 tracking-widest select-text">
                          {inviteCode}
                        </span>
                      </div>

                      <RadixAlertDialog.Root
                        open={qrOpen}
                        onOpenChange={setQrOpen}
                      >
                        <RadixAlertDialog.Trigger asChild>
                          <button
                            type="button"
                            aria-label={t(
                              "game:lobby.enlargeQr",
                              "Enlarge QR code",
                            )}
                            className="group relative flex aspect-square h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-md border border-white/20 bg-white/90 p-1 shadow-md backdrop-blur-md transition-all hover:scale-105"
                          >
                            <QRCodeSVG
                              className="h-full w-full"
                              value={`${joinOrigin}?pin=${inviteCode}`}
                            />
                            <div className="absolute inset-0 flex items-center justify-center rounded-md bg-black/45 opacity-0 transition-opacity group-hover:opacity-100">
                              <Maximize2 className="size-4 text-white" />
                            </div>
                          </button>
                        </RadixAlertDialog.Trigger>

                        <RadixAlertDialog.Portal>
                          <RadixAlertDialog.Overlay className="data-[state=open]:animate-fade-in fixed inset-0 z-50 bg-black/60 backdrop-blur-sm" />
                          <RadixAlertDialog.Content className="data-[state=open]:animate-scale-in fixed top-1/2 left-1/2 z-50 -translate-x-1/2 -translate-y-1/2 rounded-3xl bg-white p-8 shadow-2xl">
                            <RadixAlertDialog.Title className="sr-only">
                              {t("game:lobby.qrCodeTitle", "Game Join QR Code")}
                            </RadixAlertDialog.Title>
                            <RadixAlertDialog.Description className="sr-only">
                              {t(
                                "game:lobby.qrCodeDescription",
                                "Scan this QR code to join the game.",
                              )}
                            </RadixAlertDialog.Description>
                            <button
                              type="button"
                              aria-label={t("common:close", "Close")}
                              onClick={() => setQrOpen(false)}
                              className="absolute -top-3 -right-3 rounded-full bg-white p-2 shadow-lg transition-colors hover:bg-gray-100"
                            >
                              <X className="size-6 text-gray-700" />
                            </button>
                            <QRCodeSVG
                              className="size-64 md:size-80 lg:size-[400px]"
                              value={`${joinOrigin}?pin=${inviteCode}`}
                            />
                          </RadixAlertDialog.Content>
                        </RadixAlertDialog.Portal>
                      </RadixAlertDialog.Root>

                      {gameId && statusName !== STATUS.FINISHED && (
                        <button
                          type="button"
                          onClick={handleToggleLock}
                          aria-pressed={locked}
                          title={
                            locked
                              ? t("game:lobby.unlockRoom", "Unlock Room")
                              : t("game:lobby.lockRoom", "Lock Room")
                          }
                          aria-label={
                            locked
                              ? t("game:lobby.unlockRoom", "Unlock Room")
                              : t("game:lobby.lockRoom", "Lock Room")
                          }
                          className={clsx(
                            "flex h-11 cursor-pointer items-center gap-1.5 rounded-md border px-3 text-sm font-bold shadow-md backdrop-blur-md transition-all active:scale-95",
                            locked
                              ? "border-amber-300/60 bg-amber-500/90 text-slate-950 hover:bg-amber-400"
                              : "border-white/20 bg-slate-900/80 text-white/90 hover:bg-slate-900/95",
                          )}
                        >
                          {locked ? (
                            <>
                              <Lock className="size-4 shrink-0" />
                              <span className="hidden sm:inline">
                                {t("game:hud.roomLocked", "Locked")}
                              </span>
                            </>
                          ) : (
                            <>
                              <LockOpen className="size-4 shrink-0" />
                              <span className="hidden sm:inline">
                                {t("game:hud.roomOpen", "Open")}
                              </span>
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  )}

                  {showSessionTimer && (
                    <div
                      className={clsx(
                        "flex h-11 items-center gap-2 rounded-md border px-3.5 text-lg font-black tabular-nums shadow-md backdrop-blur-md transition-colors",
                        isTimerExpired &&
                          "animate-pulse border-rose-300/60 bg-rose-600/90 text-white",
                        isTimerCritical &&
                          "animate-pulse border-rose-300/60 bg-rose-500/85 text-white",
                        isTimerWarning &&
                          "border-amber-300/60 bg-amber-400/90 text-slate-950",
                        !isTimerExpired &&
                          !isTimerCritical &&
                          !isTimerWarning &&
                          "border-white/20 bg-slate-900/85 text-white",
                      )}
                    >
                      <Clock className="size-5 shrink-0" />
                      <span>
                        {isTimerExpired
                          ? expiredTimerLabel
                          : formatSessionTimer(
                              remainingSec ?? sessionTimer?.totalSec ?? 0,
                            )}
                      </span>
                    </div>
                  )}
                </div>

                <div className="pointer-events-auto flex items-center gap-2">
                  {manager && (
                    <div
                      ref={volumeContainerRef}
                      className="relative flex items-center"
                    >
                      <div className="flex h-11 items-center overflow-hidden rounded-md border border-white/20 bg-slate-900/85 text-white shadow-md backdrop-blur-md">
                        <button
                          type="button"
                          onClick={toggleMute}
                          aria-label={
                            isMuted
                              ? t("game:lobby.unmuteAudio", "Unmute audio")
                              : t("game:lobby.muteAudio", "Mute audio")
                          }
                          title={
                            isMuted
                              ? t("game:lobby.unmuteAudio", "Unmute audio")
                              : t("game:lobby.muteAudio", "Mute audio")
                          }
                          className={clsx(
                            "flex h-full cursor-pointer items-center justify-center px-2.5 transition-colors",
                            isMuted
                              ? "bg-rose-500/25 text-rose-300 hover:bg-rose-500/35"
                              : "text-white hover:bg-white/15",
                          )}
                        >
                          <VolumeIcon
                            isMuted={isMuted}
                            effectiveVolume={effectiveVolume}
                            className="size-5"
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => setVolumeOpen((prev) => !prev)}
                          aria-expanded={volumeOpen}
                          aria-haspopup="dialog"
                          aria-label={t(
                            "game:hud.adjustVolume",
                            "Adjust volume",
                          )}
                          title={t("game:hud.adjustVolume", "Adjust volume")}
                          className="flex h-full cursor-pointer items-center gap-1 border-l border-white/15 px-2 text-xs font-bold text-white/85 tabular-nums transition-colors hover:bg-white/15 hover:text-white"
                        >
                          <span className="hidden sm:inline">
                            {isMuted
                              ? t("game:lobby.muted", "Muted")
                              : `${Math.round(effectiveVolume * 100)}%`}
                          </span>
                          <ChevronDown
                            className={clsx(
                              "size-3.5 transition-transform",
                              volumeOpen && "rotate-180",
                            )}
                          />
                        </button>
                      </div>

                      {volumeOpen && (
                        <div
                          role="dialog"
                          aria-label={t(
                            "game:lobby.audioVolumeLabel",
                            "Audio Volume",
                          )}
                          className="animate-in fade-in slide-in-from-top-1 absolute top-full right-0 z-50 mt-2 w-60 rounded-xl border border-white/20 bg-slate-900/95 p-3.5 text-white shadow-2xl backdrop-blur-xl duration-150"
                        >
                          <div className="mb-2 flex items-center justify-between text-xs font-semibold tracking-wider text-white/65 uppercase">
                            <span>
                              {t("game:lobby.audioVolumeLabel", "Audio Volume")}
                            </span>
                            <span className="font-bold text-white tabular-nums">
                              {isMuted
                                ? t("game:lobby.muted", "Muted")
                                : `${Math.round(effectiveVolume * 100)}%`}
                            </span>
                          </div>
                          <div className="flex items-center gap-2.5">
                            <button
                              type="button"
                              onClick={toggleMute}
                              aria-label={
                                isMuted
                                  ? t("game:lobby.unmuteAudio", "Unmute audio")
                                  : t("game:lobby.muteAudio", "Mute audio")
                              }
                              className={clsx(
                                "flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-colors",
                                isMuted
                                  ? "bg-rose-500/20 text-rose-300 hover:bg-rose-500/30"
                                  : "bg-white/10 text-white hover:bg-white/20",
                              )}
                            >
                              <VolumeIcon
                                isMuted={isMuted}
                                effectiveVolume={effectiveVolume}
                                className="size-4"
                              />
                            </button>
                            <input
                              type="range"
                              min={0}
                              max={100}
                              step={1}
                              value={Math.round(effectiveVolume * 100)}
                              onChange={(e) =>
                                setVolume(Number(e.target.value) / 100)
                              }
                              aria-label={t(
                                "game:lobby.audioVolumeLabel",
                                "Audio Volume",
                              )}
                              className="accent-primary h-2 w-full cursor-pointer rounded-lg bg-white/20"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {showAutoAdvanceToggle && (
                    <button
                      type="button"
                      onClick={handleToggleAutoAdvance}
                      aria-pressed={autoAdvance.enabled}
                      title={t(
                        "game:hud.autoAdvanceToggle",
                        "Toggle auto-advance",
                      )}
                      aria-label={t(
                        "game:hud.autoAdvanceToggle",
                        "Toggle auto-advance",
                      )}
                      className={clsx(
                        "flex h-11 cursor-pointer items-center gap-1.5 rounded-md border px-3 text-sm font-bold shadow-md backdrop-blur-md transition-all active:scale-95",
                        autoAdvance.enabled
                          ? "border-emerald-300/60 bg-emerald-500/90 text-slate-950 hover:bg-emerald-400"
                          : "border-white/20 bg-slate-900/80 text-white/90 hover:bg-slate-900/95",
                      )}
                    >
                      <FastForward className="size-4 shrink-0" />
                      <span className="hidden sm:inline">
                        {t("game:hud.autoAdvance", "Auto")}
                      </span>
                    </button>
                  )}

                  {manager && next && (
                    <Button
                      disabled={isDisabled}
                      className="bg-white px-4 text-black shadow-md hover:bg-gray-200"
                      onClick={handleNext}
                    >
                      {buttonText}
                    </Button>
                  )}

                  {/* Exit button shown alongside Play Again on the FINISHED screen */}
                  {manager && statusName === STATUS.FINISHED && onExit && (
                    <Button
                      className="border border-white/20 bg-white/10 px-4 text-white shadow-md backdrop-blur-md hover:bg-white/20"
                      onClick={onExit}
                    >
                      {t("common:exit")}
                    </Button>
                  )}

                  {manager && onBack && (
                    <Button
                      onClick={onBack}
                      className="bg-white px-4 text-black shadow-md hover:bg-gray-200"
                    >
                      {t("common:exit")}
                    </Button>
                  )}
                </div>
              </div>
            )}

            {children}

            {/* Manager: Fixed End Game / Finish Session Button at Bottom Right */}
            {manager && onEndEarly && (
              <div className="fixed right-4 bottom-4 z-[100]">
                {isConfirmingEnd ? (
                  <div className="animate-in fade-in slide-in-from-bottom-4 flex items-center gap-2 rounded-2xl border border-white/20 bg-black/60 p-2 px-4 shadow-2xl backdrop-blur-xl duration-300">
                    <span className="mr-2 text-xs font-black tracking-wider text-white/80 uppercase">
                      {statusName === STATUS.PRACTICE_PROGRESS
                        ? t(
                            "game:endPracticeConfirm",
                            "Finish practice & show results?",
                          )
                        : t("game:endEarlyConfirm")}
                    </span>
                    <Button
                      className="bg-red-600 px-4 py-2 text-sm font-black text-white shadow-lg hover:bg-red-700"
                      onClick={onEndEarly}
                    >
                      {statusName === STATUS.PRACTICE_PROGRESS
                        ? t("game:endPracticeYes", "Yes, Finish")
                        : t("game:endEarlyYes")}
                    </Button>
                    <Button
                      className="border border-white/10 bg-white/10 px-4 py-2 text-sm font-black text-white hover:bg-white/20"
                      onClick={() => updateStatusUi({ isConfirmingEnd: false })}
                    >
                      {t("game:cancel")}
                    </Button>
                  </div>
                ) : (
                  <Button
                    className="border border-white/10 bg-red-500/80 px-4 py-2 font-black text-white shadow-xl backdrop-blur-md hover:bg-red-600"
                    onClick={() => updateStatusUi({ isConfirmingEnd: true })}
                  >
                    <Flag className="mr-2 inline-block size-5" />
                    {statusName === STATUS.PRACTICE_PROGRESS
                      ? t("game:finishSession", "Finish Session")
                      : t("game:endGame")}
                  </Button>
                )}
              </div>
            )}

            {!manager && player && (
              <div className="z-50 flex items-center justify-between bg-white px-4 py-2 text-lg font-bold text-white">
                <div className="flex items-center gap-2.5 text-gray-800">
                  <AvatarCharacter
                    avatar={player.avatar}
                    accessory={player.accessory}
                    size={32}
                    animated={false}
                  />
                  <p>{player.username}</p>
                  {player.practiceRound && player.practiceRound > 1 && (
                    <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs font-bold tracking-wider text-blue-800 uppercase">
                      Round {player.practiceRound}
                    </span>
                  )}
                </div>
                <div className="rounded-lg bg-gray-800 px-3 py-1 text-lg">
                  {player.points ?? 0}
                </div>
              </div>
            )}
          </>
        )}
      </div>
      {audioSuspended && !isMuted && (
        <div className="pointer-events-none fixed top-4 left-1/2 z-[999] flex -translate-x-1/2 animate-bounce items-center justify-center">
          <div className="pointer-events-auto flex items-center gap-2 rounded-full border border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs font-bold text-amber-500 shadow-xl backdrop-blur-md">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-400 opacity-75" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-amber-500" />
            </span>
            {t("game:tapToEnableAudio", "Tap screen to enable audio")}
          </div>
        </div>
      )}
    </section>
  )
}

export default GameWrapper

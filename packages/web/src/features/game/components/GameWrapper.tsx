import { EVENTS } from "@razzia/common/constants"
import type { SessionTimerState } from "@razzia/common/types/game"
import { type Status, STATUS } from "@razzia/common/types/game/status"
import AvatarCharacter from "@razzia/web/components/AvatarCharacter"
import background from "@razzia/web/assets/background.png"
import Button from "@razzia/web/components/Button"
import { Clock, Flag, Maximize2, X } from "lucide-react"
import { QRCodeSVG } from "qrcode.react"
import * as RadixAlertDialog from "@radix-ui/react-alert-dialog"
import Loader from "@razzia/web/components/Loader"
import {
  useEvent,
  useSocket,
} from "@razzia/web/features/game/contexts/socket-context"
import { useAudioStore } from "@razzia/web/features/game/stores/audio"
import { usePlayerStore } from "@razzia/web/features/game/stores/player"
import { useManagerStore } from "@razzia/web/features/game/stores/manager"
import { useQuestionStore } from "@razzia/web/features/game/stores/question"
import { MANAGER_SKIP_BTN } from "@razzia/web/features/game/utils/constants"
import clsx from "clsx"
import { type PropsWithChildren, useEffect, useRef, useState } from "react"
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
  const { isConnected } = useSocket()
  const { player, inviteCode: playerInviteCode } = usePlayerStore()
  const {
    inviteCode: managerInviteCode,
    status,
    sessionTimer,
  } = useManagerStore()
  const { questionStates, setQuestionStates } = useQuestionStore()
  const { t } = useTranslation()
  const [isDisabled, setIsDisabled] = useState(false)
  const [isConfirmingEnd, setIsConfirmingEnd] = useState(false)
  const [qrOpen, setQrOpen] = useState(false)
  const next = statusName ? MANAGER_SKIP_BTN[statusName] : null
  const [audioSuspended, setAudioSuspended] = useState(false)
  const [timerTick, setTimerTick] = useState<{
    source: SessionTimerState
    sec: number
  } | null>(null)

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

  const { volume, muted, syncHowler } = useAudioStore()
  const hasSyncedHowlerRef = useRef(false)

  useEffect(() => {
    syncHowler()
  }, [volume, muted, syncHowler])

  useEffect(() => {
    const checkAudio = () => {
      const howlerGlobal = (window as any).Howler
      if (howlerGlobal && !hasSyncedHowlerRef.current) {
        hasSyncedHowlerRef.current = true
        useAudioStore.getState().syncHowler()
      }
      const ctx = howlerGlobal?.ctx
      if (ctx && ctx.state === "suspended") {
        setAudioSuspended(true)
      } else {
        setAudioSuspended(false)
      }
    }

    checkAudio()
    const interval = setInterval(checkAudio, 1000)

    const handleInteraction = () => {
      const howlerGlobal = (window as any).Howler
      const ctx = howlerGlobal?.ctx
      if (ctx && ctx.state === "suspended") {
        ctx
          .resume()
          .then(() => {
            setAudioSuspended(false)
            useAudioStore.getState().syncHowler()
          })
          .catch((err: any) =>
            console.warn("Failed to resume AudioContext:", err),
          )
      } else {
        setAudioSuspended(false)
      }
    }

    window.addEventListener("click", handleInteraction)
    window.addEventListener("touchstart", handleInteraction)

    return () => {
      clearInterval(interval)
      window.removeEventListener("click", handleInteraction)
      window.removeEventListener("touchstart", handleInteraction)
    }
  }, [])

  useEffect(() => {
    // Eagerly preload all game sound assets into the browser cache
    const soundUrls = [
      "/sounds/answersMusic.mp3",
      "/sounds/answersSound.mp3",
      "/sounds/three.mp3",
      "/sounds/second.mp3",
      "/sounds/first.mp3",
      "/sounds/snearRoll.mp3",
      "/sounds/results.mp3",
      "/sounds/show.mp3",
      "/sounds/boump.mp3",
    ]
    soundUrls.forEach((url) => {
      const audio = new Audio()
      audio.src = url
      audio.preload = "auto"
      audio.load()
    })
  }, [])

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
    const { current, total } = payload as { current: number; total: number }
    setQuestionStates({
      current,
      total,
    })
  })

  const [totalAnswers, setTotalAnswers] = useState(0)

  useEvent(EVENTS.GAME.ERROR_MESSAGE, (message) => {
    toast.error(t(message))
    console.log(t(message))
    setIsDisabled(false)
  })

  useEvent(EVENTS.GAME.PLAYER_ANSWER, (count) => {
    setTotalAnswers(count)
  })

  useEffect(() => {
    setIsDisabled(false)
    setIsConfirmingEnd(false)
    setTotalAnswers(0)
  }, [statusName, status])

  useEffect(() => {
    const isShortcutDisabled =
      statusName === STATUS.MINIGAME_ACTIVE || statusName === STATUS.FINISHED

    if (!manager || !next || isShortcutDisabled) {
      return undefined
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.code === "Space" ||
        e.code === "ArrowRight" ||
        e.code === "ArrowDown"
      ) {
        // Don't fire if the user is typing in an input/textarea
        const tag = (e.target as HTMLElement).tagName
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return

        e.preventDefault()
        if (!isDisabled) {
          setIsDisabled(true)
          onNextRef.current?.()
        }
      }
    }

    window.addEventListener("keydown", handleKeyDown)

    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [manager, next, isDisabled, statusName])

  const handleNext = () => {
    setIsDisabled(true)
    onNext?.()
  }

  const buttonText =
    statusName === STATUS.BUILD_SENTENCE && totalAnswers > 0
      ? t("game:hud.endNow")
      : next
        ? t(next)
        : ""

  const showSessionTimer = Boolean(
    manager &&
    sessionTimer &&
    statusName !== STATUS.SHOW_ROOM &&
    statusName !== STATUS.FINISHED &&
    statusName !== STATUS.SHOW_START,
  )
  const isTimerExpired = Boolean(
    sessionTimer?.expired || (remainingSec !== null && remainingSec <= 0),
  )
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

      <div className="z-10 flex w-full flex-1 flex-col justify-between">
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
                        <span className="ml-1 tracking-widest">
                          {inviteCode}
                        </span>
                      </div>

                      <RadixAlertDialog.Root
                        open={qrOpen}
                        onOpenChange={setQrOpen}
                      >
                        <RadixAlertDialog.Trigger asChild>
                          <button className="group relative flex aspect-square h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-md border border-white/20 bg-white/90 p-1 shadow-md backdrop-blur-md transition-all hover:scale-105">
                            <QRCodeSVG
                              className="h-full w-full"
                              value={`${typeof window !== "undefined" ? window.location.origin : ""}?pin=${inviteCode}`}
                            />
                            <div className="absolute inset-0 flex items-center justify-center rounded-md bg-black/45 opacity-0 transition-opacity group-hover:opacity-100">
                              <Maximize2 className="size-4 text-white" />
                            </div>
                          </button>
                        </RadixAlertDialog.Trigger>

                        <RadixAlertDialog.Portal>
                          <RadixAlertDialog.Overlay className="data-[state=open]:animate-fade-in fixed inset-0 z-50 bg-black/60 backdrop-blur-sm" />
                          <RadixAlertDialog.Content className="data-[state=open]:animate-scale-in fixed top-1/2 left-1/2 z-50 -translate-x-1/2 -translate-y-1/2 rounded-3xl bg-white p-8 shadow-2xl">
                            <button
                              onClick={() => setQrOpen(false)}
                              className="absolute -top-3 -right-3 rounded-full bg-white p-2 shadow-lg transition-colors hover:bg-gray-100"
                            >
                              <X className="size-6 text-gray-700" />
                            </button>
                            <QRCodeSVG
                              className="size-64 md:size-80 lg:size-[400px]"
                              value={`${typeof window !== "undefined" ? window.location.origin : ""}?pin=${inviteCode}`}
                            />
                          </RadixAlertDialog.Content>
                        </RadixAlertDialog.Portal>
                      </RadixAlertDialog.Root>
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

                <div className="pointer-events-auto flex gap-2">
                  {manager && next && (
                    <Button
                      className={clsx(
                        "bg-white px-4 text-black shadow-md hover:bg-gray-200",
                        {
                          "pointer-events-none": isDisabled,
                        },
                      )}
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
                </div>

                {manager && onBack && (
                  <Button
                    onClick={onBack}
                    className="pointer-events-auto bg-white px-4 text-black shadow-md hover:bg-gray-200"
                  >
                    {t("common:exit")}
                  </Button>
                )}
              </div>
            )}

            {children}

            {/* Manager: Fixed End Game Button at Bottom Right */}
            {manager && onEndEarly && (
              <div className="fixed right-4 bottom-4 z-[100]">
                {isConfirmingEnd ? (
                  <div className="animate-in fade-in slide-in-from-bottom-4 flex items-center gap-2 rounded-2xl border border-white/20 bg-black/60 p-2 px-4 shadow-2xl backdrop-blur-xl duration-300">
                    <span className="mr-2 text-xs font-black tracking-wider text-white/80 uppercase">
                      {t("game:endEarlyConfirm")}
                    </span>
                    <Button
                      className="bg-red-600 px-4 py-2 text-sm font-black text-white shadow-lg hover:bg-red-700"
                      onClick={onEndEarly}
                    >
                      {t("game:endEarlyYes")}
                    </Button>
                    <Button
                      className="border border-white/10 bg-white/10 px-4 py-2 text-sm font-black text-white hover:bg-white/20"
                      onClick={() => setIsConfirmingEnd(false)}
                    >
                      {t("game:cancel")}
                    </Button>
                  </div>
                ) : (
                  <Button
                    className="border border-white/10 bg-red-500/80 px-4 py-2 font-black text-white shadow-xl backdrop-blur-md hover:bg-red-600"
                    onClick={() => setIsConfirmingEnd(true)}
                  >
                    <Flag className="mr-2 inline-block size-5" />
                    {t("game:endGame")}
                  </Button>
                )}
              </div>
            )}

            {!manager && (
              <div className="z-50 flex items-center justify-between bg-white px-4 py-2 text-lg font-bold text-white">
                <div className="flex items-center gap-2.5 text-gray-800">
                  <AvatarCharacter
                    avatar={player?.avatar}
                    accessory={player?.accessory}
                    size={32}
                    animated={false}
                  />
                  <p>{player?.username}</p>
                  {player?.practiceRound && player.practiceRound > 1 && (
                    <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs font-bold tracking-wider text-blue-800 uppercase">
                      Round {player.practiceRound}
                    </span>
                  )}
                </div>
                <div className="rounded-lg bg-gray-800 px-3 py-1 text-lg">
                  {player?.points}
                </div>
              </div>
            )}
          </>
        )}
      </div>
      {audioSuspended && (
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

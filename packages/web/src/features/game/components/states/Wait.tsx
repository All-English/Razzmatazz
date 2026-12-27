import { EVENTS } from "@razzia/common/constants"
import type { TeamId } from "@razzia/common/types/game"
import type { PlayerStatusDataMap } from "@razzia/common/types/game/status"
import { getActiveTeamIds, TEAM_PRESETS } from "@razzia/common/utils/teams"
import Loader from "@razzia/web/components/Loader"
import AvatarCharacter from "@razzia/web/components/AvatarCharacter"
import AvatarPickerModal from "@razzia/web/features/game/components/AvatarPickerModal"
import { useSocket } from "@razzia/web/features/game/contexts/socket-context"
import { usePlayerStore } from "@razzia/web/features/game/stores/player"
import clsx from "clsx"
import {
  Check,
  CheckCircle2,
  Clock,
  Flag,
  Sparkles,
  Trophy,
  Vote,
} from "lucide-react"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"

interface Props {
  data: PlayerStatusDataMap["WAIT"]
}

const formatRaceTime = (ms: number): string => {
  const totalTenths = Math.max(0, Math.round(ms / 100))
  const minutes = Math.floor(totalTenths / 600)
  const remainingTenths = totalTenths % 600
  const seconds = Math.floor(remainingTenths / 10)
  const tenths = remainingTenths % 10

  if (minutes > 0) {
    const paddedSeconds = String(seconds).padStart(2, "0")

    return `${minutes}m ${paddedSeconds}.${tenths}s`
  }

  return `${seconds}.${tenths}s`
}

const Wait = ({
  data: {
    text,
    correctSentences,
    raceFinishedRank,
    raceGoal,
    raceFinishTimeMs,
    raceWinnersFilled,
    raceWinnerTarget,
  },
}: Props) => {
  const { t } = useTranslation()
  const { socket } = useSocket()
  const { gameId, player, setPlayer, lobbyPoll, setMyPollVote, teamConfig } =
    usePlayerStore()
  const [currentSentenceIndex, setCurrentSentenceIndex] = useState(0)
  const [fadeState, setFadeState] = useState<"in" | "out">("in")
  const [pickerOpen, setPickerOpen] = useState(false)

  const canCustomizeAvatar =
    Boolean(correctSentences && correctSentences.length > 0) ||
    text === "game:waitingForPlayers" ||
    text === "game:waitingForNextGame"
  const isReady = Boolean(player?.ready)

  const sendReady = (nextReady: boolean) => {
    setPlayer({ ...player, ready: nextReady })

    if (gameId) {
      socket.emit(EVENTS.PLAYER.SET_READY, {
        gameId,
        data: { ready: nextReady },
      })
    }
  }

  const handleOpenPicker = () => {
    if (isReady) {
      sendReady(false)
    }

    setPickerOpen(true)
  }

  const handleVote = (optionId: string) => {
    if (!lobbyPoll || !gameId) {
      return
    }

    setMyPollVote(lobbyPoll.id, optionId)
    socket.emit(EVENTS.PLAYER.VOTE_POLL, {
      gameId,
      data: { pollId: lobbyPoll.id, optionId },
    })
  }

  const handleSelectTeam = (teamId: TeamId) => {
    if (!gameId || !teamConfig.enabled || teamConfig.assignment !== "self") {
      return
    }

    setPlayer({ ...player, teamId })
    socket.emit(EVENTS.PLAYER.SELECT_TEAM, { gameId, teamId })
  }

  const activeTeamIds = teamConfig.enabled
    ? getActiveTeamIds(teamConfig.teamCount)
    : []
  const myTeamPreset =
    teamConfig.enabled && player?.teamId ? TEAM_PRESETS[player.teamId] : null

  useEffect(() => {
    if (!correctSentences || correctSentences.length <= 1) {
      return undefined
    }

    const sentenceCount = correctSentences.length
    let timeoutId: ReturnType<typeof setTimeout> | null = null

    const showNextSentence = () => {
      timeoutId = null
      setCurrentSentenceIndex((prev) => (prev + 1) % sentenceCount)
      setFadeState("in")
    }

    const interval = setInterval(() => {
      // Start fade out
      setFadeState("out")

      if (timeoutId !== null) {
        clearTimeout(timeoutId)
      }

      // Wait for fade out animation to complete, then change sentence and fade back in
      timeoutId = setTimeout(showNextSentence, 500)
    }, 4500)

    return () => {
      clearInterval(interval)

      if (timeoutId !== null) {
        clearTimeout(timeoutId)
      }
    }
  }, [correctSentences])

  if (raceFinishedRank !== undefined) {
    return (
      <section className="relative mx-auto flex w-full max-w-7xl flex-1 flex-col items-center justify-center p-6 text-white select-none">
        <div className="flex w-full max-w-lg flex-col items-center gap-5 rounded-3xl border border-amber-300/35 bg-black/50 p-7 text-center shadow-2xl backdrop-blur-xl">
          <div className="flex size-20 items-center justify-center rounded-full border border-amber-300/40 bg-amber-400/20 text-amber-300 shadow-lg">
            <Trophy className="size-10" />
          </div>

          <h2 className="text-3xl font-black tracking-tight text-white drop-shadow-md md:text-4xl">
            {t("game:race.finishedWaitingTitle", { rank: raceFinishedRank })}
          </h2>

          <div className="flex flex-wrap items-center justify-center gap-2.5">
            {raceFinishTimeMs !== undefined && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3.5 py-1.5 text-sm font-black text-white tabular-nums">
                <Clock className="size-4 shrink-0 text-amber-300" />
                <span>{formatRaceTime(raceFinishTimeMs)}</span>
              </span>
            )}
            {raceWinnersFilled !== undefined &&
              raceWinnerTarget !== undefined && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300/40 bg-emerald-500/20 px-3.5 py-1.5 text-sm font-black text-emerald-100 tabular-nums">
                  <Flag className="size-4 shrink-0 text-emerald-300" />
                  <span>
                    {t("game:race.winnersProgress", {
                      filled: raceWinnersFilled,
                      target: raceWinnerTarget,
                    })}
                  </span>
                </span>
              )}
            {raceGoal !== undefined && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-300/40 bg-sky-500/20 px-3.5 py-1.5 text-sm font-black text-sky-100 tabular-nums">
                <span>
                  {t("game:race.progressBanner", {
                    progress: raceGoal,
                    goal: raceGoal,
                  })}
                </span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-2.5 text-base font-semibold text-white/75">
            <Clock className="size-4 shrink-0 animate-pulse text-amber-300" />
            <span>{t("game:race.finishedWaitingSub")}</span>
          </div>
        </div>
      </section>
    )
  }

  return (
    <section className="relative mx-auto flex w-full max-w-7xl flex-1 flex-col items-center justify-center gap-6 p-6 text-white select-none">
      {canCustomizeAvatar && (
        <div className="flex w-full max-w-md flex-col gap-3">
          <div className="flex w-full flex-col gap-3 rounded-2xl border border-white/15 bg-black/45 px-4 py-3 shadow-xl backdrop-blur-xl">
            <div className="flex min-w-0 items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <AvatarCharacter
                  avatar={player?.avatar}
                  accessory={player?.accessory}
                  size={58}
                  pose="idle"
                />
                <div className="min-w-0">
                  <p className="text-[11px] font-bold tracking-wider text-white/55 uppercase">
                    {t("game:avatar.yourCharacter", "Your Character")}
                  </p>
                  <p className="truncate text-lg font-black text-white">
                    {player?.username}
                  </p>
                  {myTeamPreset && (
                    <span
                      className={clsx(
                        "mt-1 inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-black shadow-sm",
                        myTeamPreset.badgeClass,
                      )}
                    >
                      <span>{t(myTeamPreset.labelKey, myTeamPreset.defaultLabel)}</span>
                    </span>
                  )}
                </div>
              </div>
              {isReady && (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-400/40 bg-emerald-500/20 px-2.5 py-1 text-xs font-black text-emerald-200">
                  <CheckCircle2 className="size-3.5" />
                  <span>{t("game:lobby.readyBadge", "Ready")}</span>
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={handleOpenPicker}
                className="bg-primary inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-black text-white shadow-md transition-transform hover:brightness-110 active:scale-95"
              >
                <Sparkles className="size-4" />
                <span>{t("game:avatar.customize", "Customize")}</span>
              </button>

              <button
                type="button"
                onClick={() => sendReady(!isReady)}
                aria-pressed={isReady}
                className={clsx(
                  "inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-black transition-all active:scale-95",
                  isReady
                    ? "bg-emerald-500 text-white shadow-md shadow-emerald-500/25 hover:bg-emerald-400"
                    : "border border-emerald-400/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25",
                )}
              >
                {isReady ? (
                  <>
                    <CheckCircle2 className="size-4" />
                    <span>{t("game:lobby.ready", "Ready!")}</span>
                  </>
                ) : (
                  <>
                    <Check className="size-4" />
                    <span>{t("game:lobby.imReady", "I'm Ready")}</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {teamConfig.enabled && teamConfig.assignment === "self" && (
            <div className="flex w-full flex-col gap-2.5 rounded-2xl border border-white/15 bg-slate-900/85 p-4 shadow-xl backdrop-blur-xl">
              <p className="text-center text-xs font-black tracking-widest text-white/70 uppercase">
                {t("game:teams.pickYourTeam", "Pick Your Team")}
              </p>
              <div className="grid grid-cols-2 gap-2">
                {activeTeamIds.map((teamId) => {
                  const preset = TEAM_PRESETS[teamId]
                  const selected = player?.teamId === teamId

                  return (
                    <button
                      key={teamId}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => handleSelectTeam(teamId)}
                      className={clsx(
                        "flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border-2 px-3 py-2 text-sm font-black transition-all active:scale-95",
                        selected
                          ? `${preset.badgeClass} border-white shadow-md`
                          : `${preset.bgClass} ${preset.borderClass} text-white hover:brightness-125`,
                      )}
                    >
                      <span
                        className={clsx(
                          "size-2.5 shrink-0 rounded-full",
                          selected ? "bg-white" : preset.dotClass,
                        )}
                      />
                      <span className="truncate">
                        {t(preset.labelKey, preset.defaultLabel)}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          {lobbyPoll && (
            <div className="flex w-full flex-col gap-3 rounded-2xl border border-amber-300/35 bg-slate-900/85 p-4 shadow-xl backdrop-blur-xl">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <Vote className="size-5 shrink-0 text-amber-300" />
                  <h3 className="truncate text-base font-black text-white">
                    {lobbyPoll.title}
                  </h3>
                </div>
                <span className="shrink-0 rounded-full border border-amber-300/30 bg-amber-400/15 px-2.5 py-0.5 text-[11px] font-black tracking-wide text-amber-200 uppercase">
                  {t("game:lobby.pollLiveBadge", "Live Poll")}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {lobbyPoll.options.map((option) => {
                  const selected = lobbyPoll.myVoteOptionId === option.id

                  return (
                    <button
                      key={option.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => handleVote(option.id)}
                      className={clsx(
                        "flex min-h-12 cursor-pointer items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left text-sm font-bold transition-all active:scale-[0.98]",
                        selected
                          ? "border-amber-400 bg-amber-400/20 text-white shadow-md"
                          : "border-white/15 bg-white/5 text-white/85 hover:border-white/30 hover:bg-white/10",
                      )}
                    >
                      <span className="truncate">{option.label}</span>
                      {selected && (
                        <CheckCircle2 className="size-4 shrink-0 text-amber-300" />
                      )}
                    </button>
                  )
                })}
              </div>

              <p className="text-center text-xs font-medium text-white/60">
                {lobbyPoll.myVoteOptionId
                  ? t(
                      "game:lobby.pollVoteSent",
                      "Vote sent! You can change it until the host closes the poll.",
                    )
                  : t("game:lobby.pollTapToVote", "Tap an option to vote.")}
              </p>
            </div>
          )}
        </div>
      )}

      {correctSentences && correctSentences.length > 0 ? (
        <div className="flex w-full max-w-2xl flex-col items-center gap-8 text-center">
          {/* Pulsing indicator */}
          <div className="bg-primary/10 shadow-primary/20 relative flex h-6 w-6 items-center justify-center rounded-full shadow-lg">
            <span className="bg-primary absolute size-4 animate-ping rounded-full opacity-75" />
            <span className="bg-primary relative size-3 rounded-full shadow-inner" />
          </div>

          <div className="space-y-3">
            <h2
              className="text-3xl font-black tracking-tight text-white drop-shadow-md md:text-5xl"
              style={{ textWrap: "balance" }}
            >
              {t(
                "game:waitingForGameToStart",
                "Waiting for the game to start.",
              )}
            </h2>
            <p className="text-sm font-medium text-white/60 md:text-base">
              {t(
                "game:getReadyHint",
                "Here are some sentences you will see in the game:",
              )}
            </p>
          </div>

          {/* Sentence Card with transition */}
          <div className="relative flex min-h-[120px] w-full items-center justify-center overflow-hidden rounded-2xl border border-white/10 bg-black/40 p-6 shadow-2xl backdrop-blur-xl md:min-h-[145px] md:p-8">
            <p
              className={`text-primary text-xl leading-relaxed font-black tracking-wide transition-all duration-500 ease-in-out md:text-2xl lg:text-3xl ${
                fadeState === "in"
                  ? "translate-y-0 scale-100 opacity-100"
                  : "translate-y-2 scale-95 opacity-0 blur-xs"
              }`}
            >
              {correctSentences[currentSentenceIndex % correctSentences.length]}
            </p>
          </div>

          {/* Bullet indicators */}
          <div className="flex flex-wrap justify-center gap-1.5">
            {correctSentences.map((_, index) => (
              <span
                key={index}
                className={`h-1.5 rounded-full transition-all duration-300 ${
                  index === currentSentenceIndex % correctSentences.length
                    ? "bg-primary w-6"
                    : "w-1.5 bg-white/20"
                }`}
              />
            ))}
          </div>
        </div>
      ) : (
        <>
          <Loader className="h-30" />
          <h2 className="mt-5 text-center text-3xl font-bold text-white drop-shadow-lg md:text-4xl lg:text-5xl">
            {t(text)}
          </h2>
        </>
      )}

      {canCustomizeAvatar && (
        <AvatarPickerModal
          open={pickerOpen}
          onOpenChange={setPickerOpen}
          onDoneAndReady={() => sendReady(true)}
        />
      )}
    </section>
  )
}

export default Wait

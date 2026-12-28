import { getAvatarOutfitPalette } from "@razzia/common/avatars"
import { EVENTS } from "@razzia/common/constants"
import type { TeamId } from "@razzia/common/types/game"
import type { PlayerStatusDataMap } from "@razzia/common/types/game/status"
import { getActiveTeamIds, TEAM_PRESETS } from "@razzia/common/utils/teams"
import AvatarCharacter from "@razzia/web/components/AvatarCharacter"
import Loader from "@razzia/web/components/Loader"
import AvatarPickerModal from "@razzia/web/features/game/components/AvatarPickerModal"
import { useSocket } from "@razzia/web/features/game/contexts/socket-context"
import { usePlayerStore } from "@razzia/web/features/game/stores/player"
import clsx from "clsx"
import {
  Check,
  CheckCircle2,
  Clock,
  Flag,
  Pencil,
  Trophy,
  Vote,
} from "lucide-react"
import { useMemo, useState } from "react"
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
  const [pickerOpen, setPickerOpen] = useState(false)

  const canCustomizeAvatar =
    text === "game:waitingForPlayers" ||
    text === "game:waitingForNextGame" ||
    Boolean(correctSentences && correctSentences.length > 0)
  const isReady = Boolean(player?.ready)

  const heroPalette = useMemo(
    () =>
      getAvatarOutfitPalette({
        avatarId: player?.avatar,
        outfit: "casual",
      }),
    [player?.avatar],
  )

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
  const showSelfTeamPicker =
    teamConfig.enabled && teamConfig.assignment === "self"
  const hasSidePanel = showSelfTeamPicker || Boolean(lobbyPoll)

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

  if (!canCustomizeAvatar) {
    return (
      <section className="relative mx-auto flex w-full max-w-7xl flex-1 flex-col items-center justify-center p-6 text-white select-none">
        <Loader className="h-30" />
        <h2 className="mt-5 text-center text-3xl font-bold text-white drop-shadow-lg md:text-4xl lg:text-5xl">
          {t(text)}
        </h2>
      </section>
    )
  }

  return (
    <section className="relative mx-auto flex w-full max-w-5xl flex-1 flex-col items-center justify-center px-6 py-4 text-white select-none">
      <div
        className={clsx(
          "flex w-full items-center justify-center gap-6",
          hasSidePanel
            ? "flex-col md:flex-row md:items-center md:gap-12"
            : "flex-col",
        )}
      >
        {/* Hero Character Stage */}
        <div className="flex flex-col items-center text-center">
          <div className="relative">
            <button
              type="button"
              onClick={handleOpenPicker}
              aria-label={t("game:avatar.editCharacterAria", "Edit character")}
              className="group relative flex size-52 cursor-pointer items-center justify-center overflow-hidden rounded-3xl border-4 shadow-2xl transition-transform duration-150 hover:scale-[1.03] active:scale-[0.98] sm:size-60"
              style={{
                background: `radial-gradient(circle at 30% 22%, rgba(255,255,255,0.45), ${heroPalette.cardTint} 68%)`,
                borderColor: "rgba(255, 255, 255, 0.35)",
              }}
            >
              <AvatarCharacter
                avatar={player?.avatar}
                accessory={player?.accessory}
                bodyMode="full"
                outfit="casual"
                size={212}
                pose={isReady ? "celebrate" : "idle"}
              />
            </button>

            <button
              type="button"
              onClick={handleOpenPicker}
              aria-label={t("game:avatar.editCharacterAria", "Edit character")}
              className="absolute -top-2.5 -right-2.5 flex size-10 cursor-pointer items-center justify-center rounded-full bg-white text-slate-800 shadow-lg ring-2 ring-slate-900/15 transition-transform hover:scale-110 active:scale-95"
            >
              <Pencil className="size-4.5 stroke-[2.5]" />
            </button>
          </div>

          <h1 className="mt-4 max-w-xs truncate text-3xl font-black tracking-tight text-white drop-shadow-md sm:text-4xl">
            {player?.username}
          </h1>

          {myTeamPreset && (
            <span
              className={clsx(
                "mt-2 inline-flex items-center gap-1.5 rounded-full px-3 py-0.5 text-xs font-black shadow-sm",
                myTeamPreset.badgeClass,
              )}
            >
              <span>{t(myTeamPreset.labelKey, myTeamPreset.defaultLabel)}</span>
            </span>
          )}

          <p className="mt-1.5 text-base font-bold text-white/85 sm:text-lg">
            {t(
              "game:lobby.youreInSubtitle",
              "You're in! See your nickname on screen?",
            )}
          </p>

          <button
            type="button"
            onClick={() => sendReady(!isReady)}
            aria-pressed={isReady}
            className={clsx(
              "mt-5 inline-flex min-w-44 cursor-pointer items-center justify-center gap-2 rounded-2xl px-6 py-3 text-base font-black shadow-xl transition-all active:scale-95",
              isReady
                ? "bg-emerald-500 text-white shadow-emerald-500/30 hover:bg-emerald-400"
                : "border border-white/25 bg-slate-900/70 text-white backdrop-blur-md hover:bg-slate-800/85",
            )}
          >
            {isReady ? (
              <>
                <CheckCircle2 className="size-5 stroke-[2.5]" />
                <span>{t("game:lobby.ready", "Ready!")}</span>
              </>
            ) : (
              <>
                <Check className="size-5 stroke-[2.5]" />
                <span>{t("game:lobby.imReady", "I'm Ready")}</span>
              </>
            )}
          </button>
        </div>

        {/* Landscape Side Panel for Team Picker & Live Poll */}
        {hasSidePanel && (
          <div className="flex w-full max-w-md flex-col gap-4">
            {showSelfTeamPicker && (
              <div className="flex w-full flex-col gap-2.5 rounded-2xl border border-white/15 bg-slate-900/80 p-4 shadow-xl backdrop-blur-xl">
                <p className="text-center text-xs font-black tracking-widest text-white/75 uppercase">
                  {t("game:teams.pickYourTeam", "Pick Your Team")}
                </p>
                <div className="grid grid-cols-2 gap-2.5">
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
                          "flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-xl border-2 px-3 py-2 text-sm font-black transition-all active:scale-95",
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
      </div>

      <AvatarPickerModal
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        onDoneAndReady={() => sendReady(true)}
      />
    </section>
  )
}

export default Wait

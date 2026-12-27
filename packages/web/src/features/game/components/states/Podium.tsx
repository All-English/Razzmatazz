import { EVENTS } from "@razzia/common/constants"
import type {
  RaceRoundSummary,
  TeamStanding,
} from "@razzia/common/types/game"
import type { ManagerStatusDataMap } from "@razzia/common/types/game/status"
import { TEAM_PRESETS } from "@razzia/common/utils/teams"
import AvatarCharacter from "@razzia/web/components/AvatarCharacter"
import AwardCeremony from "@razzia/web/features/game/components/states/AwardCeremony"
import {
  useEvent,
  useSocket,
} from "@razzia/web/features/game/contexts/socket-context"
import { useAudioStore } from "@razzia/web/features/game/stores/audio"
import { useManagerStore } from "@razzia/web/features/game/stores/manager"
import { SFX } from "@razzia/web/features/game/utils/constants"
import useScreenSize from "@razzia/web/hooks/useScreenSize"
import clsx from "clsx"
import {
  ArrowLeftRight,
  ArrowRight,
  Flag,
  Home,
  Play,
  RotateCcw,
  Zap,
} from "lucide-react"
import { useEffect, useRef, useState } from "react"
import ReactConfetti from "react-confetti"
import { useTranslation } from "react-i18next"
import useSound from "use-sound"

interface Props {
  data: ManagerStatusDataMap["FINISHED"]
}

const syncHowlerOnLoad = () => {
  useAudioStore.getState().syncHowler()
}

const usePodiumAnimation = (topLength: number) => {
  const [step, setStep] = useState(() => (topLength < 3 ? 4 : 0))
  const apparition = topLength < 3 ? 4 : step

  const [sfxThree, { duration: threeDuration }] = useSound(SFX.PODIUM.THREE, {
    volume: 0.1,
    onload: syncHowlerOnLoad,
  })
  const [sfxSecond, { duration: secondDuration }] = useSound(
    SFX.PODIUM.SECOND,
    {
      volume: 0.1,
      onload: syncHowlerOnLoad,
    },
  )
  const [sfxRoll, { stop: sfxRollStop, duration: rollDuration }] = useSound(
    SFX.PODIUM.SNARE_ROLL,
    {
      volume: 0.1,
      onload: syncHowlerOnLoad,
    },
  )
  const [sfxFirst, { duration: firstDuration }] = useSound(SFX.PODIUM.FIRST, {
    volume: 0.1,
    onload: syncHowlerOnLoad,
  })

  const sfxRef = useRef({
    sfxThree,
    sfxSecond,
    sfxRoll,
    sfxRollStop,
    sfxFirst,
  })

  useEffect(() => {
    sfxRef.current = { sfxThree, sfxSecond, sfxRoll, sfxRollStop, sfxFirst }
  })

  useEffect(
    () => () => {
      sfxRef.current.sfxRollStop()
    },
    [],
  )

  const playedStepRef = useRef<number | null>(null)

  useEffect(() => {
    if (topLength === 0 || playedStepRef.current === apparition) {
      return
    }

    if (apparition === 1 && threeDuration !== null) {
      playedStepRef.current = 1
      syncHowlerOnLoad()
      sfxRef.current.sfxThree()

      return
    }

    if (apparition === 2 && secondDuration !== null) {
      playedStepRef.current = 2
      syncHowlerOnLoad()
      sfxRef.current.sfxSecond()

      return
    }

    if (apparition === 3 && rollDuration !== null) {
      playedStepRef.current = 3
      syncHowlerOnLoad()
      sfxRef.current.sfxRoll()

      return
    }

    if (apparition === 4 && firstDuration !== null) {
      playedStepRef.current = 4
      sfxRef.current.sfxRollStop()
      syncHowlerOnLoad()
      sfxRef.current.sfxFirst()
    }
  }, [
    apparition,
    topLength,
    threeDuration,
    secondDuration,
    rollDuration,
    firstDuration,
  ])

  useEffect(() => {
    if (topLength < 3 || apparition >= 4) {
      return undefined
    }

    const interval = setInterval(() => {
      setStep((value) => (value >= 4 ? value : value + 1))
    }, 2000)

    return () => clearInterval(interval)
  }, [apparition, topLength])

  return apparition
}

const medalColor = [
  {
    background: "bg-yellow-500",
    border: "border-yellow-600",
  },
  {
    background: "bg-gray-400",
    border: "border-gray-200",
  },
  {
    background: "bg-amber-700",
    border: "border-amber-800",
  },
]

const Medal = ({ rank }: { rank: number }) => {
  const color = medalColor[rank - 1]

  return (
    <div
      className={clsx(
        "relative flex aspect-square size-20 items-center justify-center overflow-hidden rounded-full border-8 text-5xl font-extrabold text-white drop-shadow-sm md:size-26 md:border-10 md:text-6xl",
        color.background,
        color.border,
      )}
    >
      <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-full">
        <div className="absolute top-[30%] left-1/2 h-6 w-[160%] -translate-x-1/2 -rotate-40 bg-white/25" />
        <div className="absolute top-[70%] left-1/2 h-3 w-[160%] -translate-x-1/2 -rotate-40 bg-white/25" />
      </div>
      <p
        className="relative z-10"
        style={{ textShadow: "2px 2px rgba(0,0,0, 0.25)" }}
      >
        {rank}
      </p>
    </div>
  )
}

const ClassicPodium = ({
  subject,
  top,
}: Pick<ManagerStatusDataMap["FINISHED"], "subject" | "top">) => {
  const { t } = useTranslation()
  const apparition = usePodiumAnimation(top.length)

  const { width, height } = useScreenSize()

  if (top.length === 0) {
    return (
      <section className="relative mx-auto flex w-full max-w-4xl flex-1 flex-col items-center justify-center gap-6 px-4 text-center">
        <h2 className="anim-show text-3xl font-bold text-white drop-shadow-lg md:text-4xl lg:text-5xl">
          {subject}
        </h2>
        <p className="rounded-2xl border border-white/15 bg-black/40 px-8 py-5 text-xl font-bold text-white/85 shadow-xl backdrop-blur-md">
          {t("game:noPlayersFinished", "No players finished this game")}
        </p>
      </section>
    )
  }

  return (
    <>
      {apparition >= 4 && (
        <ReactConfetti
          width={width}
          height={height}
          className="h-full w-full"
        />
      )}

      {apparition >= 3 && top.length >= 3 && (
        <div className="pointer-events-none absolute min-h-dvh w-full overflow-hidden">
          <div className="spotlight"></div>
        </div>
      )}
      <section className="relative mx-auto flex w-full max-w-7xl flex-1 flex-col items-center justify-between">
        <h2 className="anim-show text-center text-3xl font-bold text-white drop-shadow-lg md:text-4xl lg:text-5xl">
          {subject}
        </h2>

        <div
          style={{ gridTemplateColumns: `repeat(${top.length}, 1fr)` }}
          className={`grid w-full max-w-200 flex-1 items-end justify-center justify-self-end overflow-x-visible overflow-y-hidden`}
        >
          {top[1] && (
            <div
              className={clsx(
                "z-20 flex h-[50%] w-full translate-y-full flex-col items-center justify-center gap-3 opacity-0 transition-all",
                { "translate-y-0! opacity-100": apparition >= 2 },
              )}
            >
              <div
                className={clsx("flex flex-col items-center gap-1", {
                  "anim-balanced": apparition >= 4,
                })}
              >
                <AvatarCharacter
                  avatar={top[1].avatar}
                  accessory={top[1].accessory}
                  size={74}
                  pose={apparition >= 4 ? "celebrate" : "idle"}
                />
                <p className="overflow-visible text-center text-2xl font-bold whitespace-nowrap text-white drop-shadow-lg md:text-4xl">
                  {top[1].username}
                </p>
              </div>
              <div className="bg-primary flex h-full w-full flex-col items-center gap-4 rounded-t-xl pt-6 text-center shadow-2xl">
                <Medal rank={2} />
                <p className="text-3xl font-bold text-white drop-shadow-sm md:text-4xl">
                  {top[1].points}
                </p>
              </div>
            </div>
          )}

          {top[0] && (
            <div
              className={clsx(
                "z-30 flex h-[60%] w-full translate-y-full flex-col items-center gap-3 opacity-0 transition-all",
                {
                  "translate-y-0! opacity-100": apparition >= 3,
                },
                {
                  "md:min-w-64": top.length < 2,
                },
              )}
            >
              <div
                className={clsx("flex flex-col items-center gap-1 opacity-0", {
                  "anim-balanced opacity-100": apparition >= 4,
                })}
              >
                <AvatarCharacter
                  avatar={top[0].avatar}
                  accessory={top[0].accessory}
                  size={88}
                  pose={apparition >= 4 ? "celebrate" : "idle"}
                />
                <p className="overflow-visible text-center text-2xl font-bold whitespace-nowrap text-white drop-shadow-lg md:text-4xl">
                  {top[0].username}
                </p>
              </div>
              <div className="bg-primary flex h-full w-full flex-col items-center gap-4 rounded-t-xl pt-6 text-center shadow-2xl">
                <Medal rank={1} />
                <p className="text-3xl font-bold text-white drop-shadow-sm md:text-4xl">
                  {top[0].points}
                </p>
              </div>
            </div>
          )}

          {top[2] && (
            <div
              className={clsx(
                "z-10 flex h-[40%] w-full translate-y-full flex-col items-center gap-3 opacity-0 transition-all",
                {
                  "translate-y-0! opacity-100": apparition >= 1,
                },
              )}
            >
              <div
                className={clsx("flex flex-col items-center gap-1", {
                  "anim-balanced": apparition >= 4,
                })}
              >
                <AvatarCharacter
                  avatar={top[2].avatar}
                  accessory={top[2].accessory}
                  size={68}
                  pose={apparition >= 4 ? "celebrate" : "idle"}
                />
                <p className="overflow-visible text-center text-2xl font-bold whitespace-nowrap text-white drop-shadow-lg md:text-4xl">
                  {top[2].username}
                </p>
              </div>
              <div className="bg-primary flex h-full w-full flex-col items-center gap-4 rounded-t-xl pt-6 text-center shadow-2xl">
                <Medal rank={3} />

                <p className="text-3xl font-bold text-white drop-shadow-sm md:text-4xl">
                  {top[2].points}
                </p>
              </div>
            </div>
          )}
        </div>
      </section>
    </>
  )
}

const TeamPodium = ({
  subject,
  teamTop,
  onContinueToAwards,
}: {
  subject: string
  teamTop: TeamStanding[]
  onContinueToAwards?: () => void
}) => {
  const { t } = useTranslation()
  const podiumTeams = teamTop.slice(0, 3)
  const apparition = usePodiumAnimation(podiumTeams.length)
  const { width, height } = useScreenSize()

  useEffect(() => {
    if (!onContinueToAwards || apparition < 4) {
      return undefined
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.code === "Space" || event.code === "ArrowRight") {
        event.preventDefault()
        onContinueToAwards()
      }
    }

    window.addEventListener("keydown", handleKeyDown)

    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [onContinueToAwards, apparition])

  const slots: Array<{
    team: TeamStanding
    rank: 1 | 2 | 3
    heightClass: string
    revealAt: number
    zClass: string
  }> = [
    ...(podiumTeams[1]
      ? [
          {
            team: podiumTeams[1],
            rank: 2 as const,
            heightClass: "h-[50%]",
            revealAt: 2,
            zClass: "z-20",
          },
        ]
      : []),
    ...(podiumTeams[0]
      ? [
          {
            team: podiumTeams[0],
            rank: 1 as const,
            heightClass: "h-[60%]",
            revealAt: 3,
            zClass: "z-30",
          },
        ]
      : []),
    ...(podiumTeams[2]
      ? [
          {
            team: podiumTeams[2],
            rank: 3 as const,
            heightClass: "h-[40%]",
            revealAt: 1,
            zClass: "z-10",
          },
        ]
      : []),
  ]

  return (
    <>
      {apparition >= 4 && (
        <ReactConfetti
          width={width}
          height={height}
          className="h-full w-full"
        />
      )}

      {apparition >= 3 && podiumTeams.length >= 3 && (
        <div className="pointer-events-none absolute min-h-dvh w-full overflow-hidden">
          <div className="spotlight"></div>
        </div>
      )}

      <section className="relative mx-auto flex w-full max-w-7xl flex-1 flex-col items-center justify-between px-4">
        <div className="flex flex-col items-center gap-2 text-center">
          <h2 className="anim-show text-3xl font-bold text-white drop-shadow-lg md:text-4xl lg:text-5xl">
            {subject}
          </h2>
          {teamTop[3] && (
            <div className="flex items-center gap-2 rounded-full border border-white/20 bg-black/45 px-4 py-1 text-sm font-bold text-white backdrop-blur-md">
              <span
                className={clsx(
                  "size-2.5 rounded-full",
                  TEAM_PRESETS[teamTop[3].teamId].dotClass,
                )}
              />
              <span>
                #4{" "}
                {t(
                  TEAM_PRESETS[teamTop[3].teamId].labelKey,
                  TEAM_PRESETS[teamTop[3].teamId].defaultLabel,
                )}
              </span>
              <span className="tabular-nums">{teamTop[3].points} pts</span>
            </div>
          )}
        </div>

        <div
          style={{ gridTemplateColumns: `repeat(${slots.length}, 1fr)` }}
          className="grid w-full max-w-220 flex-1 items-end justify-center gap-2 overflow-x-visible overflow-y-hidden"
        >
          {slots.map(({ team, rank, heightClass, revealAt, zClass }) => {
            const preset = TEAM_PRESETS[team.teamId]
            const isVisible = apparition >= revealAt
            const isCelebrating = apparition >= 4

            return (
              <div
                key={team.teamId}
                className={clsx(
                  "flex w-full translate-y-full flex-col items-center gap-3 opacity-0 transition-all",
                  heightClass,
                  zClass,
                  isVisible && "translate-y-0! opacity-100",
                )}
              >
                <div
                  className={clsx(
                    "flex flex-col items-center gap-1.5",
                    rank === 1 && "opacity-0",
                    isCelebrating && "anim-balanced opacity-100",
                  )}
                >
                  <div className="flex -space-x-3">
                    {team.members.slice(0, 4).map((member) => (
                      <AvatarCharacter
                        key={member.id}
                        avatar={member.avatar}
                        accessory={member.accessory}
                        size={rank === 1 ? 66 : 54}
                        pose={isCelebrating ? "celebrate" : "idle"}
                      />
                    ))}
                  </div>
                  <p className="overflow-visible text-center text-2xl font-black whitespace-nowrap text-white drop-shadow-lg md:text-4xl">
                    {t(preset.labelKey, preset.defaultLabel)}
                  </p>
                </div>

                <div
                  style={{ backgroundColor: preset.colorHex }}
                  className="flex h-full w-full flex-col items-center gap-3 rounded-t-2xl border-x-2 border-t-2 border-white/40 pt-6 text-center shadow-2xl"
                >
                  <Medal rank={rank} />
                  <p className="text-3xl font-black text-white tabular-nums drop-shadow-sm md:text-4xl">
                    {team.points}
                  </p>
                </div>
              </div>
            )
          })}
        </div>

        {onContinueToAwards && (
          <div className="absolute right-4 bottom-6 z-40">
            <button
              type="button"
              onClick={onContinueToAwards}
              className="flex cursor-pointer items-center gap-2 rounded-2xl border-2 border-amber-300/70 bg-slate-950/85 px-5 py-3 text-base font-black text-amber-100 shadow-2xl backdrop-blur-md transition-all hover:bg-amber-500 hover:text-slate-950 active:scale-95"
            >
              <span>
                {t(
                  "game:teams.continueToAwards",
                  "Continue to Award Ceremony",
                )}
              </span>
              <ArrowRight className="size-5 shrink-0" />
            </button>
          </div>
        )}
      </section>
    </>
  )
}

const RaceMedal = ({ rank }: { rank: number }) => {
  const color = medalColor[rank - 1] ?? medalColor[2]

  return (
    <div
      className={clsx(
        "relative flex aspect-square size-11 shrink-0 items-center justify-center overflow-hidden rounded-full border-4 text-xl font-extrabold text-white drop-shadow-sm md:size-12 md:text-2xl",
        color.background,
        color.border,
      )}
    >
      <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-full">
        <div className="absolute top-[30%] left-1/2 h-3 w-[160%] -translate-x-1/2 -rotate-40 bg-white/25" />
        <div className="absolute top-[70%] left-1/2 h-1.5 w-[160%] -translate-x-1/2 -rotate-40 bg-white/25" />
      </div>
      <p
        className="relative z-10"
        style={{ textShadow: "1.5px 1.5px rgba(0,0,0, 0.25)" }}
      >
        {rank}
      </p>
    </div>
  )
}

const formatRaceTime = (ms: number | null): string => {
  if (ms === null || !Number.isFinite(ms) || ms < 0) {
    return "—"
  }

  const totalTenths = Math.round(ms / 100)
  const tenths = totalTenths % 10
  const totalSeconds = Math.floor(totalTenths / 10)
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60

  if (minutes > 0) {
    return `${minutes}:${String(seconds).padStart(2, "0")}.${tenths}`
  }

  return `${seconds}.${tenths}s`
}

const RacePodium = ({
  subject,
  raceSummary,
  raceCanStartNext,
}: {
  subject: string
  raceSummary: RaceRoundSummary
  raceCanStartNext: boolean
}) => {
  const { t } = useTranslation()
  const { socket } = useSocket()
  const gameId = useManagerStore((state) => state.gameId)
  const { width, height } = useScreenSize()
  const [startingRound, setStartingRound] = useState<number | null>(null)
  const isStartingNext = startingRound === raceSummary.raceRound

  const podiumPlayers = raceSummary.standings.slice(0, 3)
  const apparition = usePodiumAnimation(podiumPlayers.length)

  useEvent(EVENTS.GAME.ERROR_MESSAGE, () => {
    setStartingRound(null)
  })

  const handleNextRace = () => {
    if (!gameId || isStartingNext) {
      return
    }

    setStartingRound(raceSummary.raceRound)
    socket.emit(EVENTS.RACE.NEXT_RACE, { gameId })
  }

  const handleBackToLobby = () => {
    if (!gameId) {
      return
    }

    socket.emit(EVENTS.MANAGER.PLAY_AGAIN, { gameId })
  }

  const slots: Array<{
    player: RaceRoundSummary["standings"][number]
    rank: 1 | 2 | 3
    barHeightClass: string
    revealAt: number
    zClass: string
    avatarSize: number
  }> = [
    ...(podiumPlayers[1]
      ? [
          {
            player: podiumPlayers[1],
            rank: 2 as const,
            barHeightClass: "h-28 md:h-32",
            revealAt: 2,
            zClass: "z-20",
            avatarSize: 56,
          },
        ]
      : []),
    ...(podiumPlayers[0]
      ? [
          {
            player: podiumPlayers[0],
            rank: 1 as const,
            barHeightClass: "h-36 md:h-40",
            revealAt: 3,
            zClass: "z-30",
            avatarSize: 68,
          },
        ]
      : []),
    ...(podiumPlayers[2]
      ? [
          {
            player: podiumPlayers[2],
            rank: 3 as const,
            barHeightClass: "h-24 md:h-28",
            revealAt: 1,
            zClass: "z-10",
            avatarSize: 50,
          },
        ]
      : []),
  ]

  return (
    <>
      {apparition >= 4 && podiumPlayers.length > 0 && (
        <ReactConfetti
          width={width}
          height={height}
          className="h-full w-full"
        />
      )}

      {apparition >= 3 && podiumPlayers.length >= 3 && (
        <div className="pointer-events-none absolute min-h-dvh w-full overflow-hidden">
          <div className="spotlight"></div>
        </div>
      )}

      <section className="relative mx-auto flex w-full max-w-5xl flex-1 flex-col items-center gap-4 px-4 pt-2 pb-6">
        {/* Title & Metadata */}
        <div className="flex flex-col items-center gap-1.5 text-center">
          <div className="flex flex-wrap items-center justify-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-300/60 bg-amber-400/20 px-3 py-0.5 text-xs font-black tracking-wider text-amber-200 uppercase backdrop-blur-md">
              <Flag className="size-3.5 shrink-0" />
              <span>
                {t("game:race.roundBadge", { round: raceSummary.raceRound })}
              </span>
            </span>

            <span className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-black/40 px-3 py-0.5 text-xs font-bold tracking-wider text-white/90 uppercase backdrop-blur-md">
              {raceSummary.penaltyMode === "reset" ? (
                <>
                  <RotateCcw className="size-3 shrink-0 text-rose-300" />
                  <span>{t("game:race.classicMode")}</span>
                </>
              ) : (
                <>
                  <Zap className="size-3 shrink-0 text-emerald-300" />
                  <span>{t("game:race.fastMode")}</span>
                </>
              )}
            </span>

            {raceSummary.direction === "reversed" && (
              <span className="inline-flex items-center gap-1 rounded-full border border-sky-300/40 bg-sky-500/20 px-3 py-0.5 text-xs font-bold tracking-wider text-sky-100 uppercase backdrop-blur-md">
                <ArrowLeftRight className="size-3 shrink-0" />
                <span>{t("game:race.directionReversed")}</span>
              </span>
            )}
          </div>

          <h2 className="anim-show text-3xl font-black text-white drop-shadow-lg md:text-4xl">
            {t("game:race.podiumTitle", { round: raceSummary.raceRound })}
          </h2>
          <p className="text-base font-bold text-white/80 drop-shadow md:text-lg">
            {subject}
          </p>
        </div>

        {/* Podium Stage */}
        {podiumPlayers.length > 0 ? (
          <div
            style={{ gridTemplateColumns: `repeat(${slots.length}, 1fr)` }}
            className="grid w-full max-w-2xl items-end justify-center gap-3 overflow-visible pt-2"
          >
            {slots.map(
              ({
                player,
                rank,
                barHeightClass,
                revealAt,
                zClass,
                avatarSize,
              }) => {
                const isVisible = apparition >= revealAt
                const isCelebrating = apparition >= 4
                const isFinished = player.finishRank !== null

                return (
                  <div
                    key={player.clientId}
                    className={clsx(
                      "flex w-full translate-y-8 flex-col items-center justify-end gap-2 opacity-0 transition-all duration-500",
                      zClass,
                      isVisible && "translate-y-0! opacity-100",
                    )}
                  >
                    <div
                      className={clsx(
                        "flex flex-col items-center gap-1",
                        rank === 1 && "opacity-0",
                        isCelebrating && "anim-balanced opacity-100",
                      )}
                    >
                      <AvatarCharacter
                        avatar={player.avatar}
                        accessory={player.accessory}
                        size={avatarSize}
                        pose={isCelebrating ? "celebrate" : "idle"}
                      />
                      <p className="max-w-44 truncate text-center text-lg font-black text-white drop-shadow-lg md:text-2xl">
                        {player.username}
                      </p>
                    </div>
                    <div
                      className={clsx(
                        "bg-primary flex w-full flex-col items-center justify-center gap-1 rounded-t-2xl border-x-2 border-t-2 border-white/30 px-2 py-2 text-center shadow-2xl",
                        barHeightClass,
                      )}
                    >
                      <RaceMedal rank={rank} />
                      <p className="text-base font-black text-slate-950 tabular-nums md:text-lg">
                        {isFinished
                          ? formatRaceTime(player.finishTimeMs)
                          : `${player.progress} / ${player.goal || raceSummary.goal}`}
                      </p>
                    </div>
                  </div>
                )
              },
            )}
          </div>
        ) : (
          <p className="rounded-2xl border border-white/15 bg-black/40 px-8 py-5 text-xl font-bold text-white/85 shadow-xl backdrop-blur-md">
            {t("game:noPlayersFinished", "No players finished this game")}
          </p>
        )}

        {/* Race Standings Table */}
        {raceSummary.standings.length > 0 && (
          <div className="w-full overflow-hidden rounded-2xl border border-white/15 bg-black/50 shadow-2xl backdrop-blur-xl">
            <div className="max-h-56 overflow-y-auto md:max-h-64">
              <table className="w-full text-left text-sm text-white">
                <thead className="sticky top-0 z-10 border-b border-white/10 bg-slate-950/90 text-[11px] font-black tracking-wider text-white/65 uppercase">
                  <tr>
                    <th className="w-16 px-4 py-2.5 text-center">#</th>
                    <th className="px-4 py-2.5">
                      {t("game:hud.answers", "Players")}
                    </th>
                    <th className="px-4 py-2.5 text-center">
                      {t("game:studentProgressTitle", "Student Progress")}
                    </th>
                    <th className="px-4 py-2.5 text-right">
                      {t("game:race.finishTime")}
                    </th>
                    <th className="px-4 py-2.5 text-right">
                      {t("game:race.bestStreak")}
                    </th>
                    <th className="px-4 py-2.5 text-right">
                      {t("game:race.resets")}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {raceSummary.standings.map((player, index) => {
                    const rank = player.finishRank ?? index + 1
                    const isFinished = player.finishRank !== null

                    return (
                      <tr
                        key={player.clientId}
                        className={clsx(
                          "transition-colors hover:bg-white/5",
                          !player.connected && "opacity-60",
                        )}
                      >
                        <td className="px-4 py-2 text-center font-black tabular-nums">
                          {rank}
                        </td>
                        <td className="px-4 py-2">
                          <div className="flex items-center gap-2.5">
                            <AvatarCharacter
                              avatar={player.avatar}
                              accessory={player.accessory}
                              size={28}
                              pose="idle"
                              animated={false}
                            />
                            <span className="max-w-48 truncate font-bold">
                              {player.username}
                            </span>
                            {!player.connected && (
                              <span className="rounded-full border border-amber-300/40 bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-200 uppercase">
                                {t("game:awayBadge", "Away")}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-2 text-center">
                          {isFinished ? (
                            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300/50 bg-emerald-500/20 px-2.5 py-0.5 text-[11px] font-black text-emerald-100 uppercase">
                              <Flag className="size-3 shrink-0" />
                              <span>{t("game:race.finishedBadge")}</span>
                            </span>
                          ) : (
                            <span className="font-bold text-white/85 tabular-nums">
                              {player.progress} /{" "}
                              {player.goal || raceSummary.goal}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2 text-right font-bold text-amber-200 tabular-nums">
                          {formatRaceTime(player.finishTimeMs)}
                        </td>
                        <td className="px-4 py-2 text-right font-bold text-white/90 tabular-nums">
                          {player.bestStreak}
                        </td>
                        <td className="px-4 py-2 text-right font-bold text-rose-300 tabular-nums">
                          {player.resets}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
          {raceCanStartNext ? (
            <button
              type="button"
              disabled={isStartingNext}
              onClick={handleNextRace}
              className="inline-flex cursor-pointer items-center gap-2 rounded-2xl border-2 border-amber-200/80 bg-amber-400 px-7 py-3 text-lg font-black text-slate-950 shadow-xl transition-all hover:bg-amber-300 active:scale-95 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Play className="size-5 shrink-0 fill-current" />
              <span>{t("game:race.nextRace")}</span>
            </button>
          ) : (
            <p className="rounded-xl border border-amber-300/35 bg-amber-500/20 px-4 py-2.5 text-sm font-bold text-amber-100 backdrop-blur-md">
              {t("game:race.noMoreRacesTimeUp")}
            </p>
          )}

          <button
            type="button"
            onClick={handleBackToLobby}
            className="inline-flex cursor-pointer items-center gap-2 rounded-2xl border border-white/25 bg-white/15 px-6 py-3 text-base font-black text-white shadow-lg backdrop-blur-md transition-all hover:bg-white/25 active:scale-95"
          >
            <Home className="size-5 shrink-0" />
            <span>{t("game:backToLobby")}</span>
          </button>
        </div>
      </section>
    </>
  )
}

const Podium = ({
  data: {
    subject,
    top,
    awards,
    quizStats,
    teamTop,
    raceSummary,
    raceCanStartNext,
  },
}: Props) => {
  const [awardsViewFor, setAwardsViewFor] = useState<TeamStanding[] | null>(
    null,
  )
  const hasAwards = Boolean(awards && awards.length > 0)
  const hasTeams = Boolean(teamTop && teamTop.length > 0)
  const showAwards = awardsViewFor === teamTop

  if (raceSummary) {
    return (
      <RacePodium
        subject={subject}
        raceSummary={raceSummary}
        raceCanStartNext={Boolean(raceCanStartNext)}
      />
    )
  }

  if (hasTeams && teamTop && (!hasAwards || !showAwards)) {
    return (
      <TeamPodium
        subject={subject}
        teamTop={teamTop}
        onContinueToAwards={
          hasAwards ? () => setAwardsViewFor(teamTop) : undefined
        }
      />
    )
  }

  if (awards && awards.length > 0) {
    return (
      <AwardCeremony subject={subject} awards={awards} quizStats={quizStats} />
    )
  }

  return <ClassicPodium subject={subject} top={top} />
}

export default Podium

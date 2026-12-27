import type { TeamStanding } from "@razzia/common/types/game"
import type { ManagerStatusDataMap } from "@razzia/common/types/game/status"
import { TEAM_PRESETS } from "@razzia/common/utils/teams"
import AvatarCharacter from "@razzia/web/components/AvatarCharacter"
import AwardCeremony from "@razzia/web/features/game/components/states/AwardCeremony"
import { useAudioStore } from "@razzia/web/features/game/stores/audio"
import { SFX } from "@razzia/web/features/game/utils/constants"
import useScreenSize from "@razzia/web/hooks/useScreenSize"
import clsx from "clsx"
import { ArrowRight } from "lucide-react"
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

const Podium = ({
  data: { subject, top, awards, quizStats, teamTop },
}: Props) => {
  const [awardsViewFor, setAwardsViewFor] = useState<TeamStanding[] | null>(
    null,
  )
  const hasAwards = Boolean(awards && awards.length > 0)
  const hasTeams = Boolean(teamTop && teamTop.length > 0)
  const showAwards = awardsViewFor === teamTop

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

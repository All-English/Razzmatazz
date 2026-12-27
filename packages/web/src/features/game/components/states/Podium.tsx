import type { ManagerStatusDataMap } from "@razzia/common/types/game/status"
import AvatarCharacter from "@razzia/web/components/AvatarCharacter"
import AwardCeremony from "@razzia/web/features/game/components/states/AwardCeremony"
import { useAudioStore } from "@razzia/web/features/game/stores/audio"
import { SFX } from "@razzia/web/features/game/utils/constants"
import useScreenSize from "@razzia/web/hooks/useScreenSize"
import clsx from "clsx"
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

const Podium = ({ data: { subject, top, awards, quizStats } }: Props) => {
  if (awards && awards.length > 0) {
    return (
      <AwardCeremony subject={subject} awards={awards} quizStats={quizStats} />
    )
  }

  return <ClassicPodium subject={subject} top={top} />
}

export default Podium

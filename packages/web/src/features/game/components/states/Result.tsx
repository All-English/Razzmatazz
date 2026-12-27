import { QUESTION_TYPES } from "@razzia/common/constants"
import type { CommonStatusDataMap } from "@razzia/common/types/game/status"
import { TEAM_PRESETS } from "@razzia/common/utils/teams"
import CircleCheck from "@razzia/web/features/game/components/icons/CircleCheck"
import CircleXmark from "@razzia/web/features/game/components/icons/CircleXmark"
import { useAudioStore } from "@razzia/web/features/game/stores/audio"
import { usePlayerStore } from "@razzia/web/features/game/stores/player"
import { ANSWERS_LABELS, SFX } from "@razzia/web/features/game/utils/constants"
import clsx from "clsx"
import { Check, Flag, RotateCcw, Shield, X } from "lucide-react"
import { useEffect, useMemo, useRef } from "react"
import { useTranslation } from "react-i18next"
import useSound from "use-sound"

interface Props {
  data: CommonStatusDataMap["SHOW_RESULT"]
}

const formatChoiceText = (answers: string[], id: number) => {
  const label = ANSWERS_LABELS[id] ?? String.fromCharCode(65 + id)
  const text = answers.at(id)

  return { label, text }
}

const Result = ({
  data: {
    questionType = QUESTION_TYPES.SENTENCE,
    correct,
    message,
    points,
    myPoints,
    rank,
    aheadOfMe,
    submittedChunks = [],
    correctChunks = [],
    answers = [],
    submittedAnswerIds = [],
    correctAnswerIds = [],
    teamId,
    teamRank,
    teamPoints,
    raceMode,
    raceProgress,
    raceGoal,
    raceReset,
    racePenaltyMode,
  },
}: Props) => {
  const updatePoints = usePlayerStore((state) => state.updatePoints)
  const { t } = useTranslation()

  // Rank === 0 signals practice mode; race mode also suppresses versus rank context
  const isRaceMode = Boolean(raceMode)
  const isPracticeMode = rank === 0 || isRaceMode
  const isChoice =
    questionType === QUESTION_TYPES.SINGLE ||
    questionType === QUESTION_TYPES.MULTI

  const [sfxResults, { duration }] = useSound(SFX.RESULTS_SOUND, {
    volume: 0.2,
    onload: () => {
      useAudioStore.getState().syncHowler()
    },
  })
  const playedKeyRef = useRef<string | null>(null)
  const resultKey = `${questionType}:${correct}:${myPoints}:${points}:${rank}:${message}:${raceProgress ?? ""}:${raceReset ?? ""}`

  const feedbackMessage = useMemo(() => {
    const rawList: unknown = t(
      correct ? "game:correctMessages" : "game:wrongMessages",
      {
        returnObjects: true,
      },
    )

    if (Array.isArray(rawList) && rawList.length > 0) {
      const seed = Math.abs(
        myPoints * 31 + points * 17 + rank * 7 + message.length,
      )
      const picked: unknown = rawList[seed % rawList.length]

      if (typeof picked === "string") {
        return picked
      }
    }

    return t(message)
  }, [correct, message, myPoints, points, rank, t])

  useEffect(() => {
    updatePoints(myPoints)

    if (
      !correct &&
      typeof window !== "undefined" &&
      typeof navigator.vibrate === "function"
    ) {
      navigator.vibrate(200)
    }
  }, [updatePoints, myPoints, correct])

  useEffect(() => {
    if (duration === null || playedKeyRef.current === resultKey) {
      return
    }

    playedKeyRef.current = resultKey
    useAudioStore.getState().syncHowler()
    sfxResults()
  }, [duration, sfxResults, resultKey])

  const sortedSubmitted = [...new Set(submittedAnswerIds)].sort((a, b) => a - b)
  const sortedCorrect = [...new Set(correctAnswerIds)].sort((a, b) => a - b)
  const correctSet = new Set(sortedCorrect)
  const submittedSet = new Set(sortedSubmitted)
  const isMissingOrWrong =
    !correct ||
    sortedSubmitted.length !== sortedCorrect.length ||
    sortedCorrect.some((id) => !submittedSet.has(id))
  const currentRaceProgress = raceProgress ?? 0
  const racePct =
    raceGoal !== undefined && raceGoal > 0
      ? Math.min(100, Math.max(0, (currentRaceProgress / raceGoal) * 100))
      : 0
  const isFastRace = racePenaltyMode === "keep"
  let raceBarClass = "bg-gradient-to-r from-sky-400 to-emerald-400"

  if (correct) {
    raceBarClass = "bg-gradient-to-r from-emerald-400 to-teal-300"
  } else if (raceReset) {
    raceBarClass = "bg-rose-500"
  } else if (!isFastRace) {
    raceBarClass = "bg-gradient-to-r from-amber-400 to-rose-400"
  }

  return (
    <section className="anim-show relative mx-auto flex w-full max-w-7xl flex-1 flex-col items-center justify-center px-4">
      {correct ? (
        <CircleCheck className="aspect-square max-h-60 w-full text-emerald-400" />
      ) : (
        <CircleXmark className="aspect-square max-h-60 w-full text-red-500" />
      )}
      <h2 className="mt-1 text-center text-4xl font-bold text-white drop-shadow-lg">
        {feedbackMessage}
      </h2>

      {isRaceMode && !correct && raceReset === true && (
        <div className="mt-4 inline-flex items-center gap-2 rounded-full border-2 border-rose-300/60 bg-rose-600/90 px-5 py-2 text-lg font-black text-white shadow-xl backdrop-blur-md">
          <RotateCcw className="size-5 shrink-0 stroke-[2.75]" />
          <span>{t("game:race.resetBanner")}</span>
        </div>
      )}

      {isRaceMode && !correct && raceReset === false && (
        <div className="mt-4 inline-flex items-center gap-2 rounded-full border border-sky-300/50 bg-sky-500/25 px-5 py-2 text-base font-black text-sky-100 shadow-lg backdrop-blur-md sm:text-lg">
          <Shield className="size-5 shrink-0 text-sky-200" />
          <span>
            {t("game:race.keptProgressBanner", {
              progress: currentRaceProgress,
              goal: raceGoal ?? 0,
            })}
          </span>
        </div>
      )}

      {isRaceMode && raceGoal !== undefined && (
        <div className="mt-4 flex w-full max-w-sm flex-col items-center gap-2 rounded-2xl border border-white/15 bg-black/45 px-4 py-3 shadow-lg backdrop-blur-md">
          <span className="inline-flex items-center gap-1.5 text-sm font-black text-white tabular-nums">
            <Flag className="size-4 shrink-0 text-amber-300" />
            <span>
              {t("game:race.progressBanner", {
                progress: currentRaceProgress,
                goal: raceGoal,
              })}
            </span>
          </span>
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/15">
            <div
              className={clsx(
                "h-full rounded-full transition-all duration-300",
                raceBarClass,
              )}
              style={{ width: `${racePct}%` }}
            />
          </div>
        </div>
      )}

      {/* Sentence Builder Feedback */}
      {!isChoice && correct && submittedChunks.length > 0 && (
        <div className="mt-8 mb-4 flex max-w-3xl flex-wrap justify-center gap-2 px-4">
          {submittedChunks.map((chunk, i) => (
            <div
              key={i}
              className="rounded-xl border-b-4 border-black/20 bg-emerald-500 px-5 py-3 text-xl font-bold text-white shadow-xl transition-all"
            >
              {chunk}
            </div>
          ))}
        </div>
      )}

      {!isChoice &&
        !correct &&
        (submittedChunks.length > 0 || correctChunks.length > 0) && (
          <div className="mt-6 mb-4 flex w-full max-w-2xl flex-col gap-4 rounded-2xl border border-white/15 bg-black/35 p-4 shadow-xl backdrop-blur-md sm:p-5">
            {submittedChunks.length > 0 && (
              <div className="flex flex-col gap-2">
                <span className="text-xs font-black tracking-widest text-white/60 uppercase">
                  {t("game:yourAnswer", "Your answer")}
                </span>
                <div className="flex flex-wrap gap-2">
                  {submittedChunks.map((chunk, i) => {
                    const isWrong = chunk !== correctChunks[i]

                    return (
                      <div
                        key={i}
                        className={clsx(
                          "rounded-xl border-b-4 border-black/20 px-3.5 py-2 text-base font-bold text-white shadow-lg transition-all sm:text-lg",
                          isWrong ? "bg-rose-500" : "bg-emerald-500",
                        )}
                      >
                        {chunk}
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            {correctChunks.length > 0 && (
              <div
                className={clsx(
                  "flex flex-col gap-2",
                  submittedChunks.length > 0 && "border-t border-white/10 pt-3",
                )}
              >
                <span className="text-xs font-black tracking-widest text-emerald-300/90 uppercase">
                  {t("game:correctAnswer", "Correct answer")}
                </span>
                <div className="flex flex-wrap gap-2">
                  <div className="inline-flex max-w-full items-center gap-2 rounded-xl border-b-4 border-black/20 bg-emerald-500/90 px-3.5 py-2 text-base font-bold text-white shadow-lg ring-2 ring-emerald-300/70 sm:text-lg">
                    <span className="min-w-0 break-words">
                      {correctChunks.join(" ")}
                    </span>
                    <Check className="size-4 shrink-0 stroke-[3.5]" />
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

      {/* Choice Question Feedback */}
      {isChoice && (sortedSubmitted.length > 0 || sortedCorrect.length > 0) && (
        <div className="mt-6 mb-4 flex w-full max-w-2xl flex-col gap-4 rounded-2xl border border-white/15 bg-black/35 p-4 shadow-xl backdrop-blur-md sm:p-5">
          {sortedSubmitted.length > 0 && (
            <div className="flex flex-col gap-2">
              <span className="text-xs font-black tracking-widest text-white/60 uppercase">
                {t("game:yourAnswer", "Your answer")}
              </span>
              <div className="flex flex-wrap gap-2">
                {sortedSubmitted.map((id) => {
                  const isRight = correctSet.has(id)
                  const { label, text } = formatChoiceText(answers, id)

                  return (
                    <div
                      key={id}
                      className={clsx(
                        "inline-flex max-w-full items-center gap-2 rounded-xl border-b-4 border-black/20 px-3.5 py-2 text-base font-bold text-white shadow-lg sm:text-lg",
                        isRight ? "bg-emerald-500" : "bg-rose-500",
                      )}
                    >
                      <span className="flex size-6 shrink-0 items-center justify-center rounded bg-black/25 text-xs font-black">
                        {label}
                      </span>
                      {text !== undefined && (
                        <span className="min-w-0 break-words">{text}</span>
                      )}
                      {isRight ? (
                        <Check className="size-4 shrink-0 stroke-[3.5]" />
                      ) : (
                        <X className="size-4 shrink-0 stroke-[3.5]" />
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {isMissingOrWrong && sortedCorrect.length > 0 && (
            <div
              className={clsx(
                "flex flex-col gap-2",
                sortedSubmitted.length > 0 && "border-t border-white/10 pt-3",
              )}
            >
              <span className="text-xs font-black tracking-widest text-emerald-300/90 uppercase">
                {t("game:correctAnswer", "Correct answer")}
              </span>
              <div className="flex flex-wrap gap-2">
                {sortedCorrect.map((id) => {
                  const { label, text } = formatChoiceText(answers, id)

                  return (
                    <div
                      key={id}
                      className="inline-flex max-w-full items-center gap-2 rounded-xl border-b-4 border-black/20 bg-emerald-500/90 px-3.5 py-2 text-base font-bold text-white shadow-lg ring-2 ring-emerald-300/70 sm:text-lg"
                    >
                      <span className="flex size-6 shrink-0 items-center justify-center rounded bg-black/25 text-xs font-black">
                        {label}
                      </span>
                      {text !== undefined && (
                        <span className="min-w-0 break-words">{text}</span>
                      )}
                      <Check className="size-4 shrink-0 stroke-[3.5]" />
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {!isPracticeMode && (
        <p className="mt-1 text-center text-xl font-bold text-white drop-shadow-lg">
          {aheadOfMe
            ? t("game:resultRankBehind", {
                defaultValue: "You finished {{rank}}, behind {{player}}",
                rank: t("game:rank", { count: rank, ordinal: true }),
                player: aheadOfMe,
              })
            : t("game:resultRank", {
                defaultValue: "You finished {{rank}}",
                rank: t("game:rank", { count: rank, ordinal: true }),
              })}
        </p>
      )}
      {!isPracticeMode &&
        teamId &&
        teamRank !== undefined &&
        teamPoints !== undefined && (
          <div
            className={clsx(
              "mt-2 inline-flex items-center gap-2 rounded-full border px-4 py-1 text-sm font-black shadow-lg backdrop-blur-md",
              TEAM_PRESETS[teamId].bgClass,
              TEAM_PRESETS[teamId].borderClass,
              "text-white",
            )}
          >
            <span
              className={clsx(
                "size-2.5 rounded-full",
                TEAM_PRESETS[teamId].dotClass,
              )}
            />
            <span>
              {t("game:teams.teamRankSummary", {
                defaultValue: "{{team}} · {{rank}} · {{points}} pts",
                team: t(
                  TEAM_PRESETS[teamId].labelKey,
                  TEAM_PRESETS[teamId].defaultLabel,
                ),
                rank: t("game:rank", { count: teamRank, ordinal: true }),
                points: teamPoints,
              })}
            </span>
          </div>
        )}
      {correct && points > 0 && (
        <span className="mt-2 animate-bounce rounded-lg bg-black/40 px-4 py-2 text-2xl font-bold text-white drop-shadow-lg">
          +{points}
        </span>
      )}
    </section>
  )
}

export default Result

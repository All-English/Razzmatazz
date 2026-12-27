import type { CommonStatusDataMap } from "@razzia/common/types/game/status"
import { TEAM_PRESETS } from "@razzia/common/utils/teams"
import { usePlayerStore } from "@razzia/web/features/game/stores/player"
import { useTranslation } from "react-i18next"
import AwardBadgeIcon from "@razzia/web/components/AwardBadgeIcon"
import AvatarCharacter from "@razzia/web/components/AvatarCharacter"
import Button from "@razzia/web/components/Button"
import {
  useEvent,
  useSocket,
} from "@razzia/web/features/game/contexts/socket-context"
import { EVENTS } from "@razzia/common/constants"
import { useEffect, useMemo, useRef, useState } from "react"
import {
  Award,
  CheckCircle2,
  Clock,
  Flag,
  Flame,
  RotateCcw,
  Star,
  Trophy,
  Zap,
} from "lucide-react"
import clsx from "clsx"

interface Props {
  data: CommonStatusDataMap["FINISHED"]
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

interface RacePodiumRow {
  username: string
  avatar?: string
  accessory?: string
  finishRank: number | null
  finishTimeMs: number | null
  progress: number
  goal: number
}

const PODIUM_BADGE_STYLES = [
  "border-amber-300/60 text-amber-200",
  "border-slate-200/55 text-slate-100",
  "border-orange-300/60 text-orange-200",
]

const PlayerFinished = ({
  data: {
    rank,
    subject,
    top,
    practiceTime,
    practiceSessionEnded,
    quizStats,
    awards,
    teamId,
    teamRank,
    teamPoints,
    raceSummary,
    raceCanStartNext,
    raceFinishRank,
    raceProgress,
    raceGoal,
  },
}: Props) => {
  const { socket, clientId } = useSocket()
  const {
    player,
    gameId,
    bestPracticeTime,
    setBestPracticeTime,
    bestPracticeScore,
    setBestPracticeScore,
    practiceHistory,
    addPracticeRun,
  } = usePlayerStore()
  const { t } = useTranslation()
  const currentRound = player?.practiceRound ?? 1
  const [restartState, setRestartState] = useState<{
    round: number
    restarting: boolean
  }>({ round: currentRound, restarting: false })
  const isRestarting =
    restartState.round === currentRound ? restartState.restarting : false

  useEvent(EVENTS.GAME.ERROR_MESSAGE, () => {
    setRestartState({ round: currentRound, restarting: false })
  })

  const playerUsername = player?.username
  const playerPoints = player?.points ?? 0

  const myQuizStat = useMemo(() => {
    if (!quizStats || quizStats.length === 0) {
      return null
    }

    const byClient = quizStats.find((s) => s.clientId === clientId)

    if (byClient) {
      return byClient
    }

    if (playerUsername) {
      return quizStats.find((s) => s.username === playerUsername) ?? null
    }

    return null
  }, [quizStats, clientId, playerUsername])

  const myAwards = useMemo(() => {
    if (!awards || awards.length === 0) {
      return []
    }

    return awards.filter((award) =>
      award.winners.some(
        (winner) =>
          winner.clientId === clientId ||
          (playerUsername ? winner.username === playerUsername : false),
      ),
    )
  }, [awards, clientId, playerUsername])

  const myAccuracyPct = useMemo(() => {
    if (!myQuizStat) {
      return 0
    }

    const total = myQuizStat.correctCount + myQuizStat.wrongCount

    return total > 0 ? Math.round((myQuizStat.correctCount / total) * 100) : 0
  }, [myQuizStat])

  // Check race summary before rank === 0 so Race never enters the Practice history view
  const isRaceFinished = Boolean(raceSummary)
  const isPracticeMode = !isRaceFinished && rank === 0

  const myRaceStanding = useMemo(() => {
    if (!raceSummary) {
      return null
    }

    const byClient = raceSummary.standings.find((s) => s.clientId === clientId)

    if (byClient) {
      return byClient
    }

    if (playerUsername) {
      return (
        raceSummary.standings.find((s) => s.username === playerUsername) ?? null
      )
    }

    return null
  }, [raceSummary, clientId, playerUsername])

  const raceTopThree = useMemo<RacePodiumRow[]>(() => {
    if (!raceSummary) {
      return []
    }

    if (raceSummary.standings.length > 0) {
      return [...raceSummary.standings]
        .sort((a, b) => {
          const rankA = a.finishRank ?? Number.POSITIVE_INFINITY
          const rankB = b.finishRank ?? Number.POSITIVE_INFINITY

          if (rankA !== rankB) {
            return rankA - rankB
          }

          if (b.progress !== a.progress) {
            return b.progress - a.progress
          }

          if (b.bestStreak !== a.bestStreak) {
            return b.bestStreak - a.bestStreak
          }

          return a.username.localeCompare(b.username)
        })
        .slice(0, 3)
        .map((entry) => ({
          username: entry.username,
          avatar: entry.avatar,
          accessory: entry.accessory,
          finishRank: entry.finishRank,
          finishTimeMs: entry.finishTimeMs,
          progress: entry.progress,
          goal: entry.goal,
        }))
    }

    return top.slice(0, 3).map((entry, idx) => ({
      username: entry.username,
      avatar: entry.avatar,
      accessory: entry.accessory,
      finishRank: idx + 1,
      finishTimeMs: null,
      progress: raceSummary.goal,
      goal: raceSummary.goal,
    }))
  }, [raceSummary, top])

  const loggedRoundRef = useRef<number | null>(null)

  useEffect(() => {
    if (
      !isPracticeMode ||
      typeof practiceTime !== "number" ||
      loggedRoundRef.current === currentRound
    ) {
      return
    }

    loggedRoundRef.current = currentRound

    // Update best time
    if (bestPracticeTime === null || practiceTime < bestPracticeTime) {
      setBestPracticeTime(practiceTime)
    }

    // Update best score
    if (bestPracticeScore === null || playerPoints > bestPracticeScore) {
      setBestPracticeScore(playerPoints)
    }

    // Record history if this round hasn't been added yet
    const alreadyAdded = practiceHistory.some((h) => h.round === currentRound)

    if (!alreadyAdded) {
      addPracticeRun({
        round: currentRound,
        score: playerPoints,
        time: practiceTime,
      })
    }
  }, [
    isPracticeMode,
    practiceTime,
    bestPracticeTime,
    setBestPracticeTime,
    bestPracticeScore,
    setBestPracticeScore,
    playerPoints,
    currentRound,
    practiceHistory,
    addPracticeRun,
  ])

  const handleRestart = () => {
    if (!gameId || isRestarting) {
      return
    }

    setRestartState({ round: currentRound, restarting: true })
    socket.emit(EVENTS.PLAYER.PRACTICE_RESTART, { gameId })
  }

  const formatTime = (totalSeconds: number) => {
    const minutes = Math.floor(totalSeconds / 60)
    const seconds = totalSeconds % 60

    if (minutes > 0) {
      return `${minutes}m ${seconds}s`
    }

    return `${seconds}s`
  }

  // Find the personal best run from history (highest score, break ties with lowest time)
  const personalBestRun = practiceHistory.reduce<{
    round: number
    score: number
    time: number
  } | null>((best, current) => {
    if (!best) {
      return current
    }

    if (current.score > best.score) {
      return current
    }

    if (current.score === best.score && current.time < best.time) {
      return current
    }

    return best
  }, null)

  const myRaceRank = myRaceStanding?.finishRank ?? raceFinishRank ?? rank
  const myRaceDidFinish =
    (myRaceStanding?.finishRank !== null &&
      myRaceStanding?.finishRank !== undefined) ||
    (raceFinishRank !== null && raceFinishRank !== undefined)
  const myRaceProgress = myRaceStanding?.progress ?? raceProgress ?? 0
  const myRaceGoal = myRaceStanding?.goal ?? raceGoal ?? raceSummary?.goal ?? 0
  const myRaceFinishTimeMs = myRaceStanding?.finishTimeMs ?? null
  const isFastRaceSummary = raceSummary?.penaltyMode === "keep"

  let mainContent = (
    <div className="flex flex-col items-center gap-3">
      {teamId && teamRank !== undefined && teamPoints !== undefined && (
        <div
          className={clsx(
            "flex items-center gap-2.5 rounded-2xl border-2 px-5 py-2 text-lg font-black text-white shadow-xl backdrop-blur-md",
            TEAM_PRESETS[teamId].bgClass,
            TEAM_PRESETS[teamId].borderClass,
          )}
        >
          <span
            className={clsx(
              "size-3 rounded-full",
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
      <p className="text-center text-5xl font-black text-white drop-shadow-lg sm:text-6xl">
        {typeof rank === "number"
          ? t("game:rank", { count: rank, ordinal: true })
          : "—"}
      </p>
      <p className="rounded-2xl border border-white/20 bg-black/45 px-7 py-2.5 text-3xl font-black text-amber-200 tabular-nums">
        {player?.points ?? 0} pts
      </p>
    </div>
  )

  if (raceSummary) {
    mainContent = (
      <div className="flex w-full max-w-2xl flex-col items-center gap-4">
        <div className="flex flex-wrap items-center justify-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-4 py-1 text-xs font-black tracking-widest text-white uppercase shadow-md backdrop-blur-md">
            <Flag className="size-3.5 shrink-0 text-amber-300" />
            <span>
              {t("game:race.podiumTitle", { round: raceSummary.raceRound })}
            </span>
          </span>
          <span
            className={clsx(
              "inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-black tracking-wide uppercase backdrop-blur-md",
              isFastRaceSummary
                ? "border-sky-300/40 bg-sky-500/20 text-sky-200"
                : "border-rose-300/40 bg-rose-500/20 text-rose-200",
            )}
          >
            {isFastRaceSummary ? (
              <Zap className="size-3.5 shrink-0" />
            ) : (
              <RotateCcw className="size-3.5 shrink-0" />
            )}
            <span>
              {isFastRaceSummary
                ? t("game:race.fastMode")
                : t("game:race.classicMode")}
            </span>
          </span>
        </div>

        <div className="flex w-full flex-col gap-4 rounded-3xl border border-white/15 bg-black/50 p-5 text-white shadow-2xl backdrop-blur-xl">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div
                className={clsx(
                  "flex size-14 shrink-0 items-center justify-center rounded-2xl border bg-white/10 text-2xl font-black tabular-nums",
                  typeof myRaceRank === "number" &&
                    myRaceRank >= 1 &&
                    myRaceRank <= 3
                    ? PODIUM_BADGE_STYLES[myRaceRank - 1]
                    : "border-white/20 text-white",
                )}
              >
                {typeof myRaceRank === "number" && myRaceRank > 0
                  ? `#${myRaceRank}`
                  : "—"}
              </div>
              <div className="min-w-0">
                <p className="truncate text-xl font-black text-white">
                  {playerUsername}
                </p>
                <span
                  className={clsx(
                    "mt-1 inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-black uppercase",
                    myRaceDidFinish
                      ? "border-emerald-300/40 bg-emerald-500/20 text-emerald-200"
                      : "border-sky-300/40 bg-sky-500/20 text-sky-200",
                  )}
                >
                  {myRaceDidFinish ? (
                    <Trophy className="size-3 shrink-0" />
                  ) : (
                    <Flag className="size-3 shrink-0" />
                  )}
                  <span>
                    {myRaceDidFinish
                      ? t("game:race.finishedBadge")
                      : t("game:race.racingBadge")}
                  </span>
                </span>
              </div>
            </div>

            {myRaceDidFinish && myRaceFinishTimeMs !== null ? (
              <div className="inline-flex items-center gap-1.5 rounded-2xl border border-amber-300/35 bg-amber-400/15 px-4 py-2 text-lg font-black text-amber-200 tabular-nums">
                <Clock className="size-5 shrink-0" />
                <span>{formatRaceTime(myRaceFinishTimeMs)}</span>
              </div>
            ) : (
              <div className="rounded-2xl border border-white/15 bg-white/10 px-4 py-2 text-right">
                <p className="text-[11px] font-bold tracking-wider text-white/60 uppercase">
                  {t("game:race.yourProgress")}
                </p>
                <p className="text-lg font-black text-white tabular-nums">
                  {t("game:race.progressBanner", {
                    progress: myRaceProgress,
                    goal: myRaceGoal,
                  })}
                </p>
              </div>
            )}
          </div>

          <div className="grid grid-cols-3 gap-2.5 text-center">
            <div className="rounded-2xl border border-white/10 bg-white/5 p-3">
              <Flag className="mx-auto mb-1 size-4 text-sky-300" />
              <p className="text-xl font-black text-white tabular-nums sm:text-2xl">
                {t("game:race.progressBanner", {
                  progress: myRaceProgress,
                  goal: myRaceGoal,
                })}
              </p>
              <p className="mt-0.5 text-[11px] font-bold text-white/65 uppercase">
                {t("game:race.yourProgress")}
              </p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/5 p-3">
              <Flame className="mx-auto mb-1 size-4 text-amber-300" />
              <p className="text-xl font-black text-amber-200 tabular-nums sm:text-2xl">
                {myRaceStanding?.bestStreak ?? 0}
              </p>
              <p className="mt-0.5 text-[11px] font-bold text-white/65 uppercase">
                {t("game:race.bestStreak")}
              </p>
            </div>
            {isFastRaceSummary ? (
              <div className="rounded-2xl border border-white/10 bg-white/5 p-3">
                <Clock className="mx-auto mb-1 size-4 text-emerald-300" />
                <p className="text-xl font-black text-emerald-200 tabular-nums sm:text-2xl">
                  {myRaceFinishTimeMs !== null
                    ? formatRaceTime(myRaceFinishTimeMs)
                    : "—"}
                </p>
                <p className="mt-0.5 text-[11px] font-bold text-white/65 uppercase">
                  {t("game:race.finishTime")}
                </p>
              </div>
            ) : (
              <div className="rounded-2xl border border-white/10 bg-white/5 p-3">
                <RotateCcw className="mx-auto mb-1 size-4 text-rose-300" />
                <p className="text-xl font-black text-rose-200 tabular-nums sm:text-2xl">
                  {myRaceStanding?.resets ?? 0}
                </p>
                <p className="mt-0.5 text-[11px] font-bold text-white/65 uppercase">
                  {t("game:race.resets")}
                </p>
              </div>
            )}
          </div>
        </div>

        {raceTopThree.length > 0 && (
          <div className="grid w-full grid-cols-1 gap-2.5 sm:grid-cols-3">
            {raceTopThree.map((entry, idx) => (
              <div
                key={`${entry.username}-${idx}`}
                className={clsx(
                  "flex items-center gap-3 rounded-2xl border bg-black/50 px-3.5 py-2.5 shadow-lg backdrop-blur-md sm:flex-col sm:py-3.5 sm:text-center",
                  PODIUM_BADGE_STYLES[idx] ?? "border-white/15 text-white",
                )}
              >
                <div className="inline-flex shrink-0 items-center gap-1 text-sm font-black tabular-nums">
                  <Trophy className="size-4 shrink-0" />
                  <span>#{entry.finishRank ?? idx + 1}</span>
                </div>
                <AvatarCharacter
                  avatar={entry.avatar}
                  accessory={entry.accessory}
                  size={42}
                  pose={idx === 0 ? "celebrate" : "idle"}
                />
                <div className="min-w-0 flex-1 sm:w-full">
                  <p className="truncate text-sm font-black text-white">
                    {entry.username}
                  </p>
                  <p className="text-xs font-bold text-white/75 tabular-nums">
                    {entry.finishTimeMs !== null
                      ? formatRaceTime(entry.finishTimeMs)
                      : t("game:race.progressBanner", {
                          progress: entry.progress,
                          goal: entry.goal,
                        })}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    )
  } else if (isPracticeMode) {
    mainContent = (
      <div className="flex w-full max-w-2xl flex-col items-center gap-6">
        <div className="text-center">
          <span className="animate-pulse text-5xl">🎉</span>
          <h1 className="mt-2 text-3xl font-black text-white drop-shadow-lg md:text-4xl">
            {t("game:practiceCompleteHeader")}
          </h1>
          <p className="mt-1.5 text-xl font-bold text-white/90 drop-shadow-md md:text-2xl">
            {t("game:practiceCompleteSub")}
          </p>
        </div>

        {/* History Comparison Table */}
        {practiceHistory.length > 0 && (
          <div className="w-full overflow-x-auto rounded-2xl border border-white/10 bg-black/50 p-3 shadow-2xl backdrop-blur-md sm:p-4">
            {/* Table Headers */}
            <div className="mb-2 grid grid-cols-[minmax(0,1fr)_auto_minmax(3.5rem,auto)_minmax(4.25rem,auto)] items-center gap-2 border-b border-white/10 px-2 pb-2 text-xs font-semibold tracking-wider text-white/40 uppercase sm:gap-3 sm:px-4">
              <span>{t("game:history.round", "Round")}</span>
              <span />
              <span className="text-right">
                {t("game:history.time", "Time")}
              </span>
              <span className="text-right">
                {t("game:history.score", "Score")}
              </span>
            </div>
            <div className="flex max-h-80 flex-col gap-2 overflow-y-auto pr-1">
              {practiceHistory.map((run) => {
                const isBest =
                  personalBestRun && personalBestRun.round === run.round

                return (
                  <div
                    key={run.round}
                    className={clsx(
                      "grid grid-cols-[minmax(0,1fr)_auto_minmax(3.5rem,auto)_minmax(4.25rem,auto)] items-center gap-2 rounded-xl border px-2 py-2.5 text-sm transition-all duration-300 sm:gap-3 sm:px-4 sm:py-3 sm:text-lg",
                      isBest
                        ? "border-amber-400/40 bg-amber-500/10 font-semibold text-amber-200 shadow-lg shadow-amber-500/5"
                        : "border-white/5 bg-white/5 text-white/80 hover:bg-white/10",
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="truncate">
                        {t("game:roundLabel", { round: run.round })}
                      </span>
                    </div>
                    <div className="flex justify-center">
                      {isBest && practiceHistory.length > 1 && (
                        <span className="flex items-center gap-0.5 rounded bg-amber-400 px-1.5 py-0.5 text-[10px] font-black tracking-wider text-black uppercase shadow-sm sm:px-2 sm:text-xs">
                          <Star className="h-3 w-3 fill-black" />{" "}
                          {t("game:personalBestBadge")}
                        </span>
                      )}
                    </div>
                    <span className="text-right whitespace-nowrap tabular-nums">
                      {formatTime(run.time)}
                    </span>
                    <span className="text-right font-mono whitespace-nowrap tabular-nums">
                      {run.score} pts
                    </span>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {/* Action Buttons */}
        {practiceSessionEnded ? (
          <p className="animate-pulse text-base font-semibold text-white/70">
            {t("game:waitingForHost")}
          </p>
        ) : (
          <Button
            disabled={isRestarting}
            onClick={handleRestart}
            className="w-full rounded-xl border-b-4 border-gray-300 bg-white px-10 py-3.5 text-xl font-extrabold text-black shadow-2xl transition-all hover:bg-gray-200 active:translate-y-0.5 active:border-b-0 sm:w-auto"
          >
            {t("game:startRoundN", {
              round: currentRound + 1,
            })}
          </Button>
        )}
      </div>
    )
  }

  return (
    <div className="flex h-full flex-1 flex-col items-center justify-center gap-4 px-4 py-8">
      <p className="text-center text-3xl font-black text-white drop-shadow-lg md:text-5xl">
        {subject}
      </p>

      {mainContent}

      {(Boolean(myQuizStat) || myAwards.length > 0) && (
        <div className="mt-2 flex w-full max-w-4xl flex-col items-center gap-4">
          {myQuizStat && (
            <div className="w-full max-w-lg rounded-2xl border border-white/15 bg-black/50 p-5 text-white shadow-xl backdrop-blur-md">
              <div className="mb-3 flex items-center gap-2 text-sm font-black tracking-widest text-white/75 uppercase">
                <CheckCircle2 className="size-5 text-emerald-400" />
                <span>
                  {t("game:playerFinished.quizAccuracy", "Quiz Accuracy")}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-3 text-center">
                <div className="rounded-xl bg-emerald-500/15 p-3">
                  <p className="text-3xl font-black text-emerald-300 tabular-nums sm:text-4xl">
                    {myQuizStat.correctCount}
                  </p>
                  <p className="mt-0.5 text-xs font-bold text-emerald-100/85 uppercase sm:text-sm">
                    {t("game:awards.right", "Right")}
                  </p>
                </div>
                <div className="rounded-xl bg-rose-500/15 p-3">
                  <p className="text-3xl font-black text-rose-300 tabular-nums sm:text-4xl">
                    {myQuizStat.wrongCount}
                  </p>
                  <p className="mt-0.5 text-xs font-bold text-rose-100/85 uppercase sm:text-sm">
                    {t("game:awards.wrong", "Wrong")}
                  </p>
                </div>
                <div className="rounded-xl bg-amber-500/15 p-3">
                  <p className="text-3xl font-black text-amber-200 tabular-nums sm:text-4xl">
                    {myAccuracyPct}%
                  </p>
                  <p className="mt-0.5 text-xs font-bold text-amber-100/85 uppercase sm:text-sm">
                    {t("game:awards.accuracy", "Accuracy")}
                  </p>
                </div>
              </div>
            </div>
          )}

          {myAwards.length > 0 && (
            <div className="w-full rounded-2xl border border-amber-300/35 bg-amber-500/12 p-5 text-white shadow-xl backdrop-blur-md">
              <div className="mb-3 flex items-center justify-center gap-2 text-sm font-black tracking-widest text-amber-200 uppercase">
                <Award className="size-5" />
                <span>
                  {t("game:playerFinished.yourAwards", "Your Awards")}
                </span>
              </div>
              <div className="flex flex-wrap items-stretch justify-center gap-3">
                {myAwards.map((award) => {
                  const myWin = award.winners.find(
                    (w) =>
                      w.clientId === clientId ||
                      (player?.username
                        ? w.username === player.username
                        : false),
                  )
                  const detail = award.subtitle ?? award.gameName

                  return (
                    <div
                      key={award.id}
                      className="flex max-w-[220px] min-w-[150px] flex-1 basis-[170px] flex-col items-center justify-between gap-2 rounded-2xl border border-amber-200/20 bg-black/35 p-3.5 text-center"
                    >
                      <AwardBadgeIcon
                        icon={award.icon}
                        className="shrink-0 text-4xl leading-none"
                        imgClassName="h-14 w-14 shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="text-base leading-tight font-black text-white sm:text-lg">
                          {award.title}
                        </p>
                        {detail && (
                          <p className="mt-0.5 text-xs font-medium text-white/80">
                            {detail}
                          </p>
                        )}
                      </div>
                      {myWin?.valueLabel && (
                        <span className="shrink-0 rounded-full bg-amber-400/20 px-3 py-0.5 text-xs font-black text-amber-200 sm:text-sm">
                          {myWin.valueLabel}
                        </span>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {isRaceFinished ? (
        <p className="mt-2 animate-pulse text-center text-base font-semibold text-white/80">
          {raceCanStartNext
            ? t("game:race.waitingForNextRace")
            : t("game:race.noMoreRacesTimeUp")}
        </p>
      ) : (
        !isPracticeMode && (
          <p className="mt-2 animate-pulse text-base font-semibold text-white/70">
            {t("game:waitingForHost")}
          </p>
        )
      )}
    </div>
  )
}

export default PlayerFinished

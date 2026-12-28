import * as AlertDialog from "@radix-ui/react-alert-dialog"
import { EVENTS } from "@razzia/common/constants"
import type {
  LobbyPollKind,
  LobbyPollOption,
  LobbyPollOptionInput,
  MinigameSelectionMode,
  MinigameSessionOptions,
  MinigameTriggerMode,
  Player,
  RaceOptions,
  RaceWinnerTarget,
  TeamConfig,
  TeamCount,
  TeamId,
} from "@razzia/common/types/game"
import { getActiveTeamIds, TEAM_PRESETS } from "@razzia/common/utils/teams"
import type { ManagerStatusDataMap } from "@razzia/common/types/game/status"
import {
  isPartyMixEligible,
  listClientMinigameManifests,
  resolveMinigameSettings,
} from "@razzia/minigames/client-registry"
import {
  useEvent,
  useSocket,
} from "@razzia/web/features/game/contexts/socket-context"
import { useAudioStore } from "@razzia/web/features/game/stores/audio"
import { useGameModeStore } from "@razzia/web/features/game/stores/gameMode"
import { useManagerStore } from "@razzia/web/features/game/stores/manager"
import { useOnClickOutside } from "@razzia/web/hooks/useOnClickOutside"
import { useConfig } from "@razzia/web/features/manager/contexts/config-context"
import {
  buildFolderTree,
  type FolderNode,
} from "@razzia/web/features/manager/components/configurations/FolderSidebar"
import {
  ArrowLeftRight,
  ArrowRightLeft,
  BarChart3,
  BookOpen,
  Check,
  CheckCircle2,
  Copy,
  Flag,
  Folder,
  FolderHeart,
  FolderOpen,
  Lock,
  LockOpen,
  Maximize2,
  RotateCcw,
  Search,
  Shuffle,
  Swords,
  Users,
  Volume1,
  Volume2,
  VolumeX,
  X,
  Zap,
} from "lucide-react"
import { QRCodeSVG } from "qrcode.react"
import { useEffect, useMemo, useRef, useState } from "react"

const quizSubjectCollator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
})
import { useTranslation } from "react-i18next"
import useSound from "use-sound"
import { SFX } from "@razzia/web/features/game/utils/constants"
import toast from "react-hot-toast"
import clsx from "clsx"
import AvatarCharacter from "@razzia/web/components/AvatarCharacter"
import KickConfirmDialog from "@razzia/web/components/AlertDialog"
import LobbyPollModal from "@razzia/web/features/game/components/LobbyPollModal"
import LobbyPollResultsCard from "@razzia/web/features/game/components/LobbyPollResultsCard"
import MinigameSettingsPanel from "@razzia/web/features/game/components/MinigameSettingsPanel"
import { resolveJoinOrigin } from "@razzia/web/lib/join-url"

interface Props {
  data: ManagerStatusDataMap["SHOW_ROOM"]
}

const TIME_LIMIT_PRESETS: Array<number | null> = [null, 3, 5, 7, 10]
const RACE_WINNER_OPTIONS: readonly RaceWinnerTarget[] = [1, 3, 10, "all"]
const RACE_GOAL_PRESETS: readonly number[] = [6, 8, 10, 12, 15]

const copyTextToClipboard = async (text: string): Promise<boolean> => {
  try {
    await navigator.clipboard.writeText(text)

    return true
  } catch {
    // Fall through to legacy textarea copy (e.g., non-HTTPS LAN sessions)
  }

  const previousFocus = document.activeElement as HTMLElement | null
  const field = document.createElement("textarea")
  field.value = text
  field.setAttribute("readonly", "")
  field.style.position = "fixed"
  field.style.top = "0"
  field.style.opacity = "0"
  document.body.appendChild(field)
  field.select()

  try {
    const legacyCopy = Reflect.get(document, "execCommand") as unknown

    if (typeof legacyCopy === "function") {
      return Boolean(Reflect.apply(legacyCopy, document, ["copy"]))
    }

    return false
  } catch {
    return false
  } finally {
    field.remove()
    previousFocus?.focus({ preventScroll: true })
  }
}

const Room = ({
  data: {
    text,
    inviteCode,
    locked: initialLocked,
    canReverseRace,
    publicJoinUrl,
    lanIp,
  },
}: Props) => {
  const isReverseAllowed = Boolean(canReverseRace)
  const {
    gameId,
    players,
    activeQuizzId,
    setActiveQuizzId,
    lobbyPoll,
    locked,
    setLocked,
    teamConfig,
    joinUrlInfo,
  } = useManagerStore()
  const { socket } = useSocket()
  const { joinOrigin: webUrl, isLocalhost } = resolveJoinOrigin({
    windowOrigin: typeof window === "undefined" ? "" : window.location.origin,
    publicJoinUrl: publicJoinUrl ?? joinUrlInfo.publicJoinUrl,
    lanIp: lanIp ?? joinUrlInfo.lanIp,
  })
  const [livePlayers, setLivePlayers] = useState<{
    base: Player[]
    value: Player[]
  } | null>(null)
  const [liveTotalPlayers, setLiveTotalPlayers] = useState<{
    base: Player[]
    value: number
  } | null>(null)
  const playerList = livePlayers?.base === players ? livePlayers.value : players
  const totalPlayers =
    liveTotalPlayers?.base === players ? liveTotalPlayers.value : players.length
  const [qrOpen, setQrOpen] = useState(false)
  const [copiedLink, setCopiedLink] = useState(false)
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const {
    mode: gameMode,
    setMode: setGameMode,
    minigameOptions: savedMinigameOptions,
    setMinigameOptions,
    raceOptions,
    updateRaceOptions,
    timeLimitMin,
    setTimeLimitMin,
    gameSettingsById,
    setGameSetting,
    shuffle,
    setShuffle,
    easyMode,
    setEasyMode,
    autoAdvance,
    setAutoAdvance,
    isLimitEnabled,
    setIsLimitEnabled,
    startIndex,
    setStartIndex,
    endIndex,
    setEndIndex,
    rangeQuizId,
    resetRangeForQuiz,
  } = useGameModeStore()
  const availableMinigames = useMemo(
    () => listClientMinigameManifests(false),
    [],
  )
  const versusGames = useMemo(
    () => availableMinigames.filter((g) => g.supportsVersus),
    [availableMinigames],
  )
  const partyMixGames = useMemo(
    () => versusGames.filter((g) => isPartyMixEligible(g)),
    [versusGames],
  )
  const practiceGames = useMemo(
    () => availableMinigames.filter((g) => g.supportsPractice),
    [availableMinigames],
  )
  const [minigameSelection, setMinigameSelection] =
    useState<MinigameSelectionMode>(savedMinigameOptions?.selection ?? "none")
  const [minigameTrigger, setMinigameTrigger] = useState<MinigameTriggerMode>(
    savedMinigameOptions?.trigger ?? "every-n-questions",
  )
  const [everyNQuestions, setEveryNQuestions] = useState(
    savedMinigameOptions?.everyNQuestions ?? 3,
  )
  const [everyNQuestionsDraft, setEveryNQuestionsDraft] = useState<
    string | null
  >(null)
  const [sprintDurationSec, setSprintDurationSec] = useState(
    savedMinigameOptions?.sprintDurationSec ?? 60,
  )
  const [sprintDurationDraft, setSprintDurationDraft] = useState<string | null>(
    null,
  )
  const [sprintGoal, setSprintGoal] = useState<string>(
    savedMinigameOptions?.sprintGoal
      ? String(savedMinigameOptions.sprintGoal)
      : "",
  )
  const [totalRounds, setTotalRounds] = useState(
    savedMinigameOptions?.totalRounds ?? 3,
  )
  const [totalRoundsDraft, setTotalRoundsDraft] = useState<string | null>(null)
  const [practiceMinigameId, setPracticeMinigameId] = useState(
    savedMinigameOptions?.practiceMinigameId ?? "",
  )
  const [startIndexDraftState, setStartIndexDraftState] = useState<{
    quizId: string | null
    value: string
  } | null>(null)
  const [endIndexDraftState, setEndIndexDraftState] = useState<{
    quizId: string | null
    value: string
  } | null>(null)
  const startIndexDraft =
    startIndexDraftState?.quizId === activeQuizzId
      ? startIndexDraftState.value
      : null
  const endIndexDraft =
    endIndexDraftState?.quizId === activeQuizzId
      ? endIndexDraftState.value
      : null
  const setStartIndexDraft = (value: string | null) => {
    setStartIndexDraftState(
      value === null ? null : { quizId: activeQuizzId, value },
    )
  }
  const setEndIndexDraft = (value: string | null) => {
    setEndIndexDraftState(
      value === null ? null : { quizId: activeQuizzId, value },
    )
  }
  const selectedVersusManifest =
    minigameSelection !== "none" && minigameSelection !== "random"
      ? versusGames.find((g) => g.id === minigameSelection)
      : undefined
  const selectedPracticeManifest = practiceMinigameId
    ? practiceGames.find((g) => g.id === practiceMinigameId)
    : undefined
  const isEasyModeLockedOn =
    gameMode === "versus" &&
    minigameSelection !== "none" &&
    minigameTrigger === "class-sprint"
  const qrContentRef = useRef<HTMLDivElement>(null)
  const { t } = useTranslation(["game", "manager", "common", "errors"])

  useEffect(() => {
    if (typeof initialLocked === "boolean") {
      setLocked(initialLocked)
    }
  }, [initialLocked, setLocked])

  useEffect(
    () => () => {
      if (copiedTimerRef.current !== null) {
        clearTimeout(copiedTimerRef.current)
      }
    },
    [],
  )

  // Configuration options state
  const { quizz: quizzList, folders } = useConfig()
  const [changeQuizOpen, setChangeQuizOpen] = useState(false)
  const [selectedFolder, setSelectedFolder] = useState<string>("all")
  const [searchQuery, setSearchQuery] = useState("")
  const [playerToRemove, setPlayerToRemove] = useState<Player | null>(null)
  const [pollModalOpen, setPollModalOpen] = useState(false)
  const [raceGoalDraft, setRaceGoalDraft] = useState<string | null>(null)
  const [isStarting, setIsStarting] = useState(false)
  const modalRef = useRef<HTMLDivElement>(null)

  const readyCount = playerList.filter((p) => Boolean(p.ready)).length
  const allReady = playerList.length > 0 && readyCount === playerList.length

  const handleChangeQuizOpenChange = (open: boolean) => {
    setChangeQuizOpen(open)

    if (!open) {
      setSearchQuery("")
      setSelectedFolder("all")
    }
  }

  const filteredQuizzes = useMemo(() => {
    if (!changeQuizOpen) {
      return []
    }

    const query = searchQuery.trim().toLowerCase()

    return quizzList
      .filter((q) => {
        if (selectedFolder === "favorites") {
          if (!q.favorite) {
            return false
          }
        } else if (selectedFolder !== "all") {
          if (q.folder !== selectedFolder) {
            return false
          }
        }

        if (query) {
          return q.subject.toLowerCase().includes(query)
        }

        return true
      })
      .sort((a, b) => quizSubjectCollator.compare(a.subject, b.subject))
  }, [changeQuizOpen, quizzList, selectedFolder, searchQuery])

  const activeQuiz = quizzList.find((q) => q.id === activeQuizzId)
  const activeQuizName = activeQuiz?.subject ?? ""
  const activeQuizQuestionCount = activeQuiz?.questionCount ?? 0

  useEffect(() => {
    if (!activeQuizzId) {
      return
    }

    if (rangeQuizId !== activeQuizzId) {
      resetRangeForQuiz(activeQuizzId, activeQuizQuestionCount || 1)

      return
    }

    if (activeQuizQuestionCount > 0) {
      if (!isLimitEnabled && endIndex !== activeQuizQuestionCount) {
        setEndIndex(activeQuizQuestionCount)
      } else if (isLimitEnabled && endIndex > activeQuizQuestionCount) {
        setEndIndex(activeQuizQuestionCount)

        if (startIndex > activeQuizQuestionCount) {
          setStartIndex(activeQuizQuestionCount)
        }
      }
    }
  }, [
    activeQuizzId,
    activeQuizQuestionCount,
    rangeQuizId,
    isLimitEnabled,
    startIndex,
    endIndex,
    resetRangeForQuiz,
    setStartIndex,
    setEndIndex,
  ])

  const effectiveStartIndex =
    startIndexDraft !== null ? parseInt(startIndexDraft, 10) : startIndex
  const effectiveEndIndex =
    endIndexDraft !== null ? parseInt(endIndexDraft, 10) : endIndex

  const isRangeInvalid =
    isLimitEnabled &&
    (!Number.isFinite(effectiveStartIndex) ||
      !Number.isFinite(effectiveEndIndex) ||
      effectiveStartIndex < 1 ||
      effectiveEndIndex < effectiveStartIndex ||
      effectiveEndIndex > activeQuizQuestionCount)

  const autoRaceGoalCount =
    isLimitEnabled && !isRangeInvalid
      ? Math.max(1, effectiveEndIndex - effectiveStartIndex + 1)
      : Math.max(1, activeQuizQuestionCount)

  const renderFolderButton = (node: FolderNode, depth: number) => {
    const isSelected = selectedFolder === node.path

    return (
      <div key={node.path}>
        <button
          onClick={() => setSelectedFolder(node.path)}
          className={clsx(
            "mb-1 flex w-full items-center gap-2.5 rounded-xl border px-3 py-2 text-sm transition-all duration-200",
            isSelected
              ? "border-primary bg-primary/5 text-primary font-bold"
              : "border-transparent text-gray-600 hover:bg-gray-50 hover:text-gray-900",
          )}
          style={{ paddingLeft: `${12 + depth * 12}px` }}
        >
          <Folder className="size-4 shrink-0" />
          <span className="truncate text-left">{node.name}</span>
        </button>
        {node.children.map((child) => renderFolderButton(child, depth + 1))}
      </div>
    )
  }

  const { volume, muted, setVolume, toggleMute, syncHowler } = useAudioStore()
  const isMuted = muted || volume === 0
  const effectiveVolume = isMuted ? 0 : volume

  const [playMusic, { stop: stopMusic }] = useSound(SFX.ANSWERS.MUSIC, {
    volume: 0.2,
    interrupt: true,
    loop: true,
    onload: () => {
      useAudioStore.getState().syncHowler()
    },
  })

  useEffect(() => {
    syncHowler()
    playMusic()
  }, [playMusic, syncHowler])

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

  useOnClickOutside({ ref: qrContentRef, handler: () => setQrOpen(false) })
  useOnClickOutside({
    ref: modalRef,
    handler: () => handleChangeQuizOpenChange(false),
  })

  useEvent(EVENTS.GAME.ERROR_MESSAGE, () => {
    setIsStarting(false)
  })

  const updatePlayerList = (updater: (prev: Player[]) => Player[]) => {
    setLivePlayers((prev) => {
      const current = prev?.base === players ? prev.value : players

      return { base: players, value: updater(current) }
    })
  }

  useEvent(EVENTS.MANAGER.NEW_PLAYER, (player) => {
    updatePlayerList((prev) =>
      prev.some((p) => p.clientId === player.clientId)
        ? prev
        : [...prev, player],
    )
  })

  useEvent(EVENTS.MANAGER.UPDATE_PLAYER, (updated) => {
    updatePlayerList((prev) =>
      prev.map((p) => (p.clientId === updated.clientId ? updated : p)),
    )
  })

  useEvent(EVENTS.MANAGER.REMOVE_PLAYER, (playerId) => {
    updatePlayerList((prev) => prev.filter((p) => p.id !== playerId))
  })

  useEvent(EVENTS.MANAGER.PLAYER_KICKED, (playerId) => {
    updatePlayerList((prev) => prev.filter((p) => p.id !== playerId))
  })

  useEvent(EVENTS.GAME.TOTAL_PLAYERS, (total) => {
    setLiveTotalPlayers({ base: players, value: total })
  })

  const handleRemoveClick = (player: Player) => () => {
    setPlayerToRemove(player)
  }

  const handleCloseQrCode = () => setQrOpen(false)

  const handleStartPoll = (payload: {
    kind: LobbyPollKind
    title: string
    options: LobbyPollOptionInput[]
  }) => {
    if (!gameId) {
      return
    }

    socket.emit(EVENTS.MANAGER.START_POLL, {
      gameId,
      data: payload,
    })
  }

  const handleClosePoll = () => {
    if (!gameId) {
      return
    }

    socket.emit(EVENTS.MANAGER.CLOSE_POLL, { gameId })
  }

  const handleApplyWinner = (winner: LobbyPollOption) => {
    if (winner.id === "mode:versus" || winner.id === "mode:versus-classic") {
      setGameMode("versus")
      setMinigameSelection("none")
    } else if (winner.id === "mode:versus-minigames") {
      setGameMode("versus")

      if (minigameSelection === "none") {
        setMinigameSelection(
          partyMixGames.length > 0 ? "random" : (versusGames[0]?.id ?? "none"),
        )
      }
    } else if (winner.id === "mode:practice") {
      setGameMode("practice")
    } else if (winner.id === "mode:race" || winner.id === "race") {
      setGameMode("race")
    } else if (winner.id === "minigame:none") {
      setGameMode("versus")
      setMinigameSelection("none")
    } else if (winner.id === "minigame:random") {
      setGameMode("versus")
      setMinigameSelection("random")
    } else if (winner.id.startsWith("minigame:")) {
      setGameMode("versus")
      setMinigameSelection(winner.id.slice("minigame:".length))
    }

    if (gameId) {
      socket.emit(EVENTS.MANAGER.CLOSE_POLL, { gameId })
    }

    toast.success(
      t("game:lobby.pollAppliedToast", {
        defaultValue: "Applied poll winner: {{option}}",
        option: winner.label,
      }),
    )
  }

  const handleCopyJoinLink = async () => {
    if (!inviteCode) {
      return
    }

    const joinUrl = `${webUrl}/?pin=${inviteCode}`
    const ok = await copyTextToClipboard(joinUrl)

    if (ok) {
      if (copiedTimerRef.current !== null) {
        clearTimeout(copiedTimerRef.current)
      }

      setCopiedLink(true)
      toast.success(t("game:lobby.joinLinkCopied", "Join link copied!"))
      copiedTimerRef.current = setTimeout(() => {
        setCopiedLink(false)
        copiedTimerRef.current = null
      }, 2000)
    } else {
      toast.error(
        t("game:lobby.joinLinkCopyFailed", "Could not copy join link"),
      )
    }
  }

  const handleToggleLock = () => {
    if (!gameId) {
      return
    }

    socket.emit(EVENTS.MANAGER.SET_ROOM_LOCK, {
      gameId,
      locked: !locked,
    })
  }

  const updateTeamConfig = (patch: Partial<TeamConfig>) => {
    if (!gameId) {
      return
    }

    socket.emit(EVENTS.MANAGER.SET_TEAM_CONFIG, {
      gameId,
      config: patch,
    })
  }

  const handleBalanceTeams = () => {
    if (!gameId || !teamConfig.enabled) {
      return
    }

    socket.emit(EVENTS.MANAGER.BALANCE_TEAMS, { gameId })
  }

  const handleMovePlayerTeam = (player: Player) => {
    if (!gameId || !teamConfig.enabled) {
      return
    }

    const activeIds = getActiveTeamIds(teamConfig.teamCount)
    const currentIdx = player.teamId ? activeIds.indexOf(player.teamId) : -1
    const nextTeamId: TeamId = activeIds[(currentIdx + 1) % activeIds.length]

    socket.emit(EVENTS.MANAGER.ASSIGN_PLAYER_TEAM, {
      gameId,
      playerId: player.id,
      teamId: nextTeamId,
    })
  }

  const isTeamModeView = gameMode === "versus" && teamConfig.enabled
  const activeTeamIds = isTeamModeView
    ? getActiveTeamIds(teamConfig.teamCount)
    : []

  const handleQuizChange = (quizId: string) => {
    if (!gameId) {
      return
    }

    const selectedQuizz = quizzList.find((q) => q.id === quizId)

    if (selectedQuizz?.hasMismatch) {
      toast.error(t("manager:quizz.hasMismatchError"))

      return
    }

    socket.emit(EVENTS.MANAGER.CHANGE_QUIZ, { gameId, quizzId: quizId })
    setActiveQuizzId(quizId)

    // Automatically adjust range values for the newly chosen quiz
    const qCount = selectedQuizz?.questionCount ?? 0
    resetRangeForQuiz(quizId, qCount || 1)
    setStartIndexDraft(null)
    setEndIndexDraft(null)

    handleChangeQuizOpenChange(false)
  }

  const handleStartGame = () => {
    if (!gameId || isStarting) {
      return
    }

    if (activeQuiz?.hasMismatch) {
      toast.error(t("manager:quizz.hasMismatchError"))

      return
    }

    if (isRangeInvalid) {
      toast.error(t("errors:game.invalidRange"))

      return
    }

    const resolvedEveryN =
      everyNQuestionsDraft !== null
        ? parseInt(everyNQuestionsDraft, 10)
        : everyNQuestions
    const safeEveryN =
      Number.isFinite(resolvedEveryN) && resolvedEveryN >= 1
        ? resolvedEveryN
        : Math.max(1, everyNQuestions || 3)

    const resolvedSprintDuration =
      sprintDurationDraft !== null
        ? parseInt(sprintDurationDraft, 10)
        : sprintDurationSec
    const safeSprintDuration =
      Number.isFinite(resolvedSprintDuration) && resolvedSprintDuration >= 10
        ? resolvedSprintDuration
        : Math.max(10, sprintDurationSec || 60)

    const resolvedTotalRounds =
      totalRoundsDraft !== null ? parseInt(totalRoundsDraft, 10) : totalRounds
    const safeTotalRounds =
      Number.isFinite(resolvedTotalRounds) && resolvedTotalRounds >= 0
        ? resolvedTotalRounds
        : Math.max(0, totalRounds)

    let nextMinigame: MinigameSessionOptions | undefined = undefined

    if (gameMode === "versus" && minigameSelection !== "none") {
      const versusSettings =
        selectedVersusManifest?.settings &&
        selectedVersusManifest.settings.length > 0
          ? resolveMinigameSettings(
              selectedVersusManifest,
              gameSettingsById[selectedVersusManifest.id],
            )
          : undefined

      if (minigameTrigger === "class-sprint") {
        const parsedGoal = parseInt(sprintGoal, 10)
        nextMinigame = {
          selection: minigameSelection,
          trigger: "class-sprint",
          sprintDurationSec: safeSprintDuration,
          ...(Number.isFinite(parsedGoal) && parsedGoal > 0
            ? { sprintGoal: parsedGoal }
            : {}),
          totalRounds: timeLimitMin !== null ? 0 : safeTotalRounds,
          ...(versusSettings ? { gameSettings: versusSettings } : {}),
        }
      } else {
        nextMinigame = {
          selection: minigameSelection,
          trigger: "every-n-questions",
          everyNQuestions: safeEveryN,
          ...(versusSettings ? { gameSettings: versusSettings } : {}),
        }
      }
    } else if (gameMode === "practice" && practiceMinigameId) {
      const practiceSettings =
        selectedPracticeManifest?.settings &&
        selectedPracticeManifest.settings.length > 0
          ? resolveMinigameSettings(
              selectedPracticeManifest,
              gameSettingsById[selectedPracticeManifest.id],
            )
          : undefined

      nextMinigame = {
        selection: "none",
        trigger: "every-n-questions",
        practiceMinigameId,
        ...(practiceSettings ? { gameSettings: practiceSettings } : {}),
      }
    }

    setMinigameOptions(nextMinigame ?? null)

    const resolvedRaceGoal = (() => {
      if (raceGoalDraft === null) {
        return raceOptions.goal
      }

      const trimmed = raceGoalDraft.trim()

      if (trimmed === "") {
        return undefined
      }

      const parsed = parseInt(trimmed, 10)

      if (Number.isFinite(parsed)) {
        return Math.max(1, Math.min(200, parsed))
      }

      return raceOptions.goal
    })()

    const raceConfig: RaceOptions = {
      penaltyMode: raceOptions.penaltyMode,
      winnerCount: raceOptions.winnerCount,
      ...(resolvedRaceGoal !== undefined ? { goal: resolvedRaceGoal } : {}),
      direction: isReverseAllowed ? raceOptions.direction : "normal",
    }

    const startOptions = {
      shuffle: gameMode === "race" ? true : shuffle,
      easyMode: isEasyModeLockedOn ? true : easyMode,
      ...(gameMode === "versus" ? { autoAdvance } : {}),
      ...(timeLimitMin !== null ? { timeLimitSec: timeLimitMin * 60 } : {}),
      ...(isLimitEnabled
        ? {
            startIndex: effectiveStartIndex - 1,
            endIndex: effectiveEndIndex - 1,
          }
        : {}),
      ...(nextMinigame ? { minigame: nextMinigame } : {}),
      ...(gameMode === "race" ? { race: raceConfig } : {}),
    }

    setIsStarting(true)
    socket.emit(EVENTS.MANAGER.START_GAME, {
      gameId,
      mode: gameMode,
      options: startOptions,
    })
  }

  return (
    <section className="relative mx-auto flex w-full max-w-[1520px] flex-1 flex-col items-center justify-start px-4 py-4 md:px-6 md:py-5">
      <div className="flex w-full flex-1 flex-col items-stretch justify-center gap-6 lg:flex-row">
        {/* Left Column: Connection Instructions & Joined Players List */}
        <div className="flex w-full flex-1 flex-col gap-6 self-stretch">
          {/* Join Connection Panel */}
          <div className="mx-auto flex w-full max-w-2xl flex-col-reverse items-stretch justify-center gap-4 sm:flex-row">
            <div className="flex flex-1 flex-col items-center justify-center rounded-2xl bg-white/95 px-6 py-4 text-center shadow-xl backdrop-blur-md">
              <div>
                <p className="text-xs font-semibold tracking-wider text-gray-500 uppercase">
                  {t("game:joinInstruction")}
                </p>
                <p className="mt-0.5 text-lg font-bold break-all text-gray-800">
                  {webUrl}
                </p>
                {isLocalhost && (
                  <p className="mt-1.5 max-w-xs text-[10px] leading-snug font-medium text-amber-700">
                    ⚠️{" "}
                    {t(
                      "game:lobby.lanPlayWarning",
                      "LAN Play: Open the lobby using your local IP address instead of localhost so players can join.",
                    )}
                  </p>
                )}
              </div>

              <div className="my-3 h-0.5 w-full bg-gray-200" />

              <div>
                <p className="text-xs font-semibold tracking-wider text-gray-500 uppercase">
                  {t("game:gamePinLabel")}
                </p>
                <p className="text-primary mt-1 text-6xl font-black tracking-widest drop-shadow-sm select-text md:text-7xl">
                  {inviteCode}
                </p>
                {inviteCode && (
                  <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCopyJoinLink()}
                      className={clsx(
                        "inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold transition-all active:scale-95",
                        copiedLink
                          ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                          : "border-gray-200 bg-gray-100 text-gray-700 hover:bg-gray-200",
                      )}
                    >
                      {copiedLink ? (
                        <Check className="size-3.5 shrink-0" />
                      ) : (
                        <Copy className="size-3.5 shrink-0" />
                      )}
                      <span>
                        {copiedLink
                          ? t("game:lobby.copied", "Copied!")
                          : t("game:lobby.copyJoinLink", "Copy Join Link")}
                      </span>
                    </button>

                    {locked && (
                      <span className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-100 px-2.5 py-1.5 text-xs font-bold text-amber-900">
                        <Lock className="size-3.5 shrink-0" />
                        <span>{t("game:lobby.roomLocked", "Room Locked")}</span>
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>

            <AlertDialog.Root open={qrOpen} onOpenChange={setQrOpen}>
              <AlertDialog.Trigger asChild>
                <button
                  type="button"
                  aria-label={t("game:lobby.enlargeQr", "Enlarge QR code")}
                  className="group relative flex aspect-square shrink-0 cursor-pointer items-center justify-center rounded-2xl bg-white/95 p-3.5 shadow-xl backdrop-blur-md transition-all hover:scale-105"
                >
                  <QRCodeSVG
                    className="h-full w-full"
                    value={`${webUrl}?pin=${inviteCode}`}
                  />
                  <div className="absolute inset-0 flex items-center justify-center rounded-2xl bg-black/45 opacity-0 transition-opacity group-hover:opacity-100">
                    <div className="rounded-xl bg-black/80 p-2 shadow-lg">
                      <Maximize2 className="size-5 text-white" />
                    </div>
                  </div>
                </button>
              </AlertDialog.Trigger>

              <AlertDialog.Portal>
                <AlertDialog.Overlay className="animate-fade-in fixed inset-0 z-50 bg-black/70 backdrop-blur-sm" />
                <AlertDialog.Content
                  ref={qrContentRef}
                  className="animate-scale-in fixed top-1/2 left-1/2 z-50 -translate-x-1/2 -translate-y-1/2 rounded-3xl bg-white p-8 shadow-2xl"
                >
                  <AlertDialog.Title className="sr-only">
                    {t("game:lobby.qrCodeTitle", "Game Join QR Code")}
                  </AlertDialog.Title>
                  <AlertDialog.Description className="sr-only">
                    {t(
                      "game:lobby.qrCodeDescription",
                      "Scan this QR code to join the game.",
                    )}
                  </AlertDialog.Description>
                  <button
                    type="button"
                    aria-label={t("common:close", "Close")}
                    onClick={handleCloseQrCode}
                    className="absolute -top-3 -right-3 rounded-full bg-white p-2 shadow-lg transition-colors hover:bg-gray-100"
                  >
                    <X className="size-6 text-gray-700" />
                  </button>
                  <QRCodeSVG
                    className="size-64 md:size-80 lg:size-[400px]"
                    value={`${webUrl}?pin=${inviteCode}`}
                  />
                </AlertDialog.Content>
              </AlertDialog.Portal>
            </AlertDialog.Root>
          </div>

          {/* Joined Players Monitor Box */}
          <div className="flex min-h-[440px] w-full flex-1 flex-col items-center rounded-2xl border border-white/10 bg-black/30 p-6 shadow-xl backdrop-blur-md md:min-h-[500px] md:p-7">
            <h2 className="mb-3 text-2xl font-bold text-white drop-shadow-lg md:text-3xl">
              {t(text)}
            </h2>

            <div className="mb-5 flex flex-wrap items-center justify-center gap-3">
              <div className="flex items-center justify-center rounded-xl border border-white/5 bg-black/40 px-5 py-2.5 shadow-inner">
                <span className="text-lg font-bold text-white drop-shadow-md md:text-xl">
                  {t("game:playersJoined")}{" "}
                  <span className="text-primary ml-1 font-extrabold">
                    {totalPlayers}
                  </span>
                </span>
              </div>

              <div
                className={clsx(
                  "flex items-center gap-2 rounded-xl border px-4 py-2.5 shadow-inner transition-colors",
                  allReady
                    ? "border-emerald-400/50 bg-emerald-500/20 text-emerald-100"
                    : "border-white/10 bg-black/40 text-white/85",
                )}
              >
                <CheckCircle2
                  className={clsx(
                    "size-5 shrink-0",
                    allReady ? "text-emerald-300" : "text-white/50",
                  )}
                />
                <span className="text-base font-bold tabular-nums md:text-lg">
                  {t("game:lobby.readyCount", {
                    defaultValue: "Ready: {{ready}} / {{total}}",
                    ready: readyCount,
                    total: playerList.length,
                  })}
                </span>
              </div>

              <button
                type="button"
                onClick={handleToggleLock}
                aria-pressed={locked}
                title={
                  locked
                    ? t(
                        "game:lobby.unlockRoomHint",
                        "Room is locked to new students (disconnected students can still rejoin). Click to unlock.",
                      )
                    : t(
                        "game:lobby.lockRoomHint",
                        "Lock the room to stop new students from joining.",
                      )
                }
                className={clsx(
                  "flex cursor-pointer items-center gap-2 rounded-xl border px-4 py-2.5 text-base font-bold shadow-inner transition-all active:scale-95 md:text-lg",
                  locked
                    ? "border-amber-300/60 bg-amber-500/25 text-amber-100 hover:bg-amber-500/35"
                    : "border-white/15 bg-black/40 text-white/85 hover:bg-white/15 hover:text-white",
                )}
              >
                {locked ? (
                  <>
                    <Lock className="size-5 shrink-0 text-amber-300" />
                    <span>{t("game:lobby.roomLocked", "Room Locked")}</span>
                  </>
                ) : (
                  <>
                    <LockOpen className="size-5 shrink-0 text-white/65" />
                    <span>{t("game:lobby.lockRoom", "Lock Room")}</span>
                  </>
                )}
              </button>

              {isTeamModeView && (
                <button
                  type="button"
                  onClick={handleBalanceTeams}
                  disabled={playerList.length < 2}
                  className="flex cursor-pointer items-center gap-2 rounded-xl border border-sky-300/40 bg-sky-500/20 px-4 py-2.5 text-base font-bold text-sky-100 shadow-inner transition-all hover:bg-sky-500/30 active:scale-95 disabled:cursor-not-allowed disabled:opacity-45 md:text-lg"
                >
                  <Shuffle className="size-5 shrink-0 text-sky-300" />
                  <span>{t("game:teams.balanceTeams", "Balance Teams")}</span>
                </button>
              )}
            </div>

            {lobbyPoll && (
              <LobbyPollResultsCard
                poll={lobbyPoll}
                onApplyWinner={handleApplyWinner}
                onClosePoll={handleClosePoll}
              />
            )}

            {/* Players Grid or Grouped Team Columns */}
            {isTeamModeView ? (
              <div
                className={clsx(
                  "grid max-h-[540px] min-h-[280px] w-full flex-1 gap-3.5 overflow-y-auto rounded-xl border border-white/10 bg-black/15 p-4 lg:max-h-[58vh]",
                  activeTeamIds.length === 3
                    ? "grid-cols-1 md:grid-cols-3"
                    : "grid-cols-1 sm:grid-cols-2",
                )}
              >
                {activeTeamIds.map((teamId) => {
                  const preset = TEAM_PRESETS[teamId]
                  const teamMembers = playerList.filter(
                    (p) => p.teamId === teamId,
                  )

                  return (
                    <div
                      key={teamId}
                      className={clsx(
                        "flex flex-col gap-2.5 rounded-2xl border-2 p-3.5 shadow-lg",
                        preset.bgClass,
                        preset.borderClass,
                      )}
                    >
                      <div className="flex items-center justify-between gap-2 border-b border-white/15 pb-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <span
                            className={clsx(
                              "size-3 shrink-0 rounded-full ring-2 ring-white/50",
                              preset.dotClass,
                            )}
                          />
                          <h4 className="truncate text-lg font-black text-white drop-shadow-sm">
                            {t(preset.labelKey, preset.defaultLabel)}
                          </h4>
                        </div>
                        <span
                          className={clsx(
                            "rounded-full px-2.5 py-0.5 text-xs font-black tabular-nums",
                            preset.badgeClass,
                          )}
                        >
                          {teamMembers.length}
                        </span>
                      </div>

                      <div className="flex flex-wrap content-start gap-2">
                        {teamMembers.map((player) => {
                          const isAway = !player.connected

                          return (
                            <div
                              key={player.id}
                              className={clsx(
                                "relative flex max-w-full items-center gap-2 rounded-xl bg-slate-950/65 py-1.5 pr-2 pl-2.5 font-bold text-white shadow-md",
                                isAway &&
                                  "border border-dashed border-white/40 opacity-65 saturate-50",
                                player.ready &&
                                  !isAway &&
                                  "ring-2 ring-emerald-400/90",
                              )}
                            >
                              <AvatarCharacter
                                avatar={player.avatar}
                                accessory={player.accessory}
                                size={36}
                                pose="idle"
                              />
                              <span className="max-w-[9rem] truncate text-base font-extrabold">
                                {player.username}
                              </span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  handleMovePlayerTeam(player)
                                }}
                                title={t("game:teams.moveTeam", "Move team")}
                                aria-label={t(
                                  "game:teams.moveTeam",
                                  "Move team",
                                )}
                                className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-lg bg-white/10 text-white/80 transition-colors hover:bg-white/25 hover:text-white"
                              >
                                <ArrowRightLeft className="size-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  handleRemoveClick(player)()
                                }}
                                title={t(
                                  "game:clickToRemove",
                                  "Click to remove player",
                                )}
                                aria-label={t(
                                  "game:clickToRemove",
                                  "Click to remove player",
                                )}
                                className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-lg bg-white/10 text-white/70 transition-colors hover:bg-rose-600 hover:text-white"
                              >
                                <X className="size-3.5" />
                              </button>
                            </div>
                          )
                        })}
                        {teamMembers.length === 0 && (
                          <p className="py-2 text-xs font-semibold text-white/55">
                            —
                          </p>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            ) : (
              <div className="flex max-h-[540px] min-h-[280px] w-full flex-1 flex-wrap content-start items-start justify-center gap-3.5 overflow-y-auto rounded-xl border border-white/10 bg-black/15 p-5 lg:max-h-[58vh]">
                {playerList.map((player) => {
                  const isAway = !player.connected

                  return (
                    <button
                      key={player.id}
                      type="button"
                      className={clsx(
                        "group relative flex max-w-full cursor-pointer items-center gap-3 rounded-2xl py-2.5 pr-6 pl-3.5 font-bold shadow-lg transition-all hover:scale-95 hover:bg-rose-600 hover:text-white",
                        isAway
                          ? "border-2 border-dashed border-white/45 bg-slate-700/75 text-white opacity-65 saturate-50"
                          : "bg-primary text-slate-950",
                        player.ready && !isAway && "ring-2 ring-emerald-400/90",
                      )}
                      onClick={handleRemoveClick(player)}
                      title={t("game:clickToRemove", "Click to remove player")}
                    >
                      {player.ready && !isAway && (
                        <span
                          className="absolute -top-2 -right-2 flex size-6 items-center justify-center rounded-full bg-emerald-500 text-white shadow-md ring-2 ring-slate-950/60"
                          title={t("game:lobby.readyBadge", "Ready")}
                        >
                          <Check className="size-3.5 stroke-[3]" />
                        </span>
                      )}
                      {isAway && (
                        <span className="absolute -top-2.5 -right-2 inline-flex items-center gap-1 rounded-full bg-slate-950/90 px-2 py-0.5 text-[11px] font-black tracking-wide text-amber-200 uppercase shadow-md ring-1 ring-amber-300/50">
                          <span className="size-1.5 rounded-full bg-amber-300" />
                          <span>{t("game:awayBadge", "Away")}</span>
                        </span>
                      )}
                      <AvatarCharacter
                        avatar={player.avatar}
                        accessory={player.accessory}
                        size={56}
                        pose="idle"
                      />
                      <span className="text-2xl font-extrabold tracking-tight break-words group-hover:line-through group-hover:decoration-2 sm:text-3xl md:text-4xl">
                        {player.username}
                      </span>
                    </button>
                  )
                })}
                {playerList.length === 0 && (
                  <p className="m-auto animate-pulse py-8 text-base font-medium text-white/50 md:text-lg">
                    {t(
                      "game:waitingForPlayersToJoin",
                      "Waiting for players to connect...",
                    )}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Compact Settings Dashboard */}
        <div className="flex w-full shrink-0 flex-col gap-3 self-stretch rounded-2xl border border-white/15 bg-white/10 p-4 shadow-2xl backdrop-blur-md lg:sticky lg:top-4 lg:max-h-[calc(100dvh-5.75rem)] lg:w-96 lg:self-start">
          <h3 className="flex shrink-0 items-center justify-center gap-1.5 border-b border-white/10 pb-1.5 text-center text-base font-bold text-white">
            ⚙️ {t("game:lobbySettings", "Lobby Settings")}
          </h3>

          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-0.5">
            {/* Active Quiz and Change Quiz Button */}
            <div className="flex flex-col items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/5 p-3 sm:flex-row">
              <div className="min-w-0 flex-1 text-center sm:text-left">
                <p className="text-[10px] font-semibold tracking-wider text-white/50 uppercase">
                  {t("manager:quizz.selected", "Active Quiz")}
                </p>
                <p
                  className="mt-0.5 truncate text-sm leading-snug font-bold text-white"
                  title={activeQuizName}
                >
                  {activeQuizName || t("manager:quizz.none")}
                </p>
              </div>
              <button
                onClick={() => setChangeQuizOpen(true)}
                className="w-full shrink-0 rounded-lg border border-white/10 bg-white/20 px-3 py-1.5 text-xs font-bold text-white transition-all hover:bg-white/30 active:scale-95 sm:w-auto"
              >
                🔄 {t("common:change", "Change")}
              </button>
            </div>

            {/* Game Mode Choice */}
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold tracking-wider text-white/60 uppercase">
                {t("game:gameModeLabel", "Game Mode")}
              </span>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => setGameMode("versus")}
                  className={clsx(
                    "flex cursor-pointer items-center justify-center gap-1.5 rounded-xl px-2 py-2.5 text-xs font-bold whitespace-nowrap transition-all sm:text-sm",
                    gameMode === "versus"
                      ? "bg-primary shadow-primary/20 scale-[1.02] text-slate-950 shadow-lg"
                      : "bg-white/10 text-white/70 hover:bg-white/15",
                  )}
                >
                  <Swords className="size-3.5 shrink-0" />
                  <span>{t("game:versusMode")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setGameMode("practice")}
                  className={clsx(
                    "flex cursor-pointer items-center justify-center gap-1.5 rounded-xl px-2 py-2.5 text-xs font-bold whitespace-nowrap transition-all sm:text-sm",
                    gameMode === "practice"
                      ? "scale-[1.02] bg-emerald-500 text-white shadow-lg shadow-emerald-500/20"
                      : "bg-white/10 text-white/70 hover:bg-white/15",
                  )}
                >
                  <BookOpen className="size-3.5 shrink-0" />
                  <span>{t("game:practiceMode")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setGameMode("race")}
                  className={clsx(
                    "flex cursor-pointer items-center justify-center gap-1.5 rounded-xl px-2 py-2.5 text-xs font-bold whitespace-nowrap transition-all sm:text-sm",
                    gameMode === "race"
                      ? "scale-[1.02] bg-amber-500 text-slate-950 shadow-lg shadow-amber-500/20"
                      : "bg-white/10 text-white/70 hover:bg-white/15",
                  )}
                >
                  <Flag className="size-3.5 shrink-0" />
                  <span>{t("game:raceMode")}</span>
                </button>
              </div>
            </div>

            {/* Session Time Limit (Soft Timer, Projector-Only) */}
            <div className="flex flex-col gap-1.5 border-t border-white/10 pt-3.5">
              <span className="text-xs font-semibold tracking-wider text-white/60 uppercase">
                ⏱ {t("game:lobby.timeLimitLabel", "Time Limit")}
              </span>
              <div className="grid grid-cols-5 gap-1.5">
                {TIME_LIMIT_PRESETS.map((minutes) => {
                  const isSelected = timeLimitMin === minutes
                  const label =
                    minutes === null
                      ? t("game:lobby.timeLimitUnlimited", "Unlimited")
                      : t("game:lobby.timeLimitMinutes", {
                          defaultValue: "{{minutes}}m",
                          minutes,
                        })

                  return (
                    <button
                      key={minutes ?? "unlimited"}
                      type="button"
                      onClick={() => setTimeLimitMin(minutes)}
                      className={clsx(
                        "cursor-pointer rounded-lg px-1 py-1.5 text-[11px] font-bold transition-all",
                        isSelected
                          ? "bg-amber-400 text-slate-950 shadow"
                          : "bg-white/10 text-white/75 hover:bg-white/15",
                      )}
                    >
                      {label}
                    </button>
                  )
                })}
              </div>
              {timeLimitMin !== null && (
                <p className="text-[11px] leading-snug text-amber-200/80">
                  {t(
                    "game:lobby.timeLimitSoftHint",
                    "Soft timer — wraps up cleanly after the current round.",
                  )}
                </p>
              )}
            </div>

            {/* Shuffle & Limit Range Options */}
            <div className="flex flex-col gap-3.5 border-t border-white/10 pt-3.5">
              {gameMode !== "race" && (
                <label className="flex cursor-pointer items-center gap-3 text-sm font-semibold text-white select-none hover:text-white/90">
                  <div className="relative shrink-0">
                    <input
                      type="checkbox"
                      checked={shuffle}
                      onChange={(e) => setShuffle(e.target.checked)}
                      className="peer sr-only"
                    />
                    <div className="peer-checked:bg-primary peer-checked:border-primary h-5 w-9 rounded-full border border-white/20 bg-white/10 transition-all duration-200" />
                    <div className="absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white shadow transition-all duration-200 peer-checked:translate-x-4" />
                  </div>
                  <span>{t("manager:quizz.shuffle")}</span>
                </label>
              )}

              {gameMode === "versus" && (
                <div className="flex flex-col gap-1">
                  <label
                    className={clsx(
                      "flex items-center gap-3 text-sm font-semibold text-white select-none",
                      isEasyModeLockedOn
                        ? "cursor-not-allowed opacity-75"
                        : "cursor-pointer hover:text-white/90",
                    )}
                  >
                    <div className="relative shrink-0">
                      <input
                        type="checkbox"
                        checked={isEasyModeLockedOn ? true : easyMode}
                        disabled={isEasyModeLockedOn}
                        onChange={(e) => setEasyMode(e.target.checked)}
                        className="peer sr-only"
                      />
                      <div className="peer-checked:bg-primary peer-checked:border-primary h-5 w-9 rounded-full border border-white/20 bg-white/10 transition-all duration-200" />
                      <div className="absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white shadow transition-all duration-200 peer-checked:translate-x-4" />
                    </div>
                    <span>
                      {t(
                        "manager:quizz.easyMode",
                        "Easy Mode (Allow Multiple Attempts)",
                      )}
                    </span>
                  </label>
                  {isEasyModeLockedOn && (
                    <p className="pl-12 text-[11px] leading-snug text-amber-200/80">
                      {t(
                        "game:lobby.easyModeSprintHint",
                        "Always on in Class-Goal Sprint.",
                      )}
                    </p>
                  )}

                  <label className="mt-2.5 flex cursor-pointer items-center gap-3 text-sm font-semibold text-white select-none hover:text-white/90">
                    <div className="relative shrink-0">
                      <input
                        type="checkbox"
                        checked={autoAdvance}
                        onChange={(e) => setAutoAdvance(e.target.checked)}
                        className="peer sr-only"
                      />
                      <div className="peer-checked:bg-primary peer-checked:border-primary h-5 w-9 rounded-full border border-white/20 bg-white/10 transition-all duration-200" />
                      <div className="absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white shadow transition-all duration-200 peer-checked:translate-x-4" />
                    </div>
                    <span>
                      {t("game:lobby.autoAdvance", "Auto-Advance Rounds")}
                    </span>
                  </label>

                  <div className="mt-2.5 flex flex-col gap-2.5 rounded-xl border border-white/10 bg-black/20 p-3">
                    <label className="flex cursor-pointer items-center gap-3 text-sm font-semibold text-white select-none hover:text-white/90">
                      <div className="relative shrink-0">
                        <input
                          type="checkbox"
                          checked={teamConfig.enabled}
                          onChange={(e) =>
                            updateTeamConfig({ enabled: e.target.checked })
                          }
                          className="peer sr-only"
                        />
                        <div className="peer-checked:bg-primary peer-checked:border-primary h-5 w-9 rounded-full border border-white/20 bg-white/10 transition-all duration-200" />
                        <div className="absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white shadow transition-all duration-200 peer-checked:translate-x-4" />
                      </div>
                      <span className="inline-flex items-center gap-1.5">
                        <Users className="size-4 text-sky-300" />
                        <span>{t("game:teams.teamMode", "Team Mode")}</span>
                      </span>
                    </label>

                    {teamConfig.enabled && (
                      <div className="flex flex-col gap-2 pt-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-white/75">
                            {t("game:teams.teamCount", "Teams")}
                          </span>
                          <div className="flex gap-1">
                            {([2, 3, 4] as TeamCount[]).map((count) => (
                              <button
                                key={count}
                                type="button"
                                aria-pressed={teamConfig.teamCount === count}
                                onClick={() =>
                                  updateTeamConfig({ teamCount: count })
                                }
                                className={clsx(
                                  "min-w-9 cursor-pointer rounded-lg border px-2.5 py-1 text-xs font-black transition-all",
                                  teamConfig.teamCount === count
                                    ? "border-primary bg-primary text-slate-950 shadow-sm"
                                    : "border-white/15 bg-white/10 text-white/85 hover:bg-white/20",
                                )}
                              >
                                {count}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-white/75">
                            {t("game:teams.assignmentLabel", "Assign")}
                          </span>
                          <div className="flex gap-1">
                            {(["auto", "self"] as const).map((mode) => (
                              <button
                                key={mode}
                                type="button"
                                aria-pressed={teamConfig.assignment === mode}
                                onClick={() =>
                                  updateTeamConfig({ assignment: mode })
                                }
                                className={clsx(
                                  "cursor-pointer rounded-lg border px-2.5 py-1 text-xs font-bold transition-all",
                                  teamConfig.assignment === mode
                                    ? "border-primary bg-primary text-slate-950 shadow-sm"
                                    : "border-white/15 bg-white/10 text-white/85 hover:bg-white/20",
                                )}
                              >
                                {mode === "auto"
                                  ? t("game:teams.assignmentAuto", "Auto")
                                  : t(
                                      "game:teams.assignmentSelf",
                                      "Students Pick",
                                    )}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-white/75">
                            {t("game:teams.scoringLabel", "Scoring")}
                          </span>
                          <div className="flex gap-1">
                            {(["average", "total"] as const).map((scoring) => (
                              <button
                                key={scoring}
                                type="button"
                                aria-pressed={teamConfig.scoring === scoring}
                                onClick={() => updateTeamConfig({ scoring })}
                                className={clsx(
                                  "cursor-pointer rounded-lg border px-2.5 py-1 text-xs font-bold transition-all",
                                  teamConfig.scoring === scoring
                                    ? "border-primary bg-primary text-slate-950 shadow-sm"
                                    : "border-white/15 bg-white/10 text-white/85 hover:bg-white/20",
                                )}
                              >
                                {scoring === "average"
                                  ? t("game:teams.scoringAverage", "Average")
                                  : t("game:teams.scoringTotal", "Total")}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              <div className="flex flex-col gap-2.5">
                <label className="flex cursor-pointer items-center gap-3 text-sm font-semibold text-white select-none hover:text-white/90">
                  <div className="relative shrink-0">
                    <input
                      type="checkbox"
                      checked={isLimitEnabled}
                      onChange={(e) => {
                        setIsLimitEnabled(e.target.checked)
                        setStartIndexDraft(null)
                        setEndIndexDraft(null)

                        if (e.target.checked) {
                          const max = activeQuizQuestionCount || 1

                          if (startIndex < 1 || startIndex > max) {
                            setStartIndex(1)
                          }

                          if (endIndex < 1 || endIndex > max) {
                            setEndIndex(max)
                          }
                        }
                      }}
                      className="peer sr-only"
                    />
                    <div className="peer-checked:bg-primary peer-checked:border-primary h-5 w-9 rounded-full border border-white/20 bg-white/10 transition-all duration-200" />
                    <div className="absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white shadow transition-all duration-200 peer-checked:translate-x-4" />
                  </div>
                  <span>{t("manager:quizz.limitRange")}</span>
                </label>

                {isLimitEnabled && (
                  <div className="animate-in fade-in slide-in-from-top-1 flex items-center gap-1.5 pl-12 text-xs font-semibold text-white/95 duration-200">
                    <span>{t("manager:quizz.fromQuestion")}</span>
                    <input
                      type="number"
                      value={startIndexDraft ?? String(startIndex)}
                      onFocus={() => setStartIndexDraft(String(startIndex))}
                      onChange={(e) => {
                        const val = e.target.value
                        setStartIndexDraft(val)
                        const num = parseInt(val, 10)

                        if (Number.isFinite(num) && num >= 1) {
                          setStartIndex(num)
                        }
                      }}
                      onBlur={(e) => {
                        const max = activeQuizQuestionCount || 1
                        const parsed = parseInt(e.target.value, 10)
                        let start = Number.isFinite(parsed)
                          ? Math.max(1, Math.min(parsed, max))
                          : 1

                        if (start > endIndex && endIndex > 0) {
                          start = endIndex
                        }

                        setStartIndex(start)
                        setStartIndexDraft(null)
                      }}
                      className="focus:ring-primary w-14 rounded-lg border border-white/20 bg-white/10 p-1 text-center text-white focus:ring-1 focus:outline-none"
                      min={1}
                      max={activeQuizQuestionCount || 1}
                    />
                    <span>{t("manager:quizz.toQuestion")}</span>
                    <input
                      type="number"
                      value={endIndexDraft ?? String(endIndex)}
                      onFocus={() => setEndIndexDraft(String(endIndex))}
                      onChange={(e) => {
                        const val = e.target.value
                        setEndIndexDraft(val)
                        const num = parseInt(val, 10)

                        if (Number.isFinite(num) && num >= 1) {
                          setEndIndex(num)
                        }
                      }}
                      onBlur={(e) => {
                        const max = activeQuizQuestionCount || 1
                        const parsed = parseInt(e.target.value, 10)
                        let end = Number.isFinite(parsed)
                          ? Math.max(1, Math.min(parsed, max))
                          : max

                        if (end < startIndex) {
                          end = startIndex
                        }

                        setEndIndex(end)
                        setEndIndexDraft(null)
                      }}
                      className="focus:ring-primary w-14 rounded-lg border border-white/20 bg-white/10 p-1 text-center text-white focus:ring-1 focus:outline-none"
                      min={1}
                      max={activeQuizQuestionCount || 1}
                    />
                    <span className="text-[10px] font-normal text-white/50">
                      (max {activeQuizQuestionCount || 0})
                    </span>
                  </div>
                )}
                {isLimitEnabled && isRangeInvalid && (
                  <p className="mt-0.5 pl-7 text-[11px] font-semibold text-rose-400">
                    {t("errors:game.invalidRange")}
                  </p>
                )}
              </div>
            </div>

            {/* Mode-specific Options */}
            <div className="flex flex-col gap-2.5 border-t border-white/10 pt-2.5">
              {gameMode === "race" && (
                <div className="flex flex-col gap-2.5">
                  {/* Penalty Mode */}
                  <div className="flex flex-col gap-1">
                    <span className="text-xs font-semibold tracking-wider text-white/60 uppercase">
                      {t("game:race.modeLabel")}
                    </span>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          updateRaceOptions({ penaltyMode: "reset" })
                        }
                        className={clsx(
                          "flex cursor-pointer flex-col items-start gap-0.5 rounded-xl border p-2 text-left transition-all",
                          raceOptions.penaltyMode === "reset"
                            ? "border-rose-300/70 bg-rose-500/25 text-white shadow-md"
                            : "border-white/10 bg-white/5 text-white/75 hover:bg-white/10",
                        )}
                      >
                        <span className="flex items-center gap-1.5 text-xs font-black">
                          <RotateCcw className="size-3.5 shrink-0 text-rose-300" />
                          <span>{t("game:race.classicMode")}</span>
                        </span>
                        <span className="text-[10px] leading-snug text-white/70">
                          {t("game:race.classicDesc")}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          updateRaceOptions({ penaltyMode: "keep" })
                        }
                        className={clsx(
                          "flex cursor-pointer flex-col items-start gap-0.5 rounded-xl border p-2 text-left transition-all",
                          raceOptions.penaltyMode === "keep"
                            ? "border-emerald-300/70 bg-emerald-500/25 text-white shadow-md"
                            : "border-white/10 bg-white/5 text-white/75 hover:bg-white/10",
                        )}
                      >
                        <span className="flex items-center gap-1.5 text-xs font-black">
                          <Zap className="size-3.5 shrink-0 text-emerald-300" />
                          <span>{t("game:race.fastMode")}</span>
                        </span>
                        <span className="text-[10px] leading-snug text-white/70">
                          {t("game:race.fastDesc")}
                        </span>
                      </button>
                    </div>
                  </div>

                  {/* Winners */}
                  <div className="flex flex-col gap-1">
                    <span className="text-xs font-semibold tracking-wider text-white/60 uppercase">
                      {t("game:race.winnersLabel")}
                    </span>
                    <div className="grid grid-cols-4 gap-1.5">
                      {RACE_WINNER_OPTIONS.map((option) => {
                        const isSelected = raceOptions.winnerCount === option

                        return (
                          <button
                            key={String(option)}
                            type="button"
                            onClick={() =>
                              updateRaceOptions({ winnerCount: option })
                            }
                            className={clsx(
                              "cursor-pointer rounded-lg px-2 py-1 text-xs font-bold transition-all",
                              isSelected
                                ? "bg-amber-400 text-slate-950 shadow"
                                : "bg-white/10 text-white/75 hover:bg-white/15",
                            )}
                          >
                            {option === "all"
                              ? t("game:race.winnersAll")
                              : option}
                          </button>
                        )
                      })}
                    </div>
                  </div>

                  {/* Finish Goal */}
                  <div className="flex flex-col gap-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold tracking-wider text-white/60 uppercase">
                        {t("game:race.goalLabel")}
                      </span>
                      <input
                        type="number"
                        min={1}
                        max={200}
                        placeholder={t("game:lobby.autoPlaceholder", "Auto")}
                        aria-label={t("game:race.goalLabel")}
                        value={
                          raceGoalDraft ??
                          (raceOptions.goal === undefined
                            ? ""
                            : String(raceOptions.goal))
                        }
                        onFocus={() =>
                          setRaceGoalDraft(
                            raceOptions.goal === undefined
                              ? ""
                              : String(raceOptions.goal),
                          )
                        }
                        onChange={(e) => {
                          const raw = e.target.value
                          setRaceGoalDraft(raw)

                          if (raw.trim() === "") {
                            updateRaceOptions({ goal: undefined })

                            return
                          }

                          const parsed = parseInt(raw, 10)

                          if (Number.isFinite(parsed) && parsed >= 1) {
                            updateRaceOptions({
                              goal: Math.min(200, parsed),
                            })
                          }
                        }}
                        onBlur={(e) => {
                          const trimmed = e.target.value.trim()

                          if (trimmed === "") {
                            updateRaceOptions({ goal: undefined })
                          } else {
                            const parsed = parseInt(trimmed, 10)
                            updateRaceOptions({
                              goal: Number.isFinite(parsed)
                                ? Math.max(1, Math.min(200, parsed))
                                : undefined,
                            })
                          }

                          setRaceGoalDraft(null)
                        }}
                        className="focus:ring-primary w-20 rounded-lg border border-white/20 bg-white/10 px-2 py-1 text-center text-xs font-bold text-white placeholder-white/40 focus:ring-1 focus:outline-none"
                      />
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setRaceGoalDraft(null)
                          updateRaceOptions({ goal: undefined })
                        }}
                        className={clsx(
                          "cursor-pointer rounded-lg px-2.5 py-1.5 text-xs font-bold transition-all",
                          raceOptions.goal === undefined
                            ? "bg-amber-400 text-slate-950 shadow"
                            : "bg-white/10 text-white/75 hover:bg-white/15",
                        )}
                      >
                        {t("game:race.goalAuto", { count: autoRaceGoalCount })}
                      </button>
                      {RACE_GOAL_PRESETS.map((preset) => {
                        const isSelected = raceOptions.goal === preset

                        return (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => {
                              setRaceGoalDraft(null)
                              updateRaceOptions({ goal: preset })
                            }}
                            className={clsx(
                              "cursor-pointer rounded-lg px-2.5 py-1.5 text-xs font-bold tabular-nums transition-all",
                              isSelected
                                ? "bg-amber-400 text-slate-950 shadow"
                                : "bg-white/10 text-white/75 hover:bg-white/15",
                            )}
                          >
                            {preset}
                          </button>
                        )
                      })}
                    </div>
                  </div>

                  {/* Prompt Direction */}
                  <div className="flex flex-col gap-1">
                    <span className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-white/60 uppercase">
                      <ArrowLeftRight className="size-3.5 shrink-0" />
                      <span>{t("game:race.directionLabel")}</span>
                    </span>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          updateRaceOptions({ direction: "normal" })
                        }
                        className={clsx(
                          "cursor-pointer rounded-lg px-2.5 py-1 text-xs font-bold transition-all",
                          !isReverseAllowed || raceOptions.direction === "normal"
                            ? "bg-amber-400 text-slate-950 shadow"
                            : "bg-white/10 text-white/75 hover:bg-white/15",
                        )}
                      >
                        {t("game:race.directionNormal")}
                      </button>
                      <button
                        type="button"
                        disabled={!isReverseAllowed}
                        onClick={() =>
                          updateRaceOptions({ direction: "reversed" })
                        }
                        className={clsx(
                          "rounded-lg px-2.5 py-1 text-xs font-bold transition-all",
                          !isReverseAllowed &&
                            "cursor-not-allowed bg-white/5 text-white/35",
                          isReverseAllowed &&
                            raceOptions.direction === "reversed" &&
                            "cursor-pointer bg-sky-400 text-slate-950 shadow",
                          isReverseAllowed &&
                            raceOptions.direction !== "reversed" &&
                            "cursor-pointer bg-white/10 text-white/75 hover:bg-white/15",
                        )}
                      >
                        {t("game:race.directionReversed")}
                      </button>
                    </div>
                    {!isReverseAllowed && (
                      <p className="text-[11px] leading-snug text-amber-200/80">
                        {t("game:race.directionReversedHint")}
                      </p>
                    )}
                  </div>

                  {/* Shuffled Choices Hint */}
                  <p className="flex items-center gap-1.5 text-[11px] leading-snug text-white/65">
                    <Shuffle className="size-3.5 shrink-0 text-white/50" />
                    <span>{t("game:race.shuffledChoicesHint")}</span>
                  </p>
                </div>
              )}

              {gameMode === "versus" && (
                <>
                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-semibold tracking-wider text-white/60 uppercase">
                      🎮 {t("game:lobby.minigameModeLabel", "Mini-Game Mode")}
                    </span>
                    <select
                      value={minigameSelection}
                      onChange={(e) => setMinigameSelection(e.target.value)}
                      className="focus:border-primary focus:ring-primary w-full rounded-xl border border-white/20 bg-slate-900/70 px-3 py-2 text-sm font-semibold text-white focus:ring-1 focus:outline-none"
                    >
                      <option value="none">
                        {t("game:lobby.minigameNone", "None (Classic)")}
                      </option>
                      <option
                        value="random"
                        disabled={partyMixGames.length === 0}
                      >
                        {partyMixGames.length > 0
                          ? t("game:lobby.partyMixCount", {
                              defaultValue: "Party Mix (Random · {{count}})",
                              count: partyMixGames.length,
                            })
                          : t("game:lobby.partyMix", "Party Mix (Random)")}
                      </option>
                      {versusGames.map((game) => (
                        <option key={game.id} value={game.id}>
                          {game.icon ? `${game.icon} ${game.name}` : game.name}
                        </option>
                      ))}
                    </select>
                  </label>

                  {versusGames.length === 0 && (
                    <p className="text-[11px] leading-snug text-amber-200/80">
                      {t(
                        "game:lobby.noVersusMinigames",
                        "No Versus mini-games installed yet. Classic mode is ready; Party Mix will skip mini-games until one is added.",
                      )}
                    </p>
                  )}

                  {versusGames.length > 0 &&
                    partyMixGames.length === 0 &&
                    minigameSelection === "random" && (
                      <p className="text-[11px] leading-snug text-amber-200/80">
                        {t(
                          "game:lobby.noPartyMixMinigames",
                          "No Party Mix games installed yet. Pick a dedicated game above or Classic mode.",
                        )}
                      </p>
                    )}

                  {minigameSelection !== "none" && (
                    <div className="animate-in fade-in slide-in-from-top-1 flex flex-col gap-3 rounded-xl border border-white/10 bg-black/20 p-3 duration-200">
                      <div className="flex flex-col gap-1.5">
                        <span className="text-[10px] font-bold tracking-wider text-white/50 uppercase">
                          {t("game:lobby.triggerModeLabel", "Trigger")}
                        </span>
                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setMinigameTrigger("every-n-questions")
                            }
                            className={clsx(
                              "cursor-pointer rounded-lg px-2 py-1.5 text-[11px] font-bold transition-all",
                              minigameTrigger === "every-n-questions"
                                ? "bg-primary text-white shadow"
                                : "bg-white/10 text-white/70 hover:bg-white/15",
                            )}
                          >
                            {t("game:lobby.triggerEveryN", "Every N Questions")}
                          </button>
                          <button
                            type="button"
                            onClick={() => setMinigameTrigger("class-sprint")}
                            className={clsx(
                              "cursor-pointer rounded-lg px-2 py-1.5 text-[11px] font-bold transition-all",
                              minigameTrigger === "class-sprint"
                                ? "bg-amber-500 text-slate-950 shadow"
                                : "bg-white/10 text-white/70 hover:bg-white/15",
                            )}
                          >
                            {t(
                              "game:lobby.triggerSprint",
                              "Timed Class-Goal Sprint",
                            )}
                          </button>
                        </div>
                      </div>

                      {minigameTrigger === "every-n-questions" ? (
                        <label className="flex items-center justify-between gap-2 text-xs font-semibold text-white/90">
                          <span>
                            {t(
                              "game:lobby.everyNQuestionsLabel",
                              "Every N questions",
                            )}
                          </span>
                          <input
                            type="number"
                            min={1}
                            value={
                              everyNQuestionsDraft ?? String(everyNQuestions)
                            }
                            onFocus={() =>
                              setEveryNQuestionsDraft(String(everyNQuestions))
                            }
                            onChange={(e) => {
                              const raw = e.target.value
                              setEveryNQuestionsDraft(raw)
                              const parsed = parseInt(raw, 10)

                              if (Number.isFinite(parsed) && parsed >= 1) {
                                setEveryNQuestions(parsed)
                              }
                            }}
                            onBlur={(e) => {
                              const parsed = parseInt(e.target.value, 10)
                              setEveryNQuestions(
                                Number.isFinite(parsed) && parsed >= 1
                                  ? parsed
                                  : 1,
                              )
                              setEveryNQuestionsDraft(null)
                            }}
                            className="focus:ring-primary w-16 rounded-lg border border-white/20 bg-white/10 p-1 text-center text-white focus:ring-1 focus:outline-none"
                          />
                        </label>
                      ) : (
                        <div className="flex flex-col gap-2 text-xs font-semibold text-white/90">
                          <label className="flex items-center justify-between gap-2">
                            <span>
                              {t(
                                "game:lobby.sprintDurationLabel",
                                "Duration (sec)",
                              )}
                            </span>
                            <input
                              type="number"
                              min={10}
                              value={
                                sprintDurationDraft ?? String(sprintDurationSec)
                              }
                              onFocus={() =>
                                setSprintDurationDraft(
                                  String(sprintDurationSec),
                                )
                              }
                              onChange={(e) => {
                                const raw = e.target.value
                                setSprintDurationDraft(raw)
                                const parsed = parseInt(raw, 10)

                                if (Number.isFinite(parsed) && parsed >= 10) {
                                  setSprintDurationSec(parsed)
                                }
                              }}
                              onBlur={(e) => {
                                const parsed = parseInt(e.target.value, 10)
                                setSprintDurationSec(
                                  Number.isFinite(parsed)
                                    ? Math.max(10, parsed)
                                    : 60,
                                )
                                setSprintDurationDraft(null)
                              }}
                              className="focus:ring-primary w-18 rounded-lg border border-white/20 bg-white/10 p-1 text-center text-white focus:ring-1 focus:outline-none"
                            />
                          </label>

                          <label className="flex items-center justify-between gap-2">
                            <span>
                              {t(
                                "game:lobby.sprintGoalLabel",
                                "Goal (blank = auto)",
                              )}
                            </span>
                            <input
                              type="number"
                              min={0}
                              placeholder={t(
                                "game:lobby.autoPlaceholder",
                                "Auto",
                              )}
                              value={sprintGoal}
                              onChange={(e) => setSprintGoal(e.target.value)}
                              className="focus:ring-primary w-18 rounded-lg border border-white/20 bg-white/10 p-1 text-center text-white placeholder-white/40 focus:ring-1 focus:outline-none"
                            />
                          </label>

                          {timeLimitMin !== null ? (
                            <div className="flex items-center justify-between gap-2">
                              <span>
                                {t(
                                  "game:lobby.totalRoundsLabel",
                                  "Rounds (0 = endless)",
                                )}
                              </span>
                              <span className="rounded-lg border border-amber-300/30 bg-amber-400/15 px-2 py-1 text-[11px] font-bold text-amber-200">
                                {t(
                                  "game:lobby.roundsUntilTimer",
                                  "Until timer ends",
                                )}
                              </span>
                            </div>
                          ) : (
                            <label className="flex items-center justify-between gap-2">
                              <span>
                                {t(
                                  "game:lobby.totalRoundsLabel",
                                  "Rounds (0 = endless)",
                                )}
                              </span>
                              <input
                                type="number"
                                min={0}
                                value={totalRoundsDraft ?? String(totalRounds)}
                                onFocus={() =>
                                  setTotalRoundsDraft(String(totalRounds))
                                }
                                onChange={(e) => {
                                  const raw = e.target.value
                                  setTotalRoundsDraft(raw)
                                  const parsed = parseInt(raw, 10)

                                  if (Number.isFinite(parsed) && parsed >= 0) {
                                    setTotalRounds(parsed)
                                  }
                                }}
                                onBlur={(e) => {
                                  const parsed = parseInt(e.target.value, 10)
                                  setTotalRounds(
                                    Number.isFinite(parsed) && parsed >= 0
                                      ? parsed
                                      : 0,
                                  )
                                  setTotalRoundsDraft(null)
                                }}
                                className="focus:ring-primary w-18 rounded-lg border border-white/20 bg-white/10 p-1 text-center text-white focus:ring-1 focus:outline-none"
                              />
                            </label>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {selectedVersusManifest?.settings &&
                    selectedVersusManifest.settings.length > 0 && (
                      <MinigameSettingsPanel
                        manifest={selectedVersusManifest}
                        values={
                          gameSettingsById[selectedVersusManifest.id] ?? {}
                        }
                        onChange={(settingId, value) =>
                          setGameSetting(
                            selectedVersusManifest.id,
                            settingId,
                            value,
                          )
                        }
                      />
                    )}
                </>
              )}

              {gameMode === "practice" && (
                <>
                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-semibold tracking-wider text-white/60 uppercase">
                      🖥️ {t("game:lobby.projectorGameLabel", "Projector Game")}
                    </span>
                    <select
                      value={practiceMinigameId}
                      onChange={(e) => setPracticeMinigameId(e.target.value)}
                      className="focus:border-primary focus:ring-primary w-full rounded-xl border border-white/20 bg-slate-900/70 px-3 py-2 text-sm font-semibold text-white focus:ring-1 focus:outline-none"
                    >
                      <option value="">
                        {t("game:lobby.projectorNone", "None (Progress List)")}
                      </option>
                      {practiceGames.map((game) => (
                        <option key={game.id} value={game.id}>
                          {game.icon ? `${game.icon} ${game.name}` : game.name}
                        </option>
                      ))}
                    </select>
                  </label>

                  {practiceGames.length === 0 && (
                    <p className="text-[11px] leading-snug text-white/55">
                      {t(
                        "game:lobby.noPracticeMinigames",
                        "No Practice projector games installed yet.",
                      )}
                    </p>
                  )}

                  {selectedPracticeManifest?.settings &&
                    selectedPracticeManifest.settings.length > 0 && (
                      <MinigameSettingsPanel
                        manifest={selectedPracticeManifest}
                        values={
                          gameSettingsById[selectedPracticeManifest.id] ?? {}
                        }
                        onChange={(settingId, value) =>
                          setGameSetting(
                            selectedPracticeManifest.id,
                            settingId,
                            value,
                          )
                        }
                      />
                    )}
                </>
              )}
            </div>

            {/* Poll Class Button */}
            <div className="border-t border-white/10 pt-2.5">
              <button
                type="button"
                onClick={() => setPollModalOpen(true)}
                className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-amber-300/35 bg-amber-400/15 px-4 py-2 text-sm font-bold text-amber-100 transition-all hover:bg-amber-400/25 active:scale-[0.98]"
              >
                <BarChart3 className="size-4 text-amber-300" />
                <span>{t("game:lobby.pollClass", "Poll Class")}</span>
                {lobbyPoll && (
                  <span className="size-2 animate-pulse rounded-full bg-emerald-400" />
                )}
              </button>
            </div>

            {/* Audio Volume Control */}
            <div className="flex flex-col gap-1.5 border-t border-white/10 pt-2.5">
              <div className="flex items-center justify-between text-xs font-semibold tracking-wider text-white/60 uppercase">
                <span>{t("game:lobby.audioVolumeLabel", "Audio Volume")}</span>
                <span className="text-white/80 tabular-nums">
                  {isMuted
                    ? t("game:lobby.muted", "Muted")
                    : `${Math.round(effectiveVolume * 100)}%`}
                </span>
              </div>
              <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-black/20 px-3 py-2">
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
                    "flex size-8 shrink-0 items-center justify-center rounded-lg transition-colors",
                    isMuted
                      ? "bg-rose-500/20 text-rose-300 hover:bg-rose-500/30"
                      : "bg-white/10 text-white hover:bg-white/20",
                  )}
                >
                  {(() => {
                    if (isMuted) {
                      return <VolumeX className="size-5" />
                    }

                    if (effectiveVolume < 0.5) {
                      return <Volume1 className="size-5" />
                    }

                    return <Volume2 className="size-5" />
                  })()}
                </button>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={Math.round(effectiveVolume * 100)}
                  onChange={(e) => setVolume(Number(e.target.value) / 100)}
                  aria-label={t("game:lobby.audioVolumeLabel", "Audio Volume")}
                  className="accent-primary h-2 w-full cursor-pointer rounded-lg bg-white/20"
                />
              </div>
            </div>

          </div>

          {/* Start Game Action (pinned above fold) */}
          <div className="flex shrink-0 flex-col items-center border-t border-white/10 pt-3">
            <button
              type="button"
              onClick={handleStartGame}
              disabled={isRangeInvalid || isStarting}
              className={clsx(
                "flex w-full items-center justify-center gap-1.5 rounded-xl py-3 text-lg font-extrabold shadow-lg transition-all duration-300 hover:scale-[1.01] active:scale-95",
                (isRangeInvalid || isStarting) &&
                  "cursor-not-allowed bg-white/10 text-white/30 shadow-none",
                !isRangeInvalid &&
                  !isStarting &&
                  gameMode === "practice" &&
                  "bg-emerald-600 text-white shadow-emerald-600/20 hover:bg-emerald-500",
                !isRangeInvalid &&
                  !isStarting &&
                  gameMode === "race" &&
                  "bg-amber-500 text-slate-950 shadow-amber-500/20 hover:bg-amber-400",
                !isRangeInvalid &&
                  !isStarting &&
                  gameMode === "versus" &&
                  "bg-primary shadow-primary/20 text-slate-950 hover:brightness-110",
              )}
            >
              🚀 {t("manager:quizz.startGame")}
            </button>
          </div>
        </div>
      </div>

      {/* Change Quiz Modal */}
      <AlertDialog.Root
        open={changeQuizOpen}
        onOpenChange={handleChangeQuizOpenChange}
      >
        <AlertDialog.Portal>
          <AlertDialog.Overlay className="animate-fade-in fixed inset-0 z-50 bg-black/70 backdrop-blur-sm transition-all" />
          <AlertDialog.Content
            ref={modalRef}
            className="animate-scale-in fixed top-1/2 left-1/2 z-50 flex h-[600px] max-h-[85vh] w-[calc(100%-2rem)] max-w-3xl -translate-x-1/2 -translate-y-1/2 flex-col rounded-2xl border border-gray-100 bg-white p-6 shadow-2xl"
          >
            <div className="mb-4 flex items-center justify-between border-b border-gray-100 pb-3">
              <AlertDialog.Title className="text-2xl font-bold text-gray-900">
                📚 {t("manager:quizz.changeQuizz", "Change Quiz")}
              </AlertDialog.Title>
              <AlertDialog.Description className="sr-only">
                {t(
                  "game:lobby.changeQuizDescription",
                  "Select a quiz from your library to load into this lobby.",
                )}
              </AlertDialog.Description>
              <button
                type="button"
                aria-label={t("common:close", "Close")}
                onClick={() => handleChangeQuizOpenChange(false)}
                className="rounded-full p-1.5 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600"
              >
                <X className="size-6" />
              </button>
            </div>

            <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden md:flex-row md:gap-6">
              {/* Folder Sidebar */}
              <div className="flex max-h-36 w-full shrink-0 flex-col gap-3 overflow-y-auto border-b border-gray-100 pb-3 select-none md:max-h-none md:w-52 md:gap-4 md:border-r md:border-b-0 md:pr-4 md:pb-0">
                <div className="flex flex-col gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSelectedFolder("all")}
                    className={clsx(
                      "flex w-full items-center gap-2.5 rounded-xl border px-3 py-2 text-sm transition-all duration-200",
                      selectedFolder === "all"
                        ? "border-primary bg-primary/5 text-primary font-bold"
                        : "border-transparent text-gray-600 hover:bg-gray-50 hover:text-gray-900",
                    )}
                  >
                    <FolderOpen className="size-4 shrink-0" />
                    <span className="truncate">
                      {t("manager:sidebar.allQuizzes")}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSelectedFolder("favorites")}
                    className={clsx(
                      "flex w-full items-center gap-2.5 rounded-xl border px-3 py-2 text-sm transition-all duration-200",
                      selectedFolder === "favorites"
                        ? "border-primary bg-primary/5 text-primary font-bold"
                        : "border-transparent text-gray-600 hover:bg-gray-50 hover:text-gray-900",
                    )}
                  >
                    <FolderHeart className="size-4 shrink-0" />
                    <span className="truncate">
                      {t("manager:sidebar.favorites")}
                    </span>
                  </button>
                </div>

                {folders.length > 0 && (
                  <div className="flex flex-col gap-2">
                    <div className="px-3 text-[10px] font-bold tracking-wider text-gray-400 uppercase">
                      {t("manager:sidebar.yourFolders")}
                    </div>
                    <div className="flex flex-col gap-1">
                      {buildFolderTree(folders).map((node) =>
                        renderFolderButton(node, 0),
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Quiz List & Search */}
              <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                {/* Search Bar */}
                <div className="relative mb-3">
                  <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-gray-400" />
                  <input
                    type="text"
                    placeholder={t("manager:quizz.search")}
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="focus:border-primary focus:ring-primary w-full rounded-xl border border-gray-200 bg-white py-2 pr-10 pl-9.5 text-sm placeholder-gray-400 transition-all focus:ring-1 focus:outline-none"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      aria-label={t("common:close", "Close")}
                      onClick={() => setSearchQuery("")}
                      className="absolute top-1/2 right-3 -translate-y-1/2 rounded-full p-0.5 text-gray-400 hover:bg-gray-100 hover:text-gray-600"
                    >
                      <X className="size-3.5" />
                    </button>
                  )}
                </div>

                {/* Quizzes List */}
                <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto pr-1">
                  {filteredQuizzes.map((quizz) => {
                    const hasMismatch = Boolean(quizz.hasMismatch)
                    const isCurrentActive = quizz.id === activeQuizzId

                    return (
                      <button
                        key={quizz.id}
                        type="button"
                        onClick={() => handleQuizChange(quizz.id)}
                        className={clsx(
                          "flex w-full cursor-pointer items-center justify-between rounded-xl border p-4 text-left transition-all duration-200 select-none",
                          hasMismatch &&
                            "border-rose-100 bg-rose-50/50 opacity-75 hover:border-rose-300 hover:opacity-100",
                          !hasMismatch &&
                            isCurrentActive &&
                            "border-primary bg-primary/5 ring-primary shadow-sm ring-1",
                          !hasMismatch &&
                            !isCurrentActive &&
                            "hover:border-primary/50 border-gray-200 bg-white hover:bg-gray-50",
                        )}
                      >
                        <div className="flex min-w-0 flex-1 flex-col gap-1 pr-4">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="truncate font-semibold text-gray-900">
                              {quizz.subject}
                            </span>
                            <span className="shrink-0 rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-500">
                              {t("manager:quizz.questionsCount", {
                                count: quizz.questionCount ?? 0,
                              })}
                            </span>
                            {isCurrentActive && (
                              <span className="bg-primary shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wider text-slate-950 uppercase">
                                {t("common:active", "Active")}
                              </span>
                            )}
                          </div>
                          {hasMismatch && (
                            <span className="mt-1 text-xs font-medium text-rose-600">
                              ⚠️ {t("manager:quizz.mismatchBadge")} —{" "}
                              {t("manager:quizz.mismatchTooltip")}
                            </span>
                          )}
                        </div>

                        <div
                          className={clsx(
                            "flex size-6 shrink-0 items-center justify-center rounded-full border transition-all duration-200",
                            isCurrentActive
                              ? "bg-primary border-primary"
                              : "border-gray-300",
                          )}
                        >
                          {isCurrentActive && (
                            <Check className="size-4 stroke-[3.5] text-slate-950" />
                          )}
                        </div>
                      </button>
                    )
                  })}

                  {filteredQuizzes.length === 0 && (
                    <div className="py-12 text-center text-gray-500">
                      <p className="text-sm font-medium">
                        {t("manager:quizz.notFound")}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="mt-4 flex justify-end border-t border-gray-100 pt-4">
              <AlertDialog.Cancel asChild>
                <button
                  onClick={() => handleChangeQuizOpenChange(false)}
                  className="rounded-xl border border-gray-300 bg-white px-5 py-2.5 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50"
                >
                  {t("common:close", "Close")}
                </button>
              </AlertDialog.Cancel>
            </div>
          </AlertDialog.Content>
        </AlertDialog.Portal>
      </AlertDialog.Root>

      {/* Remove Player Confirmation Modal */}
      <KickConfirmDialog
        open={playerToRemove !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPlayerToRemove(null)
          }
        }}
        title={t("manager:removePlayerTitle", "Remove Player?")}
        description={t("manager:removePlayerDescription", {
          defaultValue:
            "Are you sure you want to remove {{username}} from the game?",
          username: playerToRemove?.username,
        })}
        confirmLabel={t("manager:removeConfirmLabel", "Remove")}
        onConfirm={() => {
          if (playerToRemove && gameId) {
            socket.emit(EVENTS.MANAGER.KICK_PLAYER, {
              gameId,
              playerId: playerToRemove.id,
            })
          }

          setPlayerToRemove(null)
        }}
      />

      {/* Lobby Poll Modal */}
      <LobbyPollModal
        open={pollModalOpen}
        onOpenChange={setPollModalOpen}
        versusGames={versusGames}
        partyMixCount={partyMixGames.length}
        onStartPoll={handleStartPoll}
      />
    </section>
  )
}

export default Room

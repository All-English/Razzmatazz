import { EVENTS } from "@razzia/common/constants"
import Leaderboard from "@razzia/web/features/game/components/states/Leaderboard"
import MinigameHost from "@razzia/web/features/game/components/states/MinigameHost"
import MinigameIntro from "@razzia/web/features/game/components/states/MinigameIntro"
import MinigamePlayer from "@razzia/web/features/game/components/states/MinigamePlayer"
import MinigameSummary from "@razzia/web/features/game/components/states/MinigameSummary"
import PlayerFinished from "@razzia/web/features/game/components/states/PlayerFinished"
import Podium from "@razzia/web/features/game/components/states/Podium"
import PracticeDashboard from "@razzia/web/features/game/components/states/PracticeDashboard"
import Question from "@razzia/web/features/game/components/states/Question"
import RaceProgress from "@razzia/web/features/game/components/states/RaceProgress"
import Responses from "@razzia/web/features/game/components/states/Responses"
import Result from "@razzia/web/features/game/components/states/Result"
import Room from "@razzia/web/features/game/components/states/Room"
import SentenceBuilder from "@razzia/web/features/game/components/states/SentenceBuilder"
import SprintProgress from "@razzia/web/features/game/components/states/SprintProgress"
import Start from "@razzia/web/features/game/components/states/Start"
import Wait from "@razzia/web/features/game/components/states/Wait"

import { STATUS } from "@razzia/common/types/game/status"

export const ANSWERS_COLORS = [
  "bg-[#B45309] text-white",
  "bg-[#0369A1] text-white",
  "bg-[#0F766E] text-white",
  "bg-[#BE185D] text-white",
]

export const ANSWERS_LABELS = ["A", "B", "C", "D"]

export const GAME_STATES = {
  status: {
    name: STATUS.WAIT,
    data: { text: "Waiting for the players" },
  },
  question: {
    current: 1,
    total: null,
  },
}

export const GAME_STATE_COMPONENTS = {
  [STATUS.BUILD_SENTENCE]: SentenceBuilder,
  [STATUS.SHOW_QUESTION]: Question,
  [STATUS.WAIT]: Wait,
  [STATUS.SHOW_START]: Start,
  [STATUS.SHOW_RESULT]: Result,
  [STATUS.FINISHED]: PlayerFinished,
  [STATUS.MINIGAME_INTRO]: MinigameIntro,
  [STATUS.MINIGAME_ACTIVE]: MinigamePlayer,
  [STATUS.MINIGAME_SUMMARY]: MinigameSummary,
}

export const GAME_STATE_COMPONENTS_MANAGER = {
  ...GAME_STATE_COMPONENTS,
  [STATUS.SHOW_ROOM]: Room,
  [STATUS.SHOW_RESPONSES]: Responses,
  [STATUS.SHOW_LEADERBOARD]: Leaderboard,
  [STATUS.FINISHED]: Podium,
  [STATUS.PRACTICE_PROGRESS]: PracticeDashboard,
  [STATUS.SPRINT_PROGRESS]: SprintProgress,
  [STATUS.RACE_PROGRESS]: RaceProgress,
  [STATUS.MINIGAME_INTRO]: MinigameIntro,
  [STATUS.MINIGAME_ACTIVE]: MinigameHost,
  [STATUS.MINIGAME_SUMMARY]: MinigameSummary,
}

export const SFX = {
  ANSWERS: {
    MUSIC: "/sounds/answersMusic.mp3",
    SOUND: "/sounds/answersSound.mp3",
  },
  PODIUM: {
    THREE: "/sounds/three.mp3",
    SECOND: "/sounds/second.mp3",
    FIRST: "/sounds/first.mp3",
    SNARE_ROLL: "/sounds/snearRoll.mp3",
  },
  RESULTS_SOUND: "/sounds/results.mp3",
  SHOW_SOUND: "/sounds/show.mp3",
  BOUMP_SOUND: "/sounds/boump.mp3",
} as const

export const MANAGER_SKIP_EVENTS = {
  [STATUS.BUILD_SENTENCE]: EVENTS.MANAGER.ABORT_QUIZ,
  [STATUS.SHOW_RESPONSES]: EVENTS.MANAGER.SHOW_LEADERBOARD,
  [STATUS.SHOW_LEADERBOARD]: EVENTS.MANAGER.NEXT_QUESTION,
  [STATUS.FINISHED]: EVENTS.MANAGER.PLAY_AGAIN,
  [STATUS.MINIGAME_INTRO]: EVENTS.MINIGAME.SKIP,
  [STATUS.MINIGAME_ACTIVE]: EVENTS.MINIGAME.SKIP,
  [STATUS.MINIGAME_SUMMARY]: EVENTS.MINIGAME.CONTINUE,
} as const satisfies Partial<
  Record<keyof typeof GAME_STATE_COMPONENTS_MANAGER, string>
>

export function isKeyOf<T extends object>(
  obj: T,
  key: string,
): key is keyof T & string {
  return key in obj
}

export const MANAGER_SKIP_BTN = {
  [STATUS.SHOW_ROOM]: null,
  [STATUS.SHOW_START]: null,
  [STATUS.SHOW_QUESTION]: null,
  [STATUS.BUILD_SENTENCE]: "common:skip",
  [STATUS.SHOW_RESULT]: null,
  [STATUS.SHOW_RESPONSES]: "common:next",
  [STATUS.SHOW_LEADERBOARD]: "common:next",
  [STATUS.FINISHED]: "game:playAgain",
  [STATUS.WAIT]: null,
  [STATUS.PRACTICE_PROGRESS]: null,
  [STATUS.SPRINT_PROGRESS]: null,
  [STATUS.RACE_PROGRESS]: null,
  [STATUS.MINIGAME_INTRO]: "common:skip",
  [STATUS.MINIGAME_ACTIVE]: "common:skip",
  [STATUS.MINIGAME_SUMMARY]: null,
}

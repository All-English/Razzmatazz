import { EVENTS, MAX_ANSWERS } from "@razzia/common/constants"
import type { ClientToServerEvents } from "@razzia/common/types/game/socket"
import { z } from "zod"

const nonEmptyString = z.string().min(1)
const stringIdArray = z.array(nonEmptyString)
const gameIdObject = z.object({ gameId: nonEmptyString })
const optionalGameIdObject = z.object({ gameId: z.string().optional() })
const sandboxIdObject = z.object({ sandboxId: nonEmptyString })
const noPayload = z.undefined()
const gameModeSchema = z.enum(["versus", "practice"])
const minigameSettingsValuesSchema = z.record(
  z.string(),
  z.union([z.string(), z.number(), z.boolean()]),
)

const minigameSessionOptionsSchema = z.object({
  selection: z.string(),
  trigger: z.enum(["every-n-questions", "class-sprint"]),
  everyNQuestions: z.number().int().optional(),
  sprintDurationSec: z.number().int().optional(),
  sprintGoal: z.number().int().optional(),
  totalRounds: z.number().int().optional(),
  practiceMinigameId: z.string().optional(),
  gameSettings: minigameSettingsValuesSchema.optional(),
})

const minigameActionMessageSchema = z.object({
  gameId: z.string().optional(),
  data: z.object({
    type: nonEmptyString,
    payload: z.unknown().optional(),
  }),
})

const answerIdsSchema = z
  .array(
    z
      .number()
      .int()
      .min(0)
      .max(MAX_ANSWERS - 1),
  )
  .min(1)
  .max(MAX_ANSWERS)

const hasSubmissionPayload = (data: {
  submittedSentence?: string
  submittedChunks?: string[]
  answerIds?: number[]
}): boolean =>
  (data.answerIds !== undefined && data.answerIds.length > 0) ||
  data.submittedSentence !== undefined ||
  (data.submittedChunks !== undefined && data.submittedChunks.length > 0)

const answerSubmissionMessageSchema = z.object({
  gameId: z.string().optional(),
  data: z
    .object({
      submittedSentence: z.string().optional(),
      submittedChunks: z.array(z.string()).optional(),
      answerIds: answerIdsSchema.optional(),
    })
    .refine(hasSubmissionPayload, {
      message: "Submission must include answerIds or sentence data",
    }),
})

const indexedSubmissionMessageSchema = z.object({
  gameId: z.string().optional(),
  data: z
    .object({
      questionIndex: z.number().int().min(0),
      submittedSentence: z.string().optional(),
      submittedChunks: z.array(z.string()).optional(),
      answerIds: answerIdsSchema.optional(),
    })
    .refine(hasSubmissionPayload, {
      message: "Submission must include answerIds or sentence data",
    }),
})

export type ValidatedClientEvent = Exclude<
  keyof ClientToServerEvents,
  "disconnect"
>

export const clientEventValidators: Record<ValidatedClientEvent, z.ZodType> = {
  // Game actions
  [EVENTS.GAME.CREATE]: nonEmptyString,

  // Manager actions
  [EVENTS.MANAGER.AUTH]: z.union([
    z.string(),
    z.object({
      syncCode: nonEmptyString,
      pin: z.string().optional(),
    }),
  ]),
  [EVENTS.MANAGER.RECONNECT]: gameIdObject,
  [EVENTS.MANAGER.LEAVE]: gameIdObject,
  [EVENTS.MANAGER.KICK_PLAYER]: z.object({
    gameId: nonEmptyString,
    playerId: nonEmptyString,
  }),
  [EVENTS.MANAGER.START_GAME]: z.object({
    gameId: z.string().optional(),
    mode: gameModeSchema.optional(),
    options: z
      .object({
        startIndex: z.number().int().optional(),
        endIndex: z.number().int().optional(),
        shuffle: z.boolean().optional(),
        easyMode: z.boolean().optional(),
        timeLimitSec: z.number().int().positive().max(86_400).optional(),
        minigame: minigameSessionOptionsSchema.optional(),
      })
      .optional(),
  }),
  [EVENTS.MANAGER.ABORT_QUIZ]: optionalGameIdObject,
  [EVENTS.MANAGER.NEXT_QUESTION]: optionalGameIdObject,
  [EVENTS.MANAGER.SHOW_LEADERBOARD]: optionalGameIdObject,
  [EVENTS.MANAGER.GET_CONFIG]: noPayload,
  [EVENTS.MANAGER.LOGOUT]: noPayload,
  [EVENTS.MANAGER.EXIT_GAME]: gameIdObject,
  [EVENTS.MANAGER.END_GAME_EARLY]: gameIdObject,
  [EVENTS.MANAGER.PLAY_AGAIN]: gameIdObject,
  [EVENTS.MANAGER.CHANGE_QUIZ]: z.object({
    gameId: z.string().optional(),
    quizzId: nonEmptyString,
  }),
  [EVENTS.MANAGER.CREATE_FOLDER]: nonEmptyString,
  [EVENTS.MANAGER.DELETE_FOLDER]: nonEmptyString,
  [EVENTS.MANAGER.RENAME_FOLDER]: z.object({
    oldName: nonEmptyString,
    newName: nonEmptyString,
  }),
  [EVENTS.MANAGER.START_POLL]: z.object({
    gameId: z.string().optional(),
    data: z.object({
      kind: z.enum(["mode", "minigame"]),
      title: z.string(),
      options: z
        .array(
          z.object({
            id: nonEmptyString,
            label: nonEmptyString,
          }),
        )
        .min(2)
        .max(12),
    }),
  }),
  [EVENTS.MANAGER.CLOSE_POLL]: optionalGameIdObject,
  [EVENTS.MANAGER.SET_ROOM_LOCK]: z.object({
    gameId: z.string().optional(),
    locked: z.boolean(),
  }),

  // Quizz actions
  [EVENTS.QUIZZ.GET]: nonEmptyString,
  [EVENTS.QUIZZ.SAVE]: z.record(z.string(), z.unknown()),
  [EVENTS.QUIZZ.UPDATE]: z
    .object({
      id: nonEmptyString,
    })
    .loose(),
  [EVENTS.QUIZZ.DELETE]: nonEmptyString,
  [EVENTS.QUIZZ.MOVE]: z.object({
    ids: stringIdArray,
    folder: z.string(),
  }),
  [EVENTS.QUIZZ.TOGGLE_FAVORITE]: stringIdArray,
  [EVENTS.QUIZZ.SOFT_DELETE]: stringIdArray,
  [EVENTS.QUIZZ.RESTORE]: stringIdArray,
  [EVENTS.QUIZZ.PERMANENT_DELETE]: stringIdArray,
  [EVENTS.QUIZZ.DUPLICATE]: nonEmptyString,
  [EVENTS.QUIZZ.COMBINE]: z.object({
    ids: stringIdArray,
    subject: z.string(),
    folder: z.string().optional(),
  }),

  // Results actions
  [EVENTS.RESULTS.GET]: nonEmptyString,
  [EVENTS.RESULTS.DELETE]: nonEmptyString,

  // Player actions
  [EVENTS.PLAYER.CHECK_PIN]: z.string(),
  [EVENTS.PLAYER.JOIN]: z.string(),
  [EVENTS.PLAYER.LOGIN]: z.object({
    gameId: z.string().optional(),
    data: z.object({
      username: z.string(),
    }),
  }),
  [EVENTS.PLAYER.RECONNECT]: gameIdObject,
  [EVENTS.PLAYER.LEAVE]: gameIdObject,
  [EVENTS.PLAYER.SUBMIT_SENTENCE]: z.object({
    gameId: z.string().optional(),
    data: z.object({
      submittedSentence: z.string(),
      submittedChunks: z.array(z.string()),
    }),
  }),
  [EVENTS.PLAYER.SUBMIT_ANSWER]: answerSubmissionMessageSchema,
  [EVENTS.PLAYER.PRACTICE_SUBMIT]: indexedSubmissionMessageSchema,
  [EVENTS.PLAYER.PRACTICE_RESTART]: gameIdObject,
  [EVENTS.PLAYER.UPDATE_AVATAR]: z.object({
    gameId: z.string().optional(),
    data: z.object({
      avatar: z.string().optional(),
      accessory: z.string().optional(),
    }),
  }),
  [EVENTS.PLAYER.SET_READY]: z.object({
    gameId: z.string().optional(),
    data: z.object({
      ready: z.boolean(),
    }),
  }),
  [EVENTS.PLAYER.VOTE_POLL]: z.object({
    gameId: z.string().optional(),
    data: z.object({
      pollId: nonEmptyString,
      optionId: nonEmptyString,
    }),
  }),

  // Minigame actions
  [EVENTS.MINIGAME.LIST]: z
    .object({
      includeDevOnly: z.boolean().optional(),
    })
    .optional(),
  [EVENTS.MINIGAME.PLAYER_ACTION]: minigameActionMessageSchema,
  [EVENTS.MINIGAME.HOST_ACTION]: minigameActionMessageSchema,
  [EVENTS.MINIGAME.SKIP]: optionalGameIdObject,
  [EVENTS.MINIGAME.CONTINUE]: optionalGameIdObject,
  [EVENTS.MINIGAME.LAUNCH_NOW]: z.object({
    gameId: z.string().optional(),
    minigameId: z.string().optional(),
  }),

  // Sprint actions
  [EVENTS.SPRINT.SUBMIT]: indexedSubmissionMessageSchema,
  [EVENTS.SPRINT.SKIP_TO_MINIGAME]: optionalGameIdObject,

  // Sandbox actions
  [EVENTS.SANDBOX.CREATE]: z.object({
    minigameId: nonEmptyString,
    mode: gameModeSchema.optional(),
    botCount: z.number().int().min(0).max(50).optional(),
    gameSettings: minigameSettingsValuesSchema.optional(),
  }),
  [EVENTS.SANDBOX.DESTROY]: sandboxIdObject,
  [EVENTS.SANDBOX.ADD_BOT]: z.object({
    sandboxId: nonEmptyString,
    username: z.string().optional(),
    avatar: z.string().optional(),
    accessory: z.string().optional(),
    teamId: z.string().optional(),
  }),
  [EVENTS.SANDBOX.REMOVE_BOT]: z.object({
    sandboxId: nonEmptyString,
    botId: nonEmptyString,
  }),
  [EVENTS.SANDBOX.BOT_ACTION]: z.object({
    sandboxId: nonEmptyString,
    botId: z.string().optional(),
    type: nonEmptyString,
    payload: z.unknown().optional(),
  }),
  [EVENTS.SANDBOX.START_ROUND]: z.object({
    sandboxId: nonEmptyString,
    minigameId: z.string().optional(),
  }),
  [EVENTS.SANDBOX.RESET_SESSION]: sandboxIdObject,
  [EVENTS.SANDBOX.SIMULATE_PRACTICE_ANSWER]: z.object({
    sandboxId: nonEmptyString,
    correct: z.boolean().optional(),
    playerId: z.string().optional(),
    username: z.string().optional(),
    roundCompleted: z.boolean().optional(),
  }),
  [EVENTS.SANDBOX.PREVIEW_AWARDS]: sandboxIdObject,
  [EVENTS.SANDBOX.SYNC]: noPayload,
  [EVENTS.SANDBOX.UPDATE_SETTINGS]: z.object({
    sandboxId: nonEmptyString,
    gameSettings: minigameSettingsValuesSchema,
  }),
}

import { EVENTS, MAX_ANSWERS } from "@razzia/common/constants"
import type { ClientToServerEvents } from "@razzia/common/types/game/socket"
import { z } from "zod"

const nonEmptyString = z.string().min(1)
const stringIdArray = z.array(nonEmptyString).min(1).max(500)
const gameIdObject = z.object({ gameId: nonEmptyString })
const optionalGameIdObject = z.object({ gameId: z.string().optional() })
const sandboxIdObject = z.object({ sandboxId: nonEmptyString })
const noPayload = z.undefined()
const gameModeSchema = z.enum(["versus", "practice", "race"])
const teamIdSchema = z.enum(["red", "blue", "green", "gold"])
const teamCountSchema = z.union([z.literal(2), z.literal(3), z.literal(4)])
const teamAssignmentSchema = z.enum(["auto", "self"])
const teamScoringSchema = z.enum(["average", "total"])
const minigameSettingsValuesSchema = z.record(
  z.string(),
  z.union([z.string(), z.number(), z.boolean()]),
)
const submissionSentenceSchema = z.string().max(2000)
const submissionChunksSchema = z.array(z.string().max(500)).max(200)

const minigameSessionOptionsSchema = z.object({
  selection: z.string(),
  trigger: z.enum(["every-n-questions", "class-sprint"]),
  everyNQuestions: z.number().int().min(1).max(100).optional(),
  sprintDurationSec: z.number().int().min(5).max(3600).optional(),
  sprintGoal: z.number().int().min(1).max(10_000).optional(),
  totalRounds: z.number().int().min(0).max(100).optional(),
  practiceMinigameId: z.string().optional(),
  gameSettings: minigameSettingsValuesSchema.optional(),
})

const raceOptionsSchema = z.object({
  penaltyMode: z.enum(["reset", "keep"]),
  winnerCount: z.union([
    z.literal(1),
    z.literal(3),
    z.literal(10),
    z.literal("all"),
  ]),
  goal: z.number().int().min(1).max(200).optional(),
  direction: z.enum(["normal", "reversed"]),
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
      submittedSentence: submissionSentenceSchema.optional(),
      submittedChunks: submissionChunksSchema.optional(),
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
      submittedSentence: submissionSentenceSchema.optional(),
      submittedChunks: submissionChunksSchema.optional(),
      answerIds: answerIdsSchema.optional(),
    })
    .refine(hasSubmissionPayload, {
      message: "Submission must include answerIds or sentence data",
    }),
})

const raceSubmissionMessageSchema = z.object({
  gameId: z.string().optional(),
  data: z
    .object({
      questionIndex: z.number().int().min(0),
      cardId: z.number().int().min(0).optional(),
      submittedSentence: submissionSentenceSchema.optional(),
      submittedChunks: submissionChunksSchema.optional(),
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
        startIndex: z.number().int().min(0).optional(),
        endIndex: z.number().int().min(0).optional(),
        shuffle: z.boolean().optional(),
        easyMode: z.boolean().optional(),
        timeLimitSec: z.number().int().positive().max(86_400).optional(),
        autoAdvance: z.boolean().optional(),
        minigame: minigameSessionOptionsSchema.optional(),
        race: raceOptionsSchema.optional(),
      })
      .refine(
        (opts) =>
          opts.startIndex === undefined ||
          opts.endIndex === undefined ||
          opts.endIndex >= opts.startIndex,
        { message: "endIndex must be greater than or equal to startIndex" },
      )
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
      title: z.string().trim().min(1).max(200),
      options: z
        .array(
          z.object({
            id: z.string().trim().min(1).max(100),
            label: z.string().trim().min(1).max(200),
          }),
        )
        .min(2)
        .max(12)
        .refine(
          (options) =>
            new Set(options.map((option) => option.id)).size === options.length,
          { message: "Poll option IDs must be unique" },
        ),
    }),
  }),
  [EVENTS.MANAGER.CLOSE_POLL]: optionalGameIdObject,
  [EVENTS.MANAGER.SET_ROOM_LOCK]: z.object({
    gameId: z.string().optional(),
    locked: z.boolean(),
  }),
  [EVENTS.MANAGER.SET_AUTO_ADVANCE]: z.object({
    gameId: z.string().optional(),
    enabled: z.boolean(),
  }),
  [EVENTS.MANAGER.SET_TEAM_CONFIG]: z.object({
    gameId: z.string().optional(),
    config: z.object({
      enabled: z.boolean().optional(),
      teamCount: teamCountSchema.optional(),
      assignment: teamAssignmentSchema.optional(),
      scoring: teamScoringSchema.optional(),
    }),
  }),
  [EVENTS.MANAGER.BALANCE_TEAMS]: optionalGameIdObject,
  [EVENTS.MANAGER.ASSIGN_PLAYER_TEAM]: z.object({
    gameId: z.string().optional(),
    playerId: nonEmptyString,
    teamId: teamIdSchema,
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
    subject: z.string().trim().min(1).max(200),
    folder: z.string().max(200).optional(),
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
  [EVENTS.PLAYER.RECONNECT]: z.object({
    gameId: nonEmptyString,
    reconnectToken: z.string().min(1).max(256).optional(),
  }),
  [EVENTS.PLAYER.LEAVE]: gameIdObject,
  [EVENTS.PLAYER.SUBMIT_SENTENCE]: z.object({
    gameId: z.string().optional(),
    data: z.object({
      submittedSentence: submissionSentenceSchema,
      submittedChunks: submissionChunksSchema,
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
  [EVENTS.PLAYER.SELECT_TEAM]: z.object({
    gameId: z.string().optional(),
    teamId: teamIdSchema,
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

  // Race actions
  [EVENTS.RACE.SUBMIT]: raceSubmissionMessageSchema,
  [EVENTS.RACE.NEXT_RACE]: optionalGameIdObject,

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

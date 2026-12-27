import {
  EVENTS,
  MAX_ANSWERS,
  MEDIA_TYPES,
  NO_TIME_LIMIT,
  QUESTION_TYPES,
  SCORING_MODES,
} from "@razzia/common/constants"
import {
  inviteCodeValidator,
  usernameValidator,
} from "@razzia/common/validators/auth"
import { quizzValidator } from "@razzia/common/validators/quizz"
import { clientEventValidators } from "@razzia/common/validators/socket"
import { describe, expect, it } from "vitest"

const buildValidQuiz = (cooldown = 5) => ({
  subject: "Sample Quiz",
  questions: [
    {
      prompt: "Translate this sentence.",
      scrambledChunks: ["world", "Hello"],
      correctChunks: ["Hello", "world"],
      correctSentence: "Hello world",
      cooldown,
      time: 30,
    },
  ],
})

describe("usernameValidator", () => {
  it("trims surrounding whitespace and accepts visible text", () => {
    const result = usernameValidator.safeParse("  Alice  ")

    expect(result.success).toBe(true)

    if (result.success) {
      expect(result.data).toBe("Alice")
    }
  })

  it("accepts non-Latin letters, numbers, punctuation, and symbols", () => {
    expect(usernameValidator.safeParse("김철수").success).toBe(true)
    expect(usernameValidator.safeParse("player_42!").success).toBe(true)
    expect(usernameValidator.safeParse("🔥").success).toBe(true)
  })

  it("enforces max length after trimming", () => {
    const paddedMax = `   ${"a".repeat(20)}   `
    const tooLong = "a".repeat(21)

    expect(usernameValidator.safeParse(paddedMax).success).toBe(true)

    const failed = usernameValidator.safeParse(tooLong)

    expect(failed.success).toBe(false)

    if (!failed.success) {
      expect(failed.error.issues[0]?.message).toBe(
        "errors:auth.usernameTooLong",
      )
    }
  })

  it("rejects empty, whitespace-only, and invisible-character-only usernames", () => {
    const invalidInputs = [
      "",
      "     ",
      "\u200B\u200C\u200D",
      "\u00AD\u2060",
      "\uFEFF",
      "\u200E\u200F",
    ]

    for (const input of invalidInputs) {
      const result = usernameValidator.safeParse(input)

      expect(result.success).toBe(false)

      if (!result.success) {
        expect(result.error.issues[0]?.message).toBe(
          "errors:auth.usernameTooShort",
        )
      }
    }
  })

  it("rejects usernames containing control or bidi-override characters", () => {
    const invalidInputs = [
      "Alice\u202Eevil",
      "Bob\u200B",
      "Eve\u0007",
      "Ctrl\u0000Name",
    ]

    for (const input of invalidInputs) {
      expect(usernameValidator.safeParse(input).success).toBe(false)
    }
  })
})

describe("inviteCodeValidator", () => {
  it("trims and accepts 4-digit PINs and rejects non-digit codes", () => {
    const valid = inviteCodeValidator.safeParse(" 1234 ")

    expect(valid.success).toBe(true)

    if (valid.success) {
      expect(valid.data).toBe("1234")
    }

    expect(inviteCodeValidator.safeParse("0000").success).toBe(true)
    expect(inviteCodeValidator.safeParse("123").success).toBe(false)
    expect(inviteCodeValidator.safeParse("12345").success).toBe(false)
    expect(inviteCodeValidator.safeParse("12ab").success).toBe(false)
    expect(inviteCodeValidator.safeParse("    ").success).toBe(false)
  })
})

describe("quizzValidator", () => {
  it("accepts cooldown values above 15 seconds", () => {
    expect(quizzValidator.safeParse(buildValidQuiz(16)).success).toBe(true)
    expect(quizzValidator.safeParse(buildValidQuiz(60)).success).toBe(true)
    expect(quizzValidator.safeParse(buildValidQuiz(3)).success).toBe(true)
  })

  it("rejects cooldown values outside 3..120 seconds or non-integers", () => {
    expect(quizzValidator.safeParse(buildValidQuiz(2)).success).toBe(false)
    expect(quizzValidator.safeParse(buildValidQuiz(0)).success).toBe(false)
    expect(quizzValidator.safeParse(buildValidQuiz(-1)).success).toBe(false)
    expect(quizzValidator.safeParse(buildValidQuiz(121)).success).toBe(false)
    expect(quizzValidator.safeParse(buildValidQuiz(5.5)).success).toBe(false)
  })

  it("accepts NO_TIME_LIMIT and integer time in 1..3600, and rejects 0 or out-of-range values", () => {
    const withTime = (time: number) => ({
      ...buildValidQuiz(),
      questions: [{ ...buildValidQuiz().questions[0], time }],
    })

    expect(quizzValidator.safeParse(withTime(NO_TIME_LIMIT)).success).toBe(true)
    expect(quizzValidator.safeParse(withTime(1)).success).toBe(true)
    expect(quizzValidator.safeParse(withTime(3600)).success).toBe(true)

    expect(quizzValidator.safeParse(withTime(0)).success).toBe(false)
    expect(quizzValidator.safeParse(withTime(-2)).success).toBe(false)
    expect(quizzValidator.safeParse(withTime(3601)).success).toBe(false)
    expect(quizzValidator.safeParse(withTime(12.5)).success).toBe(false)
  })

  it("rejects whitespace-only required text fields and fewer than 2 correctChunks", () => {
    const base = buildValidQuiz()

    expect(quizzValidator.safeParse({ ...base, subject: "   " }).success).toBe(
      false,
    )
    expect(
      quizzValidator.safeParse({
        ...base,
        questions: [{ ...base.questions[0], prompt: "   " }],
      }).success,
    ).toBe(false)
    expect(
      quizzValidator.safeParse({
        ...base,
        questions: [{ ...base.questions[0], correctSentence: "   " }],
      }).success,
    ).toBe(false)
    expect(
      quizzValidator.safeParse({
        ...base,
        questions: [{ ...base.questions[0], correctChunks: ["Hello"] }],
      }).success,
    ).toBe(false)
    expect(
      quizzValidator.safeParse({
        ...base,
        questions: [
          { ...base.questions[0], scrambledChunks: ["Hello", "   "] },
        ],
      }).success,
    ).toBe(false)
  })

  it("accepts only http/https media URLs and rejects unsafe protocols", () => {
    const withMediaUrl = (url: string) => ({
      ...buildValidQuiz(),
      questions: [
        {
          ...buildValidQuiz().questions[0],
          media: { type: MEDIA_TYPES.IMAGE, url },
        },
      ],
    })

    expect(
      quizzValidator.safeParse(withMediaUrl("https://example.com/pic.png"))
        .success,
    ).toBe(true)
    expect(
      quizzValidator.safeParse(withMediaUrl("http://localhost:3000/audio.mp3"))
        .success,
    ).toBe(true)
    expect(
      quizzValidator.safeParse(withMediaUrl("HTTPS://EXAMPLE.COM/pic.jpg"))
        .success,
    ).toBe(true)

    const jsScheme = "javascript"
    const unsafeUrls = [
      `${jsScheme}:alert(1)`,
      "data:image/svg+xml,<svg onload=alert(1)/>",
      "file:///etc/passwd",
      "ftp://example.com/pic.png",
      "not-a-url",
    ]

    for (const url of unsafeUrls) {
      const result = quizzValidator.safeParse(withMediaUrl(url))

      expect(result.success, `Expected ${url} to be rejected`).toBe(false)

      if (!result.success) {
        expect(result.error.issues.map((issue) => issue.message)).toContain(
          "errors:quizz.invalidMediaUrl",
        )
      }
    }
  })

  it("normalizes legacy sentence questions without type to type='sentence'", () => {
    const result = quizzValidator.safeParse(buildValidQuiz())

    expect(result.success).toBe(true)

    if (result.success) {
      expect(result.data.questions[0]?.type).toBe(QUESTION_TYPES.SENTENCE)
    }
  })

  it("accepts mixed quizzes with sentence, single, and multi questions", () => {
    const mixedQuiz = {
      subject: "Mixed Quiz",
      questions: [
        {
          type: QUESTION_TYPES.SENTENCE,
          prompt: "Translate this sentence.",
          scrambledChunks: ["world", "Hello"],
          correctChunks: ["Hello", "world"],
          correctSentence: "Hello world",
          cooldown: 5,
          time: 30,
        },
        {
          type: QUESTION_TYPES.SINGLE,
          prompt: "Which planet is red?",
          answers: ["Earth", "Mars", "Venus"],
          solutions: [1],
          cooldown: 5,
          time: 20,
        },
        {
          type: QUESTION_TYPES.MULTI,
          prompt: "Select all prime numbers.",
          answers: ["2", "3", "4", "5"],
          solutions: [0, 1, 3],
          options: { scoringMode: SCORING_MODES.STRICT },
          cooldown: 5,
          time: 25,
        },
        {
          type: QUESTION_TYPES.MULTI,
          prompt: "Select all primary colors.",
          answers: ["Red", "Blue", "Green"],
          solutions: [0, 1],
          cooldown: 5,
          time: 25,
        },
      ],
    }

    const result = quizzValidator.safeParse(mixedQuiz)

    expect(result.success).toBe(true)

    if (result.success) {
      expect(result.data.questions.map((q) => q.type)).toEqual([
        QUESTION_TYPES.SENTENCE,
        QUESTION_TYPES.SINGLE,
        QUESTION_TYPES.MULTI,
        QUESTION_TYPES.MULTI,
      ])
    }
  })

  it("rejects invalid single-choice questions with expected error keys", () => {
    const baseSingle = {
      type: QUESTION_TYPES.SINGLE,
      prompt: "Pick one",
      answers: ["A", "B", "C"],
      solutions: [0],
      cooldown: 5,
      time: 20,
    }

    const cases: Array<[Record<string, unknown>, string]> = [
      [{ ...baseSingle, answers: ["Only one"] }, "errors:quizz.tooFewAnswers"],
      [
        { ...baseSingle, answers: ["A", "B", "C", "D", "E"] },
        "errors:quizz.tooManyAnswers",
      ],
      [{ ...baseSingle, answers: ["A", ""] }, "errors:quizz.answerEmpty"],
      [{ ...baseSingle, solutions: [] }, "errors:quizz.noSolution"],
      [{ ...baseSingle, solutions: [0, 1] }, "errors:quizz.invalidSolution"],
      [{ ...baseSingle, solutions: [3] }, "errors:quizz.invalidSolution"],
      [{ ...baseSingle, solutions: [-1] }, "errors:quizz.invalidSolution"],
    ]

    for (const [question, expectedMessage] of cases) {
      const result = quizzValidator.safeParse({
        subject: "Single Validation",
        questions: [question],
      })

      expect(result.success).toBe(false)

      if (!result.success) {
        expect(result.error.issues.map((issue) => issue.message)).toContain(
          expectedMessage,
        )
      }
    }
  })

  it("rejects invalid multi-choice questions with expected error keys", () => {
    const baseMulti = {
      type: QUESTION_TYPES.MULTI,
      prompt: "Pick all that apply",
      answers: ["A", "B", "C"],
      solutions: [0, 2],
      options: { scoringMode: SCORING_MODES.BALANCED },
      cooldown: 5,
      time: 20,
    }

    const cases: Array<[Record<string, unknown>, string]> = [
      [{ ...baseMulti, answers: ["Only one"] }, "errors:quizz.tooFewAnswers"],
      [
        { ...baseMulti, answers: ["A", "B", "C", "D", "E"] },
        "errors:quizz.tooManyAnswers",
      ],
      [{ ...baseMulti, answers: ["", "B"] }, "errors:quizz.answerEmpty"],
      [{ ...baseMulti, solutions: [] }, "errors:quizz.noSolution"],
      [{ ...baseMulti, solutions: [0, 3] }, "errors:quizz.invalidSolution"],
      [{ ...baseMulti, solutions: [1, 1] }, "errors:quizz.invalidSolution"],
      [{ ...baseMulti, solutions: [-1] }, "errors:quizz.invalidSolution"],
    ]

    for (const [question, expectedMessage] of cases) {
      const result = quizzValidator.safeParse({
        subject: "Multi Validation",
        questions: [question],
      })

      expect(result.success).toBe(false)

      if (!result.success) {
        expect(result.error.issues.map((issue) => issue.message)).toContain(
          expectedMessage,
        )
      }
    }

    const badScoringMode = quizzValidator.safeParse({
      subject: "Bad Scoring Mode",
      questions: [{ ...baseMulti, options: { scoringMode: "unknown" } }],
    })
    expect(badScoringMode.success).toBe(false)
  })
})

describe("clientEventValidators", () => {
  it("covers every client-to-server event with valid payloads", () => {
    const validSamples: Array<[keyof typeof clientEventValidators, unknown]> = [
      [EVENTS.GAME.CREATE, "quiz-1"],
      [EVENTS.MANAGER.AUTH, "secret"],
      [EVENTS.MANAGER.AUTH, { syncCode: "DEMO-2026" }],
      [EVENTS.MANAGER.AUTH, { syncCode: "DEMO-2026", pin: "1234" }],
      [EVENTS.MANAGER.RECONNECT, { gameId: "game-1" }],
      [EVENTS.MANAGER.LEAVE, { gameId: "game-1" }],
      [EVENTS.MANAGER.KICK_PLAYER, { gameId: "game-1", playerId: "p-1" }],
      [EVENTS.MANAGER.START_GAME, { gameId: "game-1" }],
      [
        EVENTS.MANAGER.START_GAME,
        {
          gameId: "game-1",
          mode: "versus",
          options: {
            startIndex: 0,
            endIndex: 5,
            shuffle: true,
            easyMode: false,
            timeLimitSec: 600,
            minigame: {
              selection: "random",
              trigger: "every-n-questions",
              everyNQuestions: 2,
            },
          },
        },
      ],
      [EVENTS.MANAGER.SET_ROOM_LOCK, { gameId: "game-1", locked: true }],
      [EVENTS.MANAGER.SET_ROOM_LOCK, { locked: false }],
      [EVENTS.MANAGER.ABORT_QUIZ, { gameId: "game-1" }],
      [EVENTS.MANAGER.NEXT_QUESTION, { gameId: "game-1" }],
      [EVENTS.MANAGER.SHOW_LEADERBOARD, {}],
      [EVENTS.MANAGER.GET_CONFIG, undefined],
      [EVENTS.MANAGER.LOGOUT, undefined],
      [EVENTS.MANAGER.EXIT_GAME, { gameId: "game-1" }],
      [EVENTS.MANAGER.END_GAME_EARLY, { gameId: "game-1" }],
      [EVENTS.MANAGER.PLAY_AGAIN, { gameId: "game-1" }],
      [EVENTS.MANAGER.CHANGE_QUIZ, { gameId: "game-1", quizzId: "quiz-2" }],
      [EVENTS.MANAGER.CREATE_FOLDER, "Unit 1"],
      [EVENTS.MANAGER.DELETE_FOLDER, "Unit 1"],
      [EVENTS.MANAGER.RENAME_FOLDER, { oldName: "Unit 1", newName: "Unit 2" }],
      [EVENTS.QUIZZ.GET, "quiz-1"],
      [EVENTS.QUIZZ.SAVE, { ...buildValidQuiz(10), folder: "Unit 1" }],
      [EVENTS.QUIZZ.UPDATE, { id: "quiz-1", ...buildValidQuiz(10) }],
      [EVENTS.QUIZZ.DELETE, "quiz-1"],
      [EVENTS.QUIZZ.MOVE, { ids: ["quiz-1"], folder: "" }],
      [EVENTS.QUIZZ.TOGGLE_FAVORITE, ["quiz-1"]],
      [EVENTS.QUIZZ.SOFT_DELETE, ["quiz-1"]],
      [EVENTS.QUIZZ.RESTORE, ["quiz-1"]],
      [EVENTS.QUIZZ.PERMANENT_DELETE, ["quiz-1"]],
      [EVENTS.QUIZZ.DUPLICATE, "quiz-1"],
      [EVENTS.QUIZZ.COMBINE, { ids: ["q1", "q2"], subject: "Combined" }],
      [EVENTS.RESULTS.GET, "res-1"],
      [EVENTS.RESULTS.DELETE, "res-1"],
      [EVENTS.PLAYER.CHECK_PIN, "1234"],
      [EVENTS.PLAYER.JOIN, "1234"],
      [EVENTS.PLAYER.LOGIN, { gameId: "game-1", data: { username: "Alice" } }],
      [EVENTS.PLAYER.RECONNECT, { gameId: "game-1" }],
      [
        EVENTS.PLAYER.RECONNECT,
        { gameId: "game-1", reconnectToken: "opaque-token-123" },
      ],
      [EVENTS.PLAYER.LEAVE, { gameId: "game-1" }],
      [
        EVENTS.PLAYER.SUBMIT_SENTENCE,
        {
          gameId: "game-1",
          data: {
            submittedSentence: "Hello world",
            submittedChunks: ["Hello", "world"],
          },
        },
      ],
      [
        EVENTS.PLAYER.SUBMIT_ANSWER,
        {
          gameId: "game-1",
          data: {
            answerIds: [0, 2],
          },
        },
      ],
      [
        EVENTS.PLAYER.SUBMIT_ANSWER,
        {
          gameId: "game-1",
          data: {
            submittedSentence: "Hello world",
            submittedChunks: ["Hello", "world"],
          },
        },
      ],
      [
        EVENTS.PLAYER.PRACTICE_SUBMIT,
        {
          gameId: "game-1",
          data: {
            questionIndex: 0,
            submittedSentence: "Hello world",
            submittedChunks: ["Hello", "world"],
          },
        },
      ],
      [
        EVENTS.PLAYER.PRACTICE_SUBMIT,
        {
          gameId: "game-1",
          data: {
            questionIndex: 1,
            answerIds: [1],
          },
        },
      ],
      [EVENTS.PLAYER.PRACTICE_RESTART, { gameId: "game-1" }],
      [EVENTS.MINIGAME.LIST, undefined],
      [EVENTS.MINIGAME.LIST, { includeDevOnly: true }],
      [
        EVENTS.MINIGAME.PLAYER_ACTION,
        { gameId: "game-1", data: { type: "jump", payload: { x: 1 } } },
      ],
      [
        EVENTS.MINIGAME.HOST_ACTION,
        { gameId: "game-1", data: { type: "pause" } },
      ],
      [EVENTS.MINIGAME.SKIP, { gameId: "game-1" }],
      [EVENTS.MINIGAME.CONTINUE, { gameId: "game-1" }],
      [EVENTS.MINIGAME.LAUNCH_NOW, { gameId: "game-1", minigameId: "bomber" }],
      [
        EVENTS.SPRINT.SUBMIT,
        {
          gameId: "game-1",
          data: {
            questionIndex: 1,
            submittedSentence: "Hello world",
            submittedChunks: ["Hello", "world"],
          },
        },
      ],
      [
        EVENTS.SPRINT.SUBMIT,
        {
          gameId: "game-1",
          data: {
            questionIndex: 2,
            answerIds: [0, 3],
          },
        },
      ],
      [EVENTS.SPRINT.SKIP_TO_MINIGAME, { gameId: "game-1" }],
      [
        EVENTS.MANAGER.START_GAME,
        {
          gameId: "game-1",
          mode: "race",
          options: {
            timeLimitSec: 300,
            race: {
              penaltyMode: "reset",
              winnerCount: 3,
              goal: 10,
              direction: "normal",
            },
          },
        },
      ],
      [
        EVENTS.MANAGER.START_GAME,
        {
          gameId: "game-1",
          mode: "race",
          options: {
            race: {
              penaltyMode: "keep",
              winnerCount: "all",
              direction: "reversed",
            },
          },
        },
      ],
      [
        EVENTS.RACE.SUBMIT,
        {
          gameId: "game-1",
          data: {
            questionIndex: 0,
            cardId: 2,
            answerIds: [1],
          },
        },
      ],
      [
        EVENTS.RACE.SUBMIT,
        {
          data: {
            questionIndex: 3,
            submittedSentence: "Hello world",
            submittedChunks: ["Hello", "world"],
          },
        },
      ],
      [EVENTS.RACE.NEXT_RACE, { gameId: "game-1" }],
      [EVENTS.RACE.NEXT_RACE, {}],
      [EVENTS.SANDBOX.CREATE, { minigameId: "bomber" }],
      [
        EVENTS.SANDBOX.CREATE,
        {
          minigameId: "bomber",
          mode: "practice",
          botCount: 50,
          gameSettings: { difficulty: "hard", rounds: 3, chaos: true },
        },
      ],
      [EVENTS.SANDBOX.DESTROY, { sandboxId: "sb-1" }],
      [EVENTS.SANDBOX.ADD_BOT, { sandboxId: "sb-1" }],
      [EVENTS.SANDBOX.REMOVE_BOT, { sandboxId: "sb-1", botId: "bot-1" }],
      [
        EVENTS.SANDBOX.BOT_ACTION,
        { sandboxId: "sb-1", type: "tap", payload: 42 },
      ],
      [EVENTS.SANDBOX.START_ROUND, { sandboxId: "sb-1" }],
      [EVENTS.SANDBOX.RESET_SESSION, { sandboxId: "sb-1" }],
      [EVENTS.SANDBOX.SIMULATE_PRACTICE_ANSWER, { sandboxId: "sb-1" }],
      [EVENTS.SANDBOX.PREVIEW_AWARDS, { sandboxId: "sb-1" }],
      [EVENTS.SANDBOX.SYNC, undefined],
      [
        EVENTS.SANDBOX.UPDATE_SETTINGS,
        {
          sandboxId: "sb-1",
          gameSettings: { speed: 2, mode: "turbo", enabled: false },
        },
      ],
    ]

    for (const [event, payload] of validSamples) {
      const result = clientEventValidators[event].safeParse(payload)

      expect(result.success, `Expected ${event} payload to pass`).toBe(true)
    }
  })

  it("preserves START_GAME options.timeLimitSec and SANDBOX.CREATE gameSettings", () => {
    const startResult = clientEventValidators[
      EVENTS.MANAGER.START_GAME
    ].safeParse({
      gameId: "game-1",
      mode: "practice",
      options: { timeLimitSec: 300, shuffle: true, autoAdvance: true },
    })

    expect(startResult.success).toBe(true)

    if (startResult.success) {
      expect(startResult.data).toMatchObject({
        options: { timeLimitSec: 300, shuffle: true, autoAdvance: true },
      })
    }

    const setAutoResult = clientEventValidators[
      EVENTS.MANAGER.SET_AUTO_ADVANCE
    ].safeParse({
      gameId: "g1",
      enabled: true,
    })

    expect(setAutoResult.success).toBe(true)

    const validTeamPayloads: Array<[keyof typeof clientEventValidators, unknown]> = [
      [EVENTS.MANAGER.SET_TEAM_CONFIG, { gameId: "g1", config: { enabled: true, teamCount: 3, assignment: "self", scoring: "total" } }],
      [EVENTS.MANAGER.BALANCE_TEAMS, { gameId: "g1" }],
      [EVENTS.MANAGER.ASSIGN_PLAYER_TEAM, { gameId: "g1", playerId: "p1", teamId: "green" }],
      [EVENTS.PLAYER.SELECT_TEAM, { gameId: "g1", teamId: "gold" }],
    ]

    for (const [event, payload] of validTeamPayloads) {
      expect(clientEventValidators[event].safeParse(payload).success).toBe(true)
    }

    const sandboxResult = clientEventValidators[
      EVENTS.SANDBOX.CREATE
    ].safeParse({
      minigameId: "bomber",
      botCount: 4,
      gameSettings: { rounds: 3, hardMode: true, theme: "lava" },
    })

    expect(sandboxResult.success).toBe(true)

    if (sandboxResult.success) {
      expect(sandboxResult.data).toMatchObject({
        gameSettings: { rounds: 3, hardMode: true, theme: "lava" },
      })
    }
  })

  it("preserves extra fields on QUIZZ.SAVE and QUIZZ.UPDATE", () => {
    const saveResult = clientEventValidators[EVENTS.QUIZZ.SAVE].safeParse({
      subject: "Quiz",
      questions: [],
      folder: "Archive",
    })

    expect(saveResult.success).toBe(true)

    if (saveResult.success) {
      expect(saveResult.data).toMatchObject({ folder: "Archive" })
    }

    const updateResult = clientEventValidators[EVENTS.QUIZZ.UPDATE].safeParse({
      id: "quiz-1",
      subject: "Updated",
      questions: [],
    })

    expect(updateResult.success).toBe(true)

    if (updateResult.success) {
      expect(updateResult.data).toMatchObject({
        id: "quiz-1",
        subject: "Updated",
      })
    }
  })

  it("rejects null and malformed payloads across event groups", () => {
    const invalidSamples: Array<[keyof typeof clientEventValidators, unknown]> =
      [
        [EVENTS.GAME.CREATE, null],
        [EVENTS.GAME.CREATE, ""],
        [EVENTS.MANAGER.AUTH, { syncCode: "" }],
        [EVENTS.MANAGER.AUTH, { syncCode: "", pin: "1234" }],
        [EVENTS.MANAGER.AUTH, null],
        [EVENTS.MANAGER.START_GAME, null],
        [EVENTS.MANAGER.START_GAME, { gameId: "g1", mode: "invalid" }],
        [
          EVENTS.MANAGER.START_GAME,
          { gameId: "g1", options: { timeLimitSec: 0 } },
        ],
        [
          EVENTS.MANAGER.START_GAME,
          { gameId: "g1", options: { timeLimitSec: -10 } },
        ],
        [
          EVENTS.MANAGER.START_GAME,
          { gameId: "g1", options: { timeLimitSec: 86_401 } },
        ],
        [
          EVENTS.MANAGER.START_GAME,
          { gameId: "g1", options: { timeLimitSec: 10.5 } },
        ],
        [
          EVENTS.MANAGER.START_GAME,
          { gameId: "g1", options: { startIndex: -1 } },
        ],
        [
          EVENTS.MANAGER.START_GAME,
          { gameId: "g1", options: { startIndex: 5, endIndex: 2 } },
        ],
        [
          EVENTS.MANAGER.START_GAME,
          {
            gameId: "g1",
            options: {
              minigame: {
                selection: "random",
                trigger: "every-n-questions",
                everyNQuestions: 0,
              },
            },
          },
        ],
        [
          EVENTS.MANAGER.START_GAME,
          {
            gameId: "g1",
            options: {
              minigame: {
                selection: "random",
                trigger: "class-sprint",
                sprintDurationSec: 4,
              },
            },
          },
        ],
        [
          EVENTS.MANAGER.START_POLL,
          {
            gameId: "g1",
            data: {
              kind: "mode",
              title: "   ",
              options: [
                { id: "a", label: "A" },
                { id: "b", label: "B" },
              ],
            },
          },
        ],
        [
          EVENTS.MANAGER.START_POLL,
          {
            gameId: "g1",
            data: {
              kind: "mode",
              title: "Vote",
              options: [
                { id: "dup", label: "A" },
                { id: "dup", label: "B" },
              ],
            },
          },
        ],
        [EVENTS.QUIZZ.COMBINE, { ids: [], subject: "Combined" }],
        [EVENTS.QUIZZ.COMBINE, { ids: ["q1"], subject: "   " }],
        [EVENTS.QUIZZ.MOVE, { ids: [], folder: "" }],
        [EVENTS.PLAYER.RECONNECT, { gameId: "g1", reconnectToken: "" }],
        [EVENTS.MANAGER.SET_ROOM_LOCK, null],
        [EVENTS.MANAGER.SET_ROOM_LOCK, { gameId: "g1" }],
        [EVENTS.MANAGER.SET_ROOM_LOCK, { locked: "true" }],
        [EVENTS.MANAGER.KICK_PLAYER, { gameId: "g1" }],
        [EVENTS.MANAGER.GET_CONFIG, { unexpected: true }],
        [EVENTS.QUIZZ.SAVE, null],
        [EVENTS.QUIZZ.UPDATE, { subject: "missing-id" }],
        [EVENTS.QUIZZ.MOVE, { ids: "not-an-array", folder: "" }],
        [EVENTS.PLAYER.LOGIN, null],
        [EVENTS.PLAYER.LOGIN, { gameId: "g1" }],
        [EVENTS.PLAYER.SUBMIT_SENTENCE, { gameId: "g1", data: null }],
        [EVENTS.PLAYER.SUBMIT_ANSWER, { gameId: "g1", data: {} }],
        [
          EVENTS.PLAYER.SUBMIT_ANSWER,
          { gameId: "g1", data: { answerIds: [] } },
        ],
        [
          EVENTS.PLAYER.SUBMIT_ANSWER,
          { gameId: "g1", data: { answerIds: [-1] } },
        ],
        [
          EVENTS.PLAYER.SUBMIT_ANSWER,
          { gameId: "g1", data: { answerIds: [MAX_ANSWERS] } },
        ],
        [
          EVENTS.PLAYER.SUBMIT_ANSWER,
          { gameId: "g1", data: { answerIds: [0, 1, 2, 3, 4] } },
        ],
        [
          EVENTS.PLAYER.PRACTICE_SUBMIT,
          {
            gameId: "g1",
            data: {
              questionIndex: -1,
              submittedSentence: "a",
              submittedChunks: [],
            },
          },
        ],
        [
          EVENTS.PLAYER.PRACTICE_SUBMIT,
          {
            gameId: "g1",
            data: {
              questionIndex: 0,
            },
          },
        ],
        [EVENTS.MINIGAME.LIST, null],
        [EVENTS.MINIGAME.PLAYER_ACTION, { gameId: "g1", data: { type: "" } }],
        [EVENTS.MINIGAME.HOST_ACTION, null],
        [EVENTS.SPRINT.SUBMIT, { gameId: "g1" }],
        [
          EVENTS.SPRINT.SUBMIT,
          { gameId: "g1", data: { questionIndex: 0, answerIds: [] } },
        ],
        [
          EVENTS.MANAGER.START_GAME,
          {
            gameId: "g1",
            mode: "race",
            options: {
              race: {
                penaltyMode: "invalid",
                winnerCount: 3,
                direction: "normal",
              },
            },
          },
        ],
        [
          EVENTS.MANAGER.START_GAME,
          {
            gameId: "g1",
            mode: "race",
            options: {
              race: {
                penaltyMode: "reset",
                winnerCount: 5,
                direction: "normal",
              },
            },
          },
        ],
        [
          EVENTS.MANAGER.START_GAME,
          {
            gameId: "g1",
            mode: "race",
            options: {
              race: {
                penaltyMode: "reset",
                winnerCount: 1,
                goal: 0,
                direction: "normal",
              },
            },
          },
        ],
        [
          EVENTS.MANAGER.START_GAME,
          {
            gameId: "g1",
            mode: "race",
            options: {
              race: {
                penaltyMode: "reset",
                winnerCount: 10,
                goal: 201,
                direction: "normal",
              },
            },
          },
        ],
        [
          EVENTS.MANAGER.START_GAME,
          {
            gameId: "g1",
            mode: "race",
            options: {
              race: {
                penaltyMode: "keep",
                winnerCount: 1,
                direction: "sideways",
              },
            },
          },
        ],
        [EVENTS.RACE.SUBMIT, { gameId: "g1" }],
        [
          EVENTS.RACE.SUBMIT,
          { gameId: "g1", data: { questionIndex: 0, cardId: -1, answerIds: [0] } },
        ],
        [
          EVENTS.RACE.SUBMIT,
          { gameId: "g1", data: { questionIndex: 0, cardId: 1.5, answerIds: [0] } },
        ],
        [
          EVENTS.RACE.SUBMIT,
          { gameId: "g1", data: { questionIndex: 0 } },
        ],
        [EVENTS.RACE.NEXT_RACE, null],
        [EVENTS.RACE.NEXT_RACE, { gameId: 123 }],
        [EVENTS.SANDBOX.CREATE, null],
        [EVENTS.SANDBOX.CREATE, { minigameId: "" }],
        [EVENTS.SANDBOX.CREATE, { minigameId: "bomber", botCount: -1 }],
        [EVENTS.SANDBOX.CREATE, { minigameId: "bomber", botCount: 51 }],
        [
          EVENTS.SANDBOX.CREATE,
          { minigameId: "bomber", gameSettings: { bad: { nested: true } } },
        ],
        [EVENTS.SANDBOX.REMOVE_BOT, { sandboxId: "sb-1" }],
        [EVENTS.SANDBOX.BOT_ACTION, { sandboxId: "sb-1", type: "" }],
        [EVENTS.SANDBOX.SYNC, {}],
        [EVENTS.SANDBOX.SYNC, null],
        [EVENTS.SANDBOX.UPDATE_SETTINGS, null],
        [EVENTS.SANDBOX.UPDATE_SETTINGS, { sandboxId: "", gameSettings: {} }],
        [EVENTS.MANAGER.SET_AUTO_ADVANCE, { gameId: "g1", enabled: "yes" }],
        [EVENTS.MANAGER.SET_TEAM_CONFIG, { gameId: "g1", config: { teamCount: 5 } }],
        [EVENTS.MANAGER.ASSIGN_PLAYER_TEAM, { gameId: "g1", playerId: "", teamId: "red" }],
        [EVENTS.PLAYER.SELECT_TEAM, { gameId: "g1", teamId: "purple" }],
        [
          EVENTS.SANDBOX.UPDATE_SETTINGS,
          { sandboxId: "sb-1", gameSettings: { bad: null } },
        ],
      ]

    for (const [event, payload] of invalidSamples) {
      const result = clientEventValidators[event].safeParse(payload)

      expect(result.success, `Expected ${event} payload to fail`).toBe(false)
    }
  })
})

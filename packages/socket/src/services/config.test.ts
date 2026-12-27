import fs from "fs"
import os from "os"
import path from "path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

describe("config service security and resilience", () => {
  let tempDir = ""
  const originalConfigPath = process.env.CONFIG_PATH

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "razzia-config-test-"))
    process.env.CONFIG_PATH = tempDir
    vi.resetModules()
  })

  afterEach(() => {
    if (originalConfigPath === undefined) {
      delete process.env.CONFIG_PATH
    } else {
      process.env.CONFIG_PATH = originalConfigPath
    }
    fs.rmSync(tempDir, { recursive: true, force: true })
    vi.restoreAllMocks()
  })

  it("rejects unsafe IDs including prototype pollution keys and path traversal", async () => {
    const { assertSafeId } = await import("@razzia/socket/services/config")

    const invalidIds = [
      "",
      "../secret",
      "foo/bar",
      "foo\\bar",
      ".hidden",
      "-leading-hyphen",
      "_leading_underscore",
      "__proto__",
      "constructor",
      "prototype",
      "has space",
      "a".repeat(129),
    ]

    for (const badId of invalidIds) {
      expect(
        () => assertSafeId(badId),
        `expected "${badId}" to throw`,
      ).toThrow()
    }

    const validIds = ["example", "quiz-123_ABC", "A", "a".repeat(128)]
    for (const goodId of validIds) {
      expect(() => assertSafeId(goodId)).not.toThrow()
    }
  })

  it("loads quizz-meta as a null-prototype object and resists prototype pollution", async () => {
    fs.writeFileSync(
      path.join(tempDir, "quizz-meta.json"),
      '{"__proto__":{"polluted":true},"valid-quiz":{"folder":"Unit 1","favorite":false}}',
    )

    const {
      getQuizzMetaStore,
      moveQuizz,
      toggleFavorite,
      softDeleteQuizz,
      restoreQuizz,
    } = await import("@razzia/socket/services/config")

    const store = getQuizzMetaStore()
    expect(Object.getPrototypeOf(store)).toBeNull()
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    expect(Object.hasOwn(store, "__proto__")).toBe(false)
    expect(store["valid-quiz"]?.folder).toBe("Unit 1")

    expect(() => moveQuizz(["__proto__"], "Bad")).toThrow()
    expect(() => toggleFavorite(["constructor"])).toThrow()
    expect(() => softDeleteQuizz(["prototype"])).toThrow()
    expect(() => restoreQuizz(["__proto__"])).toThrow()

    moveQuizz(["valid-quiz"], "Unit 2")
    toggleFavorite(["valid-quiz"])
    softDeleteQuizz(["valid-quiz"])
    expect(getQuizzMetaStore()["valid-quiz"]?.deletedAt).toBeTruthy()

    restoreQuizz(["valid-quiz"])
    const updated = getQuizzMetaStore()["valid-quiz"]
    expect(updated?.folder).toBe("Unit 2")
    expect(updated?.favorite).toBe(true)
    expect(updated?.deletedAt).toBeNull()
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
  })

  it("skips a single corrupted quiz JSON file instead of hiding all quizzes", async () => {
    const quizzDir = path.join(tempDir, "quizz")
    fs.mkdirSync(quizzDir, { recursive: true })
    fs.writeFileSync(path.join(tempDir, "quizz-meta.json"), "{}")

    fs.writeFileSync(
      path.join(quizzDir, "good-quiz.json"),
      JSON.stringify({
        subject: "Good Quiz",
        questions: [
          {
            type: "sentence",
            prompt: "Say hi",
            scrambledChunks: ["hi", "Say"],
            correctChunks: ["Say", "hi"],
            correctSentence: "Say hi",
            cooldown: 3,
            time: 30,
          },
        ],
      }),
    )
    fs.writeFileSync(path.join(quizzDir, "corrupted.json"), "{ not valid json")

    const warnSpy = vi
      .spyOn(console, "warn")
      .mockImplementation(() => undefined)
    const { getQuizz } = await import("@razzia/socket/services/config")

    const quizzes = getQuizz()
    expect(quizzes).toHaveLength(1)
    expect(quizzes[0]?.id).toBe("good-quiz")
    expect(quizzes[0]?.subject).toBe("Good Quiz")
    expect(warnSpy).toHaveBeenCalled()
  })
})

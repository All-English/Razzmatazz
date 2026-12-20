import {
  BUILTIN_ACCESSORIES,
  BUILTIN_AVATARS,
  DEFAULT_ACCESSORY_ID,
  DEFAULT_AVATAR_ID,
  getAccessoryById,
  getAccessoryDataUrl,
  getAccessorySvgInner,
  getAvatarById,
  isValidAccessoryId,
  isValidAvatarId,
  pickRandomAccessoryId,
  pickRandomAvatarId,
} from "@razzia/common/avatars"
import { existsSync } from "fs"
import { resolve } from "path"
import promptsData from "./prompts.json"
import { describe, expect, it } from "vitest"

const PUBLIC_DIR = resolve(process.cwd(), "packages/web/public")

describe("avatar catalog", () => {
  it("contains unique built-in avatars aligned 1-to-1 with prompts.json and PNGs on disk", () => {
    expect(BUILTIN_AVATARS.length).toBeGreaterThanOrEqual(4)
    const ids = BUILTIN_AVATARS.map((item) => item.id)
    expect(new Set(ids).size).toBe(ids.length)

    const promptIds = promptsData.characters.map((entry) => entry.id)
    expect(new Set(promptIds)).toEqual(new Set(ids))
    expect(promptsData.stylePrompt.length).toBeGreaterThan(40)

    const plannedCharacters = promptsData.plannedCharacters as Array<{
      id: string
    }>
    const plannedIds = plannedCharacters.map((entry) => entry.id)
    expect(new Set([...promptIds, ...plannedIds]).size).toBe(
      promptIds.length + plannedIds.length,
    )

    for (const item of BUILTIN_AVATARS) {
      const pngPath = resolve(PUBLIC_DIR, item.imageUrl.replace(/^\//, ""))
      expect(existsSync(pngPath), `Missing PNG for ${item.id}: ${pngPath}`).toBe(
        true,
      )
    }
  })

  it("contains 15 accessories including none and returns valid SVG markup", () => {
    expect(BUILTIN_ACCESSORIES).toHaveLength(15)
    expect(getAccessorySvgInner("none")).toBe("")
    expect(getAccessoryDataUrl("none")).toBe("")

    for (const acc of BUILTIN_ACCESSORIES) {
      if (acc.id === "none") {
        continue
      }

      const inner = getAccessorySvgInner(acc.id)
      expect(inner.length).toBeGreaterThan(20)
      expect(inner).not.toContain("<script")
      expect(getAccessoryDataUrl(acc.id)).toContain("data:image/svg+xml")
    }
  })

  it("validates IDs and falls back safely", () => {
    expect(isValidAvatarId(DEFAULT_AVATAR_ID)).toBe(true)
    expect(isValidAvatarId("not-real")).toBe(false)
    expect(getAvatarById("not-real").id).toBe(BUILTIN_AVATARS[0].id)

    expect(isValidAccessoryId(DEFAULT_ACCESSORY_ID)).toBe(true)
    expect(isValidAccessoryId("crown")).toBe(true)
    expect(isValidAccessoryId("jetpack")).toBe(false)
    expect(getAccessoryById("jetpack").id).toBe("none")
  })

  it("avoids duplicate avatar IDs until all are exhausted", () => {
    const allButLast = BUILTIN_AVATARS.slice(0, -1).map((item) => item.id)
    const remaining = BUILTIN_AVATARS[BUILTIN_AVATARS.length - 1].id

    expect(pickRandomAvatarId(allButLast)).toBe(remaining)

    const allIds = BUILTIN_AVATARS.map((item) => item.id)
    expect(allIds).toContain(pickRandomAvatarId(allIds))
  })

  it("picks accessories with and without none", () => {
    const nonNone = BUILTIN_ACCESSORIES.filter((item) => item.id !== "none").map(
      (item) => item.id,
    )

    for (let i = 0; i < 20; i += 1) {
      expect(nonNone).toContain(pickRandomAccessoryId(false))
    }
  })
})

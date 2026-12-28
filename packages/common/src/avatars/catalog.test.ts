import {
  BUILTIN_ACCESSORIES,
  BUILTIN_AVATARS,
  DEFAULT_ACCESSORY_ID,
  DEFAULT_AVATAR_ID,
  getAccessoryById,
  getAccessoryDataUrl,
  getAccessoryPlacement,
  getAccessorySvgInner,
  getAvatarById,
  getAvatarOutfitPalette,
  getFrontArmsSvg,
  getFrontBodyUnderlaySvg,
  getPeekHandsSvg,
  getPeekShouldersSvg,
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
      expect(
        existsSync(pngPath),
        `Missing PNG for ${item.id}: ${pngPath}`,
      ).toBe(true)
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
    const nonNone = BUILTIN_ACCESSORIES.filter(
      (item) => item.id !== "none",
    ).map((item) => item.id)

    for (let i = 0; i < 20; i += 1) {
      expect(nonNone).toContain(pickRandomAccessoryId(false))
    }
  })

  it("defines valid per-avatar anchors and transforms accessory SVG per avatar", () => {
    const anchorKeys = ["top", "eyes", "lower", "chin", "sides"] as const

    for (const avatar of BUILTIN_AVATARS) {
      for (const key of anchorKeys) {
        const pt = avatar.anchors[key]
        expect(Number.isFinite(pt.x)).toBe(true)
        expect(Number.isFinite(pt.y)).toBe(true)
        expect(pt.x).toBeGreaterThanOrEqual(0)
        expect(pt.x).toBeLessThanOrEqual(128)
        expect(pt.y).toBeGreaterThanOrEqual(0)
        expect(pt.y).toBeLessThanOrEqual(128)

        if (pt.scaleX !== undefined) {
          expect(pt.scaleX).toBeGreaterThanOrEqual(0.5)
          expect(pt.scaleX).toBeLessThanOrEqual(1.6)
        }

        if (pt.scaleY !== undefined) {
          expect(pt.scaleY).toBeGreaterThanOrEqual(0.5)
          expect(pt.scaleY).toBeLessThanOrEqual(1.6)
        }
      }
    }

    expect(getAccessoryPlacement("bloop", "none")).toBeNull()
    expect(getAccessoryPlacement("bloop", "jetpack")).toBeNull()

    const ribbitEyes = getAccessoryPlacement("ribbit", "nerd-glasses")
    const beepEyes = getAccessoryPlacement("beep", "nerd-glasses")
    const shinobiEyes = getAccessoryPlacement("shinobi", "nerd-glasses")

    expect(ribbitEyes?.anchorY).toBeLessThan(45)
    expect(beepEyes?.anchorY).toBeGreaterThan(70)
    expect(shinobiEyes?.anchorX).toBeLessThan(60)

    const rawSvg = getAccessorySvgInner("nerd-glasses")
    const beepSvg = getAccessorySvgInner("nerd-glasses", "beep")

    expect(rawSvg).not.toContain("<g transform=")
    expect(beepSvg).toContain('<g transform="translate(')
  })

  it("rejects prototype keys in accessory SVG helpers", () => {
    const prototypeKeys = [
      "toString",
      "constructor",
      "__proto__",
      "valueOf",
      "hasOwnProperty",
    ]

    for (const key of prototypeKeys) {
      expect(getAccessorySvgInner(key)).toBe("")
      expect(getAccessorySvgInner(key, "bloop")).toBe("")
      expect(getAccessoryDataUrl(key)).toBe("")
      expect(getAccessoryPlacement("bloop", key)).toBeNull()
    }
  })

  it("builds harmonized outfit palettes and valid front/peek body SVGs for every avatar", () => {
    const outfits = ["casual", "spacesuit", "sporty"] as const

    for (const avatar of BUILTIN_AVATARS) {
      for (const outfit of outfits) {
        const palette = getAvatarOutfitPalette({
          avatarId: avatar.id,
          outfit,
        })

        expect(palette.shirtFill).toMatch(/^#[0-9A-Fa-f]{6}$/)
        expect(palette.sleeveFill).toMatch(/^#[0-9A-Fa-f]{6}$/)
        expect(palette.pantsFill).toMatch(/^#[0-9A-Fa-f]{6}$/)
        expect(palette.shoeFill).toMatch(/^#[0-9A-Fa-f]{6}$/)
        expect(palette.handFill).toMatch(/^#[0-9A-Fa-f]{6}$/)
        expect(palette.shirtStroke).toMatch(/^#[0-9A-Fa-f]{6}$/)

        if (outfit !== "spacesuit") {
          expect(palette.handFill.toLowerCase()).toBe(
            avatar.bodyColor.toLowerCase(),
          )
        } else {
          expect(palette.handFill).toBe("#FFFFFF")
        }

        const underlay = getFrontBodyUnderlaySvg({
          palette,
          outfit,
          pose: "idle",
        })
        const armsIdle = getFrontArmsSvg({ palette, outfit, pose: "idle" })
        const armsCelebrate = getFrontArmsSvg({
          palette,
          outfit,
          pose: "celebrate",
        })
        const peekShoulders = getPeekShouldersSvg({ palette, outfit })
        const peekHands = getPeekHandsSvg({ palette })

        for (const markup of [
          underlay,
          armsIdle.leftArmSvg,
          armsIdle.rightArmSvg,
          armsCelebrate.leftArmSvg,
          armsCelebrate.rightArmSvg,
          peekShoulders,
          peekHands,
        ]) {
          expect(markup.length).toBeGreaterThan(20)
          expect(markup).not.toContain("<script")
        }
      }
    }
  })

  it("derives valid shades and strokes from customColors while preserving omitted defaults", () => {
    const base = getAvatarOutfitPalette({ avatarId: "bloop", outfit: "casual" })
    const custom = getAvatarOutfitPalette({
      avatarId: "bloop",
      outfit: "casual",
      customColors: {
        shirt: "#FFFFFF",
        pants: "#1E293B",
        trim: "#EF4444",
      },
    })

    expect(custom.shirtFill).toBe("#FFFFFF")
    expect(custom.shirtShade).toMatch(/^#[0-9a-fA-F]{6}$/)
    expect(custom.shirtStroke).toMatch(/^#[0-9a-fA-F]{6}$/)
    expect(custom.pantsFill).toBe("#1E293B")
    expect(custom.pantsStroke).toMatch(/^#[0-9a-fA-F]{6}$/)
    expect(custom.trimColor).toBe("#EF4444")
    expect(custom.trimShade).toMatch(/^#[0-9a-fA-F]{6}$/)
    // Omitted fields keep the character's base palette
    expect(custom.handFill).toBe(base.handFill)
    expect(custom.shoeFill).toBe(base.shoeFill)
    expect(custom.sleeveFill).toBe(base.sleeveFill)

    const withHands = getAvatarOutfitPalette({
      avatarId: "bloop",
      outfit: "casual",
      customColors: { hands: "#38BDF8" },
    })

    expect(withHands.handFill).toBe("#38BDF8")
    expect(withHands.handShade).toMatch(/^#[0-9a-fA-F]{6}$/)
    expect(withHands.handStroke).toMatch(/^#[0-9a-fA-F]{6}$/)
    expect(withHands.handHighlight).toMatch(/^#[0-9a-fA-F]{6}$/)
  })
})

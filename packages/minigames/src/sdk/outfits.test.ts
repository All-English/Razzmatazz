import {
  BUILTIN_AVATARS,
  getAvatarOutfitPalette,
} from "@razzia/common/avatars"
import {
  resolveSharedOutfit,
  SHARED_OUTFITS,
  type SharedOutfitId,
} from "./outfits"
import { describe, expect, it } from "vitest"

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/

describe("shared SDK outfit closet", () => {
  it("resolves every shared outfit and pairs cleanly with every avatar", () => {
    const outfitIds = Object.keys(SHARED_OUTFITS) as SharedOutfitId[]
    expect(outfitIds).toEqual(
      expect.arrayContaining([
        "chef",
        "miner",
        "explorer",
        "knight",
        "hero",
        "pirate",
      ]),
    )

    for (const id of outfitIds) {
      const spec = resolveSharedOutfit(id)
      expect(spec).not.toBeNull()
      expect(spec?.torsoStyle).toBeTruthy()

      for (const avatar of BUILTIN_AVATARS.slice(0, 6)) {
        const palette = getAvatarOutfitPalette({
          avatarId: avatar.id,
          outfit: spec?.base ?? "casual",
          customColors: spec?.colors,
        })

        expect(palette.shirtFill).toMatch(HEX_COLOR)
        expect(palette.shirtStroke).toMatch(HEX_COLOR)
        expect(palette.pantsFill).toMatch(HEX_COLOR)
        expect(palette.shoeFill).toMatch(HEX_COLOR)
        expect(palette.trimColor).toMatch(HEX_COLOR)
        // Shared outfits omit hands so each character keeps its natural hand color
        expect(palette.handFill).toBe(avatar.bodyColor)
      }
    }
  })

  it("returns null for core outfits, unknown IDs, and prototype keys", () => {
    expect(resolveSharedOutfit(undefined)).toBeNull()
    expect(resolveSharedOutfit("casual")).toBeNull()
    expect(resolveSharedOutfit("spacesuit")).toBeNull()
    expect(resolveSharedOutfit("sporty")).toBeNull()
    expect(resolveSharedOutfit("toString" as SharedOutfitId)).toBeNull()
    expect(resolveSharedOutfit("constructor" as SharedOutfitId)).toBeNull()
    expect(resolveSharedOutfit("__proto__" as SharedOutfitId)).toBeNull()
  })
})

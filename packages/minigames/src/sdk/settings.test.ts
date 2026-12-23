import type { MinigameManifest } from "@razzia/common/types/game"
import { resolveMinigameSettings } from "@razzia/minigames/sdk"
import { describe, expect, it } from "vitest"

const SAMPLE_MANIFEST: MinigameManifest = {
  id: "sample-game",
  name: "Sample Game",
  description: "Test manifest with settings.",
  icon: "",
  kind: "intermission",
  supportsVersus: true,
  supportsPractice: false,
  settings: [
    {
      id: "difficulty",
      label: "Difficulty",
      type: "select",
      options: [
        { value: "easy", label: "Easy" },
        { value: "normal", label: "Normal" },
        { value: "spicy", label: "Spicy" },
      ],
      defaultValue: "normal",
    },
    {
      id: "gems",
      label: "Gems Enabled",
      type: "boolean",
      defaultValue: true,
    },
    {
      id: "heats",
      label: "Heats",
      type: "number",
      min: 1,
      max: 5,
      step: 2,
      defaultValue: 3,
    },
  ],
}

describe("resolveMinigameSettings", () => {
  it("returns empty object when manifest declares no settings", () => {
    const manifest: MinigameManifest = {
      ...SAMPLE_MANIFEST,
      settings: undefined,
    }

    expect(resolveMinigameSettings(manifest, { difficulty: "easy" })).toEqual(
      {},
    )
  })

  it("fills defaults when raw values are omitted", () => {
    expect(resolveMinigameSettings(SAMPLE_MANIFEST)).toEqual({
      difficulty: "normal",
      gems: true,
      heats: 3,
    })
  })

  it("accepts valid values and strips unknown keys", () => {
    expect(
      resolveMinigameSettings(SAMPLE_MANIFEST, {
        difficulty: "spicy",
        gems: false,
        heats: 5,
        extra: "ignored",
      }),
    ).toEqual({
      difficulty: "spicy",
      gems: false,
      heats: 5,
    })
  })

  it("falls back for invalid types/options and clamps/snaps numbers", () => {
    expect(
      resolveMinigameSettings(SAMPLE_MANIFEST, {
        difficulty: "impossible",
        gems: "yes",
        heats: 2.2,
      }),
    ).toEqual({
      difficulty: "normal",
      gems: true,
      heats: 3,
    })

    expect(
      resolveMinigameSettings(SAMPLE_MANIFEST, {
        heats: 99,
      }).heats,
    ).toBe(5)

    expect(
      resolveMinigameSettings(SAMPLE_MANIFEST, {
        heats: -4,
      }).heats,
    ).toBe(1)

    expect(
      resolveMinigameSettings(SAMPLE_MANIFEST, {
        heats: Number.NaN,
      }).heats,
    ).toBe(3)
  })
})

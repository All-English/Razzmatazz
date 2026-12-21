import type { MinigameManifest } from "@razzia/common/types/game"
import { describe, expect, it } from "vitest"
import { isPartyMixEligible } from "./party-mix"

const baseManifest = (
  overrides: Partial<MinigameManifest> = {},
): MinigameManifest => ({
  id: "sample",
  name: "Sample",
  description: "Sample game",
  icon: "",
  kind: "intermission",
  supportsVersus: true,
  supportsPractice: false,
  ...overrides,
})

describe("isPartyMixEligible", () => {
  it("defaults to true for intermission and false for persistent", () => {
    expect(isPartyMixEligible(baseManifest({ kind: "intermission" }))).toBe(
      true,
    )
    expect(isPartyMixEligible(baseManifest({ kind: "persistent" }))).toBe(false)
  })

  it("excludes games that do not support versus", () => {
    expect(
      isPartyMixEligible(
        baseManifest({
          supportsVersus: false,
          partyMixEligible: true,
        }),
      ),
    ).toBe(false)
  })

  it("honors explicit partyMixEligible overrides", () => {
    expect(
      isPartyMixEligible(
        baseManifest({ kind: "intermission", partyMixEligible: false }),
      ),
    ).toBe(false)
    expect(
      isPartyMixEligible(
        baseManifest({ kind: "persistent", partyMixEligible: true }),
      ),
    ).toBe(true)
  })

  it("checks minPlayers when playerCount is provided", () => {
    const manifest = baseManifest({ minPlayers: 4 })

    expect(isPartyMixEligible(manifest)).toBe(true)
    expect(isPartyMixEligible(manifest, 3)).toBe(false)
    expect(isPartyMixEligible(manifest, 4)).toBe(true)
  })
})

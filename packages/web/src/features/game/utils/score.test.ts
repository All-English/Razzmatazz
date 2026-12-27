import { calculatePercentages } from "@razzia/web/features/game/utils/score"
import { describe, expect, it } from "vitest"

describe("calculatePercentages", () => {
  it("returns an empty object when given no responses", () => {
    expect(calculatePercentages({})).toEqual({})
  })

  it("returns 0% for every key when totalSum is zero", () => {
    expect(calculatePercentages({ a: 0, b: 0, c: 0 })).toEqual({
      a: "0%",
      b: "0%",
      c: "0%",
    })
  })

  it("computes rounded percentages for positive totals", () => {
    expect(calculatePercentages({ a: 3, b: 1 })).toEqual({
      a: "75%",
      b: "25%",
    })
  })
})

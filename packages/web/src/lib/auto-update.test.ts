import { describe, expect, it, vi } from "vitest"
import {
  fetchRemoteBuildId,
  hasNewBuild,
  isSafeToAutoReload,
  parseRemoteBuildId,
  shouldSkipReloadForGuard,
} from "./auto-update"

describe("isSafeToAutoReload", () => {
  it("allows idle and launcher routes", () => {
    expect(isSafeToAutoReload("/")).toBe(true)
    expect(isSafeToAutoReload("/manager")).toBe(true)
    expect(isSafeToAutoReload("/manager/config")).toBe(true)
    expect(isSafeToAutoReload("/manager/quizz")).toBe(true)
    expect(isSafeToAutoReload("/manager/quizz/")).toBe(true)
    expect(isSafeToAutoReload("/manager/sandbox")).toBe(true)
  })

  it("blocks active party and quiz editor routes", () => {
    expect(isSafeToAutoReload("/party/room1")).toBe(false)
    expect(isSafeToAutoReload("/party/manager/room1")).toBe(false)
    expect(isSafeToAutoReload("/manager/quizz/abc123")).toBe(false)
  })
})

describe("parseRemoteBuildId", () => {
  it("returns trimmed buildId for valid payloads", () => {
    expect(parseRemoteBuildId({ buildId: "1.1.0-abc-1234" })).toBe(
      "1.1.0-abc-1234",
    )
    expect(parseRemoteBuildId({ buildId: "  1.1.0-xyz  " })).toBe("1.1.0-xyz")
  })

  it("returns null for invalid payloads", () => {
    expect(parseRemoteBuildId({ buildId: "" })).toBeNull()
    expect(parseRemoteBuildId({ buildId: "   " })).toBeNull()
    expect(parseRemoteBuildId({ version: "1.1.0" })).toBeNull()
    expect(parseRemoteBuildId({ buildId: 123 })).toBeNull()
    expect(parseRemoteBuildId("1.1.0-abc")).toBeNull()
    expect(parseRemoteBuildId(null)).toBeNull()
  })
})

describe("hasNewBuild", () => {
  it("detects when remote build differs from current build", () => {
    expect(hasNewBuild("build-a", "build-b")).toBe(true)
    expect(hasNewBuild("build-a", "build-a")).toBe(false)
    expect(hasNewBuild("build-a", null)).toBe(false)
    expect(hasNewBuild("", "build-b")).toBe(false)
  })
})

describe("shouldSkipReloadForGuard", () => {
  it("skips reload only when guard matches remote buildId", () => {
    expect(shouldSkipReloadForGuard("build-b", "build-b")).toBe(true)
    expect(shouldSkipReloadForGuard("build-a", "build-b")).toBe(false)
    expect(shouldSkipReloadForGuard(null, "build-b")).toBe(false)
  })
})

describe("fetchRemoteBuildId", () => {
  it("returns parsed buildId on 200 valid JSON", async () => {
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ buildId: "1.1.0-new", version: "1.1.0" }),
    } as Response)

    const result = await fetchRemoteBuildId(mockFetch)

    expect(result).toBe("1.1.0-new")
    expect(mockFetch).toHaveBeenCalledTimes(1)
  })

  it("returns null on invalid JSON, HTTP error, or network rejection", async () => {
    const invalidJsonFetch = vi.fn<typeof fetch>().mockResolvedValue({
      ok: true,
      json: () => Promise.reject(new Error("Invalid JSON")),
    } as unknown as Response)
    const serverErrorFetch = vi.fn<typeof fetch>().mockResolvedValue({
      ok: false,
      status: 500,
    } as Response)
    const networkErrorFetch = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new Error("Offline"))

    expect(await fetchRemoteBuildId(invalidJsonFetch)).toBeNull()
    expect(await fetchRemoteBuildId(serverErrorFetch)).toBeNull()
    expect(await fetchRemoteBuildId(networkErrorFetch)).toBeNull()
  })
})

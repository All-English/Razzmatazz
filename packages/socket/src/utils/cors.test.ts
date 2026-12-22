import { isOriginAllowed, parseAllowedOrigins } from "@razzia/socket/utils/cors"
import { describe, expect, it } from "vitest"

describe("cors utils", () => {
  it("parses comma-separated origins, trims whitespace, and strips trailing slashes", () => {
    expect(parseAllowedOrigins(undefined)).toEqual([])
    expect(parseAllowedOrigins("   ")).toEqual([])
    expect(
      parseAllowedOrigins(
        " https://app.example.com/ , , https://*.preview.example.com///, http://example.org:8080/ ",
      ),
    ).toEqual([
      "https://app.example.com",
      "https://*.preview.example.com",
      "http://example.org:8080",
    ])
  })

  it("always allows missing origins and localhost/127.0.0.1 origins", () => {
    expect(isOriginAllowed(undefined, [])).toBe(true)
    expect(isOriginAllowed("", [])).toBe(true)
    expect(isOriginAllowed("http://localhost", [])).toBe(true)
    expect(isOriginAllowed("https://localhost", [])).toBe(true)
    expect(isOriginAllowed("http://localhost:3000", [])).toBe(true)
    expect(isOriginAllowed("https://localhost:5173/", [])).toBe(true)
    expect(isOriginAllowed("http://127.0.0.1", [])).toBe(true)
    expect(isOriginAllowed("https://127.0.0.1:4173", [])).toBe(true)
    expect(isOriginAllowed("http://localhost.evil.com", [])).toBe(false)
    expect(isOriginAllowed("https://127.0.0.1.evil.com", [])).toBe(false)
  })

  it("matches exact origins and safe wildcard patterns without allowing path/scheme/port bypasses", () => {
    const allowed = parseAllowedOrigins(
      "https://app.example.com/, https://*.example.net, https://prefix-*.netlify.app",
    )

    expect(isOriginAllowed("https://app.example.com", allowed)).toBe(true)
    expect(isOriginAllowed("https://APP.EXAMPLE.COM/", allowed)).toBe(true)
    expect(isOriginAllowed("https://app.example.com:8443", allowed)).toBe(false)
    expect(isOriginAllowed("http://app.example.com", allowed)).toBe(false)

    expect(isOriginAllowed("https://sub.example.net", allowed)).toBe(true)
    expect(isOriginAllowed("https://a.b.example.net", allowed)).toBe(true)
    expect(isOriginAllowed("https://example.net", allowed)).toBe(false)
    expect(isOriginAllowed("http://sub.example.net", allowed)).toBe(false)
    expect(isOriginAllowed("https://evil.com/example.net", allowed)).toBe(false)
    expect(isOriginAllowed("https://evil.com?.example.net", allowed)).toBe(
      false,
    )
    expect(isOriginAllowed("https://evil.com#.example.net", allowed)).toBe(
      false,
    )
    expect(isOriginAllowed("https://evil.com:443.example.net", allowed)).toBe(
      false,
    )
    expect(isOriginAllowed("https://evil.com@.example.net", allowed)).toBe(
      false,
    )
    expect(isOriginAllowed("https://sub.evil-example.net", allowed)).toBe(false)

    expect(isOriginAllowed("https://prefix-123.netlify.app", allowed)).toBe(
      true,
    )
    expect(
      isOriginAllowed("https://prefix-deploy-preview-42.netlify.app", allowed),
    ).toBe(true)
    expect(isOriginAllowed("https://other-123.netlify.app", allowed)).toBe(
      false,
    )
    expect(isOriginAllowed("https://prefix-a/b.netlify.app", allowed)).toBe(
      false,
    )
  })
})

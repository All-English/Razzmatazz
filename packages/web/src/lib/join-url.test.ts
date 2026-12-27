import { isLoopbackHostname, resolveJoinOrigin } from "@razzia/web/lib/join-url"
import { describe, expect, it } from "vitest"

describe("join-url client helper", () => {
  describe("isLoopbackHostname", () => {
    it("matches localhost, IPv4 loopback, and IPv6 loopback", () => {
      expect(isLoopbackHostname("localhost")).toBe(true)
      expect(isLoopbackHostname("LOCALHOST")).toBe(true)
      expect(isLoopbackHostname("127.0.0.1")).toBe(true)
      expect(isLoopbackHostname("[::1]")).toBe(true)
      expect(isLoopbackHostname("::1")).toBe(true)
    })

    it("returns false for LAN IPs and public domains", () => {
      expect(isLoopbackHostname("192.168.1.50")).toBe(false)
      expect(isLoopbackHostname("razzmatazz.example.com")).toBe(false)
    })
  })

  describe("resolveJoinOrigin", () => {
    it("replaces loopback host with lanIp while preserving protocol and port", () => {
      expect(
        resolveJoinOrigin({
          windowOrigin: "http://localhost:3000",
          lanIp: "192.168.1.42",
        }),
      ).toEqual({
        joinOrigin: "http://192.168.1.42:3000",
        isLocalhost: false,
      })

      expect(
        resolveJoinOrigin({
          windowOrigin: "http://127.0.0.1",
          lanIp: "10.0.0.9",
        }),
      ).toEqual({
        joinOrigin: "http://10.0.0.9",
        isLocalhost: false,
      })
    })

    it("prefers publicJoinUrl over lanIp when on loopback", () => {
      expect(
        resolveJoinOrigin({
          windowOrigin: "http://localhost:3000",
          publicJoinUrl: "https://play.example.com/lobby",
          lanIp: "192.168.1.42",
        }),
      ).toEqual({
        joinOrigin: "https://play.example.com",
        isLocalhost: false,
      })
    })

    it("leaves non-loopback windowOrigin untouched even when overrides exist", () => {
      expect(
        resolveJoinOrigin({
          windowOrigin: "https://razzmatazz.netlify.app",
          publicJoinUrl: "http://192.168.1.50:3050",
          lanIp: "192.168.1.50",
        }),
      ).toEqual({
        joinOrigin: "https://razzmatazz.netlify.app",
        isLocalhost: false,
      })
    })

    it("stays localhost with warning flag when no override is available", () => {
      expect(
        resolveJoinOrigin({
          windowOrigin: "http://localhost:3000",
        }),
      ).toEqual({
        joinOrigin: "http://localhost:3000",
        isLocalhost: true,
      })
    })
  })
})

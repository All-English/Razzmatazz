import {
  detectLanIpv4,
  getServerJoinUrlInfo,
  normalizeLanIp,
  normalizePublicJoinUrl,
} from "@razzia/socket/utils/join-url"
import type os from "os"
import { describe, expect, it } from "vitest"

const makeIpv4 = (
  address: string,
  internal = false,
): os.NetworkInterfaceInfo => ({
  address,
  netmask: "255.255.255.0",
  family: "IPv4",
  mac: "00:11:22:33:44:55",
  internal,
  cidr: `${address}/24`,
})

const makeIpv6 = (address: string): os.NetworkInterfaceInfo => ({
  address,
  netmask: "ffff:ffff:ffff:ffff::",
  family: "IPv6",
  mac: "00:11:22:33:44:55",
  internal: false,
  cidr: `${address}/64`,
  scopeid: 0,
})

describe("join-url utils", () => {
  describe("normalizePublicJoinUrl", () => {
    it("returns normalized origin for valid http/https URLs", () => {
      expect(normalizePublicJoinUrl("http://192.168.1.50:3050/")).toBe(
        "http://192.168.1.50:3050",
      )
      expect(
        normalizePublicJoinUrl("  https://play.example.com/some/path?x=1  "),
      ).toBe("https://play.example.com")
    })

    it("rejects empty, invalid, or non-http(s) URLs", () => {
      expect(normalizePublicJoinUrl(undefined)).toBeUndefined()
      expect(normalizePublicJoinUrl("   ")).toBeUndefined()
      expect(normalizePublicJoinUrl("not-a-url")).toBeUndefined()
      expect(normalizePublicJoinUrl("ftp://192.168.1.50")).toBeUndefined()
    })
  })

  describe("normalizeLanIp", () => {
    it("accepts non-loopback host or IP strings", () => {
      expect(normalizeLanIp("  192.168.1.42  ")).toBe("192.168.1.42")
      expect(normalizeLanIp("classroom.local")).toBe("classroom.local")
    })

    it("rejects empty, whitespace-containing, or loopback values", () => {
      expect(normalizeLanIp(undefined)).toBeUndefined()
      expect(normalizeLanIp("")).toBeUndefined()
      expect(normalizeLanIp("192.168.1.1 192.168.1.2")).toBeUndefined()
      expect(normalizeLanIp("localhost")).toBeUndefined()
      expect(normalizeLanIp("127.0.0.1")).toBeUndefined()
      expect(normalizeLanIp("::1")).toBeUndefined()
      expect(normalizeLanIp("[::1]")).toBeUndefined()
    })
  })

  describe("detectLanIpv4", () => {
    it("prefers real-NIC 192.168.x.x over utun, docker0, loopback, link-local, and IPv6", () => {
      const interfaces: NodeJS.Dict<os.NetworkInterfaceInfo[]> = {
        lo0: [makeIpv4("127.0.0.1", true)],
        utun0: [makeIpv4("10.8.0.5")],
        docker0: [makeIpv4("172.17.0.1")],
        en1: [makeIpv4("169.254.12.34"), makeIpv6("fe80::1")],
        en0: [makeIpv4("192.168.0.25")],
      }

      expect(detectLanIpv4(interfaces, false)).toBe("192.168.0.25")
    })

    it("prefers 10.x.x.x over 172.16-31.x.x on real NICs", () => {
      const interfaces: NodeJS.Dict<os.NetworkInterfaceInfo[]> = {
        eth0: [makeIpv4("172.20.0.10")],
        wlan0: [makeIpv4("10.0.1.15")],
      }

      expect(detectLanIpv4(interfaces, false)).toBe("10.0.1.15")
    })

    it("suppresses Docker bridge 172.16-31.x.x addresses inside a container", () => {
      const interfaces: NodeJS.Dict<os.NetworkInterfaceInfo[]> = {
        lo: [makeIpv4("127.0.0.1", true)],
        eth0: [makeIpv4("172.18.0.2")],
      }

      expect(detectLanIpv4(interfaces, true)).toBeUndefined()
    })

    it("keeps 192.168.x.x when running in Docker host network mode", () => {
      const interfaces: NodeJS.Dict<os.NetworkInterfaceInfo[]> = {
        docker0: [makeIpv4("172.17.0.1")],
        eth0: [makeIpv4("192.168.1.99")],
      }

      expect(detectLanIpv4(interfaces, true)).toBe("192.168.1.99")
    })
  })

  describe("getServerJoinUrlInfo", () => {
    it("respects PUBLIC_JOIN_URL and LAN_IP overrides", () => {
      const info = getServerJoinUrlInfo({
        PUBLIC_JOIN_URL: "http://192.168.1.50:3050/",
        LAN_IP: "192.168.1.50",
      })

      expect(info).toEqual({
        publicJoinUrl: "http://192.168.1.50:3050",
        lanIp: "192.168.1.50",
      })
    })

    it("ignores invalid PUBLIC_JOIN_URL and loopback LAN_IP", () => {
      const info = getServerJoinUrlInfo({
        PUBLIC_JOIN_URL: "invalid",
        LAN_IP: "localhost",
      })

      expect(info.publicJoinUrl).toBeUndefined()
      expect(info.lanIp).not.toBe("localhost")
    })
  })
})

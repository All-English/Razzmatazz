import { EVENTS } from "@razzia/common/constants"
import { afterEach, describe, expect, it, vi } from "vitest"
import {
  clearMinigamePacketBuffer,
  createMinigameBridgeController,
  getBufferedMinigameTimeLeft,
  handleIncomingMinigamePacket,
  installMinigamePacketBuffer,
  MAX_BUFFERED_PACKETS_PER_MINIGAME,
  type MinigameEventPacket,
} from "./useMinigameBridge"

describe("useMinigameBridge packet buffer", () => {
  afterEach(() => {
    clearMinigamePacketBuffer()
    vi.restoreAllMocks()
  })

  it("buffers early packets before subscribe and replays them once subscribed", async () => {
    handleIncomingMinigamePacket({
      minigameId: "meteor-slice",
      event: "state",
      payload: { phase: "start", timeLeft: 45 },
    })

    expect(getBufferedMinigameTimeLeft("meteor-slice")).toBe(45)

    const bridge = createMinigameBridgeController("meteor-slice")
    const detach = bridge.attach()
    const received: unknown[] = []

    const unsub = bridge.onEvent("state", (payload) => {
      received.push(payload)
    })

    expect(received).toEqual([{ phase: "start", timeLeft: 45 }])

    // Wait for microtask drain
    await Promise.resolve()

    const receivedLater: unknown[] = []
    const unsubLater = bridge.onEvent("state", (payload) => {
      receivedLater.push(payload)
    })

    expect(receivedLater).toEqual([])

    unsubLater()
    unsub()
    detach()
  })

  it("preserves buffered packets across synchronous StrictMode double-mount", async () => {
    handleIncomingMinigamePacket({
      minigameId: "floor-is-lava",
      event: "init",
      payload: { seed: 7 },
    })

    const bridge = createMinigameBridgeController("floor-is-lava")
    const detach = bridge.attach()

    const mount1: unknown[] = []
    const unsub1 = bridge.onEvent("init", (p) => mount1.push(p))
    // Simulate synchronous StrictMode cleanup before microtask drains
    unsub1()

    const mount2: unknown[] = []
    const unsub2 = bridge.onEvent("init", (p) => mount2.push(p))

    expect(mount1).toEqual([{ seed: 7 }])
    expect(mount2).toEqual([{ seed: 7 }])

    await Promise.resolve()

    unsub2()
    detach()
  })

  it("bounds buffered packets per minigame and clears cleanly", () => {
    for (let i = 0; i < MAX_BUFFERED_PACKETS_PER_MINIGAME + 10; i += 1) {
      handleIncomingMinigamePacket({
        minigameId: "beat-drumming",
        event: "note",
        payload: { seq: i },
      })
    }

    const bridge = createMinigameBridgeController("beat-drumming")
    const received: Array<{ seq: number }> = []
    const unsub = bridge.onEvent("note", (p) =>
      received.push(p as { seq: number }),
    )

    expect(received).toHaveLength(MAX_BUFFERED_PACKETS_PER_MINIGAME)
    expect(received[0].seq).toBe(10)
    expect(received[received.length - 1].seq).toBe(
      MAX_BUFFERED_PACKETS_PER_MINIGAME + 9,
    )

    unsub()

    handleIncomingMinigamePacket({
      minigameId: "beat-drumming",
      event: "note",
      payload: { seq: 999 },
    })
    clearMinigamePacketBuffer("beat-drumming")

    const afterClear: unknown[] = []
    const unsub2 = bridge.onEvent("note", (p) => afterClear.push(p))

    expect(afterClear).toEqual([])
    unsub2()
  })

  it("isolates throwing handlers and iterates safely when handlers unsubscribe", () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {
      /* Empty */
    })
    const times: number[] = []
    const bridge = createMinigameBridgeController("crown-chase", (t) =>
      times.push(t),
    )
    const detach = bridge.attach()
    const calls: string[] = []

    const unsubSelf = bridge.onEvent("state", () => {
      calls.push("first")
      unsubSelf()
    })

    const unsubThrowing = bridge.onEvent("state", () => {
      calls.push("throwing")
      throw new Error("boom")
    })

    const unsubLast = bridge.onEvent("state", () => {
      calls.push("last")
    })

    handleIncomingMinigamePacket({
      minigameId: "crown-chase",
      event: "state",
      payload: { timeLeft: 12 },
    })

    expect(calls).toEqual(["first", "throwing", "last"])
    expect(times).toEqual([12])
    expect(errorSpy).toHaveBeenCalledTimes(1)

    unsubThrowing()
    unsubLast()
    detach()
  })

  it("installs socket listener at most once per socket instance", () => {
    const listeners: Array<(_packet: MinigameEventPacket) => void> = []
    const mockSocket = {
      on: vi.fn(
        (
          _event: typeof EVENTS.MINIGAME.EVENT,
          listener: (_packet: MinigameEventPacket) => void,
        ) => {
          listeners.push(listener)
        },
      ),
    }

    installMinigamePacketBuffer(mockSocket)
    installMinigamePacketBuffer(mockSocket)

    expect(mockSocket.on).toHaveBeenCalledTimes(1)
    expect(mockSocket.on).toHaveBeenCalledWith(
      EVENTS.MINIGAME.EVENT,
      expect.any(Function),
    )
  })

  it("skips buffering packets when on /manager/sandbox routes", () => {
    const originalWindow: (Window & typeof globalThis) | undefined =
      typeof window === "undefined" ? undefined : window

    const setPathname = (pathname: string) => {
      globalThis.window = {
        location: { pathname },
      } as unknown as Window & typeof globalThis
    }

    try {
      setPathname("/manager/sandbox")
      handleIncomingMinigamePacket({
        minigameId: "meteor-slice",
        event: "state",
        payload: { source: "sandbox", timeLeft: 99 },
      })

      setPathname("/manager/sandbox/debug")
      handleIncomingMinigamePacket({
        minigameId: "meteor-slice",
        event: "state",
        payload: { source: "sandbox-subpath", timeLeft: 88 },
      })

      expect(getBufferedMinigameTimeLeft("meteor-slice")).toBeNull()

      setPathname("/party/manager/room-1")
      handleIncomingMinigamePacket({
        minigameId: "meteor-slice",
        event: "state",
        payload: { source: "live", timeLeft: 30 },
      })

      expect(getBufferedMinigameTimeLeft("meteor-slice")).toBe(30)

      const bridge = createMinigameBridgeController("meteor-slice")
      const received: unknown[] = []
      const unsub = bridge.onEvent("state", (p) => received.push(p))

      expect(received).toEqual([{ source: "live", timeLeft: 30 }])
      unsub()
    } finally {
      if (originalWindow === undefined) {
        // @ts-expect-error restore undefined window in node test environment
        delete globalThis.window
      } else {
        globalThis.window = originalWindow
      }
    }
  })
})

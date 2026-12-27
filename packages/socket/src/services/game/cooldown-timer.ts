import { EVENTS, NO_TIME_LIMIT } from "@razzia/common/constants"
import type { Server } from "@razzia/common/types/game/socket"

export class CooldownTimer {
  private readonly io: Server
  private readonly gameId: string
  private active = false
  private interval: ReturnType<typeof setInterval> | null = null
  private resolvePending: (() => void) | null = null

  constructor(io: Server, gameId: string) {
    this.io = io
    this.gameId = gameId
  }

  start(seconds: number): Promise<void> {
    if (this.active) {
      console.warn(
        `CooldownTimer.start(${seconds}) called while already active — ignoring`,
      )

      return Promise.resolve()
    }

    this.active = true

    if (seconds === NO_TIME_LIMIT) {
      return new Promise<void>((resolve) => {
        this.resolvePending = resolve
      })
    }

    if (seconds <= 0) {
      this.active = false

      return Promise.resolve()
    }

    let count = seconds - 1

    return new Promise<void>((resolve) => {
      this.resolvePending = resolve
      this.interval = setInterval(() => {
        if (!this.active || count <= 0) {
          this.finish()

          return
        }

        this.io.to(this.gameId).emit(EVENTS.GAME.COOLDOWN, count)
        count -= 1
      }, 1000)
    })
  }

  abort(): void {
    this.finish()
  }

  private finish(): void {
    if (this.interval !== null) {
      clearInterval(this.interval)
      this.interval = null
    }

    this.active = false

    const resolve = this.resolvePending
    this.resolvePending = null
    resolve?.()
  }
}

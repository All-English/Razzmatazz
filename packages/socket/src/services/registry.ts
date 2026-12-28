import type Game from "@razzia/socket/services/game"
import { registerInviteCodeChecker } from "@razzia/socket/services/invite-codes"
import dayjs from "dayjs"

interface EmptyGame {
  since: number
  game: Game
}

export const MAX_CONCURRENT_GAMES = 500

class Registry {
  private static instance: Registry | null = null
  private games: Game[] = []
  private readonly gamesById = new Map<string, Game>()
  private readonly gamesByInviteCode = new Map<string, Game>()
  private readonly emptyGamesById = new Map<string, EmptyGame>()
  private cleanupInterval: ReturnType<typeof setInterval> | null = null
  private readonly EMPTY_GAME_TIMEOUT_MINUTES = 5
  private readonly CLEANUP_INTERVAL_MS = 60_000

  private constructor() {
    registerInviteCodeChecker((code) => Boolean(this.getGameByInviteCode(code)))
    this.startCleanupTask()
  }

  static getInstance(): Registry {
    Registry.instance ??= new Registry()

    return Registry.instance
  }

  addGame(game: Game): void {
    this.games.push(game)
    this.gamesById.set(game.gameId, game)
    this.gamesByInviteCode.set(game.inviteCode, game)
    console.log(`Game ${game.gameId} added. Total games: ${this.games.length}`)
  }

  getGameById(gameId: string): Game | undefined {
    return this.gamesById.get(gameId)
  }

  getGameByInviteCode(inviteCode: string): Game | undefined {
    return this.gamesByInviteCode.get(inviteCode)
  }

  getPlayerGame(gameId: string, clientId: string): Game | undefined {
    const game = this.gamesById.get(gameId)

    return game?.players.some((p) => p.clientId === clientId) ? game : undefined
  }

  getManagerGame(gameId: string, clientId: string): Game | undefined {
    const game = this.gamesById.get(gameId)

    return game?.manager.clientId === clientId ? game : undefined
  }

  getGamesByManagerClientId(clientId: string): Game[] {
    return this.games.filter((g) => g.manager.clientId === clientId)
  }

  getGameByManagerSocketId(socketId: string): Game | undefined {
    return this.games.find((g) => g.manager.id === socketId)
  }

  getGamesByManagerSocketId(socketId: string): Game[] {
    return this.games.filter((g) => g.manager.id === socketId)
  }

  getGameByPlayerSocketId(socketId: string): Game | undefined {
    return this.games.find((g) => g.players.some((p) => p.id === socketId))
  }

  getGamesByPlayerSocketId(socketId: string): Game[] {
    return this.games.filter((g) => g.players.some((p) => p.id === socketId))
  }

  markGameAsEmpty(game: Game): void {
    if (!this.emptyGamesById.has(game.gameId)) {
      this.emptyGamesById.set(game.gameId, {
        since: dayjs().unix(),
        game,
      })
      console.log(
        `Game ${game.gameId} marked as empty. Total empty games: ${this.emptyGamesById.size}`,
      )
    }
  }

  reactivateGame(gameId: string): void {
    if (this.emptyGamesById.delete(gameId)) {
      console.log(
        `Game ${gameId} reactivated. Remaining empty games: ${this.emptyGamesById.size}`,
      )
    }
  }

  removeGame(gameId: string): boolean {
    const game = this.gamesById.get(gameId)

    if (!game) {
      this.emptyGamesById.delete(gameId)

      return false
    }

    game.destroy()
    this.gamesById.delete(gameId)
    this.gamesByInviteCode.delete(game.inviteCode)
    this.emptyGamesById.delete(gameId)
    this.games = this.games.filter((g) => g.gameId !== gameId)
    console.log(`Game ${gameId} removed. Total games: ${this.games.length}`)

    return true
  }

  getAllGames(): Game[] {
    return [...this.games]
  }

  getGameCount(): number {
    return this.gamesById.size
  }

  getEmptyGameCount(): number {
    return this.emptyGamesById.size
  }

  cleanupEmptyGames(): void {
    const now = dayjs()
    const removed: EmptyGame[] = []

    for (const [gameId, entry] of this.emptyGamesById.entries()) {
      if (
        now.diff(dayjs.unix(entry.since), "minute") >=
        this.EMPTY_GAME_TIMEOUT_MINUTES
      ) {
        removed.push(entry)
        this.emptyGamesById.delete(gameId)
      }
    }

    if (removed.length === 0) {
      return
    }

    const removedGameIds = new Set<string>()

    for (const item of removed) {
      item.game.resetAllAndLeave("errors:game.managerDisconnected")
      item.game.destroy()
      removedGameIds.add(item.game.gameId)
      this.gamesById.delete(item.game.gameId)
      this.gamesByInviteCode.delete(item.game.inviteCode)
    }

    this.games = this.games.filter((g) => !removedGameIds.has(g.gameId))

    console.log(
      `Removed ${removed.length} empty game(s). Remaining games: ${this.games.length}`,
    )
  }

  private startCleanupTask(): void {
    this.cleanupInterval = setInterval(() => {
      this.cleanupEmptyGames()
    }, this.CLEANUP_INTERVAL_MS)
    this.cleanupInterval.unref()

    console.log("Game cleanup task started")
  }

  stopCleanupTask(): void {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval)
      this.cleanupInterval = null
      console.log("Game cleanup task stopped")
    }
  }

  cleanup(): void {
    this.stopCleanupTask()

    for (const game of this.games) {
      game.destroy()
    }

    this.games = []
    this.gamesById.clear()
    this.gamesByInviteCode.clear()
    this.emptyGamesById.clear()
    console.log("Registry cleaned up")
  }
}

export default Registry

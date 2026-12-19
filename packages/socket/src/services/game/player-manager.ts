import { EVENTS } from "@razzia/common/constants"
import type { Player } from "@razzia/common/types/game"
import type { Server, Socket } from "@razzia/common/types/game/socket"
import { usernameValidator } from "@razzia/common/validators/auth"
import { throttle } from "@razzia/socket/utils/throttle"

export class PlayerManager {
  private readonly io: Server
  private readonly gameId: string
  private readonly getManagerId: () => string
  private readonly isStarted: () => boolean
  private players: Player[] = []

  readonly broadcastCount = throttle(() => {
    this.io.to(this.gameId).emit(EVENTS.GAME.TOTAL_PLAYERS, this.joinedCount())
  })

  constructor(
    io: Server,
    gameId: string,
    getManagerId: () => string,
    isStarted: () => boolean,
  ) {
    this.io = io
    this.gameId = gameId
    this.getManagerId = getManagerId
    this.isStarted = isStarted
  }

  join(socket: Socket, username: string): void {
    const clientId = socket.handshake.auth.clientId as string

    const existingPlayer = this.findByClientId(clientId)
    if (existingPlayer) {
      if (existingPlayer.id === socket.id) {
        socket.emit(EVENTS.GAME.SUCCESS_JOIN, this.gameId)

        return
      }

      socket.emit(
        EVENTS.GAME.ERROR_MESSAGE,
        "errors:game.playerAlreadyConnected",
      )

      return
    }

    const result = usernameValidator.safeParse(username)

    if (result.error) {
      socket.emit(EVENTS.GAME.ERROR_MESSAGE, result.error.issues[0].message)

      return
    }

    const trimmedUsername = result.data
    const normalizedUsername = trimmedUsername.toLowerCase()
    const isNameTaken = this.players.some(
      (p) => p.username.trim().toLowerCase() === normalizedUsername,
    )

    if (isNameTaken) {
      socket.emit(EVENTS.GAME.ERROR_MESSAGE, "errors:game.usernameTaken")

      return
    }

    socket.join(this.gameId)

    const player: Player = {
      id: socket.id,
      clientId,
      connected: true,
      username: trimmedUsername,
      points: 0,
      streak: 0,
      practiceRound: 1,
    }

    this.players.push(player)
    this.io.to(this.getManagerId()).emit(EVENTS.MANAGER.NEW_PLAYER, player)
    this.broadcastCount()
    socket.emit(EVENTS.GAME.SUCCESS_JOIN, this.gameId)
  }

  kick(socket: Socket, playerId: string): boolean {
    if (this.getManagerId() !== socket.id) {
      return false
    }

    const player = this.findById(playerId)

    if (!player) {
      return false
    }

    this.players = this.players.filter((p) => p.id !== playerId)

    this.io.in(playerId).socketsLeave(this.gameId)
    this.io.to(player.id).emit(EVENTS.GAME.RESET, "errors:game.kickedByManager")
    this.io
      .to(this.getManagerId())
      .emit(EVENTS.MANAGER.PLAYER_KICKED, player.id)
    this.broadcastCount()

    return true
  }

  remove(socketId: string): Player | undefined {
    const player = this.findById(socketId)

    if (!player) {
      return undefined
    }

    this.players = this.players.filter((p) => p.id !== socketId)

    return player
  }

  removeByClientId(clientId: string): Player | undefined {
    const player = this.findByClientId(clientId)

    if (!player) {
      return undefined
    }

    this.players = this.players.filter((p) => p.clientId !== clientId)

    return player
  }

  setDisconnected(socketId: string): void {
    const player = this.findById(socketId)

    if (player) {
      player.connected = false
    }
  }

  updateSocketId(oldId: string, newId: string): void {
    const player = this.findById(oldId)

    if (player) {
      player.id = newId
    }
  }

  replace(players: Player[]): void {
    this.players = players
  }

  resetScores(): void {
    for (const player of this.players) {
      player.points = 0
      player.streak = 0
      player.practiceRound = 1
    }
  }

  findById(socketId: string): Player | undefined {
    return this.players.find((p) => p.id === socketId)
  }

  findByClientId(clientId: string): Player | undefined {
    return this.players.find((p) => p.clientId === clientId)
  }

  getAll(): Player[] {
    return this.players
  }

  count(): number {
    return this.players.length
  }

  connectedCount(): number {
    return this.players.filter((p) => p.connected).length
  }

  joinedCount(): number {
    return this.isStarted() ? this.players.length : this.connectedCount()
  }
}

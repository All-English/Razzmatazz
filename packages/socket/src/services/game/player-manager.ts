import {
  DEFAULT_ACCESSORY_ID,
  isValidAccessoryId,
  isValidAvatarId,
  pickRandomAvatarId,
} from "@razzia/common/avatars"
import { EVENTS } from "@razzia/common/constants"
import type { Player, TeamId } from "@razzia/common/types/game"
import type { Server, Socket } from "@razzia/common/types/game/socket"
import { usernameValidator } from "@razzia/common/validators/auth"
import { throttle } from "@razzia/socket/utils/throttle"
import crypto from "crypto"

export const MAX_PLAYERS_PER_GAME = 100

export interface PlayerManagerOptions {
  io: Server
  gameId: string
  getManagerId: () => string
  isStarted: () => boolean
}

const constantTimeTokenEquals = (
  expected: string,
  candidate: string,
): boolean => {
  const hashA = crypto.createHash("sha256").update(expected).digest()
  const hashB = crypto.createHash("sha256").update(candidate).digest()

  return crypto.timingSafeEqual(hashA, hashB)
}

export class PlayerManager {
  private readonly io: Server
  private readonly gameId: string
  private readonly getManagerId: () => string
  private readonly isStarted: () => boolean
  private readonly reconnectTokens = new Map<string, string>()
  private players: Player[] = []

  readonly broadcastCount = throttle(() => {
    this.io.to(this.gameId).emit(EVENTS.GAME.TOTAL_PLAYERS, this.joinedCount())
  })

  constructor(options: PlayerManagerOptions) {
    this.io = options.io
    this.gameId = options.gameId
    this.getManagerId = options.getManagerId
    this.isStarted = options.isStarted
  }

  getReconnectToken(clientId: string): string | undefined {
    return this.reconnectTokens.get(clientId)
  }

  verifyReconnectToken(clientId: string, token: string | undefined): boolean {
    const stored = this.reconnectTokens.get(clientId)

    if (!stored) {
      return true
    }

    if (typeof token !== "string" || token.length === 0) {
      return false
    }

    return constantTimeTokenEquals(stored, token)
  }

  join(socket: Socket, username: string): Player | null {
    const clientId = socket.handshake.auth.clientId as string

    const existingPlayer = this.findByClientId(clientId)

    if (existingPlayer) {
      if (existingPlayer.id === socket.id) {
        const token = this.reconnectTokens.get(clientId)
        socket.emit(
          EVENTS.GAME.SUCCESS_JOIN,
          token ? { gameId: this.gameId, reconnectToken: token } : this.gameId,
        )

        return null
      }

      socket.emit(
        EVENTS.GAME.ERROR_MESSAGE,
        "errors:game.playerAlreadyConnected",
      )

      return null
    }

    if (this.players.length >= MAX_PLAYERS_PER_GAME) {
      socket.emit(EVENTS.GAME.ERROR_MESSAGE, "errors:game.roomFull")

      return null
    }

    const result = usernameValidator.safeParse(username)

    if (result.error) {
      socket.emit(EVENTS.GAME.ERROR_MESSAGE, result.error.issues[0].message)

      return null
    }

    const trimmedUsername = result.data
    const normalizedUsername = trimmedUsername.toLowerCase()
    const isNameTaken = this.players.some(
      (p) => p.username.trim().toLowerCase() === normalizedUsername,
    )

    if (isNameTaken) {
      socket.emit(EVENTS.GAME.ERROR_MESSAGE, "errors:game.usernameTaken")

      return null
    }

    socket.join(this.gameId)

    const usedAvatars = this.players
      .map((p) => p.avatar)
      .filter((id): id is string => typeof id === "string" && id.length > 0)

    const player: Player = {
      id: socket.id,
      clientId,
      connected: true,
      username: trimmedUsername,
      points: 0,
      streak: 0,
      practiceRound: 1,
      avatar: pickRandomAvatarId(usedAvatars),
      accessory: DEFAULT_ACCESSORY_ID,
      ready: false,
    }

    const reconnectToken = crypto.randomBytes(24).toString("hex")
    this.reconnectTokens.set(clientId, reconnectToken)
    this.players.push(player)

    this.io.to(this.getManagerId()).emit(EVENTS.MANAGER.NEW_PLAYER, player)
    this.broadcastCount()
    socket.emit(EVENTS.GAME.SUCCESS_JOIN, {
      gameId: this.gameId,
      reconnectToken,
    })
    socket.emit(EVENTS.PLAYER.UPDATE, player)

    return player
  }

  updateAvatar(
    socket: Socket,
    avatar?: string,
    accessory?: string,
  ): Player | undefined {
    const player = this.findById(socket.id)

    if (!player) {
      return undefined
    }

    let changed = false

    if (avatar !== undefined && isValidAvatarId(avatar)) {
      player.avatar = avatar
      changed = true
    }

    if (accessory !== undefined && isValidAccessoryId(accessory)) {
      player.accessory = accessory
      changed = true
    }

    if (changed) {
      this.io.to(socket.id).emit(EVENTS.PLAYER.UPDATE, player)
      this.io.to(this.getManagerId()).emit(EVENTS.MANAGER.UPDATE_PLAYER, player)
    }

    return player
  }

  setReady(socket: Socket, ready: boolean): Player | undefined {
    const player = this.findById(socket.id)

    if (!player) {
      return undefined
    }

    player.ready = ready
    this.io.to(socket.id).emit(EVENTS.PLAYER.UPDATE, player)
    this.io.to(this.getManagerId()).emit(EVENTS.MANAGER.UPDATE_PLAYER, player)

    return player
  }

  setTeam(playerId: string, teamId?: TeamId): Player | undefined {
    const player = this.findById(playerId)

    if (!player) {
      return undefined
    }

    if (teamId) {
      player.teamId = teamId
    } else {
      delete player.teamId
    }

    this.io.to(player.id).emit(EVENTS.PLAYER.UPDATE, player)
    this.io.to(this.getManagerId()).emit(EVENTS.MANAGER.UPDATE_PLAYER, player)

    return player
  }

  applyTeamAssignments(
    assignments: ReadonlyMap<string, TeamId | undefined>,
  ): void {
    for (const [playerId, teamId] of assignments.entries()) {
      const player = this.findById(playerId)

      if (!player || player.teamId === teamId) {
        continue
      }

      if (teamId) {
        player.teamId = teamId
      } else {
        delete player.teamId
      }

      this.io.to(player.id).emit(EVENTS.PLAYER.UPDATE, player)
      this.io.to(this.getManagerId()).emit(EVENTS.MANAGER.UPDATE_PLAYER, player)
    }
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
    this.reconnectTokens.delete(player.clientId)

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
    this.reconnectTokens.delete(player.clientId)

    return player
  }

  removeByClientId(clientId: string): Player | undefined {
    const player = this.findByClientId(clientId)

    if (!player) {
      return undefined
    }

    this.players = this.players.filter((p) => p.clientId !== clientId)
    this.reconnectTokens.delete(clientId)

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
      player.ready = false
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

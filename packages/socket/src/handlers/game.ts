import { EVENTS } from "@razzia/common/constants"
import type { GameResult, QuizzWithId } from "@razzia/common/types/game"
import { hasSentenceMismatch } from "@razzia/common/utils/questions"
import { inviteCodeValidator } from "@razzia/common/validators/auth"
import { listMinigameManifests } from "@razzia/minigames/server-registry"
import type { SocketContext } from "@razzia/socket/handlers/types"
import { getQuizzById, getQuizzMetaStore } from "@razzia/socket/services/config"
import {
  fetchQuizForGame,
  isConvexMode,
  saveGameResult,
} from "@razzia/socket/services/convex"
import Game from "@razzia/socket/services/game"
import manager from "@razzia/socket/services/manager"
import Registry, {
  MAX_CONCURRENT_GAMES,
} from "@razzia/socket/services/registry"
import SandboxService from "@razzia/socket/services/sandbox"
import { withGame } from "@razzia/socket/utils/game"
import {
  checkPinRateLimiter,
  getSocketRateLimitKey,
} from "@razzia/socket/utils/rate-limit"

const loadLocalActiveQuizById = (quizzId: string): QuizzWithId | null => {
  try {
    const metaStore = getQuizzMetaStore()

    if (
      Object.hasOwn(metaStore, quizzId) &&
      Boolean(metaStore[quizzId].deletedAt)
    ) {
      return null
    }

    return getQuizzById(quizzId)
  } catch {
    return null
  }
}

export const gameSocketHandlers = ({ io, socket }: SocketContext) => {
  const registry = Registry.getInstance()
  const sandboxService = SandboxService.getInstance()
  const clientId = socket.handshake.auth.clientId as string

  const withManagerGame = (
    gameId: string | undefined,
    callback: (_game: Game) => void | Promise<void>,
  ): void => {
    if (!manager.isLogged(socket)) {
      socket.emit(EVENTS.MANAGER.ERROR_MESSAGE, "errors:manager.unauthorized")

      return
    }

    withGame(gameId, socket, (game) => {
      if (game.manager.clientId !== clientId) {
        socket.emit(EVENTS.MANAGER.ERROR_MESSAGE, "errors:manager.unauthorized")

        return
      }

      try {
        const result = callback(game)

        if (result instanceof Promise) {
          result.catch((error: unknown) => {
            console.error("Unhandled error in manager game handler:", error)
            socket.emit(
              EVENTS.GAME.ERROR_MESSAGE,
              "errors:manager.failedToReadConfig",
            )
          })
        }
      } catch (error) {
        console.error("Error in manager game handler:", error)
        socket.emit(
          EVENTS.GAME.ERROR_MESSAGE,
          "errors:manager.failedToReadConfig",
        )
      }
    })
  }

  const handleManagerLeave = (game: Game) => {
    game.setManagerDisconnected()
    registry.markGameAsEmpty(game)

    if (!game.started) {
      game.abortCooldown()

      const timeout = setTimeout(() => {
        io.to(game.gameId).emit(
          EVENTS.GAME.RESET,
          "errors:game.managerDisconnected",
        )

        if (isConvexMode()) {
          io.to(game.manager.id).emit(EVENTS.MANAGER.ACTIVE_GAME, {
            activeGameId: null,
          })
        }

        registry.removeGame(game.gameId)
      }, 60_000)

      game.setManagerLobbyTimeout(timeout)
    }
  }

  const handlePlayerLeave = (game: Game) => {
    const player = game.setPlayerDisconnected(socket.id)

    if (!player) {
      return
    }

    console.log(
      `Player ${player.username} disconnected from game ${game.gameId}`,
    )

    const existingTimeout = game.pendingLobbyLeaves.get(player.clientId)

    if (existingTimeout) {
      clearTimeout(existingTimeout)
      game.pendingLobbyLeaves.delete(player.clientId)
    }

    if (!game.started) {
      const disconnectedSocketId = socket.id
      const { clientId: disconnectedClientId } = player

      const timeout = setTimeout(() => {
        game.pendingLobbyLeaves.delete(disconnectedClientId)
        const current = game.playerManager.findByClientId(disconnectedClientId)

        if (
          !current ||
          current.connected ||
          current.id !== disconnectedSocketId ||
          game.started
        ) {
          return
        }

        const removed = game.removePlayer(disconnectedSocketId)

        if (removed) {
          console.log(
            `Player ${removed.username} timed out from game ${game.gameId}`,
          )
        }
      }, 60_000)

      game.pendingLobbyLeaves.set(disconnectedClientId, timeout)
    }
  }

  socket.on(EVENTS.MANAGER.RECONNECT, ({ gameId }) => {
    if (!manager.isLogged(socket)) {
      socket.emit(EVENTS.GAME.RESET, "errors:manager.unauthorized")

      return
    }

    withManagerGame(gameId, (game) => game.reconnectManager(socket))
  })

  socket.on(EVENTS.PLAYER.RECONNECT, ({ gameId, reconnectToken }) => {
    const sandbox = sandboxService.getById(gameId)

    if (sandbox) {
      sandboxService.reconnectLivePlayer(io, sandbox, socket)

      return
    }

    withGame(gameId, socket, (game) =>
      game.reconnectPlayer(socket, reconnectToken),
    )
  })

  socket.on(
    EVENTS.GAME.CREATE,
    manager.withAuth(
      socket,
      async (quizzId: string) => {
        const session = manager.getSession(socket)
        let quizz: QuizzWithId | null = null

        if (session?.mode === "convex") {
          try {
            quizz = await fetchQuizForGame(session.creds, quizzId)
          } catch (error) {
            console.error("Failed to fetch quiz from Convex:", error)
            socket.emit(
              EVENTS.GAME.ERROR_MESSAGE,
              "errors:manager.failedToReadConfig",
            )

            return
          }

          if (!manager.isLogged(socket)) {
            return
          }
        } else {
          quizz = loadLocalActiveQuizById(quizzId)
        }

        if (!quizz) {
          socket.emit(EVENTS.GAME.ERROR_MESSAGE, "errors:quizz.notFound")

          return
        }

        const hasMismatch = quizz.questions.some(hasSentenceMismatch)

        if (hasMismatch) {
          socket.emit(
            EVENTS.GAME.ERROR_MESSAGE,
            "manager:quizz.hasMismatchError",
          )

          return
        }

        // Replace any existing active game owned by this manager (max 1 per manager)
        const existingOwnedGames = registry.getGamesByManagerClientId(clientId)

        for (const existingGame of existingOwnedGames) {
          existingGame.resetAllAndLeave("errors:game.ended")
          registry.removeGame(existingGame.gameId)
        }

        if (registry.getGameCount() >= MAX_CONCURRENT_GAMES) {
          socket.emit(EVENTS.GAME.ERROR_MESSAGE, "errors:game.roomFull")

          return
        }

        // Clone the quizz to prevent mutating any cached copy in memory
        const quizzCopy = structuredClone(quizz)
        let gameRef: Game | null = null
        const initialCreds =
          session?.mode === "convex" ? session.creds : undefined
        const onSaveResult = initialCreds
          ? (result: GameResult) => {
              const currentQuizId = gameRef?.getQuizzId()
              const activeQuizId =
                currentQuizId && currentQuizId.length > 0
                  ? currentQuizId
                  : quizz.id
              const getLatestCreds = () => {
                const liveSession = manager.getSessionByClientId(clientId)

                return liveSession?.mode === "convex"
                  ? liveSession.creds
                  : initialCreds
              }

              void saveGameResult(getLatestCreds, result, {
                ...(activeQuizId.length > 0 ? { quizId: activeQuizId } : {}),
                onFailure: () => {
                  const targetManagerId = gameRef?.manager.id ?? socket.id
                  io.to(targetManagerId).emit(
                    EVENTS.MANAGER.ERROR_MESSAGE,
                    "errors:manager.failedToReadConfig",
                  )
                },
              })
            }
          : undefined

        const game = new Game(io, socket, quizzCopy, onSaveResult)
        gameRef = game
        registry.addGame(game)

        if (session?.mode === "convex") {
          socket.emit(EVENTS.MANAGER.ACTIVE_GAME, {
            activeGameId: game.gameId,
          })
        }
      },
      EVENTS.GAME.ERROR_MESSAGE,
    ),
  )

  socket.on(EVENTS.PLAYER.CHECK_PIN, (inviteCode) => {
    const rateDecision = checkPinRateLimiter.consume(
      getSocketRateLimitKey(socket),
    )

    if (!rateDecision.allowed) {
      socket.emit(EVENTS.GAME.ERROR_MESSAGE, "errors:auth.rateLimited")
      socket.emit(EVENTS.PLAYER.CHECK_PIN_RESULT, { valid: false })

      return
    }

    const result = inviteCodeValidator.safeParse(inviteCode)

    if (result.error) {
      socket.emit(EVENTS.PLAYER.CHECK_PIN_RESULT, { valid: false })

      return
    }

    const game = registry.getGameByInviteCode(result.data)
    const sandbox = game
      ? undefined
      : sandboxService.getByInviteCode(result.data)

    socket.emit(EVENTS.PLAYER.CHECK_PIN_RESULT, {
      valid: Boolean(game ?? sandbox),
    })
  })

  socket.on(EVENTS.PLAYER.JOIN, (inviteCode) => {
    const result = inviteCodeValidator.safeParse(inviteCode)

    if (result.error) {
      socket.emit(EVENTS.GAME.ERROR_MESSAGE, result.error.issues[0].message)

      return
    }

    const game = registry.getGameByInviteCode(result.data)

    if (game) {
      if (game.players.some((p) => p.clientId === clientId)) {
        socket.emit(EVENTS.GAME.SUCCESS_ROOM, {
          gameId: game.gameId,
          isRegistered: true,
        })

        return
      }

      if (game.locked) {
        socket.emit(EVENTS.GAME.ERROR_MESSAGE, "errors:game.roomLocked")

        return
      }

      socket.emit(EVENTS.GAME.SUCCESS_ROOM, {
        gameId: game.gameId,
        isRegistered: false,
      })

      return
    }

    const sandbox = sandboxService.getByInviteCode(result.data)

    if (!sandbox) {
      socket.emit(EVENTS.GAME.ERROR_MESSAGE, "errors:game.notFound")

      return
    }

    if (sandbox.livePlayers.some((p) => p.clientId === clientId)) {
      sandboxService.reconnectLivePlayer(io, sandbox, socket)

      return
    }

    socket.emit(EVENTS.GAME.SUCCESS_ROOM, {
      gameId: sandbox.sandboxId,
      isRegistered: false,
    })
  })

  socket.on(EVENTS.PLAYER.LOGIN, ({ gameId, data }) => {
    if (gameId) {
      const sandbox = sandboxService.getById(gameId)

      if (sandbox) {
        sandboxService.joinLivePlayer(io, sandbox, {
          socket,
          username: data.username,
        })

        return
      }
    }

    withGame(gameId, socket, (game) => game.join(socket, data.username))
  })

  socket.on(EVENTS.MANAGER.KICK_PLAYER, ({ gameId, playerId }) =>
    withManagerGame(gameId, (game) => game.kickPlayer(socket, playerId)),
  )

  socket.on(EVENTS.PLAYER.UPDATE_AVATAR, ({ gameId, data }) =>
    withGame(gameId, socket, (game) =>
      game.updatePlayerAvatar(socket, data.avatar, data.accessory),
    ),
  )

  socket.on(EVENTS.PLAYER.SET_READY, ({ gameId, data }) =>
    withGame(gameId, socket, (game) => game.setPlayerReady(socket, data.ready)),
  )

  socket.on(EVENTS.PLAYER.VOTE_POLL, ({ gameId, data }) =>
    withGame(gameId, socket, (game) =>
      game.voteLobbyPoll(socket, data.pollId, data.optionId),
    ),
  )

  socket.on(EVENTS.MANAGER.START_POLL, ({ gameId, data }) =>
    withManagerGame(gameId, (game) => game.startLobbyPoll(socket, data)),
  )

  socket.on(EVENTS.MANAGER.CLOSE_POLL, ({ gameId }) =>
    withManagerGame(gameId, (game) => game.closeLobbyPoll(socket)),
  )

  socket.on(EVENTS.MANAGER.SET_ROOM_LOCK, ({ gameId, locked }) =>
    withManagerGame(gameId, (game) => game.setLocked(locked)),
  )

  socket.on(EVENTS.MANAGER.SET_AUTO_ADVANCE, ({ gameId, enabled }) =>
    withManagerGame(gameId, (game) => game.setAutoAdvance(enabled)),
  )

  socket.on(EVENTS.MANAGER.SET_TEAM_CONFIG, ({ gameId, config }) =>
    withManagerGame(gameId, (game) => game.setTeamConfig(socket, config)),
  )

  socket.on(EVENTS.MANAGER.BALANCE_TEAMS, ({ gameId }) =>
    withManagerGame(gameId, (game) => game.balanceTeams(socket)),
  )

  socket.on(EVENTS.MANAGER.ASSIGN_PLAYER_TEAM, ({ gameId, playerId, teamId }) =>
    withManagerGame(gameId, (game) =>
      game.assignPlayerTeam(socket, playerId, teamId),
    ),
  )

  socket.on(EVENTS.PLAYER.SELECT_TEAM, ({ gameId, teamId }) =>
    withGame(gameId, socket, (game) => game.selectTeam(socket, teamId)),
  )

  socket.on(EVENTS.MANAGER.START_GAME, ({ gameId, mode, options }) =>
    withManagerGame(gameId, (game) =>
      game.start(socket, mode ?? "versus", options),
    ),
  )

  socket.on(EVENTS.PLAYER.SUBMIT_ANSWER, ({ gameId, data }) =>
    withGame(gameId, socket, (game) => game.submitAnswer(socket, data)),
  )

  socket.on(EVENTS.PLAYER.SUBMIT_SENTENCE, ({ gameId, data }) =>
    withGame(gameId, socket, (game) => game.submitAnswer(socket, data)),
  )

  socket.on(EVENTS.PLAYER.PRACTICE_SUBMIT, ({ gameId, data }) =>
    withGame(gameId, socket, (game) =>
      game.practiceSubmit(socket, {
        questionIndex: data.questionIndex,
        submittedSentence: data.submittedSentence,
        submittedChunks: data.submittedChunks,
        answerIds: data.answerIds,
      }),
    ),
  )

  socket.on(EVENTS.PLAYER.PRACTICE_RESTART, ({ gameId }) =>
    withGame(gameId, socket, (game) => game.practiceRestart(socket)),
  )

  socket.on(EVENTS.MANAGER.ABORT_QUIZ, ({ gameId }) =>
    withManagerGame(gameId, (game) => game.abortRound(socket)),
  )

  socket.on(EVENTS.MANAGER.NEXT_QUESTION, ({ gameId }) =>
    withManagerGame(gameId, (game) => game.nextRound(socket)),
  )

  socket.on(EVENTS.MANAGER.SHOW_LEADERBOARD, ({ gameId }) =>
    withManagerGame(gameId, (game) => game.showLeaderboard(socket)),
  )

  socket.on(EVENTS.MANAGER.END_GAME_EARLY, ({ gameId }) =>
    withManagerGame(gameId, (game) => game.endGameEarly(socket)),
  )

  socket.on(EVENTS.MINIGAME.LIST, (data) => {
    const includeDevOnly =
      Boolean(data?.includeDevOnly) && manager.isLogged(socket)

    socket.emit(EVENTS.MINIGAME.DATA, listMinigameManifests(includeDevOnly))
  })

  socket.on(EVENTS.MINIGAME.PLAYER_ACTION, ({ gameId, data }) => {
    if (!gameId) {
      socket.emit(EVENTS.GAME.RESET, "errors:game.notFound")

      return
    }

    const game = registry.getGameById(gameId)

    if (game) {
      game.handleMinigamePlayerAction(socket, data)

      return
    }

    const sandbox = sandboxService.getById(gameId)

    if (sandbox) {
      sandboxService.attachServer(io)
      sandboxService.handlePlayerAction(sandbox, socket.id, data)

      return
    }

    socket.emit(EVENTS.GAME.RESET, "errors:game.notFound")
  })

  socket.on(EVENTS.MINIGAME.HOST_ACTION, ({ gameId, data }) => {
    if (!manager.isLogged(socket)) {
      socket.emit(EVENTS.MANAGER.ERROR_MESSAGE, "errors:manager.unauthorized")

      return
    }

    if (!gameId) {
      socket.emit(EVENTS.GAME.RESET, "errors:game.notFound")

      return
    }

    const game = registry.getGameById(gameId)

    if (game) {
      if (game.manager.clientId !== clientId) {
        socket.emit(EVENTS.MANAGER.ERROR_MESSAGE, "errors:manager.unauthorized")

        return
      }

      game.handleMinigameHostAction(socket, data)

      return
    }

    const sandbox = sandboxService.getById(gameId)

    if (sandbox) {
      if (!sandboxService.isManager(sandbox, clientId)) {
        socket.emit(EVENTS.MANAGER.ERROR_MESSAGE, "errors:manager.unauthorized")

        return
      }

      sandboxService.attachServer(io)
      sandboxService.syncManagerSocket(sandbox, socket, io)
      sandboxService.handleHostAction(sandbox, data)

      return
    }

    socket.emit(EVENTS.GAME.RESET, "errors:game.notFound")
  })

  socket.on(EVENTS.MINIGAME.SKIP, ({ gameId }) => {
    if (!manager.isLogged(socket)) {
      socket.emit(EVENTS.MANAGER.ERROR_MESSAGE, "errors:manager.unauthorized")

      return
    }

    if (!gameId) {
      socket.emit(EVENTS.GAME.RESET, "errors:game.notFound")

      return
    }

    const game = registry.getGameById(gameId)

    if (game) {
      if (game.manager.clientId !== clientId) {
        socket.emit(EVENTS.MANAGER.ERROR_MESSAGE, "errors:manager.unauthorized")

        return
      }

      game.skipMinigame(socket)

      return
    }

    const sandbox = sandboxService.getById(gameId)

    if (sandbox) {
      if (!sandboxService.isManager(sandbox, clientId)) {
        socket.emit(EVENTS.MANAGER.ERROR_MESSAGE, "errors:manager.unauthorized")

        return
      }

      sandboxService.syncManagerSocket(sandbox, socket, io)
      sandboxService.skipRound(io, sandbox)

      return
    }

    socket.emit(EVENTS.GAME.RESET, "errors:game.notFound")
  })

  socket.on(EVENTS.MINIGAME.CONTINUE, ({ gameId }) =>
    withManagerGame(gameId, (game) => game.continueAfterMinigame(socket)),
  )

  socket.on(EVENTS.MINIGAME.LAUNCH_NOW, ({ gameId, minigameId }) =>
    withManagerGame(gameId, (game) =>
      game.launchMinigameNow(socket, minigameId),
    ),
  )

  socket.on(EVENTS.SPRINT.SUBMIT, ({ gameId, data }) =>
    withGame(gameId, socket, (game) =>
      game.sprintSubmit(socket, {
        questionIndex: data.questionIndex,
        submittedSentence: data.submittedSentence,
        submittedChunks: data.submittedChunks,
        answerIds: data.answerIds,
      }),
    ),
  )

  socket.on(EVENTS.SPRINT.SKIP_TO_MINIGAME, ({ gameId }) =>
    withManagerGame(gameId, (game) => game.sprintSkipToMinigame(socket)),
  )

  socket.on(EVENTS.RACE.SUBMIT, ({ gameId, data }) =>
    withGame(gameId, socket, (game) =>
      game.raceSubmit(socket, {
        questionIndex: data.questionIndex,
        cardId: data.cardId,
        submittedSentence: data.submittedSentence,
        submittedChunks: data.submittedChunks,
        answerIds: data.answerIds,
      }),
    ),
  )

  socket.on(EVENTS.RACE.NEXT_RACE, ({ gameId }) =>
    withManagerGame(gameId, (game) => game.startNextRace(socket)),
  )

  socket.on(EVENTS.MANAGER.PLAY_AGAIN, ({ gameId }) =>
    withManagerGame(gameId, (game) => game.playAgain(socket)),
  )

  socket.on(EVENTS.MANAGER.CHANGE_QUIZ, ({ gameId, quizzId }) =>
    withManagerGame(gameId, async (game) => {
      const isGameStarted = () => game.started

      if (isGameStarted()) {
        socket.emit(EVENTS.GAME.ERROR_MESSAGE, "errors:invalidRequest")

        return
      }

      const session = manager.getSession(socket)
      let quizz: QuizzWithId | null = null

      if (session?.mode === "convex") {
        try {
          quizz = await fetchQuizForGame(session.creds, quizzId)
        } catch (error) {
          console.error("Failed to fetch quiz from Convex:", error)
          socket.emit(
            EVENTS.GAME.ERROR_MESSAGE,
            "errors:manager.failedToReadConfig",
          )

          return
        }

        if (!manager.isLogged(socket) || game.manager.clientId !== clientId) {
          return
        }

        if (isGameStarted()) {
          socket.emit(EVENTS.GAME.ERROR_MESSAGE, "errors:invalidRequest")

          return
        }
      } else {
        quizz = loadLocalActiveQuizById(quizzId)
      }

      if (isGameStarted()) {
        socket.emit(EVENTS.GAME.ERROR_MESSAGE, "errors:invalidRequest")

        return
      }

      if (!quizz) {
        socket.emit(EVENTS.GAME.ERROR_MESSAGE, "errors:quizz.notFound")

        return
      }

      const hasMismatch = quizz.questions.some(hasSentenceMismatch)

      if (hasMismatch) {
        socket.emit(EVENTS.GAME.ERROR_MESSAGE, "manager:quizz.hasMismatchError")

        return
      }

      game.updateQuiz(quizz)
    }),
  )

  socket.on(EVENTS.MANAGER.LEAVE, ({ gameId }) => {
    if (!manager.isLogged(socket)) {
      return
    }

    const game = registry.getManagerGame(gameId, clientId)

    if (game) {
      console.log(`Manager left game ${game.inviteCode}`)
      handleManagerLeave(game)
    }
  })

  socket.on(EVENTS.MANAGER.EXIT_GAME, ({ gameId }: { gameId: string }) => {
    if (!manager.isLogged(socket)) {
      return
    }

    const game = registry.getManagerGame(gameId, clientId)

    if (game) {
      console.log(`Manager explicitly exited game ${game.inviteCode}`)
      io.to(game.gameId).emit(EVENTS.GAME.RESET, "errors:game.ended")
      registry.removeGame(game.gameId)

      if (isConvexMode()) {
        socket.emit(EVENTS.MANAGER.ACTIVE_GAME, { activeGameId: null })
      }
    }
  })

  socket.on(EVENTS.PLAYER.LEAVE, ({ gameId }) => {
    const game = registry.getPlayerGame(gameId, clientId)

    if (game) {
      handlePlayerLeave(game)

      return
    }

    const sandbox = sandboxService.getPlayerSandbox(gameId, clientId)

    if (sandbox) {
      sandboxService.handlePlayerDisconnect(io, sandbox, socket.id)
    }
  })

  socket.on("disconnect", () => {
    console.log(`A user disconnected : ${socket.id}`)

    for (const managerGame of registry.getGamesByManagerSocketId(socket.id)) {
      console.log(`Manager disconnected from game ${managerGame.inviteCode}`)
      handleManagerLeave(managerGame)
    }

    for (const playerGame of registry.getGamesByPlayerSocketId(socket.id)) {
      handlePlayerLeave(playerGame)
    }

    for (const managerSandbox of sandboxService.getAllByManagerSocketId(
      socket.id,
    )) {
      sandboxService.handleManagerDisconnect(io, managerSandbox)
    }

    for (const playerSandbox of sandboxService.getAllByPlayerSocketId(
      socket.id,
    )) {
      sandboxService.handlePlayerDisconnect(io, playerSandbox, socket.id)
    }
  })
}

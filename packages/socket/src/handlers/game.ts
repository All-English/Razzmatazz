import { EVENTS } from "@razzia/common/constants"
import type {
  GameMode,
  GameResult,
  QuizzWithId,
} from "@razzia/common/types/game"
import { inviteCodeValidator } from "@razzia/common/validators/auth"
import { listMinigameManifests } from "@razzia/minigames/server-registry"
import type { SocketContext } from "@razzia/socket/handlers/types"
import { getQuizz } from "@razzia/socket/services/config"
import {
  fetchQuizForGame,
  isConvexMode,
  saveGameResult,
} from "@razzia/socket/services/convex"
import Game from "@razzia/socket/services/game"
import manager from "@razzia/socket/services/manager"
import Registry from "@razzia/socket/services/registry"
import SandboxService from "@razzia/socket/services/sandbox"
import { withGame } from "@razzia/socket/utils/game"
import { hasSentenceMismatch } from "@razzia/common/utils/questions"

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

  socket.on(EVENTS.PLAYER.RECONNECT, ({ gameId }) => {
    const sandbox = sandboxService.getById(gameId)

    if (sandbox) {
      sandboxService.reconnectLivePlayer(io, sandbox, socket)

      return
    }

    withGame(gameId, socket, (game) => game.reconnectPlayer(socket))
  })

  // @ts-expect-error - Leftover legacy fallback
  socket.on(EVENTS.GAME.RESET, () => {
    socket.emit(EVENTS.GAME.RESET, "errors:game.expired")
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
          quizz = getQuizz().find((q) => q.id === quizzId) ?? null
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

        // Clone the quizz to prevent mutating any cached copy in memory
        const quizzCopy = JSON.parse(JSON.stringify(quizz)) as QuizzWithId
        let gameRef: Game | null = null
        const onSaveResult =
          session?.mode === "convex"
            ? (result: GameResult) => {
                const currentQuizId = gameRef?.getQuizzId()
                const activeQuizId =
                  currentQuizId && currentQuizId.length > 0
                    ? currentQuizId
                    : quizz.id

                void saveGameResult(
                  session.creds,
                  result,
                  activeQuizId.length > 0 ? activeQuizId : undefined,
                )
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
    const result = inviteCodeValidator.safeParse(inviteCode)
    if (result.error) {
      socket.emit(EVENTS.PLAYER.CHECK_PIN_RESULT, { valid: false })

      return
    }

    const game = registry.getGameByInviteCode(inviteCode)
    const sandbox = game
      ? undefined
      : sandboxService.getByInviteCode(inviteCode)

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

    const game = registry.getGameByInviteCode(inviteCode)

    if (game) {
      if (game.players.some((p) => p.clientId === clientId)) {
        game.reconnectPlayer(socket)

        return
      }

      if (game.locked) {
        socket.emit(EVENTS.GAME.ERROR_MESSAGE, "errors:game.roomLocked")

        return
      }

      const isRegistered = false

      socket.emit(EVENTS.GAME.SUCCESS_ROOM, {
        gameId: game.gameId,
        isRegistered,
      })

      return
    }

    const sandbox = sandboxService.getByInviteCode(inviteCode)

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

  socket.on(EVENTS.MANAGER.START_GAME, ({ gameId, mode, options }) =>
    withManagerGame(gameId, (game) =>
      game.start(socket, (mode as GameMode) || "versus", options),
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
    withManagerGame(gameId, (game) => game.showLeaderboard()),
  )

  socket.on(EVENTS.MANAGER.END_GAME_EARLY, ({ gameId }) =>
    withManagerGame(gameId, (game) => game.endGameEarly(socket)),
  )

  socket.on(EVENTS.MINIGAME.LIST, (data) => {
    socket.emit(
      EVENTS.MINIGAME.DATA,
      listMinigameManifests(Boolean(data?.includeDevOnly)),
    )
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
      sandboxService.handlePlayerAction(sandbox, clientId, data, io)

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

      sandboxService.syncManagerSocket(sandbox, socket, io)
      sandboxService.handleHostAction(sandbox, data, io)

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

  socket.on(EVENTS.MANAGER.PLAY_AGAIN, ({ gameId }) =>
    withManagerGame(gameId, (game) => game.playAgain(socket)),
  )

  socket.on(EVENTS.MANAGER.CHANGE_QUIZ, ({ gameId, quizzId }) =>
    withManagerGame(gameId, async (game) => {
      if (game.started) {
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

        if (game.started) {
          socket.emit(EVENTS.GAME.ERROR_MESSAGE, "errors:invalidRequest")

          return
        }
      } else {
        quizz = getQuizz().find((q) => q.id === quizzId) ?? null
      }

      if (game.started) {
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

    const managerGame = registry.getGameByManagerSocketId(socket.id)

    if (managerGame) {
      console.log(`Manager disconnected from game ${managerGame.inviteCode}`)
      handleManagerLeave(managerGame)

      return
    }

    const playerGame = registry.getGameByPlayerSocketId(socket.id)

    if (playerGame) {
      handlePlayerLeave(playerGame)

      return
    }

    const managerSandbox = sandboxService.getByManagerSocketId(socket.id)

    if (managerSandbox) {
      sandboxService.handleManagerDisconnect(io, managerSandbox)

      return
    }

    const playerSandbox = sandboxService.getByPlayerSocketId(socket.id)

    if (playerSandbox) {
      sandboxService.handlePlayerDisconnect(io, playerSandbox, socket.id)
    }
  })
}

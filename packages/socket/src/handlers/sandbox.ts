import { EVENTS } from "@razzia/common/constants"
import type { SocketContext } from "@razzia/socket/handlers/types"
import manager from "@razzia/socket/services/manager"
import SandboxService from "@razzia/socket/services/sandbox"

export const sandboxSocketHandlers = ({ io, socket }: SocketContext) => {
  const sandboxService = SandboxService.getInstance()
  const clientId = socket.handshake.auth.clientId as string

  sandboxService.attachServer(io)

  if (manager.isLogged(socket)) {
    const existingSession = sandboxService.getByManagerClientId(clientId)

    if (existingSession) {
      sandboxService.syncManagerSocket(existingSession, socket)
      sandboxService.emitState(io, existingSession)
    }
  }

  const withOwnedSandbox = (
    sandboxId: string,
    callback: (
      _session: NonNullable<ReturnType<SandboxService["getById"]>>,
    ) => void,
  ): void => {
    const session = sandboxService.getById(sandboxId)

    if (!session) {
      socket.emit(EVENTS.MANAGER.ERROR_MESSAGE, "errors:game.notFound")

      return
    }

    if (!sandboxService.isManager(session, clientId)) {
      socket.emit(EVENTS.MANAGER.ERROR_MESSAGE, "errors:manager.unauthorized")

      return
    }

    sandboxService.syncManagerSocket(session, socket)
    callback(session)
  }

  socket.on(
    EVENTS.SANDBOX.CREATE,
    manager.withAuth(socket, ({ minigameId, mode, botCount }) => {
      sandboxService.createSession(io, socket, { minigameId, mode, botCount })
    }),
  )

  socket.on(
    EVENTS.SANDBOX.DESTROY,
    manager.withAuth(socket, ({ sandboxId }) => {
      withOwnedSandbox(sandboxId, (session) => {
        sandboxService.destroySession(session.sandboxId, io)
      })
    }),
  )

  socket.on(
    EVENTS.SANDBOX.ADD_BOT,
    manager.withAuth(socket, ({ sandboxId, username, avatar, teamId }) => {
      withOwnedSandbox(sandboxId, (session) => {
        sandboxService.addBot(io, session, { username, avatar, teamId })
      })
    }),
  )

  socket.on(
    EVENTS.SANDBOX.REMOVE_BOT,
    manager.withAuth(socket, ({ sandboxId, botId }) => {
      withOwnedSandbox(sandboxId, (session) => {
        sandboxService.removeBot(io, session, botId)
      })
    }),
  )

  socket.on(
    EVENTS.SANDBOX.BOT_ACTION,
    manager.withAuth(socket, ({ sandboxId, botId, type, payload }) => {
      withOwnedSandbox(sandboxId, (session) => {
        sandboxService.runBotAction(io, session, {
          botId,
          action: { type, payload },
        })
      })
    }),
  )

  socket.on(
    EVENTS.SANDBOX.START_ROUND,
    manager.withAuth(socket, ({ sandboxId, minigameId }) => {
      withOwnedSandbox(sandboxId, (session) => {
        sandboxService.startRound(io, session, minigameId)
      })
    }),
  )

  socket.on(
    EVENTS.SANDBOX.RESET_SESSION,
    manager.withAuth(socket, ({ sandboxId }) => {
      withOwnedSandbox(sandboxId, (session) => {
        sandboxService.resetSession(io, session)
      })
    }),
  )

  socket.on(
    EVENTS.SANDBOX.SIMULATE_PRACTICE_ANSWER,
    manager.withAuth(
      socket,
      ({ sandboxId, correct, playerId, username, roundCompleted }) => {
        withOwnedSandbox(sandboxId, (session) => {
          sandboxService.simulatePracticeAnswer(io, session, {
            correct,
            playerId,
            username,
            roundCompleted,
          })
        })
      },
    ),
  )

  socket.on(
    EVENTS.SANDBOX.PREVIEW_AWARDS,
    manager.withAuth(socket, ({ sandboxId }) => {
      withOwnedSandbox(sandboxId, (session) => {
        sandboxService.previewAwards(io, session)
      })
    }),
  )
}

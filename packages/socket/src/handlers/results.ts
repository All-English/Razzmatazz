import { EVENTS } from "@razzia/common/constants"
import type { SocketContext } from "@razzia/socket/handlers/types"
import { deleteResult, getResultById } from "@razzia/socket/services/config"
import manager, { emitConfig } from "@razzia/socket/services/manager"

export const resultsSocketHandlers = ({ socket }: SocketContext) => {
  socket.on(
    EVENTS.RESULTS.GET,
    manager.withAuth(socket, (id, ack) => {
      try {
        const result = getResultById(id)
        socket.emit(EVENTS.RESULTS.DATA, result)
        ack?.({ ok: true, data: result })
      } catch (error) {
        console.error("Failed to get result:", error)
        socket.emit(EVENTS.MANAGER.ERROR_MESSAGE, "errors:results.notFound")
        ack?.({ ok: false, error: "errors:results.notFound" })
      }
    }),
  )

  socket.on(
    EVENTS.RESULTS.DELETE,
    manager.withAuth(socket, (id, ack) => {
      try {
        deleteResult(id)
        emitConfig(socket)
        ack?.({ ok: true })
      } catch (error) {
        console.error("Failed to delete result:", error)
        socket.emit(EVENTS.MANAGER.ERROR_MESSAGE, "errors:results.notFound")
        ack?.({ ok: false, error: "errors:results.notFound" })
      }
    }),
  )
}

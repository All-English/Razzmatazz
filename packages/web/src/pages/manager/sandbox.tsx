import { EVENTS } from "@razzia/common/constants"
import Background from "@razzia/web/components/Background"
import Loader from "@razzia/web/components/Loader"
import {
  useEvent,
  useSocket,
} from "@razzia/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzia/web/features/game/stores/manager"
import { SandboxWorkspace } from "@razzia/web/features/sandbox"
import { createFileRoute, Navigate } from "@tanstack/react-router"

const ManagerSandboxPage = () => {
  const { isConnected } = useSocket()
  const { config, setConfig } = useManagerStore()

  useEvent(EVENTS.MANAGER.CONFIG, (data) => {
    setConfig(data)
  })

  if (!isConnected) {
    return (
      <Background>
        <Loader className="h-23" />
      </Background>
    )
  }

  if (!config) {
    return <Navigate to="/manager" />
  }

  return <SandboxWorkspace />
}

export const Route = createFileRoute("/manager/sandbox")({
  component: ManagerSandboxPage,
})

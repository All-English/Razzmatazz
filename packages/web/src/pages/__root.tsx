import AppUpdateWatcher from "@razzia/web/components/AppUpdateWatcher"
import ConnectionBanner from "@razzia/web/components/ConnectionBanner"
import ErrorPage from "@razzia/web/components/ErrorPage"
import NotFound from "@razzia/web/components/NotFound"
import {
  SocketProvider,
  useSocket,
} from "@razzia/web/features/game/contexts/socket-context"
import { ManagerApiProvider } from "@razzia/web/features/manager/contexts/manager-api-context"
import { createRootRoute, Outlet } from "@tanstack/react-router"
import { useEffect } from "react"

const GameLayout = () => {
  const { connect } = useSocket()

  useEffect(() => {
    connect()
  }, [connect])

  useEffect(() => {
    document.body.classList.add("bg-secondary")

    return () => {
      document.body.classList.remove("bg-secondary")
    }
  }, [])

  return (
    <div className="bg-secondary antialiased">
      <ConnectionBanner />
      <AppUpdateWatcher />
      <Outlet />
    </div>
  )
}

export const Route = createRootRoute({
  component: () => (
    <SocketProvider>
      <ManagerApiProvider>
        <GameLayout />
      </ManagerApiProvider>
    </SocketProvider>
  ),
  errorComponent: ({ error }) => (
    <div className="bg-secondary antialiased">
      <ErrorPage error={error} />
    </div>
  ),
  notFoundComponent: () => (
    <div className="bg-secondary antialiased">
      <NotFound />
    </div>
  ),
})

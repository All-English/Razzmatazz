import "@fontsource-variable/rubik/wght.css"
import Toaster from "@razzia/web/components/Toaster"
import { socketClient } from "@razzia/web/features/game/contexts/socket-context"
import i18n, { i18nReady } from "@razzia/web/i18n"
import "@razzia/web/index.css"
import { routeTree } from "@razzia/web/route.gen"
import { RouterProvider, createRouter } from "@tanstack/react-router"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"

if ("serviceWorker" in navigator) {
  navigator.serviceWorker
    .getRegistrations()
    .then((registrations) => {
      for (const registration of registrations) {
        registration.unregister().catch(() => undefined)
      }
    })
    .catch(() => undefined)
}

if ("caches" in window) {
  window.caches
    .keys()
    .then((cacheNames) => {
      for (const cacheName of cacheNames) {
        if (cacheName.startsWith("workbox-")) {
          window.caches.delete(cacheName).catch(() => undefined)
        }
      }
    })
    .catch(() => undefined)
}

const router = createRouter({ routeTree, context: { socket: socketClient } })

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router
  }
}

const root = document.getElementById("root")

if (!root) {
  throw new Error("Root element not found")
}

const mountApp = () => {
  createRoot(root).render(
    <StrictMode>
      <RouterProvider router={router} />
      <Toaster />
    </StrictMode>,
  )
}

const initialLang = (i18n.resolvedLanguage ?? i18n.language)
  .slice(0, 2)
  .toLowerCase()

if (initialLang === "en") {
  mountApp()
} else {
  void i18nReady.finally(mountApp)
}

/// <reference types="vite/client" />

declare const __APP_VERSION__: string

interface ImportMetaEnv {
  readonly VITE_CONVEX_URL?: string
  readonly VITE_SOCKET_URL?: string
  readonly VITE_APP_DOMAIN?: string
  readonly VITE_SYNC_COOKIE_NAME?: string
  readonly VITE_SYNC_COOKIE_DOMAIN?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}

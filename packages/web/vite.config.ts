import tailwindcss from "@tailwindcss/vite"
import { tanstackRouter } from "@tanstack/router-plugin/vite"
import react from "@vitejs/plugin-react"
import { fileURLToPath } from "url"
import { defineConfig } from "vite"
import { VitePWA } from "vite-plugin-pwa"
import { version } from "../../package.json"

const fromHere = (relative: string) =>
  fileURLToPath(new URL(relative, import.meta.url))

const getScopeExtensions = () => {
  const rawDomain = (
    process.env.VITE_APP_DOMAIN ||
    process.env.APP_DOMAIN ||
    ""
  ).trim()

  if (rawDomain) {
    const normalizedUrl = /^https?:\/\//i.test(rawDomain)
      ? rawDomain
      : `https://${rawDomain}`
    const parsed = new URL(normalizedUrl)
    const origin = `${parsed.protocol}//${parsed.host}`
    const wildcardOrigin = `${parsed.protocol}//*.${parsed.host}`

    return [{ origin }, { origin: wildcardOrigin }]
  }

  const isStaticHostBuild =
    process.env.NETLIFY === "true" ||
    Boolean(process.env.VERCEL) ||
    Boolean(process.env.CF_PAGES)

  if (isStaticHostBuild) {
    return undefined
  }

  return [
    { origin: "https://__RAZZIA_APP_DOMAIN__" },
    { origin: "https://*.__RAZZIA_APP_DOMAIN__" },
  ]
}

const scopeExtensions = getScopeExtensions()

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(version),
  },
  plugins: [
    tanstackRouter({
      target: "react",
      routeToken: "layout",
      routesDirectory: "./src/pages",
      generatedRouteTree: "./src/route.gen.ts",
    }),
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["icon.svg", "sounds/*.mp3"],
      manifest: {
        name: "Razzmatazz",
        short_name: "Razzmatazz",
        description: "A scrambled sentence builder game for language learning",
        theme_color: "#FF9900",
        background_color: "#1a140b",
        display: "standalone",
        orientation: "any",
        start_url: "/",
        scope: "/",
        ...(scopeExtensions ? { scope_extensions: scopeExtensions } : {}),
        icons: [
          {
            src: "pwa-64x64.png",
            sizes: "64x64",
            type: "image/png",
          },
          {
            src: "pwa-192x192.png",
            sizes: "192x192",
            type: "image/png",
          },
          {
            src: "pwa-512x512.png",
            sizes: "512x512",
            type: "image/png",
          },
          {
            src: "maskable-icon-512x512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      workbox: {
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        globPatterns: ["**/*.{js,css,html,ico,png,svg,mp3,json,woff,woff2}"],
      },
    }),
  ],
  resolve: {
    alias: {
      "@razzia/web": fileURLToPath(new URL("./src", import.meta.url)),
      "@razzia/common": fileURLToPath(
        new URL("../common/src", import.meta.url),
      ),
      "@razzia/minigames": fileURLToPath(
        new URL("../minigames/src", import.meta.url),
      ),
      "@razzia/socket": fileURLToPath(
        new URL("../socket/src", import.meta.url),
      ),
    },
  },
  server: {
    port: 3000,
    host: "0.0.0.0",
    fs: {
      allow: [
        fromHere("."),
        fromHere("../common/src"),
        fromHere("../minigames/src"),
        fromHere("../../node_modules"),
      ],
    },
    proxy: {
      "/ws": {
        target: "http://localhost:3001",
        ws: true,
      },
    },
  },
  preview: {
    port: 3000,
    host: "0.0.0.0",
  },
  build: {
    chunkSizeWarningLimit: 2000,
  },
})

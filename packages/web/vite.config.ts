import tailwindcss from "@tailwindcss/vite"
import { tanstackRouter } from "@tanstack/router-plugin/vite"
import react from "@vitejs/plugin-react"
import { randomBytes } from "node:crypto"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { fileURLToPath } from "url"
import { defineConfig } from "vite"
import { VitePWA as vitePWA } from "vite-plugin-pwa"
import { version } from "../../package.json"

const fromHere = (relative: string) =>
  fileURLToPath(new URL(relative, import.meta.url))

const getAppOrigin = (): string | null => {
  const rawDomain =
    [process.env.VITE_APP_DOMAIN, process.env.APP_DOMAIN]
      .map((value) => value?.trim() ?? "")
      .find((value) => value.length > 0) ?? ""

  if (!rawDomain) {
    return null
  }

  const normalizedUrl = /^https?:\/\//i.test(rawDomain)
    ? rawDomain
    : `https://${rawDomain}`
  const parsed = new URL(normalizedUrl)

  return `${parsed.protocol}//${parsed.host}`
}

const getScopeExtensions = () => {
  const origin = getAppOrigin()

  if (origin) {
    const parsed = new URL(origin)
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

const appOrigin = getAppOrigin()
const scopeExtensions = getScopeExtensions()
const buildId = `${version}-${Date.now().toString(36)}-${randomBytes(4).toString("hex")}`

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(version),
    __BUILD_ID__: JSON.stringify(buildId),
  },
  plugins: [
    {
      name: "emit-build-version",
      apply: "build",
      generateBundle() {
        this.emitFile({
          type: "asset",
          fileName: "version.json",
          source: JSON.stringify({ buildId, version }),
        })
      },
      closeBundle() {
        if (!appOrigin) {
          return
        }

        const associationPath = fromHere(
          "./dist/.well-known/web-app-origin-association",
        )

        if (!existsSync(associationPath)) {
          return
        }

        const contents = readFileSync(associationPath, "utf8")
        const replaced = contents.replaceAll(
          "https://__RAZZIA_APP_DOMAIN__",
          appOrigin,
        )

        if (replaced !== contents) {
          writeFileSync(associationPath, replaced, "utf8")
        }
      },
    },
    tanstackRouter({
      target: "react",
      routeToken: "layout",
      routesDirectory: "./src/pages",
      generatedRouteTree: "./src/route.gen.ts",
    }),
    react(),
    tailwindcss(),
    vitePWA({
      selfDestroying: true,
      injectRegister: null,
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

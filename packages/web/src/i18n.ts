import enCommon from "@razzia/web/locales/en/common.json"
import enErrors from "@razzia/web/locales/en/errors.json"
import enGame from "@razzia/web/locales/en/game.json"
import enManager from "@razzia/web/locales/en/manager.json"
import enQuizz from "@razzia/web/locales/en/quizz.json"
import i18n, { type ResourceKey } from "i18next"
import LanguageDetector from "i18next-browser-languagedetector"
import { initReactI18next } from "react-i18next"

const localeLoaders: Record<string, (() => Promise<unknown>) | undefined> =
  import.meta.glob([
    "./locales/*/*.json",
    "!./locales/en/common.json",
    "!./locales/en/game.json",
    "!./locales/en/errors.json",
    "!./locales/en/manager.json",
    "!./locales/en/quizz.json",
  ])

const lazyLocaleBackend = {
  type: "backend" as const,
  init() {
    /* Empty */
  },
  read(
    language: string,
    namespace: string,
    callback: (_err: Error | null, _data: ResourceKey | false) => void,
  ) {
    const lang = language.slice(0, 2).toLowerCase()
    const loader = localeLoaders[`./locales/${lang}/${namespace}.json`]

    if (!loader) {
      callback(null, false)

      return
    }

    loader()
      .then((mod) => {
        callback(null, (mod as { default: ResourceKey }).default)
      })
      .catch((err: unknown) => {
        callback(err instanceof Error ? err : new Error(String(err)), false)
      })
  },
}

const syncDocumentLang = (lang: string | undefined) => {
  if (typeof document === "undefined") {
    return
  }

  const normalized = (lang ?? "en").slice(0, 2).toLowerCase()

  if (normalized) {
    document.documentElement.lang = normalized
  }
}

i18n.on("initialized", () => {
  syncDocumentLang(i18n.resolvedLanguage ?? i18n.language)
})

i18n.on("languageChanged", (lng) => {
  syncDocumentLang(i18n.resolvedLanguage ?? lng)
})

export const i18nReady = i18n
  .use(lazyLocaleBackend)
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    fallbackLng: "en",
    load: "languageOnly",
    ns: ["common", "game", "errors", "manager", "quizz"],
    defaultNS: "common",
    partialBundledLanguages: true,
    resources: {
      en: {
        common: enCommon,
        game: enGame,
        errors: enErrors,
        manager: enManager,
        quizz: enQuizz,
      },
    },
    react: {
      useSuspense: false,
    },
    detection: {
      order: ["localStorage", "navigator"],
      caches: ["localStorage"],
    },
    interpolation: { escapeValue: false },
  })
  .catch((err: unknown) => {
    console.error("Failed to initialize i18n:", err)
  })

syncDocumentLang(i18n.resolvedLanguage ?? i18n.language)

export default i18n

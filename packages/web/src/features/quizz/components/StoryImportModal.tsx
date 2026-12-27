import * as AlertDialog from "@radix-ui/react-alert-dialog"
import { QUESTION_TYPES } from "@razzia/common/constants"
import { useManagerApi } from "@razzia/web/features/manager/contexts/manager-api-context"
import type { QuestionWithId } from "@razzia/web/features/quizz/contexts/quizz-editor-context"
import {
  autoGenerateChunks,
  deriveCorrectChunks,
  splitIntoSentences,
} from "@razzia/web/features/quizz/utils/chunks"
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Merge,
  Plus,
  Scissors,
  Trash2,
  X,
} from "lucide-react"
import { useEffect, useRef, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"
import { v7 as uuid } from "uuid"

interface Props {
  onImport: (_questions: QuestionWithId[]) => void
}

interface PreviewSentenceItem {
  id: string
  text: string
}

interface ChatGPTResponse {
  choices?: Array<{
    message?: {
      content?: string
    }
  }>
  error?: {
    message?: string
  }
}

interface GeminiResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{
        text?: string
      }>
    }
  }>
  error?: {
    message?: string
  }
}

const isAbortError = (err: unknown): boolean =>
  err instanceof DOMException && err.name === "AbortError"

const abortableDelay = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Aborted", "AbortError"))

      return
    }

    const onAbort = () => {
      window.clearTimeout(timer)
      reject(new DOMException("Aborted", "AbortError"))
    }

    const timer = window.setTimeout(() => {
      signal?.removeEventListener("abort", onAbort)
      resolve()
    }, ms)

    signal?.addEventListener("abort", onAbort, { once: true })
  })

/* eslint-disable no-await-in-loop, no-loop-func, max-params */
const fetchWithRetry = async (
  url: string,
  options: RequestInit,
  maxRetries = 3,
  delayMs = 1500,
): Promise<Response> => {
  let attempt = 1
  const toastId = "translation-retry"
  let currentDelay = delayMs
  const signal = options.signal ?? undefined

  while (attempt <= maxRetries + 1) {
    if (signal?.aborted) {
      toast.dismiss(toastId)
      throw new DOMException("Aborted", "AbortError")
    }

    try {
      const response = await fetch(url, options)

      if (
        (response.status === 503 || response.status === 429) &&
        attempt <= maxRetries
      ) {
        toast.loading(
          `Service busy (${response.statusText || response.status}). Retrying in ${(currentDelay / 1000).toFixed(1)}s (Attempt ${attempt}/${maxRetries})...`,
          { id: toastId },
        )
        attempt += 1
        await abortableDelay(currentDelay, signal)
        currentDelay *= 2

        continue
      }

      toast.dismiss(toastId)

      return response
    } catch (err) {
      if (signal?.aborted || isAbortError(err)) {
        toast.dismiss(toastId)
        throw err
      }

      if (attempt <= maxRetries) {
        toast.loading(
          `Network error. Retrying in ${(currentDelay / 1000).toFixed(1)}s (Attempt ${attempt}/${maxRetries})...`,
          { id: toastId },
        )
        attempt += 1
        await abortableDelay(currentDelay, signal)
        currentDelay *= 2

        continue
      }

      toast.dismiss(toastId)
      throw err
    }
  }

  throw new Error("Translation request failed after maximum retries.")
}

const findMidpointSplitIndex = (text: string): number => {
  const midpoint = Math.floor(text.length / 2)
  let bestIndex = -1
  let bestDistance = Number.POSITIVE_INFINITY

  for (let i = 1; i < text.length - 1; i += 1) {
    if (/\s/u.test(text[i])) {
      const distance = Math.abs(i - midpoint)

      if (distance < bestDistance) {
        bestDistance = distance
        bestIndex = i
      }
    }
  }

  return bestIndex
}

const StoryImportModal = ({ onImport }: Props) => {
  const { t, i18n } = useTranslation()
  const { settings, updateSettings } = useManagerApi()
  const lastSyncedProviderRef = useRef<string | undefined>(undefined)
  const lastSyncedOpenaiModelRef = useRef<string | undefined>(undefined)
  const lastSyncedGeminiModelRef = useRef<string | undefined>(undefined)
  const abortControllerRef = useRef<AbortController | null>(null)
  const keyTestAbortRef = useRef<AbortController | null>(null)
  const keyTestSeqRef = useRef(0)
  const sentenceInputRefs = useRef<Map<string, HTMLTextAreaElement>>(new Map())
  const cursorPositionsRef = useRef<Map<string, number>>(new Map())

  const [open, setOpen] = useState(false)
  const [step, setStep] = useState<"input" | "preview">("input")
  const [text, setText] = useState("")
  const [previewSentences, setPreviewSentences] = useState<
    PreviewSentenceItem[]
  >([])
  const [defaultPrompt, setDefaultPrompt] = useState("")

  const [useAi, setUseAi] = useState<boolean>(
    () => localStorage.getItem("razzia_ai_enabled") === "true",
  )
  const [provider, setProvider] = useState<"chatgpt" | "gemini">(() => {
    const saved = localStorage.getItem("razzia_ai_provider")

    return saved === "chatgpt" || saved === "gemini" ? saved : "gemini"
  })
  const [openAiKey, setOpenAiKey] = useState<string>(() =>
    (localStorage.getItem("razzia_openai_key") ?? "").trim(),
  )
  const [geminiKey, setGeminiKey] = useState<string>(() =>
    (localStorage.getItem("razzia_gemini_key") ?? "").trim(),
  )
  const [sourceLanguage, setSourceLanguage] = useState<string>("Auto-Detect")
  const [targetLanguage, setTargetLanguage] = useState<string>(() => {
    const code = i18n.language.slice(0, 2)

    switch (code) {
      case "de":
        return "German"

      case "es":
        return "Spanish"

      case "fr":
        return "French"

      case "it":
        return "Italian"

      case "ja":
        return "Japanese"

      case "ko":
        return "Korean"

      default:
        return "English"
    }
  })
  const [isTranslating, setIsTranslating] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const [openaiModels, setOpenaiModels] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem("razzia_openai_models")

      return saved ? (JSON.parse(saved) as string[]) : []
    } catch {
      return []
    }
  })
  const [geminiModels, setGeminiModels] = useState<
    Array<{ name: string; displayName: string }>
  >(() => {
    try {
      const saved = localStorage.getItem("razzia_gemini_models")

      return saved
        ? (JSON.parse(saved) as Array<{ name: string; displayName: string }>)
        : []
    } catch {
      return []
    }
  })
  const [selectedOpenaiModel, setSelectedOpenaiModel] = useState<string>(
    () => localStorage.getItem("razzia_openai_model") ?? "gpt-5.4-mini",
  )
  const [selectedGeminiModel, setSelectedGeminiModel] = useState<string>(
    () => localStorage.getItem("razzia_gemini_model") ?? "gemini-flash-latest",
  )
  const [openaiTestStatus, setOpenaiTestStatus] = useState<
    "idle" | "success" | "error"
  >(
    () =>
      (localStorage.getItem("razzia_openai_test_status") ?? "idle") as
        "idle" | "success" | "error",
  )
  const [geminiTestStatus, setGeminiTestStatus] = useState<
    "idle" | "success" | "error"
  >(
    () =>
      (localStorage.getItem("razzia_gemini_test_status") ?? "idle") as
        "idle" | "success" | "error",
  )
  const [openaiTestError, setOpenaiTestError] = useState<string | null>(() =>
    localStorage.getItem("razzia_openai_test_error"),
  )
  const [geminiTestError, setGeminiTestError] = useState<string | null>(() =>
    localStorage.getItem("razzia_gemini_test_error"),
  )
  const [isTestingKey, setIsTestingKey] = useState(false)

  // Abort any in-flight AI requests on unmount
  useEffect(
    () => () => {
      abortControllerRef.current?.abort()
      keyTestAbortRef.current?.abort()
      toast.dismiss("translation-retry")
    },
    [],
  )

  // Hydrate non-secret AI preferences from workspace settings. API keys stay strictly local.
  useEffect(() => {
    if (
      settings?.aiProvider &&
      settings.aiProvider !== lastSyncedProviderRef.current
    ) {
      lastSyncedProviderRef.current = settings.aiProvider
      setProvider(settings.aiProvider)
      localStorage.setItem("razzia_ai_provider", settings.aiProvider)
    }
  }, [settings?.aiProvider])

  useEffect(() => {
    if (
      settings?.aiModelOpenai &&
      settings.aiModelOpenai !== lastSyncedOpenaiModelRef.current
    ) {
      lastSyncedOpenaiModelRef.current = settings.aiModelOpenai
      setSelectedOpenaiModel(settings.aiModelOpenai)
      localStorage.setItem("razzia_openai_model", settings.aiModelOpenai)
    }
  }, [settings?.aiModelOpenai])

  useEffect(() => {
    if (
      settings?.aiModelGemini &&
      settings.aiModelGemini !== lastSyncedGeminiModelRef.current
    ) {
      lastSyncedGeminiModelRef.current = settings.aiModelGemini
      setSelectedGeminiModel(settings.aiModelGemini)
      localStorage.setItem("razzia_gemini_model", settings.aiModelGemini)
    }
  }, [settings?.aiModelGemini])

  // LocalStorage Helper setters (API keys stay strictly in browser localStorage)
  const updateUseAi = (val: boolean) => {
    setUseAi(val)
    localStorage.setItem("razzia_ai_enabled", String(val))
  }
  const updateProvider = (val: "chatgpt" | "gemini") => {
    lastSyncedProviderRef.current = val
    setProvider(val)
    localStorage.setItem("razzia_ai_provider", val)
    void updateSettings({ aiProvider: val }).catch((err: unknown) => {
      toast.error(
        t(err instanceof Error ? err.message : "errors:invalidRequest"),
      )
    })
  }
  const updateOpenAiKey = (val: string) => {
    const trimmed = val.trim()
    setOpenAiKey(trimmed)
    localStorage.setItem("razzia_openai_key", trimmed)
    setOpenaiTestStatus("idle")
    localStorage.setItem("razzia_openai_test_status", "idle")
    setOpenaiTestError(null)
    localStorage.removeItem("razzia_openai_test_error")
  }
  const updateGeminiKey = (val: string) => {
    const trimmed = val.trim()
    setGeminiKey(trimmed)
    localStorage.setItem("razzia_gemini_key", trimmed)
    setGeminiTestStatus("idle")
    localStorage.setItem("razzia_gemini_test_status", "idle")
    setGeminiTestError(null)
    localStorage.removeItem("razzia_gemini_test_error")
  }
  const updateSelectedOpenaiModel = (val: string) => {
    lastSyncedOpenaiModelRef.current = val
    setSelectedOpenaiModel(val)
    localStorage.setItem("razzia_openai_model", val)
    void updateSettings({ aiModelOpenai: val }).catch((err: unknown) => {
      toast.error(
        t(err instanceof Error ? err.message : "errors:invalidRequest"),
      )
    })
  }
  const updateSelectedGeminiModel = (val: string) => {
    lastSyncedGeminiModelRef.current = val
    setSelectedGeminiModel(val)
    localStorage.setItem("razzia_gemini_model", val)
    void updateSettings({ aiModelGemini: val }).catch((err: unknown) => {
      toast.error(
        t(err instanceof Error ? err.message : "errors:invalidRequest"),
      )
    })
  }

  const activeApiKey = (provider === "chatgpt" ? openAiKey : geminiKey).trim()

  const testApiKeyAndFetchModels = async () => {
    const apiKey = activeApiKey

    if (!apiKey) {
      if (provider === "chatgpt") {
        setOpenaiTestStatus("error")
        localStorage.setItem("razzia_openai_test_status", "error")
        setOpenaiTestError("Please enter an API key first.")
        localStorage.setItem(
          "razzia_openai_test_error",
          "Please enter an API key first.",
        )
      } else {
        setGeminiTestStatus("error")
        localStorage.setItem("razzia_gemini_test_status", "error")
        setGeminiTestError("Please enter an API key first.")
        localStorage.setItem(
          "razzia_gemini_test_error",
          "Please enter an API key first.",
        )
      }

      return
    }

    keyTestAbortRef.current?.abort()
    keyTestSeqRef.current += 1
    const requestSeq = keyTestSeqRef.current
    const targetProvider = provider
    const controller = new AbortController()
    keyTestAbortRef.current = controller
    setIsTestingKey(true)

    if (targetProvider === "chatgpt") {
      setOpenaiTestStatus("idle")
      localStorage.setItem("razzia_openai_test_status", "idle")
      setOpenaiTestError(null)
      localStorage.removeItem("razzia_openai_test_error")
    } else {
      setGeminiTestStatus("idle")
      localStorage.setItem("razzia_gemini_test_status", "idle")
      setGeminiTestError(null)
      localStorage.removeItem("razzia_gemini_test_error")
    }

    try {
      if (targetProvider === "chatgpt") {
        const response = await fetchWithRetry(
          "https://api.openai.com/v1/models",
          {
            method: "GET",
            headers: {
              Authorization: `Bearer ${apiKey}`,
            },
            signal: controller.signal,
          },
        )

        if (!response.ok) {
          const errData = (await response.json().catch(() => ({}))) as {
            error?: { message?: string }
          }

          throw new Error(
            errData.error?.message ?? `API error: ${response.statusText}`,
          )
        }

        const data = (await response.json()) as {
          data?: Array<{ id: string }>
        }

        if (!data.data || !Array.isArray(data.data)) {
          throw new Error("Invalid response format from OpenAI.")
        }

        const filtered = data.data
          .map((m) => m.id)
          .filter((id) => {
            const idLower = id.toLowerCase()

            const startsWithAllowed =
              idLower.startsWith("gpt-") ||
              idLower.startsWith("o1-") ||
              idLower.startsWith("o3-")

            if (!startsWithAllowed) {
              return false
            }

            if (/\d{4}-\d{2}-\d{2}/.test(idLower)) {
              return false
            }

            if (/-\d{4}$/.test(idLower)) {
              return false
            }

            if (/-\d+k$/i.test(idLower)) {
              return false
            }

            const excludedKeywords = [
              "pro",
              "realtime",
              "audio",
              "instruct",
              "search",
              "image",
              "nano",
              "codex",
              "transcribe",
              "diarize",
              "tts",
              "latest",
              "preview",
            ]

            const hasExcluded = excludedKeywords.some((kw) =>
              idLower.includes(kw),
            )

            if (hasExcluded) {
              return false
            }

            return true
          })

        if (filtered.length === 0) {
          throw new Error(
            "No compatible ChatGPT translation models found in your account.",
          )
        }

        if (keyTestSeqRef.current !== requestSeq) {
          return
        }

        filtered.sort().reverse()

        setOpenaiModels(filtered)
        localStorage.setItem("razzia_openai_models", JSON.stringify(filtered))

        if (!filtered.includes(selectedOpenaiModel)) {
          const defaultModel = filtered.includes("gpt-5.4-mini")
            ? "gpt-5.4-mini"
            : filtered[0]

          updateSelectedOpenaiModel(defaultModel)
        }
      } else {
        const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`
        const response = await fetchWithRetry(url, {
          method: "GET",
          signal: controller.signal,
        })

        if (!response.ok) {
          const errData = (await response.json().catch(() => ({}))) as {
            error?: { message?: string }
          }

          throw new Error(
            errData.error?.message ?? `API error: ${response.statusText}`,
          )
        }

        const data = (await response.json()) as {
          models?: Array<{ name: string; displayName?: string }>
        }

        if (!data.models || !Array.isArray(data.models)) {
          throw new Error("Invalid response format from Gemini.")
        }

        const excludedGeminiKeywords = [
          "image",
          "2.0",
          "tts",
          "audio",
          "live",
          "embedding",
        ]

        const filtered = data.models
          .filter((m) => {
            const name = m.name.startsWith("models/")
              ? m.name.substring(7)
              : m.name
            const nameLower = name.toLowerCase()

            return (
              (nameLower.includes("flash") || nameLower.includes("pro")) &&
              (!nameLower.includes("preview") ||
                nameLower === "gemini-3.1-pro-preview") &&
              !excludedGeminiKeywords.some((kw) => nameLower.includes(kw))
            )
          })
          .map((m) => ({
            name: m.name.startsWith("models/") ? m.name.substring(7) : m.name,
            displayName:
              m.displayName ??
              (m.name.startsWith("models/") ? m.name.substring(7) : m.name),
          }))

        if (filtered.length === 0) {
          throw new Error(
            "No compatible Gemini Flash or Pro models found in your account.",
          )
        }

        if (keyTestSeqRef.current !== requestSeq) {
          return
        }

        filtered.sort((a, b) => b.name.localeCompare(a.name))

        setGeminiModels(filtered)
        localStorage.setItem("razzia_gemini_models", JSON.stringify(filtered))

        const modelNames = filtered.map((m) => m.name)

        if (!modelNames.includes(selectedGeminiModel)) {
          const defaultModel = modelNames.includes("gemini-flash-latest")
            ? "gemini-flash-latest"
            : modelNames[0]

          updateSelectedGeminiModel(defaultModel)
        }
      }

      if (keyTestSeqRef.current !== requestSeq) {
        return
      }

      if (targetProvider === "chatgpt") {
        setOpenaiTestStatus("success")
        localStorage.setItem("razzia_openai_test_status", "success")
      } else {
        setGeminiTestStatus("success")
        localStorage.setItem("razzia_gemini_test_status", "success")
      }
    } catch (err: unknown) {
      if (isAbortError(err) || keyTestSeqRef.current !== requestSeq) {
        return
      }

      const msg = err instanceof Error ? err.message : String(err)

      if (targetProvider === "chatgpt") {
        setOpenaiTestStatus("error")
        localStorage.setItem("razzia_openai_test_status", "error")
        setOpenaiTestError(msg)
        localStorage.setItem("razzia_openai_test_error", msg)
      } else {
        setGeminiTestStatus("error")
        localStorage.setItem("razzia_gemini_test_status", "error")
        setGeminiTestError(msg)
        localStorage.setItem("razzia_gemini_test_error", msg)
      }
    } finally {
      if (keyTestAbortRef.current === controller) {
        keyTestAbortRef.current = null
      }

      if (keyTestSeqRef.current === requestSeq) {
        setIsTestingKey(false)
      }
    }
  }

  const currentTestStatus =
    provider === "chatgpt" ? openaiTestStatus : geminiTestStatus
  const currentTestError =
    provider === "chatgpt" ? openaiTestError : geminiTestError

  // AI Translation API caller
  const translateSentences = async (
    sentences: string[],
    sourceLang: string,
    targetLang: string,
    signal: AbortSignal,
  ): Promise<string[]> => {
    const sourceLangText =
      sourceLang === "Auto-Detect" ? "its detected language" : sourceLang
    const apiKey = activeApiKey

    if (!apiKey) {
      throw new Error(
        `API key for ${provider === "chatgpt" ? "ChatGPT" : "Gemini"} is missing.`,
      )
    }

    if (provider === "chatgpt") {
      const response = await fetchWithRetry(
        "https://api.openai.com/v1/chat/completions",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
          },
          signal,
          body: JSON.stringify({
            model: selectedOpenaiModel || "gpt-5.4-mini",
            response_format: { type: "json_object" },
            messages: [
              {
                role: "system",
                content: `You are a professional translator. Translate the input list of sentences from ${sourceLangText} to ${targetLang}. Return a JSON object with a "translations" key containing the translated sentences array in the exact same order as the input list. Do not include any other keys in the JSON object.`,
              },
              {
                role: "user",
                content: `Translate these sentences:\n\n${JSON.stringify(sentences)}`,
              },
            ],
          }),
        },
      )

      if (!response.ok) {
        const errorData = (await response
          .json()
          .catch(() => ({}))) as ChatGPTResponse
        throw new Error(
          errorData.error?.message ??
            `ChatGPT API error: ${response.statusText}`,
        )
      }

      const data = (await response.json()) as ChatGPTResponse
      const content = data.choices?.[0]?.message?.content

      if (!content) {
        throw new Error("No response content from ChatGPT API.")
      }

      const parsed = JSON.parse(content) as { translations?: unknown } | null

      if (
        !parsed ||
        !Array.isArray(parsed.translations) ||
        !parsed.translations.every((x): x is string => typeof x === "string")
      ) {
        throw new Error("Invalid response format from ChatGPT API.")
      }

      return parsed.translations
    }

    // Gemini API call
    const model = selectedGeminiModel || "gemini-flash-latest"
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`

    const response = await fetchWithRetry(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      signal,
      body: JSON.stringify({
        contents: [
          {
            parts: [
              {
                text: `You are a professional translator. Translate the following input list of sentences from ${sourceLangText} to ${targetLang}. Return a JSON object with a "translations" key containing the translated sentences array in the exact same order. Do not include any other text.\n\nInput sentences:\n${JSON.stringify(sentences)}`,
              },
            ],
          },
        ],
        generationConfig: {
          responseMimeType: "application/json",
          responseSchema: {
            type: "OBJECT",
            properties: {
              translations: {
                type: "ARRAY",
                items: { type: "STRING" },
              },
            },
            required: ["translations"],
          },
        },
      }),
    })

    if (!response.ok) {
      const errorData = (await response
        .json()
        .catch(() => ({}))) as GeminiResponse
      throw new Error(
        errorData.error?.message ?? `Gemini API error: ${response.statusText}`,
      )
    }

    const data = (await response.json()) as GeminiResponse
    const content = data.candidates?.[0]?.content?.parts?.[0]?.text

    if (!content) {
      throw new Error("No response content from Gemini API.")
    }

    const parsed = JSON.parse(content) as { translations?: unknown } | null

    if (
      !parsed ||
      !Array.isArray(parsed.translations) ||
      !parsed.translations.every((x): x is string => typeof x === "string")
    ) {
      throw new Error("Invalid response format from Gemini API.")
    }

    return parsed.translations
  }

  const handleProceedToPreview = () => {
    const sentences = splitIntoSentences(text)

    if (sentences.length === 0) {
      setErrorMsg(t("quizz:storyImportNoSentences"))

      return
    }

    setErrorMsg(null)
    cursorPositionsRef.current.clear()
    setPreviewSentences(
      sentences.map((sentence) => ({ id: uuid(), text: sentence })),
    )
    setStep("preview")
  }

  const handleUpdateSentence = (id: string, value: string) => {
    setPreviewSentences((prev) =>
      prev.map((item) => (item.id === id ? { ...item, text: value } : item)),
    )
  }

  const handleDeleteSentence = (id: string) => {
    cursorPositionsRef.current.delete(id)
    sentenceInputRefs.current.delete(id)
    setPreviewSentences((prev) => prev.filter((item) => item.id !== id))
  }

  const handleMergeWithNext = (index: number) => {
    setPreviewSentences((prev) => {
      if (index < 0 || index >= prev.length - 1) {
        return prev
      }

      const current = prev[index]
      const next = prev[index + 1]
      const mergedText = [current.text.trim(), next.text.trim()]
        .filter(Boolean)
        .join(" ")

      cursorPositionsRef.current.delete(next.id)
      sentenceInputRefs.current.delete(next.id)

      const updated = [...prev]
      updated.splice(index, 2, { id: current.id, text: mergedText })

      return updated
    })
  }

  const handleSplitSentence = (index: number) => {
    const item = previewSentences.at(index)

    if (!item) {
      return
    }

    const raw = item.text
    const inputEl = sentenceInputRefs.current.get(item.id)
    const trackedPos = cursorPositionsRef.current.get(item.id)
    const cursorPos =
      typeof trackedPos === "number"
        ? trackedPos
        : (inputEl?.selectionStart ?? 0)

    let left = ""
    let right = ""

    if (cursorPos > 0 && cursorPos < raw.length) {
      left = raw.slice(0, cursorPos).trim()
      right = raw.slice(cursorPos).trim()
    } else if (raw.includes("|")) {
      const pipeIdx = raw.indexOf("|")
      left = raw.slice(0, pipeIdx).trim()
      right = raw.slice(pipeIdx + 1).trim()
    } else {
      const splitIdx = findMidpointSplitIndex(raw.trim())

      if (splitIdx !== -1) {
        const trimmed = raw.trim()
        left = trimmed.slice(0, splitIdx).trim()
        right = trimmed.slice(splitIdx + 1).trim()
      }
    }

    const newId = uuid()

    if (left && right) {
      setPreviewSentences((prev) => {
        const next = [...prev]
        next.splice(
          index,
          1,
          { id: item.id, text: left },
          { id: newId, text: right },
        )

        return next
      })
    } else {
      // Fallback when a sentence cannot be split cleanly: insert a new empty row right below it
      setPreviewSentences((prev) => {
        const next = [...prev]
        next.splice(index + 1, 0, { id: newId, text: "" })

        return next
      })
    }

    cursorPositionsRef.current.set(item.id, 0)
    window.requestAnimationFrame(() => {
      sentenceInputRefs.current.get(newId)?.focus()
    })
  }

  const handleAddSentence = () => {
    const newId = uuid()
    setPreviewSentences((prev) => [...prev, { id: newId, text: "" }])
    window.requestAnimationFrame(() => {
      sentenceInputRefs.current.get(newId)?.focus()
    })
  }

  const handleCancelTranslation = () => {
    abortControllerRef.current?.abort()
    abortControllerRef.current = null
    toast.dismiss("translation-retry")
    setIsTranslating(false)
    toast(t("quizz:storyImportTranslationCancelled"))
  }

  const handleImport = async () => {
    const sentences = previewSentences
      .map((item) => item.text.trim())
      .filter((s) => s.length > 0)

    if (sentences.length === 0) {
      return
    }

    let translations: string[] = []

    if (useAi) {
      abortControllerRef.current?.abort()
      const controller = new AbortController()
      abortControllerRef.current = controller

      try {
        setIsTranslating(true)
        setErrorMsg(null)
        translations = await translateSentences(
          sentences,
          sourceLanguage,
          targetLanguage,
          controller.signal,
        )

        if (translations.length !== sentences.length) {
          throw new Error(
            "The translation API returned a different number of sentences than inputted.",
          )
        }
      } catch (err: unknown) {
        if (isAbortError(err)) {
          setIsTranslating(false)

          return
        }

        const message = err instanceof Error ? err.message : String(err)
        setErrorMsg(message)
        setIsTranslating(false)

        return
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null
        }
      }
    }

    const singleChunkIndices: number[] = []
    const fallbackPrompt = defaultPrompt.trim()

    const newQuestions: QuestionWithId[] = sentences.map((sentence, idx) => {
      const correctSentence = sentence
      const prompt =
        useAi && translations[idx] ? translations[idx] : fallbackPrompt

      const generatedChunks = autoGenerateChunks(correctSentence)

      if (generatedChunks.length <= 1) {
        singleChunkIndices.push(idx + 1)
      }

      const correctChunks = deriveCorrectChunks(
        correctSentence,
        generatedChunks,
      )

      return {
        id: uuid(),
        type: QUESTION_TYPES.SENTENCE,
        prompt,
        scrambledChunks: generatedChunks,
        correctChunks,
        correctSentence,
        cooldown: 5,
        time: 30,
      }
    })

    if (newQuestions.length > 0) {
      onImport(newQuestions)
      setOpen(false)
      setStep("input")
      setText("")
      setPreviewSentences([])
      setIsTranslating(false)
      setErrorMsg(null)

      if (singleChunkIndices.length > 0) {
        toast(
          t("quizz:importSingleChunkWarning", {
            indices: singleChunkIndices.join(", "),
          }),
          {
            icon: "⚠️",
            duration: 7000,
          },
        )
      }
    }
  }

  const handleClose = () => {
    abortControllerRef.current?.abort()
    abortControllerRef.current = null
    keyTestAbortRef.current?.abort()
    keyTestAbortRef.current = null
    toast.dismiss("translation-retry")
    setIsTranslating(false)
    setIsTestingKey(false)
    setOpen(false)
    setStep("input")
    setText("")
    setPreviewSentences([])
    setErrorMsg(null)
  }

  const validSentenceCount = previewSentences.filter((s) =>
    s.text.trim(),
  ).length

  return (
    <AlertDialog.Root
      open={open}
      onOpenChange={(val) => {
        if (!val) {
          handleClose()
        } else {
          setOpen(true)
        }
      }}
    >
      <AlertDialog.Trigger asChild>
        <button className="flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition-all hover:bg-indigo-700 active:scale-95">
          <BookOpen className="size-4" />
          {t("quizz:storyImport")}
        </button>
      </AlertDialog.Trigger>

      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-50 bg-black/60" />
        <AlertDialog.Content
          className={`fixed top-1/2 left-1/2 z-50 flex max-h-[90vh] w-full -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-gray-100 bg-white p-6 shadow-xl transition-all ${
            step === "preview" ? "max-w-2xl" : "max-w-lg"
          }`}
        >
          {/* Header */}
          <div className="mb-3 flex shrink-0 items-center justify-between">
            <AlertDialog.Title className="flex items-center gap-2 text-lg font-bold text-gray-800">
              <BookOpen className="size-5 text-indigo-600" />
              {t("quizz:storyImportTitle")}
            </AlertDialog.Title>
            <button
              type="button"
              onClick={handleClose}
              className="rounded-full p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600"
            >
              <X className="size-5" />
            </button>
          </div>

          {/* Step Indicator */}
          <div className="mb-4 flex shrink-0 items-center gap-2 text-xs font-semibold">
            <span
              className={`rounded-full px-2.5 py-1 ${
                step === "input"
                  ? "bg-indigo-600 text-white"
                  : "bg-indigo-50 text-indigo-700"
              }`}
            >
              {t("quizz:storyImportStepPaste")}
            </span>
            <ArrowRight className="size-3.5 text-gray-300" />
            <span
              className={`rounded-full px-2.5 py-1 ${
                step === "preview"
                  ? "bg-indigo-600 text-white"
                  : "bg-gray-100 text-gray-500"
              }`}
            >
              {t("quizz:storyImportStepPreview")}
            </span>
          </div>

          {/* Scrollable Body */}
          <div className="min-h-0 flex-1 overflow-y-auto pr-1">
            {step === "input" ? (
              <>
                <AlertDialog.Description className="mb-4 text-sm leading-relaxed text-gray-500">
                  {t("quizz:storyImportDescription")}
                </AlertDialog.Description>

                {/* Text Area Input */}
                <div className="mb-4">
                  <textarea
                    className="w-full resize-none rounded-xl border border-gray-200 p-4 text-sm text-gray-700 placeholder-gray-400 outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 disabled:opacity-50"
                    rows={6}
                    disabled={isTranslating}
                    placeholder={t("quizz:storyImportPlaceholder")}
                    value={text}
                    onChange={(e) => {
                      setText(e.target.value)

                      if (errorMsg) {
                        setErrorMsg(null)
                      }
                    }}
                  />
                </div>

                {/* AI Settings Section */}
                <div className="mb-4 rounded-2xl border border-gray-100 bg-gray-50 p-4">
                  <div className="flex items-center justify-between">
                    <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-gray-700">
                      <input
                        type="checkbox"
                        disabled={isTranslating}
                        checked={useAi}
                        onChange={(e) => updateUseAi(e.target.checked)}
                        className="size-4 cursor-pointer rounded text-indigo-600 focus:ring-indigo-500 disabled:opacity-50"
                      />
                      Translate story sentences with AI
                    </label>
                  </div>

                  {useAi && (
                    <div className="animate-fadeIn mt-4 space-y-4">
                      {/* Provider Selector */}
                      <div>
                        <span className="mb-2 block text-xs font-semibold tracking-wider text-gray-500 uppercase">
                          AI Provider
                        </span>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            disabled={isTranslating || isTestingKey}
                            onClick={() => updateProvider("gemini")}
                            className={`flex-1 rounded-xl border px-3 py-2 text-xs font-bold transition-all ${
                              provider === "gemini"
                                ? "border-indigo-600 bg-indigo-600 text-white shadow-sm"
                                : "border-gray-200 bg-white text-gray-600 hover:bg-gray-50"
                            } disabled:opacity-50`}
                          >
                            Google Gemini
                          </button>
                          <button
                            type="button"
                            disabled={isTranslating || isTestingKey}
                            onClick={() => updateProvider("chatgpt")}
                            className={`flex-1 rounded-xl border px-3 py-2 text-xs font-bold transition-all ${
                              provider === "chatgpt"
                                ? "border-indigo-600 bg-indigo-600 text-white shadow-sm"
                                : "border-gray-200 bg-white text-gray-600 hover:bg-gray-50"
                            } disabled:opacity-50`}
                          >
                            OpenAI ChatGPT
                          </button>
                        </div>
                      </div>

                      {/* API Key Input */}
                      <div>
                        <label className="mb-1.5 block text-xs font-semibold tracking-wider text-gray-500 uppercase">
                          {provider === "chatgpt"
                            ? "OpenAI API Key"
                            : "Gemini API Key"}
                        </label>
                        <input
                          type="password"
                          disabled={isTranslating || isTestingKey}
                          placeholder={
                            provider === "chatgpt" ? "sk-..." : "AIzaSy..."
                          }
                          value={provider === "chatgpt" ? openAiKey : geminiKey}
                          onChange={(e) =>
                            provider === "chatgpt"
                              ? updateOpenAiKey(e.target.value)
                              : updateGeminiKey(e.target.value)
                          }
                          className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm text-gray-700 placeholder-gray-400 outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 disabled:opacity-50"
                        />
                        <p className="mt-1 text-[11px] leading-normal text-gray-400">
                          Stored securely in your local browser storage.
                        </p>
                      </div>

                      {/* API Key verification & Model selection */}
                      <div className="space-y-3">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={
                              isTranslating || isTestingKey || !activeApiKey
                            }
                            onClick={() => {
                              void testApiKeyAndFetchModels()
                            }}
                            className="flex items-center gap-1.5 rounded-xl border border-indigo-600 px-3 py-1.5 text-xs font-bold text-indigo-600 transition-all hover:bg-indigo-50 disabled:opacity-40"
                          >
                            {isTestingKey ? (
                              <>
                                <span className="size-3 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent" />
                                Testing Key...
                              </>
                            ) : (
                              "Test Key & Get Models"
                            )}
                          </button>

                          <span className="text-[11px] font-medium text-gray-500">
                            {currentTestStatus === "success" && (
                              <span className="font-semibold text-green-600">
                                ✓ Verified!{" "}
                                {
                                  (provider === "chatgpt"
                                    ? openaiModels
                                    : geminiModels
                                  ).length
                                }{" "}
                                models found.
                              </span>
                            )}

                            {currentTestStatus === "error" && (
                              <span className="font-semibold text-red-600">
                                ✗ Verification failed.
                              </span>
                            )}

                            {currentTestStatus === "idle" &&
                              "Key not verified yet."}
                          </span>
                        </div>

                        {currentTestError && (
                          <p className="text-[11px] leading-tight font-semibold text-red-500">
                            {currentTestError}
                          </p>
                        )}

                        {(provider === "chatgpt" ? openaiModels : geminiModels)
                          .length > 0 && (
                          <div className="animate-fadeIn">
                            <label className="mb-1.5 block text-xs font-semibold tracking-wider text-gray-500 uppercase">
                              Model Version
                            </label>
                            <select
                              disabled={isTranslating || isTestingKey}
                              value={
                                provider === "chatgpt"
                                  ? selectedOpenaiModel
                                  : selectedGeminiModel
                              }
                              onChange={(e) => {
                                if (provider === "chatgpt") {
                                  updateSelectedOpenaiModel(e.target.value)
                                } else {
                                  updateSelectedGeminiModel(e.target.value)
                                }
                              }}
                              className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 disabled:opacity-50"
                            >
                              {provider === "chatgpt"
                                ? openaiModels.map((m) => (
                                    <option key={m} value={m}>
                                      {m}
                                    </option>
                                  ))
                                : geminiModels.map((m) => (
                                    <option key={m.name} value={m.name}>
                                      {m.displayName}
                                    </option>
                                  ))}
                            </select>
                          </div>
                        )}
                      </div>

                      {/* Source & Target Language Selectors */}
                      <div className="grid grid-cols-2 gap-4">
                        <div>
                          <label className="mb-1.5 block text-xs font-semibold tracking-wider text-gray-500 uppercase">
                            Source Language
                          </label>
                          <select
                            disabled={isTranslating}
                            value={sourceLanguage}
                            onChange={(e) => setSourceLanguage(e.target.value)}
                            className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 disabled:opacity-50"
                          >
                            <option value="Auto-Detect">Auto-Detect</option>
                            <option value="English">English</option>
                            <option value="Korean">Korean</option>
                            <option value="Spanish">Spanish</option>
                            <option value="French">French</option>
                            <option value="Italian">Italian</option>
                            <option value="German">German</option>
                            <option value="Japanese">Japanese</option>
                          </select>
                        </div>
                        <div>
                          <label className="mb-1.5 block text-xs font-semibold tracking-wider text-gray-500 uppercase">
                            Target Language
                          </label>
                          <select
                            disabled={isTranslating}
                            value={targetLanguage}
                            onChange={(e) => setTargetLanguage(e.target.value)}
                            className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 disabled:opacity-50"
                          >
                            <option value="English">English</option>
                            <option value="Korean">Korean</option>
                            <option value="Spanish">Spanish</option>
                            <option value="French">French</option>
                            <option value="Italian">Italian</option>
                            <option value="German">German</option>
                            <option value="Japanese">Japanese</option>
                          </select>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <>
                <AlertDialog.Description className="mb-3 text-sm leading-relaxed text-gray-500">
                  {t("quizz:storyImportPreviewDescription")}
                </AlertDialog.Description>

                {/* Default Prompt when AI translation is disabled */}
                {!useAi && (
                  <div className="mb-4 rounded-xl border border-indigo-100 bg-indigo-50/50 p-3.5">
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <label className="text-xs font-semibold tracking-wider text-indigo-900 uppercase">
                        {t("quizz:storyImportDefaultPromptLabel")}
                      </label>
                      {defaultPrompt.trim() === "" && (
                        <button
                          type="button"
                          onClick={() =>
                            setDefaultPrompt(
                              t("quizz:storyImportDefaultPromptPlaceholder"),
                            )
                          }
                          className="rounded-md bg-white px-2 py-0.5 text-[11px] font-semibold text-indigo-600 shadow-xs ring-1 ring-indigo-200 transition-colors hover:bg-indigo-50"
                        >
                          + {t("quizz:storyImportDefaultPromptPlaceholder")}
                        </button>
                      )}
                    </div>
                    <input
                      type="text"
                      disabled={isTranslating}
                      value={defaultPrompt}
                      onChange={(e) => setDefaultPrompt(e.target.value)}
                      placeholder={t(
                        "quizz:storyImportDefaultPromptPlaceholder",
                      )}
                      className="w-full rounded-lg border border-indigo-200 bg-white px-3 py-2 text-sm text-gray-800 placeholder-gray-400 outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 disabled:opacity-50"
                    />
                    <p className="mt-1.5 text-[11px] leading-normal text-indigo-700/80">
                      {t("quizz:storyImportDefaultPromptHint")}
                    </p>
                  </div>
                )}

                {/* Sentence count bar */}
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-bold tracking-wider text-gray-500 uppercase">
                    {t("quizz:storyImportSentenceCount", {
                      count: validSentenceCount,
                    })}
                  </span>
                  <button
                    type="button"
                    disabled={isTranslating}
                    onClick={handleAddSentence}
                    className="flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-xs font-semibold text-gray-600 transition-colors hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 disabled:opacity-40"
                  >
                    <Plus className="size-3.5" />
                    {t("quizz:storyImportAddSentence")}
                  </button>
                </div>

                {/* Editable sentence rows */}
                <div className="mb-4 space-y-2">
                  {previewSentences.map((item, idx) => {
                    const trimmed = item.text.trim()
                    const wordCount = trimmed ? trimmed.split(/\s+/u).length : 0
                    const isSingleWord = wordCount === 1

                    return (
                      <div
                        key={item.id}
                        className="rounded-xl border border-gray-200 bg-gray-50/60 p-2.5 transition-colors focus-within:border-indigo-300 focus-within:bg-white"
                      >
                        <div className="flex items-start gap-2">
                          <span className="mt-1.5 flex size-6 shrink-0 items-center justify-center rounded-md bg-indigo-100 text-xs font-bold text-indigo-700">
                            {idx + 1}
                          </span>
                          <div className="min-w-0 flex-1">
                            <textarea
                              ref={(el) => {
                                if (el) {
                                  sentenceInputRefs.current.set(item.id, el)
                                } else {
                                  sentenceInputRefs.current.delete(item.id)
                                }
                              }}
                              rows={2}
                              disabled={isTranslating}
                              value={item.text}
                              onChange={(e) => {
                                handleUpdateSentence(item.id, e.target.value)
                                cursorPositionsRef.current.set(
                                  item.id,
                                  e.target.selectionStart,
                                )
                              }}
                              onSelect={(e) => {
                                cursorPositionsRef.current.set(
                                  item.id,
                                  e.currentTarget.selectionStart,
                                )
                              }}
                              onClick={(e) => {
                                cursorPositionsRef.current.set(
                                  item.id,
                                  e.currentTarget.selectionStart,
                                )
                              }}
                              onKeyUp={(e) => {
                                cursorPositionsRef.current.set(
                                  item.id,
                                  e.currentTarget.selectionStart,
                                )
                              }}
                              placeholder={t(
                                "quizz:correctSentencePlaceholder",
                              )}
                              className="w-full resize-none rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm text-gray-800 placeholder-gray-400 outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 disabled:opacity-50"
                            />
                            {isSingleWord && (
                              <p className="mt-1 flex items-center gap-1 text-[11px] font-medium text-amber-600">
                                <AlertTriangle className="size-3 shrink-0" />
                                <span>
                                  {t("quizz:storyImportSingleWordHint")}
                                </span>
                              </p>
                            )}
                          </div>

                          {/* Per-sentence actions */}
                          <div className="flex shrink-0 flex-col gap-1">
                            <button
                              type="button"
                              disabled={isTranslating}
                              onClick={() => handleSplitSentence(idx)}
                              title={t("quizz:storyImportSplit")}
                              aria-label={t("quizz:storyImportSplit")}
                              className="flex size-7 items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-500 transition-colors hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-600 disabled:opacity-40"
                            >
                              <Scissors className="size-3.5" />
                            </button>
                            {idx < previewSentences.length - 1 && (
                              <button
                                type="button"
                                disabled={isTranslating}
                                onClick={() => handleMergeWithNext(idx)}
                                title={t("quizz:storyImportMergeNext")}
                                aria-label={t("quizz:storyImportMergeNext")}
                                className="flex size-7 items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-500 transition-colors hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-600 disabled:opacity-40"
                              >
                                <Merge className="size-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={isTranslating}
                              onClick={() => handleDeleteSentence(item.id)}
                              title={t("quizz:storyImportDeleteSentence")}
                              aria-label={t("quizz:storyImportDeleteSentence")}
                              className="flex size-7 items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-400 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-500 disabled:opacity-40"
                            >
                              <Trash2 className="size-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    )
                  })}

                  {previewSentences.length === 0 && (
                    <div className="rounded-xl border border-dashed border-gray-200 py-8 text-center text-sm text-gray-400">
                      {t("quizz:storyImportNoSentences")}
                    </div>
                  )}
                </div>
              </>
            )}

            {errorMsg && (
              <div className="mb-4 rounded-xl border border-red-100 bg-red-50 p-3 text-xs font-medium text-red-600">
                ⚠️ {errorMsg}
              </div>
            )}
          </div>

          {/* Footer Actions */}
          <div className="mt-2 flex shrink-0 items-center justify-between gap-2 border-t border-gray-100 pt-4">
            {step === "preview" ? (
              <button
                type="button"
                disabled={isTranslating}
                onClick={() => {
                  setStep("input")
                  setErrorMsg(null)
                }}
                className="flex items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3.5 py-2 text-sm font-semibold text-gray-600 transition-colors hover:bg-gray-50 disabled:opacity-40"
              >
                <ArrowLeft className="size-4" />
                {t("quizz:storyImportBack")}
              </button>
            ) : (
              <div />
            )}

            <div className="flex items-center gap-2">
              {isTranslating ? (
                <button
                  type="button"
                  onClick={handleCancelTranslation}
                  className="rounded-xl bg-red-100 px-4 py-2 text-sm font-semibold text-red-700 transition-colors hover:bg-red-200"
                >
                  {t("quizz:storyImportCancelTranslation")}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleClose}
                  className="rounded-xl bg-gray-200 px-4 py-2 text-sm font-semibold text-gray-600 transition-colors hover:bg-gray-300"
                >
                  {t("common:cancel")}
                </button>
              )}

              {step === "input" ? (
                <button
                  type="button"
                  onClick={handleProceedToPreview}
                  disabled={!text.trim()}
                  className="flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-indigo-700 disabled:opacity-40"
                >
                  {t("quizz:storyImportPreviewButton")}
                  <ArrowRight className="size-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    void handleImport()
                  }}
                  disabled={
                    validSentenceCount === 0 ||
                    isTranslating ||
                    (useAi && !activeApiKey)
                  }
                  className="flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-indigo-700 disabled:opacity-40"
                >
                  {isTranslating ? (
                    <>
                      <span className="size-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                      Translating...
                    </>
                  ) : (
                    t("quizz:storyImportConfirmCount", {
                      count: validSentenceCount,
                    })
                  )}
                </button>
              )}
            </div>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  )
}

export default StoryImportModal

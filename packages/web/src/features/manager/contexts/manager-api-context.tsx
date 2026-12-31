import { EVENTS, QUESTION_TYPES, SCORING_MODES } from "@razzia/common/constants"
import {
  razzmatazzApi,
  syncApi,
  type ConvexUpdateSettingsArgs,
  type CreateWorkspaceErrorCode,
  type RazzmatazzDashboardData,
  type RazzmatazzSettings,
  type WorkspaceAuthArgs,
  type WorkspaceAuthErrorCode,
} from "@razzia/common/convex/api"
import type {
  GameResult,
  Question,
  QuizzWithId,
} from "@razzia/common/types/game"
import type { SocketAckCallback } from "@razzia/common/types/game/socket"
import {
  hasSentenceMismatch,
  isSentenceQuestion,
  isSingleQuestion,
} from "@razzia/common/utils/questions"
import { quizzValidator } from "@razzia/common/validators/quizz"
import type { ManagerConfig } from "@razzia/common/types/manager"
import {
  clearSharedSyncCredentials,
  readSharedSyncCredentials,
  writeSharedSyncCredentials,
  type SharedSyncCredentials,
} from "@razzia/web/features/auth/shared-sync-cookie"
import {
  socketClient,
  useEvent,
  useSocket,
} from "@razzia/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzia/web/features/game/stores/manager"
import i18n from "@razzia/web/i18n"
import {
  getConvexClient,
  IS_CONVEX_MODE,
  SYNC_COOKIE_DOMAIN,
  SYNC_COOKIE_NAME,
} from "@razzia/web/lib/backend-mode"
import { ConvexProvider, useMutation, useQuery } from "convex/react"
import { ConvexError } from "convex/values"
import {
  Component,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ErrorInfo,
  type ReactNode,
} from "react"
import toast from "react-hot-toast"

export type ManagerBackendMode = "local" | "convex"

export type ManagerAuthStatus = "loading" | "authenticated" | "unauthenticated"

export type ManagerSettingsPatch = ConvexUpdateSettingsArgs

export type WorkspaceSignInResult =
  { ok: true } | { ok: false; errorKey: string; message?: string }

export interface ManagerApiContextValue {
  mode: ManagerBackendMode
  authStatus: ManagerAuthStatus
  workspaceCode: string | null
  config: ManagerConfig | null
  settings: RazzmatazzSettings | null
  socketAuthenticated: boolean
  socketAuthFailed: boolean
  signInWithPassword: (_password: string) => void
  signInWithWorkspace: (
    _syncCode: string,
    _pin?: string,
  ) => Promise<WorkspaceSignInResult>
  createWorkspace: (
    _syncCode: string,
    _pin?: string,
  ) => Promise<WorkspaceSignInResult>
  signOut: () => void
  getQuiz: (_id: string) => Promise<QuizzWithId>
  saveQuiz: (_data: {
    subject: string
    questions: Question[]
    folder?: string
  }) => Promise<{ id: string }>
  updateQuiz: (_data: {
    id: string
    subject: string
    questions: Question[]
  }) => Promise<{ id: string }>
  moveQuizzes: (_ids: string[], _folder: string) => Promise<void>
  toggleFavorite: (_ids: string[]) => Promise<void>
  softDeleteQuizzes: (_ids: string[]) => Promise<void>
  restoreQuizzes: (_ids: string[]) => Promise<void>
  permanentDeleteQuizzes: (_ids: string[]) => Promise<void>
  duplicateQuiz: (_id: string) => Promise<void>
  combineQuizzes: (_data: {
    ids: string[]
    subject: string
    folder?: string
  }) => Promise<void>
  createFolder: (_name: string) => Promise<void>
  renameFolder: (_oldName: string, _newName: string) => Promise<void>
  deleteFolder: (_name: string) => Promise<void>
  getResult: (_id: string) => Promise<GameResult>
  deleteResult: (_id: string) => Promise<void>
  updateSettings: (_patch: ManagerSettingsPatch) => Promise<void>
}

const REQUEST_TIMEOUT_MS = 10000

const ManagerApiContext = createContext<ManagerApiContextValue | null>(null)

const mapAuthErrorCode = (code: WorkspaceAuthErrorCode): string => {
  switch (code) {
    case "INVALID_PIN":
      return "errors:manager.invalidWorkspacePin"

    case "NOT_FOUND":
      return "errors:manager.workspaceNotFound"

    case "FORBIDDEN_ORIGIN":
      return "errors:manager.forbiddenOrigin"

    case "INVALID_CODE":
      return "errors:manager.invalidSyncCode"

    case "INVALID_CREDENTIALS":
      return "errors:auth.invalidCredentials"

    case "RATE_LIMITED":
      return "errors:auth.rateLimited"
  }
}

const mapCreateErrorCode = (code: CreateWorkspaceErrorCode): string => {
  if (code === "ALREADY_TAKEN" || code === "ALREADY_EXISTS") {
    return "errors:manager.workspaceAlreadyTaken"
  }

  return mapAuthErrorCode(code)
}

const PIN_PATTERN = /^\d{4}$/

const AUTH_RECOVERY_CODES = new Set<WorkspaceAuthErrorCode>([
  "INVALID_PIN",
  "NOT_FOUND",
  "FORBIDDEN_ORIGIN",
  "INVALID_CREDENTIALS",
  "INVALID_CODE",
])

const extractConvexAuthErrorCode = (
  err: unknown,
): WorkspaceAuthErrorCode | null => {
  if (!(err instanceof ConvexError)) {
    return null
  }

  const data: unknown = err.data
  const code =
    typeof data === "object" &&
    data !== null &&
    "code" in data &&
    typeof (data as { code?: unknown }).code === "string"
      ? ((data as { code: string }).code as WorkspaceAuthErrorCode)
      : null

  return code && AUTH_RECOVERY_CODES.has(code) ? code : null
}

const shouldClearStoredCredentials = (code: WorkspaceAuthErrorCode): boolean =>
  code === "INVALID_PIN" ||
  code === "NOT_FOUND" ||
  code === "INVALID_CODE" ||
  code === "INVALID_CREDENTIALS"

const mapConvexErrorToKey = (
  err: unknown,
  fallbackKey: string,
): { errorKey: string; message?: string } => {
  if (err instanceof ConvexError) {
    const data: unknown = err.data
    let code: string | undefined = undefined
    let message: string | undefined = undefined

    if (typeof data === "string") {
      message = data
    } else if (typeof data === "object" && data !== null) {
      const { code: rawCode, message: rawMessage } = data as {
        code?: unknown
        message?: unknown
      }

      if (typeof rawCode === "string") {
        code = rawCode
      }

      if (typeof rawMessage === "string") {
        message = rawMessage
      }
    }

    switch (code) {
      case "DUPLICATE_TITLE":
        return { errorKey: "errors:quizz.duplicateTitle", message }

      case "ALREADY_TAKEN":
        return { errorKey: "errors:manager.workspaceAlreadyTaken", message }

      case "ALREADY_EXISTS":
        return { errorKey: "errors:manager.workspaceAlreadyTaken", message }

      case "INVALID_PIN":
        return { errorKey: "errors:manager.invalidWorkspacePin", message }

      case "NOT_FOUND":
        return { errorKey: "errors:manager.workspaceNotFound", message }

      case "FORBIDDEN_ORIGIN":
        return { errorKey: "errors:manager.forbiddenOrigin", message }

      case "INVALID_CODE":
        return { errorKey: "errors:manager.invalidSyncCode", message }

      case "INVALID_CREDENTIALS":
        return { errorKey: "errors:auth.invalidCredentials", message }

      case "RATE_LIMITED":
        return { errorKey: "errors:auth.rateLimited", message }

      default:
        break
    }

    if (message?.toLowerCase().includes("duplicate")) {
      return { errorKey: "errors:quizz.duplicateTitle", message }
    }

    return { errorKey: fallbackKey, message }
  }

  if (err instanceof Error) {
    return { errorKey: fallbackKey, message: err.message }
  }

  return { errorKey: fallbackKey }
}

const toMappedError = (err: unknown, fallbackKey: string): Error => {
  if (err instanceof Error && err.message.startsWith("errors:")) {
    return err
  }

  return new Error(mapConvexErrorToKey(err, fallbackKey).errorKey)
}

const sanitizeQuestions = (questions: Question[]): Question[] =>
  questions.map((q) => {
    const trimmedMediaUrl = q.media?.url.trim()
    const sanitizedMedia =
      q.media?.type && trimmedMediaUrl
        ? { type: q.media.type, url: trimmedMediaUrl }
        : undefined

    const base = {
      prompt: q.prompt,
      ...(sanitizedMedia ? { media: sanitizedMedia } : {}),
      cooldown: q.cooldown,
      time: q.time,
    }

    if (isSentenceQuestion(q)) {
      return {
        ...base,
        type: QUESTION_TYPES.SENTENCE,
        scrambledChunks: q.scrambledChunks,
        correctChunks: q.correctChunks,
        correctSentence: q.correctSentence,
      }
    }

    if (isSingleQuestion(q)) {
      return {
        ...base,
        type: QUESTION_TYPES.SINGLE,
        answers: q.answers,
        solutions: q.solutions,
      }
    }

    return {
      ...base,
      type: QUESTION_TYPES.MULTI,
      answers: q.answers,
      solutions: q.solutions,
      options: {
        scoringMode: q.options?.scoringMode ?? SCORING_MODES.BALANCED,
      },
    }
  })

const computeQuizMeta = (questions: Question[]) => {
  const hasMismatch = questions.some(hasSentenceMismatch)

  return { questionCount: questions.length, hasMismatch }
}

const pickAllowedSettingsPatch = (
  patch: ManagerSettingsPatch,
): ManagerSettingsPatch => {
  const safe: ManagerSettingsPatch = {}

  if (patch.theme !== undefined) {
    safe.theme = patch.theme
  }

  if (patch.language !== undefined) {
    safe.language = patch.language
  }

  if (patch.showPracticeProgress !== undefined) {
    safe.showPracticeProgress = patch.showPracticeProgress
  }

  if (patch.defaultGameMode !== undefined) {
    safe.defaultGameMode = patch.defaultGameMode
  }

  if (patch.aiProvider !== undefined) {
    safe.aiProvider = patch.aiProvider
  }

  if (patch.aiModelGemini !== undefined) {
    safe.aiModelGemini = patch.aiModelGemini
  }

  if (patch.aiModelOpenai !== undefined) {
    safe.aiModelOpenai = patch.aiModelOpenai
  }

  return safe
}

const toManagerConfig = (
  dashboard: RazzmatazzDashboardData,
  activeGameId: string | null,
): ManagerConfig => ({
  quizz: dashboard.quizz.map((q) => ({
    id: q.id,
    subject: q.subject,
    questionCount: q.questionCount,
    hasMismatch: q.hasMismatch,
    folder: q.folder,
    favorite: q.favorite,
    lastModified: new Date(q.updatedAt).toISOString(),
    deletedAt:
      q.deletedAt !== null ? new Date(q.deletedAt).toISOString() : undefined,
  })),
  trash: dashboard.trash.map((q) => ({
    id: q.id,
    subject: q.subject,
    questionCount: q.questionCount,
    hasMismatch: q.hasMismatch,
    folder: q.folder,
    favorite: q.favorite,
    lastModified: new Date(q.updatedAt).toISOString(),
    deletedAt:
      q.deletedAt !== null ? new Date(q.deletedAt).toISOString() : undefined,
  })),
  folders: dashboard.folders,
  results: dashboard.results.map((r) => ({
    id: r.id,
    quizId: r.quizId,
    subject: r.subject,
    date: r.date,
    playerCount: r.playerCount,
    mode: r.mode,
  })),
  activeGameId: activeGameId ?? undefined,
})

const LocalSocketManagerProvider = ({ children }: { children: ReactNode }) => {
  const { socket, isConnected } = useSocket()
  const { config, setConfig, reset } = useManagerStore()
  const quizOpQueueRef = useRef<Promise<void>>(Promise.resolve())

  const enqueueQuizOp = useCallback(<T,>(op: () => Promise<T>): Promise<T> => {
    const next = quizOpQueueRef.current.then(op, op)
    quizOpQueueRef.current = next.then(
      () => undefined,
      () => undefined,
    )

    return next
  }, [])

  const withSocketAck = useCallback(
    <TData = unknown,>(
      emitFn: (_ack: SocketAckCallback<TData>) => void,
      fallbackError: string,
    ): Promise<TData | undefined> =>
      new Promise((resolve, reject) => {
        if (!socket.connected) {
          reject(new Error("errors:manager.hostOffline"))

          return
        }

        let settled = false

        const cleanup = () => {
          window.clearTimeout(timer)
          socket.off("disconnect", handleDisconnect)
        }

        const handleDisconnect = () => {
          if (settled) {
            return
          }

          settled = true
          cleanup()
          reject(new Error("errors:manager.hostOffline"))
        }

        const timer = window.setTimeout(() => {
          if (settled) {
            return
          }

          settled = true
          cleanup()
          reject(new Error(fallbackError))
        }, REQUEST_TIMEOUT_MS)

        socket.on("disconnect", handleDisconnect)
        emitFn((res) => {
          if (settled) {
            return
          }

          settled = true
          cleanup()

          if (res.ok) {
            resolve(res.data)
          } else {
            reject(new Error(res.error || fallbackError))
          }
        })
      }),
    [socket],
  )

  useEvent(EVENTS.MANAGER.CONFIG, (data) => {
    setConfig(data)
  })

  const signInWithPassword = useCallback(
    (password: string) => {
      socket.emit(EVENTS.MANAGER.AUTH, password)
    },
    [socket],
  )

  const signInWithWorkspace = useCallback(
    (): Promise<WorkspaceSignInResult> =>
      Promise.resolve({
        ok: false,
        errorKey: "errors:manager.unauthorized",
        message: "Workspace sign-in is only available in Convex mode.",
      }),
    [],
  )

  const createWorkspace = useCallback(
    (): Promise<WorkspaceSignInResult> =>
      Promise.resolve({
        ok: false,
        errorKey: "errors:invalidRequest",
        message: "Workspace creation is only available in Convex mode.",
      }),
    [],
  )

  const signOut = useCallback(() => {
    socket.emit(EVENTS.MANAGER.LOGOUT)
    reset()
  }, [socket, reset])

  const getQuiz = useCallback(
    (id: string): Promise<QuizzWithId> =>
      enqueueQuizOp(
        () =>
          new Promise((resolve, reject) => {
            if (!socket.connected) {
              reject(new Error("errors:manager.hostOffline"))

              return
            }

            let settled = false

            const cleanup = () => {
              window.clearTimeout(timer)
              socket.off(EVENTS.QUIZZ.DATA, handleData)
              socket.off(EVENTS.QUIZZ.ERROR, handleError)
              socket.off("disconnect", handleDisconnect)
            }

            const handleData = (data: QuizzWithId) => {
              if (data.id !== id || settled) {
                return
              }

              settled = true
              cleanup()
              resolve(data)
            }

            const handleError = (message: string) => {
              if (settled) {
                return
              }

              settled = true
              cleanup()
              reject(new Error(message))
            }

            const handleDisconnect = () => {
              if (settled) {
                return
              }

              settled = true
              cleanup()
              reject(new Error("errors:manager.hostOffline"))
            }

            const timer = window.setTimeout(() => {
              if (settled) {
                return
              }

              settled = true
              cleanup()
              reject(new Error("errors:quizz.notFound"))
            }, REQUEST_TIMEOUT_MS)

            socket.on(EVENTS.QUIZZ.DATA, handleData)
            socket.on(EVENTS.QUIZZ.ERROR, handleError)
            socket.on("disconnect", handleDisconnect)
            socket.emit(EVENTS.QUIZZ.GET, id)
          }),
      ),
    [enqueueQuizOp, socket],
  )

  const saveQuiz = useCallback(
    (data: {
      subject: string
      questions: Question[]
      folder?: string
    }): Promise<{ id: string }> =>
      enqueueQuizOp(
        () =>
          new Promise((resolve, reject) => {
            if (!socket.connected) {
              reject(new Error("errors:manager.hostOffline"))

              return
            }

            let settled = false

            const cleanup = () => {
              window.clearTimeout(timer)
              socket.off(EVENTS.QUIZZ.SAVE_SUCCESS, handleSuccess)
              socket.off(EVENTS.QUIZZ.ERROR, handleError)
              socket.off("disconnect", handleDisconnect)
            }

            const handleSuccess = (res: { id: string }) => {
              if (settled) {
                return
              }

              settled = true
              cleanup()
              resolve(res)
            }

            const handleError = (message: string) => {
              if (settled) {
                return
              }

              settled = true
              cleanup()
              reject(new Error(message))
            }

            const handleDisconnect = () => {
              if (settled) {
                return
              }

              settled = true
              cleanup()
              reject(new Error("errors:manager.hostOffline"))
            }

            const timer = window.setTimeout(() => {
              if (settled) {
                return
              }

              settled = true
              cleanup()
              reject(new Error("errors:quizz.failedToSave"))
            }, REQUEST_TIMEOUT_MS)

            socket.on(EVENTS.QUIZZ.SAVE_SUCCESS, handleSuccess)
            socket.on(EVENTS.QUIZZ.ERROR, handleError)
            socket.on("disconnect", handleDisconnect)
            socket.emit(EVENTS.QUIZZ.SAVE, {
              subject: data.subject,
              questions: sanitizeQuestions(data.questions),
              folder: data.folder,
            })
          }),
      ),
    [enqueueQuizOp, socket],
  )

  const updateQuiz = useCallback(
    (data: {
      id: string
      subject: string
      questions: Question[]
    }): Promise<{ id: string }> =>
      enqueueQuizOp(
        () =>
          new Promise((resolve, reject) => {
            if (!socket.connected) {
              reject(new Error("errors:manager.hostOffline"))

              return
            }

            let settled = false

            const cleanup = () => {
              window.clearTimeout(timer)
              socket.off(EVENTS.QUIZZ.UPDATE_SUCCESS, handleSuccess)
              socket.off(EVENTS.QUIZZ.ERROR, handleError)
              socket.off("disconnect", handleDisconnect)
            }

            const handleSuccess = (res: { id: string }) => {
              if (res.id !== data.id || settled) {
                return
              }

              settled = true
              cleanup()
              resolve(res)
            }

            const handleError = (message: string) => {
              if (settled) {
                return
              }

              settled = true
              cleanup()
              reject(new Error(message))
            }

            const handleDisconnect = () => {
              if (settled) {
                return
              }

              settled = true
              cleanup()
              reject(new Error("errors:manager.hostOffline"))
            }

            const timer = window.setTimeout(() => {
              if (settled) {
                return
              }

              settled = true
              cleanup()
              reject(new Error("errors:quizz.failedToUpdate"))
            }, REQUEST_TIMEOUT_MS)

            socket.on(EVENTS.QUIZZ.UPDATE_SUCCESS, handleSuccess)
            socket.on(EVENTS.QUIZZ.ERROR, handleError)
            socket.on("disconnect", handleDisconnect)
            socket.emit(EVENTS.QUIZZ.UPDATE, {
              id: data.id,
              subject: data.subject,
              questions: sanitizeQuestions(data.questions),
            })
          }),
      ),
    [enqueueQuizOp, socket],
  )

  const moveQuizzes = useCallback(
    (ids: string[], folder: string): Promise<void> =>
      withSocketAck(
        (ack) => socket.emit(EVENTS.QUIZZ.MOVE, { ids, folder }, ack),
        "errors:quizz.failedToMove",
      ).then(() => undefined),
    [socket, withSocketAck],
  )

  const toggleFavorite = useCallback(
    (ids: string[]): Promise<void> =>
      withSocketAck(
        (ack) => socket.emit(EVENTS.QUIZZ.TOGGLE_FAVORITE, ids, ack),
        "errors:quizz.failedToFavorite",
      ).then(() => undefined),
    [socket, withSocketAck],
  )

  const softDeleteQuizzes = useCallback(
    (ids: string[]): Promise<void> =>
      withSocketAck(
        (ack) => socket.emit(EVENTS.QUIZZ.SOFT_DELETE, ids, ack),
        "errors:quizz.failedToDelete",
      ).then(() => undefined),
    [socket, withSocketAck],
  )

  const restoreQuizzes = useCallback(
    (ids: string[]): Promise<void> =>
      withSocketAck(
        (ack) => socket.emit(EVENTS.QUIZZ.RESTORE, ids, ack),
        "errors:quizz.failedToRestore",
      ).then(() => undefined),
    [socket, withSocketAck],
  )

  const permanentDeleteQuizzes = useCallback(
    (ids: string[]): Promise<void> =>
      withSocketAck(
        (ack) => socket.emit(EVENTS.QUIZZ.PERMANENT_DELETE, ids, ack),
        "errors:quizz.failedToDelete",
      ).then(() => undefined),
    [socket, withSocketAck],
  )

  const duplicateQuiz = useCallback(
    (id: string): Promise<void> =>
      withSocketAck<{ id: string }>(
        (ack) => socket.emit(EVENTS.QUIZZ.DUPLICATE, id, ack),
        "errors:quizz.failedToDuplicate",
      ).then(() => undefined),
    [socket, withSocketAck],
  )

  const combineQuizzes = useCallback(
    (data: {
      ids: string[]
      subject: string
      folder?: string
    }): Promise<void> =>
      withSocketAck<{ id: string }>(
        (ack) => socket.emit(EVENTS.QUIZZ.COMBINE, data, ack),
        "errors:quizz.failedToCombine",
      ).then(() => undefined),
    [socket, withSocketAck],
  )

  const createFolder = useCallback(
    (name: string): Promise<void> =>
      withSocketAck(
        (ack) => socket.emit(EVENTS.MANAGER.CREATE_FOLDER, name, ack),
        "errors:manager.failedToCreateFolder",
      ).then(() => undefined),
    [socket, withSocketAck],
  )

  const renameFolder = useCallback(
    (oldName: string, newName: string): Promise<void> =>
      withSocketAck(
        (ack) =>
          socket.emit(EVENTS.MANAGER.RENAME_FOLDER, { oldName, newName }, ack),
        "errors:manager.failedToRenameFolder",
      ).then(() => undefined),
    [socket, withSocketAck],
  )

  const deleteFolder = useCallback(
    (name: string): Promise<void> =>
      withSocketAck(
        (ack) => socket.emit(EVENTS.MANAGER.DELETE_FOLDER, name, ack),
        "errors:manager.failedToDeleteFolder",
      ).then(() => undefined),
    [socket, withSocketAck],
  )

  const getResult = useCallback(
    async (id: string): Promise<GameResult> => {
      const data = await withSocketAck<GameResult>(
        (ack) => socket.emit(EVENTS.RESULTS.GET, id, ack),
        "errors:results.notFound",
      )

      if (!data) {
        throw new Error("errors:results.notFound")
      }

      return data
    },
    [socket, withSocketAck],
  )

  const deleteResult = useCallback(
    (id: string): Promise<void> =>
      withSocketAck(
        (ack) => socket.emit(EVENTS.RESULTS.DELETE, id, ack),
        "errors:invalidRequest",
      ).then(() => undefined),
    [socket, withSocketAck],
  )

  const updateSettings = useCallback(
    (_patch: ManagerSettingsPatch): Promise<void> => Promise.resolve(),
    [],
  )

  const value = useMemo<ManagerApiContextValue>(
    () => ({
      mode: "local",
      authStatus: config !== null ? "authenticated" : "unauthenticated",
      workspaceCode: null,
      config,
      settings: null,
      socketAuthenticated: isConnected && config !== null,
      socketAuthFailed: false,
      signInWithPassword,
      signInWithWorkspace,
      createWorkspace,
      signOut,
      getQuiz,
      saveQuiz,
      updateQuiz,
      moveQuizzes,
      toggleFavorite,
      softDeleteQuizzes,
      restoreQuizzes,
      permanentDeleteQuizzes,
      duplicateQuiz,
      combineQuizzes,
      createFolder,
      renameFolder,
      deleteFolder,
      getResult,
      deleteResult,
      updateSettings,
    }),
    [
      config,
      isConnected,
      signInWithPassword,
      signInWithWorkspace,
      createWorkspace,
      signOut,
      getQuiz,
      saveQuiz,
      updateQuiz,
      moveQuizzes,
      toggleFavorite,
      softDeleteQuizzes,
      restoreQuizzes,
      permanentDeleteQuizzes,
      duplicateQuiz,
      combineQuizzes,
      createFolder,
      renameFolder,
      deleteFolder,
      getResult,
      deleteResult,
      updateSettings,
    ],
  )

  return (
    <ManagerApiContext.Provider value={value}>
      {children}
    </ManagerApiContext.Provider>
  )
}

const ConvexManagerInnerProvider = ({ children }: { children: ReactNode }) => {
  const convexClient = useMemo(() => getConvexClient(), [])
  const { socket, isConnected } = useSocket()
  const { reset } = useManagerStore()

  const [authStatus, setAuthStatus] = useState<ManagerAuthStatus>("loading")
  const [credentials, setCredentials] = useState<SharedSyncCredentials | null>(
    null,
  )
  const [activeGameId, setActiveGameId] = useState<string | null>(null)
  const [socketAuthenticated, setSocketAuthenticated] = useState(false)
  const [socketAuthFailed, setSocketAuthFailed] = useState(false)

  const createWorkspaceMutation = useMutation(syncApi.createWorkspace)
  const verifyWorkspaceAuthMutation = useMutation(syncApi.verifyWorkspaceAuth)
  const createQuizMutation = useMutation(razzmatazzApi.createQuiz)
  const updateQuizMutation = useMutation(razzmatazzApi.updateQuiz)
  const moveQuizzesMutation = useMutation(razzmatazzApi.moveQuizzes)
  const toggleFavoriteMutation = useMutation(razzmatazzApi.toggleFavorite)
  const softDeleteQuizzesMutation = useMutation(razzmatazzApi.softDeleteQuizzes)
  const restoreQuizzesMutation = useMutation(razzmatazzApi.restoreQuizzes)
  const permanentDeleteQuizzesMutation = useMutation(
    razzmatazzApi.permanentDeleteQuizzes,
  )
  const duplicateQuizMutation = useMutation(razzmatazzApi.duplicateQuiz)
  const combineQuizzesMutation = useMutation(razzmatazzApi.combineQuizzes)
  const createFolderMutation = useMutation(razzmatazzApi.createFolder)
  const renameFolderMutation = useMutation(razzmatazzApi.renameFolder)
  const deleteFolderMutation = useMutation(razzmatazzApi.deleteFolder)
  const deleteResultMutation = useMutation(razzmatazzApi.deleteResult)
  const updateSettingsMutation = useMutation(razzmatazzApi.updateSettings)

  useEffect(() => {
    let cancelled = false

    const hydrateFromCookie = async () => {
      const stored = readSharedSyncCredentials(SYNC_COOKIE_NAME)

      if (!stored) {
        if (!cancelled) {
          setAuthStatus("unauthenticated")
        }

        return
      }

      try {
        const res = await convexClient.query(razzmatazzApi.verifyWorkspace, {
          syncCode: stored.syncCode,
          ...(stored.pin ? { pin: stored.pin } : {}),
          origin: window.location.origin,
        })

        if (cancelled) {
          return
        }

        if (res.ok) {
          setCredentials(
            stored.pin
              ? { syncCode: res.normalizedCode, pin: stored.pin }
              : { syncCode: res.normalizedCode },
          )
          setAuthStatus("authenticated")

          return
        }

        if (shouldClearStoredCredentials(res.errorCode)) {
          clearSharedSyncCredentials({
            cookieName: SYNC_COOKIE_NAME,
            cookieDomain: SYNC_COOKIE_DOMAIN,
            hostname: window.location.hostname,
            isHttps: window.location.protocol === "https:",
          })
        }

        setCredentials(null)
        setAuthStatus("unauthenticated")
      } catch {
        if (!cancelled) {
          setCredentials(null)
          setAuthStatus("unauthenticated")
        }
      }
    }

    void hydrateFromCookie()

    return () => {
      cancelled = true
    }
  }, [convexClient])

  const authArgs = useMemo<WorkspaceAuthArgs | null>(() => {
    if (!credentials) {
      return null
    }

    return {
      syncCode: credentials.syncCode,
      ...(credentials.pin ? { pin: credentials.pin } : {}),
      origin: window.location.origin,
    }
  }, [credentials])

  const dashboard = useQuery(razzmatazzApi.getDashboard, authArgs ?? "skip")

  const config = useMemo<ManagerConfig | null>(() => {
    if (dashboard === undefined) {
      return null
    }

    return toManagerConfig(dashboard, activeGameId)
  }, [dashboard, activeGameId])

  useEffect(() => {
    const handleDisconnect = () => {
      setSocketAuthenticated(false)
      setSocketAuthFailed(false)
    }

    socket.on("disconnect", handleDisconnect)

    return () => {
      socket.off("disconnect", handleDisconnect)
    }
  }, [socket])

  useEffect(() => {
    if (!isConnected) {
      return
    }

    if (authStatus === "authenticated" && credentials) {
      socket.emit(
        EVENTS.MANAGER.AUTH,
        credentials.pin
          ? { syncCode: credentials.syncCode, pin: credentials.pin }
          : { syncCode: credentials.syncCode },
      )
    }
  }, [authStatus, credentials, isConnected, socket])

  useEvent(EVENTS.MANAGER.AUTH_SUCCESS, ({ activeGameId: liveGameId }) => {
    setSocketAuthenticated(true)
    setSocketAuthFailed(false)
    setActiveGameId(liveGameId ?? null)
  })

  useEvent(EVENTS.MANAGER.ACTIVE_GAME, ({ activeGameId: liveGameId }) => {
    setActiveGameId(liveGameId ?? null)
  })

  useEvent(EVENTS.MANAGER.UNAUTHORIZED, () => {
    setSocketAuthenticated(false)
    setSocketAuthFailed(true)
    setActiveGameId(null)
  })

  useEvent(EVENTS.MANAGER.ERROR_MESSAGE, (message) => {
    if (!socketAuthenticated) {
      setSocketAuthFailed(true)
      toast.error(i18n.t(message))
    }
  })

  const requireAuthArgs = useCallback((): WorkspaceAuthArgs => {
    if (!authArgs) {
      throw new Error("errors:manager.unauthorized")
    }

    return authArgs
  }, [authArgs])

  const signInWithPassword = useCallback((_password: string) => {
    // Password sign-in is only used in local Docker mode.
  }, [])

  const isMissingConvexAuthMutationError = (error: unknown): boolean => {
    if (!(error instanceof Error) || error instanceof ConvexError) {
      return false
    }

    return (
      /could not find public function/iu.test(error.message) ||
      /\[Request ID: [^\]]+\]\s*Server Error/iu.test(error.message)
    )
  }

  const signInWithWorkspace = useCallback(
    async (syncCode: string, pin?: string): Promise<WorkspaceSignInResult> => {
      const cleanCode = syncCode.trim()
      const cleanPin = pin?.trim() ?? ""

      if (!cleanCode) {
        return { ok: false, errorKey: "errors:manager.invalidSyncCode" }
      }

      try {
        const creds = {
          syncCode: cleanCode,
          ...(cleanPin ? { pin: cleanPin } : {}),
          origin: window.location.origin,
        }
        let res = null

        try {
          res = await verifyWorkspaceAuthMutation(creds)
        } catch (mutationErr: unknown) {
          if (!isMissingConvexAuthMutationError(mutationErr)) {
            throw mutationErr
          }

          res = await convexClient.query(razzmatazzApi.verifyWorkspace, creds)
        }

        if (!res.ok) {
          return {
            ok: false,
            errorKey: mapAuthErrorCode(res.errorCode),
            message: res.message,
          }
        }

        writeSharedSyncCredentials({
          syncCode: res.normalizedCode,
          pin: cleanPin || undefined,
          cookieName: SYNC_COOKIE_NAME,
          cookieDomain: SYNC_COOKIE_DOMAIN,
          hostname: window.location.hostname,
          isHttps: window.location.protocol === "https:",
        })

        setSocketAuthenticated(false)
        setSocketAuthFailed(false)
        setActiveGameId(null)
        setCredentials(
          cleanPin
            ? { syncCode: res.normalizedCode, pin: cleanPin }
            : { syncCode: res.normalizedCode },
        )
        setAuthStatus("authenticated")

        return { ok: true }
      } catch (err: unknown) {
        const mapped = mapConvexErrorToKey(
          err,
          "errors:manager.failedToVerifyWorkspace",
        )

        return {
          ok: false,
          errorKey: mapped.errorKey,
          message: mapped.message,
        }
      }
    },
    [convexClient, verifyWorkspaceAuthMutation],
  )

  const createWorkspace = useCallback(
    async (syncCode: string, pin?: string): Promise<WorkspaceSignInResult> => {
      const cleanCode = syncCode.trim()
      const cleanPin = pin?.trim() ?? ""

      if (!cleanCode) {
        return { ok: false, errorKey: "errors:manager.invalidSyncCode" }
      }

      if (cleanPin && !PIN_PATTERN.test(cleanPin)) {
        return { ok: false, errorKey: "errors:manager.invalidWorkspacePin" }
      }

      try {
        const res = await createWorkspaceMutation({
          syncCode: cleanCode,
          ...(cleanPin ? { pin: cleanPin } : {}),
          origin: window.location.origin,
        })

        if ("ok" in res && !res.ok) {
          return {
            ok: false,
            errorKey: mapCreateErrorCode(res.errorCode),
            message: res.message,
          }
        }

        let normalizedCode = cleanCode

        if ("snapshot" in res && res.snapshot?.syncCode) {
          normalizedCode = res.snapshot.syncCode
        } else if ("normalizedCode" in res && res.normalizedCode) {
          const { normalizedCode: returnedCode } = res
          normalizedCode = returnedCode
        }

        writeSharedSyncCredentials({
          syncCode: normalizedCode,
          pin: cleanPin || undefined,
          cookieName: SYNC_COOKIE_NAME,
          cookieDomain: SYNC_COOKIE_DOMAIN,
          hostname: window.location.hostname,
          isHttps: window.location.protocol === "https:",
        })

        setSocketAuthenticated(false)
        setSocketAuthFailed(false)
        setActiveGameId(null)
        setCredentials(
          cleanPin
            ? { syncCode: normalizedCode, pin: cleanPin }
            : { syncCode: normalizedCode },
        )
        setAuthStatus("authenticated")

        return { ok: true }
      } catch (err: unknown) {
        const mapped = mapConvexErrorToKey(
          err,
          "errors:manager.failedToCreateWorkspace",
        )

        return {
          ok: false,
          errorKey: mapped.errorKey,
          message: mapped.message,
        }
      }
    },
    [createWorkspaceMutation],
  )

  const signOut = useCallback(() => {
    clearSharedSyncCredentials({
      cookieName: SYNC_COOKIE_NAME,
      cookieDomain: SYNC_COOKIE_DOMAIN,
      hostname: window.location.hostname,
      isHttps: window.location.protocol === "https:",
    })
    setCredentials(null)
    setAuthStatus("unauthenticated")
    setSocketAuthenticated(false)
    setSocketAuthFailed(false)
    setActiveGameId(null)
    socket.emit(EVENTS.MANAGER.LOGOUT)
    reset()
  }, [socket, reset])

  const getQuiz = useCallback(
    async (id: string): Promise<QuizzWithId> => {
      try {
        const detail = await convexClient.query(razzmatazzApi.getQuiz, {
          ...requireAuthArgs(),
          id,
        })

        if (!detail) {
          throw new Error("errors:quizz.notFound")
        }

        const questions = JSON.parse(detail.questionsJson) as Question[]

        return {
          id: detail.id,
          subject: detail.subject,
          questions,
        }
      } catch (err: unknown) {
        throw toMappedError(err, "errors:quizz.notFound")
      }
    },
    [convexClient, requireAuthArgs],
  )

  const saveQuiz = useCallback(
    async (data: {
      subject: string
      questions: Question[]
      folder?: string
    }): Promise<{ id: string }> => {
      const cleanQuestions = sanitizeQuestions(data.questions)
      const parsed = quizzValidator.safeParse({
        subject: data.subject,
        questions: cleanQuestions,
      })

      if (!parsed.success) {
        throw new Error(
          parsed.error.issues[0]?.message ?? "errors:quizz.failedToSave",
        )
      }

      const { questionCount, hasMismatch } = computeQuizMeta(
        parsed.data.questions,
      )

      try {
        return await createQuizMutation({
          ...requireAuthArgs(),
          subject: parsed.data.subject,
          questionsJson: JSON.stringify(parsed.data.questions),
          questionCount,
          hasMismatch,
          ...(data.folder ? { folder: data.folder } : {}),
        })
      } catch (err: unknown) {
        throw toMappedError(err, "errors:quizz.failedToSave")
      }
    },
    [createQuizMutation, requireAuthArgs],
  )

  const updateQuiz = useCallback(
    async (data: {
      id: string
      subject: string
      questions: Question[]
    }): Promise<{ id: string }> => {
      const cleanQuestions = sanitizeQuestions(data.questions)
      const parsed = quizzValidator.safeParse({
        subject: data.subject,
        questions: cleanQuestions,
      })

      if (!parsed.success) {
        throw new Error(
          parsed.error.issues[0]?.message ?? "errors:quizz.failedToUpdate",
        )
      }

      const { questionCount, hasMismatch } = computeQuizMeta(
        parsed.data.questions,
      )

      try {
        return await updateQuizMutation({
          ...requireAuthArgs(),
          id: data.id,
          subject: parsed.data.subject,
          questionsJson: JSON.stringify(parsed.data.questions),
          questionCount,
          hasMismatch,
        })
      } catch (err: unknown) {
        throw toMappedError(err, "errors:quizz.failedToUpdate")
      }
    },
    [updateQuizMutation, requireAuthArgs],
  )

  const moveQuizzes = useCallback(
    async (ids: string[], folder: string): Promise<void> => {
      try {
        await moveQuizzesMutation({ ...requireAuthArgs(), ids, folder })
      } catch (err: unknown) {
        throw toMappedError(err, "errors:quizz.failedToUpdate")
      }
    },
    [moveQuizzesMutation, requireAuthArgs],
  )

  const toggleFavorite = useCallback(
    async (ids: string[]): Promise<void> => {
      try {
        await toggleFavoriteMutation({ ...requireAuthArgs(), ids })
      } catch (err: unknown) {
        throw toMappedError(err, "errors:quizz.failedToUpdate")
      }
    },
    [toggleFavoriteMutation, requireAuthArgs],
  )

  const softDeleteQuizzes = useCallback(
    async (ids: string[]): Promise<void> => {
      try {
        await softDeleteQuizzesMutation({ ...requireAuthArgs(), ids })
      } catch (err: unknown) {
        throw toMappedError(err, "errors:quizz.failedToDelete")
      }
    },
    [softDeleteQuizzesMutation, requireAuthArgs],
  )

  const restoreQuizzes = useCallback(
    async (ids: string[]): Promise<void> => {
      try {
        await restoreQuizzesMutation({ ...requireAuthArgs(), ids })
      } catch (err: unknown) {
        throw toMappedError(err, "errors:quizz.failedToUpdate")
      }
    },
    [restoreQuizzesMutation, requireAuthArgs],
  )

  const permanentDeleteQuizzes = useCallback(
    async (ids: string[]): Promise<void> => {
      try {
        await permanentDeleteQuizzesMutation({ ...requireAuthArgs(), ids })
      } catch (err: unknown) {
        throw toMappedError(err, "errors:quizz.failedToDelete")
      }
    },
    [permanentDeleteQuizzesMutation, requireAuthArgs],
  )

  const duplicateQuiz = useCallback(
    async (id: string): Promise<void> => {
      try {
        await duplicateQuizMutation({ ...requireAuthArgs(), id })
      } catch (err: unknown) {
        throw toMappedError(err, "errors:quizz.failedToSave")
      }
    },
    [duplicateQuizMutation, requireAuthArgs],
  )

  const combineQuizzes = useCallback(
    async (data: {
      ids: string[]
      subject: string
      folder?: string
    }): Promise<void> => {
      try {
        await combineQuizzesMutation({
          ...requireAuthArgs(),
          ids: data.ids,
          subject: data.subject,
          ...(data.folder ? { folder: data.folder } : {}),
        })
      } catch (err: unknown) {
        throw toMappedError(err, "errors:quizz.failedToSave")
      }
    },
    [combineQuizzesMutation, requireAuthArgs],
  )

  const createFolder = useCallback(
    async (name: string): Promise<void> => {
      try {
        await createFolderMutation({ ...requireAuthArgs(), name })
      } catch (err: unknown) {
        throw toMappedError(err, "errors:invalidRequest")
      }
    },
    [createFolderMutation, requireAuthArgs],
  )

  const renameFolder = useCallback(
    async (oldName: string, newName: string): Promise<void> => {
      try {
        await renameFolderMutation({ ...requireAuthArgs(), oldName, newName })
      } catch (err: unknown) {
        throw toMappedError(err, "errors:invalidRequest")
      }
    },
    [renameFolderMutation, requireAuthArgs],
  )

  const deleteFolder = useCallback(
    async (name: string): Promise<void> => {
      try {
        await deleteFolderMutation({ ...requireAuthArgs(), name })
      } catch (err: unknown) {
        throw toMappedError(err, "errors:invalidRequest")
      }
    },
    [deleteFolderMutation, requireAuthArgs],
  )

  const getResult = useCallback(
    async (id: string): Promise<GameResult> => {
      try {
        const res = await convexClient.query(razzmatazzApi.getResult, {
          ...requireAuthArgs(),
          id,
        })

        if (!res) {
          throw new Error("errors:game.notFound")
        }

        return JSON.parse(res.resultJson) as GameResult
      } catch (err: unknown) {
        throw toMappedError(err, "errors:game.notFound")
      }
    },
    [convexClient, requireAuthArgs],
  )

  const deleteResult = useCallback(
    async (id: string): Promise<void> => {
      try {
        await deleteResultMutation({ ...requireAuthArgs(), id })
      } catch (err: unknown) {
        throw toMappedError(err, "errors:invalidRequest")
      }
    },
    [deleteResultMutation, requireAuthArgs],
  )

  const updateSettings = useCallback(
    async (patch: ManagerSettingsPatch): Promise<void> => {
      if (!authArgs) {
        return
      }

      const safePatch = pickAllowedSettingsPatch(patch)

      if (Object.keys(safePatch).length === 0) {
        return
      }

      try {
        await updateSettingsMutation({ ...authArgs, ...safePatch })
      } catch (err: unknown) {
        throw toMappedError(err, "errors:invalidRequest")
      }
    },
    [authArgs, updateSettingsMutation],
  )

  const value = useMemo<ManagerApiContextValue>(
    () => ({
      mode: "convex",
      authStatus,
      workspaceCode: credentials?.syncCode ?? null,
      config,
      settings: dashboard?.settings ?? null,
      socketAuthenticated: isConnected && socketAuthenticated,
      socketAuthFailed: isConnected && socketAuthFailed && !socketAuthenticated,
      signInWithPassword,
      signInWithWorkspace,
      createWorkspace,
      signOut,
      getQuiz,
      saveQuiz,
      updateQuiz,
      moveQuizzes,
      toggleFavorite,
      softDeleteQuizzes,
      restoreQuizzes,
      permanentDeleteQuizzes,
      duplicateQuiz,
      combineQuizzes,
      createFolder,
      renameFolder,
      deleteFolder,
      getResult,
      deleteResult,
      updateSettings,
    }),
    [
      authStatus,
      credentials,
      config,
      dashboard,
      isConnected,
      socketAuthenticated,
      socketAuthFailed,
      signInWithPassword,
      signInWithWorkspace,
      createWorkspace,
      signOut,
      getQuiz,
      saveQuiz,
      updateQuiz,
      moveQuizzes,
      toggleFavorite,
      softDeleteQuizzes,
      restoreQuizzes,
      permanentDeleteQuizzes,
      duplicateQuiz,
      combineQuizzes,
      createFolder,
      renameFolder,
      deleteFolder,
      getResult,
      deleteResult,
      updateSettings,
    ],
  )

  return (
    <ManagerApiContext.Provider value={value}>
      {children}
    </ManagerApiContext.Provider>
  )
}

interface AuthBoundaryState {
  authErrorCode: WorkspaceAuthErrorCode | null
  nonAuthError: Error | null
  resetKey: number
}

class ConvexAuthErrorBoundary extends Component<
  { children: ReactNode },
  AuthBoundaryState
> {
  state: AuthBoundaryState = {
    authErrorCode: null,
    nonAuthError: null,
    resetKey: 0,
  }

  static getDerivedStateFromError(error: unknown): Partial<AuthBoundaryState> {
    const authErrorCode = extractConvexAuthErrorCode(error)

    if (authErrorCode) {
      return { authErrorCode, nonAuthError: null }
    }

    return {
      authErrorCode: null,
      nonAuthError: error instanceof Error ? error : new Error(String(error)),
    }
  }

  componentDidCatch(error: unknown, _info: ErrorInfo) {
    const authErrorCode = extractConvexAuthErrorCode(error)

    if (!authErrorCode) {
      return
    }

    clearSharedSyncCredentials({
      cookieName: SYNC_COOKIE_NAME,
      cookieDomain: SYNC_COOKIE_DOMAIN,
      hostname: window.location.hostname,
      isHttps: window.location.protocol === "https:",
    })
    useManagerStore.getState().reset()
    socketClient.emit(EVENTS.MANAGER.LOGOUT)
    toast.error(i18n.t(mapAuthErrorCode(authErrorCode)))

    this.setState((prev) => ({
      authErrorCode: null,
      nonAuthError: null,
      resetKey: prev.resetKey + 1,
    }))
  }

  render() {
    if (this.state.nonAuthError) {
      throw this.state.nonAuthError
    }

    if (this.state.authErrorCode) {
      return null
    }

    return (
      <ConvexManagerInnerProvider key={this.state.resetKey}>
        {this.props.children}
      </ConvexManagerInnerProvider>
    )
  }
}

const ConvexManagerProvider = ({ children }: { children: ReactNode }) => {
  const client = useMemo(() => getConvexClient(), [])

  return (
    <ConvexProvider client={client}>
      <ConvexAuthErrorBoundary>{children}</ConvexAuthErrorBoundary>
    </ConvexProvider>
  )
}

export const ManagerApiProvider = ({ children }: { children: ReactNode }) => {
  if (IS_CONVEX_MODE) {
    return <ConvexManagerProvider>{children}</ConvexManagerProvider>
  }

  return <LocalSocketManagerProvider>{children}</LocalSocketManagerProvider>
}

export const useManagerApi = (): ManagerApiContextValue => {
  const context = useContext(ManagerApiContext)

  if (!context) {
    throw new Error("useManagerApi must be used within a ManagerApiProvider")
  }

  return context
}

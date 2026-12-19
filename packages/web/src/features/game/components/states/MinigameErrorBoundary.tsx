import { AlertTriangle, RotateCcw, SkipForward } from "lucide-react"
import { Component, type ErrorInfo, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

export interface MinigameErrorBoundaryProps {
  children: ReactNode
  minigameName?: string
  onSkip?: () => void
  resetKey?: string | number
}

interface InnerProps {
  children: ReactNode
  minigameName?: string
  onSkip?: () => void
  titleText: string
  retryText: string
  skipText: string
}

interface State {
  hasError: boolean
  message: string
}

class ErrorBoundaryInner extends Component<InnerProps, State> {
  override state: State = {
    hasError: false,
    message: "",
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || "Unexpected mini-game error",
    }
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(
      `[MinigameErrorBoundary] ${this.props.minigameName ?? "mini-game"} crashed:`,
      error,
      info.componentStack,
    )
  }

  handleRetry = () => {
    this.setState({ hasError: false, message: "" })
  }

  override render() {
    const { hasError, message } = this.state
    const { children, minigameName, onSkip, titleText, retryText, skipText } =
      this.props

    if (!hasError) {
      return children
    }

    return (
      <div className="mx-auto flex w-full max-w-lg flex-col items-center gap-4 rounded-2xl border border-rose-400/30 bg-slate-900/90 p-6 text-center text-white shadow-2xl backdrop-blur-md">
        <div className="flex size-14 items-center justify-center rounded-full bg-rose-500/20 text-rose-300">
          <AlertTriangle className="size-8" />
        </div>

        <div className="space-y-1">
          <h3 className="text-xl font-black">{titleText}</h3>
          {minigameName && (
            <p className="text-sm font-semibold text-white/70">
              {minigameName}
            </p>
          )}
          <p className="max-w-md rounded-lg bg-black/40 px-3 py-2 font-mono text-xs text-rose-200">
            {message}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={this.handleRetry}
            className="flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-4 py-2 text-sm font-bold text-white transition-all hover:bg-white/20 active:scale-95"
          >
            <RotateCcw className="size-4" />
            {retryText}
          </button>

          {onSkip && (
            <button
              type="button"
              onClick={onSkip}
              className="flex cursor-pointer items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-sm font-bold text-slate-950 shadow-lg transition-all hover:bg-amber-400 active:scale-95"
            >
              <SkipForward className="size-4" />
              {skipText}
            </button>
          )}
        </div>
      </div>
    )
  }
}

const MinigameErrorBoundary = ({
  children,
  minigameName,
  onSkip,
  resetKey,
}: MinigameErrorBoundaryProps) => {
  const { t } = useTranslation()

  return (
    <ErrorBoundaryInner
      key={resetKey}
      minigameName={minigameName}
      onSkip={onSkip}
      titleText={t(
        "game:minigameErrorTitle",
        "Mini-game encountered an error",
      )}
      retryText={t("game:minigameRetry", "Retry")}
      skipText={t("game:minigameSkip", "Skip Mini-Game")}
    >
      {children}
    </ErrorBoundaryInner>
  )
}

export default MinigameErrorBoundary

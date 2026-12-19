import { AlertTriangle, RotateCcw } from "lucide-react"
import { Component, type ErrorInfo, type ReactNode } from "react"

interface Props {
  children: ReactNode
  viewLabel: string
  errorTitle: string
  retryLabel: string
}

interface State {
  hasError: boolean
  errorMessage: string
  errorStack: string
}

export class SandboxErrorBoundary extends Component<Props, State> {
  state: State = {
    hasError: false,
    errorMessage: "",
    errorStack: "",
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      errorMessage: error.message || String(error),
      errorStack: error.stack ?? "",
    }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`[Sandbox:${this.props.viewLabel}]`, error, info)
  }

  handleRetry = () => {
    this.setState({ hasError: false, errorMessage: "", errorStack: "" })
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children
    }

    return (
      <div className="flex w-full flex-col items-center justify-center gap-3 rounded-2xl border border-rose-500/40 bg-rose-950/50 p-6 text-center text-rose-100">
        <div className="flex size-11 items-center justify-center rounded-full bg-rose-500/20 text-rose-300">
          <AlertTriangle className="size-6" />
        </div>
        <div className="space-y-1">
          <h4 className="text-base font-bold">{this.props.errorTitle}</h4>
          <p className="text-xs text-rose-200/80">{this.props.viewLabel}</p>
        </div>
        <pre className="max-h-40 w-full overflow-auto rounded-xl border border-rose-400/20 bg-black/40 p-3 text-left font-mono text-xs whitespace-pre-wrap text-rose-200">
          {this.state.errorMessage}
          {this.state.errorStack ? `\n\n${this.state.errorStack}` : ""}
        </pre>
        <button
          type="button"
          onClick={this.handleRetry}
          className="inline-flex items-center gap-2 rounded-xl bg-rose-500 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-rose-400"
        >
          <RotateCcw className="size-3.5" />
          {this.props.retryLabel}
        </button>
      </div>
    )
  }
}

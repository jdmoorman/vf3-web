import { Component, type ErrorInfo, type ReactNode } from 'react'

interface Props {
  children: ReactNode
}

interface State {
  error: Error | null
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('VF3 Explorer render error:', error, info)
  }

  render() {
    if (this.state.error) {
      return (
        <div className="flex h-screen w-screen items-center justify-center bg-slate-50 p-6">
          <div className="max-w-xl space-y-2 rounded-lg border border-rose-200 bg-white p-5 shadow-xs">
            <h1 className="text-sm font-semibold text-rose-700">VF3 Explorer failed to render</h1>
            <pre className="overflow-auto rounded bg-slate-50 p-3 font-mono text-xs text-slate-700 whitespace-pre-wrap">
              {this.state.error.stack || this.state.error.message}
            </pre>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

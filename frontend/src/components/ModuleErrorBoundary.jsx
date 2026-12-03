import { Component } from 'react'
import { AlertTriangle } from 'lucide-react'

/**
 * Catches a crash inside the module content area (render errors, and a lazy
 * module chunk that fails to load) so the sidebar stays usable and the user
 * sees what happened instead of a white screen. App keys it by the open
 * screen, so moving to another screen starts fresh.
 */
export default class ModuleErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error, info) {
    console.error('Screen crashed', error, info?.componentStack)
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children
    const message = error?.message || String(error)
    return (
      <div role="alert" className="flex flex-1 items-center justify-center bg-page p-6">
        <div className="w-full max-w-lg rounded-xl border border-red-200 bg-white p-6 shadow-sm">
          <div className="mb-2 flex items-center gap-2 text-red-700">
            <AlertTriangle size={20} aria-hidden="true" />
            <h2 className="text-base font-semibold">{this.props.title ? `${this.props.title} could not be shown` : 'This screen could not be shown'}</h2>
          </div>
          <p className="text-sm text-slate-700">Something went wrong while showing this screen. Your other screens still work — use the menu on the left, or try again.</p>
          <p className="mt-3 break-words rounded bg-slate-50 px-3 py-2 font-mono text-xs text-slate-600">{message}</p>
          <div className="mt-4 flex gap-2">
            <button type="button" onClick={() => this.setState({ error: null })} className="rounded-md bg-[#1E4C8A] px-3 py-1.5 text-sm font-medium text-white hover:bg-[#0F2A52]">
              Try again
            </button>
            <button type="button" onClick={() => window.location.reload()} className="rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50">
              Reload page
            </button>
          </div>
        </div>
      </div>
    )
  }
}

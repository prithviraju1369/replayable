import { Component, type ReactNode } from 'react';
import { BrandMark } from '../ui/Brand';

// A render error used to blank the whole app. This keeps the page usable: the message,
// a reload, and a way back to Projects.
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { console.error('Unhandled render error', error); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="min-h-screen flex items-center justify-center qa-auth-bg px-4 py-10">
        <div className="max-w-md w-full bg-card border border-line rounded-lg p-6 text-center space-y-3">
          <BrandMark size={32} className="mx-auto" />
          <h1 className="text-lg font-semibold text-ink">Something went wrong</h1>
          <p className="text-sm text-muted">The page hit an error it could not recover from. Reloading usually fixes it; if it keeps happening, send the message below to the person who runs this server.</p>
          <pre className="text-left text-xs bg-raised border border-line rounded p-2 overflow-auto max-h-32 text-muted">{this.state.error.message}</pre>
          <div className="flex justify-center gap-2">
            <button onClick={() => window.location.reload()} className="h-9 px-3.5 text-sm font-medium rounded-md bg-brand-600 text-white hover:bg-brand-hover">Reload</button>
            <a href="/" className="h-9 px-3.5 inline-flex items-center text-sm font-medium rounded-md border border-line-strong text-ink hover:bg-raised">Go to Home</a>
          </div>
        </div>
      </div>
    );
  }
}

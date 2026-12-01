import { Component, type ReactNode } from 'react';

export class ErrorBoundary extends Component<
  { children: ReactNode; label: string },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;

    return (
      <section role="alert" className="rounded-lg bg-[#0B1220] p-6 text-slate-100">
        <p>{this.props.label} could not load.</p>
        <button
          type="button"
          className="mt-3 rounded border border-slate-400 px-3 py-2"
          onClick={() => window.location.reload()}
        >
          Reload page
        </button>
      </section>
    );
  }
}

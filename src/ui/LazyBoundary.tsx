import { Component, Suspense, type ReactNode } from 'react';

/**
 * Loads a lazily imported part (a chart) with a placeholder, and if its code can't be fetched
 * (offline before it was cached, or removed by a newer deploy) shows a message in its place
 * instead of taking the whole app down.
 */
export function LazyBoundary({ children }: { children: ReactNode }) {
  return (
    <LoadErrorBoundary>
      <Suspense fallback={<div className="chart" />}>{children}</Suspense>
    </LoadErrorBoundary>
  );
}

class LoadErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="chart chart-error" role="alert">
        <p className="muted">Couldn't load the chart. Check your connection, then reload.</p>
        <button onClick={() => location.reload()}>Reload</button>
      </div>
    );
  }
}

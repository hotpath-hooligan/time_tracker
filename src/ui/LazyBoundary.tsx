import { Component, Suspense, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
  /** What is loading, for the error message. */
  what?: string;
  /** Class of the placeholder, so it takes about the room the part will. */
  className?: string;
}

/**
 * Loads a lazily imported part (a chart, the editor) with a placeholder, and if its code can't be fetched
 * (offline before it was cached, or removed by a newer deploy) shows a message in its place
 * instead of taking the whole app down.
 */
export function LazyBoundary({ children, what = 'the chart', className = 'chart' }: Props) {
  return (
    <LoadErrorBoundary what={what}>
      <Suspense fallback={<div className={className} />}>{children}</Suspense>
    </LoadErrorBoundary>
  );
}

class LoadErrorBoundary extends Component<{ children: ReactNode; what: string }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="chart chart-error" role="alert">
        <p className="muted">Couldn't load {this.props.what}. Check your connection, then reload.</p>
        <button onClick={() => location.reload()}>Reload</button>
      </div>
    );
  }
}

/**
 * Loads the charts code (the largest part of the app) in the background once the app is idle,
 * so the first visit to Statistics doesn't pause to fetch and parse it. Same imports as the
 * lazy() calls, so the browser reuses the loaded modules.
 */
export function preloadCharts(): () => void {
  const load = () => {
    void import('./DailyChart').catch(() => {});
    void import('./LabelChart').catch(() => {});
  };
  if ('requestIdleCallback' in window) {
    const id = requestIdleCallback(load, { timeout: 5000 });
    return () => cancelIdleCallback(id);
  }
  // Safari has no requestIdleCallback.
  const id = setTimeout(load, 2000);
  return () => clearTimeout(id);
}

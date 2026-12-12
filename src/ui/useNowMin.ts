import { useEffect, useState } from 'react';

const currentMin = () => {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
};

/**
 * Minutes since local midnight, refreshed every 30 s and when the app returns to the
 * foreground. Pass `enabled = false` to stop the refresh when the value isn't needed.
 */
export function useNowMin(enabled = true): number {
  const [now, setNow] = useState(currentMin);
  useEffect(() => {
    if (!enabled) return;
    const refresh = () => setNow(currentMin());
    refresh();
    const id = setInterval(refresh, 30_000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [enabled]);
  return now;
}

/** The current time (epoch ms), refreshed every 30 s and when the app returns to the foreground. */
export function useNow(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const refresh = () => setNow(Date.now());
    const id = setInterval(refresh, 30_000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);
  return now;
}

import { useCallback, useEffect, useRef } from 'react';

/**
 * Saves a value a moment after it stops changing, and right away when the field is left (call
 * `flush`), the screen closes, or the app goes to the background, where it may be ended without
 * warning. `save` must handle its own errors.
 */
export function useAutosave<T>(save: (value: T) => Promise<void>, delayMs = 600) {
  const pending = useRef<{ value: T } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latestSave = useRef(save);
  useEffect(() => {
    latestSave.current = save;
  });

  const flush = useCallback(() => {
    clearTimeout(timer.current);
    const p = pending.current;
    pending.current = null;
    if (p) void latestSave.current(p.value);
  }, []);

  const change = useCallback(
    (value: T) => {
      pending.current = { value };
      clearTimeout(timer.current);
      timer.current = setTimeout(flush, delayMs);
    },
    [flush, delayMs],
  );

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', flush);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [flush]);

  const isPending = useCallback(() => pending.current !== null, []);
  return { change, flush, isPending };
}

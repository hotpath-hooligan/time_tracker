import { useEffect, useState } from 'react';
import { isNative } from '../platform';

/**
 * Registers the service worker on the web only. Capacitor serves files from the app bundle,
 * and a service worker there would cache stale builds after an app update.
 * Returns a function to apply a waiting update, or null if none is waiting.
 */
export function usePwaUpdate(): (() => void) | null {
  const [apply, setApply] = useState<(() => void) | null>(null);

  useEffect(() => {
    if (isNative || !('serviceWorker' in navigator)) return;
    void import('virtual:pwa-register').then(({ registerSW }) => {
      const update = registerSW({
        onNeedRefresh: () => setApply(() => () => void update(true)),
      });
    });
    // NFR-7: ask the browser not to clear IndexedDB under storage pressure.
    void navigator.storage?.persist?.();
  }, []);

  return apply;
}

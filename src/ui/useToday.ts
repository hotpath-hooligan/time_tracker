import { useEffect, useState } from 'react';
import { toISODate } from '../domain/time';
import type { ISODate } from '../domain/types';

/** Today's local date. Updates at midnight and when the app returns to the foreground. */
export function useToday(): ISODate {
  const [today, setToday] = useState(() => toISODate(new Date()));

  useEffect(() => {
    const refresh = () => setToday(toISODate(new Date()));
    // Check every minute rather than one long timeout, which can drift or be frozen in the background.
    const id = setInterval(refresh, 60_000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);

  return today;
}

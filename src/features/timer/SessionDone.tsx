import { useEffect, useState } from 'react';

/** When the last session marked here ended (epoch ms), so coming back to the timer doesn't mark it again. */
let marked: number | null = null;

/**
 * FR-5.14: marks a finished focus session on the dial: the ring closes, pulses and fades. Plays the
 * first time the break after it is seen, as the phone is usually locked when the focus ends.
 * Give it `endedAt` as its key too.
 */
export function SessionDone({ endedAt, r }: { endedAt: number; r: number }) {
  const [show] = useState(() => endedAt !== marked);
  useEffect(() => {
    marked = endedAt;
  }, [endedAt]);
  if (!show) return null;
  return (
    <svg className="dial-done" viewBox="0 0 100 100" aria-hidden>
      <circle className="dial-done-wave" cx="50" cy="50" r={r} />
      <circle className="dial-done-ring" cx="50" cy="50" r={r} />
    </svg>
  );
}

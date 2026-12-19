import type { CSSProperties } from 'react';

interface Props {
  color?: string;
  onEnd: () => void;
}

/**
 * FR-8.7: a goal or checklist was just completed: a ring closes around a tick in the middle of the
 * screen, pulses and fades. Show it only when the user completes one here, not for one that already was.
 */
export function FinishMark({ color, onEnd }: Props) {
  return (
    // The whole mark's fade is the last animation to end. Those inside it bubble up here too.
    <div
      className="finish"
      style={{ '--c': color } as CSSProperties}
      aria-hidden
      onAnimationEnd={(e) => e.target === e.currentTarget && onEnd()}
    >
      <svg viewBox="0 0 100 100">
        <circle className="finish-wave" cx="50" cy="50" r="40" />
        <circle className="finish-back" cx="50" cy="50" r="40" />
        <circle className="finish-ring" cx="50" cy="50" r="40" pathLength="1" />
        <path className="finish-tick" d="m33 51.5 12 12 23-26" pathLength="1" />
      </svg>
    </div>
  );
}

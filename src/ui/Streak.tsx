import { FlameIcon } from './icons';

/** FR-9.12: "12 days", for a label's streak. Nothing until there are two: one day isn't a streak. */
export function Streak({ days = 0 }: { days?: number }) {
  if (days < 2) return null;
  return (
    <span className="mark">
      <FlameIcon />
      {days} days
      <span className="sr-only"> in a row</span>
    </span>
  );
}

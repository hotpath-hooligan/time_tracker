import { useState, type CSSProperties } from 'react';
import { useAutosave } from '../../ui/useAutosave';

interface Props {
  /** For screen readers, such as "lunch done". */
  name: string;
  /** From 0; past 100 when more was done than planned. */
  pct: number;
  /** Returns what it then is, which is more than asked if the timer recorded more. */
  onSave: (pct: number) => Promise<number | undefined>;
}

/** FR-2.8: how much of a task was done. Moves freely, and saves on letting go. */
export function DoneSlider({ name, pct, onSave }: Props) {
  const [value, setValue] = useState(pct);
  // A change from elsewhere (the tick, the timer, another device) shows up here.
  const [seen, setSeen] = useState(pct);
  if (pct !== seen) {
    setSeen(pct);
    setValue(pct);
  }
  const autosave = useAutosave(async (next: number) => {
    const saved = await onSave(next);
    if (saved !== undefined) setValue(saved);
  });

  return (
    <>
      <input
        type="range"
        className="done-slider"
        min={0}
        max={100}
        step={5}
        aria-label={name}
        aria-valuetext={`${value}%`}
        style={{ '--pct': `${value}%` } as CSSProperties}
        value={value}
        onChange={(e) => {
          setValue(e.target.valueAsNumber);
          autosave.change(e.target.valueAsNumber);
        }}
        onPointerUp={autosave.flush}
        onKeyUp={autosave.flush}
        onBlur={autosave.flush}
      />
      <span className="done-pct" aria-hidden>
        {value}%
      </span>
    </>
  );
}

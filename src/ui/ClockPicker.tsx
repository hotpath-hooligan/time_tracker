import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Modal } from './Modal';

const pad = (n: number) => String(n).padStart(2, '0');

// The dial, in the SVG's own units.
const SIZE = 280;
const C = SIZE / 2;
const OUTER = 110; // ring of 1–12, and of the minutes
const INNER = 74; // ring of 13–23 and 00
const KNOB = 19; // the circle on the chosen number

const OUTER_HOURS = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const INNER_HOURS = [0, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23];
const MINUTE_MARKS = Array.from({ length: 12 }, (_, i) => i * 5);

/** A point on the dial, `angle` degrees clockwise from 12 o'clock. */
function point(angle: number, r: number) {
  const rad = (angle * Math.PI) / 180;
  return { x: C + r * Math.sin(rad), y: C - r * Math.cos(rad) };
}

const isInner = (h: number) => h === 0 || h > 12;

type Mode = 'hours' | 'minutes';

interface SheetProps {
  title: string;
  /** "HH:mm" */
  value: string;
  onPick: (value: string) => void;
  onClose: () => void;
}

/** A clock face in a sheet: the hour first, then the minutes. */
export function ClockSheet({ title, value, onPick, onClose }: SheetProps) {
  const [h0, m0] = value.split(':').map(Number);
  const [hours, setHours] = useState(h0);
  const [minutes, setMinutes] = useState(m0);
  const [mode, setMode] = useState<Mode>('hours');
  const dialRef = useRef<SVGSVGElement>(null);
  const dragging = useRef(false);

  const done = () => onPick(`${pad(hours)}:${pad(minutes)}`);

  // The number under the finger: its angle picks the number, its distance from the center the ring.
  const pickAt = (e: PointerEvent) => {
    const rect = dialRef.current!.getBoundingClientRect();
    const scale = SIZE / rect.width;
    const dx = (e.clientX - rect.left) * scale - C;
    const dy = (e.clientY - rect.top) * scale - C;
    const angle = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
    if (mode === 'minutes') return setMinutes(Math.round(angle / 6) % 60);
    const i = Math.round(angle / 30) % 12;
    const inner = Math.hypot(dx, dy) < (OUTER + INNER) / 2;
    setHours(inner ? INNER_HOURS[i] : OUTER_HOURS[i]);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const max = mode === 'hours' ? 24 : 60;
    const step = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 5, PageDown: -5 }[e.key];
    if (step !== undefined) {
      e.preventDefault();
      const set = mode === 'hours' ? setHours : setMinutes;
      set((v) => (v + step + max) % max);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (mode === 'hours') setMode('minutes');
      else done();
    }
  };

  const chosen =
    mode === 'hours' ? point((hours % 12) * 30, isInner(hours) ? INNER : OUTER) : point(minutes * 6, OUTER);

  const numbers =
    mode === 'hours'
      ? [
          ...OUTER_HOURS.map((n, i) => ({ n, text: String(n), at: point(i * 30, OUTER), inner: false })),
          ...INNER_HOURS.map((n, i) => ({ n, text: pad(n), at: point(i * 30, INNER), inner: true })),
        ]
      : MINUTE_MARKS.map((n) => ({ n, text: pad(n), at: point(n * 6, OUTER), inner: false }));
  const current = mode === 'hours' ? hours : minutes;
  const onMark = numbers.find((x) => x.n === current);

  return (
    <Modal title={title} hideTitle onClose={onClose} className="picker-sheet">
      <p className="clock-caption">{title}</p>
      <div className="clock-time">
        <button type="button" className={mode === 'hours' ? 'on' : undefined} onClick={() => setMode('hours')} aria-label={`Hours, ${pad(hours)}`}>
          {pad(hours)}
        </button>
        <span aria-hidden>:</span>
        <button
          type="button"
          className={mode === 'minutes' ? 'on' : undefined}
          onClick={() => setMode('minutes')}
          aria-label={`Minutes, ${pad(minutes)}`}
        >
          {pad(minutes)}
        </button>
      </div>

      <svg
        ref={dialRef}
        className="clock-dial"
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        role="slider"
        tabIndex={0}
        aria-label={mode === 'hours' ? 'Hours' : 'Minutes'}
        aria-valuemin={0}
        aria-valuemax={mode === 'hours' ? 23 : 59}
        aria-valuenow={current}
        aria-valuetext={pad(current)}
        onKeyDown={onKeyDown}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          dragging.current = true;
          pickAt(e);
        }}
        onPointerMove={(e) => dragging.current && pickAt(e)}
        onPointerUp={() => {
          if (!dragging.current) return;
          dragging.current = false;
          // Like a phone's clock: once the hour is set, the minutes are next.
          if (mode === 'hours') setMode('minutes');
        }}
        onPointerCancel={() => (dragging.current = false)}
      >
        <circle className="clock-face" cx={C} cy={C} r={C} />
        {numbers.map(({ n, text, at, inner }) => (
          <text key={`${inner}${n}`} className={inner ? 'clock-num inner' : 'clock-num'} x={at.x} y={at.y} aria-hidden>
            {text}
          </text>
        ))}
        {/* The hand and knob go over the numbers, then the chosen number over the knob. */}
        <line className="clock-hand" x1={C} y1={C} x2={chosen.x} y2={chosen.y} />
        <circle className="clock-pin" cx={C} cy={C} r={3.5} />
        <circle className="clock-knob" cx={chosen.x} cy={chosen.y} r={KNOB} />
        {onMark ? (
          <text className={onMark.inner ? 'clock-num inner on' : 'clock-num on'} x={onMark.at.x} y={onMark.at.y} aria-hidden>
            {onMark.text}
          </text>
        ) : (
          // A minute between the marks: a dot in the knob.
          <circle className="clock-dot" cx={chosen.x} cy={chosen.y} r={3} />
        )}
      </svg>

      <div className="actions">
        <span className="spacer" />
        <button type="button" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="primary" onClick={done}>
          OK
        </button>
      </div>
    </Modal>
  );
}

interface FieldProps {
  label: string;
  /** "HH:mm" */
  value: string;
  onChange: (value: string) => void;
}

/** A form field that shows a time and opens the clock. */
export function TimeField({ label, value, onChange }: FieldProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <label>
        {label}
        <button type="button" className="field-button" onClick={() => setOpen(true)}>
          {value}
        </button>
      </label>
      {open && (
        <ClockSheet
          title={label}
          value={value}
          onPick={(time) => {
            setOpen(false);
            onChange(time);
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

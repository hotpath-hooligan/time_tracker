import type { CSSProperties, ReactNode } from 'react';
import { formatHHmm } from '../domain/time';
import type { Label } from '../domain/types';
import { useLongPress } from './useLongPress';

interface Props {
  startMin: number;
  endMin: number;
  label: Label | undefined;
  onClick?: () => void;
  /** Hold (or right-click) the row, e.g. to edit the task. */
  onLongPress?: () => void;
  highlight?: boolean;
  /** Greyed out, e.g. a label whose time isn't tracked (FR-2.6). */
  dimmed?: boolean;
  children?: ReactNode; // extra content, e.g. a progress bar
}

export function TaskRow({ startMin, endMin, label, onClick, onLongPress, highlight, dimmed, children }: Props) {
  const longPress = useLongPress(onLongPress);
  const content = (
    <>
      <span className="swatch" style={{ background: label?.color ?? '#9ca3af' }} aria-hidden />
      <span className="task-main">
        <span className="task-label">
          {label?.name ?? 'Unknown label'}
          {highlight && <span className="badge">Now</span>}
        </span>
        <span className="task-time">
          {formatHHmm(startMin)}–{formatHHmm(endMin)}
        </span>
        {children}
      </span>
    </>
  );

  return (
    <li
      className={['task-row', highlight && 'now', dimmed && 'dimmed'].filter(Boolean).join(' ')}
      style={{ '--c': label?.color ?? '#9ca3af' } as CSSProperties}
    >
      {onClick || onLongPress ? (
        <button type="button" className="task-button" onClick={onClick} {...longPress}>
          {content}
        </button>
      ) : (
        <div className="task-button">{content}</div>
      )}
    </li>
  );
}

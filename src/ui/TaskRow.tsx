import type { ReactNode } from 'react';
import { formatHHmm } from '../domain/time';
import type { Label } from '../domain/types';

interface Props {
  startMin: number;
  endMin: number;
  label: Label | undefined;
  onClick?: () => void;
  highlight?: boolean;
  children?: ReactNode; // extra content, e.g. a progress bar
}

export function TaskRow({ startMin, endMin, label, onClick, highlight, children }: Props) {
  const content = (
    <>
      <span className="swatch" style={{ background: label?.color ?? '#9ca3af' }} aria-hidden />
      <span className="task-main">
        <span className="task-label">{label?.name ?? 'Unknown label'}</span>
        <span className="task-time">
          {formatHHmm(startMin)}–{formatHHmm(endMin)}
        </span>
        {children}
      </span>
    </>
  );

  return (
    <li className={highlight ? 'task-row now' : 'task-row'}>
      {onClick ? (
        <button type="button" className="task-button" onClick={onClick}>
          {content}
        </button>
      ) : (
        <div className="task-button">{content}</div>
      )}
    </li>
  );
}

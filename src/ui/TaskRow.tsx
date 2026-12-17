import type { CSSProperties, ReactNode } from 'react';
import { formatDuration, formatHHmm } from '../domain/time';
import { timeline } from '../domain/timeline';
import type { Label } from '../domain/types';
import { useLongPress } from './useLongPress';

const NO_LABEL_COLOR = '#9ca3af';

interface Props {
  startMin: number;
  endMin: number;
  label: Label | undefined;
  onClick?: () => void;
  /** Hold (or right-click) the row, e.g. to edit the task. */
  onLongPress?: () => void;
  highlight?: boolean;
  /** Greyed out, e.g. a task whose time isn't tracked (FR-2.6). */
  dimmed?: boolean;
  /** The line under the label: the task's length, or progress such as "41m of 45m". */
  meta: ReactNode;
  /** After the meta text on its line, e.g. a progress bar. */
  children?: ReactNode;
  /** A button of its own at the end of the row, e.g. to start focus. */
  action?: ReactNode;
}

/** One time block on a timeline: its times in a column on the left, then a card. */
export function TaskRow({ startMin, endMin, label, onClick, onLongPress, highlight, dimmed, meta, children, action }: Props) {
  const longPress = useLongPress(onLongPress);
  const content = (
    <>
      <span className="block-head">
        <span className="block-label">{label?.name ?? 'Unknown label'}</span>
        {highlight && <span className="badge">Now</span>}
      </span>
      <span className="block-sub">
        <span className="sr-only">
          {formatHHmm(startMin)}–{formatHHmm(endMin)},{' '}
        </span>
        <span>{meta}</span>
        {children}
      </span>
    </>
  );

  return (
    <li
      className={['block-row', highlight && 'now', dimmed && 'dimmed'].filter(Boolean).join(' ')}
      style={{ '--c': label?.color ?? NO_LABEL_COLOR } as CSSProperties}
    >
      <span className="block-time" aria-hidden>
        {formatHHmm(startMin)}
        <span>{formatHHmm(endMin)}</span>
      </span>
      <div className="block-card">
        {onClick || onLongPress ? (
          <button type="button" className="block-button" onClick={onClick} {...longPress}>
            {content}
          </button>
        ) : (
          <div className="block-button">{content}</div>
        )}
        {action}
      </div>
    </li>
  );
}

/**
 * Time blocks in time order, with the free time between them and, given `nowMin`, a line at the
 * current time. `renderBlock` draws each block, usually as a keyed TaskRow.
 */
export function Timeline<T extends { startMin: number; endMin: number }>({
  blocks,
  nowMin,
  renderBlock,
}: {
  blocks: T[];
  nowMin?: number;
  renderBlock: (block: T) => ReactNode;
}) {
  return (
    <ul className="timeline">
      {timeline(blocks, nowMin).map((item) => {
        if (item.kind === 'block') return renderBlock(item.block);
        if (item.kind === 'gap') {
          return (
            <li key={`gap-${item.endMin}`} className="gap-row">
              <span className="block-time" aria-hidden />
              <span className="gap-text">{formatDuration(item.endMin - item.startMin)} free</span>
            </li>
          );
        }
        return (
          <li key="now" className="now-row">
            <span className="block-time">
              <span className="sr-only">Now, </span>
              {formatHHmm(item.min)}
            </span>
            <span className="now-line" aria-hidden />
          </li>
        );
      })}
    </ul>
  );
}

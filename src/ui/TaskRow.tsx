import { Fragment, type CSSProperties, type ReactNode } from 'react';
import { formatDuration, formatHHmm, type TimeRange } from '../domain/time';
import { taskName } from '../domain/taskNames';
import { timeline, type Gap } from '../domain/timeline';
import type { Label } from '../domain/types';
import { PlusIcon } from './icons';
import { useLongPress } from './useLongPress';

const NO_LABEL_COLOR = '#9ca3af';

interface Props {
  startMin: number;
  endMin: number;
  /** The task's own name, if it has one. */
  name?: string;
  label: Label | undefined;
  onClick?: () => void;
  /** Hold (or right-click) the row, e.g. to edit the task. */
  onLongPress?: () => void;
  highlight?: boolean;
  /** Greyed out, e.g. everyday time such as sleep (FR-2.6). */
  dimmed?: boolean;
  /** The line under the label: the task's length, or progress such as "41m of 45m". */
  meta: ReactNode;
  /** After the meta text on its line, e.g. a progress bar. */
  children?: ReactNode;
  /** A control of its own on the meta line, e.g. a slider. The line is then no part of the row's button. */
  control?: ReactNode;
  /** A button of its own at the end of the row, e.g. to start focus. */
  action?: ReactNode;
}

/** One time block on a timeline: its times in a column on the left, then a card. */
export function TaskRow({
  startMin,
  endMin,
  name,
  label,
  onClick,
  onLongPress,
  highlight,
  dimmed,
  meta,
  children,
  control,
  action,
}: Props) {
  const longPress = useLongPress(onLongPress);
  const times = (
    <span className="sr-only">
      {formatHHmm(startMin)}–{formatHHmm(endMin)},{' '}
    </span>
  );
  const content = (
    <>
      <span className="block-head">
        <span className="block-label">{taskName({ name }, label) ?? 'Unknown label'}</span>
        {name !== undefined && label && <span className="block-tag">{label.name}</span>}
        {highlight && <span className="badge">Now</span>}
      </span>
      {control ? (
        times
      ) : (
        <span className="block-sub">
          {times}
          <span>{meta}</span>
          {children}
        </span>
      )}
    </>
  );
  const button =
    onClick || onLongPress ? (
      <button type="button" className="block-button" onClick={onClick} {...longPress}>
        {content}
      </button>
    ) : (
      <div className="block-button">{content}</div>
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
        {control ? (
          <div className="block-main">
            {button}
            <div className="block-sub">
              <span>{meta}</span>
              {control}
            </div>
          </div>
        ) : (
          button
        )}
        {action}
      </div>
    </li>
  );
}

/**
 * A day's time blocks in time order, with the time around them (FR-13.2). `nowMin` is how much of
 * the day has gone (dayElapsedMin): gaps before it are unknown, after it still to come. `renderBlock` draws
 * each block, usually as a keyed TaskRow; `renderGap` draws each gap, by default as a GapRow.
 */
export function Timeline<T extends { startMin: number; endMin: number }>({
  blocks,
  nowMin = 0,
  renderBlock,
  renderGap = (gap) => <GapRow gap={gap} />,
}: {
  blocks: T[];
  nowMin?: number;
  renderBlock: (block: T) => ReactNode;
  renderGap?: (gap: Gap) => ReactNode;
}) {
  return (
    <ul className="timeline">
      {timeline(blocks, nowMin).map((item) =>
        item.kind === 'block' ? (
          renderBlock(item.block)
        ) : (
          <Fragment key={`gap-${item.startMin}`}>{renderGap(item)}</Fragment>
        ),
      )}
    </ul>
  );
}

/**
 * A gap that has passed as its length on a dashed line; `onClick` adds a task there (FR-13.2).
 * Time still to come isn't shown: the tasks' times already say what's free.
 */
export function GapRow({ gap, onClick }: { gap: Gap; onClick?: () => void }) {
  if (!gap.past) return null;
  const length = formatDuration(gap.endMin - gap.startMin);
  const said = `${length} unknown, ${formatHHmm(gap.startMin)}–${formatHHmm(gap.endMin)}`;
  return (
    <li className="gap-row">
      <span className="block-time" aria-hidden />
      {onClick ? (
        <button type="button" className="gap-text" onClick={onClick} aria-label={`${said}. Add a task`}>
          {length}
        </button>
      ) : (
        <span className="gap-text">
          <span aria-hidden>{length}</span>
          <span className="sr-only">{said}</span>
        </span>
      )}
    </li>
  );
}

/**
 * FR-13.3: a stretch of unknown time as a card, to tap and fill in. Its length, and striped like
 * unknown time in the day split: the screen's title already says what it is.
 */
export function UnknownRow({ gap, onClick }: { gap: TimeRange; onClick: () => void }) {
  return (
    <li className="block-row unknown">
      <span className="block-time" aria-hidden>
        {formatHHmm(gap.startMin)}
        <span>{formatHHmm(gap.endMin)}</span>
      </span>
      <div className="block-card">
        <button type="button" className="block-button" onClick={onClick}>
          <span className="block-head">
            <span className="block-label">{formatDuration(gap.endMin - gap.startMin)}</span>
          </span>
          <span className="sr-only">
            unknown, {formatHHmm(gap.startMin)}–{formatHHmm(gap.endMin)}
          </span>
        </button>
        <span className="unknown-add" aria-hidden>
          <PlusIcon />
        </span>
      </div>
    </li>
  );
}

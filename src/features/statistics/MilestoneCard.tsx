import type { CSSProperties } from 'react';
import { nextMilestoneMin, type LabelRecord } from '../../domain/labelRecords';
import { formatDuration } from '../../domain/time';
import type { Label } from '../../domain/types';
import { Progress } from '../../ui/Progress';
import { Streak } from '../../ui/Streak';

/** FR-9.13: "47h / 50h", a label's hours so far on the way to the next milestone, in place of a goal's card. */
export function MilestoneCard({ label, record }: { label: Label; record: LabelRecord }) {
  const { totalMin, streakDays } = record;
  const next = nextMilestoneMin(totalMin);
  return (
    <article className="card" style={{ '--c': label.color } as CSSProperties}>
      <p className="card-top">
        {/* Whole hours, once there is one. */}
        {formatDuration(totalMin < 60 ? totalMin : totalMin - (totalMin % 60))} / {formatDuration(next)}
        <Streak days={streakDays} />
      </p>
      <Progress pct={(totalMin / next) * 100} />
    </article>
  );
}

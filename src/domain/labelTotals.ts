import type { DayTask, FocusSession } from './types';

export interface LabelTotal {
  labelId: string;
  scheduledMin: number;
  focusMin: number;
}

/**
 * Scheduled and focused minutes per label. Pass tasks and sessions already filtered to the
 * date range. Sessions carry their task's label (kept in sync on relabel, FR-4.3).
 * Most focused label first, then most scheduled.
 */
export function totalsByLabel(
  tasks: readonly Pick<DayTask, 'labelId' | 'startMin' | 'endMin'>[],
  sessions: readonly Pick<FocusSession, 'labelId' | 'focusSec'>[],
): LabelTotal[] {
  const byLabel = new Map<string, LabelTotal>();
  const get = (labelId: string) => {
    let t = byLabel.get(labelId);
    if (!t) byLabel.set(labelId, (t = { labelId, scheduledMin: 0, focusMin: 0 }));
    return t;
  };
  for (const t of tasks) get(t.labelId).scheduledMin += t.endMin - t.startMin;
  for (const s of sessions) get(s.labelId).focusMin += s.focusSec / 60;
  return [...byLabel.values()].sort((a, b) => b.focusMin - a.focusMin || b.scheduledMin - a.scheduledMin);
}

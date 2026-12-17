import { describe, expect, it } from 'vitest';
import { totalsByLabel } from './labelTotals';

describe('totalsByLabel', () => {
  it('sums scheduled and focused minutes per label, most focus first', () => {
    const tasks = [
      { labelId: 'fr', startMin: 420, endMin: 480 },
      { labelId: 'work', startMin: 540, endMin: 690 },
      { labelId: 'fr', startMin: 1140, endMin: 1185 },
    ];
    const sessions = [
      { labelId: 'fr', focusSec: 1500 },
      { labelId: 'fr', focusSec: 1800 },
      { labelId: 'work', focusSec: 3000 },
    ];
    expect(totalsByLabel(tasks, sessions)).toEqual([
      { labelId: 'fr', scheduledMin: 105, focusMin: 55 },
      { labelId: 'work', scheduledMin: 150, focusMin: 50 },
    ]);
  });

  it('breaks a tie in focus by scheduled time', () => {
    const tasks = [
      { labelId: 'a', startMin: 0, endMin: 30 },
      { labelId: 'b', startMin: 60, endMin: 120 },
    ];
    expect(totalsByLabel(tasks, []).map((t) => t.labelId)).toEqual(['b', 'a']);
  });

  it('returns an empty list when nothing is scheduled', () => {
    expect(totalsByLabel([], [])).toEqual([]);
  });
});

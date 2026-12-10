import { describe, expect, it } from 'vitest';
import { totalsByLabel } from './labelTotals';

describe('totalsByLabel', () => {
  it('sums scheduled and focused minutes per label, largest schedule first', () => {
    const tasks = [
      { labelId: 'fr', startMin: 420, endMin: 480 },
      { labelId: 'work', startMin: 540, endMin: 690 },
      { labelId: 'fr', startMin: 1140, endMin: 1185 },
    ];
    const sessions = [
      { labelId: 'fr', focusSec: 1500 },
      { labelId: 'fr', focusSec: 600 },
      { labelId: 'work', focusSec: 3000 },
    ];
    expect(totalsByLabel(tasks, sessions)).toEqual([
      { labelId: 'work', scheduledMin: 150, focusMin: 50 },
      { labelId: 'fr', scheduledMin: 105, focusMin: 35 },
    ]);
  });

  it('returns an empty list when nothing is scheduled', () => {
    expect(totalsByLabel([], [])).toEqual([]);
  });
});

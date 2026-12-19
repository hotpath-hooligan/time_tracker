import { describe, expect, it } from 'vitest';
import { splitRows, timeSpent, UNKNOWN_COLOR, wasDone } from './timeSpent';
import { SYSTEM_LABELS } from './systemLabels';

const DAY = '2026-12-18';
const m = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3));
const task = (labelId: string, from: string, to: string) => ({ labelId, startMin: m(from), endMin: to === '24:00' ? 1440 : m(to) });

const tasks = [
  task('sleep', '00:00', '06:55'),
  task('coding', '09:00', '12:00'),
  task('lunch', '13:00', '13:45'),
  task('coding', '14:00', '17:00'),
  task('gym', '18:00', '19:00'),
];

describe('timeSpent', () => {
  it('counts each minute of a day once: tasks by label, the rest unknown', () => {
    const spent = timeSpent([{ date: DAY, elapsedMin: 1440, tasks }]);
    expect(spent.labels).toEqual(new Map([['sleep', 415], ['coding', 360], ['lunch', 45], ['gym', 60]]));
    expect(spent.unknownMin).toBe(560);
    expect(spent.totalMin).toBe(1440);
    expect([...spent.labels.values(), spent.unknownMin].reduce((a, b) => a + b, 0)).toBe(1440);
  });

  it('gives the unknown time as ranges, in time order', () => {
    const spent = timeSpent([{ date: DAY, elapsedMin: 1440, tasks }]);
    expect(spent.unknown.map((r) => [r.startMin, r.endMin])).toEqual([
      [m('06:55'), m('09:00')],
      [m('12:00'), m('13:00')],
      [m('13:45'), m('14:00')],
      [m('17:00'), m('18:00')],
      [m('19:00'), 1440],
    ]);
    expect(spent.unknown.reduce((sum, r) => sum + r.endMin - r.startMin, 0)).toBe(spent.unknownMin);
  });

  it('counts today only up to now', () => {
    const spent = timeSpent([{ date: DAY, elapsedMin: m('10:00'), tasks }]);
    expect(spent.labels).toEqual(new Map([['sleep', 415], ['coding', 60]]));
    expect(spent.unknown.map((r) => [r.startMin, r.endMin])).toEqual([[m('06:55'), m('09:00')]]);
    expect(spent.unknownMin).toBe(m('10:00') - 415 - 60);
    expect(spent.totalMin).toBe(m('10:00'));
  });

  it('adds days together', () => {
    const spent = timeSpent([
      { date: DAY, elapsedMin: 1440, tasks: [task('sleep', '00:00', '07:00')] },
      { date: '2026-12-19', elapsedMin: 1440, tasks: [task('sleep', '00:00', '08:00')] },
    ]);
    expect(spent.labels.get('sleep')).toBe(900);
    expect(spent.unknownMin).toBe(2880 - 900);
    expect(spent.unknown.map((r) => r.date)).toEqual([DAY, '2026-12-19']);
  });

  it('is all unknown with nothing to go on', () => {
    expect(timeSpent([{ date: DAY, elapsedMin: 1440, tasks: [] }])).toMatchObject({ unknownMin: 1440, totalMin: 1440 });
  });
});

describe('wasDone', () => {
  it('is false for a tracked task with no focus time', () => {
    expect(wasDone({ id: 'a', labelId: 'l' }, {})).toBe(false);
    expect(wasDone({ id: 'a', labelId: 'l' }, { a: 0, b: 1500 }, 'b')).toBe(false);
  });

  it('is true once the task has focus time, or while the timer is on it', () => {
    expect(wasDone({ id: 'a', labelId: 'l' }, { a: 60 })).toBe(true);
    expect(wasDone({ id: 'a', labelId: 'l' }, {}, 'a')).toBe(true);
  });

  it('goes by the tick for an old untracked task (FR-2.7)', () => {
    expect(wasDone({ id: 'a', labelId: 'l', tracked: false, done: true }, {})).toBe(true);
    expect(wasDone({ id: 'a', labelId: 'l', tracked: false }, {})).toBe(false);
  });

  it('is always true with an everyday label, ticked or not (FR-2.6)', () => {
    for (const l of SYSTEM_LABELS) expect(wasDone({ id: 'a', labelId: l.id, tracked: false }, {})).toBe(true);
  });

  it('leaves the time of tasks not done unknown', () => {
    const day = [
      { ...task('sleep', '00:00', '07:00'), id: 's', tracked: false, done: true },
      { ...task('coding', '07:00', '09:00'), id: 'c' },
      { ...task('reading', '09:00', '10:00'), id: 'r' },
      { ...task('lunch', '10:00', '11:00'), id: 'l', tracked: false },
    ];
    const spent = timeSpent([{ date: DAY, elapsedMin: m('12:00'), tasks: day.filter((t) => wasDone(t, { c: 1500 })) }]);
    expect(spent.labels).toEqual(new Map([['sleep', 420], ['coding', 120]]));
    expect(spent.unknown).toEqual([{ date: DAY, startMin: m('09:00'), endMin: m('12:00') }]);
  });
});

describe('splitRows', () => {
  const labelOf = (id: string) => ({ name: id, color: `#${id}` });

  it('lists labels longest first, then Unknown', () => {
    const rows = splitRows(timeSpent([{ date: DAY, elapsedMin: 1440, tasks }]), labelOf);
    expect(rows.map((r) => [r.name, r.minutes])).toEqual([
      ['sleep', 415],
      ['coding', 360],
      ['gym', 60],
      ['lunch', 45],
      ['Unknown', 560],
    ]);
    expect(rows.at(-1)?.color).toBe(UNKNOWN_COLOR);
  });

  it('folds labels after the sixth into Other', () => {
    const many = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((id, i) => ({ labelId: id, startMin: i * 60, endMin: i * 60 + 60 - i }));
    const rows = splitRows(timeSpent([{ date: DAY, elapsedMin: 480, tasks: many }]), labelOf);
    expect(rows.map((r) => r.name)).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'Other', 'Unknown']);
    expect(rows.find((r) => r.name === 'Other')?.minutes).toBe(53 + 54);
  });

  it('is empty before anything has happened', () => {
    expect(splitRows(timeSpent([{ date: DAY, elapsedMin: 0, tasks }]), labelOf)).toEqual([]);
  });
});

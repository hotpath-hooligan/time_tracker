import { describe, expect, it } from 'vitest';
import { findSleep, nightWindow, suggestSleep, spansInUse, type ScreenEvent, type ScreenEventKind } from './sleep';

// Times are local, like the phone's.
const at = (day: string, time: string) => {
  const [y, mo, d] = day.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  return new Date(y, mo - 1, d, h, mi).getTime();
};
const EVE = '2026-12-17';
const DAY = '2026-12-18';
const ev = (day: string, time: string, kind: ScreenEventKind): ScreenEvent => ({ at: at(day, time), kind });
/** Unlocked from `from` to `to`, then locked with the screen off. */
const use = (day: string, from: string, to: string): ScreenEvent[] => [
  ev(day, from, 'on'),
  ev(day, from, 'unlock'),
  ev(day, to, 'off'),
  ev(day, to, 'lock'),
];
const m = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));

const window = nightWindow(DAY);
const sleepOf = (events: ScreenEvent[]) => {
  const s = findSleep(events, window);
  return s && [new Date(s[0]).toTimeString().slice(0, 5), new Date(s[1]).toTimeString().slice(0, 5)];
};

describe('spansInUse', () => {
  it('counts the phone as in use from an unlock to the screen going off', () => {
    expect(spansInUse(use(EVE, '21:00', '21:30'), window.from, window.to)).toEqual([[at(EVE, '21:00'), at(EVE, '21:30')]]);
  });

  it("doesn't count a screen lit over the lock screen", () => {
    const events = [...use(EVE, '21:00', '21:30'), ev(DAY, '02:00', 'on'), ev(DAY, '02:01', 'off')];
    expect(spansInUse(events, window.from, window.to)).toHaveLength(1);
  });

  it('uses the screen alone on a phone with no lock screen', () => {
    const events = [ev(EVE, '21:00', 'on'), ev(EVE, '21:30', 'off'), ev(DAY, '07:00', 'on'), ev(DAY, '07:05', 'off')];
    expect(spansInUse(events, window.from, window.to)).toEqual([
      [at(EVE, '21:00'), at(EVE, '21:30')],
      [at(DAY, '07:00'), at(DAY, '07:05')],
    ]);
  });

  it('counts a screen turned back on before it locked', () => {
    const events = [ev(EVE, '21:00', 'unlock'), ev(EVE, '21:30', 'off'), ev(EVE, '21:31', 'on'), ev(EVE, '21:40', 'off'), ev(EVE, '21:41', 'lock')];
    expect(spansInUse(events, window.from, window.to)).toEqual([
      [at(EVE, '21:00'), at(EVE, '21:30')],
      [at(EVE, '21:31'), at(EVE, '21:40')],
    ]);
  });

  it('starts in use when the first thing seen is the end of a use', () => {
    expect(spansInUse([ev(EVE, '13:00', 'off'), ev(EVE, '13:00', 'lock')], window.from, window.to)).toEqual([
      [window.from, at(EVE, '13:00')],
    ]);
  });
});

describe('findSleep', () => {
  it('is the stretch from the last use at night to the first in the morning', () => {
    expect(sleepOf([...use(EVE, '21:00', '23:40'), ...use(DAY, '06:55', '07:10')])).toEqual(['23:40', '06:55']);
  });

  it('carries on through a short look at the phone in the night', () => {
    const events = [...use(EVE, '21:00', '23:40'), ...use(DAY, '03:00', '03:01'), ...use(DAY, '03:02', '03:04'), ...use(DAY, '06:55', '07:10')];
    expect(sleepOf(events)).toEqual(['23:40', '06:55']);
  });

  it('carries on through a few short looks within an hour', () => {
    const night = [...use(EVE, '23:30', '23:59'), ...use(DAY, '00:05', '01:00'), ...use(DAY, '06:55', '07:10')];
    expect(sleepOf([...night, ...use(DAY, '03:30', '03:32'), ...use(DAY, '04:10', '04:12')])).toEqual(['01:00', '06:55']);
    const looks = [...use(DAY, '03:00', '03:02'), ...use(DAY, '03:20', '03:21'), ...use(DAY, '03:40', '03:42')];
    expect(sleepOf([...use(EVE, '21:00', '23:40'), ...looks, ...use(DAY, '06:55', '07:10')])).toEqual(['23:40', '06:55']);
  });

  it('is broken by looks that add up to more than a short one, or go on past an hour', () => {
    const eve = use(EVE, '21:00', '23:40');
    const morning = use(DAY, '06:55', '07:10');
    expect(sleepOf([...eve, ...use(DAY, '03:00', '03:06'), ...use(DAY, '03:30', '03:36'), ...morning])).toEqual(['23:40', '03:00']);
    const looks = ['03:00', '03:35', '04:10'].flatMap((t) => use(DAY, t, `${t.slice(0, 4)}${Number(t[4]) + 1}`));
    expect(sleepOf([...eve, ...looks, ...morning])).toEqual(['23:40', '03:00']);
  });

  it("doesn't take looks now and then in the evening or morning for sleep", () => {
    const evening = [...use(EVE, '19:00', '20:00'), ...use(EVE, '21:25', '21:27'), ...use(EVE, '22:00', '22:02')];
    const morning = [...use(DAY, '06:55', '06:57'), ...use(DAY, '07:30', '07:32'), ...use(DAY, '08:55', '09:30')];
    expect(sleepOf([...evening, ...morning])).toEqual(['22:02', '06:55']);
  });

  it('takes the longer part when the night was broken by a longer use', () => {
    const events = [...use(EVE, '21:00', '23:40'), ...use(DAY, '02:00', '02:40'), ...use(DAY, '06:55', '07:10')];
    expect(sleepOf(events)).toEqual(['02:40', '06:55']);
  });

  it('counts uses close together as one, so the night starts after the last', () => {
    const events = [...use(EVE, '21:00', '23:20'), ...use(EVE, '23:25', '23:27'), ...use(DAY, '06:55', '07:10')];
    expect(sleepOf(events)).toEqual(['23:27', '06:55']);
  });

  it('is nothing without a stretch of 3 hours', () => {
    expect(sleepOf([...use(EVE, '21:00', '23:40'), ...use(DAY, '01:00', '01:30'), ...use(DAY, '04:00', '07:10')])).toBeNull();
  });

  it('is nothing when the phone has not been used since', () => {
    expect(sleepOf(use(EVE, '21:00', '23:40'))).toBeNull();
    expect(findSleep([...use(EVE, '21:00', '23:40'), ...use(DAY, '06:55', '07:10')], window, at(DAY, '06:00'))).toBeNull();
  });

  it('leaves out an afternoon without the phone', () => {
    expect(sleepOf([...use(EVE, '12:30', '13:00'), ...use(EVE, '17:00', '17:30')])).toBeNull();
  });
});

describe('suggestSleep', () => {
  const sleep = (from: string, to: string): [number, number] => [
    at(from < '12:00' ? DAY : EVE, from),
    at(to < '12:00' ? DAY : EVE, to),
  ];

  it('starts on the evening before and runs past midnight', () => {
    expect(suggestSleep(sleep('23:41', '06:53'), DAY, [])).toEqual({
      date: EVE,
      startMin: m('23:40'),
      endMin: m('06:55'),
      lengthMin: 435,
    });
  });

  it('is on the day itself when it starts after midnight', () => {
    expect(suggestSleep(sleep('01:30', '08:00'), DAY, [])).toEqual({ date: DAY, startMin: 90, endMin: 480, lengthMin: 390 });
  });

  it('leaves out time a task covers', () => {
    const tasks = [
      { date: EVE, startMin: m('22:00'), endMin: m('23:55') },
      { date: DAY, startMin: m('06:30'), endMin: m('07:00') },
    ];
    expect(suggestSleep(sleep('23:40', '06:55'), DAY, tasks)).toEqual({ date: EVE, startMin: m('23:55'), endMin: m('06:30'), lengthMin: 395 });
  });

  it('is nothing once the night is filled in', () => {
    const tasks = [
      { date: EVE, startMin: m('23:30'), endMin: 1440 },
      { date: DAY, startMin: 0, endMin: m('07:00') },
    ];
    expect(suggestSleep(sleep('23:40', '06:55'), DAY, tasks)).toBeNull();
  });

  it('is nothing with no sleep found', () => {
    expect(suggestSleep(null, DAY, [])).toBeNull();
  });
});

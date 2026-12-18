import { describe, expect, it } from 'vitest';
import {
  appSessions,
  appStretches,
  atMinute,
  dailyAppMinutes,
  gapPieces,
  minutesByApp,
  usageDates,
  usageRows,
  type AppEvent,
} from './appUse';

const DAY = '2026-12-18';
const m = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3));
const at = (hm: string, sec = 0) => atMinute(DAY, m(hm)) + sec * 1000;
const ev = (hm: string, app: string, kind: AppEvent['kind'], activity = 'Main', sec = 0): AppEvent => ({ at: at(hm, sec), app, kind, activity });
/** On screen from `from` to `to`. */
const use = (app: string, from: string, to: string): AppEvent[] => [ev(from, app, 'start'), ev(to, app, 'stop')];
const times = (sessions: { start: number; end: number }[]) =>
  sessions.map((s) => [new Date(s.start).toTimeString().slice(0, 5), new Date(s.end).toTimeString().slice(0, 5)]);

const DAY_FROM = atMinute(DAY, 0);
const DAY_TO = atMinute(DAY, 1440);

describe('appSessions', () => {
  it('runs from a screen coming to the front to it leaving', () => {
    const s = appSessions(use('yt', '20:00', '20:30'), DAY_FROM, DAY_TO);
    expect(s.map((x) => x.app)).toEqual(['yt']);
    expect(times(s)).toEqual([['20:00', '20:30']]);
  });

  it('joins moves between an app’s own screens', () => {
    const events = [ev('20:00', 'yt', 'start', 'Home'), ev('20:10', 'yt', 'stop', 'Home'), ev('20:10', 'yt', 'start', 'Watch', 2), ev('20:30', 'yt', 'stop', 'Watch')];
    expect(times(appSessions(events, DAY_FROM, DAY_TO))).toEqual([['20:00', '20:30']]);
  });

  it('stays on screen while another of its screens is in front', () => {
    const events = [ev('20:00', 'yt', 'start', 'Home'), ev('20:10', 'yt', 'start', 'Watch'), ev('20:10', 'yt', 'stop', 'Home', 1), ev('20:30', 'yt', 'stop', 'Watch')];
    expect(times(appSessions(events, DAY_FROM, DAY_TO))).toEqual([['20:00', '20:30']]);
  });

  it('ends when another app comes to the front', () => {
    const events = [ev('20:00', 'yt', 'start'), ev('20:20', 'reddit', 'start'), ev('20:40', 'reddit', 'stop')];
    const s = appSessions(events, DAY_FROM, DAY_TO);
    expect(s.map((x) => x.app)).toEqual(['yt', 'reddit']);
    expect(times(s)).toEqual([['20:00', '20:20'], ['20:20', '20:40']]);
  });

  it('starts at the range when the first thing seen is an app leaving, and ends at it when still open', () => {
    expect(times(appSessions([ev('00:20', 'yt', 'stop'), ev('23:50', 'reddit', 'start')], DAY_FROM, DAY_TO))).toEqual([
      ['00:00', '00:20'],
      ['23:50', '00:00'],
    ]);
  });

  it('keeps separate uses a few minutes apart', () => {
    expect(appSessions([...use('yt', '20:00', '20:10'), ...use('yt', '20:13', '20:20')], DAY_FROM, DAY_TO)).toHaveLength(2);
  });
});

describe('minutesByApp and dailyAppMinutes', () => {
  const sessions = appSessions([...use('yt', '20:00', '20:30'), ...use('reddit', '21:00', '21:10'), ...use('yt', '23:50', '23:59')], DAY_FROM, DAY_TO);

  it('adds up each app’s minutes in a range', () => {
    expect(minutesByApp(sessions, at('20:15'), at('21:05'))).toEqual(new Map([['yt', 15], ['reddit', 5]]));
  });

  it('gives each day its own minutes', () => {
    const days = dailyAppMinutes(sessions, [DAY, '2026-12-19']);
    expect(days.get(DAY)).toEqual(new Map([['yt', 39], ['reddit', 10]]));
    expect(days.get('2026-12-19')).toEqual(new Map());
  });
});

describe('appStretches', () => {
  it('joins an app’s uses a few minutes apart and rounds to 5 minutes', () => {
    const sessions = appSessions([...use('yt', '20:02', '20:30'), ...use('yt', '20:33', '21:12')], DAY_FROM, DAY_TO);
    expect(appStretches(sessions, DAY, { startMin: m('19:00'), endMin: m('22:00') })).toEqual([
      { app: 'yt', startMin: m('20:00'), endMin: m('21:10') },
    ]);
  });

  it('keeps within the range and leaves out stretches under 15 minutes', () => {
    const sessions = appSessions([...use('yt', '18:30', '19:20'), ...use('reddit', '20:00', '20:10')], DAY_FROM, DAY_TO);
    expect(appStretches(sessions, DAY, { startMin: m('19:00'), endMin: m('22:00') })).toEqual([
      { app: 'yt', startMin: m('19:00'), endMin: m('19:20') },
    ]);
  });

  it('keeps the longer of two that overlap', () => {
    // Taking turns a few minutes apart: both apps' uses join up, over the same time.
    const sessions = appSessions(
      [...use('yt', '20:00', '20:40'), ...use('reddit', '20:40', '20:44'), ...use('yt', '20:44', '20:48'), ...use('reddit', '20:48', '21:00')],
      DAY_FROM,
      DAY_TO,
    );
    expect(appStretches(sessions, DAY, { startMin: m('19:00'), endMin: m('22:00') }).map((s) => s.app)).toEqual(['yt']);
  });
});

describe('gapPieces', () => {
  it('splits unknown time around app stretches, leaving out short leftovers', () => {
    const pieces = gapPieces({ startMin: m('19:00'), endMin: m('22:00') }, [
      { app: 'yt', startMin: m('20:00'), endMin: m('21:00') },
      { app: 'reddit', startMin: m('21:10'), endMin: m('21:40') },
    ]);
    expect(pieces.map((p) => (p.kind === 'app' ? p.stretch.app : `${p.range.startMin}-${p.range.endMin}`))).toEqual([
      `${m('19:00')}-${m('20:00')}`,
      'yt',
      'reddit',
      `${m('21:40')}-${m('22:00')}`,
    ]);
  });
});

describe('usageRows', () => {
  const byDate = new Map<string, Record<string, number>>([
    ['2026-12-18', { 'youtube.com': 30, 'github.com': 90 }],
    ['2026-12-17', { 'youtube.com': 70 }],
    ['2026-12-11', { 'github.com': 140 }],
    ['2026-12-05', { 'old.com': 60 }], // the first of the 14 days: shown, but not in the 7-day average
  ]);

  it('covers the 14 days to today', () => {
    expect(usageDates(DAY)).toHaveLength(14);
    expect(usageDates(DAY)[0]).toBe('2026-12-05');
    expect(usageDates(DAY).at(-1)).toBe(DAY);
  });

  it('gives today, the 7-day average and each day, most used first', () => {
    const rows = usageRows(byDate, DAY, { 'github.com': 'GitHub' }, null, 10);
    expect(rows.map((r) => [r.name, r.todayMin, r.average7Min])).toEqual([
      ['GitHub', 90, 20],
      ['youtube.com', 30, 10],
      ['old.com', 0, 0],
    ]);
    expect(rows[1].last14.at(-1)).toBe(30);
    expect(rows[1].last14.at(-2)).toBe(70);
  });

  it('keeps to the chosen ones, a minute or more, and at most `max`', () => {
    expect(usageRows(byDate, DAY, {}, ['youtube.com'], 10).map((r) => r.id)).toEqual(['youtube.com']);
    expect(usageRows(new Map([[DAY, { 'a.com': 0.4 }]]), DAY, {}, null, 10)).toEqual([]);
    expect(usageRows(byDate, DAY, {}, null, 1).map((r) => r.id)).toEqual(['github.com']);
  });
});

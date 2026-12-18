import { format, parseISO } from 'date-fns';
import { useLiveQuery } from 'dexie-react-hooks';
import { useState, type CSSProperties } from 'react';
import { repos } from '../../db/repositories';
import { appStretches } from '../../domain/appUse';
import { shiftDate } from '../../domain/focusHistory';
import { formatDuration, formatHHmm } from '../../domain/time';
import { dayElapsedMin } from '../../domain/timeline';
import { splitRows, timeSpent } from '../../domain/timeSpent';
import type { ISODate } from '../../domain/types';
import { getPhoneTracking } from '../../platform/phoneTracking';
import { useLabels } from '../../ui/common';
import { DatePickerSheet } from '../../ui/DatePicker';
import { ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon } from '../../ui/icons';
import { useNowMin } from '../../ui/useNowMin';
import { useAppSessions } from '../unknown/useAppSessions';

/**
 * FR-9.11: where a day's time went: tasks by label, and unknown time (FR-13). On Android, Unknown
 * opens to the stretches of it spent in one app (FR-14.4). Today fills in as the day goes; any
 * earlier day can be picked.
 */
export function DaySection({ today }: { today: ISODate }) {
  const [picked, setPicked] = useState<ISODate | null>(null);
  const [picking, setPicking] = useState(false);
  const [unknownOpen, setUnknownOpen] = useState(false);
  // Following today unless another day was picked, so it moves on at midnight.
  const date = picked && picked < today ? picked : today;
  const isToday = date === today;
  const nowMin = useNowMin(isToday);
  const labels = useLabels();
  const tasks = useLiveQuery(() => repos.days.listTasks(date), [date]);
  const [tracking] = useState(getPhoneTracking);
  const apps = useAppSessions(date, tracking);

  const go = (next: ISODate) => setPicked(next >= today ? null : next);
  const dayName = isToday ? 'Today' : format(parseISO(date), 'EEE d MMM');
  const header = (
    <header className="screen-header">
      <h2>Day</h2>
      <div className="day-switch">
        <button className="icon-button ghost" onClick={() => go(shiftDate(date, -1))} aria-label="Previous day" title="Previous day">
          <ChevronLeftIcon />
        </button>
        <button className="chip" onClick={() => setPicking(true)} aria-label={`${dayName}, choose a day`}>
          {dayName}
        </button>
        <button
          className="icon-button ghost"
          onClick={() => go(shiftDate(date, 1))}
          disabled={isToday}
          aria-label="Next day"
          title="Next day"
        >
          <ChevronRightIcon />
        </button>
      </div>
      {picking && (
        <DatePickerSheet
          title="Choose a day"
          value={date}
          onPick={(d) => {
            setPicking(false);
            go(d);
          }}
          onClose={() => setPicking(false)}
        />
      )}
    </header>
  );

  if (!labels || !tasks) return header;

  const elapsedMin = dayElapsedMin(date, today, nowMin);
  const spent = timeSpent([{ date, elapsedMin, tasks }]);
  // FR-14.4: what of the unknown time was one app, with its times. Apps are never a part of their own.
  const stretches = apps ? spent.unknown.flatMap((r) => appStretches(apps.sessions, r.date, r)) : [];

  const rows = splitRows(spent, (id) => labels.byId.get(id));
  if (rows.length === 0) return header;

  return (
    <>
      {header}
      <div className="card spent-card">
        <ul className="spent-list">
          {rows.map((r) => {
            const opens = r.key === 'unknown' && stretches.length > 0;
            return (
              <li key={r.key} className={r.key === 'unknown' ? 'unknown' : undefined}>
                <span className="spent-swatch" style={{ '--c': r.color } as CSSProperties} />
                {opens ? (
                  <button
                    type="button"
                    className="spent-name spent-open"
                    aria-expanded={unknownOpen}
                    onClick={() => setUnknownOpen((o) => !o)}
                  >
                    {r.name}
                    <ChevronDownIcon />
                  </button>
                ) : (
                  <span className="spent-name">{r.name}</span>
                )}
                <span className="spent-value">{formatDuration(r.minutes)}</span>
                {opens && unknownOpen && (
                  <ul className="spent-apps">
                    {stretches.map((s) => (
                      <li key={`${s.startMin}-${s.app}`}>
                        <span className="spent-time">
                          {formatHHmm(s.startMin)}–{formatHHmm(s.endMin)}
                        </span>
                        <span className="spent-name">{apps?.names[s.app] ?? s.app}</span>
                        <span className="spent-value">{formatDuration(s.endMin - s.startMin)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </>
  );
}

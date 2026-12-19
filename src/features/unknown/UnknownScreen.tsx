import { format, parseISO } from 'date-fns';
import { useLiveQuery } from 'dexie-react-hooks';
import { useState, type CSSProperties } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { repos } from '../../db/repositories';
import { appStretches, gapPieces, type AppStretch } from '../../domain/appUse';
import { labelIdFor } from '../../domain/ids';
import type { SleepSuggestion } from '../../domain/sleep';
import { formatDuration, formatHHmm } from '../../domain/time';
import { dayElapsedMin, unknownTime, type Gap } from '../../domain/timeline';
import { wasDone } from '../../domain/timeSpent';
import { isTracked, type DayTask, type ISODate, type Label } from '../../domain/types';
import { getPhoneUse } from '../../platform';
import { phoneTrackingPref } from '../../platform/devicePrefs';
import { BackLink } from '../../ui/BackLink';
import { errorMessage, LABEL_COLORS, useLabels } from '../../ui/common';
import type { TaskFormValue } from '../../ui/TaskForm';
import { TaskRow, Timeline, UnknownRow } from '../../ui/TaskRow';
import { useNowMin } from '../../ui/useNowMin';
import { useTimedTaskId } from '../../ui/useTimedTaskId';
import { useToday } from '../../ui/useToday';
import { DayTaskEditor } from '../today/DayTaskEditor';
import { useAppSessions } from './useAppSessions';
import { useSleepSuggestion, type SleepState } from './useSleepSuggestion';

/** FR-13.5: the label sleep is saved under, made the first time. */
const SLEEP = 'Sleep';
const SLEEP_COLOR = '#7c3aed';

type Editing = { date: ISODate; task?: DayTask; prefill?: TaskFormValue; title?: string; newLabel?: string };

/** A time to add as an untracked task under a label of this name (FR-13.4). */
interface Addition {
  name: string;
  color: string;
  date: ISODate;
  startMin: number;
  endMin: number;
}

/** FR-13.3: a day so far, with its unknown time to fill in, and on Android sleep and apps (FR-14). */
export function UnknownScreen() {
  const [params] = useSearchParams();
  const today = useToday();
  const date = params.get('date') ?? today;
  const isToday = date === today;
  const nowMin = useNowMin(isToday);
  const labels = useLabels();
  const tasks = useLiveQuery(() => repos.days.listTasks(date), [date]);
  const totals = useLiveQuery(() => repos.focus.totalsForDate(date), [date]);
  const timedTaskId = useTimedTaskId();
  // FR-14.2: read when the screen opens; Settings is a screen of its own.
  const [tracking] = useState(phoneTrackingPref.get);
  const sleep = useSleepSuggestion(date, tracking.sleep);
  const apps = useAppSessions(date, tracking);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [error, setError] = useState<string | null>(null);

  const back = isToday ? '/today' : `/today?date=${date}`;
  const dayName = isToday ? 'Today' : format(parseISO(date), 'EEE d MMM');
  // Nothing has happened yet on a day still to come.
  if (date > today) return <Navigate to={back} replace />;

  const header = (
    <>
      <BackLink to={back}>{dayName}</BackLink>
      <h1>Unknown time</h1>
    </>
  );
  if (!tasks || !totals || !labels) return <section>{header}</section>;

  const elapsedMin = dayElapsedMin(date, today, nowMin);
  // FR-13.1: the time of a task that wasn't done is unknown too.
  const isDone = (t: DayTask) => wasDone(t, totals, timedTaskId);
  const unknownMin = unknownTime(tasks.filter(isDone), elapsedMin).reduce((sum, r) => sum + r.endMin - r.startMin, 0);
  const labelNamed = (name: string) => labels.byId.get(labelIdFor(name));
  const appName = (app: string) => apps?.names[app] ?? app;

  // FR-13.4: added time is an untracked task, under a label made the first time it's needed.
  async function add(a: Addition) {
    setError(null);
    try {
      const labelId = labelNamed(a.name)?.id ?? (await repos.labels.create(a.name, a.color)).id;
      await repos.days.saveTask({ date: a.date, labelId, startMin: a.startMin, endMin: a.endMin, tracked: false });
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  // The task form, to change the times or label first.
  const edit = (a: Addition) => {
    const label = labelNamed(a.name);
    setEditing({
      date: a.date,
      prefill: { labelId: label?.id ?? '', startMin: a.startMin, endMin: a.endMin, tracked: false },
      newLabel: label ? undefined : a.name,
    });
  };

  const fill = (range: { startMin: number; endMin: number }) =>
    setEditing({ date, prefill: { labelId: '', startMin: range.startMin, endMin: range.endMin, tracked: false } });

  const sleepAddition = (s: SleepSuggestion): Addition => ({ name: SLEEP, color: SLEEP_COLOR, ...s });
  const appAddition = (s: AppStretch): Addition => ({
    name: appName(s.app),
    color: LABEL_COLORS[labels.list.length % LABEL_COLORS.length],
    date,
    startMin: s.startMin,
    endMin: s.endMin,
  });

  // FR-14.3: unknown time that was mostly an app shows as that app, to add in one tap.
  const renderGap = (gap: Gap) => {
    if (!gap.past) return null;
    const pieces = apps ? gapPieces(gap, appStretches(apps.sessions, date, gap)) : [{ kind: 'unknown' as const, range: gap }];
    return pieces.map((p) =>
      p.kind === 'unknown' ? (
        <UnknownRow key={p.range.startMin} gap={p.range} onClick={() => fill(p.range)} />
      ) : (
        <AppRow
          key={p.stretch.startMin}
          stretch={p.stretch}
          name={appName(p.stretch.app)}
          label={labelNamed(appName(p.stretch.app))}
          onAdd={() => void add(appAddition(p.stretch))}
          onEdit={() => edit(appAddition(p.stretch))}
        />
      ),
    );
  };

  return (
    <section>
      {header}
      <p className="unknown-total">{unknownMin > 0 ? <strong>{formatDuration(unknownMin)}</strong> : 'None.'}</p>

      <SleepCard
        state={sleep}
        onAdd={(s) => void add(sleepAddition(s))}
        onEdit={(s) => edit(sleepAddition(s))}
        onAllow={() => void getPhoneUse()?.openSettings()}
      />
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      {/* Only what has happened: tasks still to come today are left out. */}
      <Timeline
        blocks={tasks.filter((t) => t.startMin < elapsedMin)}
        nowMin={elapsedMin}
        renderBlock={(t) => (
          <TaskRow
            key={t.id}
            startMin={t.startMin}
            endMin={t.endMin}
            label={labels.byId.get(t.labelId)}
            dimmed={!isTracked(t)}
            meta={`${isDone(t) ? '' : '0m of '}${formatDuration(t.endMin - t.startMin)}`}
            onClick={() => setEditing({ date: t.date, task: t })}
          />
        )}
        renderGap={renderGap}
      />

      {editing && (
        <DayTaskEditor
          date={editing.date}
          task={editing.task}
          prefill={editing.prefill}
          title={editing.title}
          newLabel={editing.newLabel}
          onClose={() => setEditing(null)}
        />
      )}
    </section>
  );
}

/** FR-14.3: a stretch of unknown time spent in one app, to add as a task. */
function AppRow({
  stretch,
  name,
  label,
  onAdd,
  onEdit,
}: {
  stretch: AppStretch;
  name: string;
  label: Label | undefined;
  onAdd: () => void;
  onEdit: () => void;
}) {
  const times = `${formatHHmm(stretch.startMin)}–${formatHHmm(stretch.endMin)}`;
  return (
    <li className="block-row unknown app" style={label ? ({ '--c': label.color } as CSSProperties) : undefined}>
      <span className="block-time" aria-hidden>
        {formatHHmm(stretch.startMin)}
        <span>{formatHHmm(stretch.endMin)}</span>
      </span>
      <div className="block-card">
        <button type="button" className="block-button" onClick={onEdit}>
          <span className="block-head">
            <span className="block-label">{name}</span>
          </span>
          <span className="block-sub">
            <span className="sr-only">{times}, </span>
            <span>{formatDuration(stretch.endMin - stretch.startMin)}</span>
          </span>
        </button>
        <button type="button" className="app-add" onClick={onAdd} aria-label={`Add ${name} ${times}`}>
          Add
        </button>
      </div>
    </li>
  );
}

/** FR-13.5, FR-13.6: the night's sleep to add in one tap, or a way to turn on usage access. */
function SleepCard({
  state,
  onAdd,
  onEdit,
  onAllow,
}: {
  state: SleepState;
  onAdd: (s: SleepSuggestion) => void;
  onEdit: (s: SleepSuggestion) => void;
  onAllow: () => void;
}) {
  if (state.status === 'needsAccess') {
    return (
      <div className="sleep-card" style={{ '--c': SLEEP_COLOR } as CSSProperties}>
        <div className="sleep-main">
          <strong>Sleep</strong>
          <span>Needs Usage access.</span>
        </div>
        <button onClick={onAllow}>Allow</button>
      </div>
    );
  }
  if (state.status !== 'found' || !state.sleep) return null;
  const s = state.sleep;
  return (
    <div className="sleep-card" style={{ '--c': SLEEP_COLOR } as CSSProperties}>
      <button type="button" className="sleep-main" onClick={() => onEdit(s)}>
        <strong>Sleep</strong>
        <span>
          {formatHHmm(s.startMin)}–{formatHHmm(s.endMin)} · {formatDuration(s.lengthMin)}
        </span>
      </button>
      <button className="primary" onClick={() => onAdd(s)}>
        Add
      </button>
    </div>
  );
}

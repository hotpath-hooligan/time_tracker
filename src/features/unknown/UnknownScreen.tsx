import { format, parseISO } from 'date-fns';
import { useLiveQuery } from 'dexie-react-hooks';
import { useState, type CSSProperties } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { repos } from '../../db/repositories';
import { labelIdFor } from '../../domain/ids';
import type { SleepSuggestion } from '../../domain/sleep';
import { formatDuration, formatHHmm } from '../../domain/time';
import { dayElapsedMin, unknownTime, type Gap } from '../../domain/timeline';
import { isTracked, type DayTask, type ISODate } from '../../domain/types';
import { getPhoneUse } from '../../platform';
import { BackLink } from '../../ui/BackLink';
import { errorMessage, useLabels } from '../../ui/common';
import type { TaskFormValue } from '../../ui/TaskForm';
import { TaskRow, Timeline, UnknownRow } from '../../ui/TaskRow';
import { useNowMin } from '../../ui/useNowMin';
import { useToday } from '../../ui/useToday';
import { DayTaskEditor } from '../today/DayTaskEditor';
import { useSleepSuggestion, type SleepState } from './useSleepSuggestion';

/** FR-13.5: the label sleep is saved under, made the first time. */
const SLEEP = 'Sleep';
const SLEEP_COLOR = '#7c3aed';

type Editing = { date: ISODate; task?: DayTask; prefill?: TaskFormValue; title?: string; newLabel?: string };

/** FR-13.3: a day so far, with its unknown time to fill in, and on Android the night's sleep. */
export function UnknownScreen() {
  const [params] = useSearchParams();
  const today = useToday();
  const date = params.get('date') ?? today;
  const isToday = date === today;
  const nowMin = useNowMin(isToday);
  const labels = useLabels();
  const tasks = useLiveQuery(() => repos.days.listTasks(date), [date]);
  const sleep = useSleepSuggestion(date);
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
  if (!tasks || !labels) return <section>{header}</section>;

  const elapsedMin = dayElapsedMin(date, today, nowMin);
  const unknownMin = unknownTime(tasks, elapsedMin).reduce((sum, r) => sum + r.endMin - r.startMin, 0);
  const sleepLabel = labels.byId.get(labelIdFor(SLEEP));

  // FR-13.4: filled-in time is an untracked task.
  const fill = (gap: Gap) =>
    setEditing({ date, prefill: { labelId: '', startMin: gap.startMin, endMin: gap.endMin, tracked: false } });

  async function addSleep(s: SleepSuggestion) {
    setError(null);
    try {
      const labelId = sleepLabel?.id ?? (await repos.labels.create(SLEEP, SLEEP_COLOR)).id;
      await repos.days.saveTask({ date: s.date, labelId, startMin: s.startMin, endMin: s.endMin, tracked: false });
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  const editSleep = (s: SleepSuggestion) =>
    setEditing({
      date: s.date,
      title: SLEEP,
      prefill: { labelId: sleepLabel?.id ?? '', startMin: s.startMin, endMin: s.endMin, tracked: false },
      newLabel: sleepLabel ? undefined : SLEEP,
    });

  return (
    <section>
      {header}
      <p className="unknown-total">{unknownMin > 0 ? <strong>{formatDuration(unknownMin)}</strong> : 'None.'}</p>

      <SleepCard state={sleep} onAdd={addSleep} onEdit={editSleep} onAllow={() => void getPhoneUse()?.openSettings()} />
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
            meta={formatDuration(t.endMin - t.startMin)}
            onClick={() => setEditing({ date: t.date, task: t })}
          />
        )}
        renderGap={(gap) => (gap.past ? <UnknownRow gap={gap} onClick={() => fill(gap)} /> : null)}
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
          <span>Find it from when your phone was locked.</span>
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

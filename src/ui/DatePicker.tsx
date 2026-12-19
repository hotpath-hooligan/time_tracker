import { format, parseISO } from 'date-fns';
import { createContext, use, useState, type CSSProperties } from 'react';
import { DayButton, DayPicker, type DayButtonProps } from 'react-day-picker';
import { toISODate } from '../domain/time';
import type { ISODate } from '../domain/types';
import { ChevronLeftIcon, ChevronRightIcon } from './icons';
import { Modal } from './Modal';
import { useToday } from './useToday';

/** How full each day's ring is, 0 to 1. A day that isn't in it has no ring. */
type Rings = ReadonlyMap<ISODate, number>;

const RingsContext = createContext<Rings | undefined>(undefined);

/** A day of the calendar, with its ring (FR-13.8). */
function RingedDay(props: DayButtonProps) {
  const full = use(RingsContext)?.get(props.day.isoDate);
  if (full === undefined) return <DayButton {...props} />;
  return (
    <DayButton
      {...props}
      className={`${props.className ?? ''} ringed${full === 1 ? ' full' : ''}`}
      style={{ ...props.style, '--full': full } as CSSProperties}
      aria-label={`${props['aria-label']}, ${full === 1 ? 'full' : `${Math.round(full * 100)}%`}`}
    />
  );
}

interface SheetProps {
  /** Names the dialog for screen readers. */
  title: string;
  value: ISODate;
  /** Days before this one can't be picked. */
  min?: ISODate;
  rings?: Rings;
  onMonthChange?: (month: Date) => void;
  onPick: (date: ISODate) => void;
  onClose: () => void;
}

/** A month calendar in a sheet. A tap on a day picks it. */
export function DatePickerSheet({ title, value, min, rings, onMonthChange, onPick, onClose }: SheetProps) {
  const today = useToday();
  const selected = parseISO(value);
  return (
    <Modal title={title} hideTitle onClose={onClose} className="picker-sheet">
      <RingsContext value={rings}>
        <DayPicker
          className="calendar"
          mode="single"
          required
          selected={selected}
          defaultMonth={selected}
          onMonthChange={onMonthChange}
          today={parseISO(today)}
          // Not onSelect: in a required single selection, a tap on the chosen day doesn't call it.
          onDayClick={(day, modifiers) => !modifiers.disabled && onPick(toISODate(day))}
          disabled={min ? { before: parseISO(min) } : undefined}
          weekStartsOn={1}
          showOutsideDays
          fixedWeeks
          navLayout="around"
          animate
          autoFocus
          formatters={{ formatWeekdayName: (day) => format(day, 'EEEEE') }}
          components={{
            DayButton: RingedDay,
            Chevron: ({ orientation }) => (orientation === 'left' ? <ChevronLeftIcon /> : <ChevronRightIcon />),
          }}
        />
      </RingsContext>
    </Modal>
  );
}

interface FieldProps {
  label: string;
  value: ISODate;
  min?: ISODate;
  onChange: (date: ISODate) => void;
}

/** A form field that shows a date and opens the calendar. */
export function DateField({ label, value, min, onChange }: FieldProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <label>
        {label}
        <button type="button" className="field-button" onClick={() => setOpen(true)}>
          {format(parseISO(value), 'd MMM yyyy')}
        </button>
      </label>
      {open && (
        <DatePickerSheet
          title={label}
          value={value}
          min={min}
          onPick={(date) => {
            setOpen(false);
            onChange(date);
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

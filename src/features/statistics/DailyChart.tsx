import { Bar, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatDuration } from '../../domain/time';

export interface DailyRow {
  /** Short axis label, e.g. "7 Dec". */
  day: string;
  focusH: number;
  /** 7-day average in hours; null before a full week of history. */
  averageH: number | null;
}

/**
 * FR-9.9: focus per day with the 7-day average as a trend line, so a rising line shows focus
 * time growing. `description` completes the accessible label. Default export for React.lazy.
 */
export default function DailyChart({ rows, color, description }: { rows: DailyRow[]; color: string; description: string }) {
  return (
    <div className="chart" role="img" aria-label={`Focus hours per day and 7-day average, ${description}`}>
      <ResponsiveContainer width="100%" height={220}>
        <ComposedChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: -16 }}>
          <XAxis dataKey="day" stroke="var(--muted)" fontSize={11} interval="preserveStartEnd" minTickGap={16} />
          <YAxis tickFormatter={(h: number) => `${h}h`} stroke="var(--muted)" fontSize={11} allowDecimals={false} />
          <Tooltip
            formatter={(v) => (v === null ? '–' : formatDuration(Number(v) * 60))}
            contentStyle={{ background: 'var(--surface)', boxShadow: 'var(--shadow-lg)', border: '1px solid var(--border)', borderRadius: 8 }}
          />
          <Legend wrapperStyle={{ fontSize: 12 }} formatter={(v) => <span style={{ color: 'var(--muted)' }}>{v}</span>} />
          <Bar dataKey="focusH" name="Focused" fill={color} radius={[3, 3, 0, 0]} />
          <Line
            dataKey="averageH"
            name="7-day average"
            type="monotone"
            stroke="var(--fg)"
            strokeWidth={2}
            dot={false}
            connectNulls={false}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

import { Bar, BarChart, Cell, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatDuration } from '../../domain/time';

export interface ChartRow {
  name: string;
  color: string;
  focusH: number;
  scheduledH: number;
}

/** FR-9.2: focus vs scheduled hours per label. `period` completes the description, e.g. "last 7 days". Default export for React.lazy. */
export default function LabelChart({ rows, period }: { rows: ChartRow[]; period: string }) {
  const height = 48 + rows.length * 56;
  return (
    <div className="chart" role="img" aria-label={`Focused and scheduled hours per label, ${period}`}>
      <ResponsiveContainer width="100%" height={height}>
        <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 12, bottom: 0, left: 0 }} barGap={2}>
          <XAxis type="number" tickFormatter={(h: number) => `${h}h`} stroke="var(--muted)" fontSize={12} />
          <YAxis type="category" dataKey="name" width={96} stroke="var(--muted)" fontSize={12} />
          <Tooltip
            formatter={(v) => formatDuration(Number(v) * 60)}
            contentStyle={{ background: 'var(--surface)', boxShadow: 'var(--shadow-lg)', border: '1px solid var(--border)', borderRadius: 8 }}
          />
          <Legend wrapperStyle={{ fontSize: 12 }} formatter={(v) => <span style={{ color: 'var(--muted)' }}>{v}</span>} />
          <Bar dataKey="scheduledH" name="Scheduled" fill="var(--surface-2)" radius={[0, 4, 4, 0]} />
          <Bar dataKey="focusH" name="Focused" radius={[0, 4, 4, 0]} fill="var(--accent)">
            {rows.map((r) => (
              <Cell key={r.name} fill={r.color} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

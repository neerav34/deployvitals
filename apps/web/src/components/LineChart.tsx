import type { MetricName } from '@/ingest/validate.ts';
import type { Point } from '@/stats/queries.ts';
import { formatValue, THRESHOLDS } from '@/stats/thresholds.ts';

const W = 720;
const H = 220;
const PAD = { l: 56, r: 12, t: 12, b: 28 };

/** p75 line with the "good" and "poor" thresholds; gaps where a period has no data. A data table follows for screen readers. */
export function LineChart({ points, metric, hourly }: { points: Point[]; metric: MetricName; hourly: boolean }) {
  const [good, poor] = THRESHOLDS[metric];
  const values = points.map((p) => p.p75).filter((v): v is number => v !== null);
  const max = Math.max(good * 1.2, ...values.map((v) => v * 1.1));
  const x = (i: number) => PAD.l + (points.length <= 1 ? 0 : (i / (points.length - 1)) * (W - PAD.l - PAD.r));
  const y = (v: number) => PAD.t + (1 - v / max) * (H - PAD.t - PAD.b);
  const label = (t: string) => (hourly ? `${t.slice(11, 13)}:00` : t.slice(5));

  const segments: string[] = [];
  let current = '';
  points.forEach((p, i) => {
    if (p.p75 === null) {
      if (current) segments.push(current);
      current = '';
    } else current += `${current ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.p75).toFixed(1)}`;
  });
  if (current) segments.push(current);
  const every = Math.ceil(points.length / 8);

  return (
    <figure style={{ margin: 0 }}>
      <svg className="chart panel" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`p75 ${metric} over time; ${values.length} of ${points.length} periods have data`} style={{ width: '100%', height: 'auto', padding: 0 }}>
        {[good, poor].filter((v) => v < max).map((v, i) => (
          <g key={v}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} stroke={i === 0 ? 'var(--good)' : 'var(--poor)'} strokeDasharray="4 4" />
            <text x={PAD.l - 6} y={y(v) + 4} textAnchor="end">{formatValue(metric, v)}</text>
          </g>
        ))}
        {segments.map((d) => <path key={d} d={d} fill="none" stroke="var(--accent)" strokeWidth={2} />)}
        {points.map((p, i) =>
          p.p75 === null ? null : (
            <circle key={p.t} cx={x(i)} cy={y(p.p75)} r={3} fill="var(--accent)">
              <title>{`${label(p.t)}: p75 ${formatValue(metric, p.p75)} (n=${p.n})`}</title>
            </circle>
          ),
        )}
        {points.map((p, i) => (i % every === 0 ? <text key={p.t} x={x(i)} y={H - 8} textAnchor={i === points.length - 1 ? 'end' : 'middle'}>{label(p.t)}</text> : null))}
      </svg>
      <details>
        <summary className="muted">Show data table</summary>
        <table>
          <thead><tr><th>{hourly ? 'Hour (UTC)' : 'Day (UTC)'}</th><th className="num">p75</th><th className="num">Samples</th></tr></thead>
          <tbody>{points.map((p) => <tr key={p.t}><td>{label(p.t)}</td><td className="num">{formatValue(metric, p.p75)}</td><td className="num">{p.n}</td></tr>)}</tbody>
        </table>
      </details>
    </figure>
  );
}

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
  // Area under each segment: the segment, then down to the x-axis and back.
  const base = (H - PAD.b).toFixed(1);
  const areas = segments.map((d) => {
    const xs = [...d.matchAll(/[ML]([\d.]+),/g)].map((m) => m[1]);
    return `${d}L${xs.at(-1)},${base}L${xs[0]},${base}Z`;
  });
  const every = Math.ceil(points.length / 8);

  return (
    <figure style={{ margin: 0 }}>
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`p75 ${metric} over time; ${values.length} of ${points.length} periods have data`} style={{ width: '100%', height: 'auto', padding: 0 }}>
        {[good, poor].filter((v) => v < max).map((v, i) => (
          <g key={v}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} stroke={i === 0 ? 'var(--good)' : 'var(--poor)'} strokeDasharray="4 4" />
            <text x={PAD.l - 6} y={y(v) + 4} textAnchor="end">{formatValue(metric, v)}</text>
          </g>
        ))}
        <defs>
          <linearGradient id="dv-line" x1="0" x2="1"><stop offset="0" stopColor="#8b7bff" /><stop offset="1" stopColor="#22d3ee" /></linearGradient>
          <linearGradient id="dv-area" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#8b7bff" stopOpacity=".35" /><stop offset="1" stopColor="#8b7bff" stopOpacity="0" /></linearGradient>
        </defs>
        {areas.map((d) => <path key={`a${d}`} className="area" d={d} fill="url(#dv-area)" />)}
        {segments.map((d) => <path key={d} className="line" d={d} pathLength={1} fill="none" stroke="url(#dv-line)" strokeWidth={2.5} strokeLinejoin="round" />)}
        {points.map((p, i) =>
          p.p75 === null ? null : (
            <circle key={p.t} cx={x(i)} cy={y(p.p75)} r={3.5} fill="#0d1322" stroke="#a9b8ff" strokeWidth={2} style={{ '--i': i } as React.CSSProperties}>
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

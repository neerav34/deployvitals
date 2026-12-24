import type { MetricName } from '@/ingest/validate.ts';
import type { Rating } from '@/stats/thresholds.ts';
import { formatValue, THRESHOLDS } from '@/stats/thresholds.ts';

/** Ring that fills to the value's position on a 0 … 1.3×"poor" scale, coloured by rating. Decorative: the value is also text. */
export function Gauge({ metric, value, rating, size = 96, label = true }: { metric: MetricName; value: number | null; rating: Rating | null; size?: number; label?: boolean }) {
  const poor = THRESHOLDS[metric][1];
  const frac = value === null ? 0 : Math.min(1, Math.max(0.04, value / (poor * 1.3)));
  const text = formatValue(metric, value);
  return (
    <svg className={`gauge c-${rating ?? 'none'}`} width={size} height={size} viewBox="0 0 100 100" aria-hidden="true">
      <circle className="track" cx="50" cy="50" r="42" fill="none" strokeWidth="8" />
      <circle
        className="arc" cx="50" cy="50" r="42" fill="none" stroke="currentColor" strokeWidth="8" strokeLinecap="round"
        pathLength={100} transform="rotate(-90 50 50)" style={{ '--off': 100 - frac * 100 } as React.CSSProperties}
      />
      {label && <text x="50" y="55" textAnchor="middle" fontSize={text.length > 6 ? 15 : 18}>{text}</text>}
    </svg>
  );
}

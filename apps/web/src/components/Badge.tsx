import type { Verdict } from '@/stats/compare.ts';
import type { Rating } from '@/stats/thresholds.ts';

const LABEL: Record<Rating | Verdict, string> = {
  good: 'Good',
  'needs-improvement': 'Needs improvement',
  poor: 'Poor',
  regressed: 'Regressed',
  improved: 'Improved',
  no_change: 'No significant change',
  insufficient_data: 'Not enough data',
};

// Text label, not just colour, so the meaning survives colour blindness and screen readers.
export function Badge({ value }: { value: Rating | Verdict | null }) {
  return <span className={`badge ${value ?? 'none'}`}>{value ? LABEL[value] : 'No data'}</span>;
}

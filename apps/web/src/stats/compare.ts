import type { MetricName } from '../ingest/validate.ts';
import { type BucketCount, percentileFromBuckets } from './buckets.ts';
import { mannWhitney } from './mannwhitney.ts';

export const MIN_SAMPLES = 100;
export const FAMILY_ALPHA = 0.01;
export const MIN_RELATIVE_CHANGE = 0.1;
/** Smallest p75 change worth flagging, so a 0 -> 0.002 CLS change or a 3 ms TTFB change isn't called a regression. */
export const MIN_ABSOLUTE_CHANGE: Record<MetricName, number> = { LCP: 50, FCP: 50, TTFB: 50, INP: 20, CLS: 0.01 };

export type Verdict = 'regressed' | 'improved' | 'no_change' | 'insufficient_data';

export interface PageComparison {
  path: string;
  base: { p75: number | null; n: number };
  head: { p75: number | null; n: number };
  deltaPct: number | null;
  pValue: number | null;
  verdict: Verdict;
}

export interface CompareRow {
  path: string;
  side: 'base' | 'head';
  bucket: number;
  count: number;
}

const ORDER: Record<Verdict, number> = { regressed: 0, improved: 1, no_change: 2, insufficient_data: 3 };

/**
 * Per page: p75 for each release, Mann-Whitney p-value, and a verdict. A page is flagged only when both sides have
 * >= MIN_SAMPLES values, p < FAMILY_ALPHA / m (Bonferroni across the m pages tested, so testing 50 pages doesn't
 * produce false alarms by chance), the p75 moved by >= 10% and >= the metric's absolute minimum, and the test's
 * direction agrees with the p75 direction.
 */
export function comparePages(metric: MetricName, rows: CompareRow[]): PageComparison[] {
  const byPath = new Map<string, { base: BucketCount[]; head: BucketCount[] }>();
  for (const r of rows) {
    const entry = byPath.get(r.path) ?? { base: [], head: [] };
    entry[r.side].push({ bucket: r.bucket, count: r.count });
    byPath.set(r.path, entry);
  }
  const n = (b: BucketCount[]) => b.reduce((s, x) => s + x.count, 0);
  const testable = [...byPath.values()].filter((e) => n(e.base) >= MIN_SAMPLES && n(e.head) >= MIN_SAMPLES).length;
  const threshold = FAMILY_ALPHA / Math.max(1, testable);

  const pages = [...byPath].map(([path, { base, head }]): PageComparison => {
    const b = { p75: percentileFromBuckets(metric, base, 0.75), n: n(base) };
    const h = { p75: percentileFromBuckets(metric, head, 0.75), n: n(head) };
    const deltaPct = b.p75 !== null && h.p75 !== null && b.p75 > 0 ? (h.p75 - b.p75) / b.p75 : null;
    if (b.n < MIN_SAMPLES || h.n < MIN_SAMPLES) return { path, base: b, head: h, deltaPct, pValue: null, verdict: 'insufficient_data' };
    const test = mannWhitney(base, head)!;
    const delta = h.p75! - b.p75!;
    const bigEnough = Math.abs(delta) >= Math.max(MIN_RELATIVE_CHANGE * b.p75!, MIN_ABSOLUTE_CHANGE[metric]);
    const consistent = delta > 0 === test.headLarger;
    const verdict: Verdict = test.p < threshold && bigEnough && consistent ? (delta > 0 ? 'regressed' : 'improved') : 'no_change';
    return { path, base: b, head: h, deltaPct, pValue: test.p, verdict };
  });
  return pages.sort((x, y) => ORDER[x.verdict] - ORDER[y.verdict] || (y.deltaPct ?? 0) - (x.deltaPct ?? 0));
}

import { describe, expect, it } from 'vitest';
import { bucketOf } from '../src/stats/buckets.ts';
import { type CompareRow, comparePages, MIN_SAMPLES } from '../src/stats/compare.ts';
import { mannWhitney } from '../src/stats/mannwhitney.ts';
import { rating } from '../src/stats/thresholds.ts';

// Reference values from scipy 1.17.1: mannwhitneyu(head, base, alternative='two-sided', method='asymptotic', use_continuity=True)
const SCIPY: { base: Record<number, number>; head: Record<number, number>; u: number; p: number }[] = [
  { base: { 1: 3, 2: 5, 3: 2 }, head: { 2: 4, 3: 6, 4: 3 }, u: 106.0, p: 0.007940909479105166 },
  { base: { 10: 50, 11: 30, 12: 20 }, head: { 10: 48, 11: 32, 12: 20 }, u: 5080.0, p: 0.8326002001714521 },
  { base: { 5: 1 }, head: { 5: 1, 6: 1 }, u: 1.5, p: 1.0 },
  {
    base: { 100: 40, 101: 7, 102: 1, 103: 17, 104: 15, 105: 14, 106: 8, 107: 6, 108: 34, 109: 5, 110: 37, 111: 27, 112: 2, 113: 1, 114: 5, 115: 13, 116: 14, 117: 32, 118: 38, 119: 1, 120: 35, 121: 12, 122: 34, 123: 26, 124: 14, 125: 28, 126: 37, 127: 17, 129: 10 },
    head: { 103: 27, 104: 21, 105: 17, 106: 9, 107: 13, 108: 21, 109: 6, 110: 5, 111: 24, 112: 6, 113: 22, 114: 22, 115: 38, 116: 16, 117: 2, 118: 29, 119: 34, 120: 7, 121: 24, 122: 5, 123: 35, 124: 18, 125: 40, 126: 39, 127: 23, 128: 36, 129: 12, 130: 4, 131: 2, 132: 14 },
    u: 178198.0,
    p: 3.323310855181863e-7,
  },
  {
    base: { 100: 18, 101: 5, 102: 14, 103: 6, 104: 24, 105: 17, 106: 29, 107: 40, 108: 23, 109: 10, 110: 23, 111: 22, 112: 13, 113: 17, 114: 4, 115: 38, 116: 40, 117: 10, 118: 34, 119: 15, 120: 10, 121: 29, 122: 24, 123: 17, 124: 40, 125: 35, 126: 14, 127: 20, 128: 3, 129: 14 },
    head: { 103: 2, 104: 20, 105: 25, 106: 17, 107: 4, 108: 13, 109: 36, 110: 20, 111: 13, 112: 31, 113: 25, 114: 29, 115: 9, 116: 16, 117: 8, 118: 15, 119: 35, 120: 34, 121: 16, 122: 37, 123: 27, 124: 37, 125: 25, 126: 23, 127: 14, 128: 8, 129: 32, 130: 31, 131: 5, 132: 3 },
    u: 222965.0,
    p: 9.471948024112352e-10,
  },
];
const toBuckets = (o: Record<number, number>) => Object.entries(o).map(([bucket, count]) => ({ bucket: Number(bucket), count }));

describe('mannWhitney on histogram buckets', () => {
  it.each(SCIPY.map((c, i) => [i, c] as const))('matches scipy, case %i', (_i, c) => {
    const r = mannWhitney(toBuckets(c.base), toBuckets(c.head))!;
    expect(r.u).toBe(c.u);
    expect(Math.abs(r.p - c.p) / c.p).toBeLessThan(1e-5); // relative: holds down to p ~ 1e-9
  });

  it('returns null when a side is empty, and p = 1 when every value ties', () => {
    expect(mannWhitney([], toBuckets({ 1: 5 }))).toBeNull();
    expect(mannWhitney(toBuckets({ 7: 10 }), toBuckets({ 7: 10 }))!.p).toBe(1);
  });
});

// Build compare rows for a page from raw values, the way the database would return them.
function rows(path: string, side: 'base' | 'head', values: number[]): CompareRow[] {
  const counts = new Map<number, number>();
  for (const v of values) counts.set(bucketOf('INP', v), (counts.get(bucketOf('INP', v)) ?? 0) + 1);
  return [...counts].map(([bucket, count]) => ({ path, side, bucket, count }));
}
const spread = (n: number, center: number) => Array.from({ length: n }, (_, i) => center * (0.5 + i / n)); // deterministic

describe('comparePages verdicts', () => {
  it('flags a clear INP regression and sorts it first', () => {
    const result = comparePages('INP', [
      ...rows('/same', 'base', spread(400, 150)),
      ...rows('/same', 'head', spread(400, 150)),
      ...rows('/slow', 'base', spread(400, 150)),
      ...rows('/slow', 'head', spread(400, 300)),
    ]);
    expect(result.map((p) => [p.path, p.verdict])).toEqual([
      ['/slow', 'regressed'],
      ['/same', 'no_change'],
    ]);
    expect(result[0]!.deltaPct!).toBeGreaterThan(0.9);
  });

  it('flags an improvement', () => {
    const [page] = comparePages('INP', [...rows('/p', 'base', spread(300, 400)), ...rows('/p', 'head', spread(300, 200))]);
    expect(page!.verdict).toBe('improved');
  });

  it(`says insufficient_data below ${MIN_SAMPLES} samples per side, even for a huge change`, () => {
    const [page] = comparePages('INP', [...rows('/p', 'base', spread(MIN_SAMPLES - 1, 100)), ...rows('/p', 'head', spread(500, 900))]);
    expect(page!.verdict).toBe('insufficient_data');
    expect(page!.pValue).toBeNull();
  });

  it('does not flag a statistically significant but tiny change (below 10% / 20 ms)', () => {
    const [page] = comparePages('INP', [...rows('/p', 'base', spread(20_000, 150)), ...rows('/p', 'head', spread(20_000, 158))]);
    expect(page!.pValue!).toBeLessThan(0.01);
    expect(page!.verdict).toBe('no_change');
  });
});

describe('rating', () => {
  it('uses the web.dev boundaries (inclusive on the good side)', () => {
    expect(rating('INP', 200)).toBe('good');
    expect(rating('INP', 201)).toBe('needs-improvement');
    expect(rating('INP', 501)).toBe('poor');
    expect(rating('CLS', 0.1)).toBe('good');
  });
});

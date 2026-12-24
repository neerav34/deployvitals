// M5 benchmark: how well does the release comparison (src/stats/compare.ts) tell real slowdowns from noise?
// Each trial simulates one release comparison of PAGES pages. In A/A trials both releases draw from the same
// distribution; in A/B trials one page's values are all multiplied by (1 + slowdown). We count:
//   false alarm  = a trial where any unchanged page is flagged (regressed or improved)
//   detection    = the slowed page is flagged as regressed
// and do the same for a naive rule ("flag if p75 moved >= 10%") to show why the statistical test is there.
// Values are SIMULATED (see scripts/sim.ts); this measures the decision rule, not real traffic.
// Usage: node scripts/bench-detection.ts [trials]   (default 300) -> prints a markdown report
import type { MetricName } from '../src/ingest/validate.ts';
import { bucketOf, percentileFromBuckets } from '../src/stats/buckets.ts';
import { type CompareRow, comparePages, MIN_ABSOLUTE_CHANGE, MIN_RELATIVE_CHANGE } from '../src/stats/compare.ts';
import { rng, sample } from './sim.ts';

const TRIALS = Number(process.argv[2] ?? 300);
const PAGES = 10;
const SIZES = [100, 500, 2000]; // page views per page per release
const SLOWDOWNS = [0, 0.05, 0.1, 0.2, 0.3];
const METRICS: MetricName[] = ['LCP', 'INP'];

function sideRows(metric: MetricName, path: string, side: 'base' | 'head', n: number, factor: number, r: () => number): CompareRow[] {
  const counts = new Map<number, number>();
  for (let i = 0; i < n; i++) {
    const b = bucketOf(metric, sample(metric, r) * factor);
    counts.set(b, (counts.get(b) ?? 0) + 1);
  }
  return [...counts].map(([bucket, count]) => ({ path, side, bucket, count }));
}

function naiveFlag(metric: MetricName, rows: CompareRow[], path: string): boolean {
  const p75 = (side: 'base' | 'head') =>
    percentileFromBuckets(metric, rows.filter((x) => x.path === path && x.side === side), 0.75)!;
  const base = p75('base');
  const delta = p75('head') - base;
  return Math.abs(delta) >= Math.max(MIN_RELATIVE_CHANGE * base, MIN_ABSOLUTE_CHANGE[metric]);
}

const pct = (k: number) => `${((100 * k) / TRIALS).toFixed(1)}%`;
const lines = [
  `Trials per row: ${TRIALS}; pages per comparison: ${PAGES} (page 0 slowed in A/B rows, pages 1-${PAGES - 1} unchanged).`,
  '',
  '| metric | page views / page / release | slowdown | detected (deployvitals) | false alarm (deployvitals) | detected (naive p75 >= 10%) | false alarm (naive) |',
  '|---|---|---|---|---|---|---|',
];
const t0 = performance.now();
for (const metric of METRICS) {
  for (const n of SIZES) {
    for (const slow of SLOWDOWNS) {
      let hit = 0, fa = 0, naiveHit = 0, naiveFa = 0;
      for (let t = 0; t < TRIALS; t++) {
        const r = rng(t * 7919 + n * 31 + Math.round(slow * 1000));
        const rows: CompareRow[] = [];
        for (let p = 0; p < PAGES; p++) {
          rows.push(...sideRows(metric, `/p${p}`, 'base', n, 1, r));
          rows.push(...sideRows(metric, `/p${p}`, 'head', n, p === 0 ? 1 + slow : 1, r));
        }
        const result = comparePages(metric, rows);
        const flagged = (p: string) => result.find((x) => x.path === p)!.verdict;
        // In A/A rows page 0 is unchanged too, so it counts towards false alarms.
        const unchanged = Array.from({ length: PAGES }, (_, p) => `/p${p}`).filter((p) => slow === 0 || p !== '/p0');
        if (slow > 0 && flagged('/p0') === 'regressed') hit++;
        if (unchanged.some((p) => flagged(p) === 'regressed' || flagged(p) === 'improved')) fa++;
        if (slow > 0 && naiveFlag(metric, rows, '/p0')) naiveHit++;
        if (unchanged.some((p) => naiveFlag(metric, rows, p))) naiveFa++;
      }
      const d = (k: number) => (slow === 0 ? '-' : pct(k));
      lines.push(`| ${metric} | ${n} | ${slow === 0 ? 'none (A/A)' : `+${slow * 100}%`} | ${d(hit)} | ${pct(fa)} | ${d(naiveHit)} | ${pct(naiveFa)} |`);
    }
  }
}
console.log(lines.join('\n'));
console.log(`\nRan in ${((performance.now() - t0) / 1000).toFixed(1)} s on Node ${process.versions.node}.`);

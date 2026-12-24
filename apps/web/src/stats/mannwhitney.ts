import type { BucketCount } from './buckets.ts';

// Complementary error function, Numerical Recipes erfcc: fractional error < 1.2e-7 everywhere, including the far
// tail, which matters because Bonferroni pushes the significance threshold down to ~1e-4 and below.
function erfc(x: number): number {
  const z = Math.abs(x);
  const t = 1 / (1 + 0.5 * z);
  const r =
    t *
    Math.exp(
      -z * z - 1.26551223 +
        t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))),
    );
  return x >= 0 ? r : 2 - r;
}

export interface MannWhitneyResult {
  /** U statistic of the head sample (same as scipy's `statistic` with head passed first). */
  u: number;
  /** Two-sided p-value: normal approximation with tie and continuity corrections. */
  p: number;
  /** True when head values tend to be larger (slower) than base values. */
  headLarger: boolean;
  nBase: number;
  nHead: number;
}

/**
 * Mann-Whitney U test computed straight from histogram buckets: each bucket is one tie group, so no raw values are
 * needed. Matches scipy.stats.mannwhitneyu(head, base, method='asymptotic', use_continuity=True).
 */
export function mannWhitney(base: BucketCount[], head: BucketCount[]): MannWhitneyResult | null {
  const groups = new Map<number, [number, number]>();
  for (const b of base) groups.set(b.bucket, [(groups.get(b.bucket)?.[0] ?? 0) + b.count, groups.get(b.bucket)?.[1] ?? 0]);
  for (const h of head) groups.set(h.bucket, [groups.get(h.bucket)?.[0] ?? 0, (groups.get(h.bucket)?.[1] ?? 0) + h.count]);
  const ordered = [...groups].sort((x, y) => x[0] - y[0]);

  let nBase = 0;
  let nHead = 0;
  let rankSumHead = 0;
  let tieTerm = 0;
  let seen = 0;
  for (const [, [a, h]] of ordered) {
    const t = a + h;
    rankSumHead += h * (seen + (t + 1) / 2); // every value in a tie group gets the group's average rank
    tieTerm += t ** 3 - t;
    seen += t;
    nBase += a;
    nHead += h;
  }
  if (nBase === 0 || nHead === 0) return null;

  const n = nBase + nHead;
  const u = rankSumHead - (nHead * (nHead + 1)) / 2;
  const mean = (nBase * nHead) / 2;
  const variance = ((nBase * nHead) / 12) * (n + 1 - tieTerm / (n * (n - 1)));
  if (variance <= 0) return { u, p: 1, headLarger: false, nBase, nHead }; // every value tied
  const uMax = Math.max(u, nBase * nHead - u);
  const z = (uMax - mean - 0.5) / Math.sqrt(variance);
  return { u, p: Math.min(1, erfc(z / Math.SQRT2)), headLarger: u > mean, nBase, nHead };
}

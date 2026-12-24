import { describe, expect, it } from 'vitest';
import { ALPHA, bucketOf, bucketValue, exactPercentile, percentileFromBuckets, ZERO_BUCKET } from '../src/stats/buckets.ts';

// Small deterministic PRNG so failures are reproducible.
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('bucketOf / bucketValue', () => {
  it('reads every value back within ALPHA relative error (100k random values, 1 ms .. 120 s)', () => {
    const r = rng(1);
    let worst = 0;
    for (let i = 0; i < 100_000; i++) {
      const x = Math.exp(r() * Math.log(120_000)); // log-uniform over the whole range
      if (x < 1) continue;
      const back = bucketValue('LCP', bucketOf('LCP', x));
      worst = Math.max(worst, Math.abs(back - x) / x);
    }
    expect(worst).toBeLessThanOrEqual(ALPHA * (1 + 1e-9));
  });

  it('is exact-safe at bucket boundaries (powers of gamma)', () => {
    for (let i = 0; i < 600; i += 7) {
      const x = ((1 + ALPHA) / (1 - ALPHA)) ** i;
      const back = bucketValue('INP', bucketOf('INP', x));
      expect(Math.abs(back - x) / x).toBeLessThanOrEqual(ALPHA * (1 + 1e-9));
    }
  });

  it('puts sub-unit values in the zero bucket, and scales CLS by 1000', () => {
    expect(bucketOf('TTFB', 0.4)).toBe(ZERO_BUCKET);
    expect(bucketValue('TTFB', ZERO_BUCKET)).toBe(0);
    expect(bucketOf('CLS', 0)).toBe(ZERO_BUCKET);
    expect(bucketOf('CLS', 0.0005)).toBe(ZERO_BUCKET);
    const cls = bucketValue('CLS', bucketOf('CLS', 0.1));
    expect(Math.abs(cls - 0.1) / 0.1).toBeLessThanOrEqual(ALPHA);
  });

  it('fits the largest allowed values in a Postgres smallint', () => {
    expect(bucketOf('LCP', 120_000)).toBeLessThan(32_767);
    expect(bucketOf('CLS', 100)).toBeLessThan(32_767);
  });
});

describe('percentileFromBuckets', () => {
  it('matches the exact nearest-rank percentile within ALPHA on skewed data', () => {
    const r = rng(7);
    const values = Array.from({ length: 5000 }, () => Math.exp(Math.log(2500) + 0.6 * Math.sqrt(-2 * Math.log(r())) * Math.cos(2 * Math.PI * r())));
    const counts = new Map<number, number>();
    for (const v of values) counts.set(bucketOf('LCP', v), (counts.get(bucketOf('LCP', v)) ?? 0) + 1);
    const buckets = [...counts].map(([bucket, count]) => ({ bucket, count }));
    for (const q of [0.5, 0.75, 0.95, 0.99]) {
      const exact = exactPercentile(values, q)!;
      const approx = percentileFromBuckets('LCP', buckets, q)!;
      expect(Math.abs(approx - exact) / exact).toBeLessThanOrEqual(ALPHA * (1 + 1e-9));
    }
  });

  it('handles empty input, a single bucket and unsorted input', () => {
    expect(percentileFromBuckets('LCP', [], 0.75)).toBeNull();
    expect(exactPercentile([], 0.75)).toBeNull();
    const one = percentileFromBuckets('LCP', [{ bucket: bucketOf('LCP', 1000), count: 3 }], 0.75)!;
    expect(Math.abs(one - 1000) / 1000).toBeLessThanOrEqual(ALPHA);
    const b = [{ bucket: bucketOf('LCP', 3000), count: 1 }, { bucket: bucketOf('LCP', 100), count: 3 }];
    expect(percentileFromBuckets('LCP', b, 0.75)! < 200).toBe(true); // 3 of 4 values are ~100
    expect(percentileFromBuckets('LCP', b, 1)! > 2900).toBe(true);
  });
});

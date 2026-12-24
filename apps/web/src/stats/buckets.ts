import type { MetricName } from '../ingest/validate.ts';

/**
 * Log-scale histogram buckets (the DDSketch mapping). A value x >= 1 unit goes to bucket ceil(log_γ x), which covers
 * (γ^(i-1), γ^i]. The bucket's representative value 2γ^i/(γ+1) is within ALPHA relative error of every value in it,
 * so any percentile read from the buckets is within ALPHA of the exact nearest-rank percentile.
 */
export const ALPHA = 0.01;
export const GAMMA = (1 + ALPHA) / (1 - ALPHA);
const LN_GAMMA = Math.log(GAMMA);

/** Values below 1 unit (sub-millisecond times, CLS below 0.001) share one bucket, read back as 0. */
export const ZERO_BUCKET = -1;

// CLS is a unitless score usually between 0 and 1; scale it so 0.001 is one unit and the same buckets apply.
const scale = (metric: MetricName) => (metric === 'CLS' ? 1000 : 1);

export function bucketOf(metric: MetricName, value: number): number {
  const x = value * scale(metric);
  return x < 1 ? ZERO_BUCKET : Math.ceil(Math.log(x) / LN_GAMMA);
}

export function bucketValue(metric: MetricName, bucket: number): number {
  return bucket === ZERO_BUCKET ? 0 : (2 * GAMMA ** bucket) / (GAMMA + 1) / scale(metric);
}

export interface BucketCount {
  bucket: number;
  count: number;
}

/** Nearest-rank percentile (q in (0, 1]) from bucket counts, or null when there is no data. */
export function percentileFromBuckets(metric: MetricName, buckets: BucketCount[], q: number): number | null {
  const sorted = [...buckets].sort((a, b) => a.bucket - b.bucket);
  const total = sorted.reduce((s, b) => s + b.count, 0);
  if (total === 0) return null;
  const rank = Math.ceil(q * total);
  let seen = 0;
  for (const b of sorted) {
    seen += b.count;
    if (seen >= rank) return bucketValue(metric, b.bucket);
  }
  return bucketValue(metric, sorted[sorted.length - 1]!.bucket);
}

/** Exact nearest-rank percentile of raw values: the reference the histogram is measured against. */
export function exactPercentile(values: number[], q: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(q * sorted.length) - 1)]!;
}

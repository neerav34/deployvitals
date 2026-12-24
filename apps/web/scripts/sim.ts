// Seeded simulation helpers shared by the benchmark scripts. Values are SIMULATED, shaped like typical web vitals.
import type { MetricName } from '../src/ingest/validate.ts';

export function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const normal = (r: () => number) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

// median, sigma, share of exact zeros
export const SHAPES: Record<MetricName, [number, number, number]> = {
  LCP: [2400, 0.6, 0],
  INP: [180, 0.9, 0],
  CLS: [0.06, 1.0, 0.45],
  FCP: [1500, 0.6, 0],
  TTFB: [600, 0.7, 0],
};
const MAX: Record<MetricName, number> = { LCP: 120_000, INP: 60_000, CLS: 100, FCP: 120_000, TTFB: 120_000 };
export function sample(metric: MetricName, r: () => number): number {
  const [median, sigma, zeros] = SHAPES[metric];
  if (r() < zeros) return 0;
  const v = median * Math.exp(sigma * normal(r));
  return Math.min(MAX[metric], metric === 'CLS' ? Math.round(v * 1e4) / 1e4 : Math.round(v * 10) / 10);
}

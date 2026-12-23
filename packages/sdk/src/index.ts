import { onCLS, onFCP, onINP, onLCP, onTTFB } from 'web-vitals/attribution';
import { createReporter, type Payload, type VitalEvent } from './core.js';

export type { Payload, VitalEvent } from './core.js';

export interface InitOptions {
  /** Public site key from the deployvitals dashboard (starts with `dv_`). */
  siteKey: string;
  /** Full URL of your collector's ingest endpoint, e.g. `https://vitals.example.com/api/ingest`. */
  endpoint: string;
  /** Release or commit id of the code running on this page, used to compare deploys. */
  release?: string;
}

let started = false;

function send(endpoint: string, body: string) {
  // text/plain is CORS-safelisted, so no preflight request (which often gets cancelled while a page unloads).
  try {
    if (navigator.sendBeacon?.(endpoint, body)) return;
  } catch {
    // fall through to fetch
  }
  try {
    fetch(endpoint, { method: 'POST', body, keepalive: true, credentials: 'omit' }).catch(() => {});
  } catch {
    // Monitoring must never break the page it monitors.
  }
}

/** Start collecting Core Web Vitals for this page view. Safe to call more than once; only the first call counts. */
export function init(options: InitOptions): void {
  try {
    if (started || typeof window === 'undefined' || !options?.siteKey || !options.endpoint) return;
    started = true;

    const base: Omit<Payload, 'e'> = { k: options.siteKey, p: location.pathname };
    if (options.release) base.r = options.release;

    const reporter = createReporter(
      (e: VitalEvent[]) => send(options.endpoint, JSON.stringify({ ...base, e })),
      () => document.visibilityState === 'hidden',
    );
    const report = reporter.report;
    onLCP(report);
    onINP(report);
    onCLS(report);
    onFCP(report);
    onTTFB(report);

    // web-vitals finalizes its metrics in capture-phase window listeners; this bubble-phase
    // listener runs after them, so one beacon carries the final values.
    addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') reporter.flush();
    });
    addEventListener('pagehide', reporter.flush);
  } catch {
    // Never throw into the host page.
  }
}

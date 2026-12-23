/** Wire format shared with the collector (apps/web validates the same shape). */
export interface VitalEvent {
  /** Metric name. */
  n: 'LCP' | 'INP' | 'CLS' | 'FCP' | 'TTFB';
  /** Value: milliseconds, or unitless for CLS. */
  v: number;
  /** Attribution target: element selector responsible, when web-vitals provides one. */
  t?: string;
}

export interface Payload {
  k: string;
  p: string;
  r?: string;
  e: VitalEvent[];
}

/** The subset of a web-vitals attribution metric we read. */
export interface MetricLike {
  name: VitalEvent['n'];
  value: number;
  /** FCP/TTFB attributions carry none of the target fields, so this is typed loosely and narrowed below. */
  attribution?: object;
}

const MAX_TARGET = 256;

export function toEvent(m: MetricLike): VitalEvent {
  // CLS is a small unitless score; keep 4 decimals. Times are ms; 1 decimal is far below measurement noise.
  const v = m.name === 'CLS' ? Math.round(m.value * 1e4) / 1e4 : Math.round(m.value * 10) / 10;
  const a = m.attribution as { target?: string; interactionTarget?: string; largestShiftTarget?: string } | undefined;
  const t = a && (a.target ?? a.interactionTarget ?? a.largestShiftTarget);
  return t ? { n: m.name, v, t: t.slice(0, MAX_TARGET) } : { n: m.name, v };
}

/**
 * Collects the latest value per metric and sends them as one batch.
 * While the page is visible, values only accumulate. When it becomes hidden, web-vitals finalizes CLS, LCP and INP
 * synchronously inside one event listener; reports arriving while hidden are flushed in a microtask, so that whole
 * group (plus FCP/TTFB already pending) leaves as a single beacon. `flush` also covers the case where nothing new was reported.
 */
export function createReporter(send: (events: VitalEvent[]) => void, isHidden: () => boolean) {
  const pending = new Map<VitalEvent['n'], VitalEvent>();
  let scheduled = false;
  const flush = () => {
    scheduled = false;
    if (pending.size === 0) return;
    send([...pending.values()]);
    pending.clear();
  };
  return {
    report(m: MetricLike) {
      pending.set(m.name, toEvent(m));
      if (isHidden() && !scheduled) {
        scheduled = true;
        queueMicrotask(flush);
      }
    },
    flush,
  };
}

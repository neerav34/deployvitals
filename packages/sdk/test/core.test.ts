import { describe, expect, it, vi } from 'vitest';
import { createReporter, toEvent } from '../src/core';

describe('toEvent', () => {
  it('rounds times to 0.1 ms and CLS to 4 decimals', () => {
    expect(toEvent({ name: 'LCP', value: 1834.26 })).toEqual({ n: 'LCP', v: 1834.3 });
    expect(toEvent({ name: 'CLS', value: 0.123456 })).toEqual({ n: 'CLS', v: 0.1235 });
  });

  it('takes the attribution target for each metric type', () => {
    expect(toEvent({ name: 'LCP', value: 1, attribution: { target: 'img.hero' } }).t).toBe('img.hero');
    expect(toEvent({ name: 'INP', value: 1, attribution: { interactionTarget: 'button#buy' } }).t).toBe('button#buy');
    expect(toEvent({ name: 'CLS', value: 0, attribution: { largestShiftTarget: 'div.ad' } }).t).toBe('div.ad');
    expect(toEvent({ name: 'TTFB', value: 1, attribution: {} })).not.toHaveProperty('t');
  });

  it('truncates very long selectors to 256 chars', () => {
    expect(toEvent({ name: 'INP', value: 1, attribution: { interactionTarget: 'x'.repeat(1000) } }).t).toHaveLength(256);
  });
});

describe('createReporter', () => {
  it('batches while visible and sends one beacon with the latest value per metric on flush', () => {
    const send = vi.fn();
    const r = createReporter(send, () => false);
    r.report({ name: 'LCP', value: 100 });
    r.report({ name: 'INP', value: 40 });
    r.report({ name: 'INP', value: 200 }); // INP grew: only the latest counts
    expect(send).not.toHaveBeenCalled();
    r.flush();
    expect(send).toHaveBeenCalledOnce();
    expect(send.mock.calls[0]![0]).toEqual([{ n: 'LCP', v: 100 }, { n: 'INP', v: 200 }]);
  });

  it('does not send empty batches', () => {
    const send = vi.fn();
    const r = createReporter(send, () => false);
    r.flush();
    r.flush();
    expect(send).not.toHaveBeenCalled();
  });

  it('sends immediately when a metric arrives after the page is hidden', () => {
    const send = vi.fn();
    let hidden = false;
    const r = createReporter(send, () => hidden);
    r.report({ name: 'LCP', value: 100 });
    hidden = true;
    r.flush();
    r.report({ name: 'CLS', value: 0.02 }); // finalized late by web-vitals
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1]![0]).toEqual([{ n: 'CLS', v: 0.02 }]);
  });
});

'use client';

import { useState } from 'react';

// Blocks the main thread on purpose so the click produces a measurable INP with an attribution target.
export function SlowButton({ blockMs }: { blockMs: number }) {
  const [clicks, setClicks] = useState(0);
  return (
    <button
      id="slow-button"
      type="button"
      onClick={() => {
        const end = performance.now() + blockMs;
        while (performance.now() < end) {
          // busy-wait
        }
        setClicks((c) => c + 1);
      }}
    >
      Slow button ({blockMs} ms of main-thread work) - clicked {clicks} times
    </button>
  );
}

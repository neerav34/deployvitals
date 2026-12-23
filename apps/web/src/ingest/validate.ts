import { z } from 'zod';

export const MAX_BODY_BYTES = 8 * 1024;

export const METRICS = ['LCP', 'INP', 'CLS', 'FCP', 'TTFB'] as const;
export type MetricName = (typeof METRICS)[number];

// Values outside these are broken clients or forged data, not real page loads.
const MAX_VALUE: Record<MetricName, number> = { LCP: 120_000, INP: 60_000, CLS: 100, FCP: 120_000, TTFB: 120_000 };

const event = z
  .object({
    n: z.enum(METRICS),
    v: z.number().min(0),
    t: z.string().min(1).max(256).optional(),
  })
  .refine((e) => e.v <= MAX_VALUE[e.n], { message: 'value out of range for metric' });

export const payloadSchema = z.object({
  k: z.string().regex(/^dv_[A-Za-z0-9]{22}$/, 'malformed site key'),
  p: z.string().startsWith('/').max(512),
  r: z
    .string()
    .regex(/^[A-Za-z0-9._-]{1,64}$/, 'release must be 1-64 chars of A-Z a-z 0-9 . _ -')
    .optional(),
  e: z.array(event).min(1).max(10),
});

export type IngestPayload = z.infer<typeof payloadSchema>;

# M6: ingest load test (local)

2026-12-24. `next start` production build and Postgres 17 on the same Apple M1 (8 cores) laptop; app DB pool = 5
connections (`createDb` default). Load from `npx autocannon@8 -d 30 -c 50` POSTing one realistic 5-metric beacon
(`text/plain`, allowed Origin, Chrome UA) to `/api/ingest`, rate limit raised for the run.

| measure | result |
|---|---|
| throughput | 785 beacons/s average (median 797/s) |
| latency | p50 60 ms, p97.5 86 ms, p99 115 ms, max 255 ms |
| requests | 23,593 in 30 s, all 204 |
| stored | 23,593 x 5 = 117,965 new raw rows and +23,593 histogram counts per metric: every beacon accounted for |

Caveats: one machine, one site, one page, so every request updates the same histogram rows and rate-limit row (the
worst case for row-lock contention). Each beacon makes about 6 database round trips, so throughput here is bound by
the 5-connection pool. Not measured: behaviour on Vercel + Neon (network latency per round trip, cold starts).
For scale: 1M page views/month averages 0.4 beacons/s.

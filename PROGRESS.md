# Progress

Use this file to resume work in a new session. Newest entries at the top of each section.

## Current status

**M1 done (2026-12-24), waiting for the author's feedback.** CI green (typecheck, 8 SDK + 28 collector tests,
Playwright e2e, gitleaks). Next: M2, log-bucket histograms and percentile accuracy.

Local environment: Postgres 17 via Homebrew (`brew services start postgresql@17`), databases `deployvitals`,
`deployvitals_test`, `deployvitals_e2e` (the e2e setup creates the last one itself). `apps/web/.env.local` is copied
from `.env.example`.

## Milestones

| # | Slice | Status |
|---|---|---|
| M1 | Workspace, SDK, ingest → raw events, Playwright end-to-end test | **done** |
| M2 | Log-bucket histograms, percentile accuracy | not started |
| M3 | GitHub login, sites, keys, origin allowlist, rate limit | not started |
| M4 | Dashboard with loading, empty and error states, public mode | not started |
| M5 | Release comparison (Mann–Whitney), attribution | not started |
| M6 | Deploy, CI, retention cron, npm publish, load test, results | not started |

## Decisions

- **2026-12-24 M1: tests use real Postgres, not PGlite.** One driver (postgres.js) and one engine for dev, tests,
  CI (service container) and prod.
- **2026-12-24 M1: SDK flushes only on `visibilitychange`, batches in a microtask, `reportAllChanges: true`.** Found by
  tracing real Chromium: `pagehide` fires first during unload (split beacons 3→1), and INP from a click just before
  leaving was lost. See DESIGN.md §5.1.
- **2026-12-24 M1: TypeScript pinned to 6.0.x.** TS 7 is the native compiler and tools (tsup dts, Next) may not support its API yet.
- **2026-12-24 M1: bot filter shipped early** (it was planned for M3); rate limit and path cap are still M3.

- **2026-12-24 Idea chosen: self-hosted Core Web Vitals monitoring with per-release regression detection.**
  Picked over on-call alerting (free hosts sleep, and the durable-timer work overlaps the author's taskq
  project), an idempotency middleware (a library with no app; a similar package exists), a lockfile-risk
  reviewer (Socket and the package managers' built-in cooldowns cover it), a migration lock tester and a
  timetable tool.
- **2026-12-24 Repo:** `neerav34/deployvitals`, private until it's ready to show. Commits use the
  author's identity only (no AI co-author lines), one commit per step.
- **2026-12-24 Stack:** TypeScript, npm workspaces, Next.js on Vercel Hobby, Neon Postgres, Drizzle,
  Better Auth (GitHub), Vitest + PGlite, Playwright. Reasons in DESIGN.md §4.
- **2026-12-24 Storage:** log-bucket histograms (α = 1%) with atomic upserts, plus raw events kept 7 days.
- **2026-12-24 Regression test:** Mann–Whitney U on binned data, n ≥ 100 per side, Bonferroni, ≥ 10%
  p75 change.

## Open questions / needs the author's account

- GitHub OAuth app (M3), Vercel + Neon projects (M6), npm publish (M6), instrumenting `neerav-portfolio` (M6).

## Not yet verified

- Whether Cloudflare Web Analytics compares releases (affects how the README positions the project).
- SDK behaviour in Safari and Firefox (e2e runs Chromium only; Safari has no INP support in web-vitals' sense).
- The `fetch keepalive` fallback path (only reached when `sendBeacon` is missing or refuses the payload).

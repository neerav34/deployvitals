# Progress

Use this file to resume work in a new session. Newest entries at the top of each section.

## Current status

**Phase 2 (design): waiting for approval.** No application code written yet.
Next step after approval: Phase 3, milestone M1 (see [docs/DESIGN.md §11](docs/DESIGN.md#11-milestones-about-3-weeks)).

## Milestones

| # | Slice | Status |
|---|---|---|
| M1 | Workspace, SDK, ingest → raw events, Playwright end-to-end test | not started |
| M2 | Log-bucket histograms, percentile accuracy | not started |
| M3 | GitHub login, sites, keys, origin allowlist, rate limit | not started |
| M4 | Dashboard with loading, empty and error states, public mode | not started |
| M5 | Release comparison (Mann–Whitney), attribution | not started |
| M6 | Deploy, CI, retention cron, npm publish, load test, results | not started |

## Decisions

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
- The gzipped size of the `web-vitals` attribution build (measured in M1).
- Whether PGlite supports everything the schema uses (enums, `gen_random_uuid()`, `text[]`). Checked at
  the start of M1; fallback is a Postgres service container in CI.

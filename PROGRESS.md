# Progress

Use this file to resume work in a new session. Newest entries at the top of each section.

## Current status (2026-12-24)

**M1–M5 done; M6 deployed 2026-12-25 to https://deployvitals.vercel.app** (Vercel Hobby, team
`neerav-jhas-projects`, project `deployvitals`, root `apps/web`; Neon Free `deployvitals-db` via the Vercel
Marketplace, region iad1). Production env: DATABASE_URL (Neon), BETTER_AUTH_SECRET, CRON_SECRET (generated, sensitive),
BETTER_AUTH_URL, DEMO_SITE_KEY, DEMO_RELEASE=live, DEMO_SITE_ID. Migrations + seed run from a laptop with
`DATABASE_URL_UNPOOLED` (`vercel env pull` into a file outside the repo). Deploy: `npx vercel deploy --prod` from the
repo root (the link is at the root).

Verified live: all routes; 3 real-Chromium page views on /demo stored with attribution; 30/30 API beacons; cron
triggered with `vercel crons run` → `retention_done`. Everything also runs locally and in CI:
typecheck, 8 SDK + 78 collector tests (real Postgres), 2 Playwright end-to-end tests, gitleaks over full history.

**Portfolio instrumented 2026-12-25:** `neerav-portfolio` (static index.html) loads `/v.js` with site
`neerav-portfolio` (id 9012eafa-8b3d-4e19-84e9-6f6719197675, public, owner `seed-owner`, origin
https://neerav-portfolio-nine.vercel.app, release `2026-12-25`; bump `data-release` on each deploy). Verified with a
real Chromium visit (all 5 metrics, LCP 656 ms on the hero name), then the test rows were deleted. To own it from a
real account: sign up, then `UPDATE sites SET owner_id = '<user id>' WHERE id = '9012eafa-...'`.

**npm:** `deployvitals@0.1.0` published 2026-12-25 by `neerav34` (2FA on; new packages are held for a few minutes
of processing behind a `0.0.0-stage` placeholder). Verified with a clean `npm install` + import.

Next: give Vercel's GitHub app access to the repo (auto-deploys on push), measure Neon CU-hours after a week, make the repo public.

Local environment: Postgres 17 via Homebrew (`brew services start postgresql@17`), databases `deployvitals`,
`deployvitals_test`, `deployvitals_e2e` (the e2e setup creates the last one), `deployvitals_bench` (benchmark creates
and wipes it). `apps/web/.env.local` is copied from `.env.example`. The local dev DB timezone is Asia/Kolkata, which
is why tests pin a non-UTC timezone: all day/hour bucketing is explicitly UTC.

## Milestones

| # | Slice | Status |
|---|---|---|
| M1 | Workspace, SDK, ingest → raw events, Playwright end-to-end test | **done** |
| M2 | Log-bucket histograms, percentile accuracy and storage benchmark | **done** |
| M3 | Auth (email + password, optional GitHub), sites, keys, origin allowlist, rate limit, path cap, read APIs | **done** |
| M4 | Dashboard (overview, compare, settings) with loading/empty/error states, public mode, e2e journey | **done** |
| M5 | Release comparison (Mann–Whitney), attribution, detection benchmark, real-browser experiment | **done** |
| M6 | Retention cron, load test, docs, CI | **done locally** · deploy, npm publish, portfolio instrumentation **waiting** |

## Decisions

- **M6: retention deletes histogram days > 90 days** (longest range) as well as raw events > 7 days, in batches
  with a 20 s budget so a run fits a serverless function; leftovers go on the next daily run.
- **M6: `.gitleaksignore` lists two test-only Better Auth secrets** (fingerprints). They're literals in tests, not real
  secrets; a full-history scan is clean otherwise.
- **M5: `erasableSyntaxOnly` turned on** after `npm run db:seed` broke: `ApiError` used a TS parameter property,
  which Node's native type stripping can't run. Typecheck now catches it.
- **M5: forms use `onSubmit`, not React form actions.** The e2e test caught that React resets inputs after an
  action, wiping the form on a validation error (and reverting Settings to old values).
- **M5: `/demo` accepts `?site=&release=&block=`** (validated) so tests and the experiment can target any site and
  simulate a slower build.
- **M4: server components query the DB directly** through the same functions the JSON APIs use (`src/stats/queries.ts`);
  the client only calls APIs for writes and the "waiting for data" poll.
- **M3: email + password always on, GitHub optional.** Anyone can try the app without creating an OAuth app.
- **M3: abuse limits in Postgres** (fixed 1-minute windows, path cap 1000 → `(other)`), not Redis: one service.
- **M3: path cap race fixed** by read-first + capped insert + re-check in a new statement (a single CTE stored 2/50
  concurrent first beacons as `(other)`).
- **M3: 404 for other users' and malformed site ids**, CSRF guard (Origin = app origin) on cookie writes.
- **M2: daily UTC histogram cells, not hourly** (benchmark: hourly ≈ raw size). Data-preserving migration 0002.
- **M2: percentiles computed in TypeScript** from SQL bucket sums: one implementation for dashboard, compare, benchmark.
- **M1: tests use real Postgres, not PGlite.** One driver and one engine for dev, tests, CI and prod.
- **M1: SDK flushes only on `visibilitychange`, batches in a microtask, `reportAllChanges: true`** (found by tracing
  real Chromium; see DESIGN.md §5.1).
- **M1: TypeScript pinned to 6.0.x.** TS 7 is the native compiler and tools may not support its API yet.
- **Idea chosen: self-hosted Core Web Vitals monitoring with per-release regression detection.** Picked over on-call
  alerting, an idempotency middleware, a lockfile-risk reviewer, a migration lock tester and a timetable tool.
- **Repo:** `neerav34/deployvitals`, private until it's ready to show. Commits use the author's identity only (no AI
  co-author lines), one commit per step.

## Needs the author's account (ask before each)

- Vercel GitHub app access to `neerav34/deployvitals` (GitHub → Settings → Applications → Vercel → Repository access).
- GitHub OAuth app (optional).
- Adding the script to `neerav-portfolio` for real traffic; making the repo public.

## Not yet verified

- Server-side ingest duration on Vercel (only round trips from India measured), Neon CU-hours over a real week, the
  cron firing on its own schedule (it was triggered manually).
- SDK in Safari and Firefox (e2e runs Chromium only).
- The `fetch keepalive` fallback (only used when `sendBeacon` is missing or refuses the payload).
- Whether Cloudflare Web Analytics compares releases (affects how the README positions the project).

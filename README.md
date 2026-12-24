# deployvitals

**Self-hosted Core Web Vitals monitoring that tells you whether a deploy made real users' pages slower, and which
element caused it.**

[![CI](https://github.com/neerav34/deployvitals/actions/workflows/ci.yml/badge.svg)](https://github.com/neerav34/deployvitals/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/deployvitals)](https://www.npmjs.com/package/deployvitals)

**Live:** https://deployvitals.vercel.app (Vercel Hobby + Neon Free). Try [the demo page](https://deployvitals.vercel.app/demo),
then see its data on the [public demo dashboard](https://deployvitals.vercel.app/sites/d4d85d00-a0e8-4b00-b57c-bbd0bf1bb7db).
Status and next steps: [PROGRESS.md](PROGRESS.md).

![Compare page: release b flagged as an INP regression on /demo, caused by #slow-button](docs/screenshots/compare.png)

<sub>Real data: 450 page views from headless Chromium in the [browser experiment](docs/benchmarks/m5-browser-experiment.md).</sub>

## The problem

You ship a release. Lighthouse says the page is fine on your laptop. A week later, real users on mid-range phones
wait longer for the page to respond, and nobody knows which deploy did it.

Real-user monitoring (RUM) measures Core Web Vitals (LCP, INP, CLS) in your visitors' browsers. The free options are
mostly tied to one host, or are full observability platforms that are heavy to run for one site. deployvitals is
small and self-hostable, and its main question is **"did release X make page Y slower?"** It answers with a
statistical test rather than a raw percentage, because per-page RUM data is noisy: in the
[detection benchmark](docs/benchmarks/m5-detection.md), a naive "p75 moved ≥ 10%" rule raised a false alarm in over 99% of
comparisons between two *identical* releases at 100 views per page.

## Features

- **SDK** ([`packages/sdk`](packages/sdk), 6.3 KB gzipped as a script tag): wraps Google's
  [`web-vitals`](https://github.com/GoogleChrome/web-vitals) attribution build and sends **one beacon per page view**
  when the page is hidden, with the element responsible for each value (e.g. INP → `button#buy`) and a release tag.
- **Collector** (`POST /api/ingest`): validation, site-key + origin allowlist, bot filter, per-site rate limit,
  URL normalisation (`/users/123` → `/users/:id`, query strings dropped), per-site path cap, atomic histogram upserts.
- **Dashboard**: p75 per metric with Good / Needs improvement / Poor ratings, chart over 24 h–90 days, pages table,
  device filter, empty state with install snippet that switches to data when the first beacon arrives.
- **Compare releases**: per page, p75 of each release, Mann–Whitney U p-value and a verdict (regressed / improved /
  no change / not enough data), plus the elements behind the slow values on regressed pages.
- **Accounts**: email + password (GitHub OAuth optional), up to 20 sites each, key rotation, origin editing,
  optional public read-only dashboard.
- **Retention**: a daily job deletes raw events after 7 days and histogram days after 90.

## Usage

```bash
npm install deployvitals
```

```ts
import { init } from 'deployvitals';

init({
  siteKey: 'dv_xxxxxxxxxxxxxxxxxxxxxx',
  endpoint: 'https://your-collector.example/api/ingest',
  release: process.env.NEXT_PUBLIC_COMMIT_SHA, // optional: enables per-release comparison
});
```

or, with no build step:

```html
<script src="https://your-collector.example/v.js" data-site="dv_xxxxxxxxxxxxxxxxxxxxxx" data-release="a1b2c3" defer></script>
```

## Architecture

```
visitor's browser                    Next.js app (Vercel)                       Postgres (Neon)
SDK ── sendBeacon, text/plain ──▶ POST /api/ingest ── 1 transaction ──▶ vital_events  (raw, 7 days)
                                    validate, origin, bot,              vital_hist    (daily log-bucket
                                    rate limit, path cap                               histograms, 90 days)
owner ── dashboard pages ───────▶ server components ── SQL ───────────▶ releases, sites, auth tables
         (or public link)           percentiles + Mann–Whitney in TS
Vercel Cron (daily) ───────────▶ GET /api/cron/retention
```

Monorepo: [`packages/sdk`](packages/sdk) (npm package `deployvitals`) and [`apps/web`](apps/web) (collector,
APIs and dashboard). Stack: TypeScript, Next.js 16 (App Router), Postgres 17, Drizzle ORM + SQL migrations,
Better Auth, zod, Vitest, Playwright. Full design and reasoning: [docs/DESIGN.md](docs/DESIGN.md).

### Design decisions and trade-offs

- **Log-bucket histograms (DDSketch-style mapping, α = 1%)** instead of keeping every value. Each value goes to
  bucket `ceil(log_γ x)`; a page's values for one day/device/release are a few dozen `(bucket, count)` rows, written
  with `INSERT … ON CONFLICT DO UPDATE SET count = count + excluded.count` (atomic, no lost updates). Percentiles
  stay within 1% relative error, and histograms merge by summing counts. *Trade-off:* no exact values after 7 days.
- **Daily cells, not hourly.** My first version used hourly cells; the benchmark showed they were as large as the
  raw rows, because most hour × page × release cells hold a single value. Switching to daily (with a data-preserving
  migration) made storage 12.7x smaller than raw at 1M page views. *Trade-off:* the 24-hour view reads raw events.
- **Mann–Whitney U on binned data** to compare releases, because vitals are skewed and the test needs no
  distribution assumption. Implemented from bucket counts (ties grouped per bucket), checked against SciPy. A page is
  flagged only with ≥ 100 samples per side, p < 0.01 / (pages tested) (Bonferroni), and a p75 change of ≥ 10% and at
  least a per-metric floor (e.g. 20 ms INP), in the same direction as the test. *Trade-off:* low-traffic pages need
  hundreds of views before a moderate slowdown can be detected (see results).
- **Beacon on `visibilitychange` only, batched in a microtask, `reportAllChanges: true`.** Found by tracing real
  Chromium: `pagehide` fires first during unload and split one page view into 3 beacons; and INP from a click just
  before leaving was lost because `web-vitals` finalises it in an idle callback.
- **`text/plain` beacons**: a CORS-safelisted type, so no preflight (which browsers often cancel during unload).
- **The site key is public**, like any analytics snippet. The origin allowlist stops other websites using it; a
  script that forges `Origin` can still send data, which the per-site rate limit and path cap bound.
- **Postgres for everything** (rate-limit windows and the path cap too), so there's one service to run. *Trade-off:*
  every beacon makes about 6 round trips; fine at these volumes (see load test), and the first thing to batch if not.
- **Tests run against real Postgres**, locally and as a CI service container, because the SQL (upserts, concurrency,
  time zones) is what most needs testing.

## Measured results

Every number comes from this repository, with the command that reproduces it. Simulated data is labelled as such.

| What | Result | Reproduce |
|---|---|---|
| Script-tag SDK size (SDK + web-vitals attribution, minified) | 16,729 B raw · **6,333 B gzip** | `npm test -w deployvitals` (CI fails above 7 KB) |
| Beacons per page view (real Chromium, click then close tab) | **1** (was 3 before the `pagehide` fix) | `npm run e2e` |
| Histogram percentile error vs exact (p50/p75/p95, LCP & INP, n = 100–10,000, 50 seeds, *simulated*) | **≤ 0.998%** relative | `node apps/web/scripts/bench-histograms.ts` → [report](docs/benchmarks/m2-histograms.md) |
| Postgres storage, raw rows vs daily histograms (*simulated* week of traffic) | 100k page views: 76.4 → 30.6 MB (**2.5x**) · 1M: 756.5 → 59.7 MB (**12.7x**) | same |
| Release comparison, false alarms between identical releases (10 pages, 1,000 trials/row, *simulated*) | **0.0–0.9%** of comparisons (target 1%) vs **45–100%** for a naive "p75 ≥ 10%" rule at 100–500 views/page | `node apps/web/scripts/bench-detection.ts 1000` → [report](docs/benchmarks/m5-detection.md) |
| Detection rate of a 20% LCP slowdown (*simulated*) | 9.8% at 100 views/page/release · **90.6%** at 500 · **100%** at 2,000 | same |
| Real-browser experiment: 3 releases × 150 Chromium page views | identical builds → no change; +30 ms click work → **INP +17.4% flagged, p = 3.5e-50**, cause `#slow-button`; 450/450 beacons delivered | `node apps/web/scripts/experiment-browser.ts` → [report](docs/benchmarks/m5-browser-experiment.md) |
| Ingest load test (local prod build + Postgres, Apple M1, 50 connections, 30 s) | **785 beacons/s**, p50 60 ms, p99 115 ms; 23,593/23,593 stored | [report](docs/benchmarks/m6-load.md) |
| Production smoke test (2026-12-25): real Chromium on the live demo page | 3/3 page views stored in Neon with INP attribution; 30/30 API beacons accepted (median 355 ms round trip from India to US-East, mostly network); retention cron ran in 9 ms | see PROGRESS.md |
| Tests | 8 SDK + 78 collector/API/stats (Vitest, real Postgres) + 2 Playwright end-to-end | `npm test && npm run e2e` |

## Local setup

Requirements: Node ≥ 22.18 (runs the `.ts` scripts natively) and Postgres ≥ 16 (Homebrew, Postgres.app or Docker).

```bash
git clone https://github.com/neerav34/deployvitals.git && cd deployvitals
npm install
createdb deployvitals && createdb deployvitals_test

cp apps/web/.env.example apps/web/.env.local
# edit apps/web/.env.local: set BETTER_AUTH_SECRET (openssl rand -base64 32); adjust DATABASE_URL if needed

npm run build -w deployvitals                     # build the SDK (the app serves it as /v.js)
cd apps/web
set -a; source .env.local; set +a                 # the scripts read env vars; Next reads .env.local itself
npm run db:migrate                                # apply drizzle/*.sql
npm run db:seed                                   # demo site for http://localhost:3000 (public dashboard)
npm run dev                                       # http://localhost:3000
```

Then: open `http://localhost:3000`, create an account, add a site with origin `http://localhost:3000`, and open
`http://localhost:3000/demo?site=<your key>&release=v1` in another tab. Click the slow button and close that tab; the
dashboard's empty state switches to data within a few seconds. Load the demo again with `release=v2&block=300`
100+ times (or run `scripts/experiment-browser.ts`) to see a regression on the Compare page.

### Tests

```bash
npm run typecheck
npm test                          # needs the deployvitals_test database (TEST_DATABASE_URL)
npx playwright install chromium   # once
npm run e2e                       # builds the app, drives real Chromium, checks Postgres
```

CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs all of the above against a `postgres:17` service
container, plus a gitleaks scan of the full history.

### Environment variables

| Variable | Required | Purpose |
|---|---|---|
| `DATABASE_URL` | yes | Postgres connection string |
| `BETTER_AUTH_SECRET` | yes | ≥ 32 random characters; signs sessions |
| `BETTER_AUTH_URL` | yes | the app's public URL, e.g. `http://localhost:3000` |
| `CRON_SECRET` | for retention | bearer token Vercel Cron sends to `/api/cron/retention` (≥ 16 chars) |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | no | enables "Sign in with GitHub" |
| `RATE_LIMIT_PER_MINUTE` | no | beacons per site per minute (default 600) |
| `DEMO_SITE_KEY`, `DEMO_RELEASE` | no | default site key and release for `/demo` |

## Known limitations

- **Free-tier ceilings** (from the official docs, 2026-12-24): Vercel Hobby allows 1M function invocations/month and
  is non-commercial only; Neon Free has 1 GB storage and 100 compute-hours/month, and any
  beacon keeps the database awake for 5 minutes. With 7 days of raw events, about 1M page views/week (≈ 760 MB raw in
  the benchmark) is the storage ceiling; steady traffic would exhaust compute-hours first.
- Low-traffic pages: a 20% slowdown needs roughly 500 views per page per release to be caught reliably.
- Single-page-app route changes (soft navigations) aren't measured; only full page loads.
- Browser-tested in Chromium only; Safari and Firefox are untested (metric support there depends on the browser).
- A beacon sent while the browser process is exiting can be lost (seen in the experiment; the SDK can't fix this).
- The site key is public: a script forging `Origin` can send fake data, bounded by the rate limit and path cap.
- Server-rendered pages with a loading state return HTTP 200 for an unknown site (Next.js starts streaming before
  the not-found decision); the page says "Not found" with `noindex`, and the JSON API returns 404.
- No alerts (email/Slack) or PR comments yet: the Compare page is where regressions show up.

## License

[MIT](LICENSE)

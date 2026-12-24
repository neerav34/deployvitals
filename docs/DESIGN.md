# deployvitals: design

Status: **approved 2026-12-24; M1–M5 built, M6 partly** (see [PROGRESS.md](../PROGRESS.md)). Changes made while
building are noted inline (*Changed in M1*) or listed here:

- **M2: histogram cells are per UTC day, not per hour.** The storage benchmark showed hourly cells were as large as
  raw rows (0.9–1.0x at 10k–100k page views) because most hour × page × release cells hold one value. Daily cells
  are 2.5x smaller at 100k and 12.7x at 1M page views ([benchmark](benchmarks/m2-histograms.md)). The 24-hour view
  reads raw events instead, which are kept 7 days anyway.
- **M2: percentiles are computed in TypeScript** from the bucket counts SQL returns (`percentileFromBuckets`), not
  with a SQL window function: one tested implementation shared by the dashboard, the comparison and the benchmark.
- **M3: email + password sign-in is always on; GitHub OAuth is optional** (enabled when `GITHUB_CLIENT_ID/SECRET`
  are set). Anyone can try the app without creating an OAuth app; Better Auth hashes passwords (scrypt).
- **M3: a `releases` table** records each release's first-seen time so Compare can default to "latest vs previous".
- **M3: CSRF guard** on cookie-authenticated writes (Origin must equal the app's origin) and a 20-sites-per-account cap.
- **M6: retention also deletes histogram days older than 90 days** (the longest dashboard range).


## 1. Goal

Help a developer who runs a small or medium website answer two questions from real users' browsers:

1. How fast are my pages for real visitors (p75 LCP, INP, CLS per page and device)?
2. **Did my latest deploy make anything slower, and what caused it?**

Success for the first version: a developer goes from signup to their first data point in under 5 minutes,
and a deliberately slowed release gets flagged on the compare page.

## 2. MVP scope

### In scope

| Area | Feature |
|---|---|
| SDK | npm package + a script-tag build. Collects LCP, INP, CLS, FCP, TTFB through `web-vitals` (attribution build). One batched beacon per page view, sent when the page is hidden. Optional `release` tag. |
| Ingest | `POST /api/ingest`: validation, site-key lookup, origin allowlist, bot filter, per-site rate limit, path normalization, writes raw events + histogram buckets. *(M1 shipped everything except the rate limit, path cap and histograms.)* |
| Accounts | GitHub login. A user owns sites. Create, rename or delete a site; edit allowed origins; rotate the site key; make the dashboard public (read-only). |
| Dashboard | Per site: p75 per page for each metric with good/needs-improvement/poor colouring, a p75 time series, mobile/desktop split, sample counts. Install snippet shown on the empty state. |
| Compare | Choose two releases (defaults: the latest vs the one before it). Per page: p75 for each side, delta, p-value, verdict (regressed / improved / no significant change / not enough data). Top attribution targets (the elements or scripts responsible) for regressed pages. |
| Ops | Daily retention job, structured logs, CI (lint, typecheck, tests, SDK size budget), Drizzle migrations, seed script for local development. |

### Out of scope (v1), and why

- **Alerts by email or Slack, and GitHub PR comments.** The compare page already proves the core logic.
  Notification delivery is a separate problem; it's the first v2 item.
- **SPA soft navigations.** `web-vitals` support for soft navigations is still experimental. v1 measures
  full page loads only, and the README will say so.
- **Teams/organizations, billing, custom date-range exports.** Not needed to prove the idea.
- **Session replay, errors, traces.** That's a different product (Sentry, OpenObserve).
- **Lab tests (Lighthouse).** Different question; plenty of free tools exist.

## 3. User flows

**A. Site owner, first run**
1. Opens the app → "Sign in with GitHub".
2. Empty state → "Add your first site" → enters a name and the allowed origin(s), e.g. `https://example.com`.
3. Gets the site key and a snippet (npm or script tag) with a copy button. The page polls and shows
   "Waiting for first data…" until a beacon arrives, then switches to "Receiving data ✓".

**B. Developer instruments a site**
```ts
import { init } from 'deployvitals';
init({ siteKey: 'dv_xxxxxxxx', release: process.env.NEXT_PUBLIC_COMMIT_SHA });
```
or
```html
<script src="https://<app>/v.js" data-site="dv_xxxxxxxx" data-release="a1b2c3" defer></script>
```

**C. Checking a deploy**
1. The developer ships release `b` and waits for traffic.
2. Opens Compare → base = `a`, head = `b` (defaults).
3. Reads the verdict for each page. For a regressed page, sees "INP p75 +180 ms (p = 0.002, n = 412 vs 389).
   Top cause: `button#add-to-cart` (54% of slow interactions)."

**D. Recruiter or visitor**
Opens a public dashboard link (e.g. the author's portfolio site) with no login and sees live data.

## 4. Tech stack and reasons

| Choice | Why | Rejected alternative |
|---|---|---|
| **TypeScript** everywhere | The SDK must be JS. One language across SDK, API and UI means shared validation schemas and types. | FastAPI backend: fine, but needs a second language and duplicated schemas. |
| **npm workspaces** (`packages/sdk`, `apps/web`) | Built into npm. Two packages don't need Turborepo or Nx. | pnpm/Turborepo: extra tools for no gain at this size. |
| **Next.js** (App Router) on **Vercel Hobby** | Dashboard and API in one deployable. Free tier fits (see §10). | Separate Fastify API on Render free: sleeps after idle, so beacons would hit cold starts of tens of seconds. |
| **Postgres on Neon Free** | Real Postgres, which gives us atomic upserts, `ON CONFLICT`, window functions and partial indexes. 1 GB per project. | Supabase Free: 500 MB, and the project pauses after 7 days of low activity. Cloudflare D1: SQLite, a weaker SQL dialect for this workload. |
| **Drizzle ORM + drizzle-kit migrations** | SQL-shaped queries (we need raw SQL for percentiles anyway), plain SQL migration files committed to the repo, lightweight in serverless. | Prisma: heavier client, and raw SQL is clumsier. |
| **Better Auth** (GitHub OAuth, DB sessions) | Auth.js is now maintained by the Better Auth team, which steers new projects to Better Auth. GitHub login is one click for a developer audience, and we store no passwords. | Auth.js v5: still labelled beta. Rolling our own: unnecessary security risk. |
| **zod** | One schema validates ingest on the server and types the SDK payload. | Hand-written validation. |
| **Vitest** (unit + integration) against **real Postgres 17** | *Changed in M1* (was PGlite): local Postgres via Homebrew and a `postgres:17` service container in CI means tests, dev and production all use the same driver (postgres.js) and the same engine. | PGlite: a second driver path only for tests. Mocking the DB: would hide the SQL we most need to test. |
| **Playwright** (Chromium only) | One end-to-end test proves a real browser sends a real beacon that lands in the DB. | Testing the SDK only with mocks. |
| **autocannon** | Load test for ingest, as an npm dev dependency. | k6: another runtime to install. |

## 5. Architecture

```mermaid
flowchart LR
  subgraph Browser["Visitor's browser"]
    SDK["deployvitals SDK\n(web-vitals attribution)"]
  end
  subgraph Vercel["Vercel (Next.js)"]
    ING["POST /api/ingest"]
    API["Dashboard read APIs\n/api/sites/..."]
    UI["Dashboard UI"]
    AUTH["Better Auth\n/api/auth/*"]
    CRON["Daily retention job\n/api/cron/retention"]
  end
  subgraph Neon["Neon Postgres"]
    RAW[("vital_events\nraw, 7 days")]
    HIST[("vital_hist\nlog buckets, long-term")]
    META[("users, sessions,\nsites, rate_limits")]
  end
  SDK -- "sendBeacon text/plain\n(no CORS preflight)" --> ING
  ING --> RAW & HIST & META
  UI --> API --> HIST & RAW & META
  UI --> AUTH --> META
  CRON --> RAW & META
```

### Key design decisions

**1. Beacon format.** The SDK sends `navigator.sendBeacon(url, body)` with `Content-Type: text/plain`.
This is a CORS-safelisted type, so the browser sends no preflight. That matters because a preflight
during page unload is often cancelled. The server parses the body as JSON. If `sendBeacon` is missing
or returns `false`, the SDK falls back to `fetch(..., { keepalive: true })`. All of a page view's metrics
go in **one** beacon, sent on `visibilitychange → hidden` (the reliable unload signal on mobile).

*Changed in M1, found by tracing a real browser:*
- **No `pagehide` listener.** During unload, `pagehide` fires *before* `visibilitychange`, while the
  page still says it's visible, so flushing there split one page view into 3 beacons.
- **Microtask batching.** Metrics that `web-vitals` finalizes while the page is hidden are batched into
  one send.
- **`reportAllChanges: true`.** `web-vitals` processes interactions in an idle callback. If the page is
  hidden before that callback runs, the final INP report sees no interactions, and the late processing
  doesn't report, so a slow click just before leaving was lost. With `reportAllChanges`, every change
  reaches our reporter, which keeps only the latest value per metric. Verified in Chromium: a click
  100 ms before closing the tab now produces INP.
- **Known limit:** a tab closed within the same frame as the click (0 ms) has no event-timing entry
  yet, so no script can measure it.

**2. Log-bucket histograms instead of storing every value forever (the core trade-off).**
- Relative accuracy α = 1% → γ = (1+α)/(1−α) ≈ 1.0202. A value `x ≥ 1` goes to bucket `ceil(log_γ x)`, and
  the bucket's representative value is `2γ^i / (γ+1)`, within 1% of any value in it. Values below 1 unit
  go to a dedicated zero bucket. CLS is unitless, so it's stored ×1000 to reuse the same scheme.
- 1 ms – 120 s spans about 590 buckets, but a page's values usually fall in a few dozen.
- Writes are `INSERT ... ON CONFLICT (pk) DO UPDATE SET count = vital_hist.count + EXCLUDED.count`. That
  is atomic per row, so there's no read-modify-write and no lost updates under concurrency, and histograms
  merge across days, pages or releases by simply summing counts.
- p75 = walk buckets in order, accumulating counts, until reaching 75% of the total (nearest rank), in
  TypeScript over the `(bucket, sum(count))` rows SQL returns.
- **Measured in M2:** percentile error against exact percentiles from raw events, and bytes per event
  for raw rows versus histogram rows.

**3. Raw events kept 7 days.** These feed attribution ("which element caused slow INP") and let us
measure histogram accuracy. A daily job deletes old rows in batches of 5,000 so no long-running delete
blocks ingest.

**4. Regression test: Mann–Whitney U on binned data.** Web-vitals distributions are skewed with long
tails, so a t-test on means is wrong. Mann–Whitney compares the two release distributions by rank, and
can be computed from bucket counts (each bucket is a tie group) with the normal approximation and tie
correction. A page is flagged **regressed** only if all three hold:
- n ≥ 100 on both sides;
- p < 0.01 / m (Bonferroni across the m pages compared, so 50 pages don't produce false alarms by chance);
- the p75 change is ≥ 10% *and* larger than the bucket resolution.

Otherwise the verdict is "no significant change" or "not enough data (n = 37 / 100)". **Measured in M5:**
the false-alarm rate on A/A splits (the same release randomly split in two) and the detection rate for
an injected delay.

**5. Path normalization and cardinality cap.** Store only the pathname (no query string or fragment,
which also keeps out tokens and PII). Segments that are numeric, UUIDs or hex ≥ 8 characters become
`:id` (`/users/123` → `/users/:id`). Each site has a cap of 1,000 distinct paths; beyond it, new paths
are recorded as `(other)`, so a buggy or malicious client can't blow up storage.

**6. Device class decided on the server** from the User-Agent (`Mobi|Android` → mobile). This keeps the
SDK small, and the client doesn't get to choose. Known bots and headless browsers (`bot|crawl|spider|
HeadlessChrome|Lighthouse`) are dropped and counted.

## 6. Database schema

Better Auth owns `user`, `session`, `account` and `verification` (generated by its CLI, migrated
with drizzle-kit). Our tables:

```sql
CREATE TABLE sites (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id        text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  name            text NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
  public_key      text NOT NULL UNIQUE,              -- 'dv_' + 22 random base62 chars; public by design
  allowed_origins text[] NOT NULL CHECK (cardinality(allowed_origins) BETWEEN 1 AND 10),
  is_public       boolean NOT NULL DEFAULT false,    -- read-only public dashboard
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sites_owner_idx ON sites(owner_id);

CREATE TABLE site_paths (                            -- enforces the per-site path cap
  site_id  uuid NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  path     text NOT NULL CHECK (length(path) <= 512),
  PRIMARY KEY (site_id, path)
);

CREATE TYPE vital_metric AS ENUM ('LCP','INP','CLS','FCP','TTFB');
CREATE TYPE device_class AS ENUM ('mobile','desktop');

CREATE TABLE vital_events (                          -- raw, deleted after 7 days
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  site_id      uuid NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  received_at  timestamptz NOT NULL DEFAULT now(),
  path         text NOT NULL,
  metric       vital_metric NOT NULL,
  value        double precision NOT NULL CHECK (value >= 0),
  device       device_class NOT NULL,
  release      text NOT NULL DEFAULT '' CHECK (length(release) <= 64),
  target       text CHECK (length(target) <= 256)    -- attribution: element selector or script URL
);
CREATE INDEX vital_events_site_time_idx ON vital_events(site_id, received_at);
CREATE INDEX vital_events_release_idx  ON vital_events(site_id, release, metric, path);

CREATE TABLE vital_hist (                            -- long-term, mergeable
  site_id  uuid NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  metric   vital_metric NOT NULL,
  day      date NOT NULL,                            -- UTC day of received_at (changed from hourly in M2)
  path     text NOT NULL,
  device   device_class NOT NULL,
  release  text NOT NULL DEFAULT '',
  bucket   smallint NOT NULL,
  count    integer NOT NULL CHECK (count > 0),
  PRIMARY KEY (site_id, metric, day, path, device, release, bucket)
);
CREATE INDEX vital_hist_release_idx ON vital_hist(site_id, release, metric);

CREATE TABLE rate_limits (                           -- fixed 1-minute windows
  site_id       uuid NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  window_start  timestamptz NOT NULL,
  count         integer NOT NULL,
  PRIMARY KEY (site_id, window_start)
);
```

**Relationships:** user 1—N sites; site 1—N site_paths, vital_events, vital_hist, rate_limits. Deleting
a site cascades to all its data, so deleting an account deletes everything.

**Index reasoning:** the `vital_hist` primary key starts with `(site_id, metric, day)`, which serves the
main dashboard query ("this site, this metric, this time range") as a range scan. The extra
`(site_id, release, metric)` index serves Compare. `vital_events(site_id, received_at)` serves retention
deletes and attribution queries.

## 7. API contract

All JSON. Error body: `{ "error": { "code": "string", "message": "string" } }`.

### Ingest (public, called by the SDK)

`POST /api/ingest`, body sent as `text/plain` containing JSON:
```json
{ "k": "dv_xxx", "p": "/checkout", "r": "a1b2c3",
  "e": [ { "n": "LCP", "v": 1834.2, "t": "img.hero" }, { "n": "CLS", "v": 0.04 } ] }
```
Validation: body ≤ 8 KB; 1–10 events; `n` must be a known metric; `v` finite and within a per-metric
range (CLS 0–100, others 0–120,000 ms); `p` ≤ 512 characters and starts with `/`; `r` matches
`^[A-Za-z0-9._-]{0,64}$`; `t` ≤ 256 characters.

| Status | When |
|---|---|
| 204 | Accepted (or dropped as a bot: still 204 so bots learn nothing) |
| 400 `invalid_payload` | Fails validation |
| 403 `unknown_site` / `origin_not_allowed` | Bad key, or `Origin` not in the site's allowlist |
| 413 `payload_too_large` | > 8 KB |
| 429 `rate_limited` | Over the per-site limit (default 600 beacons/minute) |

### Sites (session required, owner only)

| Method | Path | Body / query | Response |
|---|---|---|---|
| GET | `/api/sites` | n/a | `[{ id, name, publicKey, allowedOrigins, isPublic, createdAt }]` |
| POST | `/api/sites` | `{ name, allowedOrigins[] }` | 201 site |
| PATCH | `/api/sites/:id` | `{ name?, allowedOrigins?, isPublic? }` | 200 site |
| DELETE | `/api/sites/:id` | n/a | 204 |
| POST | `/api/sites/:id/rotate-key` | n/a | 200 `{ publicKey }` |

### Read APIs (owner, or anyone if the site is public)

| Path | Query | Response |
|---|---|---|
| `/api/sites/:id/overview` | `range=24h\|7d\|30d\|90d, device?` | `{ LCP: { p75, n, rating }, ... }` |
| `/api/sites/:id/summary` | `metric, range, device?` | `[{ path, p75, n, rating }]` |
| `/api/sites/:id/timeseries` | `metric, range, path?, device?` (hourly for 24h, daily otherwise) | `[{ t, p75, n }]` |
| `/api/sites/:id/releases` | n/a | `[{ release, firstSeenAt, pageViews }]` |
| `/api/sites/:id/compare` | `metric, base, head, device?` | `{ pages: [{ path, base: {p75,n}, head: {p75,n}, deltaPct, pValue, verdict }] }` |
| `/api/sites/:id/attribution` | `metric, path, release?` | `[{ target, n, share, p75 }]` |
| `/api/sites/:id/status` | n/a | `{ lastEventAt }` (for "waiting for first data") |

Time range is capped at 90 days per query. Unknown or other users' site IDs return **404** (not 403),
so a site's existence isn't leaked.

### Internal

`GET /api/cron/retention`: requires `Authorization: Bearer $CRON_SECRET` (Vercel cron sends this).
Deletes raw events older than 7 days (in batches, with a 20 s time budget), histogram days older than 90 days, and
rate-limit windows older than 1 hour.

## 8. Failure cases and handling

| Failure | Handling |
|---|---|
| Page closed before the beacon is sent | Send on `visibilitychange → hidden`, not `unload`. Accepted loss: some beacons never arrive. That's inherent to RUM and documented. |
| `sendBeacon` missing or returns false (payload over the browser's quota) | Fall back to `fetch` with `keepalive`. The payload is designed to stay ≪ 64 KB. |
| SDK throws inside a customer's site | Every SDK entry point is wrapped in try/catch and fails silently. A monitoring script must never break the page it monitors. |
| Ingest is down or slow (Neon waking from scale-to-zero) | The SDK never retries. A beacon is fire-and-forget, and retries during unload are impossible anyway. The cold start only delays that request. |
| Malformed or hostile payload | zod validation, size cap before parsing, range checks → 400. |
| Flood from one site key (key is public) | Per-site rate limit → 429; path cap → `(other)`. Origin check stops other websites' browsers, but **not** scripts that forge `Origin`. That's documented as a known limitation, and rate limits bound the damage. |
| Concurrent writes to the same histogram row | Atomic `ON CONFLICT DO UPDATE count = count + n`; covered by a concurrency test. |
| Partial write (raw insert succeeded, histogram failed) | Both writes in one transaction. |
| Too few samples to judge a release | Verdict "not enough data" with counts shown, never a fake "no change". |
| Many pages compared → false alarms | Bonferroni correction plus minimum effect size; measured with A/A tests. |
| Retention delete locks the table | Batched deletes by primary key. |
| Free-tier quota exhausted | See §10. Per-site rate limits keep total ingest under the monthly function allowance. |
| Dashboard query on an empty site | Empty state with the install snippet, not an error. |

## 9. Security plan

- **Auth:** Better Auth with email + password (min 10 characters, scrypt-hashed by Better Auth) and optional GitHub
  OAuth; sessions stored in the database in httpOnly, Secure, SameSite=Lax cookies.
- **Authorization:** every `/api/sites/:id/*` handler loads the site with `WHERE id = $1 AND owner_id =
  $session.user` (or `is_public` for reads), in one shared helper, so no route can forget it. Tests
  cover cross-user access for every route.
- **CSRF:** mutating routes require a session cookie *and* an `Origin` header equal to the app's own
  origin. Better Auth protects its own routes.
- **Input:** zod on every route; numeric ranges and string lengths also enforced by DB `CHECK`s as a
  second line of defence.
- **SQL injection:** parameterized queries only (Drizzle `sql` template tags), never string concatenation.
- **Secrets:** only in environment variables (`DATABASE_URL`, `BETTER_AUTH_SECRET`,
  `GITHUB_CLIENT_ID/SECRET`, `CRON_SECRET`). A `.env.example` holds placeholders; `.env*` is git-ignored;
  CI fails if `gitleaks` finds a secret.
- **Privacy:** no cookies set by the SDK, no IP addresses stored, no user identifiers, query strings
  dropped, dynamic path segments masked.
- **Headers:** strict CSP on the dashboard; `/api/ingest` returns `Access-Control-Allow-Origin` echoing
  only allowlisted origins.
- **Supply chain:** lockfile committed, `npm ci` in CI, npm `min-release-age` set, SDK published with npm
  provenance.

## 10. Free-tier limits (checked 2026-12-24 against official docs)

| Service | Limit that matters | Source |
|---|---|---|
| Vercel Hobby | 1M function invocations and 4 Active-CPU hours per month; going over pauses the feature for up to 30 days; cron jobs at most once per day; non-commercial use only | [functions pricing](https://vercel.com/docs/functions/usage-and-pricing), [cron](https://vercel.com/docs/cron-jobs/usage-and-pricing), [Hobby plan](https://vercel.com/docs/plans/hobby) |
| Neon Free | 1 GB storage per project, 100 CU-hours per month, compute scales to zero after 5 minutes idle (can't be disabled); over the limit → project suspended until next month | [plans](https://neon.com/docs/introduction/plans), [FAQ](https://neon.com/faqs/free-plan-limits-and-quotas) |
| GitHub Actions | Free for public repositories | n/a |
| npm | Publishing public packages is free | n/a |

**Free-tier risks and mitigations**
- **Neon compute hours are the tightest limit.** Any beacon wakes the database for at least 5 minutes. At
  0.25 CU, 100 CU-hours ≈ 400 awake hours a month, and a site with traffic every few minutes keeps the DB
  awake around the clock (≈ 730 hours). For a portfolio site with low traffic this is fine; for a busy
  site it isn't. This is a documented limitation, and we'll **measure** actual CU-hours used during the
  demo period.
- **Vercel's 1M invocations** ≈ 1M page views a month across all sites, since there's one beacon per page
  view. Per-site rate limits keep a single abuser from burning it.
- **Storage:** raw events are capped by 7-day retention; histograms are compact. M2 measures bytes per
  event to confirm.

## 11. Milestones (about 3 weeks)

Each milestone is a working end-to-end slice, tested, committed in small steps, then paused for your feedback.

| # | Slice | Done when | Measured |
|---|---|---|---|
| **M1** (days 1–3) | Workspace setup, SDK, `/api/ingest` writing raw events with validation, DB migrations, demo page | A Playwright test opens the demo page in real Chromium, interacts, hides the page, and finds the beacon's rows in Postgres | SDK gzipped size (CI budget) |
| **M2** (days 4–6) | Log-bucket histograms, percentile SQL, transactional double write | Unit and property tests pass on bucket math; concurrency test shows no lost updates | p50/p75/p95 error vs exact; bytes per event, raw vs histogram |
| **M3** (days 7–9) | GitHub login, sites CRUD, key rotation, origin allowlist, rate limit, path cap, bot filter | Cross-user access tests pass for every route | n/a |
| **M4** (days 10–13) | Dashboard: overview, time series, device split, empty/loading/error states, install snippet, public mode | Manual walkthrough plus component tests | Time from signup to first data point |
| **M5** (days 14–17) | Release comparison, Mann–Whitney, attribution | A/A and injected-delay experiments run from a script in the repo | False-alarm rate, detection rate, minimum detectable delay at n = 100/500 |
| **M6** (days 18–21) | Deploy (Vercel + Neon), CI, retention cron, seed data, logging, npm publish, instrument your portfolio site, load test, final README, resume bullets | Live URL works; README results come from real runs | Ingest throughput and latency (p50/p99), Neon CU-hours used |

**Things that need your accounts (I'll ask before each):** a GitHub OAuth app (M3), Vercel and Neon
projects (M6), npm publish (M6), and adding the SDK to `neerav-portfolio` (M6). All free.

## 12. Likely interview questions this design prepares you for

- Why histograms with log buckets instead of storing raw values or using an average? What's the error bound?
- Why Mann–Whitney and not a t-test? Why the Bonferroni correction? What does "n ≥ 100" protect against?
- Why `text/plain` for the beacon? What is a CORS preflight and why does it fail during unload?
- The site key is public. How do you stop abuse, and what can't you stop?
- How does `ON CONFLICT DO UPDATE` avoid lost updates? What happens to the transaction under contention?
- Which free-tier limit breaks first as traffic grows, and what would you change to scale?

# deployvitals

**Self-hosted Core Web Vitals monitoring that tells you whether a deploy made real users' pages slower.**

[![CI](https://github.com/neerav34/deployvitals/actions/workflows/ci.yml/badge.svg)](https://github.com/neerav34/deployvitals/actions/workflows/ci.yml)

> **Status: milestone 1 of 6 done.** The SDK collects real-user vitals and the collector stores them.
> The dashboard, release comparison and hosted deploy come in later milestones. See [PROGRESS.md](PROGRESS.md).

## The problem

You ship a release. Lighthouse says the page is fine on your laptop. A week later, real users on mid-range
phones are waiting longer for the page to respond, and nobody knows which deploy did it.

Real-user monitoring (RUM) answers this by measuring Core Web Vitals (LCP, INP, CLS) in your visitors'
browsers. The free options are tied to one host (Vercel Speed Insights, Cloudflare Web Analytics), or are
full observability platforms that are heavy to run for one small site. deployvitals is a small,
self-hostable collector whose main question is **"did release X make page Y slower?"**

## What works today (M1)

- **SDK** ([`packages/sdk`](packages/sdk)): wraps Google's [`web-vitals`](https://github.com/GoogleChrome/web-vitals)
  attribution build. Collects LCP, INP, CLS, FCP and TTFB, keeps the latest value of each, and sends
  **one beacon per page view** when the page is hidden. Each value carries the element responsible
  (e.g. INP → `#slow-button`) and an optional release tag.
- **Collector** ([`apps/web`](apps/web)): `POST /api/ingest` validates the payload (zod, 8 KB cap, per-metric
  value ranges), looks up the site key, checks the request `Origin` against the site's allowlist, drops
  bots, masks dynamic path segments (`/users/123` → `/users/:id`), strips query strings, and stores events
  in Postgres.
- **Tests:** unit tests, integration tests against real Postgres, and a Playwright test that loads a demo
  page in real Chromium, clicks a deliberately slow button, closes the tab, and asserts the beacon's
  5 rows landed in the database.

### Usage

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

## How it works

```
browser (SDK) --sendBeacon, text/plain--> POST /api/ingest --> Postgres (vital_events)
```

Design decisions worth knowing (full reasoning in [docs/DESIGN.md](docs/DESIGN.md)):

- **`text/plain` beacons.** It's a CORS-safelisted content type, so there's no preflight request, which
  browsers often cancel while a page unloads. The server parses the body as JSON.
- **Flush on `visibilitychange`, not `pagehide`.** Tracing real Chromium showed that `pagehide` fires
  *first* during unload, while the page still reports "visible". Flushing there split one page view
  into 3 beacons. Now it's one.
- **`reportAllChanges: true`.** `web-vitals` processes interactions in an idle callback. If the tab
  closes before that runs, the final INP report sees nothing, so a slow click just before leaving was
  lost. Reporting every change into a latest-value-per-metric buffer fixes this at no extra network
  cost.
- **The site key is public**, like any analytics snippet. The origin allowlist stops other websites from
  using it. It can't stop a script that forges the `Origin` header; per-site rate limits (M3) bound that.

## Local setup

Requirements: Node ≥ 22.18 (runs the `.ts` scripts natively) and Postgres ≥ 16 (Homebrew, Postgres.app or Docker).

```bash
git clone https://github.com/neerav34/deployvitals.git && cd deployvitals
npm install
createdb deployvitals && createdb deployvitals_test

cp apps/web/.env.example apps/web/.env.local     # adjust DATABASE_URL if needed
cd apps/web
export $(grep -v '^#' .env.local | xargs)
npm run db:migrate        # apply drizzle/*.sql
npm run db:seed           # create the demo site for http://localhost:3000
cd ../.. && npm run build -w deployvitals         # build the SDK (the app serves it as /v.js)
npm run dev -w @deployvitals/web                  # http://localhost:3000/demo
```

Open `http://localhost:3000/demo`, click the slow button, close the tab, then:

```bash
psql deployvitals -c "select metric, value, path, release, target from vital_events order by id desc limit 5"
```

### Tests

```bash
npm run typecheck
npm test                  # SDK unit + size budget; collector unit + integration (needs TEST_DATABASE_URL's database)
npx playwright install chromium   # once
npm run e2e               # builds the app, drives real Chromium, checks Postgres
```

## Measured results

Every number here comes from this repository, with the command that reproduces it.

| What | Result | How to reproduce |
|---|---|---|
| Script-tag SDK size (SDK + web-vitals attribution build, minified) | 16,729 B raw · **6,333 B gzip** · 5,716 B brotli | `npm test -w deployvitals` (CI fails above 7 KB gzip) |
| Beacons per page view (Chromium, click then close tab) | **1** (was 3 before the `pagehide` fix) | `npm run e2e` |
| INP captured when the tab closes 100 ms after a slow click | **yes** (was lost before `reportAllChanges`) | `npm run e2e` |

## Known limitations

- Single-page-app route changes (soft navigations) aren't measured; only full page loads.
- An interaction in the very same frame as closing the tab has no timing entry yet, so it can't be measured.
- The site key is public; forged-`Origin` scripts can send fake data (rate limits arrive in M3).
- Dashboard, auth, release comparison and deployment are not built yet.

## Roadmap

M2 histogram storage and percentiles → M3 GitHub login, sites, rate limits → M4 dashboard →
M5 release comparison (Mann–Whitney) and attribution → M6 deploy on free tiers, load test, npm publish.

## License

[MIT](LICENSE)

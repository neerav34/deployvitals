# deployvitals

**Self-hosted Core Web Vitals monitoring that tells you whether a deploy made real users' pages slower.**

> **Status: design phase.** Nothing is built yet. This README describes what is planned; sections marked
> *planned* will be replaced with real instructions and measured numbers as each milestone ships.
> See [PROGRESS.md](PROGRESS.md) for current status and [docs/DESIGN.md](docs/DESIGN.md) for the full design.

## The problem

You ship a release. Lighthouse says the page is fine on your laptop. A week later, real users on mid-range
phones are waiting longer for the page to respond, and nobody knows which deploy did it.

Real-user monitoring (RUM) fixes this by measuring Core Web Vitals (LCP, INP, CLS) in your visitors'
browsers. The free options today are either tied to one host (Vercel Speed Insights, Cloudflare Web
Analytics) or are full observability platforms that are heavy to run for one small site.

## What deployvitals does (planned)

1. **A tiny npm SDK** (`deployvitals`): two lines of code or one `<script>` tag. It wraps Google's
   [`web-vitals`](https://github.com/GoogleChrome/web-vitals) library and sends one small beacon per page view.
2. **A collector API** that validates, rate-limits and stores the data compactly.
3. **A dashboard** showing p75 LCP, INP and CLS per page, per device, over time.
4. **Release comparison**: tag each beacon with your release/commit, and deployvitals tells you
   "release `a1b2c3` made `/checkout` INP worse: p75 +180 ms, significant at p < 0.01", plus which page
   element was responsible.

## How it works (planned)

```
browser (SDK) --beacon--> POST /api/ingest --> Postgres
                                                ├─ raw events (kept 7 days, for attribution)
                                                └─ log-bucket histograms (kept long-term, for percentiles)
dashboard (Next.js) <------ read APIs <---------┘
```

Percentiles are computed from **log-scale histogram buckets** (the idea behind DDSketch): each value is
counted into a bucket with at most 1% relative error, and buckets are merged with a single atomic
`INSERT ... ON CONFLICT DO UPDATE SET count = count + 1`. That keeps storage small enough for a free-tier
database while answering "p75 for this page, last 7 days" without scanning raw rows.

## Tech stack (planned)

TypeScript everywhere: npm workspaces, Next.js (dashboard + API), Postgres (Neon) with Drizzle migrations,
Better Auth (GitHub login), Vitest. Deployed on free tiers (Vercel Hobby + Neon Free). Reasons for each
choice are in [docs/DESIGN.md](docs/DESIGN.md).

## Setup

*Planned:* local setup, environment variables and deployment steps will be documented here when
milestone 1 ships.

## Measured results

None yet. Every number added here will come from a test or benchmark in this repository, with the
command to reproduce it.

## License

[MIT](LICENSE)

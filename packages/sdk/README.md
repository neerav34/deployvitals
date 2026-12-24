# deployvitals

Tiny real-user Core Web Vitals beacon for [deployvitals](https://github.com/neerav34/deployvitals): measures LCP, INP,
CLS, FCP and TTFB in your visitors' browsers (via Google's `web-vitals` attribution build) and sends **one beacon per
page view**, tagged with your release, so the dashboard can tell you whether a deploy made a page slower and which
element caused it. No cookies; only the page path is sent (no query string, no hash, no user identifiers).

```bash
npm install deployvitals
```

```ts
import { init } from 'deployvitals';

init({
  siteKey: 'dv_xxxxxxxxxxxxxxxxxxxxxx',            // from your deployvitals dashboard
  endpoint: 'https://your-collector.example/api/ingest',
  release: process.env.NEXT_PUBLIC_COMMIT_SHA,       // optional: enables per-release comparison
});
```

Call `init` once, in the browser. Without a bundler, use the script tag your collector serves instead:

```html
<script src="https://your-collector.example/v.js" data-site="dv_xxxxxxxxxxxxxxxxxxxxxx" data-release="a1b2c3" defer></script>
```

Hosted collector: https://deployvitals.vercel.app · Source, design and measured results:
https://github.com/neerav34/deployvitals

## License

MIT

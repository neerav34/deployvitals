// Script-tag build: <script src="https://<collector>/v.js" data-site="dv_..." data-release="abc123" defer></script>
// The ingest endpoint is derived from the script's own origin, so self-hosters need no extra config.
import { init } from './index.js';

const el = document.currentScript as HTMLScriptElement | null;
if (el?.dataset.site) {
  init({
    siteKey: el.dataset.site,
    endpoint: new URL('/api/ingest', el.src).href,
    release: el.dataset.release,
  });
}

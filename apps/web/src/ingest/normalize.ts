// Numeric ids, UUIDs and long hex strings (hashes, object ids) collapse to ':id', so /users/123 and /users/456
// share one row instead of creating unbounded distinct paths.
const DYNAMIC_SEGMENT = /^(\d+|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{8,})$/i;

export function normalizePath(raw: string): string {
  const path = raw.split(/[?#]/, 1)[0] ?? '/'; // never store query strings: they can hold tokens or PII
  const out = path
    .split('/')
    .map((seg) => (DYNAMIC_SEGMENT.test(seg) ? ':id' : seg))
    .join('/')
    .replace(/\/+$/, '');
  return out === '' ? '/' : out;
}

export function deviceFromUserAgent(ua: string): 'mobile' | 'desktop' {
  return /Mobi|Android|iPhone|iPad|iPod/i.test(ua) ? 'mobile' : 'desktop';
}

export function isBot(ua: string): boolean {
  return ua === '' || /bot|crawl|spider|slurp|HeadlessChrome|Lighthouse|PageSpeed|PTST/i.test(ua);
}

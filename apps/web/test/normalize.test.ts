import { describe, expect, it } from 'vitest';
import { deviceFromUserAgent, isBot, normalizePath } from '../src/ingest/normalize.ts';

describe('normalizePath', () => {
  it.each([
    ['/', '/'],
    ['/about/', '/about'],
    ['/users/123', '/users/:id'],
    ['/orders/550e8400-e29b-41d4-a716-446655440000/items', '/orders/:id/items'],
    ['/commit/a1b2c3d4e5f6', '/commit/:id'],
    ['/search?q=secret-token#top', '/search'],
    ['/blog/my-first-post', '/blog/my-first-post'],
    ['/v2/cafe', '/v2/cafe'], // short hex-looking words stay
  ])('%s -> %s', (input, expected) => {
    expect(normalizePath(input)).toBe(expected);
  });
});

describe('deviceFromUserAgent', () => {
  it('detects phones and tablets as mobile', () => {
    expect(deviceFromUserAgent('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36')).toBe('mobile');
    expect(deviceFromUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148')).toBe('mobile');
  });
  it('defaults to desktop', () => {
    expect(deviceFromUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131 Safari/537.36')).toBe('desktop');
  });
});

describe('isBot', () => {
  it('flags crawlers, headless browsers, Lighthouse and empty UAs', () => {
    for (const ua of ['Googlebot/2.1', 'Mozilla/5.0 HeadlessChrome/131', 'Chrome-Lighthouse', '']) expect(isBot(ua)).toBe(true);
  });
  it('lets normal browsers through', () => {
    expect(isBot('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36')).toBe(false);
  });
});

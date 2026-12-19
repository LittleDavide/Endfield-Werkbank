import assert from 'node:assert/strict';
import { capture } from './backup';

const origin = 'http://127.0.0.1:8787';
const get = (path: string, init?: RequestInit) =>
  fetch(new URL(path, origin), {
    ...init,
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  });
const page = await get('/');
assert.equal(page.status, 200);
const html = await page.text();
assert.match(html, /<div id="root"><\/div>/);
const entry = html.match(/src="(\/assets\/[^"]+\.js)"/)?.[1];
assert.ok(entry);
const script = await get(entry);
assert.equal(script.status, 200);
assert.match(script.headers.get('content-type') ?? '', /javascript/);

// Check the published manifest and both complete UTF-8 packs against the pilot pins.
await capture((path, init) => get(String(path), init));
const rejected = await get('/api/catalog/current', { method: 'POST' });
assert.equal(rejected.status, 405);
assert.equal(rejected.headers.get('allow'), 'GET');
console.log('SPA, read-only API and all three pilot hashes verified.');

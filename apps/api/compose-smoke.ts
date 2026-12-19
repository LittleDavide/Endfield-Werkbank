import { digest } from '../../packages/engine/data/digest';
import assert from 'node:assert/strict';
import { capture, pilot } from '../../packages/engine/data/catalog';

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

// Check the published manifest and both complete UTF-8 packs against the reviewed pins.
await capture((path, init) => get(String(path), init));
if (process.argv[2] === 'upgrade') {
  // An empty replacement volume would lose these two immutable URLs.
  for (const region of ['tal-iv', 'wuling'] as const) {
    const response = await get(
      '/api/catalog/releases/' + pilot.id + '/packs/' + region,
    );
    assert.equal(response.status, 200);
    assert.equal(await digest(await response.text()), pilot[region]);
  }
  console.log('Both pilot snapshots survived the upgrade.');
}
const rejected = await get('/api/catalog/current', { method: 'POST' });
assert.equal(rejected.status, 405);
assert.equal(rejected.headers.get('allow'), 'GET');
console.log('SPA, read-only API and all three full catalog hashes verified.');

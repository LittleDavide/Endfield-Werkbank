import type { D1Database } from '@cloudflare/workers-types';
import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { Miniflare } from 'miniflare';
import { expect, it } from 'vitest';
import { capture, catalog, pilot } from '../../../packages/engine/data/catalog';
import { publish } from '../database';
import { migrate, migrationFiles } from '../migrations';
import { samplePacks } from '../pilot.fixture';
import { runtime, workerModule } from '../runtime';
import { sourcePacks } from '../sources';
import { invoke } from './client';
import { path, importJob } from './protocol';
import { referenceSchema } from './reference';
import { digest } from '../../../packages/engine/data/digest';
import { operator } from './worker';

const origin = 'https://catalog.invalid';
const random = () => randomBytes(32).toString('hex');
function config(from: string, operation: string = importJob) {
  return {
    CATALOG_IMPORT_ORIGIN: origin,
    CATALOG_IMPORT_KEY: random(),
    CATALOG_IMPORT_FROM: from,
    CATALOG_IMPORT_OPERATION: operation,
    CATALOG_IMPORT_RELEASE: catalog.id,
  };
}
function caller(env: ReturnType<typeof config>) {
  return {
    CATALOG_IMPORT_KEY: env.CATALOG_IMPORT_KEY,
    CATALOG_IMPORT_ORIGIN: origin,
    CATALOG_APPROVE_ORIGIN: origin,
    CATALOG_APPROVE_FROM: env.CATALOG_IMPORT_FROM,
    CATALOG_APPROVE_OPERATION: env.CATALOG_IMPORT_OPERATION,
    CATALOG_APPROVE_RELEASE: catalog.id,
  };
}

it('requires runtime enablement, an exact HTTPS target and fresh proof before body or D1 access', async () => {
  const worker = operator('', []);
  const env = config('empty');
  let accessed = false;
  const protectedEnv = {
    ...env,
    get DB(): never {
      accessed = true;
      throw new Error();
    },
  };
  const send: typeof fetch = async (url, init) => {
    const request = new Request(url, init);
    Object.defineProperty(request, 'body', {
      get() {
        accessed = true;
        throw new Error();
      },
    });
    const result = await worker.fetch(request, protectedEnv);
    expect(result.status).toBe(404);
    expect(await result.text()).toBe('{"result":"not_found"}');
    return result;
  };
  const approved = caller(env);
  await send(origin + path, { method: 'POST' });
  await invoke({ ...approved, CATALOG_IMPORT_KEY: random() }, send);
  await invoke({ ...approved, CATALOG_APPROVE_FROM: pilot.id }, send);
  await invoke(approved, async (url, init) => {
    const headers = new Headers(init?.headers);
    headers.set('X-Catalog-Time', String(Date.now() - 120000));
    await send(url, { ...init, headers });
    await send(url, { ...init, method: 'GET' });
    await send(String(url) + '?x', init);
    await send(String(url).replace('https:', 'http:'), init);
    protectedEnv.CATALOG_IMPORT_KEY = '';
    await send(url, init);
    protectedEnv.CATALOG_IMPORT_KEY = env.CATALOG_IMPORT_KEY;
    protectedEnv.CATALOG_IMPORT_RELEASE = '';
    return send(url, init);
  });
  expect(accessed).toBe(false);
  for (const override of [
    { CATALOG_APPROVE_ORIGIN: '' },
    { CATALOG_APPROVE_ORIGIN: 'https://other.invalid' },
    { CATALOG_APPROVE_RELEASE: pilot.id },
    { CATALOG_APPROVE_FROM: catalog.id },
    { CATALOG_APPROVE_OPERATION: '' },
  ]) {
    expect(
      await invoke({ ...approved, ...override }, () => {
        throw new Error('Unexpected fetch');
      }),
    ).toBe(false);
  }
});

it('keeps service access separate from the signing key and refuses redirects and unexpected replies', async () => {
  const credentials = caller(config('empty'));
  const service = random();
  const success = await invoke(
    { ...credentials, CATALOG_SITES_TOKEN: service },
    async (url, init) => {
      const headers = new Headers(init?.headers);
      expect(
        headers.get('OAI-Sites-Authorization') === 'Bearer ' + service,
      ).toBe(true);
      expect(
        JSON.stringify([...headers]).includes(credentials.CATALOG_IMPORT_KEY),
      ).toBe(false);
      expect(
        url === origin + path &&
          init?.redirect === 'error' &&
          init.body === undefined,
      ).toBe(true);
      return Response.json({ result: pilot.id });
    },
  );
  expect(success).toBe(false);
});

it('fails closed without explicit approval and does not print the caller credentials', () => {
  const env = {
    PATH: process.env.PATH,
    CATALOG_IMPORT_KEY: random(),
    CATALOG_SITES_TOKEN: random(),
  };
  const result = spawnSync('bun', ['run', 'catalog:approve'], {
    env,
    encoding: 'utf8',
  });
  expect(result.status).toBe(1);
  const output = result.stdout + result.stderr;
  expect(output.includes('Operation not confirmed')).toBe(true);
  expect(
    output.includes(env.CATALOG_IMPORT_KEY) ||
      output.includes(env.CATALOG_SITES_TOKEN),
  ).toBe(false);
});

it('rolls back both release rows and pointer if the predecessor changes during publication', async () => {
  mkdirSync('.cache', { recursive: true });
  const root = mkdtempSync('.cache/predecessor-');
  const mf = runtime(root);
  try {
    const db = await mf.getD1Database('DB');
    await migrate(db);
    await publish(db, samplePacks(), 'initialize');
    // Simulate a race after the initial read but before the final pointer write.
    await db
      .prepare(
        `CREATE TRIGGER contested AFTER INSERT ON catalog_release
      BEGIN DELETE FROM catalog_current; END`,
      )
      .run();
    await expect(publish(db, sourcePacks(), 'upgrade')).rejects.toThrow(
      /NOT NULL/,
    );
    expect(
      await db
        .prepare('SELECT release_id FROM catalog_current')
        .first('release_id'),
    ).toBe(pilot.id);
    expect(
      await db.prepare('SELECT COUNT(*) AS n FROM catalog_release').first('n'),
    ).toBe(1);
    expect(
      await db.prepare('SELECT COUNT(*) AS n FROM release_pack').first('n'),
    ).toBe(2);
  } finally {
    await mf.dispose();
    rmSync(root, { recursive: true, force: true });
  }
});

it('builds a separate operator and imports both regions only after the reviewed migrations', async () => {
  mkdirSync('.cache', { recursive: true });
  const root = mkdtempSync('.cache/operator-test-');
  const source = runtime(join(root, 'source'));
  let output: string | undefined;
  try {
    const db = await source.getD1Database('DB');
    await migrate(db);
    await publish(db, sourcePacks(), 'initialize');
    const get: typeof fetch = async (url, init) =>
      fetch(new URL(String(url), await source.ready), init);
    const backup = await capture(get);
    const file = join(root, 'backup.json');
    writeFileSync(file, backup);
    const result = execFileSync('bun', ['run', 'catalog:operator', file], {
      encoding: 'utf8',
    });
    output = /^Operator (.+)$/m.exec(result)?.[1];
    if (
      !output ||
      !/^\.cache[/\\]catalog-operator-[\w-]+[/\\]operator.mjs$/.test(output)
    )
      throw new Error('Missing operator');
    const contents = readFileSync(output, 'utf8');
    expect(workerModule().includes('CATALOG_IMPORT')).toBe(false);
    expect((await get(path, { method: 'POST' })).status).toBe(404);
    for (const from of ['empty', pilot.id]) {
      // Keep the directory name short: on Windows, workerd cannot open a D1 file
      // beyond about 250 characters and only reports an internal error.
      const state = join(root, from === 'empty' ? 'empty' : 'pilot');
      expect(state.length).toBeLessThan(40);
      const settings = config(from);
      const bindings = Object.fromEntries(
        Object.entries(settings).map(([name, value]) => [
          name,
          { type: 'text' as const, value },
        ]),
      );
      const mf = new Miniflare({
        host: '127.0.0.1',
        port: 0,
        cf: false,
        telemetry: { enabled: false },
        enableDevRegistry: false,
        logRequests: false,
        resourcePersistencePath: state,
        workers: [
          {
            config: {
              name: 'operator',
              compatibilityDate: '2026-06-01',
              manifest: {
                mainModule: 'worker.js',
                modules: { 'worker.js': { type: 'esm', contents } },
              },
              env: { ...bindings, DB: { type: 'd1', id: 'catalog' } },
            },
          },
        ],
      });
      try {
        const target = await mf.getD1Database('DB');
        const request: typeof fetch = async (url, init) => {
          const response = await mf.dispatchFetch(
            new URL(String(url), origin).href,
            {
              method: init?.method,
              headers: Object.fromEntries(new Headers(init?.headers)),
              body: typeof init?.body === 'string' ? init.body : undefined,
            },
          );
          return new Response(await response.text(), {
            status: response.status,
            headers: Object.fromEntries(response.headers),
          });
        };
        const approval = caller(settings);
        const check = (status: number, result: string) =>
          invoke(approval, async (url, init) => {
            const response = await request(url, init);
            expect(response.status).toBe(status);
            expect(await response.clone().text()).toBe(
              JSON.stringify({ result }),
            );
            return response;
          });
        await check(409, 'schema_mismatch');
        await migrate(target, migrationFiles().slice(0, 1));
        await check(409, 'schema_mismatch');
        // The rejected request must not have written rows or moved the pointer.
        expect(
          await target
            .prepare(
              `SELECT (SELECT COUNT(*) FROM region_pack)
              + (SELECT COUNT(*) FROM catalog_release)
              + (SELECT COUNT(*) FROM catalog_current) AS n`,
            )
            .first('n'),
        ).toBe(0);
        await migrate(target);
        if (from === pilot.id) {
          await check(409, 'release_mismatch');
          await publish(target, samplePacks(), 'initialize');
        }
        await invoke(approval, async (url, init) => {
          const response = await request(url, { ...init, body: '{}' });
          expect(response.status).toBe(400);
          return response;
        });
        if (from === pilot.id) {
          // Two concurrent copies of the same signed request can publish only once.
          await invoke(approval, async (url, init) => {
            const responses = await Promise.all([
              request(url, init),
              request(url, init),
            ]);
            expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
            return responses[0];
          });
        } else {
          expect(await check(200, catalog.id)).toBe(true);
        }
        expect(await capture(request)).toBe(backup);
        await check(409, 'release_mismatch');
        expect(await capture(request)).toBe(backup);
        if (from === pilot.id) await verifyBackfill(target, request, backup);
      } finally {
        await mf.dispose();
      }
    }
  } finally {
    await source.dispose();
    if (
      output &&
      /^\.cache[/\\]catalog-operator-[\w-]+[/\\]operator.mjs$/.test(output)
    )
      rmSync(dirname(output), { recursive: true, force: true });
    rmSync(root, { recursive: true, force: true });
  }
}, 60000);

// This migration and operation exist exclusively in the disposable rehearsal.
async function verifyBackfill(
  db: D1Database,
  get: typeof fetch,
  backup: string,
) {
  const sql = 'ALTER TABLE item ADD COLUMN fixture_label TEXT';
  const files = [
    ...migrationFiles(),
    { name: '0003_fixture.sql', digest: await digest(sql), statements: [sql] },
  ];
  const schema = await referenceSchema(files);
  const job = 'fixture-label-v1';
  const changes: number[] = [];
  const worker = operator(
    backup,
    schema,
    new Map([
      [
        job,
        async (target: D1Database) => {
          const result = await target
            .prepare(
              `UPDATE item SET fixture_label=name
      WHERE fixture_label IS NULL AND pack_id IN (
        SELECT pack_id FROM release_pack JOIN catalog_current USING(release_id)
        WHERE release_id=?
      )`,
            )
            .bind(catalog.id)
            .run();
          changes.push(result.meta.changes);
        },
      ],
    ]),
  );
  const env = config(catalog.id, job);
  const check = async (
    status: number,
    selected = job,
    signed = selected,
    handler = worker,
  ) => {
    let requested = false;
    const ok = await invoke(
      { ...caller(env), CATALOG_APPROVE_OPERATION: signed },
      async (url, init) => {
        requested = true;
        const response = await handler.fetch(new Request(url, init), {
          ...env,
          DB: db,
          CATALOG_IMPORT_OPERATION: selected,
        });
        expect(response.status).toBe(status);
        if (status === 409)
          expect(await response.clone().json()).toEqual({
            result: 'schema_mismatch',
          });
        return response;
      },
    );
    expect(requested).toBe(true);
    expect(ok).toBe(status === 200);
  };
  await check(409);
  expect(changes).toEqual([]);
  await migrate(db, files);
  await check(404, '', job);
  await check(404, 'unregistered-v1');
  await check(404, job, 'wrong-approval-v1');
  await check(404, job, job, operator(backup, schema));
  expect(changes).toEqual([]);
  const filled = () =>
    db
      .prepare('SELECT count(*) AS n FROM item WHERE fixture_label=name')
      .first('n');
  expect(await filled()).toBe(0);
  await check(200);
  expect(await filled()).toBe(521);
  await check(200);
  expect(changes).toEqual([521, 0]);
  expect(await capture(get)).toBe(backup);
  for (const region of ['tal-iv', 'wuling'] as const) {
    const response = await get(
      '/api/catalog/releases/' + pilot.id + '/packs/' + region,
    );
    expect(await digest(await response.text())).toBe(pilot[region]);
  }
}

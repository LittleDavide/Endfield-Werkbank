import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { hostedWorkerModule } from './hosted-build';
import { migrate, migrationFiles } from './migrations';
import { runtime } from './runtime';

it('preserves the existing database and shares multiple plans with guarded writes', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'endfield-plans-'));
  const start = () =>
    runtime(folder, 0, undefined, { contents: hostedWorkerModule() });
  let mf = start();
  const payload = {
    schemaVersion: 2,
    dataVersion: '["tal","wuling"]',
    regions: [],
    transfers: [],
  };
  const id = crypto.randomUUID();
  const other = crypto.randomUUID();
  try {
    const db = await mf.getD1Database('DB');
    await migrate(db, migrationFiles().slice(0, 2));
    await migrate(db);
    await migrate(db);
    expect(
      (
        await db
          .prepare('SELECT name FROM catalog_migration ORDER BY name')
          .all()
      ).results,
    ).toHaveLength(3);
    const request = async (path = '', init?: RequestInit) =>
      fetch(new URL('/api/plans' + path, await mf.ready), init);
    const mutation = async (
      id: string,
      name: string,
      revision?: string,
      origin?: string,
    ) =>
      request('/' + id, {
        method: 'PUT',
        body: JSON.stringify({ name, plan: payload }),
        headers: {
          Origin: origin ?? (await mf.ready).origin,
          'Content-Type': 'application/json',
          ...(revision
            ? { 'If-Match': '"' + revision + '"' }
            : { 'If-None-Match': '*' }),
        },
      });
    expect(await (await request()).json()).toEqual([]);
    expect(
      (await mutation(id, 'Not saved', undefined, 'https://example.com'))
        .status,
    ).toBe(403);
    expect(
      (
        await request('/' + id, {
          method: 'PUT',
          headers: { Origin: (await mf.ready).origin },
        })
      ).status,
    ).toBe(428);
    const created = await mutation(id, 'Wuling');
    expect(created.status).toBe(201);
    const { revision } = (await created.json()) as { revision: string };
    expect((await mutation(other, 'Tal IV')).status).toBe(201);
    expect((await mutation(id, 'Duplicate')).status).toBe(409);
    const list = await request();
    expect(list.headers.get('Cache-Control')).toBe('private, no-store');
    expect(
      ((await list.json()) as { id: string }[]).map((entry) => entry.id).sort(),
    ).toEqual([id, other].sort());
    const read = await request('/' + id);
    expect(await read.json()).toEqual({
      id,
      name: 'Wuling',
      plan: payload,
      revision,
    });
    const race = await Promise.all([
      mutation(id, 'Wuling A', revision),
      mutation(id, 'Wuling B', revision),
    ]);
    expect(race.map(({ status }) => status).sort()).toEqual([200, 409]);
    const saved = (await (await request('/' + id)).json()) as {
      name: string;
      revision: string;
    };
    await mf.dispose();
    mf = start();
    expect(
      ((await (await request('/' + id)).json()) as { name: string }).name,
    ).toBe(saved.name);
    const remove = async (expected: string) =>
      request('/' + id, {
        method: 'DELETE',
        headers: {
          Origin: (await mf.ready).origin,
          'If-Match': '"' + expected + '"',
        },
      });
    expect((await remove(revision)).status).toBe(409);
    expect((await remove(saved.revision)).status).toBe(204);
    expect((await request('/' + id)).status).toBe(404);
    expect((await request('/' + other)).status).toBe(200);
    const malformed = await request('/' + id, {
      method: 'PUT',
      headers: {
        Origin: (await mf.ready).origin,
        'Content-Type': 'application/json',
        'If-None-Match': '*',
      },
      body: '{"name":"Broken","plan":{}}',
    });
    expect(malformed.status).toBe(400);
    const tooLarge = await request('/' + id, {
      method: 'PUT',
      headers: {
        Origin: (await mf.ready).origin,
        'Content-Type': 'application/json',
        'If-None-Match': '*',
      },
      body: ' '.repeat(1_500_001),
    });
    expect(tooLarge.status).toBe(413);
  } finally {
    await mf.dispose();
    rmSync(folder, { recursive: true, force: true });
  }
}, 30_000);

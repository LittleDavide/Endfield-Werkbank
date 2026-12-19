import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { expect, it } from 'vitest';
import { capture, verifyBackup } from '../../packages/engine/data/catalog';
import { migrate, migrationFiles } from './migrations';
import { runtime, workerModule } from './runtime';
import { seed } from './seed';
import { sha256 } from './sources';

it('transports the exact Worker, schema and full catalog into a fresh local D1', async () => {
  const output = execFileSync('bun', ['run', 'catalog:acceptance'], {
    encoding: 'utf8',
  });
  const transport = /^Transport (.+)$/m.exec(output)?.[1];
  if (
    !transport ||
    !/^\.cache[/\\]catalog-acceptance-[\w-]+[/\\]transport$/.test(transport)
  )
    throw new Error('Missing transport');
  const root = dirname(transport);
  const read = (file: string) => readFileSync(join(transport, file), 'utf8');
  try {
    expect(read('dist/server/index.js')).toBe(workerModule());
    for (const { name, digest } of migrationFiles()) {
      const source = read('dist/drizzle/' + name).replaceAll(
        '\n--> statement-breakpoint\n',
        '\n\n',
      );
      expect(sha256(source)).toBe(digest);
    }
    for (const line of read('SHA256SUMS').trim().split('\n')) {
      const [hash, file] = line.split('  ');
      expect(sha256(read(file!))).toBe(hash);
    }
    const backup = read('backup.json');
    const data = await verifyBackup(backup);
    expect(JSON.parse(data.current).packs).toHaveLength(2);
    await expect(
      capture(async (path, options) => {
        expect(options).toMatchObject({
          redirect: 'error',
          mode: 'same-origin',
          cache: 'no-store',
        });
        expect(path).toBe('/api/catalog/current');
        return new Response(new TextEncoder().encode('\uFEFF' + data.current), {
          headers: { 'Content-Type': 'application/json' },
        });
      }),
    ).rejects.toThrow('hash mismatch');
    for (const part of ['current', 'tal-iv', 'wuling'] as const) {
      const modified = JSON.stringify({ ...data, [part]: data[part] + ' ' });
      await expect(verifyBackup(modified)).rejects.toThrow('hash mismatch');
    }
    await expect(
      verifyBackup(JSON.stringify({ ...data, sql: 'unexpected' })),
    ).rejects.toThrow('format');
    const mf = runtime(join(root, 'existing'));
    try {
      const db = await mf.getD1Database('DB');
      await migrate(db);
      await expect(seed(db, backup + ' ')).rejects.toThrow('format');
      const current = await seed(db, backup);
      await expect(seed(db, backup)).rejects.toThrow('empty catalog');
      expect(
        await db
          .prepare('SELECT release_id FROM catalog_current')
          .first('release_id'),
      ).toBe(current);
    } finally {
      await mf.dispose();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 60000);

it('rejects unsuccessful responses and malformed UTF-8', async () => {
  await expect(
    capture(async () => Response.json({}, { status: 503 })),
  ).rejects.toThrow('Unexpected response');
  const response = (body: Uint8Array<ArrayBuffer>) =>
    new Response(body, { headers: { 'content-type': 'application/json' } });
  await expect(
    capture(async () => response(new Uint8Array([255]))),
  ).rejects.toThrow();
});

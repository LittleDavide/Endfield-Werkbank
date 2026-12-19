import { execFileSync } from 'node:child_process';
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { capture, verifyBackup } from '../../packages/engine/data/catalog';
import { publish } from './database';
import { migrate, migrationFiles } from './migrations';
import { runtime, workerModule } from './runtime';
import { sha256, sourcePacks } from './sources';

const breakpoint = '\n--> statement-breakpoint\n';

async function readApi(mf: ReturnType<typeof runtime>, read = capture) {
  const origin = await mf.ready;
  return read((path, options) => fetch(new URL(String(path), origin), options));
}

async function localBackup(directory: string) {
  const mf = runtime(directory);
  try {
    const db = await mf.getD1Database('DB');
    await migrate(db);
    await publish(db, sourcePacks(), 'initialize');
    return await readApi(mf);
  } finally {
    await mf.dispose();
  }
}

function build(directory: string, backup: string) {
  mkdirSync(join(directory, 'dist/server'), { recursive: true });
  mkdirSync(join(directory, 'dist/drizzle'), { recursive: true });
  const digests: string[] = [];
  function emit(file: string, text: string) {
    writeFileSync(join(directory, file), text, { flag: 'wx' });
    digests.push(`${sha256(text)}  ${file}`);
  }
  emit('dist/server/index.js', workerModule());
  for (const { name, statements } of migrationFiles()) {
    emit(`dist/drizzle/${name}`, statements.join(breakpoint) + '\n');
  }
  // Operator-only modules are deliberately outside dist and never imported by the Worker.
  for (const [entry, file] of [
    ['apps/api/seed.ts', 'seed.mjs'],
    ['packages/engine/data/catalog.ts', 'capture.mjs'],
  ] as const) {
    const code = execFileSync(
      'bun',
      ['build', entry, '--target=browser', '--format=esm'],
      { encoding: 'utf8', maxBuffer: 4_000_000 },
    );
    emit(file, code);
  }
  emit('backup.json', backup);
  emit('LICENSE', readFileSync('LICENSE', 'utf8'));
  emit('ZOD-LICENSE', readFileSync('node_modules/zod/LICENSE', 'utf8'));
  emit('SHA256SUMS', digests.join('\n') + '\n');
}

// Always rebuild executable code and migrations from this checkout. The only
// external input allowed for recovery is a hash-pinned data file.
async function restore(directory: string, dbDirectory: string) {
  const text = (path: string) => readFileSync(join(directory, path), 'utf8');
  const { seed }: typeof import('./seed') = await import(
    pathToFileURL(join(directory, 'seed.mjs')).href
  );
  const reader: typeof import('../../packages/engine/data/catalog') =
    await import(pathToFileURL(join(directory, 'capture.mjs')).href);
  const mf = runtime(dbDirectory, 0, undefined, {
    contents: text('dist/server/index.js'),
  });
  try {
    const db = await mf.getD1Database('DB');
    await migrate(
      db,
      migrationFiles().map(({ name, digest }) => {
        const sql = text(`dist/drizzle/${name}`);
        if (sha256(sql.replaceAll(breakpoint, '\n\n')) !== digest)
          throw new Error('Migration transport mismatch');
        return { name, digest, statements: sql.split(breakpoint) };
      }),
    );
    const raw = text('backup.json');
    const id = await seed(db, raw);
    const restored = await readApi(mf, (get) =>
      reader.capture(
        get,
        id === reader.pilot.id ? reader.pilot : reader.catalog,
      ),
    );
    if (!Buffer.from(restored).equals(Buffer.from(raw)))
      throw new Error('Restored responses differ');
    return id;
  } finally {
    await mf.dispose();
  }
}

function readBackup(file: string) {
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.size > 1_000_000)
    throw new Error('Expected a local catalog backup under 1 MB');
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
    readFileSync(file),
  );
}

const [file, ...extra] = process.argv.slice(2);
if (
  extra.length ||
  (file !== undefined && (!file.endsWith('.json') || file.includes('://')))
)
  throw new Error('Expected one local JSON backup or no arguments');
mkdirSync('.cache', { recursive: true });
const root = mkdtempSync('.cache/catalog-acceptance-');
const bundle = join(root, 'transport');
const scratch = join(root, 'scratch');
try {
  const backup = file
    ? readBackup(file)
    : await localBackup(join(scratch, 'source'));
  await verifyBackup(backup);
  build(bundle, backup);
  const destination = join(file ? root : scratch, 'restored');
  const id = await restore(bundle, destination);
  console.log('Verified catalog', id);
  console.log('Transport', bundle);
  if (file) console.log('Recovered local D1', destination);
} catch (error) {
  rmSync(root, { recursive: true, force: true });
  throw error;
} finally {
  rmSync(scratch, { recursive: true, force: true });
}

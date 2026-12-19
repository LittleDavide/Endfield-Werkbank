import type { D1Database } from '@cloudflare/workers-types';
import { catalog, pilot } from '../../../packages/engine/data/catalog';
import { digest } from '../../../packages/engine/data/digest';
import { seed } from '../seed';
import reader from '../worker';
import { approved, decode, key, message, path, importJob } from './protocol';

type Env = {
  DB: D1Database;
  CATALOG_IMPORT_ORIGIN?: string;
  CATALOG_IMPORT_OPERATION?: string;
  CATALOG_IMPORT_FROM?: string;
  CATALOG_IMPORT_RELEASE?: string;
  CATALOG_IMPORT_KEY?: string;
};

function reply(status: number, result: string) {
  return Response.json(
    { result },
    { status, headers: { 'Cache-Control': 'no-store' } },
  );
}

async function authorized(request: Request, env: Env) {
  const approval = approved(
    env.CATALOG_IMPORT_ORIGIN,
    env.CATALOG_IMPORT_FROM,
    env.CATALOG_IMPORT_RELEASE,
    env.CATALOG_IMPORT_OPERATION,
  );
  if (
    !approval ||
    request.url !== approval.origin + path ||
    request.method !== 'POST'
  )
    return;
  const time = request.headers.get('X-Catalog-Time');
  const signature = decode(request.headers.get('X-Catalog-Signature'));
  if (
    !time ||
    !/^\d{13}$/.test(time) ||
    Math.abs(Date.now() - Number(time)) > 60000 ||
    !signature
  )
    return;
  const secret = await key(env.CATALOG_IMPORT_KEY, 'verify');
  if (
    secret &&
    (await crypto.subtle.verify(
      'HMAC',
      secret,
      signature,
      message(approval, time),
    ))
  )
    return approval;
}

// Verify the actual migration-owned objects, including the four protection
// triggers. Neither a local ledger nor a provider-specific journal is required.
export async function catalogSchema(db: D1Database) {
  const { results } = await db
    .prepare(
      `SELECT sql FROM sqlite_schema
    WHERE sql IS NOT NULL AND tbl_name IN ('region_pack','item','building_variant',
      'recipe','recipe_line','recipe_tag','catalog_release','release_pack','catalog_current')`,
    )
    .all<{ sql: string }>();
  return results.map((row) => row.sql).sort();
}

async function schemaMatches(db: D1Database, schema: string[]) {
  const statements = await catalogSchema(db);
  return (
    statements.length === schema.length &&
    statements.every((sql, i) => sql === schema[i])
  );
}

async function matchesCurrent(db: D1Database, from: string) {
  const { results } = await db
    .prepare(
      `SELECT c.release_id,r.manifest,p.region,p.snapshot
    FROM catalog_current c LEFT JOIN catalog_release r ON c.release_id=r.id
    LEFT JOIN release_pack p ON p.release_id=r.id ORDER BY p.region`,
    )
    .all<{
      release_id: string;
      manifest: string;
      region: string;
      snapshot: string;
    }>();
  if (from === 'empty') return results.length === 0;
  const pins = from === pilot.id ? pilot : catalog;
  const [tal, wuling] = results;
  return (
    results.length === 2 &&
    tal?.release_id === pins.id &&
    tal.region === 'tal-iv' &&
    wuling?.region === 'wuling' &&
    (await digest(tal.manifest)) === pins.current &&
    (await digest(tal.snapshot)) === pins['tal-iv'] &&
    (await digest(wuling.snapshot)) === pins.wuling
  );
}

// Only the separately built operator artifact imports this module.
// Its input and expected schema are fixed at build time, never supplied by HTTP.
type Backfill = (db: D1Database) => Promise<void>;

export function operator(
  backup: string,
  schema: string[],
  backfills: ReadonlyMap<string, Backfill> = new Map(),
) {
  return {
    async fetch(request: Request, env: Env) {
      if (new URL(request.url).pathname !== path)
        return reader.fetch(request, env);
      try {
        const approval = await authorized(request, env);
        if (!approval) return reply(404, 'not_found');
        // Only trusted build-time registrations can add an operation. The
        // server selects exactly one and the caller must sign the same ID.
        const run =
          approval.operation === importJob
            ? (db: D1Database) =>
                seed(
                  db,
                  backup,
                  approval.from === 'empty' ? 'initialize' : 'upgrade',
                  catalog.id,
                )
            : backfills.get(approval.operation);
        if (!run) return reply(404, 'not_found');
        // workerd may represent a zero-length POST as an empty stream.
        // Stop at the first chunk and never buffer or parse a caller payload.
        const body = request.body?.getReader();
        if (body && !(await body.read()).done) {
          await body.cancel();
          return reply(400, 'unexpected_body');
        }
        if (!(await schemaMatches(env.DB, schema)))
          return reply(409, 'schema_mismatch');
        if (!(await matchesCurrent(env.DB, approval.from)))
          return reply(409, 'release_mismatch');
        await run(env.DB);
        return reply(200, approval.release);
      } catch {
        // No provider diagnostics, headers, request data or credentials in responses.
        return reply(409, 'import_failed');
      }
    },
  };
}

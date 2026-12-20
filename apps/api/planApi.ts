import type { D1Database } from '@cloudflare/workers-types';
import { parsePlan, type Plan } from '../../packages/engine/data/plan';

const uuid = '[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}';
const path = new RegExp('^/api/plans/(' + uuid + ')$');
const revisionTag = new RegExp('^"(' + uuid + ')"$');
const limit = 1_500_000;
const capacity = 128;
const headers = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
};

function failure(status: number, error: string, allow?: string) {
  return Response.json(
    { error },
    { status, headers: { ...headers, ...(allow ? { Allow: allow } : {}) } },
  );
}

async function readText(request: Request) {
  if (Number(request.headers.get('Content-Length')) > limit) return null;
  const reader = request.body?.getReader();
  if (!reader) return '';
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const parts: string[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return parts.join('') + decoder.decode();
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        return null;
      }
      parts.push(decoder.decode(value, { stream: true }));
    }
  } finally {
    reader.releaseLock();
  }
}

export async function planApi(request: Request, db: D1Database) {
  const url = new URL(request.url);
  const id = path.exec(url.pathname)?.[1];
  const listing = url.pathname === '/api/plans';
  if (!listing && !id) return failure(404, 'not_found');
  if (request.method !== 'GET') {
    if (!id || !['PUT', 'DELETE'].includes(request.method))
      return failure(
        405,
        'method_not_allowed',
        listing ? 'GET' : 'GET, PUT, DELETE',
      );
    // The private Sites gateway is the authorization boundary. Keep mutations
    // same-origin even when the signed-in browser can reach this shared space.
    if (request.headers.get('Origin') !== url.origin)
      return failure(403, 'wrong_origin');
  }

  if (request.method === 'GET') {
    if (listing) {
      const { results } = await db
        .prepare(
          'SELECT id, name FROM shared_plan ORDER BY updated_at DESC, id LIMIT 128',
        )
        .all<{ id: string; name: string }>();
      return Response.json(results, { headers });
    }
    const row = await db
      .prepare('SELECT name, revision, payload FROM shared_plan WHERE id = ?')
      .bind(id)
      .first<{ name: string; revision: string; payload: string }>();
    if (!row) return failure(404, 'not_found');
    return Response.json(
      {
        id,
        name: row.name,
        revision: row.revision,
        plan: JSON.parse(row.payload),
      },
      {
        headers: { ...headers, ETag: '"' + row.revision + '"' },
      },
    );
  }

  const ifMatch = request.headers.get('If-Match');
  const ifNoneMatch = request.headers.get('If-None-Match');
  const expected = revisionTag.exec(ifMatch ?? '')?.[1];
  const create = request.method === 'PUT' && !ifMatch && ifNoneMatch === '*';
  if (!create && (!expected || ifNoneMatch !== null))
    return failure(428, 'revision_required');

  if (request.method === 'DELETE') {
    const removed = await db
      .prepare('DELETE FROM shared_plan WHERE id = ? AND revision = ?')
      .bind(id, expected)
      .run();
    return removed.meta.changes === 1
      ? new Response(null, { status: 204, headers })
      : failure(409, 'plan_conflict');
  }

  if (
    request.headers
      .get('Content-Type')
      ?.split(';', 1)[0]
      ?.trim()
      .toLowerCase() !== 'application/json'
  )
    return failure(415, 'json_required');
  let name: string, plan: Plan;
  try {
    const body = await readText(request);
    if (body === null) return failure(413, 'plan_too_large');
    const value = JSON.parse(body);
    name = typeof value?.name === 'string' ? value.name.trim() : '';
    if (
      !name ||
      name.length > 120 ||
      [...name].some(
        (character) =>
          character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
      )
    )
      return failure(400, 'invalid_name');
    plan = parsePlan(value.plan);
  } catch {
    return failure(400, 'invalid_plan');
  }
  const payload = JSON.stringify(plan);
  if (new TextEncoder().encode(payload).byteLength > limit)
    return failure(413, 'plan_too_large');
  const revision = crypto.randomUUID();
  const changed = create
    ? await db
        .prepare(
          `INSERT INTO shared_plan (id, name, revision, updated_at, payload)
         SELECT ?, ?, ?, ?, ? WHERE (SELECT count(*) FROM shared_plan) < ?
         ON CONFLICT(id) DO NOTHING`,
        )
        .bind(id, name, revision, Date.now(), payload, capacity)
        .run()
    : await db
        .prepare(
          `UPDATE shared_plan SET name = ?, revision = ?, updated_at = ?, payload = ?
         WHERE id = ? AND revision = ?`,
        )
        .bind(name, revision, Date.now(), payload, id, expected)
        .run();
  if (changed.meta.changes !== 1) {
    if (
      create &&
      !(await db
        .prepare('SELECT id FROM shared_plan WHERE id = ?')
        .bind(id)
        .first())
    )
      return failure(422, 'plan_limit');
    return failure(409, 'plan_conflict');
  }
  return Response.json({ revision }, { status: create ? 201 : 200, headers });
}

import type { D1Database } from '@cloudflare/workers-types';

function error(status: number, code: string) {
  const headers = new Headers({ 'Cache-Control': 'no-store' });
  if (status === 405) headers.set('Allow', 'GET');
  return Response.json({ error: code }, { status, headers });
}

export default {
  async fetch(request: Request, { DB }: { DB: D1Database }) {
    const { pathname } = new URL(request.url);
    const current = pathname === '/api/catalog/current';
    const pack =
      /^\/api\/catalog\/releases\/([a-f0-9]{64})\/packs\/([a-z0-9-]+)$/.exec(
        pathname,
      );
    if (!current && !pack) return error(404, 'not_found');
    if (request.method !== 'GET') return error(405, 'method_not_allowed');

    try {
      const body = pack
        ? await DB.prepare(
            'SELECT snapshot FROM release_pack WHERE release_id = ? AND region = ?',
          )
            .bind(pack[1], pack[2])
            .first<string>('snapshot')
        : await DB.prepare(
            'SELECT manifest FROM catalog_current JOIN catalog_release ON id = release_id WHERE singleton = 1',
          ).first<string>('manifest');
      if (!body)
        return pack
          ? error(404, 'not_found')
          : error(503, 'catalog_unavailable');
      return new Response(body, {
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': pack
            ? 'private, max-age=31536000, immutable'
            : 'no-store',
        },
      });
    } catch {
      return error(503, 'catalog_unavailable');
    }
  },
};

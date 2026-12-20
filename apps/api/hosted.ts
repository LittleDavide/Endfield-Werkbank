import type { D1Database } from '@cloudflare/workers-types';
import catalog from './worker';
import { planApi } from './planApi';

export default {
  async fetch(
    request: Request,
    env: {
      DB: D1Database;
      ASSETS?: { fetch(request: Request): Promise<Response> };
    },
  ) {
    const { pathname } = new URL(request.url);
    if (pathname === '/api/plans' || pathname.startsWith('/api/plans/')) {
      try {
        return await planApi(request, env.DB);
      } catch {
        return Response.json(
          { error: 'plans_unavailable' },
          {
            status: 503,
            headers: { 'Cache-Control': 'private, no-store' },
          },
        );
      }
    }
    if (pathname.startsWith('/api/')) return catalog.fetch(request, env);
    if (request.method !== 'GET' && request.method !== 'HEAD')
      return new Response('Method not allowed', {
        status: 405,
        headers: { Allow: 'GET, HEAD' },
      });
    if (
      pathname !== '/' &&
      pathname !== '/index.html' &&
      !pathname.startsWith('/assets/')
    )
      return new Response('Not found', { status: 404 });
    if (!env.ASSETS)
      return new Response('Planner assets unavailable', { status: 503 });
    const asset = await env.ASSETS.fetch(request);
    if (pathname !== '/' && pathname !== '/index.html') return asset;
    const shell = new Response(asset.body, asset);
    shell.headers.set('Cache-Control', 'private, no-store');
    return shell;
  },
};

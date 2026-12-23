import { access, readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { BrowserContext, Page } from '@playwright/test';

export const dist = fileURLToPath(new URL('../dist', import.meta.url));

const contentTypes: Record<string, string> = {
  '.css': 'text/css',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

/** The package itself: the page and its hashed assets, never an API. */
function isPackagePath(path: string) {
  return path === '/' || path.startsWith('/assets/');
}

/**
 * Serves one directory on an ephemeral loopback port and logs every request.
 * A missing file is a 404 on purpose: there is no fallback to index.html.
 */
export async function servePackage(directory: string) {
  await access(join(directory, 'index.html')).catch(() => {
    throw new Error(`No built package in ${directory}. Run \`bun run build\`.`);
  });
  const root = resolve(directory);
  const requests: { path: string; status: number }[] = [];
  const server = createServer(async (request, response) => {
    const { pathname } = new URL(request.url ?? '/', 'http://127.0.0.1');
    const file = resolve(
      root,
      '.' + (pathname === '/' ? '/index.html' : pathname),
    );
    const body = file.startsWith(root + sep)
      ? await readFile(file).catch(() => null)
      : null;
    requests.push({ path: pathname, status: body ? 200 : 404 });
    response.writeHead(body ? 200 : 404, {
      'content-type': contentTypes[extname(file)] ?? 'application/octet-stream',
    });
    response.end(body);
  });
  // The package needs no socket. Log an attempt that got this far and drop it.
  server.on('upgrade', (request, socket) => {
    requests.push({ path: request.url ?? '/', status: 404 });
    socket.destroy();
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as AddressInfo;
  return {
    origin: `http://127.0.0.1:${port}`,
    requests,
    async close() {
      server.closeAllConnections();
      await new Promise((done) => server.close(done));
    },
  };
}

/**
 * Lets the browser load nothing but the package from `origin`. Every other
 * request and page socket is aborted and listed in `blocked`. Script errors,
 * failed requests, error responses and worker sockets are listed in `errors`.
 */
export async function watchBrowser(context: BrowserContext, origin: string) {
  const blocked: string[] = [];
  const errors: string[] = [];
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === origin && isPackagePath(url.pathname))
      return route.continue();
    blocked.push(url.href);
    await route.abort('blockedbyclient');
  });
  await context.routeWebSocket(/.*/, async (socket) => {
    blocked.push(socket.url());
    await socket.close();
  });
  // routeWebSocket does not reach dedicated workers. Their sockets cannot be
  // aborted here, but the page still reports them.
  const watchSockets = (page: Page) =>
    page.on('websocket', (socket) =>
      errors.push(`Unblocked WebSocket ${socket.url()}`),
    );
  context.pages().forEach(watchSockets);
  context.on('page', watchSockets);
  context.on('weberror', (error) => errors.push(error.error().message));
  context.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  context.on('requestfailed', (request) =>
    errors.push(`${request.failure()?.errorText} ${request.url()}`),
  );
  context.on('response', (response) => {
    if (response.status() >= 400)
      errors.push(`HTTP ${response.status()} ${response.url()}`);
  });
  return { blocked, errors };
}

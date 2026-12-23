import { access, readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join, resolve, sep } from 'node:path';
import type { Duplex } from 'node:stream';
import { fileURLToPath } from 'node:url';
import type { Browser } from '@playwright/test';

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
 *
 * The browser under test also has this server as its only proxy. Requests for
 * other origins and all sockets end here, are listed in `refused` and are never
 * forwarded.
 */
export async function servePackage(directory: string) {
  await access(join(directory, 'index.html')).catch(() => {
    throw new Error(`No built package in ${directory}. Run \`bun run build\`.`);
  });
  const root = resolve(directory);
  const requests: { path: string; status: number }[] = [];
  const refused: string[] = [];
  let origin = '';
  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', origin);
    if (url.origin !== origin) {
      refused.push(`${request.method} ${url.href}`);
      response.writeHead(403).end();
      return;
    }
    const { pathname } = url;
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
  // A proxied socket arrives as CONNECT, a direct one as an upgrade.
  const refuse = (request: IncomingMessage, socket: Duplex) => {
    refused.push(`${request.method} ${request.url}`);
    socket.on('error', () => {});
    socket.end('HTTP/1.1 403 Forbidden\r\n\r\n', () => socket.destroy());
  };
  server.on('connect', refuse);
  server.on('upgrade', refuse);
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    origin,
    requests,
    refused,
    async close() {
      server.closeAllConnections();
      await new Promise((done) => server.close(done));
    },
  };
}

/**
 * Opens a fresh page that can only reach the network through `server`, and lets
 * it load nothing but the package. Other requests are aborted and listed in
 * `blocked`, as is the address of each socket the page or a dedicated worker
 * opens. Script errors, failed requests and error responses are listed in
 * `errors`.
 */
export async function openPackage(
  browser: Browser,
  server: Awaited<ReturnType<typeof servePackage>>,
) {
  const context = await browser.newContext({
    // `<-loopback>` makes Chromium use the proxy for 127.0.0.1 too.
    proxy: { server: server.origin, bypass: '<-loopback>' },
    // A service worker could answer requests past the request filter.
    serviceWorkers: 'block',
  });
  const blocked: string[] = [];
  const errors: string[] = [];
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === server.origin && isPackagePath(url.pathname))
      return route.continue();
    blocked.push(url.href);
    await route.abort('blockedbyclient');
  });
  // The proxy refuses the socket; this only records the address it was for.
  context.on('page', (page) =>
    page.on('websocket', (socket) => blocked.push(socket.url())),
  );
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
  return {
    page: await context.newPage(),
    blocked,
    errors,
    close: () => context.close(),
  };
}

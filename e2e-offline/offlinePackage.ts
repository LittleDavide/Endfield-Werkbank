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

/** Loading the page or one of its hashed assets. Never an API. */
function isPackageRequest(method: string, url: URL, origin: string) {
  return (
    method === 'GET' &&
    url.origin === origin &&
    (url.pathname === '/' || url.pathname.startsWith('/assets/'))
  );
}

/**
 * Serves one directory on an ephemeral loopback port and logs every request it
 * answers. A missing file is a 404 on purpose: there is no fallback to
 * index.html.
 *
 * The browser under test also has this server as its only proxy. Every request
 * that does not load the package, and every socket, is listed in `refused`, not
 * answered and never forwarded. This also holds where the request filter of
 * `openPackage` sees nothing, as in a shared worker.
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
    if (!isPackageRequest(request.method ?? '', url, origin)) {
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
 * opens. Script errors, failed requests, error responses and the start of a
 * shared worker are listed in `errors`.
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
    if (isPackageRequest(route.request().method(), url, server.origin))
      return route.continue();
    blocked.push(url.href);
    await route.abort('blockedbyclient');
  });
  // Nothing reports the errors inside a shared worker, so starting one is an
  // error itself. Only documents can start one.
  await context.addInitScript(() => {
    window.SharedWorker = class extends window.SharedWorker {
      constructor(url: string | URL, options?: string | WorkerOptions) {
        console.error(`Unobservable shared worker ${url}`);
        super(url, options);
      }
    };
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

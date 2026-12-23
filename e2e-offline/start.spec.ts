import {
  cp,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import type { Plan } from '../packages/engine/data/plan';
import { dist, servePackage, watchBrowser } from './offlinePackage';

function grid(page: Page, size: number) {
  return page
    .getByTestId('planner-canvas')
    .and(
      page.getByRole('img', { name: `Raster mit ${size} × ${size} Feldern` }),
    );
}

async function plannerReady(page: Page, size: number) {
  await expect(grid(page, size)).toBeVisible();
  await expect(page.getByTestId('plan-save-status')).toHaveText('Gespeichert');
}

async function exportPlan(page: Page): Promise<Plan> {
  await page.getByRole('button', { name: 'Plan', exact: true }).click();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'JSON exportieren' }).click();
  const path = await (await pending).path();
  return JSON.parse(await readFile(path, 'utf8'));
}

function refineries(plan: Plan, regionId: string) {
  return plan.regions
    .filter(({ id }) => id === regionId)
    .flatMap(({ sites }) => sites)
    .flatMap(({ entities }) => entities)
    .filter(({ typeId }) => typeId === 'furnance_1');
}

/**
 * The built package has no test API, so this clicks into the upper left part of
 * the board. The fitted board is a centered square inside the canvas.
 */
async function placeRefinery(page: Page) {
  await page.getByTestId('category-basicProduction').click();
  await page.getByTestId('tool-furnance_1').click();
  const box = (await page.getByTestId('planner-canvas').boundingBox())!;
  const side = Math.min(box.width, box.height);
  await page.mouse.click(
    box.x + box.width / 2 - side / 4,
    box.y + box.height / 2 - side / 4,
  );
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('plan-save-status')).toHaveText('Gespeichert');
}

/** Runs `check` on a disposable copy of the package, so it can be damaged. */
async function withPackageCopy(check: (copy: string) => Promise<void>) {
  const copy = await mkdtemp(join(tmpdir(), 'werkbank-offline-'));
  try {
    await cp(dist, copy, { recursive: true });
    await check(copy);
  } finally {
    await rm(copy, { recursive: true, force: true });
  }
}

test('starts the built package offline and restores both regions', async ({
  context,
  page,
}) => {
  const server = await servePackage(dist);
  const browser = await watchBrowser(context, server.origin);
  try {
    await page.goto(server.origin);
    await expect(
      page.getByRole('heading', { name: 'Endfield Factory Planner' }),
    ).toBeVisible();
    const region = page.getByTestId('region-select');
    await expect(region).toHaveValue('tal-iv');
    await plannerReady(page, 80);
    await expect(page.getByTestId('active-plan')).toHaveText('Mein Plan');
    const fresh = await exportPlan(page);
    expect(refineries(fresh, 'tal-iv')).toHaveLength(0);
    expect(refineries(fresh, 'wuling')).toHaveLength(0);

    await placeRefinery(page);
    await region.selectOption({ label: 'Wuling' });
    await plannerReady(page, 100);
    await placeRefinery(page);
    const edited = await exportPlan(page);
    expect(refineries(edited, 'tal-iv')).toHaveLength(1);
    expect(refineries(edited, 'wuling')).toHaveLength(1);

    await page.reload();
    await expect(page.getByTestId('active-plan')).toHaveText('Mein Plan');
    await region.selectOption({ label: 'Tal IV' });
    await plannerReady(page, 80);
    await region.selectOption({ label: 'Wuling' });
    await plannerReady(page, 100);
    expect(await exportPlan(page)).toEqual(edited);

    // Let started font and image loads finish before judging the whole run.
    await page.evaluate(async () => {
      await document.fonts.ready;
    });
    await page.waitForFunction(() =>
      Array.from(document.images).every((image) => image.complete),
    );
  } finally {
    // Also after a failed step, so the report names what the page tried.
    expect.soft(browser.blocked, 'blocked requests').toEqual([]);
    expect.soft(browser.errors, 'browser errors').toEqual([]);
    expect
      .soft(
        server.requests.filter(({ status }) => status !== 200),
        'missing files',
      )
      .toEqual([]);
    await server.close();
  }
});

test('blocks and reports every attempt to leave the package', async ({
  context,
  page,
}) => {
  const server = await servePackage(dist);
  // A second loopback origin with the same files. The DNS rule lets it through.
  const neighbour = await servePackage(dist);
  try {
    const browser = await watchBrowser(context, server.origin);
    await page.goto(server.origin);
    await plannerReady(page, 80);
    const entry = await page.locator('script[type=module]').getAttribute('src');
    const foreignAsset = new URL(entry!, neighbour.origin).href;
    const socketOrigin = server.origin.replace('http:', 'ws:');

    await page.evaluate(
      async ({ foreignAsset, socketOrigin }) => {
        await fetch('/api/catalog/current').catch(() => {});
        await fetch('https://catalog.invalid/page', { mode: 'no-cors' }).catch(
          () => {},
        );
        await fetch(foreignAsset, { mode: 'no-cors' }).catch(() => {});
        await fetch('/index.html').catch(() => {});
        const socket = new WebSocket(`${socketOrigin}/page-socket`);
        await new Promise((done) => (socket.onclose = done));

        const source = `fetch('${location.origin}/api/from-worker')
          .catch(() => {})
          .then(() => {
            const socket = new WebSocket('${socketOrigin}/worker-socket');
            socket.onclose = () => postMessage('done');
          });`;
        const worker = new Worker(
          URL.createObjectURL(
            new Blob([source], { type: 'application/javascript' }),
          ),
        );
        await new Promise((done) => (worker.onmessage = done));
        worker.terminate();
      },
      { foreignAsset, socketOrigin },
    );

    expect(browser.blocked).toEqual([
      `${server.origin}/api/catalog/current`,
      'https://catalog.invalid/page',
      foreignAsset,
      `${server.origin}/index.html`,
      `${socketOrigin}/page-socket`,
      `${server.origin}/api/from-worker`,
    ]);
    await expect
      .poll(() => browser.errors)
      .toContain(`Unblocked WebSocket ${socketOrigin}/worker-socket`);
    // Only the worker socket, which cannot be aborted, reaches a server.
    expect(
      server.requests
        .map(({ path }) => path)
        .filter((path) => path !== '/' && !path.startsWith('/assets/')),
    ).toEqual(['/worker-socket']);
    expect(neighbour.requests).toEqual([]);
  } finally {
    await neighbour.close();
    await server.close();
  }
});

test('reports uncaught script errors of an otherwise working start', async ({
  context,
  page,
}) => {
  await withPackageCopy(async (copy) => {
    const index = join(copy, 'index.html');
    const html = await readFile(index, 'utf8');
    const script = `<script>
      setTimeout(() => { throw new Error('offline-control-page'); });
      new Worker(URL.createObjectURL(
        new Blob(["throw new Error('offline-control-worker')"]),
      ));
    </script>`;
    expect(html).toContain('</body>');
    await writeFile(index, html.replace('</body>', `${script}</body>`));

    const server = await servePackage(copy);
    try {
      const browser = await watchBrowser(context, server.origin);
      await page.goto(server.origin);
      await plannerReady(page, 80);
      await expect
        .poll(() => browser.errors)
        .toEqual(
          expect.arrayContaining([
            'offline-control-page',
            expect.stringContaining('offline-control-worker'),
          ]),
        );
    } finally {
      await server.close();
    }
  });
});

for (const { asset, pattern, starts } of [
  { asset: 'region data', pattern: /^bundled-.*\.js$/, starts: false },
  {
    asset: 'interface font',
    pattern: /^inter-latin-400-normal-.*\.woff2$/,
    starts: true,
  },
]) {
  test(`detects a package without its ${asset}`, async ({ context, page }) => {
    await withPackageCopy(async (copy) => {
      const found = (await readdir(join(copy, 'assets'))).filter((name) =>
        pattern.test(name),
      );
      expect(found).toHaveLength(1);
      await rm(join(copy, 'assets', found[0]!));

      const server = await servePackage(copy);
      try {
        const browser = await watchBrowser(context, server.origin);
        await page.goto(server.origin);
        if (starts) await plannerReady(page, 80);
        else await expect(page.getByRole('alert')).toBeVisible();
        await expect(page.getByTestId('planner-canvas')).toHaveCount(
          starts ? 1 : 0,
        );
        const path = `/assets/${found[0]}`;
        await expect
          .poll(() => browser.errors)
          .toContain(`HTTP 404 ${server.origin}${path}`);
        expect(server.requests).toContainEqual({ path, status: 404 });
      } finally {
        await server.close();
      }
    });
  });
}

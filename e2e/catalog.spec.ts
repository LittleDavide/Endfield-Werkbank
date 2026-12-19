import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { runtime } from '../apps/api/runtime';
import { prepareStore } from '../apps/api/startup';
import { catalog } from '../packages/engine/data/catalog';

test('served planner retries a whole release before opening a v2 plan', async ({
  page,
}, info) => {
  test.setTimeout(60000);
  // Production bundle with a disposable D1, independent of the Vite dev server.
  const assets = info.outputPath('client');
  const store = info.outputPath('db');
  execFileSync('bun', ['run', 'build:catalog', '--outDir', assets], {
    stdio: 'pipe',
  });
  await prepareStore(store);
  const mf = runtime(store, 0, assets);
  try {
    const origin = await mf.ready;
    const current = '/api/catalog/current';
    const base = '/api/catalog/releases/' + catalog.id + '/packs/';
    const requests: string[] = [];
    const retry = page.getByRole('button', { name: 'Erneut versuchen' });
    await page.route('**/api/**', async (route) => {
      const url = new URL(route.request().url());
      expect(url.origin).toBe(origin.origin);
      requests.push(url.pathname);
      if (requests.length === 1) return route.fulfill({ status: 503 });
      if (requests.length === 4)
        return route.fulfill({
          contentType: 'application/json',
          body: await readFile('data/packs/tal-iv.json'),
        });
      await route.continue();
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(origin.href);
    await expect(retry).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(retry).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(retry).toBeVisible();
    await expect(page.getByTestId('planner-canvas')).toHaveCount(0);
    expect(await page.evaluate(() => indexedDB.databases())).toEqual([]);
    await retry.click();
    await expect(page.getByTestId('planner-canvas')).toBeVisible();
    const sequence = [current, base + 'tal-iv', base + 'wuling'];
    expect(requests).toEqual([current, ...sequence, ...sequence]);
    const buffer = await readFile(
      'packages/engine/sim/fixtures/wuling-jingyu-hetonite.v2.json',
    );
    const plan = page.getByTestId('active-plan');
    await page.locator('input[type=file]').setInputFiles({
      name: 'Jingyu-Hetonit.json',
      mimeType: 'application/json',
      buffer,
    });
    await expect(plan).toHaveText('Jingyu-Hetonit');
    await expect(page.getByTestId('region-select')).toHaveValue('wuling');
    await page.setViewportSize({ width: 1440, height: 960 });
    await page.reload();
    await expect(plan).toHaveText('Jingyu-Hetonit');
    await page.getByTestId('region-select').selectOption('wuling');
    await page
      .getByTestId('site-select')
      .selectOption('wuling_tianwangping_aid');
    await page.getByRole('button', { name: 'Vorspulen', exact: true }).click();
    const chooser = page.getByRole('dialog', { name: 'Vorspulen' });
    await chooser.getByLabel('Zeitraum').selectOption('10min');
    await chooser.getByRole('button', { name: 'Vorspulen' }).click();
    await expect(page.getByRole('dialog', { name: 'Bericht' })).toBeVisible({
      timeout: 15000,
    });
    await expect(page.getByTestId('sim-time')).toHaveText('00:10:00');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Plan', exact: true }).click();
    const pending = page.waitForEvent('download');
    await page.getByRole('button', { name: 'JSON exportieren' }).click();
    const exported = JSON.parse(
      await readFile(await (await pending).path(), 'utf8'),
    );
    expect(exported.schemaVersion).toBe(2);
    expect(exported.regions).toEqual(
      expect.arrayContaining(JSON.parse(buffer.toString()).regions),
    );
    expect(requests).toEqual([current, ...sequence, ...sequence, ...sequence]);
  } finally {
    await mf.dispose();
  }
});

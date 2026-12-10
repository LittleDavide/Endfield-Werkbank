import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import type { Plan } from '../src/data/plan';

async function plannerReady(page: Page) {
  await expect(page.getByTestId('planner-canvas')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => Boolean(window.__planner)))
    .toBe(true);
}

async function placeRefinery(page: Page, x: number, y: number) {
  await page.keyboard.press('4');
  await page.getByTestId('tool-furnance_1').click();
  const point = await page.evaluate(
    ({ x, y }) => window.__planner!.cellToScreen(x, y),
    { x, y },
  );
  await page.mouse.click(point.x, point.y);
  await page.keyboard.press('Escape');
}

function entities(page: Page) {
  return page.evaluate(
    () => window.__planner?.getState().layout.entities ?? [],
  );
}

async function exportText(page: Page) {
  await page.getByRole('button', { name: 'Plan', exact: true }).click();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'JSON exportieren' }).click();
  const path = await (await pending).path();
  return readFile(path!, 'utf8');
}

test('autosaves a placement and reloads it with fresh history', async ({
  page,
}) => {
  await page.goto('/');
  await plannerReady(page);
  await placeRefinery(page, 16, 14);
  const before = await entities(page);
  expect(before).toHaveLength(2);
  await expect(page.getByTestId('plan-save-status')).toHaveText('Gespeichert');
  await page.reload();
  await plannerReady(page);
  expect(await entities(page)).toEqual(before);
  await page.keyboard.press('Control+z');
  expect(await entities(page)).toEqual(before);
});

test('duplicates a variant, switches plans, and reopens the last used variant', async ({
  page,
}) => {
  await page.goto('/');
  await plannerReady(page);
  await placeRefinery(page, 16, 14);
  const original = await entities(page);
  await page.getByRole('button', { name: 'Plan', exact: true }).click();
  await page.getByRole('button', { name: 'Als Variante duplizieren' }).click();
  await page.getByRole('textbox', { name: 'Planname' }).fill('Erweiterung');
  await page.getByRole('button', { name: 'Duplizieren', exact: true }).click();
  await expect(page.getByTestId('active-plan')).toHaveText('Erweiterung');
  await plannerReady(page);
  expect(await entities(page)).toEqual(original);
  await placeRefinery(page, 21, 14);
  await page.getByRole('button', { name: 'Plan', exact: true }).click();
  await page.getByRole('button', { name: 'Mein Plan', exact: true }).click();
  await expect(page.getByTestId('active-plan')).toHaveText('Mein Plan');
  await plannerReady(page);
  expect(await entities(page)).toEqual(original);
  await page.getByRole('button', { name: 'Plan', exact: true }).click();
  await page.getByRole('button', { name: 'Erweiterung', exact: true }).click();
  await expect(page.getByTestId('active-plan')).toHaveText('Erweiterung');
  await page.reload();
  await plannerReady(page);
  expect(await entities(page)).toHaveLength(3);
  await expect(page.getByTestId('active-plan')).toHaveText('Erweiterung');
});

test('exports and imports the same plan and rejects invalid files without replacing it', async ({
  page,
}) => {
  await page.goto('/');
  await plannerReady(page);
  await placeRefinery(page, 16, 14);
  const exported = await exportText(page);
  const input = page.locator('input[type=file]');
  await input.setInputFiles({
    name: 'Rundlauf.json',
    mimeType: 'application/json',
    buffer: Buffer.from(exported),
  });
  await expect(page.getByTestId('active-plan')).toHaveText('Rundlauf');
  await plannerReady(page);
  expect(JSON.parse(await exportText(page))).toEqual(JSON.parse(exported));
  await input.setInputFiles({
    name: 'Ungültig.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{'),
  });
  await expect(page.getByRole('alert')).toContainText('JSON');
  await expect(page.getByTestId('active-plan')).toHaveText('Rundlauf');
  expect(await entities(page)).toHaveLength(2);
});

test('creates, renames and confirms deletion of a plan from the menu', async ({
  page,
}) => {
  await page.goto('/');
  await plannerReady(page);
  const menu = page.getByRole('button', { name: 'Plan', exact: true });
  const name = page.getByRole('textbox', { name: 'Planname' });
  await menu.click();
  await page.getByRole('button', { name: 'Neu', exact: true }).click();
  await name.fill('Neubau');
  await page.getByRole('button', { name: 'Erstellen', exact: true }).click();
  await expect(page.getByTestId('active-plan')).toHaveText('Neubau');
  await menu.click();
  await page.getByRole('button', { name: 'Umbenennen', exact: true }).click();
  await name.fill('Umgebaut');
  await page.getByRole('button', { name: 'Umbenennen', exact: true }).click();
  await expect(page.getByTestId('active-plan')).toHaveText('Umgebaut');
  await menu.click();
  await page.getByRole('button', { name: 'Löschen', exact: true }).click();
  await page.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await expect(page.getByTestId('active-plan')).toHaveText('Umgebaut');
  await menu.click();
  await page.getByRole('button', { name: 'Löschen', exact: true }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Löschen', exact: true })
    .click();
  await expect(page.getByTestId('active-plan')).toHaveText('Mein Plan');
  await menu.click();
  await expect(
    page.getByRole('button', { name: 'Umgebaut', exact: true }),
  ).toHaveCount(0);
});

test('marks an unknown building and preserves it when exporting', async ({
  page,
}) => {
  await page.goto('/');
  await plannerReady(page);
  const plan = JSON.parse(await exportText(page));
  const unknown = {
    id: 'unknown-1',
    typeId: 'future-machine',
    x: 19,
    y: 20,
    rotation: 90,
  };
  plan.regions[0].sites[0].entities.push(unknown);
  await page.locator('input[type=file]').setInputFiles({
    name: 'Alte Daten.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(plan)),
  });
  await expect(page.getByTestId('active-plan')).toHaveText('Alte Daten');
  await plannerReady(page);
  const point = await page.evaluate(() =>
    window.__planner!.cellToScreen(19, 20),
  );
  await page.mouse.click(point.x, point.y);
  await expect(
    page.getByRole('complementary', { name: 'Inspektor' }),
  ).toContainText('Unbekannter Gebäudetyp (future-machine)');
  expect(JSON.parse(await exportText(page))).toEqual(plan);
});

test('opens the Wuling building site directly after a browser round trip', async ({
  page,
}) => {
  await page.goto('/');
  await plannerReady(page);
  const region = page.getByTestId('region-select');
  await region.selectOption({ label: 'Wuling' });
  await plannerReady(page);
  await placeRefinery(page, 30, 30);
  const before = await entities(page);
  expect(before.some(({ typeId }) => typeId === 'furnance_1')).toBe(true);

  const exported = await exportText(page);
  await region.selectOption({ label: 'Tal IV' });
  await page.locator('input[type=file]').setInputFiles({
    name: 'Wuling-Rundlauf.json',
    mimeType: 'application/json',
    buffer: Buffer.from(exported),
  });
  await expect(page.getByTestId('active-plan')).toHaveText('Wuling-Rundlauf');
  await expect(region).toHaveValue('wuling');
  await plannerReady(page);
  expect(await entities(page)).toEqual(before);
  expect(JSON.parse(await exportText(page))).toEqual(JSON.parse(exported));
});

for (const { hasVisibleBelt, expectedRegion, expectedSite, name } of [
  {
    hasVisibleBelt: true,
    expectedRegion: 'wuling',
    expectedSite: 'wuling_protocol_core',
    name: 'opens a buildable Wuling site even when the hidden farm has more belts',
  },
  {
    hasVisibleBelt: false,
    expectedRegion: 'tal-iv',
    expectedSite: 'valley4_protocol_core',
    name: 'opens the default site when only the hidden farm has placed entities',
  },
]) {
  test(name, async ({ page }) => {
    await page.goto('/');
    await plannerReady(page);
    const plan: Plan = JSON.parse(await exportText(page));
    const wuling = plan.regions.find(({ id }) => id === 'wuling')!;
    const main = wuling.sites.find(({ id }) => id === 'wuling_protocol_core')!;
    const farm = wuling.sites.find(
      ({ id }) => id === 'wuling_agricultural_land',
    )!;
    const belt = (id: string, x: number, y: number) => ({
      id,
      x,
      y,
      typeId: 'belt_straight_1x1',
      rotation: 0 as const,
      lanes: [{ from: 'W' as const, to: 'E' as const }],
    });
    farm.entities.push(
      belt('legacy-belt-1', 16, 16),
      belt('legacy-belt-2', 17, 16),
      belt('legacy-belt-3', 18, 16),
    );
    if (hasVisibleBelt) main.entities.push(belt('main-belt', 30, 30));

    await page.getByTestId('region-select').selectOption({ label: 'Wuling' });
    await page.locator('input[type=file]').setInputFiles({
      name: 'Wuling-Altplan.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(plan)),
    });
    await expect(page.getByTestId('active-plan')).toHaveText('Wuling-Altplan');
    await expect(page.getByTestId('region-select')).toHaveValue(expectedRegion);
    await expect(page.getByRole('combobox', { name: 'Baufläche' })).toHaveValue(
      expectedSite,
    );
    const expected = plan.regions
      .find(({ id }) => id === expectedRegion)!
      .sites.find(({ id }) => id === expectedSite)!.entities;
    await expect.poll(() => entities(page)).toEqual(expected);
    expect(JSON.parse(await exportText(page))).toEqual(plan);
  });
}

test('imports and re-exports the native Jingyu Hetonite reference', async ({
  page,
}) => {
  await page.goto('/');
  await plannerReady(page);
  const buffer = await readFile(
    new URL(
      '../src/sim/fixtures/wuling-jingyu-hetonite.v2.json',
      import.meta.url,
    ),
  );
  await page.locator('input[type=file]').setInputFiles({
    name: 'Jingyu-Hetonit.json',
    mimeType: 'application/json',
    buffer,
  });
  await expect(page.getByTestId('active-plan')).toHaveText('Jingyu-Hetonit');
  await expect(page.getByTestId('region-select')).toHaveValue('wuling');
  await expect(page.getByTestId('site-select')).toHaveValue(
    'wuling_tianwangping_aid',
  );
  await expect
    .poll(async () =>
      (await entities(page)).filter(({ config }) => config?.recipeId),
    )
    .toHaveLength(8);
  const expected: Plan = JSON.parse(buffer.toString('utf8'));
  const exported: Plan = JSON.parse(await exportText(page));
  // The browser also initializes the default Tal IV region.
  expect(exported.schemaVersion).toBe(2);
  expect(exported.regions.find(({ id }) => id === 'wuling')).toEqual(
    expected.regions.find(({ id }) => id === 'wuling'),
  );
});

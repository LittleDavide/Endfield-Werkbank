import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import type { Plan } from '../packages/engine/data/plan';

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

    // The hidden farm is offered now, so that what lies there can be removed.
    await page.getByTestId('region-select').selectOption('wuling');
    await page
      .getByTestId('site-select')
      .selectOption('wuling_agricultural_land');
    await expect.poll(() => entities(page)).toEqual(farm.entities);
  });
}

test('imports and re-exports the native Jingyu Hetonite reference', async ({
  page,
}) => {
  await page.goto('/');
  await plannerReady(page);
  const buffer = await readFile(
    new URL(
      '../packages/engine/sim/fixtures/wuling-jingyu-hetonite.v2.json',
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

for (const width of [1440, 960]) {
  test(`pipe margin supports external editing and preserves the factory edge at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    await plannerReady(page);
    const canvas = page.getByTestId('planner-canvas');
    await page.getByTestId('region-select').selectOption({ label: 'Wuling' });
    await expect(canvas).toHaveAttribute('aria-label', /100 × 100/);
    const dialog = page.getByRole('dialog', { name: 'Rohrrand' });
    async function setMargin(n: number) {
      await page.getByRole('button', { name: 'Plan', exact: true }).click();
      await page.getByRole('button', { name: /Rohrrand/ }).click();
      await expect(dialog).toContainText('Planungshilfe');
      const input = dialog.getByRole('spinbutton');
      await expect(input).toBeFocused();
      await input.fill(String(n));
      await input.press('Enter');
    }
    await setMargin(4);
    await expect(canvas).toHaveAttribute('aria-label', /Rohrrand 4/);
    await plannerReady(page);
    await page.keyboard.press('f');
    const orig = (await entities(page)).length;
    const point = (x: number) =>
      page.evaluate((x) => window.__planner!.cellToScreen(x, 46), x);
    const start = await point(3);
    const end = await point(-3);
    for (const key of ['b', 'u']) {
      await page.keyboard.press(key);
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      await page.mouse.move(end.x, end.y, { steps: 5 });
      if (key === 'b')
        await expect(page.getByTestId('placement-hint')).toHaveText(
          'Ausserhalb der Baufläche',
        );
      else await expect(page.getByTestId('pipe-travel-hint')).toBeVisible();
      await page.mouse.up();
      await page.keyboard.press('Escape');
      await expect
        .poll(() => entities(page))
        .toHaveLength(orig + (key === 'u' ? 7 : 0));
    }
    const before = await entities(page);
    await page.mouse.click(end.x, end.y);
    await page.keyboard.press('Delete');
    await expect.poll(() => entities(page)).toHaveLength(orig + 6);
    await page.keyboard.press('Control+z');
    await expect.poll(() => entities(page)).toEqual(before);
    await setMargin(2);
    await expect(dialog.getByRole('alert')).toContainText('mindestens 3');
    await dialog.getByRole('button', { name: 'Abbrechen' }).click();
    await expect(page.getByTestId('plan-save-status')).toHaveText(
      'Gespeichert',
    );
    const exported = await exportText(page);
    expect(JSON.parse(exported).pipeMargin).toBe(4);
    await page.getByRole('button', { name: 'Plan', exact: true }).click();
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('button', { name: 'JSON importieren' }).click(),
    ]);
    await chooser.setFiles({
      name: 'Rohre.json',
      mimeType: 'application/json',
      buffer: Buffer.from(exported),
    });
    await expect(page.getByTestId('active-plan')).toHaveText('Rohre', {
      timeout: 15_000,
    });
    await expect(canvas).toHaveAttribute('aria-label', /Rohrrand 4/);
    await expect.poll(() => entities(page)).toEqual(before);
  });
}

test('opens an older over-limit Wuling plan, names the excluded port and keeps the repair', async ({
  page,
}) => {
  await page.goto('/');
  await plannerReady(page);
  const plan = JSON.parse(await exportText(page)) as Plan;
  const core = plan.regions
    .find(({ id }) => id === 'wuling')!
    .sites.find(({ id }) => id === 'wuling_protocol_core')!;
  core.entities.push(
    ...[25, 35, 45].map((x, i) => ({
      id: `port-${i + 1}`,
      typeId: 'log_hongs_bus_source',
      x,
      y: 25,
      rotation: 0 as const,
    })),
  );
  const input = page.locator('input[type=file]');
  const upload = (name: string, contents: string) =>
    input.setInputFiles({
      name,
      mimeType: 'application/json',
      buffer: Buffer.from(contents),
    });
  await upload('Altplan.json', JSON.stringify(plan));
  await expect(page.getByTestId('active-plan')).toHaveText('Altplan');
  await page.getByTestId('region-select').selectOption('wuling');
  await plannerReady(page);
  expect(await entities(page)).toHaveLength(core.entities.length);

  await page.getByText('Markierte Entitäten (1)').waitFor();
  await page
    .getByTestId('inspector')
    .getByRole('button', { name: /X 45 · Y 25/ })
    .click();
  await expect(page.getByTestId('entity-id')).toHaveText('port-3');
  await expect(page.getByTestId('entity-issue')).toContainText(
    'Baulimit erreicht: maximal 2',
  );
  await page.keyboard.press('Delete');
  await expect
    .poll(async () => (await entities(page)).length)
    .toBe(core.entities.length - 1);

  const repaired = await exportText(page);
  await upload('Repariert.json', repaired);
  await expect(page.getByTestId('active-plan')).toHaveText('Repariert');
  expect(JSON.parse(await exportText(page))).toEqual(JSON.parse(repaired));
});

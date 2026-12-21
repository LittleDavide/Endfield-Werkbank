import { expect, test, type Page } from '@playwright/test';

const ore = 'item_iron_ore';
const ferrium = 'item_iron_nugget';
type Cell = [number, number];

async function openPlanner(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('planner-canvas')).toBeVisible();
  await expect.poll(() => page.evaluate(() => !!window.__planner)).toBe(true);
}

test('reports transfers in both regions and resets time when the rate changes', async ({
  page,
}) => {
  await openPlanner(page);
  const item = 'item_originium_ore';
  await page.getByRole('button', { name: 'Depot', exact: true }).click();
  const depot = page.getByRole('dialog', { name: 'Depot' });
  await depot.getByLabel('Item hinzufügen').selectOption(item);
  await depot.getByRole('button', { name: 'Hinzufügen' }).click();
  await depot.locator('input[name^="stock"]').fill('2000');
  await depot.getByRole('button', { name: 'Speichern' }).click();

  const transfersButton = page.getByRole('button', {
    name: 'Transfers',
    exact: true,
  });
  await transfersButton.click();
  const transfers = page.getByRole('dialog', { name: 'Transfers' });
  await transfers
    .getByRole('button', { name: 'Hinzufügen', exact: true })
    .click();
  await transfers.getByLabel('Von').selectOption({ label: 'Tal IV' });
  await transfers.getByLabel('Nach').selectOption({ label: 'Wuling' });
  await transfers
    .getByRole('combobox', { name: 'Item', exact: true })
    .selectOption(item);
  await transfers.getByLabel('Menge pro Minute').fill('25');
  await transfers.getByRole('button', { name: 'Speichern' }).click();
  await transfers.getByRole('button', { name: 'Schließen' }).click();
  await page.getByRole('button', { name: 'Vorspulen', exact: true }).click();
  const chooser = page.getByRole('dialog', { name: 'Vorspulen' });
  await chooser.getByLabel('Zeitraum').selectOption('1');
  await chooser.getByRole('button', { name: 'Vorspulen' }).click();
  const report = page.getByRole('dialog', { name: 'Bericht' });
  for (const region of ['Tal IV', 'Wuling']) {
    await expect(
      report
        .getByTestId('regional-depot')
        .getByRole('row')
        .filter({ hasText: region })
        .filter({ hasText: '1.500' }),
    ).toHaveCount(1);
  }
  await expect(
    report
      .getByTestId('report-transfers')
      .getByRole('row')
      .filter({ hasText: /Tal IV.*Wuling.*1\.500/ }),
  ).toHaveCount(1);
  await report.getByRole('button', { name: 'Schließen' }).click();
  await page.getByTestId('region-select').selectOption({ label: 'Wuling' });
  await expect(page.getByTestId('sim-time')).toHaveText('01:00:00');
  await transfersButton.click();
  await transfers.getByRole('button', { name: 'Bearbeiten' }).click();
  await transfers.getByLabel('Menge pro Minute').fill('2,5');
  await expect(transfers.getByText('150 pro Stunde')).toBeVisible();
  await transfers.getByRole('button', { name: 'Speichern' }).click();
  await transfers.getByRole('button', { name: 'Schließen' }).click();
  await expect(page.getByTestId('sim-time')).toHaveText('00:00:00');
});

test('reports only selectable Wuling factory areas and totals', async ({
  page,
}) => {
  await openPlanner(page);
  await page.getByTestId('region-select').selectOption({ label: 'Wuling' });
  const choices = await page
    .getByTestId('site-select')
    .getByRole('option')
    .allTextContents();

  await page.getByRole('button', { name: 'Vorspulen', exact: true }).click();
  const chooser = page.getByRole('dialog', { name: 'Vorspulen' });
  await chooser.getByLabel('Zeitraum').selectOption('10min');
  await chooser.getByRole('button', { name: 'Vorspulen' }).click();
  const area = page.getByRole('region', { name: 'Gesamtübersicht' });
  await expect(area).toBeVisible();

  const rows = area.getByRole('row').filter({ hasText: /^Wuling/ });
  const sites = rows.filter({ hasNotText: 'Region gesamt' });
  expect((await sites.getByRole('rowheader').allTextContents()).sort()).toEqual(
    choices.sort(),
  );
  const available = (cells: string) =>
    Number(cells.split('/')[1]!.replace(/\D/g, ''));
  const siteTotals = await sites.locator('td:nth-child(3)').allTextContents();
  const wulingTotal = await rows
    .filter({ hasText: 'Region gesamt' })
    .locator('td:nth-child(3)')
    .innerText();
  expect(available(wulingTotal)).toBe(
    siteTotals.reduce((total, cells) => total + available(cells), 0),
  );
});

async function point(page: Page, [x, y]: Cell) {
  await page.waitForFunction(() => Boolean(window.__planner));
  return page.evaluate(({ x, y }) => window.__planner!.cellToScreen(x, y), {
    x,
    y,
  });
}

async function click(page: Page, cell: Cell) {
  const at = await point(page, cell);
  await page.mouse.click(at.x, at.y);
}

async function place(page: Page, group: string, type: string, cell: Cell) {
  await page.getByTestId(`category-${group}`).click();
  await page.getByTestId(`tool-${type}`).click();
  await click(page, cell);
  await page.keyboard.press('Escape');
}

async function draw(
  page: Page,
  start: Cell,
  elbows: Cell[],
  end: Cell,
  key = 'b',
) {
  await page.keyboard.press(key);
  if (key === 'u') {
    await expect(page.getByTestId('tool-pipe_straight_1x1')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  }
  await click(page, start);
  for (const elbow of elbows) await click(page, elbow);
  const from = await point(page, elbows.at(-1) ?? start);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  const to = await point(page, end);
  await page.mouse.move(to.x, to.y);
  await page.mouse.up();
  await page.keyboard.press('Escape');
}

test('draws a Wuling water pipe and produces filled bottles after ten minutes', async ({
  page,
}) => {
  await openPlanner(page);
  await page.getByTestId('region-select').selectOption({ label: 'Wuling' });
  const inspector = page.getByRole('complementary', { name: 'Inspektor' });
  const recipe = inspector.getByRole('combobox', {
    name: 'Rezept',
    exact: true,
  });
  await place(page, 'resourcePower', 'water_pump_1', [1, 31]);
  await click(page, [1, 31]);
  await recipe.selectOption('r_pump_water_basic');
  await place(page, 'resourcePower', 'power_diffuser_1', [6, 33]);
  await place(page, 'resourcePower', 'power_diffuser_1', [19, 30]);
  await place(
    page,
    'advancedManufacturing',
    'filling_pd_mc_1_liquid',
    [15, 31],
  );
  await click(page, [15, 31]);
  await recipe.selectOption('r_liquid_filling_iron_bottle_water_default');
  await draw(page, [2, 31], [], [13, 31], 'u');
  expect(
    await page.evaluate(() =>
      window
        .__planner!.getState()
        .layout.entities.filter(({ typeId }) => typeId === 'pipe_straight_1x1')
        .map(({ x, y }) => [x, y]),
    ),
  ).toEqual(Array.from({ length: 10 }, (_, i) => [i + 3, 31]));
  await click(page, [13, 31]);
  await expect(inspector.getByText('1 von 13 verbunden')).toBeVisible();
  const bottle = 'item_iron_bottle';
  await place(page, 'warehouse', 'log_hongs_bus_source', [14, 24]);
  await place(page, 'warehouse', 'unloader_1', [14, 27]);
  await click(page, [14, 27]);
  await inspector.getByText('Ports', { exact: false }).first().click();
  await inspector.getByLabel('Item für Ausgang Süden 2').selectOption(bottle);
  await draw(page, [14, 27], [], [14, 30]);
  await place(page, 'warehouse', 'log_hongs_bus_source', [14, 40]);
  await place(page, 'warehouse', 'loader_1', [14, 38]);
  await draw(page, [14, 33], [], [14, 38]);
  await page.getByRole('button', { name: 'Depot', exact: true }).click();
  const depot = page.getByRole('dialog', { name: 'Depot' });
  await depot.getByLabel('Item hinzufügen').selectOption(bottle);
  await depot.getByRole('button', { name: 'Hinzufügen' }).click();
  await depot.locator('input[name^="stock"]').fill('2000');
  await depot.getByRole('button', { name: 'Speichern' }).click();
  await page.getByRole('button', { name: 'Vorspulen', exact: true }).click();
  const chooser = page.getByRole('dialog', { name: 'Vorspulen' });
  await chooser.getByLabel('Zeitraum').selectOption('10min');
  await chooser.getByRole('button', { name: 'Vorspulen' }).click();
  const report = page.getByRole('dialog', { name: 'Bericht' });
  await expect(report).toBeVisible();
  await expect(page.getByTestId('sim-time')).toHaveText('00:10:00');
  const cycles = await page.evaluate(() => {
    const app = window.__planner!;
    const entity = app
      .getState()
      .layout.entities.find(
        ({ typeId }) => typeId === 'filling_pd_mc_1_liquid',
      )!;
    return app.simSnapshot().machines[entity.id]?.completedCycles;
  });
  expect(cycles).toBeGreaterThan(0);
  await report.getByRole('button', { name: 'Schließen' }).click();
  await page.getByTestId('language-select').selectOption('en');
  await page.getByRole('button', { name: 'Factory calculator' }).click();
  const analysis = page.getByRole('dialog', { name: 'Factory calculator' });
  await analysis.getByRole('button', { name: 'Analyze factory' }).click();
  await expect(
    analysis.locator('[data-item-id="item_iron_bottle"]').getByRole('cell'),
  ).toHaveText(['Wuling', '0', '30', '-30']);
  await expect(
    analysis.getByRole('rowheader', { name: 'Clean Water', exact: true }),
  ).toBeVisible();
  await analysis.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByTestId('sim-time')).toHaveText('00:10:00');
});

test('simulates a depot chain across two sites and jumps to a remote bottleneck', async ({
  page,
}) => {
  await openPlanner(page);
  const site = page.getByTestId('site-select');
  const inspector = page.getByRole('complementary', { name: 'Inspektor' });
  const selectSite = async (label: string, size: number) => {
    await site.selectOption({ label });
    await expect(page.getByTestId('planner-canvas')).toHaveAccessibleName(
      `Raster mit ${size} × ${size} Feldern`,
    );
  };
  const buildLine = async (item: string, building: string, recipe: string) => {
    await place(page, 'warehouse', 'unloader_1', [16, 5]);
    await click(page, [16, 5]);
    await inspector.locator('summary').filter({ hasText: 'Ports' }).click();
    await inspector.getByLabel('Item für Ausgang Süden 2').selectOption(item);
    await page.getByTestId('tool-loader_1').click();
    await page.keyboard.press('r');
    await page.keyboard.press('r');
    await click(page, [22, 5]);
    await page.keyboard.press('Escape');
    await place(page, 'basicProduction', building, [16, 11]);
    await place(page, 'resourcePower', 'power_diffuser_1', [18, 10]);
    await click(page, [16, 11]);
    await inspector
      .getByRole('combobox', { name: 'Rezept', exact: true })
      .selectOption(recipe);
    await draw(page, [16, 5], [], [16, 10]);
    await draw(
      page,
      [16, 12],
      [
        [16, 15],
        [22, 15],
      ],
      [22, 5],
    );
  };
  await selectSite('Infra-Außenposten', 50);
  const refine = 'r_furnace_iron_nugget_from_iron_ore_basic';
  await buildLine(ore, 'furnance_1', refine);
  await place(page, 'basicProduction', 'furnance_1', [26, 11]);
  await place(page, 'resourcePower', 'power_diffuser_1', [29, 11]);
  await click(page, [26, 11]);
  await inspector
    .getByRole('combobox', { name: 'Rezept', exact: true })
    .selectOption(refine);
  await selectSite('Haupt-AIC', 80);
  await buildLine(
    ferrium,
    'grinder_1',
    'r_crusher_iron_powder_from_iron_nugget_basic',
  );
  await page.getByRole('button', { name: 'Depot', exact: true }).click();
  const depot = page.getByRole('dialog', { name: 'Depot' });
  await depot.getByLabel('Item hinzufügen').selectOption(ore);
  await depot.getByRole('button', { name: 'Hinzufügen' }).click();
  await depot
    .getByLabel('Zufluss Ferrium-Erz (/min)', { exact: true })
    .fill('30');
  await depot.getByRole('button', { name: 'Speichern' }).click();
  await page.evaluate(() => window.__planner!.simAdvance(60_000));
  await selectSite('Infra-Außenposten', 50);
  await expect(page.getByTestId('sim-time')).toHaveText('00:01:00');
  await selectSite('Haupt-AIC', 80);
  await page
    .getByRole('button', { name: 'Fabrikrechner', exact: true })
    .click();
  const analysis = page.getByRole('dialog', { name: 'Fabrikrechner' });
  await analysis.getByRole('button', { name: 'Fabrik auswerten' }).click();
  const middle = analysis.locator('[data-item-id="item_iron_nugget"]');
  await expect(middle.getByRole('cell')).toHaveText([
    'Tal IV',
    '30',
    '30',
    '0',
  ]);
  await expect(middle.getByRole('rowheader')).toHaveText('Ferrium');
  await expect(middle.getByRole('rowheader').locator('img')).toBeVisible();
  await expect(
    analysis.locator('[data-item-id="item_iron_powder"]').getByRole('cell'),
  ).toHaveText(['Tal IV', '30', '0', '+30']);
  await expect(
    analysis
      .getByRole('row')
      .filter({ hasText: 'Veredelungseinheit' })
      .filter({ hasText: 'Eingabe fehlt' }),
  ).toContainText('0 %');
  await analysis
    .getByRole('searchbox', { name: 'Nach Item filtern' })
    .fill('Ferrium-Pulver');
  await expect(middle).toHaveCount(0);
  await expect(
    analysis.locator('[data-item-id="item_iron_powder"]'),
  ).toBeVisible();
  await analysis.getByRole('button', { name: 'Schließen' }).click();
  await expect(page.getByTestId('sim-time')).toHaveText('00:01:00');
  await page.getByRole('button', { name: 'Vorspulen', exact: true }).click();
  const chooser = page.getByRole('dialog', { name: 'Vorspulen' });
  await chooser.getByLabel('Zeitraum').selectOption('1');
  await chooser.getByRole('button', { name: 'Vorspulen' }).click();
  const report = page.getByRole('dialog', { name: 'Bericht' });
  const flows = report.getByRole('region', {
    name: 'Depot-Flüsse je Baufläche',
  });
  await expect(
    flows
      .getByRole('rowheader', { name: 'Ferrium', exact: true })
      .locator('..')
      .filter({ hasText: 'Infra-Außenposten' }),
  ).toContainText('30 /min');
  await expect(
    flows
      .getByRole('rowheader', { name: 'Ferrium', exact: true })
      .locator('..')
      .filter({ hasText: 'Haupt-AIC' }),
  ).toContainText('30 /min');
  await expect(
    report
      .getByRole('row')
      .filter({ hasText: 'Zerkleinerungseinheit' })
      .filter({ hasText: 'Haupt-AIC' }),
  ).toHaveCount(1);
  await report
    .getByRole('button', { name: /Veredelungseinheit.*25.*10/ })
    .click();
  await expect(site).toHaveValue('valley4_infra_outpost');
  await expect(
    inspector.getByRole('heading', { name: 'Veredelungseinheit' }),
  ).toBeVisible();
  await expect(page.getByTestId('sim-time')).toHaveText('01:01:00');
});

async function buildChain(page: Page) {
  await openPlanner(page);
  await place(page, 'basicProduction', 'furnance_1', [20, 16]);
  await place(page, 'resourcePower', 'power_diffuser_1', [25, 16]);
  const inspector = page.getByRole('complementary', { name: 'Inspektor' });
  await click(page, [20, 16]);
  await inspector
    .getByRole('combobox', { name: 'Rezept', exact: true })
    .selectOption('r_furnace_iron_nugget_from_iron_ore_basic');
  await click(page, [10, 10]);
  await inspector.locator('summary').filter({ hasText: 'Ports' }).click();
  await inspector
    .getByRole('combobox', { name: 'Item für Ausgang Osten 5', exact: true })
    .selectOption(ore);

  await draw(page, [13, 9], [[20, 9]], [20, 15]);
  await draw(
    page,
    [20, 17],
    [
      [20, 21],
      [12, 21],
    ],
    [12, 13],
  );
  await page.getByRole('button', { name: 'Depot', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Depot' });
  await dialog
    .getByRole('combobox', { name: 'Item hinzufügen' })
    .selectOption(ore);
  await dialog.getByRole('button', { name: 'Hinzufügen', exact: true }).click();
  await dialog
    .getByLabel('Zufluss Ferrium-Erz (/min)', { exact: true })
    .fill('30');
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(dialog).toBeHidden();
  return { inspector, dialog };
}

test('runs a depot–PAC–refinery chain and shows its live cargo and production', async ({
  page,
}) => {
  const { inspector, dialog } = await buildChain(page);
  const result = await page.evaluate(() => {
    window.__planner!.simAdvance(5 * 60_000);
    return window.__planner!.simSnapshot();
  });
  const refinery = Object.values(result.machines)[0]!;
  expect(refinery.completedCycles).toBeGreaterThan(100);
  expect(result.depot[ferrium]).toBeGreaterThan(100);
  expect(result.cargo.length).toBeGreaterThan(0);
  await expect(page.getByTestId('sim-time')).toHaveText('00:05:00');
  await expect(page.getByTestId('planner-canvas')).toHaveAttribute(
    'data-live-cargo',
    String(result.cargo.length),
  );
  const product = result.cargo.find(({ item }) => item === ferrium)!;
  const zoomTarget = await point(page, [product.x - 0.5, product.y - 0.5]);
  const assets: string[] = [];
  page.on('response', (response) => {
    if (
      response.ok() &&
      new URL(response.url()).pathname.endsWith('/ferrium.webp')
    )
      assets.push(response.url());
  });
  await page.mouse.move(zoomTarget.x, zoomTarget.y);
  await page.mouse.wheel(0, -1800);
  await expect
    .poll(
      async () =>
        (await point(page, [21, 16])).x - (await point(page, [20, 16])).x,
    )
    .toBeGreaterThan(22);
  await expect.poll(() => assets).not.toHaveLength(0);
  await page.keyboard.press('f');
  await click(page, [20, 16]);
  await expect(inspector.getByText('Abgeschlossene Zyklen')).toBeVisible();
  await page.getByRole('button', { name: 'Depot', exact: true }).click();
  await expect(dialog.getByTestId(`depot-stock-${ferrium}`)).toHaveText(
    String(result.depot[ferrium]),
  );
  await dialog
    .getByLabel('Zufluss Ferrium-Erz (/min)', { exact: true })
    .fill('30,5');
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(page.getByTestId('sim-time')).toHaveText('00:00:00');
  await expect(page.getByTestId('plan-save-status')).toHaveText('Gespeichert');
  await page.reload();
  await expect(page.getByTestId('planner-canvas')).toBeVisible();
  await page.getByRole('button', { name: 'Depot', exact: true }).click();
  await expect(
    dialog.getByLabel('Zufluss Ferrium-Erz (/min)', { exact: true }),
  ).toHaveValue('30,5');
});

test('pauses and resets the simulation after a committed layout change', async ({
  page,
}) => {
  await openPlanner(page);
  await page.evaluate(() => window.__planner!.simAdvance(62_000));
  await expect(page.getByTestId('sim-time')).toHaveText('00:01:02');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Pause', exact: true }),
  ).toBeVisible();
  await place(page, 'basicProduction', 'furnance_1', [24, 20]);
  await expect(page.getByTestId('sim-time')).toHaveText('00:00:00');
  await expect(
    page.getByText('Layout geändert – Simulation zurückgesetzt'),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Start', exact: true }),
  ).toBeVisible();
});

test('fast-forwards from the live state and opens an actionable second-half report', async ({
  page,
}) => {
  const { inspector } = await buildChain(page);
  await place(page, 'basicProduction', 'furnance_1', [27, 20]);
  await click(page, [27, 20]);
  await inspector
    .getByRole('combobox', { name: 'Rezept', exact: true })
    .selectOption('r_furnace_iron_nugget_from_iron_ore_basic');
  await page.evaluate(() => window.__planner!.simAdvance(60_000));
  await page.getByRole('button', { name: 'Vorspulen', exact: true }).click();
  const chooser = page.getByRole('dialog', { name: 'Vorspulen' });
  await chooser.getByLabel('Zeitraum').selectOption('1');
  await chooser.getByRole('button', { name: 'Vorspulen' }).click();

  const report = page.getByRole('dialog', { name: 'Bericht' });
  await expect(report.getByText(/zweite Hälfte/i)).toBeVisible({
    timeout: 15_000,
  });
  await expect(
    report
      .getByRole('row')
      .filter({ hasText: 'Ferrium' })
      .filter({ hasText: '+1.800' }),
  ).toHaveCount(1);
  await expect(page.getByTestId('sim-time')).toHaveText('01:01:00');
  await expect(report.getByText('Volllast', { exact: true })).toHaveCount(2);
  await report
    .getByRole('button', { name: 'Veredelungseinheit', exact: true })
    .click();
  expect(
    await page.evaluate(() => window.__planner!.getState().selectedIds),
  ).toHaveLength(2);
  await page.getByRole('button', { name: 'Bericht', exact: true }).click();
  await report
    .getByRole('button', { name: /Veredelungseinheit.*26.*19/ })
    .click();
  await expect(report).toBeHidden();
  expect(
    await page.evaluate(() => {
      const { layout, selectedIds } = window.__planner!.getState();
      return layout.entities
        .filter((entity) => selectedIds.includes(entity.id))
        .map(({ x, y }) => [x, y]);
    }),
  ).toEqual([[26, 19]]);
  await page.getByRole('button', { name: 'Bericht', exact: true }).click();
  await expect(report).toBeVisible();
});

test('cancels a custom fast-forward without advancing the live simulation', async ({
  page,
}) => {
  await openPlanner(page);
  await page.evaluate(() => window.__planner!.simAdvance(60_000));
  await page.getByRole('button', { name: 'Vorspulen', exact: true }).click();
  const chooser = page.getByRole('dialog', { name: 'Vorspulen' });
  await chooser.getByLabel('Zeitraum').selectOption('custom');
  await chooser.getByLabel('Stunden').fill('1000,5');
  await chooser.getByRole('button', { name: 'Vorspulen' }).click();
  await expect(
    page.getByRole('progressbar', { name: 'Vorspulfortschritt' }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Depot', exact: true }),
  ).toBeEnabled();
  await page.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await expect(
    page.getByRole('progressbar', { name: 'Vorspulfortschritt' }),
  ).toBeHidden();
  await expect(
    page.getByRole('button', { name: 'Bericht', exact: true }),
  ).toBeDisabled();
  await expect(page.getByTestId('sim-time')).toHaveText('00:01:00');
});

test('pauses live playback on a hidden page and resumes without catching up', async ({
  page,
}) => {
  await openPlanner(page);
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  const elapsed = await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'hidden',
    });
    document.dispatchEvent(new Event('visibilitychange'));
    return window.__planner!.simSnapshot().elapsedMs;
  });
  await expect(
    page.getByRole('button', { name: 'Start', exact: true }),
  ).toBeVisible();
  await page.evaluate(() => {
    Reflect.deleteProperty(document, 'visibilityState');
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(
    page.getByText('Simulation pausiert', { exact: true }),
  ).toBeVisible();
  const snapshot = await page.evaluate(() => window.__planner!.simSnapshot());
  expect(snapshot.running).toBe(false);
  expect(snapshot.elapsedMs).toBe(elapsed);
});

test('shows only the product name and icon in the selected recipe', async ({
  page,
}) => {
  await openPlanner(page);
  await place(page, 'basicProduction', 'furnance_1', [20, 16]);
  await click(page, [20, 16]);
  const recipe = page.getByRole('combobox', { name: 'Rezept', exact: true });
  const id = 'r_furnace_iron_nugget_from_iron_ore_basic';
  const option = recipe.locator(`option[value="${id}"]`);
  await recipe.click();
  await expect(recipe.and(page.locator(':open'))).toBeVisible();
  await expect(option).toBeVisible();
  await expect(option.locator('img')).toHaveCount(1);
  await expect(option.locator('img')).toHaveAttribute('src', /\/ferrium[.-]/);
  await expect(option.locator('.recipe-picker-variant')).toHaveText(
    '· 1× Ferrium-Erz',
  );
  await option.click();
  await expect(recipe).toHaveValue(id);
  const selected = recipe.locator('selectedcontent');
  await expect(selected.locator('.recipe-picker-item')).toHaveText('Ferrium');
  await expect(selected.locator('img')).toBeVisible();
  await expect(
    selected.getByText('Ferrium-Erz', { exact: false }),
  ).toBeHidden();
  await page.setViewportSize({ width: 390, height: 780 });
  await recipe.scrollIntoViewIfNeeded();
  await expect(selected.locator('img')).toBeInViewport();
  await expect(selected.locator('.recipe-picker-item')).toBeInViewport();
  await recipe.focus();
  await expect(recipe).toBeFocused();
  await page.keyboard.press('Space');
  await expect(recipe.and(page.locator(':open'))).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(recipe.and(page.locator(':open'))).toHaveCount(0);
  await expect(recipe).toHaveValue(id);
});

test('keeps a compact native recipe picker without customizable select', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'HTMLSelectedContentElement', {
      value: undefined,
    });
  });
  await openPlanner(page);
  await place(page, 'basicProduction', 'furnance_1', [20, 16]);
  await click(page, [20, 16]);
  const picker = page.getByRole('combobox', { name: 'Rezept', exact: true });
  const ore = 'r_furnace_iron_nugget_from_iron_ore_basic';
  const powder = 'r_furnace_iron_nugget_from_iron_powder_basic';
  await expect(picker.locator(`option[value="${ore}"]`)).toHaveText(
    'Ferrium · 1× Ferrium-Erz',
  );
  await expect(picker.locator(`option[value="${powder}"]`)).toHaveText(
    'Ferrium · 1× Ferrium-Pulver',
  );
  await picker.selectOption(powder);
  await expect(picker).toHaveValue(powder);
  const compact = page.locator('.recipe-picker-fallback');
  await expect(compact).toHaveText('Ferrium');
  await expect(compact.locator('img')).toBeVisible();
});

test('keeps the same Wuling recipe while displaying sourced material names', async ({
  page,
}) => {
  await openPlanner(page);
  await page.getByTestId('region-select').selectOption('wuling');
  await place(page, 'basicProduction', 'furnance_1', [30, 30]);
  await click(page, [30, 30]);
  const recipeId = 'r_furnace_iron_nugget_from_iron_ore_basic';
  const recipe = page.getByRole('combobox', { name: 'Rezept', exact: true });
  await expect(
    recipe.locator(`option[value="${recipeId}"] .recipe-picker-item`),
  ).toHaveText('Ferrium');
  await recipe.selectOption(recipeId);
  await page
    .getByRole('button', { name: 'Rezeptdetails', exact: true })
    .click();
  const de = page.getByRole('dialog', { name: 'Rezept wählen' });
  await expect(de.getByLabel('Rezeptvorschau')).toHaveValue(recipeId);
  await expect(de.getByText('1 × Ferrium-Erz', { exact: true })).toBeVisible();
  await expect(de.getByText('1 × Ferrium', { exact: true })).toBeVisible();
  await de.getByRole('button', { name: 'Schließen', exact: true }).click();

  await page.getByTestId('language-select').selectOption('en');
  await expect(
    page.getByRole('combobox', { name: 'Recipe', exact: true }),
  ).toHaveValue(recipeId);
  await page
    .getByRole('button', { name: 'Recipe details', exact: true })
    .click();
  const en = page.getByRole('dialog', { name: 'Select recipe' });
  await expect(en.getByLabel('Recipe preview')).toHaveValue(recipeId);
  await expect(en.getByText('1 × Ferrium Ore', { exact: true })).toBeVisible();
  await expect(en.getByText('1 × Ferrium', { exact: true })).toBeVisible();
});

test('shows all four original bottle icons in the Wuling shaper', async ({
  page,
}) => {
  await openPlanner(page);
  await page.getByTestId('region-select').selectOption({ label: 'Wuling' });
  await place(page, 'basicProduction', 'shaper_1', [30, 30]);
  await click(page, [30, 30]);
  const picker = page.getByRole('combobox', { name: 'Rezept', exact: true });
  await picker.click();
  await expect(picker.and(page.locator(':open'))).toBeVisible();

  for (const [id, image] of [
    [
      'r_shaper_activity_xiranite_bottle_from_xiranite_powder_basic',
      'experimental-xiranite-bottle',
    ],
    [
      'r_shaper_activity_xiranite_enr_bottle_from_xiranite_enr_powder_basic',
      'experimental-heavy-xiranite-bottle',
    ],
    ['r_shaper_copper_bottle_from_copper_nugget_basic', 'cuprium-bottle'],
    ['r_shaper_copper_enr_bottle_from_copper_enr_basic', 'hetonite-bottle'],
  ]) {
    const option = picker.locator(`option[value="${id}"]`);
    await expect(option).toBeVisible();
    await expect(option.locator('img')).toHaveAttribute(
      'src',
      new RegExp(`/${image}[.-]`),
    );
  }
});

test('switches product art in Wuling recipe details and keeps unillustrated products readable', async ({
  page,
}) => {
  await openPlanner(page);
  await page.getByTestId('region-select').selectOption({ label: 'Wuling' });
  await place(page, 'basicProduction', 'shaper_1', [30, 30]);
  await click(page, [30, 30]);
  await page.getByRole('button', { name: 'Rezeptdetails' }).click();
  const dialog = page.getByRole('dialog', { name: 'Rezept wählen' });
  const preview = dialog.getByLabel('Rezeptvorschau');
  const images = dialog.locator('img');
  for (const [recipe, asset] of [
    ['r_shaper_copper_bottle_from_copper_nugget_basic', 'cuprium-bottle'],
    ['r_shaper_copper_enr_bottle_from_copper_enr_basic', 'hetonite-bottle'],
  ] as const) {
    await preview.selectOption(recipe);
    await expect(images).toHaveCount(1);
    await expect(images).toHaveAttribute(
      'src',
      new RegExp('/' + asset + '[.-]'),
    );
    await expect
      .poll(() =>
        images.evaluate((img) => (img as HTMLImageElement).naturalWidth),
      )
      .toBeGreaterThan(0);
  }
  await preview.selectOption('shaper_activity_xiranite_box_1');
  await expect(images).toHaveCount(0);
  await expect(
    dialog
      .getByRole('listitem')
      .filter({ hasText: '1 × Proto-Geschoss Chubby Lung' }),
  ).toBeVisible();
  await dialog.getByRole('button', { name: 'Übernehmen' }).click();
  const selected = page
    .getByRole('combobox', { name: 'Rezept', exact: true })
    .locator('selectedcontent');
  await expect(selected).toHaveText('Proto-Geschoss Chubby Lung');
  await expect(selected.locator('img')).toHaveCount(0);
});

test('a manually placed Wuling Protocol Stash stores production and can submit it to the depot', async ({
  page,
}) => {
  await openPlanner(page);
  await page.getByTestId('region-select').selectOption({ label: 'Wuling' });
  const inspector = page.getByRole('complementary', { name: 'Inspektor' });
  await place(page, 'warehouse', 'log_hongs_bus_source', [14, 24]);
  await place(page, 'warehouse', 'unloader_1', [14, 27]);
  await click(page, [14, 27]);
  await inspector.locator('summary').filter({ hasText: 'Ports' }).click();
  await inspector.getByLabel('Item für Ausgang Süden 2').selectOption(ore);

  await place(page, 'basicProduction', 'furnance_1', [14, 32]);
  await click(page, [14, 32]);
  await inspector
    .getByRole('combobox', { name: 'Rezept', exact: true })
    .selectOption('r_furnace_iron_nugget_from_iron_ore_basic');
  await place(page, 'resourcePower', 'power_diffuser_1', [18, 35]);
  await place(page, 'warehouse', 'storager_1', [14, 38]);
  await draw(page, [14, 27], [], [14, 31]);
  await draw(page, [14, 33], [], [14, 37]);
  await click(page, [14, 38]);
  const mode = inspector.getByLabel('Lagermodus');
  await expect(mode).toHaveValue('local');
  await expect(
    inspector.getByRole('combobox', { name: 'Rezept', exact: true }),
  ).toHaveCount(0);

  await page.getByRole('button', { name: 'Depot', exact: true }).click();
  const depot = page.getByRole('dialog', { name: 'Depot' });
  await depot.getByLabel('Item hinzufügen').selectOption(ore);
  await depot.getByRole('button', { name: 'Hinzufügen' }).click();
  await depot.locator('input[name^="stock"]').fill('2000');
  await depot.getByRole('button', { name: 'Speichern' }).click();
  async function simulate() {
    await page.getByRole('button', { name: 'Vorspulen', exact: true }).click();
    const chooser = page.getByRole('dialog', { name: 'Vorspulen' });
    await chooser.getByLabel('Zeitraum').selectOption('10min');
    await chooser.getByRole('button', { name: 'Vorspulen' }).click();
    const report = page.getByRole('dialog', { name: 'Bericht' });
    await expect(report).toBeVisible();
    const recipeHeader = page.getByRole('columnheader', {
      name: 'Typ und Rezept',
    });
    const machines = report.getByRole('table').filter({ has: recipeHeader });
    await expect(machines).toBeVisible();
    await expect(machines.getByText('Protokolllager')).toHaveCount(0);
    await report.getByRole('button', { name: 'Schließen' }).click();
    await click(page, [14, 38]);
  }
  await simulate();
  await expect(inspector.getByTestId('stash-contents')).toContainText(
    /Ferrium × [1-9]/,
  );
  expect(
    await page.evaluate(
      (item) => window.__planner!.simSnapshot().depot[item] ?? 0,
      ferrium,
    ),
  ).toBe(0);

  await mode.selectOption('depot');
  await expect(page.getByTestId('plan-save-status')).toHaveText('Gespeichert');
  await page.reload();
  await expect(page.getByTestId('planner-canvas')).toBeVisible();
  await page.getByTestId('region-select').selectOption({ label: 'Wuling' });
  await click(page, [14, 38]);
  await expect(mode).toHaveValue('depot');
  await simulate();
  expect(
    await page.evaluate(
      (item) => window.__planner!.simSnapshot().depot[item] ?? 0,
      ferrium,
    ),
  ).toBeGreaterThan(100);
});

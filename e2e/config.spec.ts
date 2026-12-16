import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

test('keeps the selected refinery recipe and PAC output item after autosaving', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByTestId('planner-canvas')).toBeVisible();
  await expect.poll(() => page.evaluate(() => !!window.__planner)).toBe(true);
  const clickCell = async (x: number, y: number) => {
    const point = await page.evaluate(
      ({ x, y }) => window.__planner!.cellToScreen(x, y),
      { x, y },
    );
    await page.mouse.click(point.x, point.y);
  };
  const inspector = page.getByRole('complementary', { name: 'Inspektor' });
  await page.getByTestId('category-basicProduction').click();
  await page.getByTestId('tool-furnance_1').click();
  await clickCell(16, 18);
  await page.keyboard.press('Escape');
  await clickCell(16, 18);
  const recipe = 'r_furnace_iron_nugget_from_iron_ore_basic';
  const recipeChoice = inspector.getByRole('combobox', {
    name: 'Rezept',
    exact: true,
  });
  await recipeChoice.selectOption(recipe);
  await clickCell(10, 10);
  await inspector.locator('summary').filter({ hasText: 'Ports' }).click();
  const port = inspector.getByRole('combobox', {
    name: 'Item für Ausgang Osten 2',
    exact: true,
  });
  await port.selectOption('item_iron_ore');
  await expect(page.getByTestId('plan-save-status')).toHaveText('Gespeichert');
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!window.__planner)).toBe(true);
  await clickCell(10, 10);
  await inspector.locator('summary').filter({ hasText: 'Ports' }).click();
  await expect(port).toHaveValue('item_iron_ore');
  await clickCell(16, 18);
  await expect(recipeChoice).toHaveValue(recipe);
});

for (const controller of [
  {
    typeId: 'pipe_admission',
    category: 'category-pipeLogistics',
    outlet: 'Rohrausgang',
    filterLabel: 'Erlaubter Stoff',
    itemId: 'item_liquid_water',
    itemName: 'Sauberes Wasser',
    wrongMedium: 'item_iron_ore',
  },
  {
    typeId: 'log_admission',
    category: 'category-beltLogistics',
    outlet: 'Bandausgang',
    filterLabel: 'Erlaubtes Item',
    itemId: 'item_iron_ore',
    itemName: 'Ferrium-Erz',
    wrongMedium: 'item_liquid_water',
  },
]) {
  test(`edits and clears rotated ${controller.typeId} rules`, async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.getByTestId('active-plan')).toHaveText('Mein Plan');
    await page.getByTestId('region-select').selectOption({ label: 'Wuling' });
    await expect.poll(() => page.evaluate(() => !!window.__planner)).toBe(true);
    await page.getByTestId(controller.category).click();
    await page.getByTestId(`tool-${controller.typeId}`).click();
    const cell = await page.evaluate(() =>
      window.__planner!.cellToScreen(30, 30),
    );
    const rule = page.getByTestId('controller-rule');
    await page.mouse.move(cell.x, cell.y);
    await expect(rule).toContainText('Kein Filter · Kein eingestelltes Limit');
    await expect(rule.getByLabel(`${controller.outlet} Süden`)).toBeVisible();
    await page.keyboard.press('r');
    const previewArrow = rule.getByLabel(`${controller.outlet} Westen`);
    await expect(previewArrow).toBeVisible();
    const previewOutput = await page.evaluate(() =>
      window.__planner!.cellToScreen(29.5, 30),
    );
    const previewMarker = await previewArrow.boundingBox();
    expect(previewMarker).not.toBeNull();
    expect(previewMarker!.x + previewMarker!.width / 2).toBeCloseTo(
      previewOutput.x,
      0,
    );
    expect(previewMarker!.y + previewMarker!.height / 2).toBeCloseTo(
      previewOutput.y,
      0,
    );
    await page.mouse.click(cell.x, cell.y);
    await expect(page.getByTestId('placement-hint')).toBeVisible();
    await expect(rule).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.mouse.click(cell.x, cell.y);
    await expect(rule).toContainText('Kein Filter · Ohne Limit');
    const arrow = rule.getByLabel(`${controller.outlet} Westen`);
    await expect(arrow).toBeVisible();
    const output = await page.evaluate(() =>
      window.__planner!.cellToScreen(29.5, 30),
    );
    const marker = await arrow.boundingBox();
    expect(marker).not.toBeNull();
    expect(marker!.x + marker!.width / 2).toBeCloseTo(output.x, 0);
    expect(marker!.y + marker!.height / 2).toBeCloseTo(output.y, 0);

    const inspector = page.getByTestId('inspector');
    await inspector.locator('summary').filter({ hasText: 'Ports' }).click();
    const filter = inspector.getByLabel(controller.filterLabel);
    const limit = inspector.getByLabel('Mengenlimit (Einheiten/min)');
    await expect(filter.locator('option:checked')).toHaveText('Kein Filter');
    await expect(limit).toHaveValue('');
    await expect(
      filter.locator(`option[value="${controller.wrongMedium}"]`),
    ).toHaveCount(0);
    await filter.selectOption(controller.itemId);
    await limit.fill('12.5');
    await limit.press('Enter');
    await expect(rule).toContainText(
      `Nur ${controller.itemName} · Limit: 12,5/min`,
    );
    await expect(page.getByTestId('plan-save-status')).toHaveText(
      'Gespeichert',
    );
    const config = () =>
      page.evaluate(
        (typeId) =>
          window
            .__planner!.getState()
            .layout.entities.find((e) => e.typeId === typeId)?.config,
        controller.typeId,
      );
    await expect.poll(config).toEqual({
      portItems: { 'S:0': controller.itemId },
      portLimits: { 'S:0': 12.5 },
    });
    await filter.selectOption('');
    await limit.fill('');
    await limit.press('Enter');
    await expect.poll(config).toBeUndefined();
    await expect(rule).toContainText('Kein Filter · Ohne Limit');

    const empty = await page.evaluate(() =>
      window.__planner!.cellToScreen(27, 30),
    );
    await page.mouse.click(empty.x, empty.y);
    await expect(rule).toHaveCount(0);
  });
}

test('assigns both products on the rotated Reactor Crucible and clears incompatible assignments on recipe change', async ({
  page,
}) => {
  await page.goto('/');
  await page.waitForFunction(() => Boolean(window.__planner));
  const previous = await page.evaluateHandle(() => window.__planner);
  await page.getByTestId('region-select').selectOption({ label: 'Wuling' });
  await page.waitForFunction(
    (planner) => Boolean(window.__planner && window.__planner !== planner),
    previous,
  );
  await previous.dispose();
  await page.getByTestId('category-advancedManufacturing').click();
  await page.getByTestId('tool-mix_pool_1').click();
  await page.keyboard.press('r');
  const cell = await page.evaluate(() =>
    window.__planner!.cellToScreen(34, 34),
  );
  await page.mouse.click(cell.x, cell.y);
  await page.keyboard.press('Escape');
  await page.mouse.click(cell.x, cell.y);
  const inspector = page.getByRole('complementary', { name: 'Inspektor' });
  await expect(
    inspector.getByRole('heading', { name: 'Reaktortiegel' }),
  ).toBeVisible();
  const recipe = inspector.getByRole('combobox', {
    name: 'Rezept',
    exact: true,
  });
  await inspector.locator('summary').filter({ hasText: 'Ports' }).click();
  const first = inspector.getByRole('combobox', {
    name: 'Produkt für Ausgang Süden 2',
  });
  const second = inspector.getByRole('combobox', {
    name: 'Produkt für Ausgang Süden 4',
  });
  await expect(first).toHaveCount(0);
  await recipe.selectOption(
    'r_chrono_mix_pool_xiranite_waste_liquids_from_liquid_xiranite_and_wastewater_basic',
  );
  const low = 'item_liquid_xiranite_lowpoly';
  const high = 'item_liquid_xiranite_poly';
  await expect(first).toHaveValue('');
  await expect(first.locator('option')).toHaveCount(3);
  await first.selectOption(high);
  await second.selectOption(low);
  await expect(first).toHaveValue(high);
  await expect(second).toHaveValue(low);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          window
            .__planner!.getState()
            .layout.entities.find(({ typeId }) => typeId === 'mix_pool_1')
            ?.config?.portItems,
      ),
    )
    .toEqual({ 'E:1': high, 'E:3': low });
  await recipe.selectOption(
    'r_mix_pool_liquid_plant_grass_1_from_powder_and_water_basic',
  );
  await expect(first).toHaveValue('');
  await expect(second).toHaveValue('');
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          window
            .__planner!.getState()
            .layout.entities.find(({ typeId }) => typeId === 'mix_pool_1')
            ?.config?.portItems,
      ),
    )
    .toBeUndefined();
});

test('keeps a linked Wuling conduit pair through JSON export and import, then unlinks it', async ({
  page,
}) => {
  await page.goto('/');
  await page.waitForFunction(() => Boolean(window.__planner));
  const previous = await page.evaluateHandle(() => window.__planner);
  await page.getByTestId('region-select').selectOption({ label: 'Wuling' });
  await page.waitForFunction(
    (planner) => Boolean(window.__planner && window.__planner !== planner),
    previous,
  );
  await previous.dispose();
  const click = async (x: number, y: number) => {
    const p = await page.evaluate(
      ([x, y]) => window.__planner!.cellToScreen(x!, y!),
      [x, y],
    );
    await page.mouse.click(p.x, p.y);
  };
  await page.getByTestId('category-warehouse').click();
  await page.getByTestId('tool-udpipe_loader_1').click();
  await click(34, 35);
  await page.getByTestId('tool-udpipe_unloader_1').click();
  await click(45, 35);
  await page.keyboard.press('Escape');
  await click(34, 35);
  const inspector = page.getByRole('complementary', { name: 'Inspektor' });
  const link = inspector.getByRole('combobox', {
    name: 'Leitungsauslass koppeln',
  });
  const canvas = page.getByTestId('planner-canvas');
  await expect(canvas).not.toHaveAttribute(
    'aria-description',
    /Gekoppelter Anschluss markiert/,
  );
  await expect(link).toHaveValue('');
  const outletId = await page.evaluate(
    () =>
      window
        .__planner!.getState()
        .layout.entities.find(({ typeId }) => typeId === 'udpipe_unloader_1')!
        .id,
  );
  await link.selectOption(outletId);
  await expect(link).toHaveValue(outletId);
  await expect(canvas).toHaveAttribute(
    'aria-description',
    /Gekoppelter Anschluss markiert: Leitungsauslass,/,
  );
  await click(45, 35);
  await expect(canvas).toHaveAttribute(
    'aria-description',
    /Gekoppelter Anschluss markiert: Leitungseinlass,/,
  );
  await expect(
    inspector.getByText(/Gekoppelt mit Leitungseinlass/),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Plan', exact: true }).click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'JSON exportieren' }).click(),
  ]);
  const beforeImport = await page.evaluateHandle(() => window.__planner);
  await page.locator('input[type=file]').setInputFiles({
    name: 'Rohrkopplung-Rundlauf.json',
    mimeType: 'application/json',
    buffer: await readFile((await download.path())!),
  });
  await expect(page.getByTestId('active-plan')).toHaveText(
    'Rohrkopplung-Rundlauf',
  );
  await page.waitForFunction(
    (planner) => Boolean(window.__planner && window.__planner !== planner),
    beforeImport,
  );
  await beforeImport.dispose();
  await click(34, 35);
  await expect(link).toHaveValue(outletId);
  await expect(canvas).toHaveAttribute(
    'aria-description',
    /Gekoppelter Anschluss markiert: Leitungsauslass,/,
  );
  await click(30, 35);
  await expect(canvas).not.toHaveAttribute(
    'aria-description',
    /Gekoppelter Anschluss markiert/,
  );
  await click(34, 35);
  await link.selectOption('');
  await expect(link).toHaveValue('');
  await click(45, 35);
  await expect(canvas).not.toHaveAttribute(
    'aria-description',
    /Gekoppelter Anschluss markiert/,
  );
  await expect(
    inspector.getByText(/Gekoppelt mit Leitungseinlass/),
  ).toHaveCount(0);
});

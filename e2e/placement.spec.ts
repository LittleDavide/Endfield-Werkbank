import { expect, test, type Page } from '@playwright/test';

async function openPlanner(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('planner-canvas')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => Boolean(window.__planner)))
    .toBe(true);
}

async function cellPoint(page: Page, x: number, y: number) {
  const point = await page.evaluate(
    ({ x, y }) => window.__planner?.cellToScreen(x, y),
    { x, y },
  );
  if (!point) throw new Error('Planner test interface is unavailable');
  return point;
}

function buildings(page: Page) {
  return page.evaluate(
    () => window.__planner?.getState().layout.entities ?? [],
  );
}

test('switches regions, keeps both layouts and rejects a clipboard from the other region', async ({
  page,
}) => {
  await openPlanner(page);
  const region = page.getByTestId('region-select');
  const site = page.getByTestId('site-select');
  const place = async (
    category: string,
    machine: string,
    x: number,
    y: number,
  ) => {
    await page.getByTestId(`category-${category}`).click();
    await page.getByTestId(`tool-${machine}`).click();
    const point = await cellPoint(page, x, y);
    await page.mouse.click(point.x, point.y);
    await page.keyboard.press('Escape');
    return point;
  };
  await place('basicProduction', 'furnance_1', 22, 20);
  await region.selectOption({ label: 'Wuling' });
  await site.selectOption('wuling_old_dam_construction_site');
  await expect(page.getByTestId('planner-canvas')).toHaveAccessibleName(
    'Raster mit 85 × 85 Feldern',
  );
  const vaporizer = await place('resourcePower', 'vaporizer_1', 24, 22);
  await expect
    .poll(async () => (await buildings(page)).map(({ typeId }) => typeId))
    .toContain('vaporizer_1');
  await page.mouse.click(vaporizer.x, vaporizer.y);
  await page.keyboard.press('Control+c');
  await region.selectOption({ label: 'Tal IV' });
  await expect(page.getByTestId('planner-canvas')).toHaveAccessibleName(
    'Raster mit 80 × 80 Feldern',
  );
  await expect
    .poll(async () => (await buildings(page)).map(({ typeId }) => typeId))
    .toContain('furnance_1');
  await page.getByTestId('category-resourcePower').click();
  await expect(page.getByTestId('tool-vaporizer_1')).toHaveCount(0);
  await page.locator('.canvas-host').focus();
  await page.keyboard.press('Control+v');
  await expect(
    page.getByText('Gebäude stammen aus einer anderen Region'),
  ).toBeVisible();
  await region.selectOption({ label: 'Wuling' });
  await expect(site).toHaveValue('wuling_old_dam_construction_site');
  await expect
    .poll(async () => (await buildings(page)).map(({ typeId }) => typeId))
    .toContain('vaporizer_1');
});

test('pans with a left drag on a free field without a tool', async ({
  page,
}) => {
  await openPlanner(page);
  const start = await cellPoint(page, 18, 18);
  const occupied = await cellPoint(page, 10, 10);

  await page.mouse.move(occupied.x, occupied.y);
  await page.mouse.down();
  await page.mouse.move(occupied.x + 40, occupied.y + 20);
  await page.mouse.up();
  expect(await cellPoint(page, 18, 18)).toEqual(start);

  const cursor = { x: Math.round(start.x), y: Math.round(start.y) };
  await page.keyboard.down('Shift');
  await page.mouse.move(cursor.x, cursor.y);
  await page.mouse.down();
  await page.mouse.move(cursor.x + 40, cursor.y + 20);
  await page.mouse.up();
  await page.keyboard.up('Shift');
  expect(await cellPoint(page, 18, 18)).toEqual(start);

  await page.mouse.move(cursor.x, cursor.y);
  await page.mouse.down();
  await page.mouse.move(cursor.x + 40, cursor.y + 20, { steps: 4 });
  await page.mouse.up();
  const panned = await cellPoint(page, 18, 18);
  expect(panned.x - start.x).toBeCloseTo(40);
  expect(panned.y - start.y).toBeCloseTo(20);
  expect(await buildings(page)).toHaveLength(1);
  await expect(
    page.getByText(
      'Verschieben: Linksziehen auf freier Fläche · Mausrad gedrückt',
    ),
  ).toBeVisible();
});

test('pans with a refinery armed at four pixels and places only on a short release', async ({
  page,
}) => {
  await openPlanner(page);
  await page.keyboard.press('4');
  const refinery = page.getByTestId('tool-furnance_1');
  await refinery.click();
  const start = await cellPoint(page, 18, 18);
  const cursor = { x: Math.round(start.x), y: Math.round(start.y) };

  await page.mouse.move(cursor.x, cursor.y);
  await page.mouse.down();
  expect(await buildings(page)).toHaveLength(1);
  await page.mouse.move(cursor.x + 4, cursor.y);
  await page.mouse.up();
  const panned = await cellPoint(page, 18, 18);
  expect(panned.x - start.x).toBeCloseTo(4);
  expect(panned.y).toBeCloseTo(start.y);
  expect(await buildings(page)).toHaveLength(1);

  await page.mouse.down();
  await page.mouse.move(cursor.x + 24, cursor.y);
  await page.mouse.move(cursor.x + 4, cursor.y);
  await page.mouse.up();
  expect(await cellPoint(page, 18, 18)).toEqual(panned);
  expect(await buildings(page)).toHaveLength(1);
  await expect(refinery).toHaveAttribute('aria-pressed', 'true');

  await page.mouse.down();
  await page.mouse.move(cursor.x + 5, cursor.y);
  expect(await buildings(page)).toHaveLength(1);
  expect(await cellPoint(page, 18, 18)).toEqual(panned);
  await page.mouse.up();
  expect(await buildings(page)).toEqual([
    expect.objectContaining({ typeId: 'sp_hub_1' }),
    expect.objectContaining({ typeId: 'furnance_1', x: 17, y: 17 }),
  ]);
});

test('places a refinery, rotates the active tool, rejects overlap and supports undo/redo', async ({
  page,
}) => {
  await openPlanner(page);
  await expect(page.getByTestId('status-core')).toHaveText(
    'Kernfelder 81 / 4900',
  );
  await page.keyboard.press('4');
  await expect(page.getByRole('tab', { name: /Verarbeitung/ })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  const refinery = page.getByTestId('tool-furnance_1');
  await refinery.click();
  await expect(refinery).toHaveAttribute('aria-pressed', 'true');

  const first = await cellPoint(page, 16, 14);
  await page.mouse.click(first.x, first.y);
  await expect
    .poll(() => buildings(page))
    .toEqual([
      expect.objectContaining({ typeId: 'sp_hub_1', x: 5, y: 5 }),
      expect.objectContaining({
        typeId: 'furnance_1',
        x: 15,
        y: 13,
        rotation: 0,
      }),
    ]);

  await page.keyboard.press('r');
  const second = await cellPoint(page, 23, 14);
  await page.mouse.click(second.x, second.y);
  await expect
    .poll(async () => (await buildings(page))[2])
    .toMatchObject({
      typeId: 'furnance_1',
      x: 22,
      y: 13,
      rotation: 90,
    });
  await expect(page.getByTestId('status-core')).toHaveText(
    'Kernfelder 99 / 4900',
  );

  await page.mouse.move(first.x, first.y);
  await expect(page.getByTestId('placement-hint')).toHaveText(
    'Überlappt Veredelungseinheit',
  );
  const placed = await buildings(page);
  await page.getByTestId('language-select').selectOption('en');
  const occupied = await cellPoint(page, 16, 14);
  await page.mouse.move(occupied.x, occupied.y);
  await expect(page.getByTestId('placement-hint')).toHaveText(
    'Overlaps Refining Unit',
  );
  await page.mouse.click(occupied.x, occupied.y);
  await expect.poll(() => buildings(page)).toEqual(placed);
  await page.getByTestId('language-select').selectOption('de');

  await page.keyboard.press('Control+z');
  await expect.poll(() => buildings(page)).toHaveLength(2);
  await expect(page.getByTestId('status-buildings')).toHaveText('Gebäude 1');
  await page.keyboard.press('Control+y');
  await expect
    .poll(async () => (await buildings(page))[2])
    .toMatchObject({ rotation: 90 });

  await page.keyboard.press('Control+z');
  await expect.poll(() => buildings(page)).toHaveLength(2);
  await page.keyboard.press('Control+Shift+z');
  await expect
    .poll(async () => (await buildings(page))[2])
    .toMatchObject({
      x: 22,
      y: 13,
      rotation: 90,
    });

  await page.keyboard.press('Shift+r');
  await expect
    .poll(() =>
      page.evaluate(() => window.__planner?.getState().tool?.rotation),
    )
    .toBe(0);
  await page.mouse.click(first.x, first.y, { button: 'right' });
  await expect(refinery).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('placement-hint')).toHaveCount(0);

  await refinery.click();
  await page.keyboard.press('Escape');
  await expect(refinery).toHaveAttribute('aria-pressed', 'false');
});

test('anchors zoom to the cursor, pans with both gestures and fits with F', async ({
  page,
}) => {
  await openPlanner(page);
  const start = await cellPoint(page, 40, 40);
  const next = await cellPoint(page, 41, 40);
  const cursor = { x: Math.round(start.x), y: Math.round(start.y) };
  await page.mouse.move(cursor.x, cursor.y);
  await page.mouse.wheel(0, -300);
  await expect
    .poll(async () => (await cellPoint(page, 41, 40)).x - start.x)
    .toBeGreaterThan(next.x - start.x);
  const zoomed = await cellPoint(page, 40, 40);
  expect(Math.abs(zoomed.x - start.x)).toBeLessThan(1.5);
  expect(Math.abs(zoomed.y - start.y)).toBeLessThan(1.5);
  await expect(page.getByTestId('status-cursor')).toHaveText('X 40 · Y 40');

  const pointedCell = await page.evaluate(
    ({ x, y }) => window.__planner?.screenToCell(x, y),
    cursor,
  );
  expect(pointedCell).toEqual({ x: 40, y: 40 });

  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(cursor.x + 46, cursor.y + 22);
  await page.mouse.up({ button: 'middle' });
  const middlePan = await cellPoint(page, 40, 40);
  expect(middlePan.x - zoomed.x).toBeCloseTo(46);
  expect(middlePan.y - zoomed.y).toBeCloseTo(22);

  await page.keyboard.down('Space');
  await page.mouse.down();
  await page.mouse.move(cursor.x + 76, cursor.y + 12);
  await page.mouse.up();
  await page.keyboard.up('Space');
  const spacePan = await cellPoint(page, 40, 40);
  expect(spacePan.x - middlePan.x).toBeCloseTo(30);
  expect(spacePan.y - middlePan.y).toBeCloseTo(-10);

  await page.keyboard.press('f');
  const fitted = await cellPoint(page, 40, 40);
  expect(fitted.x).toBeCloseTo(start.x);
  expect(fitted.y).toBeCloseTo(start.y);
});

test('rejects both buildings and belts in the border with distinct explanations', async ({
  page,
}) => {
  await openPlanner(page);
  const edge = await cellPoint(page, 77, 2);
  await page.keyboard.press('4');
  await page.getByTestId('tool-furnance_1').click();
  await page.mouse.move(edge.x, edge.y);
  await expect(page.getByTestId('placement-hint')).toHaveText(
    'Nur Logistik im Randstreifen',
  );
  await page.mouse.click(edge.x, edge.y);
  await expect.poll(() => buildings(page)).toHaveLength(1);

  await page.keyboard.press('1');
  await page.getByTestId('tool-belt_straight_1x1').click();
  await page.mouse.move(edge.x, edge.y);
  await expect(page.getByTestId('placement-hint')).toHaveText(
    'Förderbänder und Bandlogistik nur im AIK-Kern',
  );
  await page.mouse.click(edge.x, edge.y);
  await page.keyboard.press('Enter');
  await expect.poll(() => buildings(page)).toHaveLength(1);
  await expect(page.getByTestId('status-logistics')).toHaveText('Logistik 0');
});

test('keeps site layouts, selections and cameras separate when switching', async ({
  page,
}) => {
  await openPlanner(page);
  const sites = page.getByTestId('site-select');
  await expect(sites.locator('option')).toHaveText([
    'Haupt-AIC',
    'Infra-Außenposten',
    'Wiederaufgebaute Kommandozentrale',
    'Flüchtlingsunterkunft',
  ]);
  const mainPoint = await cellPoint(page, 20, 20);
  await sites.selectOption({ label: 'Infra-Außenposten' });
  await expect(page.getByTestId('planner-canvas')).toHaveAccessibleName(
    'Raster mit 50 × 50 Feldern',
  );
  await page.getByTestId('category-basicProduction').click();
  await page.getByTestId('tool-furnance_1').click();
  const point = await cellPoint(page, 20, 20);
  await page.mouse.click(point.x, point.y);
  await page.keyboard.press('Escape');
  await page.mouse.click(point.x, point.y);
  const inspector = page.getByRole('complementary', { name: 'Inspektor' });
  await expect(
    inspector.getByRole('heading', { name: 'Veredelungseinheit' }),
  ).toBeVisible();
  await page.mouse.wheel(0, -500);
  await expect
    .poll(async () => (await cellPoint(page, 21, 20)).x - point.x)
    .toBeGreaterThan(12);
  const zoomed = await cellPoint(page, 21, 20);
  await sites.selectOption({ label: 'Haupt-AIC' });
  await expect(page.getByTestId('planner-canvas')).toHaveAccessibleName(
    'Raster mit 80 × 80 Feldern',
  );
  await expect.poll(() => buildings(page)).toHaveLength(1);
  expect((await cellPoint(page, 20, 20)).x).toBeCloseTo(mainPoint.x);
  await sites.selectOption({ label: 'Infra-Außenposten' });
  await expect(page.getByTestId('planner-canvas')).toHaveAccessibleName(
    'Raster mit 50 × 50 Feldern',
  );
  await expect.poll(() => buildings(page)).toHaveLength(2);
  await expect(
    inspector.getByRole('heading', { name: 'Veredelungseinheit' }),
  ).toBeVisible();
  expect((await cellPoint(page, 21, 20)).x).toBeCloseTo(zoomed.x);
});

test('docks an unloader at the bus and rejects it on an empty field', async ({
  page,
}) => {
  await openPlanner(page);
  await page.getByTestId('category-warehouse').click();
  await page.getByTestId('tool-unloader_1').click();
  const free = await cellPoint(page, 20, 20);
  await page.mouse.move(free.x, free.y);
  await expect(page.getByTestId('placement-hint')).toHaveText(
    'Nur am Depot-Bus',
  );
  await page.mouse.click(free.x, free.y);
  await expect.poll(() => buildings(page)).toHaveLength(1);
  await page.keyboard.press('r');
  const dock = await cellPoint(page, 17, 5);
  await page.mouse.move(dock.x, dock.y);
  await expect(page.getByTestId('placement-hint')).toHaveCount(0);
  await page.mouse.click(dock.x, dock.y);
  await expect
    .poll(async () => (await buildings(page)).at(-1))
    .toMatchObject({ typeId: 'unloader_1', x: 16, y: 5, rotation: 0 });
  await page.keyboard.press('Escape');
  await page.mouse.click(dock.x, dock.y);
  await page.locator('summary').filter({ hasText: 'Ports' }).click();
  await expect(page.getByLabel('Item für Ausgang Süden 2')).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect.poll(() => buildings(page)).toHaveLength(1);
});

test('rotates a rectangular preview under the same cursor and places at its shown anchor', async ({
  page,
}) => {
  await openPlanner(page);
  await page.keyboard.press('5');
  await page.getByTestId('tool-winder_1').click();
  const cursor = await cellPoint(page, 6, 18);
  await page.mouse.move(cursor.x, cursor.y);
  await expect(page.getByTestId('placement-hint')).toHaveText(
    'Nur Logistik im Randstreifen',
  );

  await page.keyboard.press('r');
  await expect(page.getByTestId('placement-hint')).toHaveCount(0);
  await expect(page.getByTestId('status-cursor')).toHaveText('X 6 · Y 18');
  await page.mouse.click(cursor.x, cursor.y);

  await expect
    .poll(async () => (await buildings(page))[1])
    .toMatchObject({
      typeId: 'winder_1',
      x: 5,
      y: 16,
      rotation: 90,
    });
});

test('offers six Wuling factory sites in the planner', async ({ page }) => {
  await openPlanner(page);
  await page.getByTestId('region-select').selectOption({ label: 'Wuling' });
  const picker = page.getByTestId('site-select');
  await expect(
    picker.getByRole('option', { name: 'Wuling-Anbaufläche' }),
  ).toHaveCount(0);
  await expect(picker.getByRole('option')).toHaveCount(6);
  await picker.selectOption({ label: 'Yuanyuan Village' });
  await expect(picker).toHaveValue('wuling_yuanyuan_zhuang');
});

test('the Wuling Modeler explains and blocks a third depot bus port', async ({
  page,
}) => {
  await openPlanner(page);
  await page.getByTestId('region-select').selectOption('wuling');
  await expect(page.getByTestId('status-build-limits')).toContainText('0/2');
  const tool = page.getByTestId('tool-log_hongs_bus_source');
  await page.getByTestId('category-warehouse').click();
  await tool.click();
  for (const x of [26, 36, 46]) {
    const p = await cellPoint(page, x, 26);
    await page.mouse.click(p.x, p.y);
  }
  await expect(page.getByTestId('status-build-limits')).toContainText('2/2');
  await expect
    .poll(
      async () =>
        (await buildings(page)).filter(
          ({ typeId }) => typeId === 'log_hongs_bus_source',
        ).length,
    )
    .toBe(2);
  await expect(page.getByTestId('placement-hint')).toContainText(
    'Baulimit erreicht: maximal 2',
  );
});

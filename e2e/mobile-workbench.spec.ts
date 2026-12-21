import { expect, test, type Page } from '@playwright/test';

test.use({
  viewport: { width: 360, height: 780 },
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true,
});

async function gridPoint(page: Page, x: number, y: number) {
  return page.evaluate(({ x, y }) => window.__planner!.cellToScreen(x, y), {
    x,
    y,
  });
}

const button = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true });
async function chooseTool(page: Page, category: string, tool: string) {
  await button(page, 'Werkzeuge').tap();
  await page.getByTestId('category-' + category).tap();
  await page.getByTestId('tool-' + tool).tap();
}
async function place(page: Page, x: number, y: number) {
  await tapCell(page, x, y);
  await button(page, 'Platzieren').tap();
}
async function swipe(
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [from],
  });
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchMove',
    touchPoints: [to],
  });
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchEnd',
    touchPoints: [],
  });
  await cdp.detach();
}
const state = (page: Page) => page.evaluate(() => window.__planner!.getState());

test('keeps the Wuling workbench usable by touch at phone width', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('region-select').selectOption({ label: 'Wuling' });
  const canvas = page.getByTestId('planner-canvas');
  await expect(canvas).toBeInViewport({ ratio: 0.95 });
  await expect(
    page.getByRole('button', { name: 'Fabrikrechner' }),
  ).toBeHidden();
  const actions = page.getByRole('button', { name: 'Aktionen', exact: true });
  await actions.tap();
  await page.getByRole('button', { name: 'Fabrikrechner' }).tap();
  await expect(
    page.getByRole('dialog', { name: 'Fabrikrechner' }),
  ).toBeInViewport();
  await page
    .getByRole('dialog', { name: 'Fabrikrechner' })
    .getByRole('button', { name: 'Schließen' })
    .tap();
  await button(page, 'Schließen').tap();

  await page.getByRole('button', { name: 'Plan', exact: true }).tap();
  await expect(page.locator('#plan-menu')).toBeInViewport();
  await page.getByRole('button', { name: 'Plan', exact: true }).tap();

  const zoomIn = page.getByRole('button', { name: 'Vergrössern' });
  const before = await gridPoint(page, 49, 49);
  const beforeNext = await gridPoint(page, 50, 49);
  await zoomIn.tap();
  const after = await gridPoint(page, 49, 49);
  const afterNext = await gridPoint(page, 50, 49);
  expect(afterNext.x - after.x).toBeGreaterThan(beforeNext.x - before.x);
  await page.getByRole('button', { name: 'Gesamtansicht' }).tap();

  await chooseTool(page, 'advancedManufacturing', 'transmuter_1_gastrans');
  await page.getByRole('button', { name: 'Werkzeug drehen' }).tap();
  await canvas.scrollIntoViewIfNeeded();
  await place(page, 32, 30);
  await expect(page.getByTestId('status-buildings')).toHaveText('Gebäude 1');
  const selected = await gridPoint(page, 32, 30);
  await page.touchscreen.tap(selected.x, selected.y);
  const inspector = page.getByTestId('inspector');
  await expect(
    inspector.getByRole('heading', {
      name: 'Flüssigkeit-Gas-Transmutationseinheit (Gasausgabe)',
    }),
  ).toBeVisible();
  await expect(inspector.getByText('90°')).toBeVisible();
  await expect(
    inspector.getByRole('combobox', { name: 'Rezept', exact: true }),
  ).toBeEnabled();
  const viewport = await page.evaluate(() => ({
    root: document.documentElement.scrollWidth,
    viewport: document.documentElement.clientWidth,
  }));
  expect(viewport.root).toBe(viewport.viewport);
  const recipe = inspector.getByRole('combobox', {
    name: 'Rezept',
    exact: true,
  });
  await expect(recipe).toBeInViewport({ ratio: 1 });
  await expect(
    inspector.getByRole('button', { name: 'Löschen' }),
  ).toBeInViewport({ ratio: 1 });
  await button(page, 'Rezeptdetails').tap();
  await button(page, 'Rezept übernehmen').tap();
  await expect(recipe).not.toHaveValue('');
  await inspector.locator('summary').filter({ hasText: 'Ports' }).tap();
  await expect(
    inspector.getByText(/Flüssiges Xiranit \(6\/min\)/),
  ).toBeVisible();
  await button(page, 'Schließen').tap();
  await tapCell(page, 32, 30);
  await button(page, 'Löschen').tap();
  await expect(page.getByTestId('status-buildings')).toHaveText('Gebäude 0');
  await button(page, 'Rückgängig').tap();
  await expect(page.getByTestId('status-buildings')).toHaveText('Gebäude 1');
  await button(page, 'Wiederholen').tap();
  await expect(page.getByTestId('status-buildings')).toHaveText('Gebäude 0');
});

async function tapCell(page: Page, x: number, y: number) {
  const point = await gridPoint(page, x, y);
  await page.touchscreen.tap(point.x, point.y);
}
for (const medium of ['belt', 'pipe']) {
  test(`finishes a tapped ${medium} route on the selected Wuling port`, async ({
    page,
  }) => {
    await page.goto('/');
    await page.getByTestId('region-select').selectOption({ label: 'Wuling' });
    const pipe = medium === 'pipe';
    await expect(page.getByTestId('planner-canvas')).toBeVisible();
    for (const x of [25, 35]) {
      await chooseTool(
        page,
        'basicProduction',
        pipe ? 'furnance_1_liquid' : 'furnance_1',
      );
      if (!pipe)
        for (let i = 0; i < 3; i++) await button(page, 'Werkzeug drehen').tap();
      await place(page, x, 30);
    }
    const route = () =>
      chooseTool(page, medium + 'Logistics', medium + '_straight_1x1');
    await route();
    await tapCell(page, 26, 30);
    await tapCell(page, 30, 30);
    await button(page, 'Werkzeug abwählen').tap();
    expect((await state(page)).connectedPorts).toEqual({});
    await route();
    await tapCell(page, 26, 30);
    await tapCell(page, 34, 30);
    await expect(page.getByTestId(medium + '-travel-hint')).toContainText(
      'Ende verbunden',
    );
    expect((await state(page)).connectedPorts).toEqual({});
    await button(page, 'Route abschliessen').tap();
    const expected = { 'placed-1': [pipe ? 3 : 4], 'placed-2': [pipe ? 7 : 1] };
    expect((await state(page)).connectedPorts).toEqual(expected);
    await expect(page.getByTestId('plan-save-status')).toHaveText(
      'Gespeichert',
    );
    await page.reload();
    await page.getByTestId('region-select').selectOption({ label: 'Wuling' });
    await expect(page.getByTestId('planner-canvas')).toBeVisible();
    await expect
      .poll(async () => (await state(page)).connectedPorts)
      .toEqual(expected);
  });
}

test('pinch zoom changes the view without placing a selected machine', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await chooseTool(page, 'basicProduction', 'furnance_1');
  const canvas = page.getByTestId('planner-canvas');
  await canvas.scrollIntoViewIfNeeded();
  const { x, y } = await gridPoint(page, 45, 42);
  const oldCellSize = (await gridPoint(page, 46, 42)).x - x;
  const cdp = await context.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [
      { x, y, id: 1 },
      { x: x + 48, y, id: 2 },
    ],
  });
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchMove',
    touchPoints: [
      { x: x - 12, y, id: 1 },
      { x: x + 65, y, id: 2 },
    ],
  });
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchEnd',
    touchPoints: [],
  });
  const newCellSize =
    (await gridPoint(page, 46, 42)).x - (await gridPoint(page, 45, 42)).x;
  expect(newCellSize).toBeGreaterThan(oldCellSize);
  await expect(page.getByTestId('status-buildings')).toHaveText('Gebäude 0');
});

for (const viewport of [
  { width: 320, height: 650 },
  { width: 780, height: 360 },
]) {
  test(`contains the menus and leaves a usable raster at ${viewport.width}×${viewport.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto('/');
    await page.getByTestId('region-select').selectOption({ label: 'Wuling' });
    await expect(
      page.getByRole('button', { name: 'Aktionen', exact: true }),
    ).toBeVisible();
    const canvas = page.getByTestId('planner-canvas');
    await canvas.scrollIntoViewIfNeeded();
    expect((await canvas.boundingBox())?.height).toBeGreaterThanOrEqual(240);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(viewport.width);
  });
}

test('edits a Tal IV group, pans over a machine and switches sites in landscape', async ({
  page,
}) => {
  await page.setViewportSize({ width: 780, height: 360 });
  await page.goto('/');
  await expect(page.getByTestId('planner-canvas')).toBeVisible();
  for (const x of [33, 39]) {
    await chooseTool(page, 'basicProduction', 'furnance_1');
    await place(page, x, 35);
  }
  const start = await gridPoint(page, 33, 35);
  await swipe(page, start, { x: start.x + 50, y: start.y });
  await expect
    .poll(async () => (await gridPoint(page, 33, 35)).x)
    .toBeGreaterThan(start.x + 40);
  await tapCell(page, 33, 35);
  await expect(
    page.getByRole('combobox', { name: 'Rezept', exact: true }),
  ).toBeInViewport({ ratio: 1 });
  await button(page, 'Schließen').tap();
  await button(page, 'Gruppe').tap();
  await tapCell(page, 39, 35);
  await button(page, 'Fertig').tap();
  await expect(page.getByText('2 ausgewählt')).toBeVisible();
  await button(page, 'Kopieren').tap();
  await button(page, 'Einfügen').tap();
  await button(page, 'Werkzeug drehen').tap();
  await place(page, 48, 47);
  await expect(page.getByTestId('status-buildings')).toHaveText('Gebäude 4');
  await button(page, 'Auswahl (2)').tap();
  await button(page, 'Verschieben').tap();
  await place(page, 55, 51);
  const moved = await state(page);
  expect(
    moved.layout.entities
      .filter((e) => moved.selectedIds.includes(e.id))
      .map((e) => [e.x, e.rotation]),
  ).toEqual([
    [54, 90],
    [54, 90],
  ]);
  await page.getByTestId('site-select').selectOption({ index: 1 });
  await expect(page.getByTestId('status-buildings')).toHaveText('Gebäude 0');
  await page.getByTestId('site-select').selectOption({ index: 0 });
  await expect(page.getByTestId('status-buildings')).toHaveText('Gebäude 4');
  await expect(page.getByTestId('planner-canvas')).toBeVisible();
  await tapCell(page, 45, 40);
  await button(page, 'Gruppe').tap();
  await swipe(
    page,
    await gridPoint(page, 31, 32),
    await gridPoint(page, 41, 38),
  );
  await button(page, 'Fertig').tap();
  await button(page, 'Löschen').tap();
  await expect(page.getByTestId('status-buildings')).toHaveText('Gebäude 2');
});

test('opens the landscape inspector without clicking the recipe underneath the tap', async ({
  page,
}) => {
  await page.setViewportSize({ width: 780, height: 360 });
  await page.goto('/');
  await page.getByTestId('region-select').selectOption({ label: 'Wuling' });
  await expect(page.getByTestId('planner-canvas')).toBeVisible();
  await chooseTool(page, 'basicProduction', 'furnance_1');
  await place(page, 49, 67);
  await page.evaluate(() => {
    document.body.dataset.recipeClicks = '0';
    document.addEventListener('click', (event) => {
      if (event.isTrusted && event.target instanceof Element) {
        if (!event.target.closest('.inspector .recipe-picker-control')) return;
        document.body.dataset.recipeClicks = String(
          Number(document.body.dataset.recipeClicks) + 1,
        );
      }
    });
  });
  const point = await gridPoint(page, 49, 67);
  await page.touchscreen.tap(point.x, point.y);
  const inspector = page.getByTestId('inspector');
  const recipe = inspector.getByRole('combobox', {
    name: 'Rezept',
    exact: true,
  });
  await expect(recipe).toBeVisible();
  // The same screen point would hit the recipe once the inspector opens.
  const hitRecipe = await recipe.evaluate(
    (element, { x, y }) =>
      element.contains(document.elementFromPoint(Math.round(x), Math.round(y))),
    point,
  );
  expect(hitRecipe).toBe(true);
  await expect(page.locator('body')).toHaveAttribute('data-recipe-clicks', '0');
  await expect(recipe).toHaveValue('');
  await expect(inspector.locator('select:open')).toHaveCount(0);

  // A physical tap on the same point now belongs to the open inspector.
  await page.touchscreen.tap(point.x, point.y);
  await expect(page.locator('body')).toHaveAttribute('data-recipe-clicks', '1');
  await expect(inspector.locator('select:open')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(inspector.locator('select:open')).toHaveCount(0);
  await button(page, 'Rezeptdetails').tap();
  await button(page, 'Rezept übernehmen').tap();
  await expect(recipe).not.toHaveValue('');
});

test('finishes a rectangle without a compatibility click and respects cancellation and Enter', async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 780, height: 360 });
  await page.goto('/');
  await expect(page.getByTestId('planner-canvas')).toBeVisible();
  await chooseTool(page, 'basicProduction', 'furnance_1');
  await place(page, 33, 35);
  await button(page, 'Gruppe').tap();
  const done = button(page, 'Fertig');
  // Chromium can omit the click on the first tap after dragging a rectangle.
  await done.evaluate((element) => {
    element.addEventListener('touchend', (event) => event.preventDefault(), {
      once: true,
      passive: false,
    });
  });
  await swipe(
    page,
    await gridPoint(page, 30, 32),
    await gridPoint(page, 40, 38),
  );
  await done.tap();
  await expect(button(page, 'Löschen')).toBeVisible();
  await button(page, 'Schließen').tap();
  await button(page, 'Gruppe').tap();
  const center = await done.evaluate((element) => {
    const { x, y, width, height } = element.getBoundingClientRect();
    return { x: x + width / 2, y: y + height / 2 };
  });
  const cdp = await context.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [center],
  });
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchCancel',
    touchPoints: [],
  });
  await cdp.detach();
  await expect(done).toBeVisible();
  await swipe(page, center, { x: center.x + 7, y: center.y });
  await expect(done).toBeVisible();
  await done.press('Enter');
  await expect(button(page, 'Löschen')).toBeVisible();
});

test('uses live simulation and the calculator on a phone', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('planner-canvas')).toBeVisible();
  await button(page, 'Aktionen').tap();
  await button(page, 'Stromabdeckung').tap();
  await button(page, 'Start').tap();
  await expect(page.getByTestId('sim-time')).not.toHaveText('00:00:00');
  await button(page, 'Pause').tap();
  await button(page, 'Fabrikrechner').tap();
  await button(page, 'Fabrik auswerten').tap();
  await expect(page.locator('.factory-calculator .report-window')).toBeVisible({
    timeout: 20000,
  });
});

test.describe('Touchscreen laptop', () => {
  test.use({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1,
    isMobile: false,
    hasTouch: true,
  });
  test('keeps mouse controls, keyboard shortcuts and focus', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.getByTestId('planner-canvas')).toBeVisible();
    await expect(button(page, 'Aktionen')).toHaveCount(0);
    await page.getByTestId('category-basicProduction').click();
    await page.getByTestId('tool-furnance_1').click();
    await page.keyboard.press('r');
    const { x, y } = await gridPoint(page, 34, 34);
    await page.mouse.click(x, y);
    await page.keyboard.press('Escape');
    await page.mouse.click(x, y);
    const inspector = page.getByTestId('inspector');
    await expect(inspector.getByText('90°')).toBeVisible();
    await button(page, 'Auswahl aufheben').focus();
    await page.keyboard.press('Tab');
    await expect(
      inspector.getByRole('combobox', { name: 'Rezept', exact: true }),
    ).toBeFocused();
    await page.locator('.canvas-host').focus();
    await page.keyboard.press('Delete');
    await expect(page.getByTestId('status-buildings')).toHaveText('Gebäude 0');
    await page.keyboard.press('Control+z');
    await expect(page.getByTestId('status-buildings')).toHaveText('Gebäude 1');
  });
});

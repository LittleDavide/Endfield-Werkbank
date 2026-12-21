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
    .getByRole('button', { name: 'Schliessen' })
    .tap();
  await actions.tap();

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

  await page.getByTestId('category-advancedManufacturing').tap();
  await page.getByTestId('tool-transmuter_1_gastrans').tap();
  await page.getByRole('button', { name: 'Werkzeug drehen' }).tap();
  await canvas.scrollIntoViewIfNeeded();
  const point = await gridPoint(page, 32, 30);
  await page.touchscreen.tap(point.x, point.y);
  await expect(page.getByTestId('status-buildings')).toHaveText('Gebäude 1');
  await page.getByRole('button', { name: 'Werkzeug abwählen' }).tap();
  await canvas.scrollIntoViewIfNeeded();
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
  const canvasBox = (await canvas.boundingBox())!;
  expect((await inspector.boundingBox())!.y).toBeGreaterThan(
    canvasBox.y + canvasBox.height,
  );
});

test('pinch zoom changes the view without placing a selected machine', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await page.getByTestId('category-basicProduction').tap();
  await page.getByTestId('tool-furnance_1').tap();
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

import { expect, test } from '@playwright/test';

test('loads the planner with a rendered grid and no browser errors', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') {
      errors.push(message.text());
    }
  });

  const response = await page.goto('/');
  expect(response?.ok()).toBe(true);
  await expect(
    page.getByRole('heading', { name: 'Endfield Factory Planner' }),
  ).toBeVisible();
  const canvas = page
    .locator('canvas')
    .and(page.getByRole('img', { name: 'Raster mit 80 × 80 Feldern' }));
  await expect(canvas).toBeVisible();
  expect(errors).toEqual([]);
});

test('collapses the left tools without losing the grid or existing card sizes', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto('/');
  const canvas = page.getByTestId('planner-canvas');
  await expect(canvas).toBeVisible();
  const tools = page.getByRole('tabpanel');
  const belt = page.getByTestId('tool-belt_straight_1x1');
  await expect(tools).toBeVisible();
  const card = await belt.boundingBox();
  expect(card?.width).toBeGreaterThanOrEqual(120);
  expect(card?.height).toBeGreaterThanOrEqual(80);

  const before = await canvas.boundingBox();
  const toggle = page.getByRole('button', { name: 'Werkzeuge einklappen' });
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await toggle.click();
  await expect(tools).toBeHidden();
  await expect(page.getByTestId('category-beltLogistics')).toBeVisible();
  await expect
    .poll(async () => (await canvas.boundingBox())?.width ?? 0)
    .toBeGreaterThan((before?.width ?? 0) + 200);

  await page.getByTestId('category-basicProduction').click();
  await expect(tools).toBeVisible();
  await expect(page.getByTestId('tool-furnance_1')).toBeVisible();
  await expect(page.getByTestId('inspector')).toBeHidden();
});

test('keeps the tool panel compact without trapping the building tools', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/');
  const panel = page.locator('#palette-panel');
  const tools = page.getByRole('tabpanel');
  await expect(tools).toBeVisible();
  const panelBox = await panel.boundingBox();
  expect(panelBox?.height).toBeLessThanOrEqual(368);
  expect(
    await tools.evaluate((grid) => grid.scrollWidth <= grid.clientWidth),
  ).toBe(true);
  const lastTool = tools.getByRole('button').last();
  await lastTool.scrollIntoViewIfNeeded();
  await lastTool.click();
  await expect(lastTool).toHaveAttribute('aria-pressed', 'true');

  await page.setViewportSize({ width: 820, height: 740 });
  await expect(tools).toBeVisible();
  const row = await tools.boundingBox();
  expect(row?.height).toBeLessThan(140);
  const firstTool = tools.getByRole('button').first();
  await firstTool.scrollIntoViewIfNeeded();
  await firstTool.click();
  await expect(firstTool).toHaveAttribute('aria-pressed', 'true');
});

test('keeps planning and simulation actions accessible in separate toolbar rows', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const toolbar = page.locator('.toolbar-main');
  const sim = page.getByRole('group', { name: 'Simulation', exact: true });
  const calculator = toolbar.getByRole('button', { name: 'Fabrikrechner' });
  const start = sim.getByRole('button', { name: 'Start', exact: true });
  await expect(calculator).toBeEnabled();
  await expect(start).toBeEnabled();
  const upper = await toolbar.boundingBox();
  const lower = await sim.boundingBox();
  expect(lower?.y).toBeGreaterThanOrEqual(
    (upper?.y ?? 0) + (upper?.height ?? 0),
  );

  await calculator.click();
  const dialog = page.getByRole('dialog', { name: /Fabrikrechner/ });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await start.click();
  await expect(
    sim.getByRole('button', { name: 'Pause', exact: true }),
  ).toBeVisible();
});

test('keeps the full long Wuling tool name inside its card', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto('/');
  await page.getByTestId('region-select').selectOption({ label: 'Wuling' });
  await page.getByTestId('category-basicProduction').click();
  const tool = page.getByRole('button', {
    name: 'Gefahrstoffaufbereitungseinheit',
  });
  await tool.scrollIntoViewIfNeeded();
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  const label = tool.getByText('Gefahrstoffaufbereitungseinheit', {
    exact: true,
  });
  const fits = await label.evaluate((element) => {
    const card = element.closest('button')!.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(element);
    const text = range.getBoundingClientRect();
    return (
      text.left >= card.left &&
      text.right <= card.right &&
      text.top >= card.top &&
      text.bottom <= card.bottom
    );
  });
  expect(fits).toBe(true);
});

test('returns from the module overview to the same factory workspace', async ({
  page,
}) => {
  await page.goto('/');
  const region = page.getByTestId('region-select');
  await region.selectOption({ label: 'Wuling' });
  const modules = page.getByRole('button', { name: 'Module', exact: true });
  await modules.click();
  const overview = page.getByRole('dialog', { name: 'Modulübersicht' });
  await expect(
    overview.getByRole('heading', { name: 'Character Builds' }),
  ).toBeVisible();
  await expect(
    overview.getByRole('heading', { name: 'Wissensdatenbank' }),
  ).toBeVisible();
  await overview.getByRole('button', { name: /Planner öffnen/ }).click();
  await expect(overview).toBeHidden();
  await expect(region).toHaveValue('wuling');
  await expect(modules).toBeFocused();
});

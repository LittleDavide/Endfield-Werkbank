import { expect, test, type Page } from '@playwright/test';

async function point(page: Page, x: number, y: number) {
  return page.evaluate(({ x, y }) => window.__planner!.cellToScreen(x, y), {
    x,
    y,
  });
}

async function clickCell(page: Page, x: number, y: number) {
  const { x: left, y: top } = await point(page, x, y);
  await page.mouse.click(left, top);
}

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test(`keeps the German Wuling inspector usable at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto('/');
    await page.waitForFunction(() => Boolean(window.__planner));
    const initialPlanner = await page.evaluateHandle(() => window.__planner);
    await page.getByTestId('region-select').selectOption({ label: 'Wuling' });
    await page.waitForFunction(
      (initial) => Boolean(window.__planner && window.__planner !== initial),
      initialPlanner,
    );
    await initialPlanner.dispose();
    await page.getByTestId('category-advancedManufacturing').click();
    await page.getByTestId('tool-transmuter_1_gastrans').click();
    const canvas = page.getByTestId('planner-canvas');
    await canvas.scrollIntoViewIfNeeded();
    await page.keyboard.press('r');
    await clickCell(page, 32, 30);
    await page.keyboard.press('Escape');
    await clickCell(page, 32, 30);

    const inspector = page.getByTestId('inspector');
    await expect(
      inspector.getByRole('heading', {
        name: 'Flüssigkeit-Gas-Transmutationseinheit (Gasausgabe)',
        exact: true,
      }),
    ).toBeVisible();
    await expect(inspector.getByText('90°')).toBeVisible();
    expect(
      await inspector.evaluate(
        (panel) => panel.scrollWidth - panel.clientWidth,
      ),
    ).toBe(0);

    const recipe = inspector.getByRole('combobox', {
      name: 'Rezept',
      exact: true,
    });
    await expect(recipe).toHaveCSS(
      'min-block-size',
      viewport.width < 600 ? '44px' : '32px',
    );
    await expect(recipe).toHaveCSS('border-top-style', 'solid');
    await expect(recipe).toHaveCSS('color', 'rgb(26, 28, 30)');
    await expect(recipe).toHaveCSS('background-color', 'rgb(246, 246, 244)');
    const close = inspector.getByRole('button', { name: 'Auswahl aufheben' });
    await close.focus();
    await page.keyboard.press('Tab');
    await expect(recipe).toBeFocused();
    await expect(recipe).toHaveCSS('outline-width', '2px');
    await expect(recipe).toHaveCSS('outline-color', 'rgb(32, 33, 35)');
    await recipe.selectOption({ index: 1 });
    await expect(recipe).not.toHaveValue('');
    const ports = inspector.locator('summary').filter({ hasText: 'Ports' });
    await ports.click();
    await expect(
      ports.locator('..').getByText(/Flüssiges Xiranit \(6\/min\)/),
    ).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(viewport.width);

    await canvas.scrollIntoViewIfNeeded();
    await clickCell(page, 25, 27);
    await page.keyboard.press('b');
    const start = await point(page, 25, 27);
    const end = await point(page, 25, 31);
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 4 });
    await page.mouse.up();
    await page.keyboard.press('Escape');
    await clickCell(page, 25, 29);
    await expect(
      inspector.getByRole('heading', { name: /^Band$/ }),
    ).toBeVisible();
  });
}

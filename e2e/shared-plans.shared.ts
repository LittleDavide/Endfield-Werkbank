import { expect, test } from '@playwright/test';

test('shares plans across independent browser contexts and keeps deletion visible', async ({
  page,
  browser,
  baseURL,
}) => {
  const second = await browser.newContext({ baseURL });
  try {
    const other = await second.newPage();
    await Promise.all([page.goto('/'), other.goto('/')]);
    const planButton = page.getByRole('button', { name: 'Plan', exact: true });
    await expect(planButton).toBeEnabled();
    await planButton.click();
    await page.getByRole('button', { name: /Neu/ }).click();
    const create = page.getByRole('dialog');
    await create.getByRole('textbox').fill('Wuling Test');
    await create
      .getByRole('button', { name: 'Erstellen', exact: true })
      .click();
    await expect(page.getByTestId('active-plan')).toHaveText('Wuling Test');
    await expect(page.getByTestId('plan-save-status')).toHaveText(
      'Gespeichert',
    );
    const otherMenu = other.getByRole('button', { name: 'Plan', exact: true });
    await otherMenu.click();
    await other
      .getByRole('button', { name: 'Wuling Test', exact: true })
      .click();
    await expect(other.getByTestId('active-plan')).toHaveText('Wuling Test');
    await otherMenu.click();
    await other.getByRole('button', { name: 'Löschen', exact: true }).click();
    const remove = other.getByRole('dialog');
    await expect(remove).toContainText('für alle');
    await remove.getByRole('button', { name: 'Löschen', exact: true }).click();
    await expect(other.getByTestId('active-plan')).toHaveCount(0);
    await page.reload();
    await expect(planButton).toBeEnabled();
    await planButton.click();
    await expect(
      page.getByRole('button', { name: 'Wuling Test', exact: true }),
    ).toHaveCount(0);
  } finally {
    await second.close();
  }
});

test('persists a phone-built Wuling route and recipe through the hosted entry point', async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 360, height: 780 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
  });
  try {
    const page = await context.newPage();
    const button = (name: string) =>
      page.getByRole('button', { name, exact: true });
    await page.goto('/');
    await button('Plan').tap();
    await page.getByRole('button', { name: /Neu/ }).tap();
    await page.getByRole('dialog').getByRole('textbox').fill('Touch Wuling');
    await button('Erstellen').tap();
    await page.getByTestId('region-select').selectOption({ label: 'Wuling' });
    const canvas = page.getByTestId('planner-canvas');
    await expect(canvas).toBeVisible();
    // Hosted builds have no test hook. Wuling's main board is 100 × 100 with its margin.
    async function tap(x: number, y: number) {
      const box = (await canvas.boundingBox())!;
      const size = (Math.min(box.width, box.height) - 2) / 100;
      await page.touchscreen.tap(
        box.x + box.width / 2 + (x - 49.5) * size,
        box.y + box.height / 2 + (y - 49.5) * size,
      );
    }
    async function tool(category: string, id: string) {
      await button('Werkzeuge').tap();
      await page.getByTestId('category-' + category).tap();
      await page.getByTestId('tool-' + id).tap();
    }
    for (const x of [25, 35]) {
      await tool('basicProduction', 'furnance_1_liquid');
      await tap(x, 30);
      await button('Platzieren').tap();
    }
    await tap(35, 30);
    await button('Rezeptdetails').tap();
    await button('Rezept übernehmen').tap();
    const recipe = page.getByRole('combobox', { name: 'Rezept', exact: true });
    await expect(recipe).not.toHaveValue('');
    const saved = await recipe.inputValue();
    await button('Schließen').tap();
    await tool('pipeLogistics', 'pipe_straight_1x1');
    await tap(26, 30);
    await tap(34, 30);
    await button('Route abschliessen').tap();
    await expect(page.getByTestId('status-logistics')).toContainText('7');
    await expect(page.getByTestId('plan-save-status')).toHaveText(
      'Gespeichert',
    );
    await page.reload();
    await button('Plan').tap();
    await button('Touch Wuling').tap();
    await expect(page.getByTestId('active-plan')).toHaveText('Touch Wuling');
    await page.getByTestId('region-select').selectOption({ label: 'Wuling' });
    await expect(canvas).toBeVisible();
    await tap(35, 30);
    await expect(recipe).toHaveValue(saved);
    await expect(
      page
        .getByTestId('inspector')
        .locator('summary')
        .filter({ hasText: 'Ports' }),
    ).toContainText('1 von 8 verbunden');
  } finally {
    await context.close();
  }
});

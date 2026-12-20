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

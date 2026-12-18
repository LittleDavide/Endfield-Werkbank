import { expect, test } from '@playwright/test';
import { cellToScreen, fitCamera } from '../apps/web/render/camera';

test('labels an outdated calculator result, blocks adoption and keeps goals for rechecking', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('region-select').selectOption({ label: 'Wuling' });
  await expect(page.getByTestId('planner-canvas')).toBeVisible();

  await page.getByRole('button', { name: 'Depot', exact: true }).click();
  const depot = page.getByRole('dialog', { name: 'Depot' });
  await depot.getByLabel('Item hinzufügen').selectOption('item_iron_ore');
  await depot.getByRole('button', { name: 'Hinzufügen' }).click();
  await depot.locator('input[name^="inflow"]').fill('30');
  await depot.getByRole('button', { name: 'Speichern' }).click();

  const calculator = page.getByRole('button', { name: 'Fabrikrechner' });
  const dialog = page.getByRole('dialog', { name: /Fabrikrechner/ });
  const calculate = dialog.getByRole('button', { name: 'Berechnen' });
  const result = dialog.getByTestId('goal-result');
  const adopt = dialog.getByRole('button', {
    name: 'Als Planvariante übernehmen',
  });
  await calculator.click();
  await dialog
    .getByRole('combobox', { name: 'Item' })
    .selectOption('item_iron_nugget');
  await dialog.getByLabel('Mindestmenge').fill('30');
  await dialog.getByRole('button', { name: 'Ziel hinzufügen' }).click();
  await calculate.click();
  await expect(result).toBeVisible({ timeout: 15000 });
  await expect(adopt).toBeEnabled();
  await dialog.getByRole('button', { name: 'Schließen' }).click();

  await page.getByRole('tab', { name: 'Verarbeitung' }).click();
  await page.getByTestId('tool-furnance_1').click();
  const host = page.getByLabel('Rastersteuerung');
  const camera = fitCamera((await host.boundingBox())!, {
    width: 100,
    height: 100,
  });
  await host.click({ position: cellToScreen(camera, { x: 35, y: 34 }) });
  await calculator.click();
  await expect(adopt).toBeDisabled();
  await expect(dialog.getByRole('alert')).toContainText(
    'Berechne den Vorschlag erneut',
  );
  await expect(calculate).toBeEnabled();

  await calculate.click();
  await expect(result).toBeVisible({ timeout: 15000 });
  await expect(adopt).toBeEnabled();
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await adopt.click();
  await expect(
    dialog.getByRole('button', { name: 'Übernahme rückgängig' }),
  ).toBeVisible();
});

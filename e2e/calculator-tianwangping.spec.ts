import { expect, test } from '@playwright/test';

test('proposes a supplied Tianwangping tea line alongside Hetonite parts', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('region-select').selectOption({ label: 'Wuling' });
  const picker = page.getByTestId('site-select');
  for (const [id, name] of [
    ['stm_hongs_3', 'Xiranfluss-Wolkensäer-Station'],
    ['wuling_heart_repair_station', 'Kardiologische Sanierungsstation'],
    ['wuling_tianwangping_aid', 'Baustelle auf den Himmelskönigebenen'],
  ] as const) {
    await expect(picker.locator(`option[value="${id}"]`)).toHaveText(name);
  }
  await picker.selectOption('wuling_tianwangping_aid');
  await page.getByRole('button', { name: 'Depot', exact: true }).click();
  const depot = page.getByRole('dialog', { name: 'Depot' });
  for (const [itemId, rate] of [
    ['item_copper_cmpt', '20'],
    ['item_copper_bottle_filled_liquid_plant_grass_1', '10'],
    ['item_copper_enr', '15'],
  ] as const) {
    await depot.getByLabel('Item hinzufügen').selectOption(itemId);
    await depot.getByRole('button', { name: 'Hinzufügen' }).click();
    await depot.locator(`input[name="inflow:${itemId}"]`).fill(rate);
  }
  await depot.getByRole('button', { name: 'Speichern' }).click();

  await page.getByRole('button', { name: 'Fabrikrechner' }).click();
  const calculator = page.getByRole('dialog', { name: /Fabrikrechner/ });
  for (const [itemId, amount, priority] of [
    ['item_bottled_food_5', '1', '1'],
    ['item_copper_enr_cmpt', '1,5', '2'],
  ] as const) {
    await calculator
      .getByRole('combobox', { name: 'Item' })
      .selectOption(itemId);
    await calculator.getByLabel('Mindestmenge').fill(amount);
    await calculator.getByLabel('Priorität').fill(priority);
    await calculator.getByRole('button', { name: 'Ziel hinzufügen' }).click();
  }
  await calculator.getByRole('button', { name: 'Berechnen' }).click();
  const results = calculator.getByTestId('goal-result');
  for (const [name, rate] of [
    ['Jincao Tea', '2'],
    ['Hetonite Part', '3'],
  ] as const) {
    const row = results.getByRole('row').filter({ hasText: name });
    await expect(row.getByRole('cell').first()).toContainText(
      `Erreicht${rate} /min`,
      { timeout: 15000 },
    );
  }
  await expect(
    calculator.getByRole('button', { name: 'Als Planvariante übernehmen' }),
  ).toBeEnabled();
});

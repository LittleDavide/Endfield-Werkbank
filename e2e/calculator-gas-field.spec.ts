import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import {
  gasPlan,
  pyrroliteRequest,
} from '../packages/engine/sim/calculatorGas.fixture';

async function exportSource(page: Page) {
  await page.getByRole('button', { name: 'Plan', exact: true }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'JSON exportieren' }).click();
  return readFile((await (await download).path())!, 'utf8');
}

async function loadGasPlan(page: Page, hasSupply: boolean) {
  await page.goto('/');
  await expect(
    page.getByRole('button', { name: 'Plan', exact: true }),
  ).toBeEnabled();
  const source = gasPlan(hasSupply ? 'absent' : 'absent-dry');
  await page.locator('input[type=file]').setInputFiles({
    name: 'Wuling-Gasfeld.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(source)),
  });
  await expect(page.getByTestId('active-plan')).toHaveText('Wuling-Gasfeld');
  await page.getByTestId('region-select').selectOption('wuling');
  await page.getByTestId('site-select').selectOption('wuling_protocol_core');
}

async function openCalculator(page: Page) {
  await page
    .getByRole('button', { name: 'Fabrikrechner', exact: true })
    .click();
  const dialog = page.getByRole('dialog', { name: /Fabrikrechner/ });
  await dialog
    .getByRole('combobox', { name: 'Item', exact: true })
    .selectOption('item_gas_copper_enr2');
  await dialog.getByLabel('Mindestmenge /min').fill('30');
  await dialog.getByRole('button', { name: 'Ziel hinzufügen' }).click();
  await dialog
    .getByRole('button', { name: 'Berechnen', exact: true })
    .press('Enter');
  return dialog;
}

test('builds a Wuling acid field in the browser and version 1 JSON CLI', async ({
  page,
}) => {
  await loadGasPlan(page, true);
  const exportedSource = await exportSource(page);
  const dialog = await openCalculator(page);
  const row = dialog.getByTestId('goal-result').getByRole('row').nth(1);
  await expect(row.getByRole('rowheader')).toContainText('Pyrrolit-Gas');
  await expect(row.getByRole('cell').first()).toContainText('Erreicht30 /min');
  await dialog
    .getByText('Gasversorgung je Verbraucher', { exact: true })
    .click();
  const supply = dialog
    .getByRole('listitem')
    .filter({ hasText: /Gasverteilungseinheit.*Acridgen/ });
  await expect(supply).toContainText('Mindestbedarf 6 /min');
  await expect(supply).toContainText('gemessen 6 /min');
  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Vorschlag als JSON' }).click();
  const proposal = JSON.parse(
    await readFile((await (await download).path())!, 'utf8'),
  );
  const cli = spawnSync('bun', ['scripts/factory-proposal.ts'], {
    encoding: 'utf8',
    input: JSON.stringify({
      version: 1,
      plan: JSON.parse(exportedSource),
      request: {
        ...pyrroliteRequest,
        goals: pyrroliteRequest.goals.map((goal) => ({
          ...goal,
          recipeId: undefined,
        })),
      },
    }),
  });
  expect(cli.status, cli.stderr || cli.error?.message).toBe(0);
  const result = JSON.parse(cli.stdout);
  expect(result.version).toBe(1);
  expect(result.proposal.goals[0]).toMatchObject({
    actual: 30,
    withoutStartStock: 30,
  });
  expect(proposal).toEqual(result.proposal.plan);
  await dialog.getByRole('button', { name: 'Schließen' }).click();
  expect(await exportSource(page)).toEqual(exportedSource);
  await expect(page.getByTestId('active-plan')).toHaveText('Wuling-Gasfeld');
});

test('explains missing acidic gas inflow in German and English', async ({
  page,
}) => {
  await loadGasPlan(page, false);
  const dialog = await openCalculator(page);
  const row = page.getByTestId('goal-result').getByRole('row').nth(1);
  await expect(row).toContainText(
    'fehlt ausreichender Depotzufluss an saurem Gas',
  );
  await expect(row.getByRole('cell').first()).toContainText('Begrenzt0 /min');
  await dialog.getByRole('button', { name: 'Schließen' }).click();
  await page.setViewportSize({ width: 960, height: 720 });
  await page.getByTestId('language-select').selectOption('en');
  await page.getByRole('button', { name: 'Factory calculator' }).press('Enter');
  await expect(row).toContainText(
    'needs more acidic gas inflow from the depot',
  );
  await expect(row.getByRole('cell').first()).toContainText('Limited0 /min');
});

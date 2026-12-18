import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import type { Plan } from '../packages/engine/data/plan';
import { cellToScreen, fitCamera } from '../apps/web/render/camera';

const siteId = 'wuling_protocol_core';
const board = { width: 100, height: 100 };

const wide = { width: 1280, height: 800 };
const narrow = { width: 960, height: 720 };
const planMenu = (page: Page) =>
  page.getByRole('button', { name: 'Plan', exact: true });
const saveStatus = (page: Page) => page.getByTestId('plan-save-status');

async function openPlan(page: Page) {
  await page.goto('/');
  await expect(saveStatus(page)).toHaveText('Gespeichert');
  await page.getByTestId('region-select').selectOption({ label: 'Wuling' });
  await expect(page.getByTestId('planner-canvas')).toBeVisible();
}

async function placeRefinery(page: Page, x: number) {
  await page.getByRole('tab', { name: 'Verarbeitung' }).click();
  await page.getByTestId('tool-furnance_1').click();
  const host = page.getByLabel('Rastersteuerung');
  const bounds = (await host.boundingBox())!;
  const camera = fitCamera(bounds, board);
  await host.click({ position: cellToScreen(camera, { x, y: 33 }) });
}

async function exportRefineries(page: Page) {
  await planMenu(page).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'JSON exportieren' }).click();
  const path = await (await download).path();
  const plan: Plan = JSON.parse(await readFile(path!, 'utf8'));
  return plan.regions
    .find(({ id }) => id === 'wuling')!
    .sites.find(({ id }) => id === siteId)!
    .entities.filter(({ typeId }) => typeId === 'furnance_1')
    .map(({ x }) => x);
}

test('two tabs cannot overwrite a saved plan and the losing draft remains exportable', async ({
  page: first,
  context,
}) => {
  const second = await context.newPage();
  await first.setViewportSize(wide);
  await second.setViewportSize(narrow);
  await openPlan(first);
  await openPlan(second);

  await placeRefinery(first, 32);
  const original = await exportRefineries(first);
  expect(original).toHaveLength(1);
  await expect(saveStatus(first)).toHaveText('Gespeichert');
  await placeRefinery(second, 39);
  await expect(saveStatus(second)).toHaveText(
    /^(Gespeichert|Speicherkonflikt)$/,
  );
  const warnings = await second.getByRole('alert').allTextContents();
  const draft = await exportRefineries(second);
  expect(draft).toHaveLength(1);
  expect(draft).not.toEqual(original);

  await first.reload();
  await expect(saveStatus(first)).toHaveText('Gespeichert');
  expect(await exportRefineries(first)).toEqual(original);
  await expect(saveStatus(second)).toHaveText('Speicherkonflikt');
  expect(warnings.join(' ')).toContain('anderen Tab');
});

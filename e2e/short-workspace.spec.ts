import { expect, test } from '@playwright/test';
import { cellToScreen, fitCamera } from '../apps/web/render/camera';

test('keeps the raster usable with the tools open in a short, narrow viewport', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 560 });
  await page.goto('/');
  await page.getByTestId('region-select').selectOption({ label: 'Wuling' });
  const canvas = page.getByTestId('planner-canvas');
  await expect(canvas).toBeVisible();
  expect((await canvas.boundingBox())?.height).toBeGreaterThanOrEqual(240);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
  await page.getByRole('tab', { name: 'Verarbeitung' }).click();
  await page.getByTestId('tool-furnance_1').click();
  await expect(page.getByTestId('tool-furnance_1')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await canvas.scrollIntoViewIfNeeded();
  await expect(canvas).toBeInViewport({ ratio: 0.95 });
  const host = page.getByLabel('Rastersteuerung');
  const camera = fitCamera((await host.boundingBox())!, {
    width: 100,
    height: 100,
  });
  await host.click({ position: cellToScreen(camera, { x: 38, y: 34 }) });
  await expect(page.getByTestId('status-buildings')).toHaveText('Gebäude 1');

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(canvas).toBeInViewport({ ratio: 0.95 });
  expect((await canvas.boundingBox())?.height).toBeGreaterThanOrEqual(240);
});

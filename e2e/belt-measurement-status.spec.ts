import { expect, test } from '@playwright/test';
import { cellToScreen, fitCamera } from '../apps/web/render/camera';

test('the belt measurement distinguishes idle, running, paused, measured and reset', async ({
  page,
}) => {
  await page.setViewportSize({ width: 960, height: 720 });
  await page.goto('/');
  await page.getByTestId('region-select').selectOption({ label: 'Wuling' });
  await expect(page.getByTestId('planner-canvas')).toBeVisible();
  await page.getByTestId('tool-belt_straight_1x1').click();
  const host = (await page.getByLabel('Rastersteuerung').boundingBox())!;
  const camera = fitCamera(host, { width: 100, height: 100 });
  const point = (x: number) => {
    const offset = cellToScreen(camera, { x, y: 30 });
    return { x: host.x + offset.x, y: host.y + offset.y };
  };
  const origin = point(30);
  const end = point(36);
  const middle = point(33);
  await page.mouse.move(origin.x, origin.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y);
  await page.mouse.up();
  await page.keyboard.press('Escape');
  await page.mouse.click(middle.x, middle.y);

  const summary = page.getByTestId('transport-section-summary');
  const clock = page.getByTestId('sim-time');
  await expect(clock).toHaveText('00:00:00');
  await expect(summary).toContainText('Simuliert: Nicht gestartet');

  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(summary).toContainText('Simuliert: Messung läuft');
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(summary).toContainText('Simuliert: Messung pausiert');

  await page.getByRole('button', { name: 'Vorspulen', exact: true }).click();
  const choose = page.getByRole('dialog', { name: 'Vorspulen' });
  await choose.getByLabel('Zeitraum').selectOption('10min');
  await choose.getByRole('button', { name: 'Vorspulen' }).click();
  await page
    .getByRole('dialog', { name: 'Bericht' })
    .getByRole('button', { name: 'Schließen' })
    .click();
  await expect(summary).toContainText('Simuliert: 0 Einheiten/min');

  await page.getByRole('button', { name: 'Zurücksetzen', exact: true }).click();
  await expect(clock).toHaveText('00:00:00');
  await expect(summary).toContainText('Simuliert: Nicht gestartet');
});

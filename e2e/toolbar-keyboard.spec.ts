import { expect, test } from '@playwright/test';

test('Space activates the focused simulation button with the pointer over the board', async ({
  page,
}) => {
  await page.setViewportSize({ width: 960, height: 720 });
  await page.goto('/');
  await page.getByTestId('region-select').selectOption({ label: 'Wuling' });
  const canvas = page.getByTestId('planner-canvas');
  await expect(canvas).toBeVisible();
  await canvas.hover();
  const start = page.getByRole('button', { name: 'Start', exact: true });
  await start.focus();
  await expect(start).toBeFocused();
  await page.keyboard.press('Space');
  const pause = page.getByRole('button', { name: 'Pause', exact: true });
  await expect(pause).toBeFocused();
  await page.keyboard.press('Space');
  await expect(start).toBeFocused();
});

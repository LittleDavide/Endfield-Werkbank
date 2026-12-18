import { expect, test } from '@playwright/test';
import { cellToScreen, fitCamera } from '../apps/web/render/camera';
import type { StoredPlan } from '../apps/web/storage/planStore';

test('warns about reloading immediately after a placement or undo, but not after saving', async ({
  page,
}) => {
  await page.clock.install();
  const dialogs: string[] = [];
  page.on('dialog', async (dialog) => {
    dialogs.push(dialog.type());
    await dialog.dismiss();
  });
  await page.goto('/');
  async function expectStatus(text: string) {
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            document.querySelector('[data-testid="plan-save-status"]')
              ?.textContent,
        ),
      )
      .toBe(text);
  }
  const persistedRefineries = () =>
    page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open('endfield-factory-planner');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      try {
        return await new Promise<number>((resolve, reject) => {
          const request = db.transaction('plans').objectStore('plans').getAll();
          request.onsuccess = () => {
            const records = request.result as (StoredPlan | string)[];
            resolve(
              records
                .flatMap((record) =>
                  typeof record === 'string' ? [] : record.plan.regions,
                )
                .flatMap(({ sites }) => sites)
                .flatMap(({ entities }) => entities)
                .filter(({ typeId }) => typeId === 'furnance_1').length,
            );
          };
          request.onerror = () => reject(request.error);
        });
      } finally {
        db.close();
      }
    });
  await expectStatus('Gespeichert');
  await expect(page.getByTestId('planner-canvas')).toBeVisible();
  await page.getByRole('tab', { name: 'Verarbeitung' }).click();
  await page.getByTestId('tool-furnance_1').click();
  const host = (await page.getByLabel('Rastersteuerung').boundingBox())!;
  const camera = fitCamera(host, { width: 80, height: 80 });
  const point = cellToScreen(camera, { x: 22, y: 23 });
  await page.clock.pauseAt(
    await page.evaluate(() => new Date(Date.now() + 500)),
  );

  async function tryReload() {
    const before = dialogs.length;
    await page.reload({ timeout: 2000 }).catch((error: unknown) => {
      if (dialogs.length === before) throw error;
    });
  }

  await page.mouse.click(host.x + point.x, host.y + point.y);
  await tryReload();
  expect(dialogs).toEqual(['beforeunload']);
  await expectStatus('Speichert …');
  await page.clock.runFor(500);
  await expectStatus('Gespeichert');
  expect(await persistedRefineries()).toBe(1);

  await page.keyboard.press('Control+z');
  await tryReload();
  expect(dialogs).toEqual(['beforeunload', 'beforeunload']);
  await expectStatus('Speichert …');
  await page.clock.runFor(500);
  await expectStatus('Gespeichert');

  await page.clock.resume();
  await page.reload();
  expect(dialogs).toEqual(['beforeunload', 'beforeunload']);
  await expectStatus('Gespeichert');
  expect(await persistedRefineries()).toBe(0);
});

import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import type { Plan } from '../packages/engine/data/plan';

test('labels equal-named variants distinctly before opening, exporting or deleting', async ({
  page,
}) => {
  await page.goto('/');
  const menu = page.getByRole('button', { name: 'Plan', exact: true });
  const saved = page.getByRole('group', { name: 'Gespeicherte Pläne' });
  const active = page.getByTestId('active-plan');
  const name = 'QA Variante';
  async function duplicate() {
    await menu.click();
    await page
      .getByRole('button', { name: 'Als Variante duplizieren' })
      .click();
    await page.getByRole('textbox', { name: 'Planname' }).fill(name);
    await page
      .getByRole('button', { name: 'Duplizieren', exact: true })
      .click();
    await expect(active).toContainText(name);
  }
  async function addTransfer(rate: string) {
    await page.getByRole('button', { name: 'Transfers', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Transfers' });
    await dialog.getByRole('button', { name: 'Hinzufügen' }).click();
    await dialog.getByLabel('Von').selectOption({ label: 'Tal IV' });
    await dialog.getByLabel('Nach').selectOption({ label: 'Wuling' });
    await dialog
      .getByRole('combobox', { name: 'Item', exact: true })
      .selectOption('item_iron_ore');
    await dialog.getByLabel('Menge pro Minute').fill(rate);
    await dialog.getByRole('button', { name: 'Speichern' }).click();
    await dialog.getByRole('button', { name: 'Schließen' }).click();
  }
  async function exportRate(label: string) {
    await menu.click();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'JSON exportieren' }).click();
    const downloaded = await download;
    expect(downloaded.suggestedFilename()).toBe(
      label.replace(/[^\p{L}\p{N} _.-]/gu, '-') + '.json',
    );
    const plan: Plan = JSON.parse(
      await readFile((await downloaded.path())!, 'utf8'),
    );
    return plan.transfers[0]?.perMinute;
  }

  await expect(active).toHaveText('Mein Plan');
  await duplicate();
  await addTransfer('7');
  await menu.click();
  await saved.getByRole('button', { name: 'Mein Plan', exact: true }).click();
  await expect(active).toHaveText('Mein Plan');
  await duplicate();
  await addTransfer('8');

  await menu.click();
  const variants = saved.getByRole('button', { name: /QA Variante/ });
  await expect(variants).toHaveCount(2);
  const labels = await variants.allTextContents();
  expect(new Set(labels).size).toBe(2);
  const currentLabel = await saved.locator('[aria-current=true]').textContent();
  const otherLabel = labels.find((label) => label !== currentLabel)!;
  await saved.getByRole('button', { name: otherLabel, exact: true }).click();
  await expect(active).toHaveText(otherLabel);
  expect(await exportRate(otherLabel)).toBe(7);

  await page.reload();
  await expect(active).toHaveText(otherLabel);
  await menu.click();
  await saved.getByRole('button', { name: currentLabel!, exact: true }).click();
  await expect(active).toHaveText(currentLabel!);
  expect(await exportRate(currentLabel!)).toBe(8);

  await menu.click();
  await page.getByRole('button', { name: 'Löschen', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Plan löschen' });
  await expect(dialog).toContainText(currentLabel!);
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();
});

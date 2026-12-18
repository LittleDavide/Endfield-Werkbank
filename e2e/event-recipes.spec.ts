import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { fromPackSites } from '../packages/engine/data/fromPack';
import {
  createPlan,
  updatePlanDepot,
  updatePlanSite,
} from '../packages/engine/data/plan';

const recipeId =
  'r_component_activity_xiranite_cmpt_from_xiranite_powder_basic';
const first = 'activity:activity-limited-formula-1';
const second = 'activity:activity-limited-formula-2';

test('persists event groups, pauses assigned recipes and applies them to the calculator', async ({
  page,
}) => {
  test.setTimeout(60_000);
  const pack = JSON.parse(
    await readFile(
      new URL('../data/packs/wuling.json', import.meta.url),
      'utf8',
    ),
  );
  const [main, ...sites] = fromPackSites(pack);
  const layout = [
    ...main.fixedEntities,
    {
      id: 'event-machine',
      typeId: 'cmpt_mc_1',
      x: 30,
      y: 30,
      rotation: 0 as const,
      config: { recipeId, prefillInputsOnStart: true },
    },
    {
      id: 'pylon',
      typeId: 'power_diffuser_1',
      x: 32,
      y: 34,
      rotation: 0 as const,
    },
  ];
  const plan = updatePlanDepot(
    updatePlanSite(createPlan(main, sites), main, layout),
    'wuling',
    {
      initialStock: {},
      inflowPerMinute: { item_xiranite_powder: 60 },
      cap: 100_000,
    },
  );

  await page.goto('/');
  const menu = page.getByRole('button', { name: 'Plan', exact: true });
  await expect(menu).toBeEnabled();
  const importFile = async (name: string, buffer: Buffer) => {
    await page.locator('input[type=file]').setInputFiles({
      name: name + '.json',
      mimeType: 'application/json',
      buffer,
    });
    await expect(page.getByTestId('active-plan')).toHaveText(name);
    await expect(page.getByTestId('site-select')).toHaveValue(main.site.id);
    await page.waitForFunction(() =>
      window.__planner
        ?.getState()
        .layout.entities.some(({ id }) => id === 'event-machine'),
    );
  };
  const selectMachine = async () => {
    const { x, y } = await page.evaluate(() =>
      window.__planner!.cellToScreen(31, 31),
    );
    await page.mouse.click(x, y);
  };
  const cycles = () =>
    page.evaluate(() => {
      window.__planner!.simAdvance(3000);
      return window.__planner!.simSnapshot().machines['event-machine']
        ?.completedCycles;
    });

  await importFile('Event-Altplan', Buffer.from(JSON.stringify(plan)));
  await selectMachine();
  await expect(
    page.getByRole('combobox', { name: 'Rezept', exact: true }),
  ).toHaveValue(recipeId);
  expect(await cycles()).toBe(1);

  await menu.click();
  await page.getByRole('checkbox', { name: 'Rezeptgruppe 1' }).uncheck();
  await page.keyboard.press('Escape');
  await expect(
    page.getByText(/Dieses Event-Rezept ist im Plan gespeichert/),
  ).toBeVisible();
  expect(await cycles()).toBe(0);
  await expect(page.getByTestId('plan-save-status')).toHaveText('Gespeichert');
  await page.reload();
  await menu.click();
  await expect(
    page.getByRole('checkbox', { name: 'Rezeptgruppe 1' }),
  ).not.toBeChecked();
  await expect(
    page.getByRole('checkbox', { name: 'Rezeptgruppe 2' }),
  ).toBeChecked();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'JSON exportieren' }).click();
  const file = await readFile((await (await download).path())!);
  expect(JSON.parse(file.toString()).eventTags).toEqual([second]);
  await importFile('Event-Rundlauf', file);
  await selectMachine();
  await expect(
    page.getByText(/Dieses Event-Rezept ist im Plan gespeichert/),
  ).toBeVisible();

  await page
    .getByRole('button', { name: 'Fabrikrechner', exact: true })
    .click();
  const calc = page.getByRole('dialog', { name: /Fabrikrechner/ });
  await calc.getByLabel('Zielart').selectOption('event');
  await calc
    .getByRole('combobox', { name: 'Item', exact: true })
    .selectOption('item_activity_xiranite_cmpt');
  await calc.getByLabel('Mindestmenge /min').fill('30');
  await calc.getByRole('button', { name: 'Ziel hinzufügen' }).click();
  await calc.getByRole('button', { name: 'Berechnen', exact: true }).click();
  await expect(
    calc
      .getByTestId('goal-result')
      .getByRole('row')
      .nth(1)
      .getByRole('cell')
      .first(),
  ).toContainText('Begrenzt0 /min');
  await calc.getByRole('button', { name: 'Schließen', exact: true }).click();

  await page.setViewportSize({ width: 960, height: 720 });
  await page.getByTestId('language-select').selectOption('en');
  await menu.press('Enter');
  await page.getByRole('checkbox', { name: 'Recipe group 2' }).press('Space');
  await page.getByRole('checkbox', { name: 'Recipe group 1' }).press('Space');
  await page.keyboard.press('Escape');
  await selectMachine();
  await expect(
    page.getByRole('combobox', { name: 'Recipe', exact: true }),
  ).toHaveValue(recipeId);
  expect(await cycles()).toBe(1);

  await page
    .getByRole('button', { name: 'Factory calculator', exact: true })
    .click();
  const englishCalc = page.getByRole('dialog', { name: /Factory calculator/ });
  await englishCalc
    .getByRole('button', { name: 'Calculate', exact: true })
    .click();
  await expect(
    englishCalc
      .getByTestId('goal-result')
      .getByRole('row')
      .nth(1)
      .getByRole('cell')
      .first(),
  ).toContainText('Met30 /min', { timeout: 15000 });
  await englishCalc.getByRole('button', { name: 'Close', exact: true }).click();

  await menu.click();
  const next = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export JSON' }).click();
  const exported = JSON.parse(
    await readFile((await (await next).path())!, 'utf8'),
  );
  expect(exported.eventTags).toEqual([first]);
  expect(
    exported.regions.find(({ id }: { id: string }) => id === 'wuling').sites[0]
      .entities,
  ).toEqual(layout);

  await menu.click();
  await page
    .getByRole('button', { name: 'Event-Altplan', exact: true })
    .click();
  await expect(page.getByTestId('active-plan')).toHaveText('Event-Altplan');
  await menu.click();
  const group1 = page.getByRole('checkbox', { name: 'Recipe group 1' });
  const group2 = page.getByRole('checkbox', { name: 'Recipe group 2' });
  await expect(group1).not.toBeChecked();
  await expect(group2).toBeChecked();
});

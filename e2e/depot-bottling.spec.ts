import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import type { Plan } from '../packages/engine/data/plan';
import type { PlacedEntity } from '../packages/engine/domain/placement';

const water = 'item_liquid_water';
const bottle = 'item_iron_bottle';
const filled = 'item_iron_bottle_filled_water';

async function exportPlan(page: Page): Promise<Plan> {
  await page.getByRole('button', { name: 'Plan', exact: true }).click();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'JSON exportieren' }).click();
  return JSON.parse(await readFile((await (await pending).path())!, 'utf8'));
}

const entity = (
  id: string,
  typeId: string,
  x: number,
  y: number,
  config?: PlacedEntity['config'],
): PlacedEntity => ({ id, typeId, x, y, rotation: 0, config });

const belt = (y: number): PlacedEntity => ({
  ...entity(`belt-${y}`, 'belt_straight_1x1', 14, y),
  lanes: [{ from: 'N', to: 'S' }],
});

test('bottles depot water in Wuling without a pump and keeps the same flow after JSON import', async ({
  page,
}) => {
  await page.goto('/');
  const menu = page.getByRole('button', { name: 'Plan', exact: true });
  await expect(menu).toBeEnabled();
  const plan = await exportPlan(page);
  const wuling = plan.regions.find(({ id }) => id === 'wuling')!;
  const main = wuling.sites.find(({ id }) => id === 'wuling_protocol_core')!;
  main.entities.push(
    entity('water-out', 'udpipe_unloader_1', 6, 30, {
      portItems: { 'E:1': water },
    }),
    entity('water-in', 'udpipe_loader_1', 5, 37),
    ...[9, 10, 11, 12].map((x): PlacedEntity => ({
      ...entity(`pipe-${x}`, 'pipe_straight_1x1', x, 31),
      lanes: [{ from: 'W', to: 'E' }],
    })),
    entity('mast', 'power_diffuser_1', 10, 33),
    entity('input-bus', 'log_hongs_bus_source', 13, 23),
    entity('empty-bottles', 'unloader_1', 13, 27, {
      portItems: { 'S:1': bottle },
    }),
    ...[28, 29].map(belt),
    entity('bottler', 'filling_pd_mc_1_liquid', 13, 30, {
      recipeId: 'r_liquid_filling_iron_bottle_water_default',
    }),
    ...[34, 35, 36, 37].map(belt),
    entity('filled-bottles', 'loader_1', 13, 38),
    entity('output-bus', 'log_hongs_bus_source', 13, 39),
  );

  const importPlan = async (name: string, contents: Plan) => {
    await page.locator('input[type=file]').setInputFiles({
      name: `${name}.json`,
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(contents)),
    });
    await expect(page.getByTestId('active-plan')).toHaveText(name);
    await expect(page.getByTestId('region-select')).toHaveValue('wuling');
    await expect(page.getByTestId('site-select')).toHaveValue(
      'wuling_protocol_core',
    );
    await expect(menu).toBeEnabled();
  };

  await importPlan('Wuling-Depotwasser', plan);
  await page.getByRole('button', { name: 'Depot', exact: true }).click();
  const depot = page.getByRole('dialog', { name: 'Depot' });
  for (const item of [water, bottle]) {
    await depot.getByLabel('Item hinzufügen').selectOption(item);
    await depot.getByRole('button', { name: 'Hinzufügen' }).click();
  }
  await depot.getByLabel('Zufluss Sauberes Wasser (/min)').fill('30');
  await depot
    .getByLabel('Startbestand Ferrium-Flasche', { exact: true })
    .fill('500');
  await depot.getByRole('button', { name: 'Speichern' }).click();

  const run = async () => {
    await page.getByRole('button', { name: 'Vorspulen', exact: true }).click();
    const chooser = page.getByRole('dialog', { name: 'Vorspulen' });
    await chooser.getByLabel('Zeitraum').selectOption('10min');
    await chooser.getByRole('button', { name: 'Vorspulen' }).click();
    const report = page.getByRole('dialog', { name: 'Bericht' });
    await expect(report).toBeVisible();
    await expect(page.getByTestId('sim-time')).toHaveText('00:10:00');
    await expect(
      report.getByText(/1× Ferrium-Flasche \+ 1 Einh\. Sauberes Wasser →/),
    ).toBeVisible();
    const waterRow = report
      .getByTestId('regional-depot')
      .getByRole('row', { name: /^Wuling Sauberes Wasser \(Einh\.\) / });
    await expect(waterRow.getByRole('cell').nth(1)).toContainText('30 /min');
    await expect(waterRow.getByRole('cell').nth(2)).toContainText('30 /min');
    await expect(
      report.getByText(
        'Wuling · Sauberes Wasser · erzeugt 0 Einh./min · verbraucht 30 Einh./min',
      ),
    ).toBeVisible();
    const snapshot = await page.evaluate(() => window.__planner!.simSnapshot());
    expect(snapshot.machines.bottler?.completedCycles).toBeGreaterThan(0);
    expect(snapshot.depot[filled]).toBeGreaterThan(0);
    await report.getByRole('button', { name: 'Schließen' }).click();
    const language = page.getByTestId('language-select');
    await language.selectOption('en');
    await page.getByRole('button', { name: 'Report', exact: true }).click();
    const english = page.getByRole('dialog', { name: 'Report' });
    await expect(
      english.getByText(/1× Ferrium Bottle \+ 1 units Clean Water →/),
    ).toBeVisible();
    await expect(
      english.getByText(
        'Wuling · Clean Water · produced 0 units/min · consumed 30 units/min',
      ),
    ).toBeVisible();
    await english.getByRole('button', { name: 'Close' }).click();
    await language.selectOption('de');
    return {
      cycles: snapshot.machines.bottler!.completedCycles,
      stored: snapshot.depot[filled],
    };
  };
  const before = await run();
  const exported = await exportPlan(page);
  const settings = exported.regions.find(({ id }) => id === 'wuling')?.depot;
  expect(settings?.inflowPerMinute[water]).toBe(30);
  expect(settings?.initialStock[water] ?? 0).toBe(0);
  await importPlan('Wuling-Depotwasser-Rundlauf', exported);
  expect(await exportPlan(page)).toEqual(exported);
  expect(await run()).toEqual(before);
});

test('returns water through a pipe margin above the Wuling grid after import', async ({
  page,
}) => {
  await page.goto('/');
  const plan = await exportPlan(page);
  plan.pipeMargin = 1;
  const wuling = plan.regions.find(({ id }) => id === 'wuling')!;
  wuling.depot = {
    initialStock: { [water]: 40 },
    inflowPerMinute: {},
    cap: 200,
  };
  const main = wuling.sites.find(({ id }) => id === 'wuling_protocol_core')!;
  main.entities.push(
    {
      ...entity('out', 'udpipe_unloader_1', 30, 0, {
        portItems: { 'E:1': water },
      }),
      rotation: 270,
    },
    { ...entity('in', 'udpipe_loader_1', 38, 0), rotation: 90 },
    ...Array.from({ length: 9 }, (_, i): PlacedEntity => ({
      ...entity('pipe-' + i, 'pipe_straight_1x1', 31 + i, -1),
      lanes: [{ from: i === 0 ? 'S' : 'W', to: i === 8 ? 'S' : 'E' }],
    })),
  );
  await page.locator('input[type=file]').setInputFiles({
    name: 'Kreislauf.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(plan)),
  });
  await expect(page.getByTestId('active-plan')).toHaveText('Kreislauf');
  await expect(page.getByTestId('planner-canvas')).toHaveAttribute(
    'aria-label',
    /Rohrrand 1/,
  );
  await page.getByRole('button', { name: 'Vorspulen', exact: true }).click();
  const chooser = page.getByRole('dialog', { name: 'Vorspulen' });
  await chooser.getByLabel('Zeitraum').selectOption('10min');
  await chooser.getByRole('button', { name: 'Vorspulen' }).click();
  const report = page.getByRole('dialog', { name: 'Bericht' });
  await expect(report).toBeVisible();
  const row = report
    .getByTestId('regional-depot')
    .getByRole('row', { name: /^Wuling Sauberes Wasser/ });
  await expect(row).toContainText('120 /min');
  const snapshot = await page.evaluate(() => window.__planner!.simSnapshot());
  expect(
    snapshot.report!.depot.find((row) => row.itemId === 'item_liquid_water')
      ?.stored.perMinute,
  ).toBe(120);
});

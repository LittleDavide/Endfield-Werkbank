import type { Plan } from '../packages/engine/data/plan';
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

async function exportPlan(page: Page, label: string) {
  await page.getByRole('button', { name: 'Plan', exact: true }).click();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: label, exact: true }).click();
  return readFile((await (await pending).path())!);
}

test('switches the workbench language without leaving the current Wuling site', async ({
  page,
}) => {
  await page.goto('/');
  const region = page.getByTestId('region-select');
  const site = page.getByTestId('site-select');
  const language = page.getByTestId('language-select');

  await expect(language).toHaveValue('de');
  await region.selectOption({ label: 'Wuling' });
  const siteIds = await site
    .locator('option')
    .evaluateAll((options) =>
      options.map((option) => (option as HTMLOptionElement).value),
    );
  expect(siteIds.length).toBeGreaterThan(1);
  const selectedSite = 'wuling_tianwangping_aid';
  await site.selectOption(selectedSite);
  await expect(site.locator('option:checked')).toHaveText(
    'Baustelle auf den Himmelskönigebenen',
  );

  await language.selectOption('en');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(
    page.getByRole('main', { name: 'Planning canvas' }),
  ).toBeVisible();
  await expect(region).toHaveValue('wuling');
  await expect(site).toHaveValue(selectedSite);
  await expect(site.locator('option:checked')).toHaveText(
    'Sky King Flats Construction Site',
  );
  await expect
    .poll(() =>
      site
        .locator('option')
        .evaluateAll((options) =>
          options.map((option) => (option as HTMLOptionElement).value),
        ),
    )
    .toEqual(siteIds);

  await page.getByRole('button', { name: 'Modules', exact: true }).click();
  const overview = page.getByRole('dialog', { name: 'Module overview' });
  await expect(
    overview.getByRole('heading', { name: 'Character Builds', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: /Open planner/ }).click();
  await expect(site).toHaveValue(selectedSite);

  await page.reload();
  await expect(language).toHaveValue('en');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await language.selectOption('de');
  await expect(page.getByRole('main', { name: 'Zeichenfläche' })).toBeVisible();
});

test('uses English for shortcut help and simulation controls', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('language-select').selectOption('en');
  await page.getByRole('button', { name: 'Keyboard shortcuts' }).click();
  const help = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(help.getByText('Pan the view')).toBeVisible();
  await help.getByRole('button', { name: 'Close' }).click();
  const simulation = page.getByRole('group', { name: 'Simulation' });
  await expect(simulation.getByRole('button', { name: 'Reset' })).toBeVisible();
  await simulation.getByRole('button', { name: 'Fast-forward' }).click();
  const dialog = page.getByRole('dialog', { name: 'Fast-forward' });
  await dialog.getByLabel('Time period').selectOption('custom');
  await expect(dialog.getByLabel('Hours')).toBeVisible();
});

test('translates the palette and plan dialog without changing selection', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('language-select').selectOption('en');
  const region = page.getByTestId('region-select');
  await region.selectOption({ label: 'Wuling' });
  const palette = page.getByRole('region', { name: 'Tools' });
  await expect(palette.getByRole('heading', { name: 'Tools' })).toBeVisible();
  await palette.getByRole('tab', { name: 'Basic production' }).click();
  await expect(
    palette.getByText('Basic production', { exact: true }),
  ).toBeVisible();
  await page.getByTestId('language-select').selectOption('de');
  await expect(page.getByRole('region', { name: 'Werkzeuge' })).toBeVisible();
  await expect(page.getByTestId('category-basicProduction')).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await page.getByTestId('language-select').selectOption('en');
  await expect(palette).toBeVisible();
  await page.getByRole('button', { name: 'Plan', exact: true }).click();
  const actions = page.getByRole('group', { name: 'Plan actions' });
  await expect(
    actions.getByRole('button', { name: 'Import JSON' }),
  ).toBeVisible();
  await actions.getByRole('button', { name: 'New', exact: true }).click();
  const create = page.getByRole('dialog', { name: 'New plan' });
  await expect(create.getByLabel('Plan name')).toHaveValue('New plan');
  await create.getByRole('button', { name: 'Cancel' }).click();
  await expect(region).toHaveValue('wuling');
});

test('switches a placed Wuling refinery mode in the palette and inspector', async ({
  page,
}) => {
  await page.goto('/');
  await page.waitForFunction(() => Boolean(window.__planner));
  const previous = await page.evaluateHandle(() => window.__planner);
  await page.getByTestId('region-select').selectOption('wuling');
  await page.waitForFunction(
    (old) => Boolean(window.__planner && window.__planner !== old),
    previous,
  );
  await previous.dispose();
  await page.getByTestId('category-basicProduction').click();

  const typeId = 'furnance_1_liquid';
  const tool = page.getByTestId(`tool-${typeId}`);
  const inspector = page.getByTestId('inspector');
  const german = 'Veredelungseinheit (Flüssigkeit)';
  await expect(tool).toHaveAccessibleName(german);
  await tool.click();
  await page.keyboard.press('r');
  const cell = await page.evaluate(() =>
    window.__planner!.cellToScreen(30, 30),
  );
  await page.mouse.click(cell.x, cell.y);
  await page.keyboard.press('Escape');
  await page.mouse.click(cell.x, cell.y);
  await expect(inspector.getByRole('heading', { name: german })).toBeVisible();
  const selectedMachine = () =>
    page.evaluate(() => {
      const { layout, selectedIds } = window.__planner!.getState();
      return layout.entities.find(({ id }) => id === selectedIds[0]);
    });
  const machine = await selectedMachine();
  expect(machine).toMatchObject({ typeId, rotation: 90 });
  const before = await exportPlan(page, 'JSON exportieren');
  await page.setViewportSize({ width: 960, height: 720 });
  await page.getByTestId('language-select').selectOption('en');
  const english = 'Refining Unit (Liquid)';
  await expect(tool).toHaveAccessibleName(english);
  await expect(inspector.getByRole('heading', { name: english })).toBeVisible();
  expect(await selectedMachine()).toEqual(machine);
  expect(await exportPlan(page, 'Export JSON')).toEqual(before);
});

test('localizes Wuling crop plots and the rebuilding supply port', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('region-select').selectOption('wuling');
  await page.getByTestId('site-select').selectOption('wuling_yuanyuan_zhuang');
  const agriculture = page.getByTestId('category-agriculture');
  const warehouse = page.getByTestId('category-warehouse');
  const jincao = page.getByTestId('tool-soil_grass_1');
  const ballpea = page.getByTestId('tool-soil_corp_bean_1');
  const supply = page.getByTestId('tool-wonder_supply_port_1');

  await agriculture.click();
  await expect(jincao).toHaveAccessibleName('Jincao-Beet');
  await expect(ballpea).toHaveAccessibleName('Ballerbse-Beet');
  await warehouse.press('Enter');
  await expect(supply).toHaveAccessibleName('Wiederaufbau-Versorgungsluke');

  await page.setViewportSize({ width: 960, height: 720 });
  await page.getByTestId('language-select').selectOption('en');
  await expect(supply).toHaveAccessibleName('Rebuilding Supply Port');
  await agriculture.press('Enter');
  await expect(jincao).toHaveAccessibleName('Jincao Plot');
  await expect(ballpea).toHaveAccessibleName('Ballpea Plot');
});

test('shows the depot and transfer form in English without changing rates', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('language-select').selectOption('en');
  const region = page.getByTestId('region-select');
  await expect(region.locator('option[value="tal-iv"]')).toHaveText(
    'Valley IV',
  );
  const item = 'item_iron_ore';
  await page.getByRole('button', { name: 'Depot', exact: true }).click();
  const depot = page.getByRole('dialog', { name: 'Depot' });
  await expect(depot.getByLabel('Depot capacity per item')).toBeVisible();
  await depot.getByLabel('Add item').selectOption(item);
  await depot.getByRole('button', { name: 'Add', exact: true }).click();
  await depot.locator('input[name^="inflow"]').fill('12.5');
  await depot.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('button', { name: 'Transfers', exact: true }).click();
  const transfers = page.getByRole('dialog', { name: 'Transfers' });
  await transfers.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(
    transfers.getByLabel('From').locator('option[value="tal-iv"]'),
  ).toHaveText('Valley IV');
  const picker = transfers.getByRole('combobox', { name: 'Item', exact: true });
  await expect(picker.locator(`option[value="${item}"]`)).toHaveText(
    'Ferrium Ore',
  );
  await picker.selectOption(item);
  await transfers.getByLabel('Amount per minute').fill('12.5');
  await expect(transfers.getByText('750 per hour')).toBeVisible();
  await transfers.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(
    transfers.getByRole('rowheader', { name: 'Ferrium Ore', exact: true }),
  ).toBeVisible();
  await expect(
    transfers.getByRole('cell', { name: '12.5', exact: true }),
  ).toBeVisible();
  await transfers.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByTestId('language-select').selectOption('de');
  await page.getByRole('button', { name: 'Transfers', exact: true }).click();
  await expect(
    transfers.getByRole('rowheader', { name: 'Ferrium-Erz', exact: true }),
  ).toBeVisible();
  await expect(
    transfers.getByRole('cell', { name: '12,5', exact: true }),
  ).toBeVisible();
});

test('uses sourced material names in the depot without changing saved IDs or rates', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('region-select').selectOption('wuling');
  await page.getByRole('button', { name: 'Depot', exact: true }).click();
  const depot = page.getByRole('dialog', { name: 'Depot' });
  const dePicker = depot.getByLabel('Item hinzufügen');
  const catalog = [
    [
      'item_activity_copper_poly_cmpt',
      'Proto-Xiran-Cuprium-Teil',
      'Proto Xiran-Cuprium Part',
    ],
    [
      'item_activity_xiranite_enr_bottle',
      'Experimentelle Schwere Xiranit-Flasche',
      'Experimental Heavy Xiranite Bottle',
    ],
    ['item_corp_cabbage_1', 'Kohl', 'Cabbage'],
    ['item_corp_cabbage_2', 'Kohl [A]', 'Cabbage [A]'],
    ['item_corp_cabbage_seed_1', 'Kohl-Saat', 'Cabbage Seeds'],
    [
      'item_byproduct_potato_moss_1',
      'Pingknollenblattpulver',
      'Pingtuber Leaf Powder',
    ],
    [
      'item_gas_copper_bright_clear',
      'Klares Luzidolit-Gas',
      'Clean Lucidolite Gas',
    ],
    [
      'item_gas_copper_bright_turbid',
      'Trübes Luzidolit-Gas',
      'Turbid Lucidolite Gas',
    ],
    ['item_plant_moss_2', 'Zitrome', 'Citrome'],
    ['item_plant_moss_powder_2', 'Zitromen-Pulver', 'Citrome Powder'],
    [
      'item_plant_moss_enr_powder_2',
      'Gemahlenes Zitromen-Pulver',
      'Ground Citrome Powder',
    ],
    ['item_plant_moss_seed_2', 'Zitromen-Saat', 'Citrome Seed'],
    ['item_quartz_enr', 'Cryston-Fasern', 'Cryston Fiber'],
    ['item_quartz_enr_powder', 'Cryston-Pulver', 'Cryston Powder'],
    ['item_glass_enr_cmpt', 'Cryston-Teil', 'Cryston Part'],
    ['item_copper_cmpt', 'Cuprium-Teil', 'Cuprium Part'],
    [
      'item_crystal_enr_powder',
      'Verdichtetes Origo-Krusten-Pulver',
      'Dense Origocrust Powder',
    ],
    ['item_carbon_powder', 'Carbon-Pulver', 'Carbon Powder'],
    ['item_quartz_glass', 'Amethyst-Fasern', 'Amethyst Fiber'],
    ['item_filter_core', 'Separatorkern', 'Separator Core'],
    ['item_gas_copper_enr2', 'Pyrrolit-Gas', 'Pyrrolite Gas'],
    ['item_iron_nugget', 'Ferrium', 'Ferrium'],
    ['item_iron_ore', 'Ferrium-Erz', 'Ferrium Ore'],
    ['item_iron_powder', 'Ferrium-Pulver', 'Ferrium Powder'],
    ['item_proc_bomb_1', 'Industriesprengstoff', 'Industrial Explosive'],
    [
      'item_iron_bottle_filled_water',
      'Ferrium Bottle (Clean Water)',
      'Ferrium Bottle (Clean Water)',
    ],
    [
      'item_iron_bottle_filled_liquid_sewage',
      'Ferrium Bottle (Sewage)',
      'Ferrium Bottle (Sewage)',
    ],
    ['item_iron_bottle', 'Ferrium-Flasche', 'Ferrium Bottle'],
    ['item_iron_enr', 'Stahl', 'Steel'],
    ['item_liquid_water', 'Sauberes Wasser', 'Clean Water'],
    ['item_liquid_sewage', 'Schmutzwasser', 'Sewage'],
    ['item_copper_enr_bottle', 'Hetonit-Flasche', 'Hetonite Bottle'],
    ['item_liquid_xiranite', 'Flüssiges Xiranit', 'Liquid Xiranite'],
    ['item_gas_copper_enr', 'Hetonit-Gas', 'Hetonite Gas'],
  ] as const;
  for (const [id, de] of catalog) {
    await expect(dePicker.locator(`option[value="${id}"]`)).toHaveText(de);
  }
  await dePicker.selectOption('item_iron_ore');
  await depot.getByRole('button', { name: 'Hinzufügen', exact: true }).click();
  await depot.getByLabel('Zufluss Ferrium-Erz (/min)').fill('12,5');
  await depot.getByRole('button', { name: 'Speichern', exact: true }).click();
  const before = await exportPlan(page, 'JSON exportieren');
  await page.getByTestId('language-select').selectOption('en');
  await page.getByRole('button', { name: 'Depot', exact: true }).click();
  await expect(depot.getByLabel('Inflow Ferrium Ore (/min)')).toHaveValue(
    '12.5',
  );
  for (const [id, , en] of catalog.filter(([id]) => id !== 'item_iron_ore')) {
    await expect(
      depot.getByLabel('Add item').locator(`option[value="${id}"]`),
    ).toHaveText(en);
  }
  await expect(depot.locator('input[name="inflow:item_iron_ore"]')).toHaveValue(
    '12.5',
  );
  await depot.getByRole('button', { name: 'Close', exact: true }).click();
  expect(await exportPlan(page, 'Export JSON')).toEqual(before);
});

test('translates the selected Wuling controller and its canvas rule in place', async ({
  page,
}) => {
  await page.goto('/');
  await page.waitForFunction(() => Boolean(window.__planner));
  const previous = await page.evaluateHandle(() => window.__planner);
  await page.getByTestId('region-select').selectOption({ label: 'Wuling' });
  await page.waitForFunction(
    (old) => Boolean(window.__planner && window.__planner !== old),
    previous,
  );
  await previous.dispose();
  const grid = await page.evaluateHandle(() => window.__planner);
  await page.getByTestId('category-pipeLogistics').click();
  const controller = page.getByTestId('tool-pipe_admission');
  await expect(controller).toContainText('Rohrzulauf');
  await controller.click();
  const cell = await page.evaluate(() =>
    window.__planner!.cellToScreen(30, 30),
  );
  await page.mouse.move(cell.x, cell.y);
  await page.keyboard.press('r');
  const rule = page.getByTestId('controller-rule');
  await expect(rule.getByLabel('Rohrausgang Westen')).toBeVisible();
  await page.mouse.click(cell.x, cell.y);
  await page.keyboard.press('Escape');
  await page.mouse.click(cell.x, cell.y);
  const inspector = page.getByTestId('inspector');
  await inspector.locator('summary').filter({ hasText: 'Ports' }).click();
  const id = await page.evaluate(
    () => window.__planner!.getState().selectedIds[0],
  );
  expect(id).toBeTruthy();
  const water = 'item_liquid_water';
  const filter = inspector.getByLabel('Erlaubter Stoff');
  await filter.selectOption(water);
  await expect(filter.locator('option:checked')).toHaveText('Sauberes Wasser');
  await expect(rule).toContainText('Nur Sauberes Wasser · Ohne Limit');
  const before = await exportPlan(page, 'JSON exportieren');
  expect(before.toString()).toContain(water);

  await page.getByTestId('language-select').selectOption('en');
  await expect(controller).toContainText('Pipe Admission');
  await expect(
    inspector.getByRole('heading', { name: 'Pipe Admission' }),
  ).toBeVisible();
  await expect(rule).toContainText('Only Clean Water · No limit');
  await expect(rule.getByLabel('Pipe outlet west')).toBeVisible();
  await expect(
    inspector.getByRole('heading', { name: 'Inspector' }),
  ).toBeVisible();
  const englishFilter = inspector.getByLabel('Allowed substance');
  await expect(englishFilter).toHaveValue(water);
  await expect(englishFilter.locator('option:checked')).toHaveText(
    'Clean Water',
  );
  expect(await exportPlan(page, 'Export JSON')).toEqual(before);
  await expect(inspector.getByLabel('Rate limit (units/min)')).toBeVisible();
  expect(await page.evaluate((old) => window.__planner === old, grid)).toBe(
    true,
  );
  expect(
    await page.evaluate(() => window.__planner!.getState().selectedIds),
  ).toEqual([id]);
  await grid.dispose();
});

test('shows the same buffered ore when switching languages in the Wuling inspector', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('region-select').selectOption('wuling');
  const plan: Plan = JSON.parse(
    (await exportPlan(page, 'JSON exportieren')).toString(),
  );
  const region = plan.regions.find(({ id }) => id === 'wuling')!;
  const site = region.sites.find(({ id }) => id === 'wuling_protocol_core')!;
  site.entities.push({
    id: 'buffered-refinery',
    typeId: 'furnance_1',
    x: 30,
    y: 30,
    rotation: 0,
    config: {
      recipeId: 'r_furnace_iron_nugget_from_iron_ore_basic',
      prefillInputsOnStart: true,
    },
  });
  await page.locator('input[type=file]').setInputFiles({
    name: 'Wuling-Puffer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(plan)),
  });
  await expect(page.getByTestId('active-plan')).toHaveText('Wuling-Puffer');
  await page.waitForFunction(() =>
    window.__planner
      ?.getState()
      .layout.entities.some(({ id }) => id === 'buffered-refinery'),
  );
  const point = await page.evaluate(() => {
    window.__planner!.simAdvance(1000);
    return window.__planner!.cellToScreen(31, 31);
  });
  await page.mouse.click(point.x, point.y);
  const buffer = page.getByTestId('inspector').locator('.machine-simulation');
  const quantity = await page.evaluate(
    () =>
      window.__planner!.simSnapshot().machines['buffered-refinery']!.input
        .item_iron_ore,
  );
  expect(quantity).toBeGreaterThan(0);
  await expect(
    buffer.getByText(`Ferrium-Erz × ${quantity}`, { exact: true }),
  ).toBeVisible();
  await page.setViewportSize({ width: 960, height: 720 });
  await page.getByTestId('language-select').selectOption('en');
  await expect(
    buffer.getByText(`Ferrium Ore × ${quantity}`, { exact: true }),
  ).toBeVisible();
  await expect(page.getByTestId('sim-time')).toHaveText('00:00:01');
});

test('reopens the same Wuling simulation report in English with localized rates and identical CSV', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('region-select').selectOption({ label: 'Wuling' });
  await page.getByRole('button', { name: 'Transfers', exact: true }).click();
  const transfers = page.getByRole('dialog', { name: 'Transfers' });
  await transfers
    .getByRole('button', { name: 'Hinzufügen', exact: true })
    .click();
  await transfers.getByLabel('Von').selectOption('wuling');
  await transfers.getByLabel('Nach').selectOption({ label: 'Tal IV' });
  await transfers
    .getByRole('combobox', { name: 'Item', exact: true })
    .selectOption('item_originium_ore');
  await transfers.getByLabel('Menge pro Minute').fill('12,5');
  await transfers
    .getByRole('button', { name: 'Speichern', exact: true })
    .click();
  await transfers
    .getByRole('button', { name: 'Schließen', exact: true })
    .click();

  await page.getByRole('button', { name: 'Vorspulen', exact: true }).click();
  const chooser = page.getByRole('dialog', { name: 'Vorspulen' });
  await chooser.getByLabel('Zeitraum').selectOption('10min');
  await chooser.getByRole('button', { name: 'Vorspulen', exact: true }).click();

  const german = page.getByRole('dialog', { name: 'Bericht' });
  await expect(
    german.getByRole('rowheader', { name: 'Alter Damm', exact: true }),
  ).toBeVisible();
  const row = page
    .getByTestId('report-transfers')
    .getByRole('row')
    .filter({ hasText: /Wuling/ });
  await expect(row.getByRole('cell').nth(2)).toContainText('12,5 /min');
  await expect(row.getByRole('rowheader')).toHaveText('Originium-Erz');
  await expect(row).toContainText('unterversorgt');
  const download = async (button: string) => {
    const pending = page.waitForEvent('download');
    await page.getByRole('button', { name: button, exact: true }).click();
    return readFile((await (await pending).path())!, 'utf8');
  };
  const csv = await download('Transfers als CSV');
  await german.getByRole('button', { name: 'Schließen' }).click();
  await page.setViewportSize({ width: 960, height: 720 });
  await page.getByTestId('language-select').selectOption('en');
  await page.getByRole('button', { name: 'Report', exact: true }).click();
  const english = page.getByRole('dialog', { name: 'Report' });
  await expect(
    row.getByRole('cell', { name: 'Valley IV', exact: true }),
  ).toBeVisible();
  await expect(
    english.getByRole('rowheader', {
      name: 'Old Dam Construction Site',
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    english.getByRole('heading', { name: 'Area overview' }),
  ).toBeVisible();
  await expect(
    english.getByRole('heading', { name: 'Bottlenecks' }),
  ).toBeVisible();
  await expect(row.getByRole('cell').nth(2)).toContainText('12.5 /min');
  await expect(row.getByRole('rowheader')).toHaveText('Originium Ore');
  await expect(row).toContainText('insufficient supply');
  expect(await download('Transfers CSV')).toBe(csv);
  await english.getByRole('button', { name: 'Close' }).press('Enter');
  await expect(page.getByTestId('region-select')).toHaveValue('wuling');
  await expect(page.getByTestId('sim-time')).toHaveText('00:10:00');
});

test('shows the same Ferrium proposal in English and German and exports identical JSON', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('region-select').selectOption({ label: 'Wuling' });
  await page.getByTestId('language-select').selectOption('en');
  await page.getByRole('button', { name: 'Depot', exact: true }).click();
  const depot = page.getByRole('dialog', { name: 'Depot' });
  await depot.getByLabel('Add item').selectOption('item_iron_ore');
  await depot.getByRole('button', { name: 'Add', exact: true }).click();
  await depot.locator('input[name^="inflow"]').fill('30');
  await depot.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('button', { name: 'Factory calculator' }).click();
  const en = page.getByRole('dialog', { name: /Factory calculator/ });
  const item = en.getByRole('combobox', { name: 'Item', exact: true });
  await item.selectOption('item_iron_nugget');
  await en.getByLabel('Minimum amount /min').fill('29.5');
  const goalSite = en.getByRole('combobox', { name: 'Goal building area' });
  await goalSite.selectOption('wuling_protocol_core');
  await expect(goalSite.locator('option:checked')).toHaveText('Protocol Core');
  await en.getByRole('button', { name: 'Add goal' }).click();
  await expect(
    en.getByRole('listitem').filter({ hasText: 'Production · Ferrium' }),
  ).toContainText('29.5 /min · Protocol Core');
  await en.getByRole('button', { name: 'Calculate', exact: true }).click();
  const result = page.getByTestId('goal-result');
  await expect(result).toBeVisible({ timeout: 15000 });
  await expect(result.getByRole('rowheader')).toContainText('29.5 /min');
  await expect(result.getByRole('cell').first()).toContainText('Met30 /min');
  const download = async (label: string) => {
    const pending = page.waitForEvent('download');
    await page.getByRole('button', { name: label, exact: true }).click();
    return readFile((await (await pending).path())!, 'utf8');
  };
  await expect(
    en.getByRole('rowheader', { name: /Ferrium Ore · Refining Unit/ }),
  ).toBeVisible();
  await expect(en.getByTestId('proposal-machine-counts')).toHaveText(
    'Refining Unit × 1',
  );
  const exported = await download('Proposal JSON');
  await en.getByRole('button', { name: 'Close' }).click();
  await page.setViewportSize({ width: 960, height: 720 });
  await page.getByTestId('language-select').selectOption('de');
  await page.getByRole('button', { name: 'Fabrikrechner' }).press('Enter');
  const de = page.getByRole('dialog', { name: /Fabrikrechner/ });
  await expect(
    de.getByRole('listitem').filter({ hasText: 'Produktion · Ferrium' }),
  ).toContainText('29,5 /min · Haupt-AIC');
  await expect(
    de.getByTestId('goal-result').getByRole('rowheader'),
  ).toContainText('29,5 /min');
  await expect(result.getByRole('cell').first()).toContainText(
    'Erreicht30 /min',
  );
  await expect(de.getByTestId('proposal-machine-counts')).toHaveText(
    'Veredelungseinheit × 1',
  );
  await expect(
    de.getByRole('rowheader', { name: /Ferrium-Erz · Veredelungseinheit/ }),
  ).toBeVisible();
  expect(await download('Vorschlag als JSON')).toBe(exported);
  await de.getByRole('button', { name: 'Als Planvariante übernehmen' }).click();
  await expect(
    de.getByRole('button', { name: 'Übernahme rückgängig' }),
  ).toBeVisible();
  await de.getByRole('button', { name: 'Schließen' }).click();
  await expect(page.getByTestId('region-select')).toHaveValue('wuling');

  // Stop the ore supply so that the report contains a real refinery bottleneck.
  await page.getByRole('button', { name: 'Depot', exact: true }).click();
  await depot.locator('input[name^="inflow"]').fill('0');
  await depot.getByRole('button', { name: 'Speichern' }).click();

  await page.getByRole('button', { name: 'Vorspulen', exact: true }).click();
  const chooser = page.getByRole('dialog', { name: 'Vorspulen' });
  await chooser.getByLabel('Zeitraum').selectOption('10min');
  await chooser.getByRole('button', { name: 'Vorspulen', exact: true }).click();
  const report = page.getByRole('dialog', { name: 'Bericht' });
  await expect(
    report
      .getByRole('button', { name: 'Veredelungseinheit', exact: true })
      .first(),
  ).toBeVisible();
  await expect(
    report.getByRole('button', { name: /^Veredelungseinheit · X/ }).first(),
  ).toBeVisible();
  await expect(
    report.getByText('1× Ferrium-Erz → 1× Ferrium', { exact: true }),
  ).toBeVisible();
  const germanCsv = await download('Maschinen als CSV');
  await report.getByRole('button', { name: 'Schließen' }).click();

  await page.getByTestId('language-select').selectOption('en');
  await page.getByRole('button', { name: 'Report', exact: true }).click();
  await expect(
    page
      .getByRole('dialog', { name: 'Report' })
      .getByRole('button', { name: 'Refining Unit', exact: true })
      .first(),
  ).toBeVisible();
  await expect(
    page
      .getByRole('dialog', { name: 'Report' })
      .getByRole('button', { name: /^Refining Unit · X/ })
      .first(),
  ).toBeVisible();
  await expect(
    page.getByText('1× Ferrium Ore → 1× Ferrium', { exact: true }),
  ).toBeVisible();
  expect(await download('Machines CSV')).toBe(germanCsv);
});

test('localizes actual Wuling gas supply rows without changing the proposal', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('region-select').selectOption('wuling');
  await page.getByTestId('language-select').selectOption('en');
  await page.getByRole('button', { name: 'Depot', exact: true }).click();
  const depot = page.getByRole('dialog', { name: 'Depot' });
  for (const id of ['item_gas_copper_enr_heng', 'item_gas_xiranite_enr_heng']) {
    await depot.getByLabel('Add item').selectOption(id);
    await depot.getByRole('button', { name: 'Add', exact: true }).click();
    await depot.locator(`input[name="inflow:${id}"]`).fill('30');
  }
  await depot.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByRole('button', { name: 'Factory calculator' }).click();
  const en = page.getByRole('dialog', { name: /Factory calculator/ });
  await en
    .getByRole('combobox', { name: 'Item', exact: true })
    .selectOption('item_gas_copper_bright_clear');
  await en.getByLabel('Minimum amount /min').fill('15');
  await en.getByRole('button', { name: 'Add goal' }).click();
  await en.getByRole('button', { name: 'Calculate', exact: true }).click();

  const download = async (label: string) => {
    const pending = page.waitForEvent('download');
    await page.getByRole('button', { name: label, exact: true }).click();
    return readFile((await (await pending).path())!, 'utf8');
  };
  const gasEn = en.getByText('Gas supply by consumer', { exact: true });
  await expect(gasEn).toBeVisible({ timeout: 15000 });
  await gasEn.click();
  await expect(
    en.getByRole('listitem').filter({ hasText: 'Equprium Gas' }),
  ).toHaveCount(1);
  const before = await download('Proposal JSON');
  await en.getByRole('button', { name: 'Close', exact: true }).click();

  await page.getByTestId('language-select').selectOption('de');
  await page.getByRole('button', { name: 'Fabrikrechner' }).click();
  const de = page.getByRole('dialog', { name: /Fabrikrechner/ });
  await expect(
    de.getByText('Gasversorgung je Verbraucher', { exact: true }),
  ).toBeVisible();
  await expect(
    de.getByRole('listitem').filter({ hasText: 'Equprium-Gas' }),
  ).toBeVisible();
  expect(await download('Vorschlag als JSON')).toBe(before);
});

test('switches workspace notices and plan import errors without replacing the plan', async ({
  page,
}) => {
  await page.goto('/');
  const language = page.getByTestId('language-select');
  const active = page.getByTestId('active-plan');
  await expect(active).toHaveText('Mein Plan');
  await page.getByTestId('region-select').selectOption({ label: 'Wuling' });
  const site = await page.getByTestId('site-select').inputValue();
  await expect(page.getByTestId('status-core')).toContainText('Kernfelder');
  await language.selectOption('en');
  await expect(page.getByTestId('status-core')).toContainText('Core tiles');
  await expect(page.getByTestId('status-pipes')).toContainText('Pipe devices');

  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'hidden',
    });
    document.dispatchEvent(new Event('visibilitychange'));
    Reflect.deleteProperty(document, 'visibilityState');
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(
    page.getByText('Simulation paused', { exact: true }),
  ).toBeVisible();

  await page.locator('input[type=file]').setInputFiles({
    name: 'invalid-plan.json',
    mimeType: 'application/json',
    buffer: Buffer.from('not JSON'),
  });
  const alert = page.getByRole('alert');
  await expect(alert).toContainText('The file does not contain valid JSON.');
  await language.selectOption('de');
  await expect(alert).toContainText('Die Datei enthält kein gültiges JSON.');
  await expect(page.getByTestId('site-select')).toHaveValue(site);
  await expect(active).toHaveText('Mein Plan');
});

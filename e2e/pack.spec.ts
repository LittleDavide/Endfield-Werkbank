import talIv from '../data/packs/tal-iv.json' with { type: 'json' };
import { expect, test, type Page } from '@playwright/test';

async function ready(page: Page) {
  await expect(page.getByTestId('planner-canvas')).toBeVisible();
  await expect.poll(() => page.evaluate(() => !!window.__planner)).toBe(true);
}

async function point(page: Page, x: number, y: number) {
  return page.evaluate(({ x, y }) => window.__planner!.cellToScreen(x, y), {
    x,
    y,
  });
}

test('shows the Tal IV palette and connects the gearing unit through its sixth output', async ({
  page,
}) => {
  await page.goto('/');
  await ready(page);
  const palette = page.getByRole('region', { name: 'Werkzeuge' });
  const names: string[] = [];
  const toolIds: string[] = [];
  for (const tab of await palette.getByRole('tab').all()) {
    await tab.click();
    const buttons = palette.getByRole('tabpanel').getByRole('button');
    names.push(...(await buttons.allTextContents()));
    toolIds.push(
      ...(await buttons.evaluateAll((elements) =>
        elements.map((element) => element.getAttribute('data-testid')!),
      )),
    );
  }
  expect(names).toEqual(
    expect.arrayContaining([
      expect.stringContaining('Band'),
      expect.stringContaining('Ausrüstungseinheit'),
      expect.stringContaining('Pflanzeinheit'),
    ]),
  );
  for (const id of [
    'dumper_1',
    'miner_4',
    'vaporizer_1',
    'filling_pd_mc_1_liquid',
    'shaper_1_gas',
    'sp_hub_1',
    'log_hongs_bus',
    'belt_turn_cw_1x1',
    'belt_turn_ccw_1x1',
  ]) {
    expect(toolIds).not.toContain(`tool-${id}`);
  }
  await palette.getByTestId('category-advancedManufacturing').click();
  await palette.getByTestId('tool-winder_1').click();
  const machine = await point(page, 28, 21);
  await page.mouse.click(machine.x, machine.y);
  await page.keyboard.press('b');
  const start = await point(page, 26, 23);
  const end = await point(page, 26, 27);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y);
  await page.mouse.up();
  await page.keyboard.press('Escape');
  await page.mouse.click(machine.x, machine.y);
  const inspector = page.getByRole('complementary', { name: 'Inspektor' });
  await expect(inspector).toContainText('Strombedarf');
  await expect(inspector).toContainText('10');
  await inspector.getByText(/Ports.*1 von 12 verbunden/).click();
  await expect(
    inspector.getByText('Ausgang Süden 6 · Verbunden'),
  ).toBeVisible();
  await expect(inspector.getByText(/^Rezepte/)).toBeVisible();
});

test('shows inspection reasons for off-map and unavailable legacy entities', async ({
  page,
}) => {
  await page.goto('/');
  await ready(page);
  const text = JSON.stringify({
    schemaVersion: 2,
    dataVersion: 'old-pack',
    regions: [
      {
        id: 'tal-iv',
        sites: [
          {
            id: 'valley4_protocol_core',
            entities: [
              {
                id: 'outside',
                typeId: 'furnance_1',
                x: 93,
                y: 14,
                rotation: 0,
              },
              { id: 'wuling', typeId: 'dumper_1', x: 30, y: 22, rotation: 0 },
            ],
          },
        ],
      },
    ],
    transfers: [],
  });
  await page.locator('input[type=file]').setInputFiles({
    name: 'Markierungen.json',
    mimeType: 'application/json',
    buffer: Buffer.from(text),
  });
  await expect(page.getByTestId('active-plan')).toHaveText('Markierungen');
  const inspector = page.getByRole('complementary', { name: 'Inspektor' });
  await inspector
    .getByRole('button', { name: /Veredelungseinheit.*93/ })
    .click();
  await expect(inspector.getByTestId('entity-issue')).toHaveText(
    'Ausserhalb der Baufläche',
  );
  await inspector.getByText('Markierte Entitäten (1)').click();
  await inspector
    .getByRole('button', { name: /Flüssigkeitsversorgung/ })
    .click();
  await expect(inspector.getByTestId('entity-issue')).toHaveText(
    'In dieser Region nicht verfügbar (Wuling)',
  );
  await expect(inspector.getByText(/^Rezepte/)).toHaveCount(0);
  const before = await page.evaluate(() => window.__planner!.getState().layout);
  await page.getByTestId('language-select').selectOption('en');
  await expect(
    page
      .getByRole('complementary', { name: 'Inspector' })
      .getByTestId('entity-issue'),
  ).toHaveText('Not available in this region (Wuling)');
  expect(
    await page.evaluate(() => window.__planner!.getState().layout),
  ).toEqual(before);
});

test('rejects v1 plan imports without replacing the active v2 plan', async ({
  page,
}) => {
  await page.goto('/');
  await ready(page);
  const active = page.getByTestId('active-plan');
  const name = await active.textContent();
  const before = await page.evaluate(
    () => window.__planner!.getState().layout.entities,
  );
  await page.locator('input[type=file]').setInputFiles({
    name: 'Altplan.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        schemaVersion: 1,
        dataVersion: 'old-pack',
        regions: [],
        transfers: [],
      }),
    ),
  });
  await expect(
    page.getByRole('alert').filter({ hasText: /Schema 1/ }),
  ).toContainText('Alte Pläne im Schema 1 werden nicht mehr unterstützt.');
  await expect(active).toHaveText(name!);
  expect(
    await page.evaluate(() => window.__planner!.getState().layout.entities),
  ).toEqual(before);
});

test('reopens an autosaved layout when a larger footprint makes two buildings overlap', async ({
  page,
}) => {
  const oldPack = {
    ...talIv,
    dataVersion: 'before-mast-expansion',
    buildings: talIv.buildings.map((building) =>
      building.id === 'power_diffuser_1' ? { ...building, width: 1 } : building,
    ),
  };
  const packUrl = /\/data\/packs\/tal-iv\.json(?:\?|$)/;
  await page.route(packUrl, (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      headers: { 'Cache-Control': 'no-store' },
      body: `export default ${JSON.stringify(oldPack)};`,
    }),
  );
  await page.goto('/');
  await ready(page);
  await page.getByTestId('category-resourcePower').click();
  await page.getByTestId('tool-power_diffuser_1').click();
  for (const x of [24, 25]) {
    const cell = await point(page, x, 25);
    await page.mouse.click(cell.x, cell.y);
  }
  const entities = () =>
    page.evaluate(() => window.__planner!.getState().layout.entities);
  const before = await entities();
  expect(
    before.filter(({ typeId }) => typeId === 'power_diffuser_1'),
  ).toHaveLength(2);
  await expect(page.getByTestId('plan-save-status')).toHaveText('Gespeichert');

  await page.unroute(packUrl);
  await page.reload();
  await ready(page);
  await expect(page.getByTestId('plan-notice')).toContainText(
    'Spieldaten wurden aktualisiert',
  );
  expect(await entities()).toEqual(before);
  const inspector = page.getByRole('complementary', { name: 'Inspektor' });
  await inspector.getByRole('button', { name: /Strommast.*25/ }).click();
  await expect(inspector.getByTestId('entity-issue')).toHaveText(
    'Überlappt Strommast',
  );
  await page.getByTestId('language-select').selectOption('en');
  await expect(
    page
      .getByRole('complementary', { name: 'Inspector' })
      .getByTestId('entity-issue'),
  ).toHaveText('Overlaps Electric Pylon');
  expect(await entities()).toEqual(before);
  await page.getByTestId('language-select').selectOption('de');

  await page.reload();
  await ready(page);
  await expect(
    inspector.getByRole('button', { name: /Strommast.*25/ }),
  ).toBeVisible();
  await expect(page.getByTestId('plan-notice')).toHaveCount(0);
  expect(await entities()).toEqual(before);
});

test('shows the Protocol Stash and a newly illustrated Tal IV recipe', async ({
  page,
}) => {
  await page.goto('/');
  await ready(page);

  await page.getByTestId('category-warehouse').click();
  const stash = page.getByTestId('tool-storager_1');
  const stashArt = stash.locator('img');
  await expect(stashArt).toHaveAttribute('src', /wuling-storager_1.*\.webp/);
  await expect
    .poll(() => stashArt.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
  await stash.click();
  await page.keyboard.press('r');
  const cell = await point(page, 29, 24);
  await page.mouse.click(cell.x, cell.y);
  await page.keyboard.press('Escape');
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          window
            .__planner!.getState()
            .layout.entities.find((entity) => entity.typeId === 'storager_1')
            ?.rotation,
      ),
    )
    .toBe(90);

  await page.getByTestId('category-basicProduction').click();
  await page.getByTestId('tool-cmpt_mc_1').click();
  const fitter = await point(page, 36, 24);
  await page.mouse.click(fitter.x, fitter.y);
  await page.keyboard.press('Escape');
  await page.mouse.click(fitter.x, fitter.y);
  const recipeId = 'component_copper_bright_cmpt_1';
  const inspector = page.getByRole('complementary', { name: 'Inspektor' });
  const picker = inspector.getByRole('combobox', {
    name: 'Rezept',
    exact: true,
  });
  await picker.selectOption(recipeId);
  await expect(picker.locator(`option[value="${recipeId}"]`)).toHaveAttribute(
    'style',
    /item_copper_bright_cmpt.*\.webp/,
  );
  await inspector
    .getByRole('button', { name: 'Rezeptdetails', exact: true })
    .click();
  const product = page.getByRole('dialog').locator('.recipe-product-icon');
  await expect(product).toHaveAttribute(
    'src',
    /item_copper_bright_cmpt.*\.webp/,
  );
  await expect
    .poll(() => product.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
});

import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

const pack = JSON.parse(
  readFileSync(new URL('../data/packs/wuling.json', import.meta.url), 'utf8'),
) as typeof import('../data/packs/wuling.json');

const germanNames = JSON.parse(
  readFileSync(
    new URL('../data/names/core.buildings.de.json', import.meta.url),
    'utf8',
  ),
) as Record<string, string>;

const sharedOverhead: Readonly<Record<string, string>> = {
  'wuling-filling_pd_mc_1': 'filler',
  'wuling-furnance_1': 'refiner',
  'wuling-planter_1': 'planter',
  'wuling-shaper_1': 'moulder',
};

test('loads every Wuling overhead image in the palette', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => Boolean(window.__planner));
  const previousPlanner = await page.evaluateHandle(() => window.__planner);
  await page.getByTestId('region-select').selectOption({ label: 'Wuling' });
  await page.waitForFunction(
    (previous) => Boolean(window.__planner && window.__planner !== previous),
    previousPlanner,
  );
  await previousPlanner.dispose();
  const illustrated = pack.buildings.filter(({ icon }) =>
    /^wuling-/.test(icon.name),
  );
  expect(illustrated.length).toBeGreaterThanOrEqual(30);
  for (const category of new Set(illustrated.map((entry) => entry.category))) {
    await page.getByTestId('category-' + category).click();
    for (const building of illustrated.filter(
      (entry) => entry.category === category,
    )) {
      const tool = page.getByTestId('tool-' + building.id);
      const mode = modes.find(([id]) => id === building.id);
      await expect(tool).toHaveAccessibleName(
        mode?.[1] ?? germanNames[building.id] ?? building.name,
      );
      const art = tool.locator('img');
      const existing = sharedOverhead[building.icon.name];
      await expect(art).toHaveAttribute(
        'src',
        new RegExp(
          '/' + (existing ?? building.icon.name) + '.*\\.' + 'webp(?:[?].*)?$',
        ),
      );
      await expect
        .poll(() => art.evaluate((node: HTMLImageElement) => node.naturalWidth))
        .toBeGreaterThan(0);
    }
  }
});

const modes = [
  ['filling_pd_mc_1', 'Fülleinheit (Bandzufuhr)', [6, 0, 6, 0]],
  ['filling_pd_mc_1_liquid', 'Fülleinheit (Flüssigkeit & Gas)', [6, 1, 6, 0]],
  ['dismantler_1', 'Zerlegeeinheit', [6, 0, 6, 1]],
  ['liquid_purifier_1', 'Kläreinheit (Flüssigkeit)', [0, 2, 0, 2]],
  ['liquid_purifier_1_gas', 'Kläreinheit (Gas)', [5, 1, 0, 2]],
  [
    'transmuter_1_gastrans',
    'Flüssigkeit-Gas-Transmutationseinheit (Gasausgabe)',
    [0, 3, 0, 2],
  ],
  [
    'transmuter_1_liquidtrans',
    'Flüssigkeit-Gas-Transmutationseinheit (Flüssigkeitsausgabe)',
    [0, 3, 0, 2],
  ],
  [
    'transmuter_2_gastrans',
    'Feststoff-Gas-Transmutationseinheit (Gasausgabe)',
    [2, 1, 0, 2],
  ],
  [
    'transmuter_2_solidtrans',
    'Feststoff-Gas-Transmutationseinheit (Feststoffausgabe)',
    [0, 3, 2, 0],
  ],
  ['furnance_1', 'Veredelungseinheit', [3, 0, 3, 0]],
  ['furnance_1_liquid', 'Veredelungseinheit (Flüssigkeit)', [3, 1, 3, 1]],
  ['planter_1', 'Pflanzeinheit', [5, 0, 5, 0]],
  ['planter_1_liquid', 'Pflanzeinheit (Flüssigkeit)', [5, 1, 5, 0]],
  ['shaper_1', 'Formungseinheit', [3, 0, 3, 0]],
  ['shaper_1_gas', 'Formungseinheit (Gas)', [3, 1, 3, 0]],
] as const;

test('shows correct port sides and media after rotating Wuling machine modes', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.goto('/');
  await page.waitForFunction(() => Boolean(window.__planner));
  const previousPlanner = await page.evaluateHandle(() => window.__planner);
  await page.getByTestId('region-select').selectOption({ label: 'Wuling' });
  await page.waitForFunction(
    (previous) => Boolean(window.__planner && window.__planner !== previous),
    previousPlanner,
  );
  await previousPlanner.dispose();
  const inspector = page.getByRole('complementary', { name: 'Inspektor' });
  let category: string | undefined;
  for (const [typeId, label, counts] of modes) {
    const building = pack.buildings.find((entry) => entry.id === typeId);
    if (!building) throw new Error('Missing fixture building ' + typeId);
    if (building.category !== category) {
      category = building.category;
      await page.getByTestId('category-' + category).click();
    }
    const tool = page.getByTestId('tool-' + typeId);
    await expect(tool).toHaveAccessibleName(label);
    await tool.click();
    await page.keyboard.press('r');
    const cell = await page.evaluate(() =>
      window.__planner!.cellToScreen(34, 34),
    );
    await page.mouse.click(cell.x, cell.y);
    await page.keyboard.press('Escape');
    await expect
      .poll(() =>
        page.evaluate(
          (id) =>
            window
              .__planner!.getState()
              .layout.entities.find((entry) => entry.typeId === id)?.rotation,
          typeId,
        ),
      )
      .toBe(90);
    await page.mouse.click(cell.x, cell.y);
    await expect(inspector).toContainText(label);
    const summary = inspector.locator('summary').filter({ hasText: 'Ports' });
    if (
      !(await summary.evaluate((element) =>
        element.parentElement?.hasAttribute('open'),
      ))
    )
      await summary.click();
    const list = summary.locator('..').locator('li');
    await expect(list).toHaveCount(counts.reduce<number>((a, b) => a + b, 0));
    await expect(
      list.filter({ hasText: /^Eingang Osten \d+ · (Frei|Verbunden)/ }),
    ).toHaveCount(counts[0]);
    await expect(
      list.filter({ hasText: /^Eingang (Norden|Osten) \d+ · Rohr/ }),
    ).toHaveCount(counts[1]);
    await expect(
      list.filter({ hasText: /^Ausgang Westen \d+ · (Frei|Verbunden)/ }),
    ).toHaveCount(counts[2]);
    await expect(
      list.filter({ hasText: /^Ausgang Süden \d+ · Rohr/ }),
    ).toHaveCount(counts[3]);
    if (typeId === 'transmuter_1_gastrans') {
      await expect(
        list.filter({ hasText: 'Flüssiges Xiranit (6/min)' }),
      ).toBeVisible();
      await page.getByTestId('language-select').selectOption('en');
      await expect(
        page.getByTestId('inspector').getByText(/Liquid Xiranite \(6\/min\)/),
      ).toBeVisible();
      await page.getByTestId('language-select').selectOption('de');
    }
    const recipePicker = inspector.getByRole('combobox', {
      name: 'Rezept',
      exact: true,
    });
    const expectedRecipeIds = pack.recipes
      .filter(
        (entry) =>
          entry.buildingId === typeId &&
          !entry.tags?.includes('ConsumptionChannelRecipe'),
      )
      .map((entry) => entry.id)
      .sort();
    const actualRecipeIds = await recipePicker.evaluate(
      (select: HTMLSelectElement) =>
        [...select.options]
          .map((option) => option.value)
          .filter(Boolean)
          .sort(),
    );
    expect(actualRecipeIds).toEqual(expectedRecipeIds);
    const example =
      typeId === 'filling_pd_mc_1_liquid'
        ? 'filling_copperjar_gas_xiranite_enr_heng_1'
        : typeId === 'dismantler_1'
          ? 'dismantler_copperjar_xiranite_enr_heng_1'
          : expectedRecipeIds[0];
    expect(actualRecipeIds).toContain(example);
    if (!example) throw new Error('Mode has no production recipe: ' + typeId);
    await recipePicker.selectOption(example);
    await expect(recipePicker).toHaveValue(example);
    await recipePicker.blur();
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+z');
    await expect
      .poll(() =>
        page.evaluate(
          (id) =>
            window
              .__planner!.getState()
              .layout.entities.some((entry) => entry.typeId === id),
          typeId,
        ),
      )
      .toBe(false);
  }
});

const exactPortModes = [
  'liquid_purifier_1',
  'liquid_purifier_1_gas',
  'transmuter_1_gastrans',
  'transmuter_1_liquidtrans',
  'transmuter_2_gastrans',
  'transmuter_2_solidtrans',
] as const;

// Compass labels for each original pack side, in clockwise quarter-turn order.
const rotatedLabels = {
  N: ['Norden', 'Osten', 'Süden', 'Westen'],
  E: ['Osten', 'Süden', 'Westen', 'Norden'],
  S: ['Süden', 'Westen', 'Norden', 'Osten'],
  W: ['Westen', 'Norden', 'Osten', 'Süden'],
} as const;

for (const typeId of exactPortModes) {
  test(`shows each ${typeId} port at all four rotations`, async ({ page }) => {
    await page.goto('/');
    await page.waitForFunction(() => Boolean(window.__planner));
    const previousPlanner = await page.evaluateHandle(() => window.__planner);
    await page.getByTestId('region-select').selectOption({ label: 'Wuling' });
    await page.waitForFunction(
      (previous) => Boolean(window.__planner && window.__planner !== previous),
      previousPlanner,
    );
    await previousPlanner.dispose();

    const building = pack.buildings.find((entry) => entry.id === typeId)!;
    await page.getByTestId('category-' + building.category).click();
    const tool = page.getByTestId('tool-' + typeId);
    const summary = page
      .getByTestId('inspector')
      .locator('summary', { hasText: 'Ports' });
    const cell = await page.evaluate(() =>
      window.__planner!.cellToScreen(34, 34),
    );

    for (const turns of [0, 1, 2, 3] as const) {
      await test.step(`${turns * 90} degrees`, async () => {
        await tool.click();
        for (let turn = 0; turn < turns; turn++) await page.keyboard.press('r');
        await page.mouse.click(cell.x, cell.y);
        await page.keyboard.press('Escape');
        await page.mouse.click(cell.x, cell.y);
        await expect
          .poll(() =>
            page.evaluate((id) => {
              const { layout, selectedIds } = window.__planner!.getState();
              return layout.entities.find(
                (entity) =>
                  entity.typeId === id && selectedIds.includes(entity.id),
              )?.rotation;
            }, typeId),
          )
          .toBe(turns * 90);

        if (
          !(await summary.evaluate((node) =>
            node.parentElement?.hasAttribute('open'),
          ))
        ) {
          await summary.click();
        }
        const ports = summary.locator('..').locator('li');
        await expect(ports).toHaveCount(building.ports.length);
        for (const port of building.ports) {
          const side =
            rotatedLabels[port.side as keyof typeof rotatedLabels][turns];
          const direction = port.kind === 'in' ? 'Eingang' : 'Ausgang';
          const medium =
            'medium' in port && port.medium === 'pipe' ? ' · Rohr' : '';
          const label = new RegExp(
            `^${direction} ${side} ${port.index + 1}${medium}${'activation' in port ? ' · Aktivierung: .+?' : ''} · Frei`,
          );
          await expect(ports.filter({ hasText: label })).toHaveCount(1);
        }

        await page.keyboard.press('Control+z');
        await expect
          .poll(() =>
            page.evaluate(
              (id) =>
                window
                  .__planner!.getState()
                  .layout.entities.some((entity) => entity.typeId === id),
              typeId,
            ),
          )
          .toBe(false);
      });
    }
  });
}

test('draws only the selected Wuling mode ports at their rotated cells when zoomed out', async ({
  page,
}, testInfo) => {
  await page.goto('/');
  await page.waitForFunction(() => Boolean(window.__planner));
  const previousPlanner = await page.evaluateHandle(() => window.__planner);
  await page.getByTestId('region-select').selectOption({ label: 'Wuling' });
  await page.waitForFunction(
    (previous) => Boolean(window.__planner && window.__planner !== previous),
    previousPlanner,
  );
  await previousPlanner.dispose();
  await page.getByTestId('category-advancedManufacturing').click();

  const point = (x: number, y: number) =>
    page.evaluate(({ x, y }) => window.__planner!.cellToScreen(x, y), { x, y });
  const files = page.getByTestId('tool-transmuter_2_gastrans').locator('img');
  await expect(files).toHaveAttribute('src', /wuling-transmuter_2[.]webp/);
  await expect(
    page.getByTestId('tool-transmuter_2_solidtrans').locator('img'),
  ).toHaveAttribute('src', /wuling-transmuter_2_solidtrans[.]webp/);
  const anchor = await point(36, 32);
  const initialSize = (await point(37, 32)).x - anchor.x;
  await page.mouse.move(anchor.x, anchor.y);
  await page.mouse.wheel(0, -Math.log(9.8 / initialSize) / 0.002);
  await expect
    .poll(async () =>
      Math.abs((await point(37, 32)).x - (await point(36, 32)).x - 9.8),
    )
    .toBeLessThan(0.8);

  const cases = [
    { mode: 'gastrans', x: 30, expected: [false, true, true, false, true] },
    { mode: 'solidtrans', x: 41, expected: [true, false, false, true, true] },
  ] as const;
  for (const { mode, x, expected } of cases) {
    const tool = page.getByTestId('tool-transmuter_2_' + mode);
    await tool.click();
    await page.keyboard.press('r');
    // Placement is centred on the pointer for this 5 × 5 machine.
    const cell = await point(x + 2, 32);
    await page.mouse.click(cell.x, cell.y);
    await page.keyboard.press('Escape');
    await page.mouse.click(cell.x, cell.y);
    await expect(
      page.getByRole('complementary', { name: 'Inspektor' }),
    ).toContainText(
      mode === 'gastrans' ? '(Gasausgabe)' : '(Feststoffausgabe)',
    );

    await expect
      .poll(() =>
        page.evaluate(() => {
          const { selectedIds, layout, tool } = window.__planner!.getState();
          const selected = layout.entities.find((entity) =>
            selectedIds.includes(entity.id),
          );
          return (
            selected && {
              x: selected.x,
              y: selected.y,
              rotation: selected.rotation,
              placing: !!tool,
            }
          );
        }),
      )
      .toEqual({ x, y: 30, rotation: 90, placing: false });

    const sites = await Promise.all([
      point(x + 1, 29.5), // north: gas intake only in solid output mode
      point(x + 4.5, 31), // east: belt intake only in gas output mode
      point(x + 1, 34.5), // south: gas output only in gas output mode
      point(x - 0.5, 31), // west: belt output only in solid output mode
      point(x + 4.5, 32), // east: activation input in both modes
    ]);
    const colors = [
      [8, 127, 140],
      [47, 128, 237],
      [8, 127, 140],
      [242, 153, 74],
      [8, 127, 140],
    ];
    const screenshot = async () => {
      const png = await page.screenshot({
        path: testInfo.outputPath(mode + '-selected-ports.png'),
        scale: 'css',
      });
      return page.evaluate(
        async ({ base64, samples, colors }) => {
          const bitmap = await createImageBitmap(
            await (await fetch('data:image/png;base64,' + base64)).blob(),
          );
          const ctx = new OffscreenCanvas(
            bitmap.width,
            bitmap.height,
          ).getContext('2d')!;
          ctx.drawImage(bitmap, 0, 0);
          bitmap.close();
          return samples.map(({ x, y }, index) => {
            const { data } = ctx.getImageData(
              Math.round(x) - 3,
              Math.round(y) - 3,
              7,
              7,
            );
            const [r, g, b] = colors[index]!;
            for (let i = 0; i < data.length; i += 4) {
              const distance =
                Math.abs(data[i]! - r!) +
                Math.abs(data[i + 1]! - g!) +
                Math.abs(data[i + 2]! - b!);
              if (distance < 82) return true;
            }
            return false;
          });
        },
        {
          base64: png.toString('base64'),
          samples: sites,
          colors,
        },
      );
    };
    await expect.poll(screenshot).toEqual(expected);
  }
});

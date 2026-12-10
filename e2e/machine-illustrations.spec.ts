import { expect, test } from '@playwright/test';

test('shows the two Wuling machine illustrations and their modes before and after rotation', async ({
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
  for (const [id, label, art, extension, x] of [
    [
      'filling_pd_mc_1_liquid',
      'Fülleinheit (Flüssigkeit & Gas)',
      'filler',
      'webp',
      30,
    ],
    [
      'transmuter_2_gastrans',
      'Feststoff-Gas-Transmutationseinheit (Gasausgabe)',
      'wuling-transmuter_2',
      'webp',
      40,
    ],
  ] as const) {
    const button = page.getByTestId('tool-' + id);
    await expect(button).toHaveAccessibleName(label);
    await expect(button.locator('img')).toHaveAttribute(
      'src',
      new RegExp('/' + art + '.*\\.' + extension),
    );
    await button.screenshot({
      path: testInfo.outputPath(art + '-palette.png'),
    });
    await button.click();
    for (const y of [30, 40]) {
      if (y === 40) await page.keyboard.press('r');
      const cell = await point(x, y);
      await page.mouse.click(cell.x, cell.y);
    }
    await page.keyboard.press('Escape');
    await expect
      .poll(() =>
        page.evaluate(
          (typeId) =>
            window
              .__planner!.getState()
              .layout.entities.filter((e) => e.typeId === typeId)
              .map((e) => e.rotation),
          id,
        ),
      )
      .toEqual([0, 90]);
  }
  await expect(page.getByTestId('tool-filling_pd_mc_1')).toHaveAccessibleName(
    'Fülleinheit (Bandzufuhr)',
  );
  await expect(
    page.getByTestId('tool-transmuter_2_solidtrans'),
  ).toHaveAccessibleName(
    'Feststoff-Gas-Transmutationseinheit (Feststoffausgabe)',
  );
  await page.mouse.move(0, 0);
  const tl = await point(24, 24);
  const br = await point(46, 46);
  const png = await page.screenshot({
    path: testInfo.outputPath('machines.png'),
    clip: { x: tl.x, y: tl.y, width: br.x - tl.x, height: br.y - tl.y },
  });
  // Check that the dark chassis of each overhead image reaches the grid,
  // including both quarter-turned instances.
  const counts = await page.evaluate(async (base64) => {
    const bitmap = await createImageBitmap(
      await (await fetch('data:image/png;base64,' + base64)).blob(),
    );
    const ctx = new OffscreenCanvas(bitmap.width, bitmap.height).getContext(
      '2d',
    )!;
    ctx.drawImage(bitmap, 0, 0);
    const { data } = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
    const counts = [0, 0, 0, 0];
    for (let y = 0; y < bitmap.height; y++)
      for (let x = 0; x < bitmap.width; x++) {
        const i = (y * bitmap.width + x) * 4;
        const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!];
        if (r < 95 && g < 95 && b < 95) {
          const right = x >= bitmap.width / 2;
          counts[(y >= bitmap.height / 2 ? 2 : 0) + (right ? 1 : 0)]!++;
        }
      }
    return counts;
  }, png.toString('base64'));
  for (const count of counts) expect(count).toBeGreaterThan(3);

  // At working zoom the ports are visible alongside the rotated artwork.
  const center = await point(35, 35);
  await page.mouse.move(center.x, center.y);
  await page.mouse.wheel(0, -750);
  await expect
    .poll(async () => (await point(36, 35)).x - (await point(35, 35)).x)
    .toBeGreaterThan(12);
  const start = await point(25, 25);
  const end = await point(45, 45);
  await page.screenshot({
    path: testInfo.outputPath('machines-ports.png'),
    clip: {
      x: start.x,
      y: start.y,
      width: end.x - start.x,
      height: end.y - start.y,
    },
  });
  const rotated = await point(40, 40);
  await page.mouse.click(rotated.x, rotated.y);
  const inspector = page.getByRole('complementary', { name: 'Inspektor' });
  await expect(inspector).toContainText(
    'Feststoff-Gas-Transmutationseinheit (Gasausgabe)',
  );
  await inspector.locator('summary').filter({ hasText: 'Ports' }).click();
  await expect(inspector).toContainText('Ausgang Süden 2 · Rohr');
});

test('uses both original purifier mode images and preserves their rotated ports', async ({
  page,
}) => {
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
  const inspector = page.getByRole('complementary', { name: 'Inspektor' });

  for (const [typeId, label, art, x] of [
    [
      'liquid_purifier_1',
      'Kläreinheit (Flüssigkeit)',
      'wuling-purifier-liquid',
      30,
    ],
    ['liquid_purifier_1_gas', 'Kläreinheit (Gas)', 'wuling-purifier-gas', 40],
  ] as const) {
    const tool = page.getByTestId('tool-' + typeId);
    await expect(tool).toHaveAccessibleName(label);
    const image = tool.locator('img');
    await expect(image).toHaveAttribute('src', new RegExp(art + '\\.webp'));
    await expect
      .poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0);

    await tool.click();
    await page.keyboard.press('r');
    const cell = await point(x, 35);
    await page.mouse.click(cell.x, cell.y);
    await page.keyboard.press('Escape');
    await expect
      .poll(() =>
        page.evaluate(
          (id) =>
            window
              .__planner!.getState()
              .layout.entities.find((e) => e.typeId === id)?.rotation,
          typeId,
        ),
      )
      .toBe(90);
    const placed = await point(x, 35);
    await page.mouse.click(placed.x, placed.y);
    await expect(inspector).toContainText(label);
    const ports = inspector.locator('summary').filter({ hasText: 'Ports' });
    if (
      !(await ports.evaluate((summary) =>
        summary.parentElement?.hasAttribute('open'),
      ))
    )
      await ports.click();
    await expect(inspector.getByText(/Ausgang Süden [24] · Rohr/)).toHaveCount(
      2,
    );
    const pipeInlets = inspector.getByText(/Eingang Norden [234] · Rohr/);
    const beltInlets = inspector.getByText(
      /Eingang Osten [1-5] · (Frei|Verbunden)/,
    );
    if (typeId === 'liquid_purifier_1') {
      await expect(pipeInlets).toHaveCount(2);
      await expect(beltInlets).toHaveCount(0);
    } else {
      await expect(pipeInlets).toHaveCount(1);
      await expect(beltInlets).toHaveCount(5);
    }
  }
});

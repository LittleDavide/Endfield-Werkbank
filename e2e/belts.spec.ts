import { expect, test, type Page } from '@playwright/test';
import { tokens } from '../apps/web/theme/tokens';

async function openPlanner(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('planner-canvas')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => Boolean(window.__planner)))
    .toBe(true);
}

async function selectWuling(page: Page) {
  const previousPlanner = await page.evaluateHandle(() => window.__planner);
  await page.getByTestId('region-select').selectOption({ label: 'Wuling' });
  await page.waitForFunction(
    (previous) => Boolean(window.__planner && window.__planner !== previous),
    previousPlanner,
  );
  await previousPlanner.dispose();
}

async function cellPoint(page: Page, x: number, y: number) {
  await page.waitForFunction(() => Boolean(window.__planner));
  const point = await page.evaluate(
    ({ x, y }) => window.__planner?.cellToScreen(x, y),
    { x, y },
  );
  if (!point) throw new Error('Planner test interface is unavailable');
  return point;
}

async function clickCell(page: Page, x: number, y: number) {
  const point = await cellPoint(page, x, y);
  await page.mouse.click(point.x, point.y);
}

async function dragCells(
  page: Page,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
) {
  const start = await cellPoint(page, x0, y0);
  const end = await cellPoint(page, x1, y1);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y);
  await page.mouse.up();
}

async function canvasColors(page: Page, points: { x: number; y: number }[]) {
  return page.evaluate(
    async ({ points, png }) => {
      const bitmap = await createImageBitmap(
        await (await fetch('data:image/png;base64,' + png)).blob(),
      );
      const context = new OffscreenCanvas(
        bitmap.width,
        bitmap.height,
      ).getContext('2d')!;
      context.drawImage(bitmap, 0, 0);
      return points.map(({ x, y }) =>
        Array.from(
          context
            .getImageData(Math.round(x), Math.round(y), 1, 1)
            .data.slice(0, 3),
        ),
      );
    },
    {
      points,
      png: (await page.screenshot({ scale: 'css' })).toString('base64'),
    },
  );
}

const highlight = tokens.accent
  .slice(1)
  .match(/../g)!
  .map((channel) => parseInt(channel, 16));

async function expectJunctionPreview(
  page: Page,
  x: number,
  y: number,
  side: 'N' | 'S',
) {
  const branch = await cellPoint(page, x, y + (side === 'N' ? -0.26 : 0.26));
  const existing = await cellPoint(page, x + 0.26, y);
  const unused = await cellPoint(page, x, y + (side === 'N' ? 0.26 : -0.26));
  await expect
    .poll(async () => {
      const colors = await canvasColors(page, [branch, existing, unused]);
      return colors.map((color) => color.join(',') === highlight.join(','));
    })
    .toEqual([true, false, false]);
}

async function zoomAtJunction(page: Page, x: number, y: number) {
  const cursor = await cellPoint(page, x, y);
  await page.mouse.move(cursor.x, cursor.y);
  await page.mouse.wheel(0, -2000);
  await expect
    .poll(
      async () =>
        (await cellPoint(page, x + 1, y)).x - (await cellPoint(page, x, y)).x,
    )
    .toBeCloseTo(48);
}

function entityAt(page: Page, x: number, y: number) {
  return page.evaluate(
    ({ x, y }) =>
      window.__planner
        ?.getState()
        .layout.entities.find((entity) => entity.x === x && entity.y === y),
    { x, y },
  );
}

const logistics = (page: Page) =>
  page.evaluate(() =>
    window.__planner
      ?.getState()
      .layout.entities.filter(
        ({ typeId }) =>
          typeId === 'belt_straight_1x1' || typeId === 'log_connector',
      ),
  );

const connections = (page: Page) =>
  page.evaluate(() => window.__planner?.getState().connectedPorts);

test('draws an L from a refinery output to a rotated shredder input in one undo step', async ({
  page,
}) => {
  await openPlanner(page);
  await page.keyboard.press('4');
  await page.getByTestId('tool-furnance_1').click();
  await clickCell(page, 16, 14);
  await page.getByTestId('tool-grinder_1').click();
  await page.keyboard.press('Shift+r');
  await clickCell(page, 21, 20);

  await page.keyboard.press('b');
  await expect(page.getByTestId('tool-belt_straight_1x1')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await clickCell(page, 16, 15);
  await clickCell(page, 16, 20);
  const corner = await cellPoint(page, 16, 20);
  const target = await cellPoint(page, 20, 20);
  await page.mouse.move(corner.x, corner.y);
  await page.mouse.down();
  await page.mouse.move(target.x, target.y);
  await expect.poll(() => logistics(page)).toHaveLength(0);
  await expect(page.getByTestId('placement-hint')).toHaveCount(0);
  const hint = page.getByTestId('belt-travel-hint');
  await expect(hint).toHaveText(
    'Rechnerisch 16 s · 8 Bandfelder (16, 16) → (19, 20) · Ende verbunden',
  );
  await page.mouse.up();
  await expect(hint).toHaveCount(0);

  await expect.poll(() => logistics(page)).toHaveLength(8);
  await expect
    .poll(() => connections(page))
    .toEqual({ 'placed-1': [4], 'placed-2': [1] });
  await page.keyboard.press('Control+z');
  await expect.poll(() => logistics(page)).toHaveLength(0);
  await expect.poll(() => connections(page)).toEqual({});
  await page.keyboard.press('Control+y');
  await expect
    .poll(() => connections(page))
    .toEqual({ 'placed-1': [4], 'placed-2': [1] });
});

test('commits a drag on release, offers a bridge, rejects overlap and supports cancellation', async ({
  page,
}) => {
  await openPlanner(page);
  await page.getByTestId('tool-belt_straight_1x1').click();
  const start = await cellPoint(page, 20, 13);
  const end = await cellPoint(page, 24, 13);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 4 });
  await expect.poll(() => logistics(page)).toHaveLength(0);
  await page.mouse.up();
  await expect.poll(() => logistics(page)).toHaveLength(5);
  expect(await cellPoint(page, 20, 13)).toEqual(start);

  await clickCell(page, 22, 11);
  const crossingEnd = await cellPoint(page, 22, 15);
  await page.mouse.dblclick(crossingEnd.x, crossingEnd.y);
  await expect
    .poll(async () =>
      (await logistics(page))?.filter(
        ({ typeId }) => typeId === 'log_connector',
      ),
    )
    .toMatchObject([{ x: 22, y: 13 }]);

  await clickCell(page, 25, 13);
  await page.mouse.move(end.x, end.y);
  await expect(page.getByTestId('placement-hint')).toHaveText(
    'Einmünden nur von der Seite',
  );
  await page.keyboard.press('Enter');
  await expect.poll(() => logistics(page)).toHaveLength(9);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('tool-belt_straight_1x1')).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await expect(page.getByTestId('placement-hint')).toHaveCount(0);
});

test('merges a side drag into a belt and connects the converger ports', async ({
  page,
}) => {
  await openPlanner(page);
  await page.keyboard.press('b');
  await dragCells(page, 18, 15, 22, 15);
  const original = await entityAt(page, 20, 15);
  expect(original?.typeId).toBe('belt_straight_1x1');
  await zoomAtJunction(page, 20, 15);
  const start = await cellPoint(page, 20, 14);
  const end = await cellPoint(page, 20, 15);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y);
  await expectJunctionPreview(page, 20, 15, 'N');
  await expect(page.getByTestId('belt-travel-hint')).toHaveText(
    'Rechnerisch 2 s · 1 Bandfeld (20, 14) → (20, 14) · Ende verbunden',
  );
  await page.mouse.up();
  await expect
    .poll(() => entityAt(page, 20, 15))
    .toMatchObject({
      id: original?.id,
      typeId: 'log_converger',
      rotation: 270,
    });
  await expect
    .poll(() => connections(page))
    .toEqual({ [original!.id]: [0, 1, 2] });
  await page.keyboard.press('Control+z');
  expect(await entityAt(page, 20, 15)).toEqual(original);
  expect(await entityAt(page, 20, 14)).toBeUndefined();
});

test('branches from a belt by dragging sideways to create a splitter', async ({
  page,
}) => {
  await openPlanner(page);
  await page.keyboard.press('b');
  await dragCells(page, 8, 15, 12, 15);
  const original = await entityAt(page, 10, 15);
  expect(original?.typeId).toBe('belt_straight_1x1');
  await zoomAtJunction(page, 10, 15);
  const start = await cellPoint(page, 10, 15);
  const end = await cellPoint(page, 10, 18);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y);
  await expectJunctionPreview(page, 10, 15, 'S');
  await page.mouse.up();
  await expect
    .poll(() => entityAt(page, 10, 15))
    .toMatchObject({
      id: original?.id,
      typeId: 'log_splitter',
      rotation: 270,
    });
  await expect
    .poll(() => connections(page))
    .toEqual({ [original!.id]: [0, 2, 3] });
  expect(await entityAt(page, 10, 16)).toMatchObject({
    typeId: 'belt_straight_1x1',
    lanes: [{ from: 'N', to: 'S' }],
  });
});

test('extends a belt from its rear and front into one continuous chain', async ({
  page,
}) => {
  await openPlanner(page);
  await page.keyboard.press('b');
  await dragCells(page, 20, 20, 25, 20);
  const original = await logistics(page);
  expect(original).toHaveLength(6);

  await dragCells(page, 15, 20, 20, 20);
  await expect.poll(() => logistics(page)).toHaveLength(11);
  await dragCells(page, 25, 20, 29, 20);
  const chain = await logistics(page);
  expect(chain?.slice(0, 6)).toEqual(original);
  expect(chain?.sort((left, right) => left.x - right.x)).toMatchObject(
    Array.from({ length: 15 }, (_, index) => ({
      x: 15 + index,
      y: 20,
      typeId: 'belt_straight_1x1',
      lanes: [{ from: 'W', to: 'E' }],
    })),
  );

  await clickCell(page, 13, 20);
  const occupied = await cellPoint(page, 18, 20);
  await page.mouse.move(occupied.x, occupied.y);
  await expect(page.getByTestId('placement-hint')).toHaveText(
    'Bandanschluss bereits belegt',
  );
  await expect(page.getByTestId('belt-travel-hint')).toHaveCount(0);
});

test('space pan leaves a pending belt route active without committing it', async ({
  page,
}) => {
  await openPlanner(page);
  const belt = page.getByTestId('tool-belt_straight_1x1');
  await belt.click();
  await clickCell(page, 10, 15);
  const target = await cellPoint(page, 15, 15);
  const cursor = { x: Math.round(target.x), y: Math.round(target.y) };
  await page.mouse.move(cursor.x, cursor.y);
  await page.keyboard.down('Space');
  await page.mouse.down();
  await page.mouse.move(cursor.x + 30, cursor.y + 10);
  await page.mouse.up();
  const panned = await cellPoint(page, 15, 15);
  expect(panned.x - target.x).toBeCloseTo(30);
  expect(panned.y - target.y).toBeCloseTo(10);

  await page.mouse.dblclick(panned.x, panned.y);
  await page.keyboard.up('Space');
  expect(await logistics(page)).toHaveLength(0);
  await expect(belt).toHaveAttribute('aria-pressed', 'true');

  await page.keyboard.press('Enter');
  await expect.poll(() => logistics(page)).toHaveLength(6);
});

test('turns a belt from beside a refinery into its north input with one drag', async ({
  page,
}) => {
  await openPlanner(page);
  await page.keyboard.press('4');
  await page.getByTestId('tool-furnance_1').click();
  await clickCell(page, 21, 20);
  await page.keyboard.press('b');
  await clickCell(page, 17, 21);
  await clickCell(page, 17, 16);
  await dragCells(page, 17, 16, 21, 19);
  await expect.poll(() => connections(page)).toEqual({ 'placed-1': [1] });
  expect(await entityAt(page, 21, 16)).toMatchObject({
    lanes: [{ from: 'W', to: 'S' }],
  });
  await page.keyboard.press('Control+z');
  await expect.poll(() => logistics(page)).toHaveLength(0);
});

test('routes around the source refinery when a direct L would reverse through it', async ({
  page,
}) => {
  await openPlanner(page);
  await expect(page.getByTestId('active-plan')).toHaveText('Mein Plan');
  await page.keyboard.press('4');
  await page.getByTestId('tool-furnance_1').click();
  await clickCell(page, 24, 20);
  await expect
    .poll(() => entityAt(page, 23, 19))
    .toMatchObject({
      typeId: 'furnance_1',
      rotation: 0,
    });
  await page.getByTestId('tool-furnance_1').click();
  await page.keyboard.press('r');
  await clickCell(page, 17, 16);
  await expect
    .poll(() => entityAt(page, 16, 15))
    .toMatchObject({
      typeId: 'furnance_1',
      rotation: 90,
    });

  await page.keyboard.press('b');
  await dragCells(page, 24, 21, 18, 16);
  await expect
    .poll(() => connections(page))
    .toEqual({ 'placed-1': [4], 'placed-2': [1] });
  expect(await entityAt(page, 24, 22)).toMatchObject({
    lanes: [{ from: 'N', to: 'S' }],
  });
  await page.keyboard.press('Control+z');
  await expect.poll(() => logistics(page)).toHaveLength(0);
});

test('estimates the visible pipe fields while drawing and hides the estimate for a blocked route', async ({
  page,
}) => {
  await openPlanner(page);
  await expect(page.getByTestId('active-plan')).toHaveText('Mein Plan');
  await selectWuling(page);
  await page.getByTestId('category-pipeLogistics').click();
  await page.getByTestId('tool-pipe_straight_1x1').click();
  const start = await cellPoint(page, 30, 30);
  const cursor = await cellPoint(page, 34, 32);
  const hint = page.getByTestId('pipe-travel-hint');
  await page.mouse.move(start.x, start.y);
  await expect(hint).toHaveCount(0);
  await page.mouse.down();
  await page.mouse.move(cursor.x, cursor.y);

  await expect(hint).toHaveText(
    'Rechnerisch 2,5 s · 5 Rohrfelder (30, 30) → (34, 30) · Ende offen',
  );
  await page.mouse.up();
  await expect(hint).toHaveCount(0);
  expect(await entityAt(page, 34, 30)).toMatchObject({
    typeId: 'pipe_straight_1x1',
  });
  expect(await entityAt(page, 34, 32)).toBeUndefined();

  const reverseStart = await cellPoint(page, 35, 30);
  const reverseEnd = await cellPoint(page, 31, 30);
  await page.mouse.move(reverseStart.x, reverseStart.y);
  await page.mouse.down();
  await page.mouse.move(reverseEnd.x, reverseEnd.y);
  await expect(page.getByTestId('placement-hint')).toBeVisible();
  await expect(hint).toHaveCount(0);
  await page.mouse.up();
});

for (const medium of ['belt', 'pipe'] as const) {
  test(`audits the Wuling ${medium} controller and branch flow`, async ({
    page,
  }) => {
    await openPlanner(page);
    await expect(page.getByTestId('active-plan')).toHaveText('Mein Plan');
    await selectWuling(page);
    const pipe = medium === 'pipe';
    const category = pipe ? 'pipeLogistics' : 'beltLogistics';
    const controller = pipe ? 'pipe_admission' : 'log_admission';
    const itemId = pipe ? 'item_liquid_water' : 'item_iron_ore';
    const itemName = pipe ? 'Sauberes Wasser' : 'Ferrium-Erz';
    const label = pipe ? 'Erlaubter Stoff' : 'Erlaubtes Item';
    const branch = pipe ? 'pipe_splitter' : 'log_splitter';
    const name = pipe ? 'Rohr' : 'Band';
    const seconds = pipe ? 4 : 16;
    const capacity = pipe ? 120 : 30;
    const rule = page.getByTestId('controller-rule');
    const summary = page.getByTestId('transport-section-summary');

    await page.getByTestId(`category-${category}`).click();
    await page.getByTestId(`tool-${controller}`).click();
    await page.keyboard.press('Shift+r');
    const outlet = await cellPoint(page, 27, 30);
    await page.mouse.move(outlet.x, outlet.y);
    await expect(rule).toContainText('Kein Filter · Kein eingestelltes Limit');
    await page.mouse.click(outlet.x, outlet.y);
    await page.keyboard.press('Escape');
    await page.mouse.click(outlet.x, outlet.y);
    const inspector = page.getByTestId('inspector');
    await inspector.locator('summary').filter({ hasText: 'Ports' }).click();
    await inspector.getByLabel(label).selectOption(itemId);
    const limit = inspector.getByLabel('Mengenlimit (Einheiten/min)');
    await limit.fill('12');
    await limit.press('Enter');
    await expect(rule).toContainText(`Nur ${itemName} · Limit: 12/min`);

    const drawingTool = page.getByTestId(`tool-${medium}_straight_1x1`);
    const travel = page.getByTestId(`${medium}-travel-hint`);
    await drawingTool.click();
    const start = await cellPoint(page, 28, 30);
    const end = await cellPoint(page, 35, 30);
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(end.x, end.y);
    await expect(travel).toHaveText(
      `Rechnerisch ${seconds} s · 8 ${name}felder (28, 30) → (35, 30) · Ende offen`,
    );
    await expect(rule).toContainText(`Nur ${itemName} · Limit: 12/min`);
    await page.mouse.up();
    await page.keyboard.press('Escape');
    await clickCell(page, 32, 30);
    await expect(summary).toContainText(`rechnerisch ${seconds} s`);
    await expect(summary).toContainText(`${name}kapazität: ${capacity}`);
    await expect(summary).not.toContainText('12 Einheiten/min');

    await drawingTool.click();
    await zoomAtJunction(page, 32, 30);
    const junction = await cellPoint(page, 32, 30);
    const south = await cellPoint(page, 32, 31);
    await page.mouse.move(junction.x, junction.y);
    await page.mouse.down();
    await page.mouse.move(south.x, south.y);
    await expectJunctionPreview(page, 32, 30, 'S');
    await expect(travel).toHaveText(
      `Rechnerisch ${pipe ? '0,5' : '2'} s · 1 ${name}feld (32, 31) → (32, 31) · Ende offen`,
    );
    await page.mouse.up();
    await expect
      .poll(async () => (await entityAt(page, 32, 30))?.typeId)
      .toBe(branch);
    await page.keyboard.press('Escape');
    await clickCell(page, 32, 31);
    await expect(summary).toContainText('Start verbunden · Ende offen');
    await expect(summary).toContainText('Simuliert: Nicht gestartet');
    await page.evaluate(() => window.__planner!.simAdvance(59_999));
    await expect(summary).toContainText('Simuliert: Messung pausiert');
    await page.evaluate(() => window.__planner!.simAdvance(1));
    await expect(summary).toContainText(
      'Simuliert: 0 Einheiten/min im Schnitt seit Start',
    );
  });
}

for (const medium of ['belt', 'pipe'] as const) {
  test(`labels open and connected ${medium} ends`, async ({ page }) => {
    await openPlanner(page);
    await expect(page.getByTestId('active-plan')).toHaveText('Mein Plan');
    await selectWuling(page);
    const pipe = medium === 'pipe';
    const refinery = pipe ? 'furnance_1_liquid' : 'furnance_1';
    const category = pipe ? 'pipeLogistics' : 'beltLogistics';
    const travel = page.getByTestId(`${medium}-travel-hint`);
    const summary = page.getByTestId('transport-section-summary');
    const error = page.getByTestId('placement-hint');

    await page.getByTestId('category-basicProduction').click();
    await page.getByTestId(`tool-${refinery}`).click();
    if (!pipe) await page.keyboard.press('Shift+r');
    await clickCell(page, 35, 30);
    await expect
      .poll(async () => (await entityAt(page, 34, 29))?.typeId)
      .toBe(refinery);
    await page.getByTestId(`category-${category}`).click();
    const tool = page.getByTestId(`tool-${medium}_straight_1x1`);
    await tool.click();
    await zoomAtJunction(page, 32, 30);

    const start = await cellPoint(page, 31, 30);
    const free = await cellPoint(page, 32, 30);
    const target = await cellPoint(page, 34, 30);
    const adjacent = await cellPoint(page, 33, 30);

    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(free.x, free.y);
    await expect(travel).toContainText('(31, 30) → (32, 30) · Ende offen');
    await page.mouse.up();
    await page.keyboard.press('Escape');
    await clickCell(page, 31, 30);
    await expect(summary).toContainText('(31, 30) → (32, 30)');
    await expect(summary).toContainText('Start offen · Ende offen');
    await page.keyboard.press('Control+z');

    await tool.click();
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(adjacent.x, adjacent.y);
    const connected = '(31, 30) → (33, 30) · Ende verbunden';
    await expect(travel).toContainText(connected);
    await page.mouse.move(target.x, target.y);
    await expect(travel).toContainText(connected);
    await expect(error).toHaveCount(0);
    await page.mouse.up();
    await expect
      .poll(async () => Object.values((await connections(page)) ?? {}).flat())
      .toEqual([pipe ? 7 : 1]);
    await page.keyboard.press('Escape');
    await clickCell(page, 31, 30);
    await expect(summary).toContainText('(31, 30) → (33, 30)');
    await expect(summary).toContainText('Start offen · Ende verbunden');

    await tool.click();
    const wrongStart = await cellPoint(page, 35, 27);
    const wrongFace = await cellPoint(page, 35, 29);
    await page.mouse.move(wrongStart.x, wrongStart.y);
    await page.mouse.down();
    await page.mouse.move(wrongFace.x, wrongFace.y);
    await expect(error).toBeVisible();
    await expect(travel).toHaveCount(0);
    await page.mouse.up();
    expect(await entityAt(page, 35, 27)).toBeUndefined();
  });
}

for (const role of ['splitter', 'converger'] as const) {
  test(`marks the new pipe ${role} port before release`, async ({ page }) => {
    await openPlanner(page);
    await expect(page.getByTestId('active-plan')).toHaveText('Mein Plan');
    await selectWuling(page);
    await page.getByTestId('category-pipeLogistics').click();
    await page.getByTestId('tool-pipe_straight_1x1').click();
    await dragCells(page, 30, 30, 34, 30);
    await zoomAtJunction(page, 32, 30);
    const splitting = role === 'splitter';
    const start = await cellPoint(page, 32, splitting ? 30 : 29);
    const end = await cellPoint(page, 32, splitting ? 31 : 30);

    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(end.x, end.y);
    await expectJunctionPreview(page, 32, 30, splitting ? 'S' : 'N');
    const y = splitting ? 31 : 29;
    const status = splitting ? 'offen' : 'verbunden';
    await expect(page.getByTestId('pipe-travel-hint')).toHaveText(
      `Rechnerisch 0,5 s · 1 Rohrfeld (32, ${y}) → (32, ${y}) · Ende ${status}`,
    );
    expect((await entityAt(page, 32, 30))?.typeId).toBe('pipe_straight_1x1');
    await page.mouse.up();
    await expect
      .poll(async () => (await entityAt(page, 32, 30))?.typeId)
      .toBe(`pipe_${role}`);
  });
}

for (const medium of ['belt', 'pipe'] as const) {
  test(`marks only the new ${medium} bridge lane`, async ({ page }) => {
    await openPlanner(page);
    await expect(page.getByTestId('active-plan')).toHaveText('Mein Plan');
    await selectWuling(page);
    const category = medium === 'pipe' ? 'pipeLogistics' : 'beltLogistics';
    await page.getByTestId(`category-${category}`).click();
    const type = `tool-${medium}_straight_1x1`;
    await page.getByTestId(type).click();
    await dragCells(page, 30, 30, 34, 30);
    await zoomAtJunction(page, 32, 30);
    const start = await cellPoint(page, 32, 29);
    const end = await cellPoint(page, 32, 31);
    const newLane = await cellPoint(page, 32, 29.68);
    const oldLane = await cellPoint(page, 31.6, 30);
    const colors = () => canvasColors(page, [newLane, oldLane]);

    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(end.x, end.y);
    await expect.poll(async () => (await colors())[0]).toEqual(highlight);
    expect((await colors())[1]).not.toEqual(highlight);
    await page.mouse.up();
    await expect
      .poll(() => entityAt(page, 32, 30))
      .toMatchObject({
        lanes: [
          { from: 'W', to: 'E' },
          { from: 'N', to: 'S' },
        ],
      });
    const previewColor = async () => (await colors())[0];
    await expect.poll(previewColor).not.toEqual(highlight);
  });
}

test('selects a built pipe section through its bridge track and stops at a controller', async ({
  page,
}) => {
  await openPlanner(page);
  await expect(page.getByTestId('active-plan')).toHaveText('Mein Plan');
  await selectWuling(page);
  await page.getByTestId('category-pipeLogistics').click();
  await page.getByTestId('tool-pipe_admission').click();
  await page.keyboard.press('Shift+r');
  await clickCell(page, 36, 30);
  await expect
    .poll(() => entityAt(page, 36, 30))
    .toMatchObject({ typeId: 'pipe_admission', rotation: 270 });

  await page.getByTestId('tool-pipe_straight_1x1').click();
  await dragCells(page, 28, 30, 35, 30);
  await dragCells(page, 37, 30, 40, 30);
  await dragCells(page, 32, 27, 32, 33);
  const bridge = await entityAt(page, 32, 30);
  expect(bridge?.lanes).toHaveLength(2);
  await page.keyboard.press('Escape');

  const summary = page.getByTestId('transport-section-summary');
  await clickCell(page, 31, 30);
  await expect(summary).toHaveText(
    'Rohrstrecke (28, 30) → (35, 30) · 8 Rohrfelder · rechnerisch 4 s · Rohrkapazität: 120 Einheiten/min · Start offen · Ende verbunden · Simuliert: Nicht gestartet',
  );
  await clickCell(page, 32, 30);
  await expect(summary).toHaveCount(0);
  await clickCell(page, 32, 28);
  await expect(summary).toHaveText(
    'Rohrstrecke (32, 27) → (32, 33) · 7 Rohrfelder · rechnerisch 3,5 s · Rohrkapazität: 120 Einheiten/min · Start offen · Ende offen · Simuliert: Nicht gestartet',
  );
  await clickCell(page, 38, 30);
  await expect(summary).toHaveText(
    'Rohrstrecke (37, 30) → (40, 30) · 4 Rohrfelder · rechnerisch 2 s · Rohrkapazität: 120 Einheiten/min · Start verbunden · Ende offen · Simuliert: Nicht gestartet',
  );
  await clickCell(page, 41, 31);
  await expect(summary).toHaveCount(0);

  await clickCell(page, 31, 30);
  await expect(summary).toContainText('8 Rohrfelder');
  const crossing = await cellPoint(page, 32, 30);
  await page.mouse.move(crossing.x, crossing.y);
  await page.mouse.wheel(0, -2000);
  await expect
    .poll(
      async () =>
        (await cellPoint(page, 32, 30)).x - (await cellPoint(page, 31, 30)).x,
    )
    .toBeCloseTo(48);
  const horizontal = await cellPoint(page, 30, 30);
  const vertical = await cellPoint(page, 32, 28);
  const rgb = await canvasColors(page, [horizontal, vertical]);
  expect(rgb[0]).toEqual(highlight);
  expect(rgb[1]).not.toEqual(highlight);
});

test('selects built band sections across a bridge and below a crossing pipe', async ({
  page,
}) => {
  await openPlanner(page);
  await expect(page.getByTestId('active-plan')).toHaveText('Mein Plan');
  await selectWuling(page);
  await page.getByTestId('category-beltLogistics').click();
  await page.getByTestId('tool-log_admission').click();
  await page.keyboard.press('Shift+r');
  await clickCell(page, 36, 30);
  await expect
    .poll(() => entityAt(page, 36, 30))
    .toMatchObject({ typeId: 'log_admission', rotation: 270 });

  await page.getByTestId('tool-belt_straight_1x1').click();
  await dragCells(page, 28, 30, 35, 30);
  await dragCells(page, 37, 30, 40, 30);
  await dragCells(page, 32, 27, 32, 33);
  expect(await entityAt(page, 32, 30)).toMatchObject({
    typeId: 'log_connector',
    lanes: [
      { from: 'W', to: 'E' },
      { from: 'N', to: 'S' },
    ],
  });

  await page.getByTestId('category-pipeLogistics').click();
  await page.getByTestId('tool-pipe_straight_1x1').click();
  await dragCells(page, 34, 27, 34, 33);
  await page.keyboard.press('Escape');

  const summary = page.getByTestId('transport-section-summary');
  await clickCell(page, 34, 30);
  await expect(summary).toHaveText(
    'Rohrstrecke (34, 27) → (34, 33) · 7 Rohrfelder · rechnerisch 3,5 s · Rohrkapazität: 120 Einheiten/min · Start offen · Ende offen · Simuliert: Nicht gestartet',
  );
  await clickCell(page, 31, 30);
  await expect(summary).toHaveText(
    'Bandstrecke (28, 30) → (35, 30) · 8 Bandfelder · rechnerisch 16 s · Bandkapazität: 30 Einheiten/min · Start offen · Ende verbunden · Simuliert: Nicht gestartet',
  );
  await clickCell(page, 32, 30);
  await expect(summary).toHaveCount(0);
  await clickCell(page, 32, 28);
  await expect(summary).toHaveText(
    'Bandstrecke (32, 27) → (32, 33) · 7 Bandfelder · rechnerisch 14 s · Bandkapazität: 30 Einheiten/min · Start offen · Ende offen · Simuliert: Nicht gestartet',
  );
  await clickCell(page, 38, 30);
  await expect(summary).toHaveText(
    'Bandstrecke (37, 30) → (40, 30) · 4 Bandfelder · rechnerisch 8 s · Bandkapazität: 30 Einheiten/min · Start verbunden · Ende offen · Simuliert: Nicht gestartet',
  );
});

for (const [
  controller,
  category,
  machine,
  machineCategory,
  x,
  y,
  wrong,
  expected,
] of [
  [
    'log_admission',
    'beltLogistics',
    'grinder_1',
    'basicProduction',
    35,
    33,
    2,
    0,
  ],
  [
    'pipe_admission',
    'pipeLogistics',
    'liquid_purifier_1',
    'advancedManufacturing',
    33,
    37,
    1,
    270,
  ],
] as const) {
  test(`snaps ${controller} directly to an isolated Wuling machine port`, async ({
    page,
  }) => {
    await openPlanner(page);
    await selectWuling(page);
    await page.getByTestId(`category-${machineCategory}`).click();
    await page.getByTestId(`tool-${machine}`).click();
    const offset = controller === 'log_admission' ? 1 : 2;
    await clickCell(page, 34 + offset, 34 + offset);
    await expect
      .poll(() => entityAt(page, 34, 34))
      .toMatchObject({ typeId: machine, rotation: 0 });
    await page.keyboard.press('Escape');
    await page.getByTestId(`category-${category}`).click();
    await page.getByTestId(`tool-${controller}`).click();
    for (let turn = 0; turn < wrong; turn++) await page.keyboard.press('r');
    await clickCell(page, x, y);
    await expect
      .poll(() => entityAt(page, x, y))
      .toMatchObject({
        typeId: controller,
        rotation: expected,
      });
  });
}

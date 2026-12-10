import { expect, test, type Page } from '@playwright/test';

async function openPlanner(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('planner-canvas')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => Boolean(window.__planner)))
    .toBe(true);
}

async function point(page: Page, x: number, y: number) {
  const result = await page.evaluate(
    ({ x, y }) => window.__planner?.cellToScreen(x, y),
    { x, y },
  );
  if (!result) throw new Error('Planner test interface is unavailable');
  return result;
}

async function clickCell(page: Page, x: number, y: number) {
  const cursor = await point(page, x, y);
  await page.mouse.click(cursor.x, cursor.y);
}

async function dragCells(
  page: Page,
  x: number,
  y: number,
  toX: number,
  toY: number,
) {
  const start = await point(page, x, y);
  const end = await point(page, toX, toY);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 4 });
  await page.mouse.up();
}

async function placeRefinery(page: Page) {
  await page.keyboard.press('4');
  await page.getByTestId('tool-furnance_1').click();
  await clickCell(page, 16, 14);
}

const entities = (page: Page) =>
  page.evaluate(() => window.__planner?.getState().layout.entities ?? []);

test('selects two buildings with Shift drag, pastes a rotated group, and undoes it together', async ({
  page,
}) => {
  await openPlanner(page);
  await placeRefinery(page);
  await page.getByTestId('tool-grinder_1').click();
  await clickCell(page, 23, 14);
  await page.keyboard.press('Escape');
  const before = await entities(page);
  const inspector = page.getByRole('complementary', { name: 'Inspektor' });

  await page.keyboard.down('Shift');
  await dragCells(page, 14, 12, 24, 16);
  await page.keyboard.up('Shift');
  await expect(inspector.getByText('2 ausgewählt')).toBeVisible();
  await expect(
    inspector.getByText('Veredelungseinheit', { exact: true }),
  ).toBeVisible();
  await expect(
    inspector.getByText('Zerkleinerungseinheit', { exact: true }),
  ).toBeVisible();

  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  const target = await point(page, 26, 24);
  await page.mouse.move(target.x, target.y);
  await page.keyboard.press('r');
  expect(await entities(page)).toEqual(before);
  await clickCell(page, 26, 24);
  expect((await entities(page)).slice(-2)).toMatchObject([
    { typeId: 'furnance_1', x: 25, y: 20, rotation: 90 },
    { typeId: 'grinder_1', x: 25, y: 27, rotation: 90 },
  ]);
  await page.keyboard.press('Control+z');
  expect(await entities(page)).toEqual(before);
});

test('drags a selected refinery and belt as a group and restores both with Undo', async ({
  page,
}) => {
  await openPlanner(page);
  await placeRefinery(page);
  await page.keyboard.press('b');
  await dragCells(page, 16, 16, 16, 19);
  await page.keyboard.press('Escape');
  const before = await entities(page);
  expect(before).toHaveLength(6);

  await clickCell(page, 16, 14);
  await page.keyboard.down('Shift');
  await dragCells(page, 15, 16, 17, 19);
  await page.keyboard.up('Shift');
  const inspector = page.getByRole('complementary', { name: 'Inspektor' });
  await expect(inspector.getByText('5 ausgewählt')).toBeVisible();
  await expect(
    inspector.getByText('1 von 6 verbunden', { exact: true }),
  ).toBeVisible();

  const cameraBefore = await point(page, 16, 14);
  await dragCells(page, 25, 30, 29, 32);
  expect((await point(page, 16, 14)).x).toBeGreaterThan(cameraBefore.x);
  await expect(inspector.getByText('5 ausgewählt')).toBeVisible();
  expect(await entities(page)).toEqual(before);

  await dragCells(page, 16, 14, 24, 23);
  expect(await entities(page)).toEqual(
    before.map((entity) =>
      entity.typeId === 'sp_hub_1'
        ? entity
        : { ...entity, x: entity.x + 8, y: entity.y + 9 },
    ),
  );
  await page.keyboard.press('Control+z');
  expect(await entities(page)).toEqual(before);
});

test('moves an unselected building on drag, supports M and Delete, and opens the shortcut help', async ({
  page,
}) => {
  await openPlanner(page);
  await placeRefinery(page);
  await page.keyboard.press('Escape');
  const inspector = page.getByRole('complementary', { name: 'Inspektor' });
  await dragCells(page, 16, 14, 20, 14);
  expect((await entities(page))[1]).toMatchObject({
    typeId: 'furnance_1',
    x: 19,
    y: 13,
  });

  await page.keyboard.press('m');
  await clickCell(page, 18, 15);
  expect((await entities(page))[1]).toMatchObject({ x: 17, y: 14 });
  await page.keyboard.press('Delete');
  expect(await entities(page)).toHaveLength(1);
  await expect(inspector).toBeHidden();

  await clickCell(page, 10, 10);
  await expect(inspector.getByText('Haupt-PAC')).toBeVisible();

  await page.keyboard.press('?');
  const help = page.getByRole('dialog', { name: 'Tastenübersicht' });
  await expect(help).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(help).toBeHidden();
  await expect(inspector.getByText('Haupt-PAC')).toBeVisible();
});

test('moves the main PAC with drag and M and shows notices for Delete and Copy', async ({
  page,
}) => {
  await openPlanner(page);
  await dragCells(page, 10, 10, 16, 12);
  expect(await entities(page)).toMatchObject([
    { typeId: 'sp_hub_1', x: 11, y: 7 },
  ]);
  await page.keyboard.press('m');
  await clickCell(page, 18, 14);
  const moved = await entities(page);
  expect(moved).toMatchObject([{ typeId: 'sp_hub_1', x: 13, y: 9 }]);

  await page.keyboard.press('Delete');
  const deletion = page.getByText('Haupt-PAC kann nicht gelöscht werden', {
    exact: true,
  });
  await expect(deletion).toBeVisible();
  expect(await entities(page)).toEqual(moved);
  await page.keyboard.press('Control+c');
  const copy = page.getByText('Haupt-PAC gibt es nur einmal', { exact: true });
  await expect(copy).toBeVisible();
  expect(await entities(page)).toEqual(moved);
  await expect(copy).toBeHidden();
  await page.keyboard.press('Control+z');
  expect(await entities(page)).toMatchObject([
    { typeId: 'sp_hub_1', x: 11, y: 7 },
  ]);
});

test('rotates a selected refinery and its ports in place and undoes the turn', async ({
  page,
}) => {
  await openPlanner(page);
  await placeRefinery(page);
  await page.keyboard.press('Escape');
  const before = await entities(page);
  await clickCell(page, 16, 14);
  const inspector = page.getByRole('complementary', { name: 'Inspektor' });
  await inspector.locator('summary').filter({ hasText: 'Ports' }).click();
  await expect(inspector.getByText('Eingang Norden 1 · Frei')).toBeVisible();
  await expect(inspector.getByText('Ausgang Süden 1 · Frei')).toBeVisible();

  await page.keyboard.press('r');
  await expect(inspector.getByText('Eingang Osten 1 · Frei')).toBeVisible();
  await expect(inspector.getByText('Ausgang Westen 1 · Frei')).toBeVisible();
  expect((await entities(page))[1]).toMatchObject({
    x: 15,
    y: 13,
    rotation: 90,
  });

  await page.keyboard.press('Control+z');
  await expect(inspector.getByText('Eingang Norden 1 · Frei')).toBeVisible();
  await expect(inspector.getByText('Ausgang Süden 1 · Frei')).toBeVisible();
  expect(await entities(page)).toEqual(before);
});

test('rotates a move preview with M and while dragging before committing the position', async ({
  page,
}) => {
  await openPlanner(page);
  await placeRefinery(page);
  await page.keyboard.press('Escape');
  await clickCell(page, 16, 14);
  const before = await entities(page);

  await page.keyboard.press('m');
  const target = await point(page, 19, 22);
  await page.mouse.move(target.x, target.y);
  await page.keyboard.press('Shift+r');
  expect(await entities(page)).toEqual(before);
  await clickCell(page, 19, 22);
  const afterMove = await entities(page);
  expect(afterMove[1]).toMatchObject({ x: 18, y: 21, rotation: 270 });

  await page.mouse.down();
  const dragTarget = await point(page, 24, 24);
  await page.mouse.move(dragTarget.x, dragTarget.y);
  await page.keyboard.press('r');
  expect(await entities(page)).toEqual(afterMove);
  await page.mouse.up();
  expect((await entities(page))[1]).toMatchObject({
    x: 23,
    y: 23,
    rotation: 0,
  });
  await page.keyboard.press('Control+z');
  expect(await entities(page)).toEqual(afterMove);
});

test('shows the reason when an in-place rotation would reach the border strip', async ({
  page,
}) => {
  await openPlanner(page);
  await page.keyboard.press('5');
  await page.getByTestId('tool-winder_1').click();
  await clickCell(page, 24, 6);
  await page.keyboard.press('Escape');
  const before = await entities(page);
  expect(before[1]).toMatchObject({ typeId: 'winder_1', y: 5, rotation: 0 });
  await clickCell(page, 24, 6);
  await page.keyboard.press('r');
  await expect(page.getByRole('status')).toHaveText(
    'Drehen nicht möglich: Nur Logistik im Randstreifen',
  );
  expect(await entities(page)).toEqual(before);
});

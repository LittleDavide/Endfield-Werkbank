import { expect, test } from '@playwright/test';
import { tokens } from '../apps/web/theme/tokens';

test('draws oriented belt treads, a raised crossing and distinct junction symbols', async ({
  page,
}, testInfo) => {
  const east = { from: 'W', to: 'E' };
  const south = { from: 'N', to: 'S' };
  const tiles = [
    ['belt_straight_1x1', 20, 20, [east]],
    ['log_connector', 21, 20, [east, south]],
    ['belt_straight_1x1', 21, 19, [south]],
    ['belt_straight_1x1', 21, 21, [south]],
    ['belt_straight_1x1', 22, 20, [{ from: 'W', to: 'S' }]],
    ['log_splitter', 22, 21],
    ['log_converger', 24, 21],
  ] as const;
  await page.goto('/');
  await expect(page.getByTestId('active-plan')).toHaveText('Mein Plan');
  await page.getByRole('button', { name: 'Plan', exact: true }).click();
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: 'JSON importieren' }).click(),
  ]);
  await chooser.setFiles({
    name: 'Bandprobe.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        schemaVersion: 2,
        dataVersion: 'fixture',
        transfers: [],
        regions: [
          {
            id: 'tal-iv',
            sites: [
              {
                id: 'valley4_protocol_core',
                entities: tiles.map(([typeId, x, y, lanes], i) => ({
                  id: String(i),
                  typeId,
                  x,
                  y,
                  rotation: 0,
                  lanes,
                })),
              },
            ],
          },
        ],
      }),
    ),
  });
  await expect(page.getByTestId('active-plan')).toHaveText('Bandprobe');
  await expect.poll(() => page.evaluate(() => !!window.__planner)).toBe(true);
  const point = (x: number, y: number) =>
    page.evaluate(({ x, y }) => window.__planner!.cellToScreen(x, y), { x, y });
  const center = await point(22, 20);
  await page.mouse.move(center.x, center.y);
  await page.mouse.wheel(0, -2000);
  await expect
    .poll(async () => (await point(21, 20)).x - (await point(20, 20)).x)
    .toBeCloseTo(48);
  await page.mouse.move(0, 0);
  const origin = await point(20, 19);
  const png = await page.screenshot({
    path: testInfo.outputPath('Bandprobe.png'),
    clip: {
      x: Math.round(origin.x - 24),
      y: Math.round(origin.y - 24),
      width: 240,
      height: 144,
    },
  });
  await testInfo.attach('Bandprobe', { body: png, contentType: 'image/png' });
  // Sample the tread, direction chevrons, raised deck and outgoing junction arms.
  const samples = [
    [24, 65, tokens['category-logistics']],
    [36, 71, tokens.surface],
    [72, 61, tokens['bridge-deck']],
    [72, 85, tokens.text],
    [108, 119, tokens['port-out']],
    [216, 129, tokens['port-in']],
  ] as const;
  const colors = await page.evaluate(
    async ({ base64, samples }) => {
      const bitmap = await createImageBitmap(
        await (await fetch('data:image/png;base64,' + base64)).blob(),
      );
      const ctx = new OffscreenCanvas(240, 144).getContext('2d')!;
      ctx.drawImage(bitmap, 0, 0);
      return samples.map(([x, y]) =>
        Array.from(ctx.getImageData(x, y, 1, 1).data.slice(0, 3)),
      );
    },
    { base64: png.toString('base64'), samples },
  );
  const rgb = (color: string) =>
    color
      .slice(1)
      .match(/../g)!
      .map((channel) => parseInt(channel, 16));
  expect(colors).toEqual(samples.map(([, , color]) => rgb(color)));
});

import { expect, test } from '@playwright/test';
import { tokens } from '../apps/web/theme/tokens';

test('warns on an unpowered refinery and toggles the mast overlay', async ({
  page,
}) => {
  await page.goto('/');
  const canvas = page.getByTestId('planner-canvas');
  await expect(canvas).toBeVisible();
  await expect.poll(() => page.evaluate(() => !!window.__planner)).toBe(true);
  const pointAt = (x: number, y: number) =>
    page.evaluate(({ x, y }) => window.__planner!.cellToScreen(x, y), { x, y });
  const clickCell = async (x: number, y: number) => {
    const point = await pointAt(x, y);
    await page.mouse.click(point.x, point.y);
  };
  const cropAt = async (x: number, y: number) => {
    const point = await pointAt(x, y);
    return page.screenshot({
      clip: {
        x: Math.floor(point.x) - 4,
        y: Math.floor(point.y) - 4,
        width: 8,
        height: 8,
      },
    });
  };
  const warningPainted = async () => {
    const screenshot = await cropAt(26, 24);
    return page.evaluate(
      async ({ png, color }) => {
        const image = await createImageBitmap(
          await (await fetch(`data:image/png;base64,${png}`)).blob(),
        );
        const ctx = new OffscreenCanvas(image.width, image.height).getContext(
          '2d',
        )!;
        ctx.drawImage(image, 0, 0);
        const data = ctx.getImageData(0, 0, image.width, image.height).data;
        const [r, g, b] = color
          .match(/[a-f0-9]{2}/gi)!
          .map((channel) => parseInt(channel, 16));
        return data.some(
          (value, index) =>
            index % 4 === 0 &&
            value === r &&
            data[index + 1] === g &&
            data[index + 2] === b,
        );
      },
      { png: screenshot.toString('base64'), color: tokens.warn },
    );
  };
  const count = page.getByTestId('status-power');
  const inspector = page.getByRole('complementary', { name: 'Inspektor' });
  await page.getByTestId('category-basicProduction').click();
  await page.getByTestId('tool-furnance_1').click();
  await clickCell(25, 25);
  await page.keyboard.press('Escape');
  await clickCell(25, 25);
  await expect(count).toHaveText('Unversorgt 1');
  await expect(inspector).toContainText('Nicht versorgt');
  await expect(canvas).toHaveAttribute('aria-description', /1 unversorgte/);
  await expect.poll(warningPainted).toBe(true);

  const background = await cropAt(20, 21);
  await page.getByTestId('category-resourcePower').click();
  await page.getByTestId('tool-power_diffuser_1').click();
  await expect(canvas).toHaveAttribute(
    'aria-description',
    /Stromabdeckung eingeblendet/,
  );
  const ghost = await pointAt(20, 25);
  await page.mouse.move(ghost.x, ghost.y);
  await expect.poll(() => cropAt(20, 21)).not.toEqual(background);
  await clickCell(20, 25);
  await page.keyboard.press('Escape');
  await clickCell(25, 25);
  await expect(count).toHaveText('Unversorgt 0');
  await expect(inspector).toContainText('Versorgt durch Strommast');
  await expect(canvas).toHaveAttribute(
    'aria-description',
    /Stromabdeckung ausgeblendet/,
  );
  await expect.poll(warningPainted).toBe(false);

  await page.keyboard.press('p');
  await expect(canvas).toHaveAttribute(
    'aria-description',
    /Stromabdeckung eingeblendet/,
  );
  await expect.poll(() => cropAt(20, 21)).not.toEqual(background);
  await page.keyboard.press('p');
  await expect(canvas).toHaveAttribute(
    'aria-description',
    /Stromabdeckung ausgeblendet/,
  );
  await expect.poll(() => cropAt(20, 21)).toEqual(background);
  await clickCell(20, 25);
  await expect(canvas).toHaveAttribute(
    'aria-description',
    /Stromabdeckung eingeblendet/,
  );
  await page.keyboard.press('Delete');
  await expect(count).toHaveText('Unversorgt 1');
  await expect(canvas).toHaveAttribute('aria-description', /1 unversorgte/);
  await expect.poll(warningPainted).toBe(true);
});

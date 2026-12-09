import type { Graphics } from 'pixi.js';
import type { SiteBounds } from '../domain/placement';
import { tokens } from '../theme/tokens';

const MAJOR_INTERVAL = 10;

export function drawGrid(grid: Graphics, site: SiteBounds, cellSize: number) {
  const { width, height, border } = site;
  const coreWidth = width - 2 * border;
  const coreHeight = height - 2 * border;

  grid.clear();
  grid.rect(0, 0, width, height).fill(tokens['board-edge']);
  grid.rect(border, border, coreWidth, coreHeight).fill(tokens['board-core']);
  drawLines(grid, width, height, false);
  grid.stroke({ color: tokens['grid-line'], width: 1 / cellSize });
  drawLines(grid, width, height, true);
  grid.stroke({ color: tokens['grid-major'], width: 1.5 / cellSize });
  grid.beginPath();
  grid.rect(border, border, coreWidth, coreHeight).stroke({
    color: tokens.accent,
    width: 2 / cellSize,
  });
}

function drawLines(
  grid: Graphics,
  width: number,
  height: number,
  major: boolean,
) {
  grid.beginPath();

  for (let x = 0; x <= width; x += 1) {
    if (major === (x % MAJOR_INTERVAL === 0 || x === width)) {
      grid.moveTo(x, 0).lineTo(x, height);
    }
  }

  for (let y = 0; y <= height; y += 1) {
    if (major === (y % MAJOR_INTERVAL === 0 || y === height)) {
      grid.moveTo(0, y).lineTo(width, y);
    }
  }
}

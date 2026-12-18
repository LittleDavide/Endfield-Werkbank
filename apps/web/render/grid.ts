import type { Graphics } from 'pixi.js';
import type { SiteBounds } from '../../../packages/engine/domain/placement';
import { tokens } from '../theme/tokens';

const MAJOR_INTERVAL = 10;

export function drawGrid(grid: Graphics, site: SiteBounds, cellSize: number) {
  const { width, height, border, pipeMargin: margin = 0 } = site;
  const coreWidth = width - 2 * border;
  const coreHeight = height - 2 * border;

  grid.clear();
  if (margin) {
    grid
      .rect(-margin, -margin, width + 2 * margin, height + 2 * margin)
      .fill(tokens['surface-alt']);
  }
  grid.rect(0, 0, width, height).fill(tokens['board-edge']);
  grid.rect(border, border, coreWidth, coreHeight).fill(tokens['board-core']);
  drawLines(grid, width, height, false, margin);
  grid.stroke({ color: tokens['grid-line'], width: 1 / cellSize });
  drawLines(grid, width, height, true, margin);
  grid.stroke({ color: tokens['grid-major'], width: 1.5 / cellSize });
  if (margin) {
    grid
      .beginPath()
      .rect(0, 0, width, height)
      .stroke({ color: tokens['pipe-track'], width: 2 / cellSize });
  }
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
  margin: number,
) {
  grid.beginPath();

  for (let x = -margin; x <= width + margin; x += 1) {
    if (major === (x % MAJOR_INTERVAL === 0 || x === width)) {
      grid.moveTo(x, -margin).lineTo(x, height + margin);
    }
  }

  for (let y = -margin; y <= height + margin; y += 1) {
    if (major === (y % MAJOR_INTERVAL === 0 || y === height)) {
      grid.moveTo(-margin, y).lineTo(width + margin, y);
    }
  }
}

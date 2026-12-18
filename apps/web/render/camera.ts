import type { Cell } from '../../../packages/engine/domain/geometry';

export interface Point {
  x: number;
  y: number;
}

export interface Viewport {
  width: number;
  height: number;
}

export interface Camera extends Point {
  cellSize: number;
}

const MAX_CELL_SIZE = 48;

export function fitCamera(
  viewport: Viewport,
  board: Viewport & { pipeMargin?: number },
): Camera {
  const extra = 2 * (board.pipeMargin ?? 0);
  const cellSize = Math.max(
    0.01,
    Math.min(
      (viewport.width - 2) / (board.width + extra),
      (viewport.height - 2) / (board.height + extra),
    ),
  );

  return {
    x: (viewport.width - board.width * cellSize) / 2,
    y: (viewport.height - board.height * cellSize) / 2,
    cellSize,
  };
}

export function screenToCell(camera: Camera, point: Point): Cell {
  return {
    x: Math.floor((point.x - camera.x) / camera.cellSize),
    y: Math.floor((point.y - camera.y) / camera.cellSize),
  };
}

export function cellToScreen(camera: Camera, cell: Cell): Point {
  return {
    x: camera.x + (cell.x + 0.5) * camera.cellSize,
    y: camera.y + (cell.y + 0.5) * camera.cellSize,
  };
}

export function zoomAt(
  camera: Camera,
  point: Point,
  delta: number,
  fittedCellSize: number,
): Camera {
  const cellSize = Math.min(
    Math.max(fittedCellSize, MAX_CELL_SIZE),
    Math.max(fittedCellSize / 2, camera.cellSize * Math.exp(-delta * 0.002)),
  );
  const ratio = cellSize / camera.cellSize;

  return {
    x: point.x - (point.x - camera.x) * ratio,
    y: point.y - (point.y - camera.y) * ratio,
    cellSize,
  };
}

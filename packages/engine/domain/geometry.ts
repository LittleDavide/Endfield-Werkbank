export type Rotation = 0 | 90 | 180 | 270;

export interface Cell {
  x: number;
  y: number;
}

export interface Footprint {
  width: number;
  height: number;
}

export type CellRectangle = Cell & Footprint;

export interface PositionedFootprint extends Cell, Footprint {
  rotation: Rotation;
}

export function cellKey({ x, y }: Cell) {
  return `${x},${y}`;
}

export function sameCell(first: Cell, second: Cell) {
  return first.x === second.x && first.y === second.y;
}

export function cellRectangle(first: Cell, second: Cell): CellRectangle {
  return {
    x: Math.min(first.x, second.x),
    y: Math.min(first.y, second.y),
    width: Math.abs(first.x - second.x) + 1,
    height: Math.abs(first.y - second.y) + 1,
  };
}

export function rotateBy(rotation: Rotation, turn: Rotation | -90): Rotation {
  return ((rotation + turn + 360) % 360) as Rotation;
}

export function rotateFootprint(
  width: number,
  height: number,
  rotation: Rotation,
): Footprint {
  return rotation === 90 || rotation === 270
    ? { width: height, height: width }
    : { width, height };
}

export function cellsOf(entity: PositionedFootprint): Cell[] {
  const { width, height } = rotateFootprint(
    entity.width,
    entity.height,
    entity.rotation,
  );
  const cells: Cell[] = [];

  for (let row = 0; row < height; row += 1) {
    for (let column = 0; column < width; column += 1) {
      cells.push({ x: entity.x + column, y: entity.y + row });
    }
  }

  return cells;
}

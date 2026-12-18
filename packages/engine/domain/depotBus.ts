import {
  rotateFootprint,
  type Cell,
  type CellRectangle,
  type Footprint,
  type Rotation,
} from './geometry';
import { rotateSide, type Port } from './ports';

type Side = Port['side'];
const sides: Side[] = ['N', 'E', 'S', 'W'];

export type BusTile = CellRectangle & { typeId: string; seed: boolean };
export type BusDock = Footprint & {
  ports: readonly Pick<Port, 'side'>[];
  busDock: readonly string[];
};

function touches(a: CellRectangle, b: CellRectangle, side: Side) {
  const overlapsX = a.x < b.x + b.width && a.x + a.width > b.x;
  const overlapsY = a.y < b.y + b.height && a.y + a.height > b.y;
  switch (side) {
    case 'N':
      return a.y === b.y + b.height && overlapsX;
    case 'E':
      return a.x + a.width === b.x && overlapsY;
    case 'S':
      return a.y + a.height === b.y && overlapsX;
    case 'W':
      return a.x === b.x + b.width && overlapsY;
  }
}

export function connectDepotBus(tiles: readonly BusTile[]): readonly BusTile[] {
  const connected = new Set(tiles.filter(({ seed }) => seed));
  for (const tile of connected) {
    for (const neighbor of tiles) {
      if (
        !connected.has(neighbor) &&
        sides.some((side) => touches(tile, neighbor, side))
      ) {
        connected.add(neighbor);
      }
    }
  }
  return [...connected];
}

export function touchesDepotBus(
  footprint: Footprint,
  cell: Cell,
  rotation: Rotation,
  bus: readonly BusTile[],
) {
  const rect = {
    ...cell,
    ...rotateFootprint(footprint.width, footprint.height, rotation),
  };
  return bus.some((tile) => sides.some((side) => touches(rect, tile, side)));
}

export function docksAtDepotBus(
  building: BusDock,
  cell: Cell,
  rotation: Rotation,
  bus: readonly BusTile[],
) {
  const port = building.ports[0];
  if (!port) return false;
  const side = rotateSide(rotateSide(port.side, 180), rotation);
  const rect = {
    ...cell,
    ...rotateFootprint(building.width, building.height, rotation),
  };
  return bus.some(
    (tile) =>
      building.busDock.includes(tile.typeId) && touches(rect, tile, side),
  );
}

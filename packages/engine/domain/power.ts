import {
  rotateFootprint,
  type Cell,
  type CellRectangle,
  type Footprint,
  type Rotation,
} from './geometry';
import type { PlacedEntity } from './placement';

interface PowerDefinition extends Footprint {
  power?: number;
  powerRange?: CellRectangle;
}

type Position = Cell & { rotation: Rotation };

export function powerArea(
  position: Position,
  definition: PowerDefinition,
): CellRectangle | undefined {
  const range = definition.powerRange;
  return range && placeRange(position, definition, range);
}

export function placeRange(
  position: Position,
  footprint: Footprint,
  range: CellRectangle,
): CellRectangle {
  const { x, y, width, height } = range;
  const { width: bodyWidth, height: bodyHeight } = footprint;
  const rotated = rotateFootprint(width, height, position.rotation);
  switch (position.rotation) {
    case 0:
      return { x: position.x + x, y: position.y + y, ...rotated };
    case 90:
      return {
        x: position.x + bodyHeight - y - height,
        y: position.y + x,
        ...rotated,
      };
    case 180:
      return {
        x: position.x + bodyWidth - x - width,
        y: position.y + bodyHeight - y - height,
        ...rotated,
      };
    case 270:
      return {
        x: position.x + y,
        y: position.y + bodyWidth - x - width,
        ...rotated,
      };
  }
}

function intersects(a: CellRectangle, b: CellRectangle) {
  return (
    a.x < b.x + b.width &&
    b.x < a.x + a.width &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height
  );
}

export interface PowerCoverage {
  areas: ReadonlyMap<string, CellRectangle>;
  supplied: ReadonlyMap<string, CellRectangle>;
  unpowered: ReadonlyMap<string, CellRectangle>;
}

export function resolvePowerCoverage(
  entities: readonly PlacedEntity[],
  definitions: ReadonlyMap<string, PowerDefinition>,
  invalid?: { has(id: string): boolean },
): PowerCoverage {
  const areas = new Map<string, CellRectangle>();
  const consumers = new Map<string, CellRectangle>();
  for (const entity of entities) {
    const definition = definitions.get(entity.typeId);
    if (!definition) continue;
    if (definition.powerRange && !invalid?.has(entity.id)) {
      areas.set(entity.id, powerArea(entity, definition)!);
    }
    if ((definition.power ?? 0) > 0) {
      const { x, y, rotation } = entity;
      consumers.set(entity.id, {
        x,
        y,
        ...rotateFootprint(definition.width, definition.height, rotation),
      });
    }
  }

  const supplied = new Map<string, CellRectangle>();
  const unpowered = new Map<string, CellRectangle>();
  const ranges = [...areas.values()];
  for (const [id, bounds] of consumers) {
    const target = ranges.some((area) => intersects(area, bounds))
      ? supplied
      : unpowered;
    target.set(id, bounds);
  }
  return { areas, supplied, unpowered };
}

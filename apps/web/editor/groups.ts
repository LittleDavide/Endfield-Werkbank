import {
  rotateBy,
  rotateFootprint,
  type Cell,
  type Footprint,
  type Rotation,
} from '../../../packages/engine/domain/geometry';
import {
  anchorAtCursor,
  type PlacedEntity,
} from '../../../packages/engine/domain/placement';
import { rotateSide } from '../../../packages/engine/domain/ports';

export type GroupPosition = Omit<PlacedEntity, 'id'>;

interface EntityGroup<T extends GroupPosition> extends Footprint {
  center: Cell;
  entities: readonly T[];
}

export type ClipboardGroup = EntityGroup<GroupPosition> & {
  conduitLinks?: readonly (readonly [
    inletIndex: number,
    outletIndex: number,
  ])[];
};

export function copyGroup(
  entities: readonly PlacedEntity[],
  buildings: ReadonlyMap<string, Footprint>,
): ClipboardGroup {
  const indices = new Map(entities.map(({ id }, index) => [id, index]));
  const conduitLinks: [number, number][] = [];
  const copies = entities.map(
    ({ x, y, typeId, rotation, lanes, config }, index) => {
      const { conduitOutletId, ...settings } = config ?? {};
      const outlet =
        conduitOutletId === undefined
          ? undefined
          : indices.get(conduitOutletId);
      if (outlet !== undefined) conduitLinks.push([index, outlet]);
      return {
        x,
        y,
        typeId,
        rotation,
        lanes: lanes?.map((lane) => ({ ...lane })),
        ...(Object.keys(settings).length && {
          config: {
            ...settings,
            ...(settings.portItems && { portItems: { ...settings.portItems } }),
          },
        }),
      };
    },
  );
  return {
    ...measureGroup(copies, buildings),
    ...(conduitLinks.length && { conduitLinks }),
  };
}

export function measureGroup<T extends GroupPosition>(
  entities: readonly T[],
  buildings: ReadonlyMap<string, Footprint>,
): EntityGroup<T> {
  const left = Math.min(...entities.map(({ x }) => x));
  const top = Math.min(...entities.map(({ y }) => y));
  let right = left;
  let bottom = top;
  const relative = entities.map((entity) => {
    const { x, y, typeId, rotation } = entity;
    const building = buildings.get(typeId)!;
    const { width, height } = rotateFootprint(
      building.width,
      building.height,
      rotation,
    );
    right = Math.max(right, x + width);
    bottom = Math.max(bottom, y + height);
    return {
      ...entity,
      x: x - left,
      y: y - top,
    };
  });
  const width = right - left;
  const height = bottom - top;
  // Match the paste origin so the same center cell is kept when dimensions swap.
  const center = {
    x: left + Math.floor((width - 1) / 2),
    y: top + Math.floor((height - 1) / 2),
  };
  return { width, height, center, entities: relative };
}

export function positionGroup<T extends GroupPosition>(
  group: EntityGroup<T>,
  buildings: ReadonlyMap<string, Footprint>,
  cursor: Cell,
  turn: Rotation,
): T[] {
  const anchor = anchorAtCursor(cursor, group, turn);
  return group.entities.map((entity) => {
    const building = buildings.get(entity.typeId)!;
    const size = rotateFootprint(
      building.width,
      building.height,
      entity.rotation,
    );
    const offset = rotateOffset(entity, size, group, turn);
    return {
      ...entity,
      x: anchor.x + offset.x,
      y: anchor.y + offset.y,
      rotation: rotateBy(entity.rotation, turn),
      lanes: entity.lanes?.map(({ from, to }) => ({
        from: rotateSide(from, turn),
        to: rotateSide(to, turn),
      })),
    };
  });
}

function rotateOffset(
  { x, y }: Cell,
  size: Footprint,
  group: Footprint,
  turn: Rotation,
): Cell {
  switch (turn) {
    case 0:
      return { x, y };
    case 90:
      return { x: group.height - y - size.height, y: x };
    case 180:
      return {
        x: group.width - x - size.width,
        y: group.height - y - size.height,
      };
    case 270:
      return { x: y, y: group.width - x - size.width };
  }
}

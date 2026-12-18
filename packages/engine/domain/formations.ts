import type { BuildingDefinition } from '../data/schema';
import type { CellRectangle } from './geometry';
import type { PlacedEntity } from './placement';
import { placeRange } from './power';

export function groupFormationRows(
  entities: readonly PlacedEntity[],
  buildings: ReadonlyMap<string, BuildingDefinition>,
) {
  const rows = new Map<
    string,
    { area: CellRectangle; L: string[]; T: string[]; E: string[] }
  >();
  for (const entity of entities) {
    const mode = entity.config?.formation;
    const type = buildings.get(entity.typeId);
    if (!mode || !type?.formationRanges) continue;
    for (const range of type.formationRanges) {
      const area = placeRange(entity, type, range);
      const key = JSON.stringify(area);
      const row = rows.get(key) ?? { area, L: [], T: [], E: [] };
      row[mode].push(entity.id);
      rows.set(key, row);
    }
  }
  return [...rows.values()].map(({ area, L, T, E }) => ({
    area,
    kind:
      E.length || (L.length && L.length === T.length)
        ? ('E' as const)
        : L.length && T.length
          ? ('gemischt' as const)
          : L.length
            ? ('L' as const)
            : ('T' as const),
    projectors: [...L, ...T, ...E],
    layers: { L: L.length, T: T.length, E: E.length },
  }));
}

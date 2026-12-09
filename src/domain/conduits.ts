import type { BuildingDefinition } from '../data/schema';
import type { PlacedEntity } from './placement';

/** A pair never leaves the supplied site's entity list. Ambiguous imports are ignored. */
export function conduitPairs(
  entities: readonly PlacedEntity[],
  definitions: ReadonlyMap<string, Pick<BuildingDefinition, 'conduitEnd'>>,
): ReadonlyMap<string, PlacedEntity> {
  const byId = new Map(entities.map((entity) => [entity.id, entity]));
  const claims = new Map<string, string[]>();
  for (const inlet of entities) {
    const target = inlet.config?.conduitOutletId;
    if (!target || definitions.get(inlet.typeId)?.conduitEnd !== 'inlet')
      continue;
    const outlet = byId.get(target);
    if (!outlet || definitions.get(outlet.typeId)?.conduitEnd !== 'outlet')
      continue;
    const users = claims.get(target) ?? [];
    users.push(inlet.id);
    claims.set(target, users);
  }
  const pairs = new Map<string, PlacedEntity>();
  for (const [outletId, inletIds] of claims) {
    if (inletIds.length === 1) pairs.set(inletIds[0]!, byId.get(outletId)!);
  }
  return pairs;
}

/** The visual companion is not part of the selection or its editor commands. */
export function selectedConduitPartner(
  entities: readonly PlacedEntity[],
  definitions: ReadonlyMap<string, Pick<BuildingDefinition, 'conduitEnd'>>,
  selectedIds: readonly string[],
  issues: ReadonlyMap<string, unknown>,
): PlacedEntity | undefined {
  const [id] = selectedIds;
  if (selectedIds.length !== 1 || !id || issues.has(id)) return;
  const selected = entities.find((entity) => entity.id === id);
  if (!selected) return;
  const end = definitions.get(selected.typeId)?.conduitEnd;
  if (!end) return;
  const valid = entities.filter((entity) => !issues.has(entity.id));
  const pairs = conduitPairs(valid, definitions);
  if (end === 'inlet') return pairs.get(id);
  return valid.find((entity) => pairs.get(entity.id)?.id === id);
}

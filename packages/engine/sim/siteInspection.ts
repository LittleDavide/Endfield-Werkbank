import type { PlannerFixture } from '../data/schema';
import { unknownBuilding } from '../data/unknownBuilding';
import { inspectLimitedLayout } from '../domain/buildLimits';
import {
  createSiteInfrastructure,
  type PlacedEntity,
} from '../domain/placement';

export interface SiteLayoutInput {
  model: PlannerFixture;
  // In plan order: it decides which of two entities is the invalid one.
  entities: readonly PlacedEntity[];
}

// The valid entities of the sites of one region, shared by the simulation and
// everything that reports on it. The order of `layouts` has no effect on the
// selection, and the results keep it.
export function inspectSites(layouts: readonly SiteLayoutInput[]) {
  const order = ({ model }: SiteLayoutInput) => model.buildLimits?.order ?? 0;
  let used = {};
  const inspected = new Map(
    layouts
      .toSorted((a, b) => order(a) - order(b))
      .map((layout) => {
        const site = inspectWith(layout, used);
        used = site.used;
        return [layout, site] as const;
      }),
  );
  return layouts.map((layout) => inspected.get(layout)!);
}

function inspectWith(
  { model, entities }: SiteLayoutInput,
  used: Readonly<Record<string, number>>,
) {
  const definitions = new Map(
    model.buildings.map((building) => [building.id, building]),
  );
  const unknown = new Set<string>();
  for (const { typeId } of entities) {
    if (definitions.has(typeId)) continue;
    definitions.set(typeId, unknownBuilding(typeId));
    unknown.add(typeId);
  }
  const infrastructure = createSiteInfrastructure(
    model.infrastructure ?? [],
    definitions,
    model.fixedEntities,
  );
  return {
    model,
    entities,
    definitions,
    unknown,
    ...inspectLimitedLayout(
      model.site,
      entities,
      definitions,
      unknown,
      infrastructure,
      model.buildLimits,
      used,
    ),
  };
}

export function inspectSite(
  model: PlannerFixture,
  entities: readonly PlacedEntity[],
) {
  return inspectSites([{ model, entities }])[0]!;
}

export type SiteInspection = ReturnType<typeof inspectSite>;

import type { PlannerFixture } from '../data/schema';
import { unknownBuilding } from '../data/unknownBuilding';
import { applyBuildLimits } from '../domain/buildLimits';
import {
  createSiteInfrastructure,
  inspectLayout,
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
  const inspected = layouts.map(({ model, entities }) => {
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
    );
    return {
      model,
      entities,
      definitions,
      unknown,
      fixedBus: infrastructure.bus,
      ...inspectLayout(
        model.site,
        entities,
        definitions,
        unknown,
        infrastructure,
      ),
    };
  });
  let used = {};
  for (const site of inspected.toSorted(
    (a, b) =>
      (a.model.buildLimits?.order ?? 0) - (b.model.buildLimits?.order ?? 0),
  )) {
    const limited = applyBuildLimits(
      {
        limits: site.model.buildLimits,
        entities: site.entities,
        issues: site.issues,
        buildings: site.definitions,
        fixedBus: site.fixedBus,
      },
      used,
    );
    site.issues = limited.issues;
    used = limited.used;
  }
  return inspected;
}

export function inspectSite(
  model: PlannerFixture,
  entities: readonly PlacedEntity[],
) {
  return inspectSites([{ model, entities }])[0]!;
}

export type SiteInspection = ReturnType<typeof inspectSite>;

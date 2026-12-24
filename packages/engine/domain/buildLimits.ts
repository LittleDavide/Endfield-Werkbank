import { touchesDepotBus } from './depotBus';
import { rotateFootprint } from './geometry';
import {
  classifyBusPlacement,
  inspectLayout,
  layoutDepotBus,
  type createSiteInfrastructure,
  type EntityIssue,
  type PlacedEntity,
  type PlacementBuilding,
} from './placement';

type Counts = Readonly<Record<string, number>>;

export interface BuildLimits {
  // Position of the site in its data package. Earlier sites are served first.
  order: number;
  site: Counts;
  region: Counts;
}

export interface BuildLimitRule {
  typeId: string;
  limit: number;
  scope: 'site' | 'region';
}

export function buildLimitRules(limits?: BuildLimits): BuildLimitRule[] {
  return (['site', 'region'] as const).flatMap((scope) =>
    Object.entries(limits?.[scope] ?? {}).map(([typeId, limit]) => ({
      typeId,
      limit,
      scope,
    })),
  );
}

// The rule a number of buildings breaks. `peers` are those on the other sites
// of the region. For a new placement every built entity counts.
export function exceededBuildLimit(
  rules: readonly BuildLimitRule[],
  typeId: string,
  local: number,
  peers = 0,
) {
  return rules.find(
    (rule) =>
      rule.typeId === typeId &&
      local + (rule.scope === 'region' ? peers : 0) > rule.limit,
  );
}

// How many of a building a new placement has to make room for on one site:
// every built one, valid or not, unless the site can never take that building.
export function reservedCount(
  entities: readonly Pick<PlacedEntity, 'typeId'>[],
  typeId: string,
  building: { unavailable?: string } | undefined,
) {
  return building?.unavailable
    ? 0
    : entities.reduce(
        (total, entity) => total + Number(entity.typeId === typeId),
        0,
      );
}

export interface LimitedSite {
  limits?: BuildLimits;
  // Plan order, which is the order of placement on one site.
  entities: readonly PlacedEntity[];
  // What is invalid without any build limit.
  issues: ReadonlyMap<string, EntityIssue>;
  buildings: ReadonlyMap<string, PlacementBuilding>;
  fixedBus: Parameters<typeof layoutDepotBus>[0];
}

// Picks the entities of one site that fit into the build limits, after the
// sites before it used `used` of the regional ones. Only otherwise valid
// entities take up a limit.
export function applyBuildLimits(site: LimitedSite, used: Counts = {}) {
  const issues = new Map(site.issues);
  const nextUsed: Record<string, number> = { ...used };
  const rules = buildLimitRules(site.limits);
  // Bus ports carry the segments, so they are picked first. Whatever loses its
  // connection with them takes up no segment limit.
  const rank = (typeId: string) => {
    const role = site.buildings.get(typeId)?.busRole;
    return role === 'seed' ? 0 : role === 'segment' ? 1 : 2;
  };
  const typeIds = [...new Set(rules.map(({ typeId }) => typeId))].sort(
    (a, b) => rank(a) - rank(b),
  );
  for (const typeId of typeIds) {
    const peers = used[typeId] ?? 0;
    const candidates = site.entities.filter(
      (entity) => entity.typeId === typeId && !issues.has(entity.id),
    );
    let allowed = 0;
    while (
      allowed < candidates.length &&
      !exceededBuildLimit(rules, typeId, allowed + 1, peers)
    )
      allowed += 1;
    if (rules.some((rule) => rule.typeId === typeId && rule.scope === 'region'))
      nextUsed[typeId] = peers + allowed;
    if (allowed === candidates.length) continue;

    const rule = exceededBuildLimit(rules, typeId, allowed + 1, peers)!;
    const building = site.buildings.get(typeId)!;
    const kept =
      building.busRole === 'segment'
        ? connectedSegments(site, issues, candidates, allowed)
        : new Set(candidates.slice(0, allowed));
    for (const entity of candidates) {
      if (kept.has(entity)) continue;
      issues.set(entity.id, {
        kind: 'build-limit',
        scope: rule.scope,
        limit: rule.limit,
        typeId,
        name: building.name,
      });
    }
    if (building.busRole) excludeDetached(site, issues);
  }
  return { issues, used: nextUsed as Counts };
}

// A segment only takes up a slot if it hangs on the bus: again and again the
// first one in plan order that touches the bus built so far.
function connectedSegments(
  { entities, buildings, fixedBus }: LimitedSite,
  issues: ReadonlyMap<string, EntityIssue>,
  candidates: readonly PlacedEntity[],
  allowed: number,
) {
  const open = new Set(candidates);
  const bus = [
    ...layoutDepotBus(
      fixedBus,
      entities.filter((entity) => !issues.has(entity.id) && !open.has(entity)),
      buildings,
    ),
  ];
  const kept = new Set<PlacedEntity>();
  while (kept.size < allowed) {
    const next = [...open].find((entity) =>
      touchesDepotBus(
        buildings.get(entity.typeId)!,
        entity,
        entity.rotation,
        bus,
      ),
    );
    if (!next) break;
    const { width, height } = buildings.get(next.typeId)!;
    open.delete(next);
    kept.add(next);
    bus.push({
      x: next.x,
      y: next.y,
      typeId: next.typeId,
      seed: false,
      ...rotateFootprint(width, height, next.rotation),
    });
  }
  return kept;
}

// A site's entities without everything that breaks a rule or a build limit,
// and the depot bus that the remaining ones carry. `used` counts the regional
// limits that earlier sites have taken up.
export function inspectLimitedLayout(
  site: Parameters<typeof inspectLayout>[0],
  entities: readonly PlacedEntity[],
  buildings: Parameters<typeof inspectLayout>[2],
  unknownTypes: ReadonlySet<string>,
  infrastructure: ReturnType<typeof createSiteInfrastructure>,
  limits: BuildLimits | undefined,
  used?: Counts,
) {
  const structural = inspectLayout(
    site,
    entities,
    buildings,
    unknownTypes,
    infrastructure,
  );
  const limited = applyBuildLimits(
    {
      limits,
      entities,
      issues: structural.issues,
      buildings,
      fixedBus: infrastructure.bus,
    },
    used,
  );
  // Excluded entities no longer carry the depot bus.
  const bus =
    limited.issues.size === structural.issues.size
      ? structural.bus
      : layoutDepotBus(
          infrastructure.bus,
          entities.filter(({ id }) => !limited.issues.has(id)),
          buildings,
        );
  return {
    occupied: structural.occupied,
    issues: limited.issues,
    bus,
    used: limited.used,
  };
}

function excludeDetached(
  { entities, buildings, fixedBus }: LimitedSite,
  issues: Map<string, EntityIssue>,
) {
  const bus = layoutDepotBus(
    fixedBus,
    entities.filter(({ id }) => !issues.has(id)),
    buildings,
  );
  for (const entity of entities) {
    if (issues.has(entity.id)) continue;
    const result = classifyBusPlacement(
      buildings.get(entity.typeId)!,
      entity,
      entity.rotation,
      bus,
    );
    if (result.kind !== 'valid') issues.set(entity.id, result);
  }
}

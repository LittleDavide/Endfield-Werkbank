import {
  classifyBusPlacement,
  layoutDepotBus,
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
    let admitted = 0;
    let excluded = false;
    for (const entity of site.entities) {
      if (entity.typeId !== typeId || issues.has(entity.id)) continue;
      const rule = exceededBuildLimit(rules, typeId, admitted + 1, peers);
      if (!rule) {
        admitted += 1;
        continue;
      }
      excluded = true;
      issues.set(entity.id, {
        kind: 'build-limit',
        scope: rule.scope,
        limit: rule.limit,
        typeId,
        name: site.buildings.get(typeId)!.name,
      });
    }
    if (rules.some((rule) => rule.typeId === typeId && rule.scope === 'region'))
      nextUsed[typeId] = peers + admitted;
    if (excluded && site.buildings.get(typeId)?.busRole)
      excludeDetached(site, issues);
  }
  return { issues, used: nextUsed as Counts };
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

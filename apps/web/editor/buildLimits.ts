import data from '../../../data/modeler-build-limits.json';

type Counts = Readonly<Record<string, number>>;
const rules: Readonly<
  Record<string, { region: Counts; sites: Readonly<Record<string, Counts>> }>
> = data;

// This is the fully upgraded planning envelope, not the user's save-game state.
export function buildLimits(regionId: string, siteId: string) {
  const rule = Object.hasOwn(rules, regionId) ? rules[regionId] : undefined;
  return Object.entries(rule?.sites[siteId] ?? {}).map(([typeId, limit]) => ({
    typeId,
    limit,
    scope: 'site' as const,
  }));
}

export function regionalBuildLimits(regionId: string) {
  const rule = Object.hasOwn(rules, regionId) ? rules[regionId] : undefined;
  return Object.entries(rule?.region ?? {}).map(([typeId, limit]) => ({
    typeId,
    limit,
    scope: 'region' as const,
  }));
}

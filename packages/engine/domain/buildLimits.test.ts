import { expect, it } from 'vitest';
import {
  applyBuildLimits,
  buildLimitRules,
  type LimitedSite,
} from './buildLimits';
import type { EntityIssue, PlacementBuilding } from './placement';

const base = { width: 1, height: 1, allowsBorder: true };
const buildings = new Map<string, PlacementBuilding>([
  ['forge', { ...base, name: 'Forge' }],
  ['port', { ...base, name: 'Port', busRole: 'seed' }],
  ['segment', { ...base, name: 'Segment', busRole: 'segment' }],
]);

function site(
  types: readonly string[],
  limits: Partial<Record<'site' | 'region', Record<string, number>>>,
  issues: [string, EntityIssue][] = [],
): LimitedSite {
  return {
    limits: { order: 0, site: {}, region: {}, ...limits },
    entities: types.map((typeId, x) => ({
      id: `${typeId}-${x}`,
      typeId,
      x,
      y: 0,
      rotation: 0,
    })),
    issues: new Map(issues),
    buildings,
    fixedBus: [],
  };
}

it('takes the regional limit in plan order, after the earlier sites', () => {
  const forges = site(['forge', 'forge', 'forge'], { region: { forge: 3 } });
  const result = applyBuildLimits(forges, { forge: 1 });
  expect([...result.issues]).toEqual([
    ['forge-2', expect.objectContaining({ kind: 'build-limit', limit: 3 })],
  ]);
  expect(result.used).toEqual({ forge: 3 });
});

it('keeps an otherwise invalid building from taking up the limit', () => {
  const forges = site(['forge', 'forge', 'forge'], { region: { forge: 2 } }, [
    ['forge-0', { kind: 'outside' }],
  ]);
  const result = applyBuildLimits(forges);
  expect([...result.issues]).toEqual([['forge-0', { kind: 'outside' }]]);
  expect(result.used).toEqual({ forge: 2 });
});

it('drops what hangs on an excluded bus port before counting segments', () => {
  // port, segment, segment, gap, port, segment: the second port is excluded.
  const bus = site(['port', 'segment', 'segment', 'gap', 'port', 'segment'], {
    site: { port: 1, segment: 3 },
  });
  const entities = bus.entities.filter(({ typeId }) => typeId !== 'gap');
  const result = applyBuildLimits({ ...bus, entities });
  expect([...result.issues].map(([id, { kind }]) => `${id}:${kind}`)).toEqual([
    'port-4:build-limit',
    'segment-5:depot-bus',
  ]);
});

it('lists site rules before regional ones', () => {
  expect(
    buildLimitRules({ order: 0, site: { port: 2 }, region: { forge: 16 } }),
  ).toEqual([
    { typeId: 'port', limit: 2, scope: 'site' },
    { typeId: 'forge', limit: 16, scope: 'region' },
  ]);
  expect(buildLimitRules()).toEqual([]);
});

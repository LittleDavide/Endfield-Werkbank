import { expect, it } from 'vitest';
import data from '../../../data/packs/wuling.json';
import { fromPackSites } from '../data/fromPack';
import { inspectSite } from './siteInspection';
import { compileTopology } from './topology';

const [main] = fromPackSites(data);

it('keeps the first of two overlapping machines in plan order, not by ID', () => {
  const entities = ['forge-b', 'forge-a'].map((id, i) => ({
    id,
    typeId: 'xiranite_oven_1',
    x: 25 + i,
    y: 25 + i,
    rotation: 0 as const,
  }));
  expect([...inspectSite(main, entities).issues.keys()]).toEqual(['forge-a']);
  expect(compileTopology(entities, main).nodes.map(({ id }) => id)).toEqual([
    'forge-b',
  ]);
});

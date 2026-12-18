import { expect, it } from 'vitest';
import talIv from '../../../data/packs/tal-iv.json';
import wuling from '../../../data/packs/wuling.json';
import { fromPack, fromPackSites } from './fromPack';
import { talIvFixture } from './fixtures/tal-iv-m1';
import {
  createPlan,
  exportPlan,
  importPlan,
  parsePlan,
  updatePlanSite,
  withPipeMargin,
} from './plan';
import type { PlacedEntity } from '../domain/placement';

const fixture = talIvFixture;
const entities: PlacedEntity[] = [
  { ...fixture.fixedEntities[0]!, x: 42, y: 35, rotation: 90 },
  {
    id: 'bridge',
    typeId: 'bridge',
    x: 12,
    y: 12,
    rotation: 90,
    lanes: [
      { from: 'N', to: 'S' },
      { from: 'E', to: 'W' },
    ],
  },
  { id: 'splitter', typeId: 'splitter', x: 13, y: 12, rotation: 180 },
  { id: 'converger', typeId: 'converger', x: 14, y: 12, rotation: 270 },
  {
    id: 'unknown',
    typeId: 'future-machine',
    x: 15,
    y: 12,
    rotation: 90,
    lanes: [{ from: 'W', to: 'N' }],
  },
];

it('round-trips transport lanes, junctions, the moved and rotated PAC, and an unknown type', () => {
  const plan = updatePlanSite(createPlan(fixture), fixture, entities);
  expect(importPlan(exportPlan(plan), fixture)).toEqual(plan);
});

it('explains invalid JSON, invalid fields, and unknown schema versions', () => {
  expect(() => importPlan('not JSON', fixture)).toThrow(/JSON/);
  expect(() => parsePlan({ schemaVersion: 2, dataVersion: 4 })).toThrow(
    /Plandatei/,
  );
  expect(() =>
    parsePlan({ ...createPlan(fixture), schemaVersion: 42 }),
  ).toThrow(/Schema-Version 42/);
});

it('rejects a duplicate unique type on the same site and identifies it by name', () => {
  const duplicate = updatePlanSite(createPlan(fixture), fixture, [
    entities[0]!,
    { ...entities[0]!, id: 'another', x: 53 },
  ]);
  expect(() => importPlan(exportPlan(duplicate), fixture)).toThrow(
    /Haupt-PAC.*einmal/,
  );
});

it('round-trips decimal transfers and rejects items absent from either package', () => {
  const source = fromPack(talIv);
  const other = fromPack(wuling);
  const plan = createPlan(source, [other]);
  const transfer = {
    id: 'ore',
    fromRegion: source.region.id,
    toRegion: other.region.id,
    itemId: 'item_originium_ore',
    perMinute: 2.5,
  };
  expect(
    importPlan(exportPlan({ ...plan, transfers: [transfer] }), source, [other])
      .transfers,
  ).toEqual([transfer]);
  const invalid = { ...transfer, itemId: 'item_gas_xiranite_enr_heng' };
  expect(() =>
    importPlan(exportPlan({ ...plan, transfers: [invalid] }), source, [other]),
  ).toThrow(/beiden Regionen/);
  expect(() => parsePlan({ ...plan, transfers: [transfer, transfer] })).toThrow(
    /Transfer-IDs/,
  );
});

it('rejects old v1 plan files without changing the current v2 JSON contract', () => {
  const current = createPlan(fixture);
  const file = exportPlan(current);
  expect(importPlan(file, fixture)).toEqual(current);
  expect(() =>
    importPlan(JSON.stringify({ ...current, schemaVersion: 1 }), fixture),
  ).toThrow('Alte Pläne im Schema 1 werden nicht mehr unterstützt.');
});

it.each([-1, 33, 0.5, '1', null])(
  'rejects invalid plan pipe margin %j',
  (pipeMargin) => {
    expect(() => parsePlan({ ...createPlan(fixture), pipeMargin })).toThrow();
  },
);

it('limits the margin to selectable sites with pipe logistics and leaves source fixtures unchanged', () => {
  const tal = fromPack(talIv);
  expect(withPipeMargin(tal, 32)).toBe(tal);
  for (const model of fromPackSites(wuling)) {
    const bounded = withPipeMargin(model, 32);
    expect(bounded.site.pipeMargin).toBe(
      model.site.factoryPlanning === false ? undefined : 32,
    );
    expect(model.site.pipeMargin).toBeUndefined();
  }
});

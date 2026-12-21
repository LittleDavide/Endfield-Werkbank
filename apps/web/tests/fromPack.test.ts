import { expect, it } from 'vitest';
import pack from '../../../data/packs/tal-iv.json';
import { fromPack } from '../../../packages/engine/data/fromPack';
import {
  createPlan,
  readPlan,
  planSite,
} from '../../../packages/engine/data/plan';
import { createEditor } from '../editor/editor';

it('adapts the main site, ordered palette, transport roles and unavailable devices', () => {
  const model = fromPack(pack);
  expect(model.site).toMatchObject({
    id: 'valley4_protocol_core',
    width: 80,
    height: 80,
    border: 5,
  });
  expect(model.fixedEntities).toEqual([
    expect.objectContaining({ typeId: 'sp_hub_1', x: 5, y: 5 }),
  ]);
  expect(
    model.buildings
      .filter(({ transport }) => transport === 'belt')
      .map(({ id, name }) => [id, name]),
  ).toEqual([['belt_straight_1x1', 'Band']]);
  for (const [id, role] of [
    ['log_connector', 'bridge'],
    ['log_splitter', 'splitter'],
    ['log_converger', 'converger'],
  ]) {
    expect(
      model.buildings.find((building) => building.id === id)?.transport,
    ).toBe(role);
  }
  const production = model.buildings.filter(
    ({ categoryId, placeable }) =>
      categoryId === 'basicProduction' && placeable,
  );
  expect(production.map(({ id }) => id)).toEqual(
    pack.buildings
      .filter(({ id }) => production.some((entry) => entry.id === id))
      .toSorted((a, b) => a.displayOrder - b.displayOrder)
      .map(({ id }) => id),
  );
  for (const id of [
    'dumper_1',
    'miner_4',
    'vaporizer_1',
    'filling_pd_mc_1_liquid',
    'shaper_1_gas',
  ]) {
    expect(
      model.buildings.find((building) => building.id === id),
    ).toMatchObject({ placeable: false, unavailable: 'Wuling', recipes: [] });
    const editor = createEditor(model);
    editor.getState().selectTool(id);
    expect(editor.getState().tool).toBeNull();
    expect(
      editor.getState().execute({
        kind: 'place',
        typeId: id,
        cell: { x: 30, y: 30 },
        rotation: 0,
      }),
    ).toBe(false);
  }
  for (const id of [
    'sp_hub_1',
    'sp_sub_hub_1',
    'log_hongs_bus',
    'log_hongs_bus_source',
  ]) {
    expect(
      model.buildings.find((building) => building.id === id)?.placeable,
    ).toBe(false);
  }
});

it('uses rotated source ports to import both corner belt variants', () => {
  const model = fromPack(pack);
  const plan = createPlan(model);
  planSite(plan, model).entities.push(
    { id: 'cw', typeId: 'belt_turn_cw_1x1', x: 60, y: 60, rotation: 90 },
    { id: 'ccw', typeId: 'belt_turn_ccw_1x1', x: 61, y: 60, rotation: 0 },
  );
  expect(planSite(readPlan(plan, model), model).entities.slice(-2)).toEqual([
    expect.objectContaining({
      typeId: 'belt_straight_1x1',
      lanes: [{ from: 'S', to: 'E' }],
    }),
    expect.objectContaining({
      typeId: 'belt_straight_1x1',
      lanes: [{ from: 'N', to: 'E' }],
    }),
  ]);
});

it('loads invalid positions, duplicates and Wuling devices and recalculates issues after repair', () => {
  const model = fromPack(pack);
  const plan = createPlan(model);
  planSite(plan, model).entities.push(
    { id: 'border', typeId: 'furnance_1', x: 3, y: 30, rotation: 0 },
    { id: 'outside', typeId: 'winder_1', x: 78, y: 25, rotation: 0 },
    {
      id: 'existing-refinery',
      typeId: 'furnance_1',
      x: 25,
      y: 25,
      rotation: 0,
    },
    { id: 'overlap', typeId: 'furnance_1', x: 25, y: 25, rotation: 0 },
    { id: 'wuling', typeId: 'dumper_1', x: 40, y: 18, rotation: 0 },
    { id: 'duplicate', typeId: 'sp_hub_1', x: 66, y: 65, rotation: 0 },
  );
  const loaded = planSite(readPlan(plan, model), model).entities;
  expect(loaded).toEqual(planSite(plan, model).entities);
  const editor = createEditor(model).getState();
  editor.replaceLayout(loaded);
  expect([...editor.getIssues()]).toEqual([
    ['border', { kind: 'border' }],
    ['outside', { kind: 'outside' }],
    ['overlap', { kind: 'overlap', name: 'Raffinerie', typeId: 'furnance_1' }],
    ['wuling', { kind: 'unavailable', reason: 'Wuling' }],
    ['duplicate', { kind: 'unique', name: 'Haupt-PAC', typeId: 'sp_hub_1' }],
  ]);
  editor.selectEntity('border');
  expect(
    editor.execute({ kind: 'move-selection', delta: { x: 3, y: 0 } }),
  ).toBe(true);
  expect(editor.getIssues().has('border')).toBe(false);
  expect(editor.undo()).toBe(false);
  expect(editor.getIssues().has('border')).toBe(false);
  expect(editor.getIssues()).toHaveProperty('size', 4);
});

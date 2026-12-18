import wuling from '../../../data/packs/wuling.json';
import { expect, it } from 'vitest';
import pack from '../../../data/packs/tal-iv.json';
import { fromPack } from '../../../packages/engine/data/fromPack';
import {
  createPlan,
  exportPlan,
  importPlan,
  planSite,
  updatePlanSite,
} from '../../../packages/engine/data/plan';
import { createEditor } from './editor';

it('sets a recipe with undo and retains settings when copied, rotated, moved and saved', () => {
  const model = fromPack(pack);
  const editor = createEditor(model);
  const { execute, selectEntity, copySelection, undo, redo } =
    editor.getState();
  const entities = () => editor.getState().layout.entities;
  const recipeId = 'r_furnace_iron_nugget_from_iron_ore_basic';
  expect(
    execute({
      kind: 'place',
      typeId: 'furnance_1',
      cell: { x: 22, y: 23 },
      rotation: 0,
    }),
  ).toBe(true);
  const id = entities()[1]!.id;
  expect(execute({ kind: 'set-recipe', id, recipeId })).toBe(true);
  expect(entities()[1]!.config?.recipeId).toBe(recipeId);
  expect(undo()).toBe(true);
  expect(entities()[1]!.config).toBeUndefined();
  expect(redo()).toBe(true);
  expect(execute({ kind: 'set-recipe', id, recipeId: 'bad' })).toBe(false);
  selectEntity(id);
  expect(copySelection()).toBe(true);
  expect(
    execute({ kind: 'paste', cursor: { x: 30, y: 30 }, rotation: 90 }),
  ).toBe(true);
  expect(
    execute({ kind: 'move-selection', delta: { x: 1, y: 1 }, rotation: 90 }),
  ).toBe(true);
  const pac = entities()[0]!;
  expect(
    execute({
      kind: 'set-port-item',
      id: pac.id,
      port: 'N:1',
      itemId: 'item_iron_ore',
    }),
  ).toBe(false);
  expect(
    execute({
      kind: 'set-port-item',
      id: pac.id,
      port: 'E:1',
      itemId: 'item_iron_ore',
    }),
  ).toBe(true);
  selectEntity(pac.id);
  expect(
    execute({ kind: 'move-selection', delta: { x: 1, y: 1 }, rotation: 90 }),
  ).toBe(true);
  const loaded = importPlan(
    exportPlan(updatePlanSite(createPlan(model), model, entities())),
    model,
  );
  expect(planSite(loaded, model).entities).toEqual(entities());
  expect(entities()[0]!.config).toEqual({
    portItems: { 'E:1': 'item_iron_ore' },
  });
  expect(entities()[2]).toMatchObject({ rotation: 180, config: { recipeId } });
});

it.each([
  ['pipe_admission', 'item_liquid_water', 'item_iron_ore'],
  ['log_admission', 'item_iron_ore', 'item_liquid_water'],
] as const)(
  '%s edits the filter and limit independently with undo and plan round trip',
  (typeId, allowed, wrongMedium) => {
    const model = fromPack(wuling);
    const editor = createEditor(model);
    const { execute, undo } = editor.getState();
    expect(
      execute({
        kind: 'place',
        typeId,
        cell: { x: 30, y: 30 },
        rotation: 90,
      }),
    ).toBe(true);
    const entity = () => editor.getState().layout.entities.at(-1)!;
    const target = { id: entity().id, port: 'S:0' };
    const filter = (itemId?: string) =>
      execute({ kind: 'set-port-item', ...target, itemId });
    const rate = (perMinute?: number) =>
      execute({ kind: 'set-controller-limit', ...target, perMinute });
    expect(filter(wrongMedium)).toBe(false);
    expect(rate(0)).toBe(false);
    expect(filter(allowed)).toBe(true);
    expect(rate(12.5)).toBe(true);
    const saved = updatePlanSite(
      createPlan(model),
      model,
      editor.getState().layout.entities,
    );
    expect(
      planSite(importPlan(exportPlan(saved), model), model).entities.at(-1)
        ?.config,
    ).toEqual({
      portItems: { 'S:0': allowed },
      portLimits: { 'S:0': 12.5 },
    });
    expect(filter()).toBe(true);
    expect(entity().config).toEqual({ portLimits: { 'S:0': 12.5 } });
    expect(rate()).toBe(true);
    expect(entity().config).toBeUndefined();
    expect(undo()).toBe(true);
    expect(undo()).toBe(true);
    expect(entity().config).toEqual({
      portItems: { 'S:0': allowed },
      portLimits: { 'S:0': 12.5 },
    });
  },
);

it('configures only valid Crucible recipe outputs and preserves the local ports through rotation and JSON', () => {
  const model = fromPack(wuling);
  const editor = createEditor(model);
  const { execute, selectEntity, undo } = editor.getState();
  const entity = () => editor.getState().layout.entities.at(-1)!;
  const dualRecipe =
    'r_chrono_mix_pool_xiranite_waste_liquids_from_liquid_xiranite_and_wastewater_basic';
  const waterRecipe =
    'r_mix_pool_liquid_plant_grass_1_from_powder_and_water_basic';
  const low = 'item_liquid_xiranite_lowpoly';
  const high = 'item_liquid_xiranite_poly';

  expect(
    execute({
      kind: 'place',
      typeId: 'mix_pool_1',
      cell: { x: 34, y: 34 },
      rotation: 0,
    }),
  ).toBe(true);
  const id = entity().id;
  const set = (port: string, itemId?: string) =>
    execute({ kind: 'set-port-item', id, port, itemId });
  expect(set('E:1', low)).toBe(false);
  expect(execute({ kind: 'set-recipe', id, recipeId: dualRecipe })).toBe(true);
  expect(set('W:1', low)).toBe(false);
  expect(set('S:1', low)).toBe(false);
  expect(set('E:1', 'item_liquid_water')).toBe(false);
  expect(set('E:1', high)).toBe(true);
  expect(set('E:3', low)).toBe(true);

  selectEntity(id);
  expect(
    execute({ kind: 'move-selection', delta: { x: 1, y: 0 }, rotation: 90 }),
  ).toBe(true);
  const saved = updatePlanSite(
    createPlan(model),
    model,
    editor.getState().layout.entities,
  );
  const restored = planSite(
    importPlan(exportPlan(saved), model),
    model,
  ).entities.find((entry) => entry.id === id);
  expect(restored).toMatchObject({
    rotation: 90,
    config: { recipeId: dualRecipe, portItems: { 'E:1': high, 'E:3': low } },
  });

  expect(execute({ kind: 'set-recipe', id, recipeId: waterRecipe })).toBe(true);
  expect(entity().config).toEqual({ recipeId: waterRecipe });
  expect(undo()).toBe(true);
  expect(entity().config?.portItems).toEqual({ 'E:1': high, 'E:3': low });
});

it('pairs normal conduit ends on the same site, remaps copied pairs and clears deleted links with undo', () => {
  const model = fromPack(wuling);
  const editor = createEditor(model);
  const { execute, selectEntity, selectEntities, copySelection, undo } =
    editor.getState();
  const entities = () => editor.getState().layout.entities;
  const place = (typeId: string, x: number, y: number) => {
    expect(
      execute({ kind: 'place', typeId, cell: { x, y }, rotation: 0 }),
    ).toBe(true);
    return entities().at(-1)!.id;
  };
  const inlet = place('udpipe_loader_1', 28, 28);
  const outlet = place('udpipe_unloader_1', 39, 28);
  const extra = place('udpipe_loader_1', 27, 42);
  const manifold = place('udpipe_unloader_2', 39, 42);
  const link = (id: string, outletId?: string) =>
    execute({ kind: 'set-conduit-outlet', id, outletId });
  expect(link(inlet, 'unknown')).toBe(false);
  expect(link(inlet, extra)).toBe(false);
  expect(link(inlet, manifold)).toBe(false);
  expect(link(outlet, inlet)).toBe(false);
  expect(link(inlet, outlet)).toBe(true);
  expect(link(extra, outlet)).toBe(false);

  const saved = updatePlanSite(createPlan(model), model, entities());
  const reloaded = planSite(importPlan(exportPlan(saved), model), model);
  expect(
    reloaded.entities.find(({ id }) => id === inlet)?.config?.conduitOutletId,
  ).toBe(outlet);
  selectEntity(inlet);
  expect(copySelection()).toBe(true);
  expect(
    execute({ kind: 'paste', cursor: { x: 57, y: 28 }, rotation: 0 }),
  ).toBe(true);
  expect(entities().at(-1)?.config?.conduitOutletId).toBeUndefined();

  selectEntities([inlet, outlet]);
  expect(
    execute({ kind: 'move-selection', delta: { x: 1, y: 0 }, rotation: 0 }),
  ).toBe(true);
  expect(
    entities().find(({ id }) => id === inlet)?.config?.conduitOutletId,
  ).toBe(outlet);
  expect(copySelection()).toBe(true);
  expect(
    execute({ kind: 'paste', cursor: { x: 62, y: 58 }, rotation: 90 }),
  ).toBe(true);
  const copies = entities().slice(-2);
  expect(
    copies.find(({ typeId }) => typeId === 'udpipe_loader_1')?.config
      ?.conduitOutletId,
  ).toBe(copies.find(({ typeId }) => typeId === 'udpipe_unloader_1')?.id);
  expect(copies.map(({ id }) => id)).not.toContain(outlet);

  selectEntity(outlet);
  expect(execute({ kind: 'delete-selection' })).toBe(true);
  expect(
    entities().find(({ id }) => id === inlet)?.config?.conduitOutletId,
  ).toBeUndefined();
  expect(undo()).toBe(true);
  expect(
    entities().find(({ id }) => id === inlet)?.config?.conduitOutletId,
  ).toBe(outlet);
});

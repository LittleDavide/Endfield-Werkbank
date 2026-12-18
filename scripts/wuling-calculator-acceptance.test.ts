import { expect, test } from 'bun:test';
import pack from '../data/packs/wuling.json';
import { fromPackSites } from '../packages/engine/data/fromPack';
import { createPlan, exportPlan, importPlan, planSite, updatePlanSite } from '../packages/engine/data/plan';
import { createSimulation } from '../packages/engine/sim/simulation';
import { convert } from './wuling-calculator-acceptance';

test('imports the Sandleaf collector recipe from a foreign Wuling plan', () => {
  const model = fromPackSites(pack).find(
    ({ site }) => site.id === 'wuling_protocol_core',
  )!;
  const { width, height, border } = model.site;
  const result = convert(
    {
      id: 'wuling',
      cols: width - 2 * border,
      rows: height - 2 * border,
      buildings: [
        {
          id: 'seed-picking-unit',
          instanceId: 'seed-collector',
          col: 0,
          row: 0,
          rotation: 0,
          config: { recipeId: 'seed-picking-sandleaf' },
        },
      ],
      conveyorLines: [],
      pipeLines: [],
      boundaries: [],
      rawItemYieldsPerMinute: {},
    },
    model,
  );

  expect(result.entities).toHaveLength(1);
  expect(result.entities[0]?.config?.recipeId).toBe(
    'r_seedcol_moss_seed_from_moss_basic',
  );
  expect(result.gaps).toEqual([]);
});

test('preserves the explicit input prefill through the native plan round trip', () => {
  const model = fromPackSites(pack).find(
    ({ site }) => site.id === 'wuling_protocol_core',
  )!;
  const { width, height, border } = model.site;
  const { entities } = convert(
    {
      id: 'wuling',
      cols: width - 2 * border,
      rows: height - 2 * border,
      buildings: [true, false].map((prefill, index) => ({
        id: 'planting-unit',
        instanceId: prefill ? 'prefilled' : 'empty',
        col: index * 10,
        row: 0,
        rotation: 0 as const,
        config: {
          recipeId: 'planting-sandleaf',
          fillInputsToMaxOnSimStart: prefill,
        },
      })),
      conveyorLines: [],
      pipeLines: [],
      boundaries: [],
      rawItemYieldsPerMinute: {},
    },
    model,
  );
  const plan = updatePlanSite(createPlan(model), model, entities);
  const restored = importPlan(exportPlan(plan), model);
  const layouts = [{ model, entities: planSite(restored, model).entities }];
  const [site] = createSimulation(layouts).sites;
  const [coldSite] = createSimulation(layouts, { withoutInitialInputs: true }).sites;
  const node = site!.topology.nodes.find(({ id }) => id === 'prefilled')!;

  expect(node.buffers!.input).toBeGreaterThan(0);
  expect(site!.machines.prefilled?.input).toEqual({
    item_plant_moss_seed_3: node.buffers!.input,
  });
  expect(site!.machines.empty?.input).toEqual({});
  expect(coldSite!.machines.prefilled?.input).toEqual({});
});

test.each([
  ['output:1:0', 'output:7:0'],
  ['output:0:1', 'output:0:7'],
])('imports the PAC outputs %s and %s against their connected terminals', (left, right) => {
  const model = fromPackSites(pack).find(
    ({ site }) => site.id === 'wuling_protocol_core',
  )!;
  const {width, height, border} = model.site;
  const result = convert({
    id: 'wuling',
    cols: width - 2 * border,
    rows: height - 2 * border,
    buildings: [{
      instanceId: 'sub-pac',
      id: 'aic-building',
      col: 70,
      row: 47,
      rotation: 90,
      config: { aicPortItemIds: {[left!]: 'equiranite', [right!]: 'turbidarite'} },
    }],
    conveyorLines: ['47,71> 46,71 >45,71', '47,77> 46,77 >45,77'],
    pipeLines: [],
    boundaries: [],
    rawItemYieldsPerMinute: {},
  }, model);
  expect(result.entities.find(({id}) => id === 'sub-pac')?.config?.portItems).toEqual({
    'W:1': 'item_xiranite_enr_heng',
    'W:7': 'item_xiranite_hui',
  });
  expect(result.gaps).toEqual([]);
});

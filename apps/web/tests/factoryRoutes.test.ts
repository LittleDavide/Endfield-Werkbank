import { expect, it } from 'vitest';
import wuling from '../../../data/packs/wuling.json';
import { fromPack } from '../../../packages/engine/data/fromPack';
import {
  createPlan,
  updatePlanDepot,
  updatePlanSite,
  withPipeMargin,
} from '../../../packages/engine/data/plan';
import { createEditor } from '../editor/editor';
import { straightBelt } from '../../../packages/engine/domain/belts';
import type { PlacedEntity } from '../../../packages/engine/domain/placement';
import type { Port } from '../../../packages/engine/domain/ports';
import {
  belt,
  feed,
  iron,
  model as fixture,
  ore,
  recipeId,
  simulateSite,
  sink,
} from '../../../packages/engine/sim/fixtures';
import {
  connectFactoryRoute,
  optimizeMachineInputs,
} from '../../../packages/engine/sim/factoryRoutes';
import {
  step,
  createSimulation,
} from '../../../packages/engine/sim/simulation';
import {
  calculateFactory,
  type FactoryDetailItems,
} from '../../../packages/engine/sim/calculator';

function path(id: string, points: [number, number][]): PlacedEntity[] {
  const cells = [points[0]!];
  for (const [endX, endY] of points.slice(1)) {
    let [x, y] = cells.at(-1)!;
    while (x !== endX || y !== endY) {
      x += Math.sign(endX - x);
      y += Math.sign(endY - y);
      cells.push([x, y]);
    }
  }
  const side = (
    [x, y]: [number, number],
    [nx, ny]: [number, number],
  ): Port['side'] => (nx > x ? 'E' : nx < x ? 'W' : ny > y ? 'S' : 'N');
  return cells.slice(1, -1).map(([x, y], i) => ({
    ...belt(
      x,
      y,
      side(cells[i + 1]!, cells[i]!),
      side(cells[i + 1]!, cells[i + 2]!),
    ),
    id: `${id}-${i}`,
  }));
}

it('assigns the twin Originium inlets together and leaves the independent Sandblatt belt in place', () => {
  const wulingModel = fromPack(wuling);
  const model = {
    ...wulingModel,
    site: { ...wulingModel.site, border: 0 },
    fixedEntities: [],
    infrastructure: [],
    buildings: [
      ...wulingModel.buildings,
      ...fixture.buildings.filter(({ id }) => id === 'feed' || id === 'sink'),
    ],
  };
  const powder = 'item_originium_powder';
  const raw = 'item_originium_ore';
  const sand = 'item_plant_moss_powder_3';
  const dense = 'item_originium_enr_powder';
  const grinder = model.buildings.find(({ id }) => id === 'grinder_1')!;
  const recipe = grinder.recipes!.find(
    ({ outputs, inputs }) =>
      outputs[0]?.itemId === powder && inputs[0]?.itemId === raw,
  )!.id;
  const left = path('left', [
    [48, 30],
    [48, 33],
    [47, 33],
    [47, 35],
  ]);
  const right = path('right', [
    [52, 30],
    [52, 33],
    [49, 33],
    [49, 34],
    [48, 34],
    [48, 35],
  ]);
  const fixed = path('sand', [
    [50, 27],
    [50, 34],
    [51, 34],
    [51, 35],
  ]);
  const cross = (entity: PlacedEntity) => entity.x === 50 && entity.y === 33;
  const crossing = fixed.find(cross)!;
  const bridge = {
    ...crossing,
    typeId: 'log_connector',
    lanes: [crossing.lanes![0]!, right.find(cross)!.lanes![0]!],
  };
  const entities: PlacedEntity[] = [
    ...[48, 52].flatMap((x, i) => [
      feed(`ore-${i}`, x, 26, raw),
      belt(x, 27),
      {
        id: `grinder-${i}`,
        typeId: grinder.id,
        x: x - 1,
        y: 28,
        rotation: 0 as const,
        config: { recipeId: recipe },
      },
    ]),
    {
      id: 'target',
      typeId: 'thickener_1',
      x: 47,
      y: 35,
      rotation: 0,
      config: {
        recipeId:
          'r_thickener_originium_enr_powder_from_originium_and_moss_powder_basic',
      },
    },
    { id: 'mast', typeId: 'power_diffuser_1', x: 45, y: 29, rotation: 0 },
    feed('sand', 50, 27, sand),
    ...left,
    ...right.filter((entry) => !cross(entry)),
    ...fixed.map((entry) => (cross(entry) ? bridge : entry)),
    belt(51, 39),
    sink('out', 51, 40),
  ];
  const result = optimizeMachineInputs(model, entities, 'target');
  expect(result).toBeDefined();
  expect(result!.before).toEqual({ cells: 13, bends: 6 });
  expect(result!.after).toEqual({ cells: 8, bends: 0 });
  for (const cell of fixed)
    expect(result!.entities.find(({ id }) => id === cell.id)).toMatchObject({
      x: cell.x,
      y: cell.y,
      lanes: expect.arrayContaining(cell.lanes!),
    });
  const run = (layout: PlacedEntity[], ports: string[]) => {
    const start = simulateSite({ entities: layout }, model, {
      depot: { [raw]: 600, [sand]: 600 },
    });
    const middle = step(start, 120_000);
    const end = step(middle, 60_000);
    return {
      inputs: ports.map(
        (port) =>
          end.sites[0]!.portItems.target![port]! -
          middle.sites[0]!.portItems.target![port]!,
      ),
      output: end.depotDeposited[dense]! - middle.depotDeposited[dense]!,
    };
  };
  expect(run(entities, ['N:0', 'N:1', 'N:4'])).toEqual({
    inputs: [30, 30, 30],
    output: 30,
  });
  expect(run(result!.entities, ['N:1', 'N:5', 'N:4'])).toEqual({
    inputs: [30, 30, 30],
    output: 30,
  });
  const plan = updatePlanDepot(
    updatePlanSite(createPlan(model), model, entities),
    model.region.id,
    {
      initialStock: {},
      cap: 100_000,
      inflowPerMinute: { [raw]: 60, [sand]: 30 },
    },
  );
  let details: FactoryDetailItems | undefined;
  const calculated = calculateFactory(
    plan,
    [model],
    {
      regionId: model.region.id,
      lockedSiteIds: [],
      goals: [
        {
          id: 'target',
          kind: 'production',
          itemId: dense,
          amount: 30,
          priority: 1,
        },
      ],
    },
    undefined,
    undefined,
    (items) => {
      details = items;
    },
  );
  expect(details?.optimizationInputs[0]).toEqual(
    result!.original.map(({ itemId }) => itemId),
  );
  expect(calculated.optimizations[0]).toMatchObject({
    machineId: 'target',
    before: { cells: 13, bends: 6 },
    after: { cells: 8, bends: 0 },
  });
});

it('automatically places a two-lane bridge directly against the machine port', () => {
  const model = { ...fixture, fixedEntities: [] };
  const crossCargo = 'item_originium_ore';
  const machine: PlacedEntity = {
    id: 'refinery',
    typeId: 'furnance_1',
    x: 9,
    y: 11,
    rotation: 0,
    config: { recipeId },
  };
  const crossing = belt(10, 10, 'W', 'E');
  const north = feed('north', 10, 8);
  const entities = [
    north,
    feed('west', 8, 10, crossCargo, 270),
    crossing,
    belt(9, 10, 'W', 'E'),
    machine,
    {
      id: 'mast',
      typeId: 'power_diffuser_1',
      x: 6,
      y: 11,
      rotation: 0 as const,
    },
    belt(10, 14),
    sink('iron-depot', 10, 15),
    sink('east-depot', 11, 10),
  ];
  const result = connectFactoryRoute(
    model,
    entities,
    { entity: north, port: { kind: 'out', side: 'S', index: 0 } },
    { entity: machine, port: { kind: 'in', side: 'N', index: 1 } },
    'belt',
  );
  expect(result?.entities.find(({ id }) => id === crossing.id)).toMatchObject({
    typeId: 'log_connector',
    lanes: [{ from: 'W', to: 'E' }, straightBelt(90)],
  });
  const editor = createEditor(model);
  editor.getState().replaceLayout(result!.entities);
  expect(editor.getState().getIssues().size).toBe(0);
  const middle = step(
    simulateSite({ entities: result!.entities }, model, {
      depot: { [ore]: 300, [crossCargo]: 300 },
    }),
    30_000,
  );
  const end = step(middle, 60_000);
  expect(
    end.sites[0]!.portItems.refinery!['N:1']! -
      middle.sites[0]!.portItems.refinery!['N:1']!,
  ).toBe(30);
  expect(end.depotDeposited[iron]! - middle.depotDeposited[iron]!).toBe(30);
  expect(
    end.depotDeposited[crossCargo]! - middle.depotDeposited[crossCargo]!,
  ).toBe(30);
});

it('routes, previews and simulates a water line across the outermost row', () => {
  const base = fromPack(wuling);
  const model = withPipeMargin(base, 1);
  const water = 'item_liquid_water';
  const out: PlacedEntity = {
    id: 'out',
    typeId: 'udpipe_unloader_1',
    x: 30,
    y: 0,
    rotation: 270,
    config: { portItems: { 'E:1': water } },
  };
  const input: PlacedEntity = {
    id: 'in',
    typeId: 'udpipe_loader_1',
    x: 38,
    y: 0,
    rotation: 90,
  };
  const machines = [...model.fixedEntities, out, input];
  const endpoint = (entity: PlacedEntity) => ({
    entity,
    port: model.buildings.find((b) => b.id === entity.typeId)!.ports[0]!,
  });
  const route = (fixture: typeof model) =>
    connectFactoryRoute(
      fixture,
      machines,
      endpoint(out),
      endpoint(input),
      'pipe',
    );
  expect(route(base)).toBeUndefined();
  expect(route(model)?.cells).toBe(9);
  const state = createEditor(model).getState;
  state().replaceLayout(machines);
  const waypoints = [
    { x: 31, y: 0 },
    { x: 31, y: -1 },
    { x: 39, y: -1 },
    { x: 39, y: 0 },
  ];
  expect(state().previewBelt(waypoints, 'pipe')).toHaveLength(9);
  expect(
    state().execute({ kind: 'draw-belt', medium: 'pipe', waypoints }),
  ).toBe(true);
  const { entities } = state().layout;
  expect(entities.filter((e) => e.y === -1)).toHaveLength(9);
  const end = step(
    createSimulation([{ model, entities }], { depot: { [water]: 40 } }),
    60000,
  );
  expect(end.depotDeposited[water]).toBeGreaterThan(0);
});

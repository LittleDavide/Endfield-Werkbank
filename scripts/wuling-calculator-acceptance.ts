import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { z } from 'zod';
import pack from '../data/packs/wuling.json';
import { fromPackSites } from '../packages/engine/data/fromPack';
import {
  createPlan,
  exportPlan,
  importPlan,
  planSite,
  updatePlanDepot,
  updatePlanSite,
} from '../packages/engine/data/plan';
import type {
  BuildingDefinition,
  PlannerFixture,
} from '../packages/engine/data/schema';
import {
  beltJunctionRotation,
  beltRotation,
  portContact,
  type BeltLane,
} from '../packages/engine/domain/belts';
import {
  cellKey,
  rotateFootprint,
  type Cell,
  type Rotation,
} from '../packages/engine/domain/geometry';
import type {
  EntityConfig,
  PlacedEntity,
} from '../packages/engine/domain/placement';
import {
  portKey,
  rotateSide,
  type Port,
} from '../packages/engine/domain/ports';
import {
  calculateFactory,
  type FactoryGoal,
} from '../packages/engine/sim/calculator';

const text = z.string().min(1);
const rotation = z.union([
  z.literal(0),
  z.literal(90),
  z.literal(180),
  z.literal(270),
]);
const coordinate = z.tuple([z.int(), z.int()]);
const factorySchema = z.object({
  id: text,
  cols: z.int().positive(),
  rows: z.int().positive(),
  buildings: z.array(
    z.object({
      instanceId: text,
      id: text,
      col: z.int(),
      row: z.int(),
      rotation: rotation.default(0),
      note: z.string().optional(),
      config: z
        .object({
          recipeId: text.nullish(),
          fillInputsToMaxOnSimStart: z.boolean().optional(),
          depotOutputItemId: text.optional(),
          aicPortItemIds: z.record(text, text).optional(),
          conduitSourceFluidId: text.optional(),
          fluidRatePerMinute: z.number().positive().optional(),
          conduitInletMode: text.optional(),
          pipeControlRatePerMinute: z.number().positive().optional(),
          itemControlRatePerMinute: z.number().positive().optional(),
          pipeControlFluidId: text.nullish(),
          itemControlItemId: text.nullish(),
        })
        .optional(),
    }),
  ),
  conveyorLines: z.array(text),
  pipeLines: z.array(text),
  boundaries: z.array(
    z.object({
      at: coordinate,
      side: z.enum(['top', 'right', 'bottom', 'left']),
      mode: z.enum(['source', 'sink']),
      fluidId: text.nullish(),
      ratePerMinute: z.number().positive().nullish(),
    }),
  ),
  rawItemYieldsPerMinute: z.record(text, z.number().nonnegative()),
});
type ForeignFactory = z.infer<typeof factorySchema>;

// These aliases are for the local acceptance fixture, not for application import.
const sites: Record<string, string> = {
  wuling: 'wuling_protocol_core',
  yinglung: 'stm_hongs_3',
  'alter-damm': 'wuling_old_dam_construction_site',
  'marker-stone': 'wuling_heart_repair_station',
  'jingyu-tal': 'wuling_tianwangping_aid',
};
const types: Record<string, string> = {
  'forge-of-luminance': 'magic_spawner_1',
  'forge-of-equilibrium': 'magic_balancer_1',
  'solid-gas-transmuting-unit-gasify': 'transmuter_2_gastrans',
  'solid-gas-transmuting-unit-solidify': 'transmuter_2_solidtrans',
  'gas-reactor-globe': 'gas_reactor_1',
  'gas-dispersing-unit': 'vaporizer_1',
  'conduit-outlet': 'udpipe_unloader_1',
  'conduit-inlet': 'udpipe_loader_1',
  'fitting-unit': 'cmpt_mc_1',
  'protocol-stash': 'storager_1',
  'depot-unloader': 'unloader_1',
  'gearing-unit': 'winder_1',
  'thermal-bank': 'power_sta_1',
  'depot-bus-port': 'log_hongs_bus_source',
  'depot-bus-section': 'log_hongs_bus',
  'pipe-control-port': 'pipe_admission',
  'electric-pylon': 'power_diffuser_1',
  'reactor-crucible': 'mix_pool_1',
  'fluid-gas-transmuting-unit-gasify': 'transmuter_1_gastrans',
  'item-control-port': 'log_admission',
  'packaging-unit': 'tools_asm_mc_1',
  'rebuilding-supply-port': 'wonder_supply_port_1',
  'purification-unit-gas': 'liquid_purifier_1_gas',
  'moulding-unit-gas': 'shaper_1_gas',
  'forge-of-the-sky': 'xiranite_oven_1',
  'planting-unit-fluid': 'planter_1_liquid',
  'seed-picking-unit': 'seedcol_1',
  'refining-unit': 'furnance_1',
  'planting-unit': 'planter_1',
  'shredding-unit': 'grinder_1',
  'grinding-unit': 'thickener_1',
  'refining-unit-fluid': 'furnance_1_liquid',
  'water-treatment-unit': 'liquid_cleaner_1',
  'purification-unit': 'liquid_purifier_1',
  'moulding-unit': 'shaper_1',
  'filling-unit-gas': 'filling_pd_mc_1_liquid',
};
const material: Record<string, string> = {
  'hc-valley-battery': 'item_proc_battery_3',
  'lc-wuling-battery': 'item_proc_battery_4',
  'hc-wuling-battery': 'item_proc_battery_6',
  'originium-ore': 'item_originium_ore',
  'cuprium-ore': 'item_copper_ore',
  'ferrium-ore': 'item_iron_ore',
  'dense-originium-powder': 'item_originium_enr_powder',
  'ferrium-powder': 'item_iron_powder',
  'cuprium-powder': 'item_copper_powder',
  'originium-powder': 'item_originium_powder',
  'clean-water': 'item_liquid_water',
  'precipitation-acid': 'item_liquid_acid',
  xiragen: 'item_gas_xiranite',
  acridgen: 'item_gas_acid',
  inergen: 'item_gas_inert',
  equiragen: 'item_gas_xiranite_enr_heng',
  equprium: 'item_copper_enr_heng',
  equiranite: 'item_xiranite_enr_heng',
  'equprium-gas': 'item_gas_copper_enr_heng',
  'hetonite-gas': 'item_gas_copper_enr',
  'pyrrolite-gas': 'item_gas_copper_enr2',
  'clean-lucidolite-gas': 'item_gas_copper_bright_clear',
  'turbid-lucidolite-gas': 'item_gas_copper_bright_turbid',
  'l-cuprium': 'item_copper_ming',
  't-cuprium': 'item_copper_hui',
  xiranite: 'item_xiranite_powder',
  ferrium: 'item_iron_nugget',
  cuprium: 'item_copper_nugget',
  'heavy-xiranite': 'item_xiranite_enr_powder',
  'liquid-xiranite': 'item_liquid_xiranite',
  'cuprium-solution': 'item_liquid_copper',
  'hetonite-solution': 'item_liquid_copper_enr',
  'jincao-solution': 'item_liquid_plant_grass_1',
  'jincao-powder': 'item_plant_grass_powder_1',
  'jincao-tea': 'item_bottled_food_5',
  jincao: 'item_plant_grass_1',
  'sandleaf-powder': 'item_plant_moss_powder_3',
  sandleaf: 'item_plant_moss_3',
  'cuprium-part': 'item_copper_cmpt',
  'hetonite-part': 'item_copper_enr_cmpt',
  'pyrrolite-part': 'item_copper_enr2_cmpt',
  'lucidolite-part': 'item_copper_bright_cmpt',
  'pyrrolite-component': 'item_equip_script_4_3',
  'cuprium-bottle': 'item_copper_bottle',
  'cuprium-bottle-jincao-solution':
    'item_copper_bottle_filled_liquid_plant_grass_1',
  'cuprium-canister': 'item_gasjar_copper',
  'lucidolite-energy-brick': 'item_copper_bright_cube',
  hetonite: 'item_copper_enr',
  pyrrolite: 'item_copper_enr2',
  lucidolite: 'item_copper_bright',
  'cupkg-luminarite-component': 'item_copper_xiranite_ming',
  'cupkg-heavy-ic': 'item_copper_xiranite_hui',
  'separator-core': 'item_filter_core',
  luminarite: 'item_xiranite_ming',
  turbidarite: 'item_xiranite_hui',
};
const recipes: Record<string, string> = {
  'planting-jincao-fluid':
    'r_hydro_planter_grass_1_from_seed_1_and_water_basic',
  'seed-picking-jincao': 'r_seedcol_grass_seed_1_from_grass_1_basic',
  'seed-picking-sandleaf': 'r_seedcol_moss_seed_from_moss_basic',
  'refining-ferrium-from-ore': 'r_furnace_iron_nugget_from_iron_ore_basic',
  'refining-cuprium-from-ore-fluid':
    'r_chrono_liquid_furnace_refined_copper_from_copper_ore_basic',
  'solid-gas-transmuting-solidify-pyrrolite-gas':
    'liquid_transmuter_2_solid_copper_enr2_1',
  'gas-reactor-globe-lucidolite-gas': 'gas_reactor_gas_copper_bright_clear_1',
  'purification-gas-clean-lucidolite-gas-from-turbid':
    'liquid_purifier_gas_copper_bright_clear_1',
  'gas-dispersing-acrid-env': 'r_gas_diffuser_acid_gas_environment_basic',
  'gas-dispersing-stable-env': 'r_gas_diffuser_inert_gas_environment_basic',
};

const rotations: Rotation[] = [0, 90, 180, 270];
const knownItems = new Set(pack.items.map(({ id }) => id));
function routeCells(line: string, border: number): Cell[] {
  const points = Array.from(
    line.matchAll(/(-?\d+),(-?\d+)/g),
    ([, row, col]) => ({
      x: Number(col) + border,
      y: Number(row) + border,
    }),
  );
  if (points.length < 2) throw new Error(`Route ohne zwei Punkte: ${line}`);
  const cells = [points[0]!];
  for (const next of points.slice(1)) {
    const start = cells.at(-1)!;
    if (start.x !== next.x && start.y !== next.y)
      throw new Error(`Diagonale Route: ${line}`);
    for (let x = start.x, y = start.y; x !== next.x || y !== next.y;) {
      x += Math.sign(next.x - x);
      y += Math.sign(next.y - y);
      cells.push({ x, y });
    }
  }
  return cells;
}
function direction(cell: Cell, neighbor: Cell): Port['side'] {
  return neighbor.x > cell.x
    ? 'E'
    : neighbor.x < cell.x
      ? 'W'
      : neighbor.y > cell.y
        ? 'S'
        : 'N';
}

export function convert(factory: ForeignFactory, model: PlannerFixture) {
  const border = model.site.border;
  if (
    model.site.width - 2 * border !== factory.cols ||
    model.site.height - 2 * border !== factory.rows
  )
    throw new Error(`Unpassende Kernfläche für ${factory.id}.`);
  const definitions = new Map(
    model.buildings.map((building) => [building.id, building]),
  );
  const gaps = new Set<string>();
  const inflow: Record<string, number> = {};
  function itemId(id: string | null | undefined) {
    if (!id) return undefined;
    const item = material[id];
    if (item && knownItems.has(item)) return item;
    gaps.add(`Item ohne sichere Zuordnung: ${id}`);
    return undefined;
  }
  function accrue(id: string | undefined, rate?: number | null) {
    if (id && rate) inflow[id] = (inflow[id] ?? 0) + rate;
  }
  for (const [id, rate] of Object.entries(factory.rawItemYieldsPerMinute))
    accrue(itemId(id), rate);
  const routes = [
    ...factory.conveyorLines.map((line) => ({
      medium: 'belt' as const,
      cells: routeCells(line, border),
    })),
    ...factory.pipeLines.map((line) => ({
      medium: 'pipe' as const,
      cells: routeCells(line, border),
    })),
  ];
  const terminals = routes.flatMap(({ medium, cells }) => [
    { medium, inside: cells[0]!, adjacent: cells[1]!, kind: 'out' as const },
    {
      medium,
      inside: cells.at(-1)!,
      adjacent: cells.at(-2)!,
      kind: 'in' as const,
    },
  ]);

  function matches(
    entity: PlacedEntity,
    building: BuildingDefinition,
    port: Port,
  ) {
    const contact = portContact(entity, building, port);
    return terminals.some(
      (terminal) =>
        terminal.kind === port.kind &&
        terminal.medium === (port.medium ?? 'belt') &&
        cellKey(contact.inside) === cellKey(terminal.inside) &&
        cellKey(contact.adjacent) === cellKey(terminal.adjacent),
    );
  }

  const entities: PlacedEntity[] = factory.buildings.map((entry) => {
    const original: PlacedEntity = {
      id: entry.instanceId,
      typeId:
        entry.id === 'aic-building'
          ? model.fixedEntities[0]!.typeId
          : (types[entry.id] ?? `foreign-${entry.id}`),
      x: entry.col + border,
      y: entry.row + border,
      rotation: entry.rotation,
    };
    const definition = definitions.get(original.typeId);
    if (!definition) {
      gaps.add(`Gerät ohne sichere Zuordnung: ${entry.id}`);
      return original;
    }
    // Keep coordinates. Select a rotation only when it increases matching source terminals.
    const options = [
      entry.rotation,
      ...rotations.filter((value) => value !== entry.rotation),
    ];
    const match = (candidate: Rotation) =>
      definition.ports.filter((port) =>
        matches({ ...original, rotation: candidate }, definition, port),
      ).length;
    const entity = {
      ...original,
      rotation: options.toSorted((a, b) => match(b) - match(a))[0]!,
    };
    const config: EntityConfig = {};
    const input = entry.config;
    if (definition.solidStorage && entry.note) {
      if (/Vorrat · Hetonit-Teil/.test(entry.note))
        config.reserve = { itemId: 'item_copper_enr_cmpt', capacity: 15 };
      else if (/Vorrat · Jincao-Tee/.test(entry.note))
        config.reserve = { itemId: 'item_bottled_food_5', capacity: 30 };
      else if (/Depot|Verkauf|Reparatur|Ausrüstung/.test(entry.note))
        config.submitToDepot = true;
    }
    if (input?.recipeId) {
      const foreign = input.recipeId;
      const formation = /forge-of-luminance-([lte])-array/
        .exec(foreign)?.[1]
        ?.toUpperCase();
      if (formation === 'L' || formation === 'T' || formation === 'E') {
        config.formation = formation;
        config.recipeId =
          definition.recipes?.find(({ tags }) => tags?.includes('consumption'))
            ?.id ??
          definition.recipes?.find(({ outputs }) => !outputs.length)?.id;
      } else if (
        definition.recipes?.some(({ id }) => id === recipes[foreign])
      ) {
        config.recipeId = recipes[foreign];
      } else {
        const aliases = Object.keys(material).sort(
          (a, b) => b.length - a.length,
        );
        const suffix = aliases.find((id) => foreign.endsWith(`-${id}`));
        const output = suffix ? material[suffix] : undefined;
        const recipes = definition.recipes ?? [];
        const possible = recipes.filter(({ outputs }) =>
          outputs.some(({ itemId }) => itemId === output),
        );
        const clues = aliases
          .filter((id) => id !== suffix && foreign.includes(`-${id}`))
          .map((id) => material[id]);
        const ranked = possible
          .map((recipe) => ({
            recipe,
            score: recipe.inputs.filter(({ itemId }) => clues.includes(itemId))
              .length,
          }))
          .sort((a, b) => b.score - a.score);
        if (ranked[0] && (!ranked[1] || ranked[0].score > ranked[1].score))
          config.recipeId = ranked[0].recipe.id;
        else gaps.add(`Rezept ohne eindeutige Zuordnung: ${foreign}`);
      }
    }
    if (input?.fillInputsToMaxOnSimStart && config.recipeId)
      config.prefillInputsOnStart = true;
    const delivered = itemId(
      input?.depotOutputItemId ?? input?.conduitSourceFluidId,
    );
    if (delivered) {
      const port =
        definition.ports.find(
          (port) => port.kind === 'out' && matches(entity, definition, port),
        ) ?? definition.ports.find(({ kind }) => kind === 'out');
      if (port) {
        config.portItems = { [portKey(port)]: delivered };
        if (input?.fluidRatePerMinute)
          config.portLimits = { [portKey(port)]: input.fluidRatePerMinute };
      }
      if (input?.fluidRatePerMinute && input.conduitSourceFluidId)
        accrue(delivered, input.fluidRatePerMinute);
    }
    if (input?.aicPortItemIds) {
      for (const [foreign, value] of Object.entries(input.aicPortItemIds)) {
        const coordinates = /^output:(\d+):(\d+)$/.exec(foreign);
        const first = Number(coordinates?.[1]);
        const second = Number(coordinates?.[2]);
        // Exports can encode either coordinate order. Use physical output
        // ports and connected source terminals to avoid swapping materials.
        const candidates = definition.ports.filter((port) => {
          if (!coordinates || port.kind !== 'out') return false;
          const { inside } = portContact(entity, definition, port);
          const x = inside.x - entity.x;
          const y = inside.y - entity.y;
          return (x === first && y === second) || (x === second && y === first);
        });
        const connected = candidates.filter((port) =>
          matches(entity, definition, port),
        );
        const port =
          candidates.length === 1
            ? candidates[0]
            : connected.length === 1
              ? connected[0]
              : undefined;
        const id = itemId(value);
        if (id && port) (config.portItems ??= {})[portKey(port)] = id;
        else
          gaps.add(
            `PAC-Port ohne sichere Zuordnung: ${entry.instanceId} ${foreign}`,
          );
      }
    }
    if (input?.conduitInletMode === 'sink')
      gaps.add(
        'Fremde Flüssigkeitssenken sind über den nativen Leitungseinlass als Depotbuchung abgebildet.',
      );
    const limit =
      input?.pipeControlRatePerMinute ?? input?.itemControlRatePerMinute;
    if (limit) {
      const output = definition.ports.find(({ kind }) => kind === 'out');
      if (output) {
        config.portLimits = { [portKey(output)]: limit };
        const filter = itemId(
          input?.pipeControlFluidId ?? input?.itemControlItemId,
        );
        if (filter) config.portItems = { [portKey(output)]: filter };
      }
    }
    return Object.keys(config).length ? { ...entity, config } : entity;
  });

  for (const [index, boundary] of factory.boundaries.entries()) {
    const sink = boundary.mode === 'sink';
    const building = [...definitions.values()].find(
      (type) =>
        type.fluidDepot &&
        type.width === 3 &&
        type.height === 3 &&
        type.ports.length === 1 &&
        type.ports[0]?.kind === (sink ? 'in' : 'out'),
    );
    if (!building) {
      gaps.add('Grenzanschluss ohne verfügbares natives Depotgerät.');
      continue;
    }
    const point = { x: boundary.at[1] + border, y: boundary.at[0] + border };
    const inward = { top: 'S', bottom: 'N', right: 'W', left: 'E' }[
      boundary.side
    ];
    for (const rotation of rotations) {
      const port = building.ports[0]!;
      const offset = portContact({ x: 0, y: 0, rotation }, building, port);
      if (offset.side !== inward) continue;
      const id = itemId(boundary.fluidId);
      const entity = {
        id: `${factory.id}-boundary-${index}`,
        typeId: building.id,
        rotation,
        x: point.x - offset.inside.x,
        y: point.y - offset.inside.y,
        config:
          id && !sink
            ? {
                portItems: { [portKey(port)]: id },
                portLimits: boundary.ratePerMinute
                  ? { [portKey(port)]: boundary.ratePerMinute }
                  : undefined,
              }
            : undefined,
      };
      if (
        entity.x < 0 ||
        entity.y < 0 ||
        entity.x +
          rotateFootprint(building.width, building.height, rotation).width >
          model.site.width ||
        entity.y +
          rotateFootprint(building.width, building.height, rotation).height >
          model.site.height
      )
        gaps.add(
          `Grenzanschluss liegt außerhalb: ${factory.id} ${boundary.at.join(',')}`,
        );
      entities.push(entity);
      accrue(id, boundary.ratePerMinute);
      break;
    }
  }

  for (const medium of ['belt', 'pipe'] as const) {
    const path = new Map<string, { cell: Cell; lanes: BeltLane[] }>();
    for (const { cells } of routes.filter((route) => route.medium === medium)) {
      for (let i = 1; i < cells.length - 1; i++) {
        const cell = cells[i]!;
        const key = cellKey(cell);
        const lane = {
          from: direction(cell, cells[i - 1]!),
          to: direction(cell, cells[i + 1]!),
        };
        const entry = path.get(key) ?? { cell, lanes: [] };
        if (
          !entry.lanes.some(
            ({ from, to }) => from === lane.from && to === lane.to,
          )
        )
          entry.lanes.push(lane);
        path.set(key, entry);
      }
    }
    const findType = (role: BuildingDefinition['transport']) =>
      model.buildings.find(
        ({ transport, transportMedium }) =>
          transport === role && medium === (transportMedium ?? 'belt'),
      )!;
    const controls = new Map(
      entities
        .filter(
          (entity) =>
            definitions.get(entity.typeId)?.transport === 'admission' &&
            (definitions.get(entity.typeId)?.transportMedium ?? 'belt') ===
              medium,
        )
        .map((entity) => [cellKey(entity), entity]),
    );
    for (const { cell, lanes } of path.values()) {
      const control = controls.get(cellKey(cell));
      if (control) {
        const baseOut = definitions
          .get(control.typeId)!
          .ports.find(({ kind }) => kind === 'out');
        const direction = lanes[0]?.to;
        control.rotation =
          rotations.find(
            (turn) => baseOut && rotateSide(baseOut.side, turn) === direction,
          ) ?? control.rotation;
        if (lanes.length > 1)
          gaps.add(`Mehrere Spuren teilen ein Ventil bei ${cell.x},${cell.y}`);
        continue;
      }
      const inputs = new Set(lanes.map(({ from }) => from));
      const outputs = new Set(lanes.map(({ to }) => to));
      let type = findType('belt');
      let angle = beltRotation(lanes[0]!);
      let tracks: BeltLane[] | undefined = lanes;
      if (lanes.length > 1) {
        if (inputs.size === 1 || outputs.size === 1) {
          const role = inputs.size === 1 ? 'splitter' : 'converger';
          type = findType(role);
          angle = beltJunctionRotation(role, type.ports, lanes[0]!) ?? 0;
          tracks = undefined;
        } else if (
          new Set([...inputs, ...outputs]).size === 4 &&
          lanes.length === 2
        ) {
          type = findType('bridge');
          angle = 0;
        } else {
          gaps.add(
            `Mehrdeutiger ${medium === 'pipe' ? 'Rohr-' : 'Band-'}Knoten bei ${cell.x},${cell.y}`,
          );
          tracks = lanes.slice(0, 1);
        }
      }
      entities.push({
        id: `${factory.id}-${medium}-${cell.x}-${cell.y}`,
        typeId: type.id,
        ...cell,
        rotation: angle,
        lanes: tracks,
      });
    }
  }
  return { entities, inflow, gaps: [...gaps].sort() };
}

if (import.meta.main) {
  const [input, output] = Bun.argv.slice(2);
  if (!input || !output)
    throw new Error(
      'Aufruf: bun scripts/wuling-calculator-acceptance.ts <lokaler Fremdexport> <native Ausgabe>',
    );
  const external = z
    .object({
      version: z.union([z.string(), z.number()]),
      factories: z.array(factorySchema),
    })
    .parse(JSON.parse(await readFile(input, 'utf8')));
  const [main, ...others] = fromPackSites(pack);
  const models = [main, ...others];
  const bySite = new Map(models.map((model) => [model.site.id, model]));
  const regionId = main.region.id;
  let source = createPlan(main, others);
  const rates: Record<string, number> = {};
  const imported = external.factories.map((factory) => {
    const model = bySite.get(sites[factory.id]!);
    if (!model)
      throw new Error(
        `Für ${factory.id} gibt es keine geprüfte Standortzuordnung.`,
      );
    const result = convert(factory, model);
    source = updatePlanSite(source, model, result.entities);
    for (const [id, rate] of Object.entries(result.inflow))
      rates[id] = (rates[id] ?? 0) + rate;
    return {
      site: model.site.id,
      buildings: factory.buildings.length,
      layouts: result.entities.length,
      inflow: result.inflow,
      gaps: result.gaps,
    };
  });
  source = updatePlanDepot(source, regionId, {
    cap: 100_000,
    initialStock: {},
    inflowPerMinute: rates,
  });
  source = importPlan(exportPlan(source), main, others);
  await writeFile(output, exportPlan(source));
  const locked = [sites.yinglung!, sites['alter-damm']!];
  const goal = (
    id: string,
    kind: FactoryGoal['kind'],
    itemId: string,
    amount: number,
    priority: number,
    siteId?: string,
    reservePerMinute?: number,
  ): FactoryGoal => ({
    id,
    kind,
    itemId,
    amount,
    priority,
    siteId,
    reservePerMinute,
  });
  const goals = [
    goal(
      'repair-l',
      'repair',
      'item_copper_xiranite_ming',
      30,
      1,
      sites['alter-damm'],
    ),
    goal(
      'repair-t',
      'repair',
      'item_copper_xiranite_hui',
      30,
      1,
      sites['alter-damm'],
    ),
    goal('event', 'event', 'item_activity_xiranite_lung', 1, 2),
    goal('battery', 'battery', 'item_proc_battery_6', 0.1, 3, undefined, 3),
    goal('equipment', 'equipment', 'item_equip_script_4_3', 1.5, 4),
    goal('xiranite', 'production', 'item_equip_script_4', 1, 5),
    goal('hetonite', 'production', 'item_equip_script_4_2', 1, 5),
    goal('pyrrolite', 'production', 'item_equip_script_4_3', 1, 5),
    goal(
      'stock-hetonite',
      'stock',
      'item_copper_enr_cmpt',
      15,
      6,
      sites['jingyu-tal'],
    ),
    goal(
      'stock-tea',
      'stock',
      'item_bottled_food_5',
      30,
      6,
      sites['jingyu-tal'],
    ),
    goal('sale', 'sale', 'item_copper_bright_cube', 0, 7),
  ];
  const start = performance.now();
  const proposal = calculateFactory(source, models, {
    regionId,
    lockedSiteIds: locked,
    goals,
  });
  const reread = importPlan(exportPlan(proposal.plan), main, others);
  const checksum = (value: unknown) =>
    createHash('sha256').update(JSON.stringify(value)).digest('hex');
  for (const id of locked) {
    const model = bySite.get(id)!;
    if (checksum(planSite(source, model)) !== checksum(planSite(reread, model)))
      throw new Error(`Gesperrte Baufläche geändert: ${id}`);
  }
  const sourceDepot = source.regions.find(({ id }) => id === regionId)?.depot;
  if (
    checksum(sourceDepot) !==
    checksum(reread.regions.find(({ id }) => id === regionId)?.depot)
  )
    throw new Error('Bestehende Depotbuchungen wurden geändert.');
  const summary = {
    milliseconds: Math.round(performance.now() - start),
    imported,
    locked,
    goals: proposal.goals,
    branchChecks: proposal.branchChecks,
    sites: proposal.sites.map(
      ({ id, addedMachines, formations, paths, gas, issues }) => ({
        id,
        addedMachines,
        formations,
        paths: paths.length,
        gas,
        issues,
      }),
    ),
  };
  await writeFile(`${output}.abnahme.json`, JSON.stringify(summary, null, 2));
  await writeFile(`${output}.vorschlag.json`, exportPlan(reread));
  console.log(
    JSON.stringify(
      {
        milliseconds: summary.milliseconds,
        protectedSites: locked,
        goals: summary.goals.map(({ id, actual, status, reasons }) => ({
          id,
          actual,
          status,
          reasons: reasons[0],
        })),
        imported: imported.map(({ site, layouts, gaps }) => ({
          site,
          layouts,
          gaps: gaps.length,
        })),
      },
      null,
      2,
    ),
  );
}

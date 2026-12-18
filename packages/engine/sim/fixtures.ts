import pack from '../../../data/packs/tal-iv.json';
import { fromPackSites } from '../data/fromPack';
import type { BuildingDefinition, PlannerFixture } from '../data/schema';
import type { Rotation } from '../domain/geometry';
import type { PlacedEntity } from '../domain/placement';
import type { Port } from '../domain/ports';
import { createSimulation, step, type SimulationOptions } from './simulation';

export const ore = 'item_iron_ore';
export const iron = 'item_iron_nugget';
export const recipeId = 'r_furnace_iron_nugget_from_iron_ore_basic';
const sites = fromPackSites(pack);
export const catalog = sites[0];

function depotType(id: string, ports: Port[]): BuildingDefinition {
  return {
    id,
    name: id,
    width: 1,
    height: 1,
    categoryId: 'beltLogistics',
    ports,
    icon: { kind: 'glyph', text: id },
    allowsBorder: true,
    placeable: true,
    removable: true,
    unique: false,
    depot: true,
  };
}

export const model = {
  ...catalog,
  site: { ...catalog.site, border: 0 },
  infrastructure: [],
  buildings: [
    ...catalog.buildings,
    depotType('feed', [{ side: 'S', index: 0, kind: 'out' }]),
    depotType(
      'sink',
      (['N', 'E', 'S', 'W'] as const).map((side) => ({
        side,
        index: 0,
        kind: 'in',
      })),
    ),
  ],
};

export function feed(
  id: string,
  x: number,
  y: number,
  item = ore,
  rotation: Rotation = 0,
): PlacedEntity {
  return {
    id,
    typeId: 'feed',
    x,
    y,
    rotation,
    config: { portItems: { 'S:0': item } },
  };
}

export function sink(id: string, x: number, y: number): PlacedEntity {
  return { id, typeId: 'sink', x, y, rotation: 0 };
}

export function belt(
  x: number,
  y: number,
  from: Port['side'] = 'N',
  to: Port['side'] = 'S',
): PlacedEntity {
  return {
    id: `belt-${x}-${y}`,
    typeId: 'belt_straight_1x1',
    x,
    y,
    rotation: 0,
    lanes: [{ from, to }],
  };
}

export function simulateSite(
  layout: { entities: readonly PlacedEntity[] },
  model: PlannerFixture,
  options?: SimulationOptions,
) {
  return createSimulation([{ model, entities: layout.entities }], options);
}

function benchmarkRows(width: number, rows: number) {
  return Array.from({ length: rows }, (_, y) => [
    feed(`feed-${y}`, 0, y, ore, 270),
    ...Array.from({ length: width - 2 }, (_, x) => belt(x + 1, y, 'W', 'E')),
    sink(`sink-${y}`, width - 1, y),
  ]).flat();
}

export function benchmarkInitialState() {
  return simulateSite({ entities: benchmarkRows(80, 25) }, model, {
    depot: { [ore]: 100_000 },
  });
}

export function benchmarkRegionInitialState() {
  const layouts = sites.map(({ site }, index) => ({
    model: { ...model, site: { ...site, border: 0 } },
    entities: benchmarkRows(site.width, index === 0 ? 10 : 8),
  }));
  return createSimulation(layouts, { depot: { [ore]: 100_000 } });
}

export function benchmarkSimulation() {
  const initial = benchmarkInitialState();
  const start = performance.now();
  const result = step(initial, 3_600_000);
  return {
    entities: initial.sites[0]!.topology.layout.length,
    ticks: result.elapsedMs / 100,
    elapsedMs: performance.now() - start,
    delivered: result.depotDeposited[ore],
  };
}

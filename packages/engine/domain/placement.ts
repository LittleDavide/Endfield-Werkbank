import {
  beltPortContactsAt,
  bridgeLanes,
  straightBelt,
  type BeltLane,
} from './belts';
import {
  connectDepotBus,
  docksAtDepotBus,
  touchesDepotBus,
  type BusDock,
  type BusTile,
} from './depotBus';
import {
  cellKey,
  cellsOf,
  rotateFootprint,
  type Cell,
  type Footprint,
  type Rotation,
} from './geometry';
import { rotateSide, type Port, type TransportMedium } from './ports';

export interface SiteBounds extends Footprint {
  border: number;
  pipeLimit?: number;
  pipeMargin?: number;
}

// A planning aid, independent of in-game distances and pipe device limits.
export const MAX_PIPE_MARGIN = 32;

export function transportMargin(site: SiteBounds, medium: TransportMedium) {
  return medium === 'pipe' ? (site.pipeMargin ?? 0) : 0;
}

export function isPipeTransport(building: BuildingFootprint) {
  return (
    building.transportMedium === 'pipe' &&
    !!building.transport &&
    building.allowsBorder
  );
}

export interface BuildingFootprint extends Footprint {
  name: string;
  allowsBorder: boolean;
  beltCoreOnly?: boolean;
  allowPipeOverlap?: true;
  allowBeltOverlap?: true;
  transportMedium?: 'pipe';
  transport?: string;
  outerEdgePort?: Port['side'];
  sameTypeSpacing?: number;
  id?: string;
}

export const layoutCountKinds = [
  'building',
  'logistics',
  'infrastructure',
] as const;
type LayoutCountKind = (typeof layoutCountKinds)[number];

export interface CountedBuilding extends BuildingFootprint {
  countAs: LayoutCountKind;
}

export interface EntityConfig {
  recipeId?: string;
  prefillInputsOnStart?: boolean;
  portItems?: Record<string, string>;
  portLimits?: Record<string, number>;
  reserve?: { itemId: string; capacity: number };
  formation?: 'L' | 'T' | 'E';
  submitToDepot?: boolean;
  conduitOutletId?: string;
}

export interface PlacedEntity extends Cell {
  id: string;
  typeId: string;
  rotation: Rotation;
  lanes?: BeltLane[];
  config?: EntityConfig;
}

export type FixedInfrastructure = PlacedEntity & { bus?: 'seed' | 'segment' };
export type PlacementBuilding = BuildingFootprint &
  Partial<Pick<BusDock, 'busDock'>> & {
    ports?: readonly Port[];
    busRole?: 'seed' | 'segment';
  };

export function findDuplicateUniqueType(
  entities: readonly Pick<PlacedEntity, 'typeId'>[],
  uniqueTypes: ReadonlySet<string>,
) {
  if (!uniqueTypes.size) return undefined;
  const seen = new Set<string>();
  for (const { typeId } of entities) {
    if (!uniqueTypes.has(typeId)) continue;
    if (seen.has(typeId)) return typeId;
    seen.add(typeId);
  }
  return undefined;
}

export type PlacementResult =
  | { kind: 'valid' }
  | { kind: 'outside' }
  | { kind: 'border' }
  | { kind: 'belt-core' }
  | { kind: 'outer-edge' }
  | { kind: 'same-type-spacing'; distance: number }
  | { kind: 'pipe-limit'; limit: number }
  | { kind: 'depot-bus' }
  | { kind: 'depot-bus-dependent' }
  | {
      kind: 'build-limit';
      limit: number;
      typeId: string;
      name: string;
      scope: 'site' | 'region';
    }
  | { kind: 'overlap'; name: string; typeId: string }
  | { kind: 'unique'; name: string; typeId: string }
  | { kind: 'unavailable'; reason: string };

export type EntityIssue =
  Exclude<PlacementResult, { kind: 'valid' }> | { kind: 'unknown' };

export function inspectLayout(
  site: SiteBounds,
  entities: readonly PlacedEntity[],
  buildings: ReadonlyMap<
    string,
    PlacementBuilding & {
      unique: boolean;
      placeable?: boolean;
      unavailable?: string;
    }
  >,
  unknownTypes: ReadonlySet<string>,
  infrastructure?: SiteInfrastructure,
) {
  // What the site starts with stays valid although it cannot be placed. It may
  // be moved, so only its type and number count.
  const fixed = new Map(infrastructure?.fixed);
  const isFixed = (typeId: string) => {
    const left = fixed.get(typeId) ?? 0;
    fixed.set(typeId, left - 1);
    return left > 0;
  };
  const occupied = new Map(infrastructure?.occupied);
  const issues = new Map<string, EntityIssue>();
  const unique = new Set<string>();
  let pipeDevices = 0;
  for (const entity of entities) {
    const building = buildings.get(entity.typeId)!;
    const placement = classifyPlacement(
      site,
      occupied,
      building,
      entity,
      entity.rotation,
    );
    if (unknownTypes.has(entity.typeId))
      issues.set(entity.id, { kind: 'unknown' });
    else if (building.unavailable)
      issues.set(entity.id, {
        kind: 'unavailable',
        reason: building.unavailable,
      });
    else if (unique.has(entity.typeId))
      issues.set(entity.id, {
        kind: 'unique',
        name: building.name,
        typeId: entity.typeId,
      });
    else if (!isFixed(entity.typeId) && building.placeable === false)
      issues.set(entity.id, {
        kind: 'unavailable',
        reason: 'Nicht platzierbar',
      });
    else if (placement.kind !== 'valid') issues.set(entity.id, placement);
    else if (
      isPipeDevice(building) &&
      ++pipeDevices > (site.pipeLimit ?? Infinity)
    )
      issues.set(entity.id, { kind: 'pipe-limit', limit: site.pipeLimit! });
    if (building.unique) unique.add(entity.typeId);

    for (const cell of footprintCells(building, entity, entity.rotation)) {
      const key = cellKey(cell);
      const previous = occupied.get(key);
      if (
        !infrastructure?.occupied.has(key) ||
        (previous && canOverlap(building, previous.building))
      )
        addOccupant(occupied, cell, entity, building);
    }
  }
  const bus = layoutDepotBus(
    infrastructure?.bus ?? [],
    entities.filter(({ id }) => !issues.has(id)),
    buildings,
  );
  for (const entity of entities) {
    if (issues.has(entity.id)) continue;
    const placement = classifyBusPlacement(
      buildings.get(entity.typeId)!,
      entity,
      entity.rotation,
      bus,
    );
    if (placement.kind !== 'valid') issues.set(entity.id, placement);
  }
  return { occupied, issues, bus };
}

type Occupant = Cell & {
  name: string;
  entity: PlacedEntity;
  building?: BuildingFootprint;
  below?: Occupant;
};
export type Occupancy = ReadonlyMap<string, Occupant>;

function canOverlap(a: BuildingFootprint, b?: BuildingFootprint) {
  if (!b || a.transportMedium === b.transportMedium) return false;
  const [pipe, other] = a.transportMedium === 'pipe' ? [a, b] : [b, a];
  return pipe.allowBeltOverlap && other.allowPipeOverlap;
}

// Placement checks run in the generator's inner loop. Pass on only what cellsOf
// reads: copying whole building definitions there was a large share of the
// search time.
function footprintCells(
  { width, height }: Footprint,
  { x, y }: Cell,
  rotation: Rotation,
) {
  return cellsOf({ x, y, width, height, rotation });
}

function addOccupant(
  occupied: Map<string, Occupant>,
  cell: Cell,
  entity: PlacedEntity,
  building: BuildingFootprint,
) {
  const key = cellKey(cell);
  const previous = occupied.get(key);
  const entry = { ...cell, entity, name: building.name, building };
  if (previous && canOverlap(building, previous.building))
    occupied.set(
      key,
      building.transportMedium === 'pipe'
        ? { ...entry, below: previous }
        : { ...previous, below: entry },
    );
  else occupied.set(key, entry);
}

export function transportOccupantAt(
  occupied: Occupancy,
  cell: Cell,
  medium: TransportMedium,
) {
  for (let entry = occupied.get(cellKey(cell)); entry; entry = entry.below) {
    const building = entry.building;
    if (!building?.transport || (building.transportMedium ?? 'belt') === medium)
      return entry.entity;
  }
  return undefined;
}

export function isPipeDevice(building: BuildingFootprint | undefined) {
  return building?.transportMedium === 'pipe' && building.transport !== 'belt';
}

export function manualPipeBridgeLanes(
  cell: Cell,
  occupied: Occupancy,
  buildings: ReadonlyMap<string, PlacementBuilding>,
  issues: ReadonlyMap<string, EntityIssue>,
) {
  return bridgeLanes(cell, (neighbor) => {
    const entity = transportOccupantAt(occupied, neighbor, 'pipe');
    if (!entity || issues.has(entity.id)) return undefined;
    const building = buildings.get(entity.typeId);
    if (!building) return undefined;
    const lanes =
      entity.lanes ??
      (building.transport === 'belt' ? [straightBelt(entity.rotation)] : []);
    return {
      lanes,
      contacts:
        building.transport === 'bridge' || building.transport === 'belt'
          ? []
          : beltPortContactsAt(
              neighbor,
              entity,
              building,
              building.ports ?? [],
              undefined,
              'pipe',
            ),
    };
  });
}

interface SiteInfrastructure {
  occupied: Occupancy;
  bus: readonly BusTile[];
  // How many entities of each type the site starts with.
  fixed: ReadonlyMap<string, number>;
}

export function createSiteInfrastructure(
  entities: readonly FixedInfrastructure[],
  buildings: ReadonlyMap<string, BuildingFootprint>,
  fixedEntities: readonly Pick<PlacedEntity, 'typeId'>[] = [],
): SiteInfrastructure {
  const fixed = new Map<string, number>();
  for (const { typeId } of fixedEntities)
    fixed.set(typeId, (fixed.get(typeId) ?? 0) + 1);
  return {
    fixed,
    occupied: createOccupancy(entities, buildings),
    bus: entities.flatMap((entity) =>
      entity.bus
        ? [busTile(entity, buildings.get(entity.typeId)!, entity.bus)]
        : [],
    ),
  };
}

type BusPosition = Pick<PlacedEntity, 'x' | 'y' | 'rotation' | 'typeId'>;

function busTile(
  entity: BusPosition,
  building: BuildingFootprint,
  role: 'seed' | 'segment',
): BusTile {
  return {
    x: entity.x,
    y: entity.y,
    typeId: entity.typeId,
    seed: role === 'seed',
    ...rotateFootprint(building.width, building.height, entity.rotation),
  };
}

export function layoutDepotBus(
  fixed: readonly BusTile[],
  entities: readonly BusPosition[],
  buildings: ReadonlyMap<string, PlacementBuilding>,
) {
  return connectDepotBus([
    ...fixed,
    ...entities.flatMap((entity) => {
      const building = buildings.get(entity.typeId);
      return building?.busRole
        ? [busTile(entity, building, building.busRole)]
        : [];
    }),
  ]);
}

export function createOccupancy(
  entities: readonly PlacedEntity[],
  buildings: ReadonlyMap<string, BuildingFootprint>,
): Occupancy {
  const occupied = new Map<string, Occupant>();

  for (const entity of entities) {
    const building = buildings.get(entity.typeId);
    if (!building) throw new Error(`Unknown building type: ${entity.typeId}`);

    for (const cell of footprintCells(building, entity, entity.rotation)) {
      addOccupant(occupied, cell, entity, building);
    }
  }

  return occupied;
}

export function anchorAtCursor(
  cursor: Cell,
  footprint: Footprint,
  rotation: Rotation,
): Cell {
  const { width, height } = rotateFootprint(
    footprint.width,
    footprint.height,
    rotation,
  );
  return {
    x: cursor.x - Math.floor((width - 1) / 2),
    y: cursor.y - Math.floor((height - 1) / 2),
  };
}

export function classifyPlacement(
  site: SiteBounds,
  occupied: Occupancy,
  building: PlacementBuilding,
  cell: Cell,
  rotation: Rotation,
  ignoredIds?: ReadonlySet<string>,
  bus?: readonly BusTile[],
): PlacementResult {
  const { x, y } = cell;
  const { width, height } = rotateFootprint(
    building.width,
    building.height,
    rotation,
  );
  const right = x + width;
  const bottom = y + height;
  const margin = isPipeTransport(building) ? (site.pipeMargin ?? 0) : 0;

  if (
    !Number.isInteger(x) ||
    !Number.isInteger(y) ||
    x < -margin ||
    y < -margin ||
    right > site.width + margin ||
    bottom > site.height + margin
  ) {
    return { kind: 'outside' };
  }

  const { border } = site;
  if (building.outerEdgePort) {
    const port = rotateSide(building.outerEdgePort, rotation);
    const edges = {
      E: x === 0,
      W: right === site.width,
      S: y === 0,
      N: bottom === site.height,
    };
    if (
      !edges[port] ||
      (x < site.width - border &&
        right > border &&
        y < site.height - border &&
        bottom > border)
    )
      return { kind: 'outer-edge' };
  }
  if (
    (building.beltCoreOnly || !building.allowsBorder) &&
    (x < border ||
      y < border ||
      right > site.width - border ||
      bottom > site.height - border)
  ) {
    return { kind: building.beltCoreOnly ? 'belt-core' : 'border' };
  }

  for (const covered of footprintCells(building, cell, rotation)) {
    for (
      let occupant = occupied.get(cellKey(covered));
      occupant;
      occupant = occupant.below
    ) {
      if (
        !ignoredIds?.has(occupant.entity.id) &&
        !canOverlap(building, occupant.building)
      )
        return {
          kind: 'overlap',
          name: occupant.name,
          typeId: occupant.entity.typeId,
        };
    }
  }

  const spacing = building.sameTypeSpacing;
  if (spacing && building.id) {
    for (let ny = y - spacing; ny < bottom + spacing; ny++) {
      for (let nx = x - spacing; nx < right + spacing; nx++) {
        const occupant = occupied.get(cellKey({ x: nx, y: ny }));
        if (
          occupant?.entity.typeId === building.id &&
          !ignoredIds?.has(occupant.entity.id)
        )
          return { kind: 'same-type-spacing', distance: spacing };
      }
    }
  }
  return bus
    ? classifyBusPlacement(building, cell, rotation, bus)
    : { kind: 'valid' };
}

export function classifyBusPlacement(
  building: PlacementBuilding,
  cell: Cell,
  rotation: Rotation,
  bus: readonly BusTile[],
): PlacementResult {
  if (
    building.busRole === 'segment' &&
    !touchesDepotBus(building, cell, rotation, bus)
  )
    return { kind: 'depot-bus' };
  if (
    building.busDock &&
    !docksAtDepotBus(
      { ...building, busDock: building.busDock, ports: building.ports ?? [] },
      cell,
      rotation,
      bus,
    )
  )
    return { kind: 'depot-bus' };

  return { kind: 'valid' };
}

export function layoutStats(
  site: SiteBounds,
  occupied: Occupancy,
  entities: readonly PlacedEntity[],
  buildings: ReadonlyMap<string, CountedBuilding>,
) {
  let usedCoreCells = 0;
  const { border, width, height } = site;

  for (const { x, y } of occupied.values()) {
    if (
      x >= border &&
      y >= border &&
      x < width - border &&
      y < height - border
    ) {
      usedCoreCells += 1;
    }
  }

  let buildingCount = 0;
  let logisticsCount = 0;
  let pipeCells = 0;
  let pipeDevices = 0;
  for (const { typeId } of entities) {
    const building = buildings.get(typeId);
    if (!building) throw new Error(`Unknown building type: ${typeId}`);
    if (building.countAs === 'building') buildingCount += 1;
    if (building.countAs === 'logistics') logisticsCount += 1;
    if (building.transportMedium === 'pipe') pipeCells += 1;
    if (isPipeDevice(building)) pipeDevices += 1;
  }

  return {
    usedCoreCells,
    totalCoreCells: (width - 2 * border) * (height - 2 * border),
    buildingCount,
    logisticsCount,
    pipeCells,
    pipeDevices,
  };
}

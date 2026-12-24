import { selectEventRecipes } from '../../../packages/engine/data/eventRecipes';
import {
  applyPatches,
  enablePatches,
  produceWithPatches,
  type Patch,
} from 'immer';
import { createStore } from 'zustand/vanilla';
import {
  paletteCategories,
  type BuildingDefinition,
  type PlannerFixture,
} from '../../../packages/engine/data/schema';
import { unknownBuilding } from '../../../packages/engine/data/unknownBuilding';
import {
  beltConnectionOccupied,
  beltJunctionRotation,
  beltPortContactsAt,
  beltRotation,
  classifyBeltOverlap,
  isBeltJunction,
  isStraightBelt,
  portConnectsToTransport,
  straightBelt,
  traceBeltPath,
  type BeltConflict,
  type BeltLane,
} from '../../../packages/engine/domain/belts';
import {
  cellKey,
  cellRectangle,
  cellsOf,
  rotateBy,
  rotateFootprint,
  sameCell,
  type Cell,
  type Rotation,
} from '../../../packages/engine/domain/geometry';
import {
  applyBuildLimits,
  buildLimitRules,
  exceededBuildLimit,
} from '../../../packages/engine/domain/buildLimits';
import {
  anchorAtCursor,
  classifyPlacement,
  classifyBusPlacement,
  createOccupancy,
  createSiteInfrastructure,
  inspectLayout,
  isPipeDevice,
  layoutDepotBus,
  isPipeTransport,
  layoutStats,
  manualPipeBridgeLanes,
  transportMargin,
  transportOccupantAt,
  type EntityIssue,
  type PlacementResult,
  type PlacedEntity,
} from '../../../packages/engine/domain/placement';
import {
  portKey,
  rotatePort,
  type Port,
  type TransportMedium,
} from '../../../packages/engine/domain/ports';
import {
  traceTransportSection,
  type TransportSection,
  type TransportTrack,
} from '../../../packages/engine/domain/transportSections';
import {
  resolvePowerCoverage,
  type PowerCoverage,
} from '../../../packages/engine/domain/power';
import { recipeOutputMatchesPort } from '../../../packages/engine/domain/recipes';
import {
  copyGroup,
  measureGroup,
  positionGroup,
  type ClipboardGroup,
  type GroupPosition,
} from './groups';

enablePatches();

export interface PlacementTool {
  typeId: string;
  rotation: Rotation;
}

interface Layout {
  entities: PlacedEntity[];
  nextId: number;
}

interface PlaceCommand extends PlacementTool {
  kind: 'place';
  cell: Cell;
}

interface DrawBeltCommand {
  kind: 'draw-belt';
  medium?: TransportMedium;
  waypoints: readonly Cell[];
}

type EditorCommand =
  | PlaceCommand
  | DrawBeltCommand
  | { kind: 'delete-selection' }
  | { kind: 'fill-stress' }
  | { kind: 'set-recipe'; id: string; recipeId?: string }
  | {
      kind: 'set-controller-limit';
      id: string;
      port: string;
      perMinute?: number;
    }
  | { kind: 'set-port-item'; id: string; port: string; itemId?: string }
  | { kind: 'set-conduit-outlet'; id: string; outletId?: string }
  | { kind: 'move-selection'; delta: Cell; rotation?: Rotation }
  | { kind: 'paste'; cursor: Cell; rotation: Rotation };

type CheckedPosition<T extends GroupPosition> = T & { result: PlacementResult };

interface BeltTile extends Cell, PlacementTool {
  lanes?: BeltLane[];
  result: BeltPlacementResult;
  replaceId?: string;
  junctionSide?: BeltLane['from'];
  endsAtPort?: true;
}

export type BeltPlacementResult =
  | PlacementResult
  | { kind: BeltConflict | 'awaiting-direction' | 'belt-connection-occupied' }
  | {
      kind: 'missing-port';
      portKind: Port['kind'];
    };

interface HistoryEntry {
  forward: Patch[];
  inverse: Patch[];
}

type SelectedTransportSection = TransportSection & {
  medium: TransportMedium;
  startConnected: boolean;
  endConnected: boolean;
};

interface EditorState {
  site: PlannerFixture['site'];
  eventTags?: readonly string[];
  powerOverlay: boolean;
  togglePowerOverlay: () => void;
  layout: Layout;
  selectedIds: readonly string[];
  focusRequest: { id: string } | null;
  clipboard: (ClipboardGroup & { regionId: string }) | null;
  categoryId: string;
  tool: PlacementTool | null;
  beltTypeId: string | undefined;
  pipeTypeId: string | undefined;
  selectCategory: (id: string) => void;
  selectTool: (id: string) => void;
  rotateTool: (direction: 1 | -1) => void;
  cancelTool: () => void;
  preview: (
    tool: PlacementTool,
    cursor: Cell,
  ) => { anchor: Cell; rotation: Rotation; result: PlacementResult } | null;
  previewBelt: (
    waypoints: readonly Cell[],
    medium?: TransportMedium,
  ) => BeltTile[];
  previewMove: (
    delta: Cell,
    rotation?: Rotation,
  ) => CheckedPosition<PlacedEntity>[];
  previewPaste: (
    cursor: Cell,
    rotation: Rotation,
  ) => CheckedPosition<GroupPosition>[];
  selectAt: (cell: Cell | null, extend?: boolean) => void;
  selectEntity: (id: string) => void;
  selectEntities: (ids: readonly string[], focus?: boolean) => void;
  selectRectangle: (from: Cell, to: Cell) => void;
  selectionCenter: () => Cell | null;
  copySelection: () => boolean;
  entityAt: (cell: Cell) => PlacedEntity | undefined;
  inspectPorts: (entity: PlacedEntity) => Array<Port & { connected: boolean }>;
  isCellOccupied: (cell: Cell) => boolean;
  getConnectedPorts: () => ReadonlyMap<string, readonly number[]>;
  getSelectedTransportSection: () => SelectedTransportSection | null;
  requiredPipeMargin: (limit: number) => number;
  blockedPlacement: EntityIssue | null;
  setRegionPeers: (peers: readonly RegionPeer[]) => void;
  // Position in the data package and the regional build limits taken up by this
  // site and those before it.
  buildOrder: number;
  getBuildUsage: () => Readonly<Record<string, number>>;
  getBuildLimits: () => readonly {
    typeId: string;
    name: string;
    scope: 'site' | 'region';
    limit: number;
    used: number;
  }[];
  getIssues: () => ReadonlyMap<string, EntityIssue>;
  getPowerCoverage: () => PowerCoverage;
  getStats: () => ReturnType<typeof layoutStats>;
  execute: (command: EditorCommand) => boolean;
  replaceLayout: (entities: readonly PlacedEntity[]) => void;
  undo: () => boolean;
  redo: () => boolean;
}

type RegionPeer = {
  getState: () => {
    layout: Layout;
    buildOrder: number;
    getBuildUsage: () => Readonly<Record<string, number>>;
  };
};

export function createEditor(fixture: PlannerFixture) {
  const categories = new Map(
    fixture.categories.map((category) => [category.id, category]),
  );
  const buildings = new Map(
    fixture.buildings.map((building) => {
      const category = categories.get(building.categoryId);
      if (!category)
        throw new Error(`Unknown building category: ${building.categoryId}`);
      return [
        building.id,
        {
          ...building,
          countAs: building.countAs ?? category.countAs,
          beltCoreOnly: Boolean(
            building.transport && building.transportMedium !== 'pipe',
          ),
        },
      ] as const;
    }),
  );
  const fixed = createSiteInfrastructure(
    fixture.infrastructure ?? [],
    buildings,
  );
  const infrastructureEntities = new Set(fixture.infrastructure);
  const firstCategory = paletteCategories(fixture)[0] ?? fixture.categories[0];
  if (!firstCategory) throw new Error('Planner needs at least one category');
  const initialCategoryId = firstCategory.id;
  const uniqueTypes = new Set(
    fixture.buildings.filter(({ unique }) => unique).map(({ id }) => id),
  );
  const transportTypes = new Map(
    [...buildings.values()].flatMap((building) =>
      building.transport && building.placeable
        ? [
            [
              `${building.transportMedium ?? 'belt'}:${building.transport}`,
              building,
            ] as const,
          ]
        : [],
    ),
  );
  const belt = transportTypes.get('belt:belt');
  const pipe = transportTypes.get('pipe:belt');
  const items = new Map(fixture.items?.map((item) => [item.id, item]));
  const unknownTypes = new Set<string>();

  function lanesOf(entity: PlacedEntity): readonly BeltLane[] {
    if (unknownTypes.has(entity.typeId)) return [];
    if (entity.lanes) return entity.lanes;
    const building = buildings.get(entity.typeId);
    if (building?.transport === 'admission') {
      const from = building.ports.find(({ kind }) => kind === 'in');
      const to = building.ports.find(({ kind }) => kind === 'out');
      if (from && to)
        return [
          {
            from: rotatePort(from, entity.rotation).side,
            to: rotatePort(to, entity.rotation).side,
          },
        ];
    }
    return building?.transport === 'belt'
      ? [straightBelt(entity.rotation)]
      : [];
  }

  const limits = buildLimitRules(fixture.buildLimits);
  const buildOrder = fixture.buildLimits?.order ?? 0;
  let regionPeers: readonly RegionPeer[] = [];

  return createStore<EditorState>()((set, get) => {
    const past: HistoryEntry[] = [];
    const future: HistoryEntry[] = [];
    let loadedIds = new Set(fixture.fixedEntities.map(({ id }) => id));
    let selectedTransportCache:
      | {
          layout: Layout;
          site: PlannerFixture['site'];
          id: string;
          section: SelectedTransportSection | null;
        }
      | undefined;
    let inspected:
      | (ReturnType<typeof inspectBuildRules> & {
          layout: Layout;
          site: PlannerFixture['site'];
          earlier: string;
        })
      | undefined;
    let derived:
      | {
          layout: Layout;
          site: PlannerFixture['site'];
          occupied: ReturnType<typeof createOccupancy>;
          bus: ReturnType<typeof layoutDepotBus>;
          stats: ReturnType<typeof layoutStats>;
          connectedPorts: ReadonlyMap<string, readonly number[]>;
          issues: ReadonlyMap<string, EntityIssue>;
          inspection: ReturnType<typeof currentInspection>;
          power: PowerCoverage;
        }
      | undefined;

    function count(
      entities: readonly Pick<PlacedEntity, 'typeId'>[],
      typeId: string,
    ) {
      return entities.reduce(
        (total, entity) => total + Number(entity.typeId === typeId),
        0,
      );
    }

    function reservations(typeId: string) {
      return regionPeers.reduce(
        (total, peer) => total + count(peer.getState().layout.entities, typeId),
        0,
      );
    }

    // New placements count every built entity, valid or not.
    function quota(typeId: string, local: number): PlacementResult {
      const rule = exceededBuildLimit(
        limits,
        typeId,
        local,
        reservations(typeId),
      );
      return rule
        ? {
            kind: 'build-limit',
            scope: rule.scope,
            limit: rule.limit,
            typeId,
            name: buildings.get(typeId)!.name,
          }
        : { kind: 'valid' };
    }

    // Which entities are valid does not depend on the order in which the sites
    // were opened: the closest earlier site already includes all before it.
    function earlierBuildUsage() {
      let closest: ReturnType<RegionPeer['getState']> | undefined;
      for (const peer of regionPeers) {
        const state = peer.getState();
        if (
          state.buildOrder < buildOrder &&
          (!closest || state.buildOrder > closest.buildOrder)
        )
          closest = state;
      }
      return closest?.getBuildUsage() ?? {};
    }

    function inspectBuildRules(layout: Layout, before = earlierBuildUsage()) {
      const structural = inspectLayout(
        get().site,
        layout.entities,
        buildings,
        unknownTypes,
        fixed,
      );
      const { issues, used } = applyBuildLimits(
        {
          limits: fixture.buildLimits,
          entities: layout.entities,
          issues: structural.issues,
          buildings,
          fixedBus: fixed.bus,
        },
        before,
      );
      // Excluded entities no longer carry the depot bus.
      const bus =
        issues.size === structural.issues.size
          ? structural.bus
          : layoutDepotBus(
              fixed.bus,
              layout.entities.filter(({ id }) => !issues.has(id)),
              buildings,
            );
      return { occupied: structural.occupied, issues, bus, used };
    }

    function currentInspection() {
      const { layout, site } = get();
      const before = earlierBuildUsage();
      const earlier = JSON.stringify(before);
      if (
        inspected?.layout !== layout ||
        inspected.site !== site ||
        inspected.earlier !== earlier
      )
        inspected = {
          layout,
          site,
          earlier,
          ...inspectBuildRules(layout, before),
        };
      return inspected;
    }

    function getDerived() {
      const inspection = currentInspection();
      const { layout, site } = inspection;
      if (derived?.inspection !== inspection) {
        const { occupied, issues, bus } = inspection;
        const connectedPorts = new Map<string, readonly number[]>();
        for (const entity of layout.entities) {
          const building = buildings.get(entity.typeId)!;
          if (entity.lanes || issues.has(entity.id)) continue;
          const connected = building.ports.flatMap((port, index) =>
            portConnectsToTransport(entity, building, port, (cell) => {
              const medium = port.medium ?? 'belt';
              const neighbor = transportOccupantAt(occupied, cell, medium);
              if (!neighbor || issues.has(neighbor.id)) return undefined;
              const definition = buildings.get(neighbor.typeId)!;
              const portToPort =
                building.transport !== 'bridge' &&
                definition.transport !== 'bridge' &&
                (isBeltJunction(building.transport) ||
                  isBeltJunction(definition.transport) ||
                  building.transport === 'admission' ||
                  definition.transport === 'admission' ||
                  (medium === 'pipe' &&
                    (building.fluidStorage || definition.fluidStorage)));
              return {
                lanes: lanesOf(neighbor),
                contacts: portToPort
                  ? beltPortContactsAt(
                      cell,
                      neighbor,
                      definition,
                      definition.ports,
                      undefined,
                      medium,
                    )
                  : [],
              };
            })
              ? [index]
              : [],
          );
          if (connected.length) connectedPorts.set(entity.id, connected);
        }
        derived = {
          layout,
          site,
          occupied,
          bus,
          connectedPorts,
          issues,
          inspection,
          power: resolvePowerCoverage(layout.entities, buildings, issues),
          stats: layoutStats(site, occupied, layout.entities, buildings),
        };
      }
      return derived;
    }

    function neighboringTransport(
      occupied: ReturnType<typeof createOccupancy>,
      cell: Cell,
      medium: TransportMedium,
    ) {
      const entity = transportOccupantAt(occupied, cell, medium);
      if (!entity || getDerived().issues.has(entity.id)) return undefined;
      const building = buildings.get(entity.typeId)!;
      return {
        lanes: lanesOf(entity),
        contacts:
          building.transport === 'belt' || building.transport === 'bridge'
            ? []
            : beltPortContactsAt(
                cell,
                entity,
                building,
                building.ports,
                undefined,
                medium,
              ),
      };
    }

    function inspectPorts(entity: PlacedEntity) {
      const { occupied, connectedPorts, issues } = getDerived();
      const building = buildings.get(entity.typeId)!;
      const explicit = lanesOf(entity);
      const lanes =
        building.transportMedium === 'pipe' &&
        building.transport === 'bridge' &&
        !explicit.length
          ? manualPipeBridgeLanes(entity, occupied, buildings, issues)
          : explicit;
      if (lanes.length) {
        const medium = building.transportMedium;
        const ports = lanes.flatMap<Port>(({ from, to }) => [
          { side: from, kind: 'in', index: 0, medium },
          { side: to, kind: 'out', index: 0, medium },
        ]);
        return ports.map((port) => ({
          ...port,
          connected:
            !getDerived().issues.has(entity.id) &&
            portConnectsToTransport(
              { ...entity, rotation: 0 },
              building,
              port,
              (cell) => neighboringTransport(occupied, cell, medium ?? 'belt'),
            ),
        }));
      }
      const connected = connectedPorts.get(entity.id);
      return building.ports.map((port, index) => ({
        ...rotatePort(port, entity.rotation),
        connected: connected?.includes(index) ?? false,
      }));
    }

    function entityAt(cell: Cell) {
      const entity = getDerived().occupied.get(cellKey(cell))?.entity;
      return entity && !infrastructureEntities.has(entity) ? entity : undefined;
    }

    function getSelectedTransportSection() {
      const { selectedIds, layout } = get();
      const [id] = selectedIds;
      if (!id || selectedIds.length !== 1) return null;
      if (
        selectedTransportCache?.layout === layout &&
        selectedTransportCache.site === get().site &&
        selectedTransportCache.id === id
      )
        return selectedTransportCache.section;
      const start = layout.entities.find((entity) => entity.id === id);
      const type = start && buildings.get(start.typeId);
      let section: SelectedTransportSection | null = null;
      // A bridge can carry two tracks, so always start on a plain segment.
      if (start && type?.transport === 'belt') {
        const medium = type.transportMedium ?? 'belt';
        const { occupied, issues } = getDerived();
        const result = traceTransportSection(start, (cell) => {
          const entity = transportOccupantAt(occupied, cell, medium);
          if (!entity || issues.has(entity.id)) return [];
          const building = buildings.get(entity.typeId);
          if (!building || (building.transportMedium ?? 'belt') !== medium)
            return [];
          if (building.transport === 'belt') return lanesOf(entity);
          if (building.transport !== 'bridge') return [];
          return (
            entity.lanes ??
            (medium === 'pipe'
              ? manualPipeBridgeLanes(entity, occupied, buildings, issues)
              : [])
          );
        });
        if (result) {
          const connected = (track: TransportTrack, kind: Port['kind']) =>
            portConnectsToTransport(
              { ...track, rotation: 0 },
              { width: 1, height: 1 },
              {
                side: kind === 'in' ? track.from : track.to,
                kind,
                index: 0,
              },
              (cell) => neighboringTransport(occupied, cell, medium),
            );
          const [first] = result.tracks;
          const last = result.tracks.at(-1);
          section = {
            ...result,
            medium,
            startConnected: !result.closed && !!first && connected(first, 'in'),
            endConnected: !result.closed && !!last && connected(last, 'out'),
          };
        }
      }
      selectedTransportCache = { layout, site: get().site, id, section };
      return section;
    }

    function select(ids: readonly string[], extend: boolean) {
      const { selectedIds } = get();
      const next = extend ? [...new Set([...selectedIds, ...ids])] : ids;
      if (
        next.length !== selectedIds.length ||
        next.some((id, index) => id !== selectedIds[index])
      )
        set({ selectedIds: next });
    }

    function selectRectangle(from: Cell, to: Cell) {
      const rect = cellRectangle(from, to);
      const matched = get().layout.entities.filter((entity) => {
        const building = buildings.get(entity.typeId)!;
        const size = rotateFootprint(
          building.width,
          building.height,
          entity.rotation,
        );
        return (
          entity.x < rect.x + rect.width &&
          entity.x + size.width > rect.x &&
          entity.y < rect.y + rect.height &&
          entity.y + size.height > rect.y
        );
      });
      select(
        matched.map(({ id }) => id),
        true,
      );
    }

    function selectedEntities() {
      const { layout, selectedIds } = get();
      const selected = new Set(selectedIds);
      return layout.entities.filter(({ id }) => selected.has(id));
    }

    function pipeBudget(ignoredIds?: ReadonlySet<string>) {
      const limit = fixture.site.pipeLimit;
      if (limit === undefined) return Infinity;
      return (
        limit -
        get().layout.entities.filter(
          ({ id, typeId }) =>
            !ignoredIds?.has(id) && isPipeDevice(buildings.get(typeId)),
        ).length
      );
    }

    function checkGroup<T extends GroupPosition>(
      positions: T[],
      ignoredIds?: ReadonlySet<string>,
    ) {
      const { occupied, bus, issues } = getDerived();
      let remaining = pipeBudget(ignoredIds);
      const pending = new Map<string, number>();
      const checked = positions.map((position) => {
        const building = buildings.get(position.typeId)!;
        let result: PlacementResult = building.unavailable
          ? { kind: 'unavailable', reason: building.unavailable }
          : classifyPlacement(
              get().site,
              occupied,
              building,
              position,
              position.rotation,
              ignoredIds,
            );
        if (
          result.kind === 'valid' &&
          isPipeDevice(building) &&
          --remaining < 0
        )
          result = { kind: 'pipe-limit', limit: fixture.site.pipeLimit! };
        if (
          !ignoredIds &&
          result.kind === 'valid' &&
          limits.some(({ typeId }) => typeId === position.typeId)
        ) {
          const next =
            (pending.get(position.typeId) ??
              count(get().layout.entities, position.typeId)) + 1;
          pending.set(position.typeId, next);
          result = quota(position.typeId, next);
        }
        return { ...position, result };
      });
      const proposedBus = positions.some(
        ({ typeId }) => buildings.get(typeId)?.busRole,
      )
        ? layoutDepotBus(
            fixed.bus,
            [
              ...get().layout.entities.filter(
                ({ id }) =>
                  !ignoredIds?.has(id) &&
                  (!issues.has(id) || issues.get(id)?.kind === 'depot-bus'),
              ),
              ...checked.filter(({ result }) => result.kind === 'valid'),
            ],
            buildings,
          )
        : bus;
      const result = checked.map((position) =>
        position.result.kind === 'valid'
          ? {
              ...position,
              result: classifyBusPlacement(
                buildings.get(position.typeId)!,
                position,
                position.rotation,
                proposedBus,
              ),
            }
          : position,
      );
      if (
        ignoredIds &&
        proposedBus !== bus &&
        result.every(({ result }) => result.kind === 'valid')
      ) {
        const stranded = get().layout.entities.some(
          (entity) =>
            !ignoredIds.has(entity.id) &&
            !issues.has(entity.id) &&
            classifyBusPlacement(
              buildings.get(entity.typeId)!,
              entity,
              entity.rotation,
              proposedBus,
            ).kind !== 'valid',
        );
        if (stranded)
          return result.map((position) => ({
            ...position,
            result: { kind: 'depot-bus-dependent' } as const,
          }));
      }
      return result;
    }

    function previewMove(delta: Cell, rotation: Rotation = 0) {
      const moving = selectedEntities();
      if (!moving.length) return [];
      const ignoredIds = new Set(moving.map(({ id }) => id));
      if (rotation === 0) {
        const translated = moving.map((entity) => ({
          ...entity,
          x: entity.x + delta.x,
          y: entity.y + delta.y,
        }));
        return checkGroup(translated, ignoredIds);
      }
      const group = measureGroup(moving, buildings);
      const center = {
        x: group.center.x + delta.x,
        y: group.center.y + delta.y,
      };
      return checkGroup(
        positionGroup(group, buildings, center, rotation),
        ignoredIds,
      );
    }

    function previewPaste(cursor: Cell, rotation: Rotation) {
      const { clipboard } = get();
      return clipboard?.regionId === fixture.region.id
        ? checkGroup(positionGroup(clipboard, buildings, cursor, rotation))
        : [];
    }

    function validate(
      building: BuildingDefinition & { beltCoreOnly?: boolean },
      anchor: Cell,
      rotation: Rotation,
    ): PlacementResult {
      if (isPipeDevice(building) && pipeBudget() <= 0)
        return { kind: 'pipe-limit', limit: fixture.site.pipeLimit! };
      if (
        building.unique &&
        get().layout.entities.some(({ typeId }) => typeId === building.id)
      )
        return { kind: 'unique', name: building.name, typeId: building.id };
      if (limits.some(({ typeId }) => typeId === building.id)) {
        const result = quota(
          building.id,
          count(get().layout.entities, building.id) + 1,
        );
        if (result.kind !== 'valid') return result;
      }
      return classifyPlacement(
        get().site,
        getDerived().occupied,
        building,
        anchor,
        rotation,
        undefined,
        getDerived().bus,
      );
    }

    function preview(tool: PlacementTool, cursor: Cell) {
      const building = buildings.get(tool.typeId);
      if (!building?.placeable) return null;
      const candidate = (rotation: Rotation) => {
        const anchor = anchorAtCursor(cursor, building, rotation);
        return {
          anchor,
          rotation,
          result: validate(building, anchor, rotation),
        };
      };
      const manual = candidate(tool.rotation);
      if (
        building.transport === 'admission' &&
        manual.result.kind === 'valid'
      ) {
        const { occupied, issues } = getDerived();
        const connects = (
          { anchor, rotation }: typeof manual,
          toMachine: boolean,
        ) =>
          building.ports.some((port) =>
            portConnectsToTransport(
              { ...anchor, rotation },
              building,
              port,
              (cell) => {
                const medium = port.medium ?? 'belt';
                const neighbor = transportOccupantAt(occupied, cell, medium);
                if (!neighbor || issues.has(neighbor.id)) return undefined;
                const definition = buildings.get(neighbor.typeId)!;
                if (toMachine === Boolean(definition.transport))
                  return undefined;
                return {
                  lanes: toMachine ? [] : lanesOf(neighbor),
                  contacts: beltPortContactsAt(
                    cell,
                    neighbor,
                    definition,
                    definition.ports,
                    undefined,
                    medium,
                  ),
                };
              },
            ),
          );
        // Preserve a manually connected controller and snap only to a unique rotation.
        if (connects(manual, true) || connects(manual, false)) return manual;
        const alternatives = ([0, 90, 180, 270] as const)
          .filter((rotation) => rotation !== tool.rotation)
          .map(candidate)
          .filter(({ result }) => result.kind === 'valid')
          .filter((entry) => connects(entry, true));
        return alternatives.length === 1 ? alternatives[0]! : manual;
      }
      if (!building.busDock || manual.result.kind === 'valid') return manual;
      const alternatives = ([0, 90, 180, 270] as const)
        .filter((rotation) => rotation !== tool.rotation)
        .map(candidate)
        .filter(({ result }) => result.kind === 'valid');
      return alternatives.length === 1 ? alternatives[0]! : manual;
    }

    function previewBelt(
      waypoints: readonly Cell[],
      medium: TransportMedium = 'belt',
    ): BeltTile[] {
      const { site } = get();
      const margin = transportMargin(site, medium);
      const [start] = waypoints;
      const segment = medium === 'pipe' ? pipe : belt;
      if (
        !segment ||
        !start ||
        waypoints.some(
          ({ x, y }) =>
            !Number.isInteger(x) ||
            !Number.isInteger(y) ||
            x < -1 - margin ||
            y < -1 - margin ||
            x > site.width + margin ||
            y > site.height + margin,
        )
      )
        return [];

      const { occupied, connectedPorts, issues } = getDerived();
      const path = traceBeltPath(waypoints, {
        medium,
        contactsAt: (cell) => {
          const entity = transportOccupantAt(occupied, cell, medium);
          const building = entity && buildings.get(entity.typeId);
          if (
            !entity ||
            !building ||
            issues.has(entity.id) ||
            building.transport === 'belt' ||
            (building.transport === 'bridge' &&
              (medium === 'belt' || entity.lanes))
          )
            return undefined;
          const contacts = beltPortContactsAt(
            cell,
            entity,
            building,
            building.ports,
            medium === 'pipe' || isBeltJunction(building.transport)
              ? connectedPorts.get(entity.id)
              : undefined,
            medium,
          );
          if (
            !contacts.length &&
            classifyPlacement(site, occupied, segment, cell, 0).kind === 'valid'
          )
            return undefined;
          if (building.transport !== 'bridge') return contacts;
          const lanes = manualPipeBridgeLanes(
            entity,
            occupied,
            buildings,
            issues,
          );
          return contacts.map((contact) => ({
            ...contact,
            connected:
              contact.connected ||
              lanes.some(({ from, to }) =>
                contact.kind === 'in'
                  ? contact.side === to
                  : contact.side === from,
              ),
          }));
        },
        canStartAt: (cell) =>
          classifyPlacement(site, occupied, segment, cell, 0).kind === 'valid',
        canRouteThrough: (cell) => {
          const result = classifyPlacement(site, occupied, segment, cell, 0);
          if (result.kind === 'valid') return true;
          if (result.kind !== 'overlap') return false;
          const entity = transportOccupantAt(occupied, cell, medium);
          const role = entity && buildings.get(entity.typeId)?.transport;
          return role === 'belt' || role === 'bridge';
        },
      });
      const seen = new Set<string>();
      const repeated = new Set<string>();
      for (const cell of path) {
        const key = cellKey(cell);
        if (seen.has(key)) repeated.add(key);
        seen.add(key);
      }
      const hasDirection = waypoints.some((cell) => !sameCell(start, cell));
      let remaining = medium === 'pipe' ? pipeBudget() : Infinity;
      const tiles = path.map(
        (
          { x, y, from, to, missingPort, endsAtPort },
          index,
        ): BeltTile | null => {
          const cell = { x, y };
          const lane = { from, to };
          const rotation = beltRotation(lane);
          const key = cellKey(cell);
          const result: BeltPlacementResult = missingPort
            ? { kind: 'missing-port', portKind: missingPort }
            : repeated.has(key) || from === to
              ? { kind: 'overlap', name: segment.name, typeId: segment.id }
              : classifyPlacement(site, occupied, segment, cell, rotation);
          const tile: BeltTile = {
            ...cell,
            typeId: segment.id,
            rotation,
            lanes: [lane],
            result,
            endsAtPort,
          };
          const existing = transportOccupantAt(occupied, cell, medium);
          if (
            result.kind !== 'overlap' ||
            repeated.has(key) ||
            from === to ||
            !existing
          )
            return tile;
          const definition = buildings.get(existing.typeId);
          const role = definition?.transport;
          if (role !== 'belt' && role !== 'bridge') return tile;

          const original =
            role === 'belt' ? (lanesOf(existing)[0] ?? null) : null;
          const atStart = index === 0 && sameCell(cell, start);
          if (!hasDirection) {
            if (!original || !isStraightBelt(original))
              return { ...tile, result: { kind: 'bridge-needs-straight' } };
            if (!atStart) return { ...tile, result: { kind: 'parallel-belt' } };
            return {
              ...tile,
              rotation: existing.rotation,
              lanes: [original],
              result: { kind: 'awaiting-direction' },
            };
          }

          const position = atStart
            ? 'start'
            : index === path.length - 1 && !endsAtPort
              ? 'end'
              : 'middle';
          const replacement = classifyBeltOverlap(original, lane, position);
          if (replacement === 'connect-belt') {
            const blocked = beltConnectionOccupied(
              cell,
              atStart ? to : from,
              atStart ? 'out' : 'in',
              (neighbor) => neighboringTransport(occupied, neighbor, medium),
            );
            return blocked
              ? { ...tile, result: { kind: 'belt-connection-occupied' } }
              : null;
          }
          if (replacement !== 'bridge' && !isBeltJunction(replacement))
            return { ...tile, result: { kind: replacement } };
          const building = transportTypes.get(`${medium}:${replacement}`);
          if (!building || !original || !definition?.removable) return tile;
          const rotationForReplacement =
            replacement === 'bridge'
              ? 0
              : beltJunctionRotation(replacement, building.ports, original);
          if (rotationForReplacement === undefined) return tile;
          let validation = classifyPlacement(
            site,
            occupied,
            building,
            cell,
            rotationForReplacement,
            new Set([existing.id]),
          );
          if (
            validation.kind === 'valid' &&
            isPipeDevice(building) &&
            --remaining < 0
          )
            validation = { kind: 'pipe-limit', limit: site.pipeLimit! };
          return {
            ...cell,
            typeId: building.id,
            rotation: rotationForReplacement,
            lanes: replacement === 'bridge' ? [original, lane] : undefined,
            result: validation,
            replaceId: existing.id,
            junctionSide:
              replacement === 'splitter'
                ? lane.to
                : replacement === 'converger'
                  ? lane.from
                  : undefined,
            endsAtPort: replacement === 'converger' ? true : endsAtPort,
          };
        },
      );
      if (tiles.at(-1) === null) {
        const preceding = tiles.at(-2);
        if (preceding) preceding.endsAtPort = true;
      }
      const preview = tiles.filter((tile) => tile !== null);
      const last = preview.at(-1);
      const lane = last?.lanes?.at(-1);
      if (
        last?.result.kind === 'valid' &&
        lane &&
        !last.endsAtPort &&
        portConnectsToTransport(
          { ...last, rotation: 0 },
          segment,
          { side: lane.to, kind: 'out', index: 0 },
          (cell) => neighboringTransport(occupied, cell, medium),
        )
      ) {
        last.endsAtPort = true;
      }
      return preview;
    }

    function setLayout(layout: Layout, selectedIds = get().selectedIds) {
      const existing = new Set(layout.entities.map(({ id }) => id));
      const remaining = selectedIds.filter((id) => existing.has(id));
      set({
        layout,
        selectedIds:
          remaining.length === selectedIds.length ? selectedIds : remaining,
      });
    }

    function restoreHistory(patches: Patch[]) {
      const before = get().layout;
      const layout = applyPatches(before, patches);
      const previouslyPlaced = new Map(
        before.entities.map((entity) => [entity.id, entity]),
      );
      const exceeded = exceededByChange(before, layout);
      if (exceeded) {
        set({ blockedPlacement: exceeded });
        return false;
      }
      const previousIssues = getDerived().issues;
      const { issues } = inspectBuildRules(layout);
      for (const entity of layout.entities) {
        const issue = issues.get(entity.id);
        const building = buildings.get(entity.typeId);
        // The plan session expands the configurable pipe margin after a redo.
        if (
          !issue ||
          (issue.kind === 'outside' && building && isPipeTransport(building))
        )
          continue;
        const old = previouslyPlaced.get(entity.id);
        if (
          previousIssues.get(entity.id)?.kind !== issue.kind ||
          old?.typeId !== entity.typeId ||
          old.x !== entity.x ||
          old.y !== entity.y ||
          old.rotation !== entity.rotation
        ) {
          set({ blockedPlacement: issue });
          return false;
        }
      }
      set({ blockedPlacement: null });
      setLayout(layout);
      return true;
    }

    // No action may raise the number of a building beyond its build limit.
    function exceededByChange(before: Layout, after: Layout) {
      for (const { typeId } of limits) {
        const used = count(after.entities, typeId);
        if (used <= count(before.entities, typeId)) continue;
        const result = quota(typeId, used);
        if (result.kind !== 'valid') return result;
      }
      return undefined;
    }

    function commit(change: (draft: Layout) => void, selectAdded = false) {
      const before = get().layout;
      const [layout, forward, inverse] = produceWithPatches(before, change);
      const exceeded = exceededByChange(before, layout);
      if (exceeded) {
        set({ blockedPlacement: exceeded });
        return false;
      }
      for (const typeId of uniqueTypes) {
        const count = layout.entities.filter(
          (entity) => entity.typeId === typeId,
        ).length;
        if (
          count > 1 &&
          count >
            before.entities.filter((entity) => entity.typeId === typeId).length
        )
          return false;
      }
      past.push({ forward, inverse });
      future.length = 0;
      setLayout(
        layout,
        selectAdded
          ? layout.entities.slice(before.entities.length).map(({ id }) => id)
          : undefined,
      );
      return true;
    }

    function addEntity(draft: Layout, entity: GroupPosition) {
      while (loadedIds.has(`placed-${draft.nextId}`)) draft.nextId += 1;
      const id = `placed-${draft.nextId}`;
      draft.entities.push({ ...entity, id });
      draft.nextId += 1;
      return id;
    }

    function replaceLayout(entities: readonly PlacedEntity[]) {
      for (const typeId of unknownTypes) buildings.delete(typeId);
      unknownTypes.clear();
      for (const { typeId } of entities) {
        if (buildings.has(typeId)) continue;
        unknownTypes.add(typeId);
        buildings.set(typeId, {
          ...unknownBuilding(typeId),
          beltCoreOnly: false,
          countAs: 'building',
        });
      }
      loadedIds = new Set(entities.map(({ id }) => id));
      past.length = 0;
      future.length = 0;
      set({
        layout: { entities: entities.slice(), nextId: 1 },
        categoryId: initialCategoryId,
        tool: null,
        selectedIds: [],
        focusRequest: null,
        clipboard: null,
      });
    }

    function fillStress() {
      const remaining = 2000 - get().layout.entities.length;
      if (remaining <= 0 || !belt || belt.unique) return false;
      const machine = [...buildings.values()].find(
        ({ countAs, placeable, unique }) =>
          countAs === 'building' && placeable && !unique,
      );
      const occupied = new Map(getDerived().occupied);
      const positions: GroupPosition[] = [];
      const { site } = get();
      for (let y = 0; y < site.height && positions.length < remaining; y += 1) {
        for (
          let x = 0;
          x < site.width && positions.length < remaining;
          x += 1
        ) {
          const cell = { x, y };
          if (occupied.has(cellKey(cell))) continue;
          const building =
            machine &&
            positions.length % 8 === 0 &&
            classifyPlacement(site, occupied, machine, cell, 0).kind === 'valid'
              ? machine
              : belt;
          if (
            classifyPlacement(site, occupied, building, cell, 0).kind !==
            'valid'
          )
            continue;
          const position = {
            ...cell,
            typeId: building.id,
            rotation: 0,
          } as const;
          positions.push(position);
          const entity = { ...position, id: '' };
          for (const covered of cellsOf({ ...building, ...position })) {
            occupied.set(cellKey(covered), {
              ...covered,
              name: building.name,
              entity,
            });
          }
        }
      }
      if (!positions.length) return false;
      return commit((draft) => {
        for (const position of positions) addEntity(draft, position);
      });
    }

    function drawBelt(waypoints: readonly Cell[], medium?: TransportMedium) {
      const tiles = previewBelt(waypoints, medium);
      if (!tiles.length || tiles.some(({ result }) => result.kind !== 'valid'))
        return false;

      return commit((draft) => {
        for (const { x, y, typeId, rotation, lanes, replaceId } of tiles) {
          const segment = { x, y, typeId, rotation, ...(lanes && { lanes }) };
          if (replaceId) {
            const index = draft.entities.findIndex(
              ({ id }) => id === replaceId,
            );
            draft.entities[index] = {
              ...segment,
              id: replaceId,
            };
          } else {
            addEntity(draft, segment);
          }
        }
      });
    }

    function moveSelection(delta: Cell, rotation: Rotation = 0) {
      if (delta.x === 0 && delta.y === 0 && rotation === 0) return false;
      const positions = previewMove(delta, rotation);
      if (
        !positions.length ||
        positions.some(({ result }) => result.kind !== 'valid')
      )
        return false;
      const byId = new Map(
        positions.map((position) => [position.id, position]),
      );
      return commit((draft) => {
        for (const entity of draft.entities) {
          const position = byId.get(entity.id);
          if (position) {
            entity.x = position.x;
            entity.y = position.y;
            entity.rotation = position.rotation;
            if (rotation !== 0 && position.lanes) entity.lanes = position.lanes;
          }
        }
      });
    }

    function deleteSelection() {
      const { issues } = getDerived();
      const ids = new Set(
        selectedEntities()
          .filter(
            ({ id, typeId }) =>
              buildings.get(typeId)?.removable ||
              issues.get(id)?.kind === 'unique',
          )
          .map(({ id }) => id),
      );
      if (!ids.size) return false;
      const { bus } = getDerived();
      const entities = get().layout.entities;
      if (
        entities.some(
          ({ id, typeId }) => ids.has(id) && buildings.get(typeId)?.busRole,
        )
      ) {
        const remaining = entities.filter(({ id }) => !ids.has(id));
        const nextBus = layoutDepotBus(
          fixed.bus,
          remaining.filter(({ id }) => !issues.has(id)),
          buildings,
        );
        const strands = remaining.some((entity) => {
          const building = buildings.get(entity.typeId)!;
          return (
            !issues.has(entity.id) &&
            classifyBusPlacement(building, entity, entity.rotation, bus)
              .kind === 'valid' &&
            classifyBusPlacement(building, entity, entity.rotation, nextBus)
              .kind !== 'valid'
          );
        });
        if (strands) {
          set({ blockedPlacement: { kind: 'depot-bus-dependent' } });
          return false;
        }
      }
      return commit((draft) => {
        draft.entities = draft.entities.filter(({ id }) => !ids.has(id));
        for (const entity of draft.entities) {
          const outletId = entity.config?.conduitOutletId;
          if (outletId && ids.has(outletId) && entity.config) {
            delete entity.config.conduitOutletId;
            if (!Object.keys(entity.config).length) delete entity.config;
          }
        }
      });
    }

    function paste(cursor: Cell, rotation: Rotation) {
      const positions = previewPaste(cursor, rotation);
      if (
        !positions.length ||
        positions.some(({ result }) => result.kind !== 'valid')
      )
        return false;
      const links = get().clipboard?.conduitLinks ?? [];
      return commit((draft) => {
        const start = draft.entities.length;
        const ids = positions.map(({ x, y, typeId, rotation, lanes, config }) =>
          addEntity(draft, {
            x,
            y,
            typeId,
            rotation,
            ...(lanes && { lanes }),
            ...(config && { config }),
          }),
        );
        for (const [from, to] of links) {
          const entity = draft.entities[start + from];
          const conduitOutletId = ids[to];
          if (entity && conduitOutletId) {
            entity.config = { ...entity.config, conduitOutletId };
          }
        }
      }, true);
    }

    function configureConduit(id: string, outletId: string | undefined) {
      const { entities } = get().layout;
      const index = entities.findIndex((entity) => entity.id === id);
      const inlet = entities[index];
      if (
        !inlet ||
        buildings.get(inlet.typeId)?.conduitEnd !== 'inlet' ||
        inlet.config?.conduitOutletId === outletId
      )
        return false;
      if (outletId !== undefined) {
        const outlet = entities.find((entity) => entity.id === outletId);
        const { issues } = getDerived();
        if (
          !outlet ||
          buildings.get(outlet.typeId)?.conduitEnd !== 'outlet' ||
          issues.has(outletId) ||
          issues.has(id) ||
          entities.some(
            (entity) =>
              entity.id !== id &&
              buildings.get(entity.typeId)?.conduitEnd === 'inlet' &&
              entity.config?.conduitOutletId === outletId,
          )
        )
          return false;
      }
      return commit((draft) => {
        const entity = draft.entities[index]!;
        if (outletId !== undefined) {
          entity.config = { ...entity.config, conduitOutletId: outletId };
        } else if (entity.config) {
          delete entity.config.conduitOutletId;
          if (!Object.keys(entity.config).length) delete entity.config;
        }
      });
    }

    function configure(
      command: Extract<
        EditorCommand,
        { kind: 'set-recipe' | 'set-port-item' | 'set-controller-limit' }
      >,
    ) {
      const index = get().layout.entities.findIndex(
        ({ id }) => id === command.id,
      );
      const entity = get().layout.entities[index];
      const building = entity && buildings.get(entity.typeId);
      if (!entity || !building || building.unavailable) return false;

      const config = { ...entity.config };
      const selected = selectEventRecipes(get().eventTags);
      const recipes = building.recipes?.filter(selected);
      if (command.kind === 'set-recipe') {
        const recipe = recipes?.find(({ id }) => id === command.recipeId);
        if (
          command.recipeId === config.recipeId ||
          (command.recipeId && !recipe)
        )
          return false;
        if (command.recipeId) config.recipeId = command.recipeId;
        else delete config.recipeId;
        if (building.configurableRecipeOutputs && config.portItems) {
          const portItems = { ...config.portItems };
          for (const [key, itemId] of Object.entries(portItems)) {
            const port = building.ports.find(
              (entry) => portKey(entry) === key && entry.kind === 'out',
            );
            if (
              !port ||
              !recipeOutputMatchesPort(recipe, port, items.get(itemId))
            )
              delete portItems[key];
          }
          if (Object.keys(portItems).length) config.portItems = portItems;
          else delete config.portItems;
        }
      } else {
        const output = building.ports.find(
          (port) => port.kind === 'out' && portKey(port) === command.port,
        );
        const controller = building.transport === 'admission';
        if (!output) return false;
        if (command.kind === 'set-controller-limit') {
          const limit = command.perMinute;
          if (
            !controller ||
            limit === config.portLimits?.[command.port] ||
            (limit !== undefined && (!Number.isFinite(limit) || limit <= 0))
          )
            return false;
          const limits = { ...config.portLimits };
          if (limit !== undefined) limits[command.port] = limit;
          else delete limits[command.port];
          if (Object.keys(limits).length) config.portLimits = limits;
          else delete config.portLimits;
        } else {
          if (
            (!controller &&
              !building.depot &&
              !building.configurableRecipeOutputs) ||
            command.itemId === config.portItems?.[command.port]
          )
            return false;
          if (command.itemId !== undefined) {
            const item = items.get(command.itemId);
            if (
              item?.transport !== (output.medium ?? 'belt') ||
              (output.fluidDomain && output.fluidDomain !== item.fluidDomain) ||
              (building.configurableRecipeOutputs &&
                !recipeOutputMatchesPort(
                  recipes?.find(({ id }) => id === config.recipeId),
                  output,
                  item,
                ))
            )
              return false;
          }
          const portItems = { ...config.portItems };
          if (command.itemId) portItems[command.port] = command.itemId;
          else delete portItems[command.port];
          if (Object.keys(portItems).length) config.portItems = portItems;
          else delete config.portItems;
        }
      }
      return commit((draft) => {
        if (Object.keys(config).length) draft.entities[index]!.config = config;
        else delete draft.entities[index]!.config;
      });
    }

    return {
      powerOverlay: false,
      togglePowerOverlay: () =>
        set(({ powerOverlay }) => ({ powerOverlay: !powerOverlay })),
      site: fixture.site,
      layout: { entities: fixture.fixedEntities.slice(), nextId: 1 },
      selectedIds: [],
      focusRequest: null,
      clipboard: null,
      categoryId: initialCategoryId,
      tool: null,
      beltTypeId: belt?.id,
      pipeTypeId: pipe?.id,
      selectCategory: (id) => {
        if (id !== get().categoryId && categories.has(id)) {
          set({ categoryId: id, tool: null });
        }
      },
      selectTool: (id) => {
        const building = buildings.get(id);
        if (building?.placeable) {
          set({
            categoryId: building.categoryId,
            tool: { typeId: id, rotation: 0 },
          });
        }
      },
      rotateTool: (direction) => {
        const { tool } = get();
        if (tool && tool.typeId !== belt?.id && tool.typeId !== pipe?.id) {
          const rotation = rotateBy(tool.rotation, direction === 1 ? 90 : -90);
          set({ tool: { ...tool, rotation } });
        }
      },
      cancelTool: () => {
        if (get().tool) set({ tool: null });
      },
      preview,
      previewBelt,
      previewMove,
      previewPaste,
      selectAt: (cell, extend = false) => {
        const entity = cell && entityAt(cell);
        select(entity ? [entity.id] : [], extend);
      },
      selectRectangle,
      selectEntity: (id) => {
        if (get().layout.entities.some((entity) => entity.id === id))
          select([id], false);
      },
      selectEntities: (ids, focus = false) => {
        const wanted = new Set(ids);
        const selectedIds = get()
          .layout.entities.filter(({ id }) => wanted.has(id))
          .map(({ id }) => id);
        if (!selectedIds.length) return;
        set({
          selectedIds,
          tool: null,
          focusRequest: focus ? { id: selectedIds[0]! } : null,
        });
      },
      selectionCenter: () => {
        const selected = selectedEntities();
        return selected.length
          ? measureGroup(selected, buildings).center
          : null;
      },
      copySelection: () => {
        const entities = selectedEntities().filter(
          ({ typeId }) =>
            !uniqueTypes.has(typeId) &&
            buildings.get(typeId)?.removable &&
            !buildings.get(typeId)?.unavailable,
        );
        if (!entities.length) return false;
        set({
          clipboard: {
            ...copyGroup(entities, buildings),
            regionId: fixture.region.id,
          },
        });
        return true;
      },
      entityAt,
      inspectPorts,
      replaceLayout,
      isCellOccupied: (cell) => getDerived().occupied.has(cellKey(cell)),
      getConnectedPorts: () => getDerived().connectedPorts,
      getSelectedTransportSection,
      requiredPipeMargin(limit) {
        if (!limit) return 0;
        const { site, layout } = get();
        let minimum = 0;
        for (const entity of layout.entities) {
          const pipe = buildings.get(entity.typeId);
          if (!pipe || !isPipeTransport(pipe)) continue;
          const size = rotateFootprint(
            pipe.width,
            pipe.height,
            entity.rotation,
          );
          const needed = Math.max(
            -entity.x,
            -entity.y,
            entity.x + size.width - site.width,
            entity.y + size.height - site.height,
          );
          // An import may already contain invalid entities beyond the old boundary.
          if (needed <= limit) minimum = Math.max(minimum, needed);
        }
        return minimum;
      },
      blockedPlacement: null,
      setRegionPeers: (peers) => {
        regionPeers = peers;
      },
      buildOrder,
      getBuildUsage: () => currentInspection().used,
      getBuildLimits: () =>
        limits.flatMap((rule) => {
          const building = buildings.get(rule.typeId);
          return building
            ? [
                {
                  ...rule,
                  name: building.name,
                  used:
                    count(get().layout.entities, rule.typeId) +
                    (rule.scope === 'region' ? reservations(rule.typeId) : 0),
                },
              ]
            : [];
        }),
      getIssues: () => getDerived().issues,
      getPowerCoverage: () => getDerived().power,
      getStats: () => getDerived().stats,
      execute: (command) => {
        if (get().blockedPlacement) set({ blockedPlacement: null });
        if (
          command.kind === 'set-recipe' ||
          command.kind === 'set-port-item' ||
          command.kind === 'set-controller-limit'
        )
          return configure(command);
        if (command.kind === 'draw-belt')
          return drawBelt(command.waypoints, command.medium);
        if (command.kind === 'fill-stress') return fillStress();
        if (command.kind === 'move-selection')
          return moveSelection(command.delta, command.rotation);
        if (command.kind === 'delete-selection') return deleteSelection();
        if (command.kind === 'set-conduit-outlet')
          return configureConduit(command.id, command.outletId);
        if (command.kind === 'paste')
          return paste(command.cursor, command.rotation);
        const building = buildings.get(command.typeId);
        if (
          !building?.placeable ||
          validate(building, command.cell, command.rotation).kind !== 'valid'
        )
          return false;
        return commit((draft) => {
          addEntity(draft, {
            typeId: command.typeId,
            ...command.cell,
            rotation: command.rotation,
          });
        });
      },
      undo: () => {
        if (get().blockedPlacement) set({ blockedPlacement: null });
        const entry = past.at(-1);
        if (!entry || !restoreHistory(entry.inverse)) return false;
        past.pop();
        future.push(entry);
        return true;
      },
      redo: () => {
        if (get().blockedPlacement) set({ blockedPlacement: null });
        const entry = future.at(-1);
        if (!entry || !restoreHistory(entry.forward)) return false;
        future.pop();
        past.push(entry);
        return true;
      },
    };
  });
}

export type PlannerEditor = ReturnType<typeof createEditor>;

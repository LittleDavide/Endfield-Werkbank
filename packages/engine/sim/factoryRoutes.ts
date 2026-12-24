import type { BuildingDefinition, PlannerFixture } from '../data/schema';
import { unknownBuilding } from '../data/unknownBuilding';
import {
  beltRotation,
  classifyBeltOverlap,
  portContact,
  sideVector,
  straightBelt,
  type BeltLane,
} from '../domain/belts';
import { inspectLimitedLayout } from '../domain/buildLimits';
import { cellKey, type Cell } from '../domain/geometry';
import {
  classifyPlacement,
  createSiteInfrastructure,
  transportMargin,
  transportOccupantAt,
  type PlacedEntity,
} from '../domain/placement';
import { portKey, type Port, type TransportMedium } from '../domain/ports';
import { compileTopology } from './topology';

export type FactoryEndpoint = { entity: PlacedEntity; port: Port };
export type Track = { id: string; lane: BeltLane };
type Tile = {
  cell: Cell;
  lane: BeltLane;
  type: BuildingDefinition;
  replace?: PlacedEntity;
  crossing?: BeltLane;
};
type Cursor = {
  cell: Cell;
  from: Port['side'];
  cost: number;
  priority: number;
  previous?: Cursor;
  via?: Tile;
};
const sides = ['N', 'E', 'S', 'W'] as const;
const opposite = { N: 'S', E: 'W', S: 'N', W: 'E' } as const;
const sameLane = (a: BeltLane, b: BeltLane) =>
  a.from === b.from && a.to === b.to;
const distance = (a: Cell, b: Cell) =>
  Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
const weight = ({ lane, crossing }: Tile) =>
  64 + (lane.to !== opposite[lane.from] ? 4 : 0) + Number(Boolean(crossing));

class Frontier {
  private entries: Cursor[] = [];

  push(entry: Cursor) {
    const list = this.entries;
    let at = list.length;
    list.push(entry);
    while (at > 0) {
      const parent = (at - 1) >>> 1;
      if (list[parent]!.priority <= entry.priority) break;
      list[at] = list[parent]!;
      at = parent;
    }
    list[at] = entry;
  }

  pop() {
    const list = this.entries;
    if (!list.length) return undefined;
    const first = list[0]!;
    const tail = list.pop()!;
    if (!list.length) return first;
    let at = 0;
    while (at * 2 + 1 < list.length) {
      let child = at * 2 + 1;
      if (
        child + 1 < list.length &&
        list[child + 1]!.priority < list[child]!.priority
      )
        child++;
      if (tail.priority <= list[child]!.priority) break;
      list[at] = list[child]!;
      at = child;
    }
    list[at] = tail;
    return first;
  }
}

function siteLayout(model: PlannerFixture, entities: readonly PlacedEntity[]) {
  const types = new Map(model.buildings.map((type) => [type.id, type]));
  const unknown = new Set<string>();
  for (const { typeId } of entities) {
    if (types.has(typeId)) continue;
    types.set(typeId, unknownBuilding(typeId));
    unknown.add(typeId);
  }
  return {
    types,
    ...inspectLimitedLayout(
      model.site,
      entities,
      types,
      unknown,
      createSiteInfrastructure(
        model.infrastructure ?? [],
        types,
        model.fixedEntities,
      ),
      model.buildLimits,
    ),
  };
}

export function connectFactoryRoute(
  model: PlannerFixture,
  entities: readonly PlacedEntity[],
  source: FactoryEndpoint,
  sink: FactoryEndpoint,
  medium: TransportMedium,
  keepFree: readonly Cell[] = [],
  budget = { remaining: 35_000 },
  keepEntities?: ReadonlySet<string>,
) {
  const { types, occupied, issues } = siteLayout(model, entities);
  if (issues.has(source.entity.id) || issues.has(sink.entity.id))
    return undefined;
  const segment = model.buildings.find(
    (type) =>
      type.placeable &&
      type.transport === 'belt' &&
      (type.transportMedium ?? 'belt') === medium,
  );
  const bridge = model.buildings.find(
    (type) =>
      type.placeable &&
      type.transport === 'bridge' &&
      (type.transportMedium ?? 'belt') === medium,
  );
  if (
    !segment ||
    source.port.kind !== 'out' ||
    sink.port.kind !== 'in' ||
    (source.port.medium ?? 'belt') !== medium ||
    (sink.port.medium ?? 'belt') !== medium ||
    (source.port.fluidDomain &&
      sink.port.fluidDomain &&
      source.port.fluidDomain !== sink.port.fluidDomain)
  )
    return undefined;
  const begin = portContact(
    source.entity,
    types.get(source.entity.typeId)!,
    source.port,
  );
  const end = portContact(
    sink.entity,
    types.get(sink.entity.typeId)!,
    sink.port,
  );
  const margin = transportMargin(model.site, medium);
  const target = cellKey(end.adjacent);
  const blocked = new Set(keepFree.map(cellKey));
  blocked.delete(cellKey(begin.adjacent));
  blocked.delete(target);
  const tileCache = new Map<string, Tile | undefined>();
  function tile(cell: Cell, lane: BeltLane): Tile | undefined {
    if (lane.from === lane.to) return undefined;
    const key = `${cellKey(cell)}:${lane.from}:${lane.to}`;
    if (tileCache.has(key)) return tileCache.get(key);
    let result: Tile | undefined;
    if (
      classifyPlacement(model.site, occupied, segment!, cell, 0).kind ===
      'valid'
    ) {
      result = { cell, lane, type: segment! };
    } else if (bridge) {
      const existing = transportOccupantAt(occupied, cell, medium);
      const type = existing && types.get(existing.typeId);
      if (
        existing &&
        !keepEntities?.has(existing.id) &&
        type?.transport === 'belt' &&
        type.removable &&
        !issues.has(existing.id)
      ) {
        const cross = existing.lanes?.[0] ?? straightBelt(existing.rotation);
        if (
          classifyBeltOverlap(cross, lane, 'middle') === 'bridge' &&
          classifyPlacement(
            model.site,
            occupied,
            bridge,
            cell,
            0,
            new Set([existing.id]),
          ).kind === 'valid'
        )
          result = {
            cell,
            lane,
            type: bridge,
            replace: existing,
            crossing: cross,
          };
      }
    }
    tileCache.set(key, result);
    return result;
  }
  if (
    !sides.some((from) => tile(end.adjacent, { from, to: opposite[end.side] }))
  )
    return undefined;
  const start: Cursor = {
    cell: begin.adjacent,
    from: opposite[begin.side],
    cost: 0,
    priority: 0,
  };
  const frontier = new Frontier();
  frontier.push(start);
  const cost = new Map<string, number>();
  let best: { cursor: Cursor; last: Tile; cost: number } | undefined;
  for (
    let cursor = frontier.pop();
    cursor && budget.remaining-- > 0;
    cursor = frontier.pop()
  ) {
    if (best && cursor.priority >= best.cost) break;
    if (cellKey(cursor.cell) === target) {
      const last = tile(cursor.cell, {
        from: cursor.from,
        to: opposite[end.side],
      });
      if (last && (!best || cursor.cost + weight(last) < best.cost))
        best = { cursor, last, cost: cursor.cost + weight(last) };
      continue;
    }
    for (const to of sides) {
      const via = tile(cursor.cell, { from: cursor.from, to });
      if (!via) continue;
      const offset = sideVector(to);
      const cell = { x: cursor.cell.x + offset.x, y: cursor.cell.y + offset.y };
      if (
        blocked.has(cellKey(cell)) ||
        cell.x < -margin ||
        cell.y < -margin ||
        cell.x >= model.site.width + margin ||
        cell.y >= model.site.height + margin
      )
        continue;
      const from = opposite[to];
      const key = `${cellKey(cell)}:${from}`;
      const next = cursor.cost + weight(via);
      if ((cost.get(key) ?? Infinity) <= next) continue;
      cost.set(key, next);
      frontier.push({
        cell,
        from,
        cost: next,
        priority: next + (distance(cell, end.adjacent) + 1) * 64,
        previous: cursor,
        via,
      });
    }
  }
  if (!best) return undefined;
  const tiles = [best.last];
  for (
    let cursor: Cursor | undefined = best.cursor;
    cursor?.via;
    cursor = cursor.previous
  )
    tiles.push(cursor.via);
  tiles.reverse();
  if (new Set(tiles.map(({ cell }) => cellKey(cell))).size !== tiles.length)
    return undefined;
  const used = new Set(entities.map(({ id }) => id));
  const replacements = new Map<string, PlacedEntity>();
  const added: PlacedEntity[] = [];
  const crossings: Track[] = [];
  const tracks = tiles.map(({ cell, lane, type, replace, crossing }): Track => {
    let id = replace?.id ?? `calc-${medium}-${cell.x}-${cell.y}`;
    if (!replace) {
      while (used.has(id)) id += '-track';
      used.add(id);
    }
    const entity = {
      ...cell,
      id,
      typeId: type.id,
      rotation: replace ? (0 as const) : beltRotation(lane),
      lanes: crossing ? [crossing, lane] : [lane],
    };
    if (replace && crossing) {
      replacements.set(id, entity);
      crossings.push({ id, lane: crossing });
    } else added.push(entity);
    return { id, lane };
  });
  return {
    entities: [
      ...entities.map((entity) => replacements.get(entity.id) ?? entity),
      ...added,
    ],
    tracks,
    crossings,
    from: begin.inside,
    to: end.inside,
    cells: tracks.length,
    bends: tracks.filter(({ lane }) => lane.to !== opposite[lane.from]).length,
  };
}

type Connection = {
  source: FactoryEndpoint;
  input: Port;
  itemId: string;
  tracks: Track[];
  medium: TransportMedium;
};

function traceSingleInputs(
  model: PlannerFixture,
  entities: readonly PlacedEntity[],
  machine: PlacedEntity,
) {
  const topology = compileTopology(entities, model);
  const byId = new Map(entities.map((entity) => [entity.id, entity]));
  const building = (entity: PlacedEntity) =>
    model.buildings.find(({ id }) => id === entity.typeId)!;
  const target = topology.nodes.find(
    ({ id, kind }) => id === machine.id && kind === 'machine',
  );
  if (!target?.recipe) return [];
  const result: Connection[] = [];
  for (const index of target.inputs) {
    const port = topology.ports[index]!;
    const input = building(machine).ports.find(
      (entry) => entry.kind === 'in' && portKey(entry) === port.key,
    );
    if (!input) continue;
    const tracks: Track[] = [];
    const seen = new Set<number>();
    let upstream = port.peer;
    while (upstream >= 0) {
      const link = topology.ports[upstream]!;
      const node = topology.nodes[link.node]!;
      const entity = byId.get(node.id);
      if (!entity || seen.has(link.node)) break;
      seen.add(link.node);
      if (
        node.track &&
        node.inputs.length === 1 &&
        (building(entity).transport === 'belt' ||
          building(entity).transport === 'bridge')
      ) {
        tracks.push({
          id: node.id,
          lane: { from: node.track.from, to: node.track.to },
        });
        upstream = topology.ports[node.inputs[0]!]!.peer;
        continue;
      }
      const output = building(entity).ports.find(
        (entry) => entry.kind === 'out' && portKey(entry) === link.key,
      );
      const itemId =
        link.item ??
        (node.recipe?.outputs.length === 1
          ? node.recipe.outputs[0]?.item
          : undefined);
      if (
        output &&
        itemId &&
        tracks.length &&
        target.recipe.inputs.some(({ item }) => item === itemId)
      )
        result.push({
          source: { entity, port: output },
          input,
          itemId,
          tracks: tracks.reverse(),
          medium: input.medium ?? 'belt',
        });
      break;
    }
  }
  return result;
}

export function removeTransportTracks(
  model: PlannerFixture,
  entities: readonly PlacedEntity[],
  tracks: readonly Track[],
) {
  const removed = new Map<string, BeltLane[]>();
  for (const { id, lane } of tracks) {
    const lanes = removed.get(id) ?? [];
    lanes.push(lane);
    removed.set(id, lanes);
  }
  const next = entities.flatMap((entity) => {
    if (!removed.has(entity.id)) return [entity];
    const tracks =
      entity.lanes?.filter(
        (lane) =>
          !removed.get(entity.id)!.some((removed) => sameLane(lane, removed)),
      ) ?? [];
    const type = model.buildings.find(({ id }) => id === entity.typeId);
    if (type?.transport !== 'bridge' || tracks.length !== 1) return [];
    const segment = model.buildings.find(
      (entry) =>
        entry.transport === 'belt' &&
        entry.transportMedium === type.transportMedium,
    );
    const lane = tracks[0]!;
    return segment
      ? [
          {
            ...entity,
            typeId: segment.id,
            lanes: tracks,
            rotation: beltRotation(lane),
          },
        ]
      : [];
  });
  return next;
}

export function optimizeMachineInputs(
  model: PlannerFixture,
  entities: readonly PlacedEntity[],
  id: string,
) {
  const machine = entities.find((entity) => entity.id === id);
  if (!machine) return undefined;
  const original = traceSingleInputs(model, entities, machine);
  const moving = original.filter(
    ({ itemId, input }) =>
      !input.activation &&
      original.filter(
        (other) => !other.input.activation && other.itemId === itemId,
      ).length > 1,
  );
  if (moving.length < 2 || moving.length > 4) return undefined;
  const fixed = original.filter((line) => !moving.includes(line));
  const tracks = moving.flatMap(({ tracks }) => tracks);
  const base = removeTransportTracks(model, entities, tracks);
  const removed = new Set(tracks.map(({ id }) => id));
  const machineType = model.buildings.find(({ id }) => id === machine.typeId)!;
  const initial = siteLayout(model, entities);
  const before = {
    cells: removed.size,
    bends: moving
      .flatMap(({ tracks }) => tracks)
      .filter(({ lane }) => lane.to !== opposite[lane.from]).length,
  };
  type Routed = NonNullable<ReturnType<typeof connectFactoryRoute>> & {
    itemId: string;
    input: Port;
    sourceId: string;
  };
  type Result = {
    entities: PlacedEntity[];
    paths: Routed[];
    after: typeof before;
  };
  let best: Result | undefined;
  let remaining = 110;
  const search = { remaining: 80_000 };
  const fixedPorts = new Set(fixed.map(({ input }) => portKey(input)));
  function solve(
    layout: readonly PlacedEntity[],
    paths: Routed[],
    inputs: ReadonlySet<string>,
    outputs: ReadonlySet<string>,
    cells: number,
    bends: number,
  ) {
    if (remaining <= 0 || search.remaining <= 0) return;
    const score = best?.after ?? before;
    if (cells > score.cells || (cells === score.cells && bends >= score.bends))
      return;
    const line = moving[paths.length];
    if (!line) {
      const retained = fixed.every(({ tracks }) =>
        tracks.every(({ id, lane }) =>
          layout.some(
            (entity) =>
              entity.id === id &&
              (entity.lanes ?? [straightBelt(entity.rotation)]).some((entry) =>
                sameLane(entry, lane),
              ),
          ),
        ),
      );
      if (
        retained &&
        ![...siteLayout(model, layout).issues.keys()].some(
          (id) => !initial.issues.has(id),
        )
      )
        best = { entities: [...layout], paths, after: { cells, bends } };
      return;
    }
    const sourceType = model.buildings.find(
      ({ id }) => id === line.source.entity.typeId,
    )!;
    const candidates = sourceType.ports
      .filter(
        (port) =>
          port.kind === 'out' &&
          (port.medium ?? 'belt') === line.medium &&
          (!port.fluidDomain ||
            port.fluidDomain === line.source.port.fluidDomain) &&
          // A configured depot source supplies only its assigned port.
          (!sourceType.depot || portKey(port) === portKey(line.source.port)),
      )
      .flatMap((source) =>
        machineType.ports
          .filter(
            (port) =>
              port.kind === 'in' &&
              !port.activation &&
              (port.medium ?? 'belt') === line.medium &&
              (!port.fluidDomain ||
                port.fluidDomain === line.input.fluidDomain),
          )
          .filter((port) => !inputs.has(portKey(port)))
          .map((input) => ({
            source,
            input,
            lower:
              distance(
                portContact(line.source.entity, sourceType, source).adjacent,
                portContact(machine!, machineType, input).adjacent,
              ) + 1,
          })),
      );
    const sourceChange = (port: Port) =>
      Number(portKey(port) !== portKey(line.source.port));
    for (const { source, input, lower } of candidates.sort(
      (a, b) =>
        a.lower - b.lower || sourceChange(a.source) - sourceChange(b.source),
    )) {
      const outKey = `${line.source.entity.id}:${portKey(source)}`;
      if (
        outputs.has(outKey) ||
        cells + lower > (best?.after.cells ?? before.cells) ||
        remaining-- <= 0
      )
        continue;
      const route = connectFactoryRoute(
        model,
        layout,
        { entity: line.source.entity, port: source },
        { entity: machine!, port: input },
        line.medium,
        [],
        search,
      );
      if (!route) continue;
      solve(
        route.entities,
        [
          ...paths,
          {
            ...route,
            itemId: line.itemId,
            input,
            sourceId: line.source.entity.id,
          },
        ],
        new Set([...inputs, portKey(input)]),
        new Set([...outputs, outKey]),
        cells + route.cells,
        bends + route.bends,
      );
    }
  }
  solve(
    base,
    [],
    fixedPorts,
    new Set(
      fixed.map(({ source }) => `${source.entity.id}:${portKey(source.port)}`),
    ),
    0,
    0,
  );
  return best ? { ...(best as Result), before, original, fixed } : undefined;
}

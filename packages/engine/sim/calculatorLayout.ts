import {
  buildLimitRules,
  exceededBuildLimit,
  inspectLimitedLayout,
} from '../domain/buildLimits';
import type { BuildingDefinition, PlannerFixture } from '../data/schema';
import { unknownBuilding } from '../data/unknownBuilding';
import { portContact } from '../domain/belts';
import { groupFormationRows } from '../domain/formations';
import {
  cellKey,
  rotateFootprint,
  type Cell,
  type CellRectangle,
  type Rotation,
} from '../domain/geometry';
import {
  classifyPlacement,
  createSiteInfrastructure,
  type PlacedEntity,
} from '../domain/placement';
import {
  portKey,
  rotatePort,
  type Port,
  type TransportMedium,
} from '../domain/ports';
import { resolvePowerCoverage } from '../domain/power';
import {
  connectFactoryRoute,
  removeTransportTracks,
  type Track,
} from './factoryRoutes';

export interface RouteNeed {
  itemId: string;
  medium: TransportMedium;
  fluidDomain?: Port['fluidDomain'];
  kind: Port['kind'];
  perMinute: number;
  reserve?: number;
  activation?: true;
  limitInput?: true;
}

export interface ProposedRoute extends Omit<RouteNeed, 'limitInput'> {
  from: Cell;
  to: Cell;
  tracks: Track[];
  crossings: Track[];
  machineId: string;
  capacityPerMinute: number;
}

type Draft = { entities: PlacedEntity[]; routes: ProposedRoute[] };
type Endpoint = {
  entity: PlacedEntity;
  building: BuildingDefinition;
  port: Port;
};
const rotations = [0, 90, 180, 270] as const;
const compactBeltExtraAttempts = 2;
const compactBeltExtraRouteBudget = 12_000;
const alternateInletAttempts = 2;
const alternateInletRouteBudget = 3_000;
const multiInputCandidateRouteBudget = 12_000;
const distance = (a: Cell, b: Cell) =>
  Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

function accepts(port: Port, need: RouteNeed) {
  return (
    (port.medium ?? 'belt') === need.medium &&
    (!port.fluidDomain || port.fluidDomain === need.fluidDomain) &&
    (!port.activation ||
      (need.activation && port.activation.itemId === need.itemId))
  );
}

export function routeCapacity(model: PlannerFixture, medium: TransportMedium) {
  return medium === 'pipe'
    ? (model.logistics?.pipeItemsPerMinute ?? 0)
    : (model.logistics?.beltItemsPerMinute ?? 0);
}

type DirectPorts = Partial<Record<Port['kind'], Endpoint>>;

function adjacent({ entity, building, port }: Endpoint) {
  return portContact(entity, building, port).adjacent;
}

// Floating-point demand (e.g. 23.999999999999996) must not add a full
// simulation tick to the controller interval. Never round fractional demand.
function controllerRate(rate: number) {
  const nearest = Math.round(rate);
  return Math.abs(rate - nearest) <= 4 * Number.EPSILON * rate ? nearest : rate;
}

// Move only simple belt machines. Mixed modules remain fixed anchors, with
// their configured ports, pipes, and other products left exactly as planned.
export function compactBeltChains(
  model: PlannerFixture,
  initial: Draft,
  links: ReadonlyMap<ProposedRoute, ProposedRoute>,
  original: readonly PlacedEntity[],
) {
  const definitions = new Map(
    model.buildings.map((building) => [building.id, building]),
  );
  const protectedIds = new Map(original.map((e) => [e.id, e]));
  const layoutIssues = (entities: PlacedEntity[]) =>
    inspectLimitedLayout(
      model.site,
      entities,
      definitions,
      new Set(),
      infrastructure,
      model.buildLimits,
    ).issues;
  const infrastructure = createSiteInfrastructure(
    model.infrastructure ?? [],
    definitions,
    model.fixedEntities,
  );
  function endpoint(draft: Draft, route: ProposedRoute) {
    const entity = draft.entities.find(({ id }) => id === route.machineId);
    const building = entity && definitions.get(entity.typeId);
    if (!entity || !building) return undefined;
    const track = route.kind === 'out' ? route.tracks[0] : route.tracks.at(-1);
    const tile = draft.entities.find(({ id }) => id === track?.id);
    if (!tile) return undefined;
    const port = building.ports.find((port) => {
      const contact = portContact(entity, building, port);
      return (
        port.kind === route.kind &&
        accepts(port, route) &&
        cellKey(contact.adjacent) === cellKey(tile) &&
        cellKey(contact.inside) ===
          cellKey(route.kind === 'out' ? route.from : route.to)
      );
    });
    return port ? { entity, port, building } : undefined;
  }
  function cost({ entities }: Draft) {
    let cells = 0;
    let bridges = 0;
    for (const entity of entities) {
      const b = definitions.get(entity.typeId)!;
      if (b.transportMedium === 'pipe') continue;
      if (b.transport === 'bridge') bridges++;
      if (
        b.transport === 'belt' ||
        b.transport === 'bridge' ||
        b.transport === 'admission'
      )
        cells++;
    }
    return { cells, bridges };
  }
  function prune(draft: Draft) {
    // Release only planner-generated support. In particular, never remove
    // the user's dock, change an existing hub selection or detach a live bus.
    const used = new Set(
      draft.routes.flatMap((r) => [cellKey(r.from), cellKey(r.to)]),
    );
    let entities = draft.entities.filter((e) => {
      const b = definitions.get(e.typeId)!;
      return (
        protectedIds.has(e.id) ||
        !b.busDock ||
        !b.depot ||
        b.ports.some((p) => used.has(cellKey(portContact(e, b, p).inside)))
      );
    });
    for (const e of entities.toReversed()) {
      if (protectedIds.has(e.id)) continue;
      const b = definitions.get(e.typeId)!;
      if (!b.powerRange && b.busRole !== 'seed') continue;
      const next = entities.filter((other) => other !== e);
      if (
        b.powerRange
          ? !resolvePowerCoverage(next, definitions).unpowered.size
          : !layoutIssues(next).size
      )
        entities = next;
    }
    return { ...draft, entities };
  }
  function detach(
    draft: Draft,
    taken: Set<ProposedRoute>,
    moving: Set<string>,
  ) {
    const removed = [...taken].flatMap((r) => r.tracks);
    const routes = draft.routes.filter((route) => !taken.has(route));
    const removedLane = ({ id, lane }: Track) =>
      removed.some(
        (t) =>
          t.id === id && t.lane.from === lane.from && t.lane.to === lane.to,
      );
    if (routes.some((r) => r.tracks.some(removedLane))) return undefined;
    const released = new Set(
      [...taken].filter((r) => r.kind === 'in').map((r) => cellKey(r.from)),
    );
    const entities = removeTransportTracks(model, draft.entities, removed)
      .filter((e) => !moving.has(e.id))
      .map((e) => {
        const b = definitions.get(e.typeId)!;
        if (!b.depot || !e.config?.portItems) return e;
        const portItems = { ...e.config.portItems };
        for (const port of b.ports)
          if (
            port.kind === 'out' &&
            released.has(cellKey(portContact(e, b, port).inside)) &&
            !protectedIds.get(e.id)?.config?.portItems?.[portKey(port)]
          )
            delete portItems[portKey(port)];
        return { ...e, config: { ...e.config, portItems } };
      });
    return { entities, routes };
  }
  function moduleFor(id: string) {
    const routes = initial.routes.filter((r) => r.machineId === id);
    const input = routes.find((r) => r.kind === 'in');
    const output = routes.find((r) => r.kind === 'out');
    if (
      !input ||
      !output ||
      routes.length !== 2 ||
      routes.some((r) => r.medium !== 'belt' || r.reserve || r.activation)
    )
      return undefined;
    const moving = endpoint(initial, input);
    const recipe = moving?.entity.config?.recipeId;
    if (!moving || !recipe || protectedIds.has(id)) return undefined;
    return { id, input, output, recipe, building: moving.building };
  }

  type Module = NonNullable<ReturnType<typeof moduleFor>>;
  function rebuild(
    draft: Draft,
    chain: Module[],
    source?: Endpoint,
    sink?: Endpoint,
  ) {
    const taken = new Set(chain.flatMap((m) => [m.input, m.output]));
    for (const route of taken) {
      const peer = links.get(route);
      if (peer) taken.add(peer);
    }
    if ([...taken].some((route) => !draft.routes.includes(route)))
      return undefined;
    const base = detach(draft, taken, new Set(chain.map((m) => m.id)));
    if (!base) return undefined;
    let current = prune(base);
    if (source && sink) {
      // Clear the corridor before placement. The module builder must restore
      // power to every affected consumer before the move can be accepted.
      const from = adjacent(source);
      const to = adjacent(sink);
      current.entities = current.entities.filter(
        (e) =>
          protectedIds.has(e.id) ||
          !definitions.get(e.typeId)?.powerRange ||
          distance(from, e) + distance(e, to) > distance(from, to),
      );
    }
    let downstream = sink;
    for (const part of chain) {
      const first = part === chain.at(-1);
      const direct: DirectPorts = {
        in: first ? source : undefined,
        out: downstream,
      };
      const needs = [part.input, part.output].map(
        ({ kind, medium, itemId, perMinute, tracks }) => ({
          kind,
          medium,
          itemId,
          perMinute,
          limitInput:
            first &&
            kind === 'in' &&
            !source &&
            tracks.some(({ id }) => {
              const tile = draft.entities.find((e) => e.id === id);
              return (
                tile && definitions.get(tile.typeId)?.transport === 'admission'
              );
            })
              ? (true as const)
              : undefined,
        }),
      );
      const next = buildProductionModule(
        model,
        current,
        part.building,
        part.recipe,
        needs,
        { keepExisting: false, demandSized: true, direct },
      );
      if (!next) return undefined;
      if (first) return prune(next);
      // The temporary inlet proves that the next upstream stage has a
      // reachable receiving port. Remove its lane before routing that stage.
      const inlet = next.routes.slice(-2).find((r) => r.kind === 'in')!;
      downstream = endpoint(next, inlet);
      const pending = detach(next, new Set([inlet]), new Set());
      if (!downstream || !pending) return undefined;
      current = pending;
    }
    return undefined;
  }

  let draft = initial;
  const improvements: Draft[] = [];
  const seen = new Set<string>();
  let remaining = 12;
  for (const route of links.keys()) {
    if (seen.has(route.machineId)) continue;
    const tail = moduleFor(route.machineId);
    if (!tail) continue;
    const after = links.get(tail.output);
    if (after && moduleFor(after.machineId)) continue;
    const chain = [tail];
    let before = links.get(tail.input);
    while (before && chain.length < remaining) {
      const previous = moduleFor(before.machineId);
      if (!previous || chain.some((m) => m.id === previous.id)) break;
      // A fully flexible chain needs one fixed end to place against.
      if (!after && !links.has(previous.input)) break;
      chain.push(previous);
      before = links.get(previous.input);
    }
    if (!before && !after) continue;
    const source = before && endpoint(draft, before);
    const sink = after && endpoint(draft, after);
    if ((before && !source) || (after && !sink)) continue;
    for (const part of chain) seen.add(part.id);
    remaining -= chain.length;
    const next = rebuild(draft, chain, source, sink);
    if (
      next &&
      cost(next).cells < cost(draft).cells &&
      cost(next).bridges <= cost(draft).bridges &&
      !layoutIssues(next.entities).size
    ) {
      improvements.push(next);
      draft = next;
    }
    if (remaining <= 0) break;
  }
  // Detaching one lane can turn an old bridge into a plain belt. Keep
  // route identity for the pairing pass, then drop retired crossing lanes.
  return improvements.reverse().map(({ entities, routes }) => ({
    entities,
    routes: routes.map((route) => ({
      ...route,
      crossings: route.crossings.filter(({ id, lane }) =>
        entities
          .find((e) => e.id === id)
          ?.lanes?.some(
            (other) => other.from === lane.from && other.to === lane.to,
          ),
      ),
    })),
  }));
}

export function buildProductionModule(
  model: PlannerFixture,
  initial: Draft,
  type: BuildingDefinition,
  recipeId: string,
  needs: readonly RouteNeed[],
  placement?: {
    keepExisting: boolean;
    demandSized?: boolean;
    direct?: DirectPorts;
    acceptsFootprint?: (area: CellRectangle) => boolean;
  },
) {
  const definitions = new Map(
    model.buildings.map((building) => [building.id, building]),
  );
  const unknown = new Set<string>();
  for (const { typeId } of initial.entities) {
    if (definitions.has(typeId)) continue;
    definitions.set(typeId, unknownBuilding(typeId));
    unknown.add(typeId);
  }
  const infrastructure = createSiteInfrastructure(
    model.infrastructure ?? [],
    definitions,
    model.fixedEntities,
  );
  const devices = model.buildings.filter(({ placeable }) => placeable);
  const inspect = ({ entities }: Draft) => ({
    entities,
    ...inspectLimitedLayout(
      model.site,
      entities,
      definitions,
      unknown,
      infrastructure,
      model.buildLimits,
    ),
  });
  const rules = buildLimitRules(model.buildLimits);
  const limited = new Set(rules.map(({ typeId }) => typeId));
  // Counting is only worth it for limited types: this runs in the inner loop.
  const atBuildLimit = (typeId: string, entities: readonly PlacedEntity[]) =>
    limited.has(typeId) &&
    !!exceededBuildLimit(
      rules,
      typeId,
      entities.filter((entity) => entity.typeId === typeId).length + 1,
    );
  const baseline = inspect(initial);
  const projections = groupFormationRows(initial.entities, definitions);
  const usedIds = new Set(initial.entities.map(({ id }) => id));
  let sequence = 0;
  const totalBudget = { remaining: 100_000 };
  const multipleSolidInputs =
    new Set(
      needs
        .filter(({ kind, medium }) => kind === 'in' && medium === 'belt')
        .map(({ itemId }) => itemId),
    ).size > 1;
  const boundCandidateRoutes =
    multipleSolidInputs || (placement?.demandSized && needs.length > 1);
  let budget = totalBudget;
  const inletBudget = { remaining: alternateInletRouteBudget };
  const endpoints = new WeakMap<
    ProposedRoute,
    { source: Endpoint; sink: Endpoint }
  >();
  const originalIds = new Set(usedIds);
  const protectedIds = placement?.keepExisting ? originalIds : undefined;
  function make(
    building: BuildingDefinition,
    cell: Cell,
    rotation: Rotation,
  ): PlacedEntity {
    let id: string;
    do id = `calc-${String(++sequence).padStart(7, '0')}`;
    while (usedIds.has(id));
    usedIds.add(id);
    return { id, typeId: building.id, ...cell, rotation };
  }
  function placeable(
    building: BuildingDefinition,
    cell: Cell,
    rotation: Rotation,
    layout: ReturnType<typeof inspect>,
  ) {
    const size = rotateFootprint(building.width, building.height, rotation);
    if (
      atBuildLimit(building.id, layout.entities) ||
      projections.some(
        ({ area }) =>
          cell.x < area.x + area.width &&
          cell.x + size.width > area.x &&
          cell.y < area.y + area.height &&
          cell.y + size.height > area.y,
      )
    )
      return false;
    return (
      classifyPlacement(
        model.site,
        layout.occupied,
        building,
        cell,
        rotation,
        undefined,
        layout.bus,
      ).kind === 'valid'
    );
  }
  function add(draft: Draft, ...entities: PlacedEntity[]): Draft {
    return { ...draft, entities: [...draft.entities, ...entities] };
  }
  const depotAnchors = initial.entities.filter(
    ({ id, typeId }) =>
      definitions.get(typeId)?.depot && !baseline.issues.has(id),
  );
  const direct = placement?.direct;
  const fixed = direct?.out ?? direct?.in;
  const origin = fixed
    ? portContact(fixed.entity, fixed.building, fixed.port).adjacent
    : (depotAnchors[0] ?? {
        x: model.site.width / 2,
        y: model.site.height / 2,
      });
  const cells = Array.from(
    { length: model.site.width * model.site.height },
    (_, index) => ({
      x: index % model.site.width,
      y: Math.floor(index / model.site.width),
    }),
  );
  function positions(near: Cell, maxDistance: number) {
    return cells
      .filter((cell) => distance(cell, near) <= maxDistance)
      .sort(
        (a, b) =>
          distance(a, near) - distance(b, near) || a.y - b.y || a.x - b.x,
      );
  }

  function blocks(
    building: BuildingDefinition,
    cell: Cell,
    rotation: Rotation,
    keepFree: readonly Cell[],
  ) {
    const { width, height } = rotateFootprint(
      building.width,
      building.height,
      rotation,
    );
    return keepFree.some(
      ({ x, y }) =>
        x >= cell.x && y >= cell.y && x < cell.x + width && y < cell.y + height,
    );
  }

  function withPower(
    draft: Draft,
    entity: PlacedEntity,
    keepFree: readonly Cell[] = [],
  ) {
    if (
      !definitions.get(entity.typeId)?.power ||
      !resolvePowerCoverage(
        draft.entities,
        definitions,
        inspect(draft).issues,
      ).unpowered.has(entity.id)
    )
      return draft;
    const layout = inspect(draft);
    for (const mast of devices.filter(({ powerRange }) => powerRange)) {
      for (const cell of positions(entity, 14)) {
        if (
          blocks(mast, cell, 0, keepFree) ||
          !placeable(mast, cell, 0, layout)
        )
          continue;
        const supplied = add(draft, make(mast, cell, 0));
        if (
          !resolvePowerCoverage(
            supplied.entities,
            definitions,
            layout.issues,
          ).unpowered.has(entity.id)
        )
          return supplied;
      }
    }
    return undefined;
  }

  function trace(
    source: Endpoint,
    sink: Endpoint,
    need: RouteNeed,
    draft: Draft,
    machineId: string,
    keepFree: readonly Cell[],
  ) {
    const route = connectFactoryRoute(
      model,
      draft.entities,
      source,
      sink,
      need.medium,
      keepFree,
      budget,
      protectedIds,
    );
    if (!route) return undefined;
    const { limitInput, ...planned } = need;
    let entities = route.entities;
    if (limitInput) {
      const controller = devices.find(
        (building) =>
          building.transport === 'admission' &&
          !building.transportMedium &&
          building.width === 1 &&
          building.height === 1,
      );
      const input = controller?.ports.find(({ kind }) => kind === 'in');
      const output = controller?.ports.find(({ kind }) => kind === 'out');
      if (!controller || !input || !output) return undefined;
      const beforeIds = new Set(draft.entities.map(({ id }) => id));
      // Only replace a new, straight, single-lane tile, not a shared crossing.
      const track = route.tracks.find(({ id, lane }) => {
        const tile = entities.find((entry) => entry.id === id);
        return (
          !beforeIds.has(id) &&
          tile?.lanes?.length === 1 &&
          definitions.get(tile.typeId)?.transport === 'belt' &&
          rotations.some(
            (rotation) =>
              rotatePort(input, rotation).side === lane.from &&
              rotatePort(output, rotation).side === lane.to,
          )
        );
      });
      if (!track) return undefined;
      const tile = entities.find(({ id }) => id === track.id)!;
      const rotation = rotations.find(
        (turn) =>
          rotatePort(input, turn).side === track.lane.from &&
          rotatePort(output, turn).side === track.lane.to,
      )!;
      if (
        !placeable(
          controller,
          tile,
          rotation,
          inspect({
            ...draft,
            entities: entities.filter(({ id }) => id !== tile.id),
          }),
        )
      )
        return undefined;
      const key = portKey(output);
      entities = entities.map((entry) =>
        entry.id === tile.id
          ? {
              id: tile.id,
              x: tile.x,
              y: tile.y,
              typeId: controller.id,
              rotation,
              config: {
                portItems: { [key]: need.itemId },
                portLimits: { [key]: controllerRate(need.perMinute) },
              },
            }
          : entry,
      );
    }
    const proposed = {
      ...planned,
      machineId,
      from: route.from,
      to: route.to,
      capacityPerMinute: routeCapacity(model, need.medium),
      tracks: route.tracks,
      crossings: route.crossings,
    };
    if (need.kind === 'in' && need.medium === 'belt' && !limitInput)
      endpoints.set(proposed, { source, sink });
    return { entities, routes: [...draft.routes, proposed] };
  }

  function shortenBeltInlet(draft: Draft, keepFree: readonly Cell[]) {
    const input = draft.routes
      .slice(initial.routes.length)
      .find(({ kind }) => kind === 'in');
    if (
      direct?.in ||
      !input ||
      input.crossings.length ||
      input.tracks.length < 2
    )
      return draft;
    const pair = endpoints.get(input);
    if (!pair) return draft;

    const tiles = new Set(input.tracks.map(({ id }) => id));
    if (
      input.tracks.some(({ id }) => originalIds.has(id)) ||
      draft.routes.some(
        (route) =>
          route !== input && route.tracks.some(({ id }) => tiles.has(id)),
      )
    )
      return draft;

    // Keep the depot, the output route and the first valid layout as a fallback.
    const withoutInput = draft.entities.filter(({ id }) => !tiles.has(id));
    const { source, sink } = pair;
    const begin = portContact(
      source.entity,
      source.building,
      source.port,
    ).adjacent;
    const alternatives = sink.building.ports
      .filter(
        (port) =>
          port.kind === 'in' &&
          !port.activation &&
          portKey(port) !== portKey(sink.port) &&
          accepts(port, input),
      )
      .map((port) => ({
        port,
        minimum:
          distance(
            begin,
            portContact(sink.entity, sink.building, port).adjacent,
          ) + 1,
      }))
      .toSorted((a, b) => a.minimum - b.minimum)
      .slice(0, alternateInletAttempts);

    let best = draft;
    let bestLength = input.tracks.length;
    for (const { port, minimum } of alternatives) {
      if (minimum >= bestLength || inletBudget.remaining <= 0) break;
      const route = connectFactoryRoute(
        model,
        withoutInput,
        source,
        { entity: sink.entity, port },
        'belt',
        keepFree,
        inletBudget,
        protectedIds,
      );
      if (!route || route.crossings.length || route.cells >= bestLength)
        continue;
      const candidate = {
        entities: route.entities,
        routes: draft.routes.map((entry) =>
          entry === input
            ? { ...input, from: route.from, to: route.to, tracks: route.tracks }
            : entry,
        ),
      };
      if (
        [...inspect(candidate).issues.keys()].some(
          (id) => !baseline.issues.has(id),
        )
      )
        continue;
      best = candidate;
      bestLength = route.cells;
    }
    return best;
  }

  function configure(
    draft: Draft,
    { entity, port }: Endpoint,
    itemId: string,
  ): Draft {
    return {
      ...draft,
      entities: draft.entities.map((entry) =>
        entry.id === entity.id
          ? {
              ...entry,
              config: {
                ...entry.config,
                portItems: {
                  ...entry.config?.portItems,
                  [portKey(port)]: itemId,
                },
              },
            }
          : entry,
      ),
    };
  }

  // A mixed-feed module can use the belt output's depot bus for its
  // controlled inlet. Route the pipe first and the controlled inlet last.
  const outputs = needs.filter(({ kind }) => kind === 'out');
  const limitedInlets = needs.filter(({ limitInput }) => limitInput);
  const deferredInlet =
    placement?.demandSized &&
    outputs.length === 1 &&
    outputs[0]?.medium === 'belt' &&
    limitedInlets.length === 1 &&
    needs.some(({ kind, medium }) => kind === 'in' && medium === 'pipe')
      ? limitedInlets[0]
      : undefined;

  function connect(
    draft: Draft,
    endpoint: Endpoint,
    need: RouteNeed,
    keepFree: readonly Cell[],
  ): Draft | undefined {
    const otherKind = need.kind === 'in' ? 'out' : 'in';
    const nearby = portContact(
      endpoint.entity,
      endpoint.building,
      endpoint.port,
    ).adjacent;
    function tryConnection(current: Draft, other: Endpoint) {
      const out = need.kind === 'in' ? other : endpoint;
      const target = need.kind === 'in' ? endpoint : other;
      const configured = out.entity.config?.portItems?.[portKey(out.port)];
      if (
        (configured && configured !== need.itemId) ||
        (protectedIds?.has(out.entity.id) && configured !== need.itemId)
      )
        return undefined;
      const connected = trace(
        out,
        target,
        need,
        current,
        endpoint.entity.id,
        direct?.in && direct?.out ? [] : keepFree,
      );
      return (
        connected &&
        (configured === need.itemId
          ? connected
          : configure(connected, out, need.itemId))
      );
    }
    const peer = direct?.[need.kind];
    if (peer) return tryConnection(draft, peer);
    // Compare local connections within the current candidate budget and
    // keep a valid existing route as the fallback.
    const compareDepot =
      placement?.demandSized &&
      need.medium === 'belt' &&
      ((direct?.out && need.limitInput) ||
        need === deferredInlet ||
        (need.kind === 'out' &&
          outputs.filter(({ medium }) => medium === 'belt').length === 1));
    let existingRoute: Draft | undefined;
    if (!need.reserve) {
      const layout = inspect(draft);
      const existing = draft.entities
        .flatMap((entity) => {
          const building = definitions.get(entity.typeId)!;
          if (!building.depot || layout.issues.has(entity.id)) return [];
          return building.ports
            .filter((port) => port.kind === otherKind && accepts(port, need))
            .map((port) => ({ entity, building, port }));
        })
        .sort(
          (a, b) =>
            distance(
              portContact(a.entity, a.building, a.port).adjacent,
              nearby,
            ) -
            distance(
              portContact(b.entity, b.building, b.port).adjacent,
              nearby,
            ),
        );
      for (const other of existing) {
        const connected = tryConnection(draft, other);
        if (!connected) continue;
        if (!compareDepot || connected.routes.at(-1)!.tracks.length === 1)
          return connected;
        existingRoute = connected;
        break;
      }
    }
    function preferShorter(alternative: Draft | undefined) {
      if (!existingRoute || !alternative) return alternative ?? existingRoute;
      const oldLength = existingRoute.routes.at(-1)!.tracks.length;
      const newLength = alternative.routes.at(-1)!.tracks.length;
      const originalEntities = new Set(draft.entities.map(({ id }) => id));
      const footprint = alternative.entities.reduce((area, entity) => {
        const building = definitions.get(entity.typeId)!;
        return originalEntities.has(entity.id) || building.transport
          ? area
          : area + building.width * building.height;
      }, 0);
      return newLength + footprint < oldLength ? alternative : existingRoute;
    }
    const depots = devices.filter(
      (building) =>
        (need.reserve
          ? (building.solidStorage ?? building.fluidStorage ?? 0) >=
            need.reserve
          : building.depot && (building.busDock || building.fluidDepot)) &&
        building.ports.some(
          (port) => port.kind === otherKind && accepts(port, need),
        ),
    );
    function placeOther(current: Draft) {
      const layout = inspect(current);
      const nearbyCells = positions(nearby, 17);
      let candidates = 0;
      const choices = depots.flatMap((building) =>
        rotations.flatMap((rotation) =>
          building.ports
            .filter((port) => port.kind === otherKind && accepts(port, need))
            .map((port) => ({
              building,
              rotation,
              port,
              contact: portContact({ x: 0, y: 0, rotation }, building, port)
                .adjacent,
            })),
        ),
      );
      for (const next of nearbyCells) {
        for (const { building, rotation, port, contact } of choices) {
          const cell = { x: next.x - contact.x, y: next.y - contact.y };
          if (
            blocks(building, cell, rotation, keepFree) ||
            !placeable(building, cell, rotation, layout)
          )
            continue;
          if (candidates++ > 45 || budget.remaining <= 0) return undefined;
          const entity = make(building, cell, rotation);
          if (need.reserve)
            entity.config = {
              reserve: { itemId: need.itemId, capacity: need.reserve },
            };
          const powered = withPower(add(current, entity), entity, [
            ...keepFree,
            next,
          ]);
          if (!powered) continue;
          const connected = tryConnection(powered, { entity, building, port });
          if (connected) return connected;
        }
      }
      return undefined;
    }
    const connected = placeOther(draft);
    if (
      connected ||
      (need === deferredInlet && existingRoute) ||
      !depots.some(({ busDock }) => busDock)
    )
      return preferShorter(connected);
    const first = inspect(draft);
    const busSites = positions(nearby, 14).filter(
      (cell) => distance(cell, nearby) >= 5,
    );
    for (const seed of devices.filter(({ busRole }) => busRole === 'seed')) {
      let tries = 0;
      for (const cell of busSites) {
        if (blocks(seed, cell, 0, keepFree) || !placeable(seed, cell, 0, first))
          continue;
        if (tries++ >= 3 || budget.remaining <= 0) break;
        const connected = placeOther(add(draft, make(seed, cell, 0)));
        if (connected) return preferShorter(connected);
      }
    }
    return existingRoute;
  }

  const compareBeltLayouts =
    needs.length === 2 &&
    needs[0]?.kind !== needs[1]?.kind &&
    needs.every(
      ({ medium, reserve, activation }) =>
        medium === 'belt' && !reserve && !activation,
    );
  let best: { draft: Draft; beltCells: number } | undefined;
  let stopAtAttempt = 36;
  let attempts = 0;
  const routeOrder = (need: RouteNeed) =>
    need.medium === 'pipe' ? 0 : need === deferredInlet ? 2 : 1;
  const ordered = needs.toSorted((a, b) => routeOrder(a) - routeOrder(b));
  for (const cell of positions(origin, Infinity)) {
    for (const rotation of rotations) {
      if (attempts >= stopAtAttempt || totalBudget.remaining <= 0)
        return best?.draft;
      if (
        !placeable(type, cell, rotation, baseline) ||
        (placement?.acceptsFootprint &&
          !placement.acceptsFootprint({
            ...cell,
            ...rotateFootprint(type.width, type.height, rotation),
          }))
      )
        continue;
      if (
        type.unique &&
        initial.entities.some(({ typeId }) => typeId === type.id)
      )
        return undefined;
      attempts++;
      // A blocked inlet on one layout must leave time to try other rotations.
      const allotment = Math.min(
        totalBudget.remaining,
        multiInputCandidateRouteBudget,
      );
      if (boundCandidateRoutes) budget = { remaining: allotment };
      const machine = { ...make(type, cell, rotation), config: { recipeId } };
      const keepFree = type.ports
        .filter((port) =>
          needs.some(
            (need) =>
              need.kind === port.kind &&
              Boolean(port.activation) === Boolean(need.activation) &&
              accepts(port, need),
          ),
        )
        .map((port) => portContact(machine, type, port).adjacent);
      let draft = withPower(add(initial, machine), machine, keepFree);
      const used = new Set<string>();
      for (const need of ordered) {
        if (!draft) break;
        let connected: Draft | undefined;
        const fixedPeer = direct?.[need.kind];
        const target = fixedPeer && adjacent(fixedPeer);
        const proximity = (p: Port) =>
          target ? distance(target, portContact(machine, type, p).adjacent) : 0;
        const ports = target
          ? type.ports.toSorted((a, b) => proximity(a) - proximity(b))
          : type.ports;
        for (const port of ports) {
          const key = portKey(port);
          if (
            port.kind !== need.kind ||
            used.has(key) ||
            Boolean(port.activation) !== Boolean(need.activation) ||
            !accepts(port, need)
          )
            continue;
          connected = connect(
            draft,
            { entity: machine, building: type, port },
            need,
            keepFree,
          );
          if (connected) {
            used.add(key);
            break;
          }
        }
        draft = connected;
      }
      if (direct && draft) {
        const unsupplied = resolvePowerCoverage(
          draft.entities,
          definitions,
        ).unpowered;
        for (const existing of initial.entities)
          if (draft && unsupplied.has(existing.id))
            draft = withPower(draft, existing, keepFree);
      }
      if (boundCandidateRoutes)
        totalBudget.remaining -= allotment - Math.max(0, budget.remaining);
      if (
        draft &&
        ![...inspect(draft).issues.keys()].some(
          (id) => !baseline.issues.has(id),
        )
      ) {
        if (!compareBeltLayouts) return draft;
        if (!needs.some(({ limitInput }) => limitInput))
          draft = shortenBeltInlet(draft, keepFree);
        const beltCells = new Set(
          draft.routes
            .slice(initial.routes.length)
            .flatMap(({ tracks }) => tracks.map(({ id }) => id)),
        ).size;
        if (!best) {
          // Keep the first valid module as a fallback and bound extra search work.
          stopAtAttempt = Math.min(
            stopAtAttempt,
            attempts + (direct ? 6 : compactBeltExtraAttempts),
          );
          budget.remaining = Math.min(
            budget.remaining,
            compactBeltExtraRouteBudget,
          );
        }
        if (!best || beltCells < best.beltCells) best = { draft, beltCells };
      }
    }
  }
  return best?.draft;
}

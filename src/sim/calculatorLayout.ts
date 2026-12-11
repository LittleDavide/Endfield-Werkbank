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
  inspectLayout,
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

// Replace two generated depot routes without reusing any occupied lane.
export function bypassBeltDepot(
  model: PlannerFixture,
  draft: Draft,
  outbound: ProposedRoute,
  inbound: ProposedRoute,
) {
  const endpoint = (route: ProposedRoute) => {
    const entity = draft.entities.find(({ id }) => id === route.machineId);
    const building = model.buildings.find(({ id }) => id === entity?.typeId);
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
  };
  const source = endpoint(outbound);
  const target = endpoint(inbound);
  if (!source || !target || !target.entity.config?.recipeId) return undefined;
  const beltTypes = new Set(
    model.buildings
      .filter(
        ({ transport, transportMedium }) =>
          transportMedium !== 'pipe' &&
          (transport === 'belt' ||
            transport === 'bridge' ||
            transport === 'admission'),
      )
      .map(({ id }) => id),
  );
  const beltCells = (entities: readonly PlacedEntity[]) =>
    entities.filter(({ typeId }) => beltTypes.has(typeId)).length;
  const before = beltCells(draft.entities);
  const rebuild = (
    moving: Endpoint,
    fixed: Endpoint,
    directKind: 'in' | 'out',
  ) => {
    const recipeId = moving.entity.config?.recipeId;
    if (!recipeId) return undefined;
    const movingRoutes = draft.routes.filter(
      (route) => route.machineId === moving.entity.id,
    );
    if (
      movingRoutes.length !== 2 ||
      movingRoutes.some(
        ({ medium, reserve, activation }) =>
          medium !== 'belt' || reserve || activation,
      )
    )
      return undefined;
    const taken = new Set([outbound, inbound, ...movingRoutes]);
    const removed = [...taken].flatMap(({ tracks }) => tracks);
    const others = draft.routes.filter((route) => !taken.has(route));
    if (
      others.some(({ tracks }) =>
        tracks.some(({ id, lane }) =>
          removed.some(
            (track) =>
              track.id === id &&
              track.lane.from === lane.from &&
              track.lane.to === lane.to,
          ),
        ),
      )
    )
      return undefined;
    const base = removeTransportTracks(model, draft.entities, removed).filter(
      ({ id }) => id !== moving.entity.id,
    );
    const revised = buildProductionModule(
      model,
      { entities: base, routes: others },
      moving.building,
      recipeId,
      movingRoutes.map(({ kind, medium, itemId, perMinute, tracks }) => ({
        kind,
        medium,
        itemId,
        perMinute,
        limitInput:
          kind === 'in' &&
          kind !== directKind &&
          tracks.some(({ id }) => {
            const typeId = draft.entities.find(
              (entity) => entity.id === id,
            )?.typeId;
            return (
              model.buildings.find((building) => building.id === typeId)
                ?.transport === 'admission'
            );
          })
            ? true
            : undefined,
      })),
      {
        keepExisting: false,
        demandSized: true,
        direct: { kind: directKind, fixed },
      },
    );
    return revised && beltCells(revised.entities) < before
      ? revised
      : undefined;
  };
  return rebuild(target, source, 'in') ?? rebuild(source, target, 'out');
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
    direct?: { kind: 'in' | 'out'; fixed: Endpoint };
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
  );
  const devices = model.buildings.filter(({ placeable }) => placeable);
  const inspect = ({ entities }: Draft) =>
    inspectLayout(model.site, entities, definitions, unknown, infrastructure);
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
  const origin = direct
    ? portContact(direct.fixed.entity, direct.fixed.building, direct.fixed.port)
        .adjacent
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
                portLimits: { [key]: need.perMinute },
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
    if (!input || input.crossings.length || input.tracks.length < 2)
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
        keepFree,
      );
      return (
        connected &&
        (configured === need.itemId
          ? connected
          : configure(connected, out, need.itemId))
      );
    }
    if (direct && need.kind === direct.kind)
      return tryConnection(draft, direct.fixed);
    // Compare local connections within the current candidate budget and
    // keep a valid existing route as the fallback.
    const compareDepot =
      placement?.demandSized &&
      need.medium === 'belt' &&
      (need === deferredInlet ||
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
        for (const port of type.ports) {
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
            attempts + compactBeltExtraAttempts,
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

import type { BuildingDefinition, PlannerFixture } from '../data/schema';
import { portContact, straightBelt, type BeltLane } from '../domain/belts';
import { conduitPairs } from '../domain/conduits';
import {
  cellKey,
  rotateFootprint,
  type Cell,
  type CellRectangle,
} from '../domain/geometry';
import {
  createSiteInfrastructure,
  inspectLayout,
  manualPipeBridgeLanes,
  type PlacedEntity,
} from '../domain/placement';
import { portKey, rotatePort, type Port } from '../domain/ports';
import { resolvePowerCoverage } from '../domain/power';
import { recipeOutcomes, type ProductionRecipe } from '../domain/recipes';

import { storageSubmissionSeconds } from '../domain/storage';

export const TICK_MS = 100;

export interface Ingredient {
  item: string;
  quantity: number;
}

interface Recipe {
  ticks: number;
  inputs: Ingredient[];
  outputs: Ingredient[];
  outcomes?: { probability: number; outputs: Ingredient[] }[];
}

export interface Node {
  id: string;
  kind: 'lane' | 'junction' | 'machine' | 'depot' | 'tank' | 'stash';
  inputs: number[];
  outputs: number[];
  recipe?: Recipe;
  buffers?: { input: number; output: number };
  unpowered?: boolean;
  needsFluid?: boolean;
  needsActivation?: boolean;
  environmentProviders?: number[];
  environmentSupply?: { itemId: string; area: CellRectangle };
  environmentDemand?: { itemId: string; area: CellRectangle };
  track?: Cell & BeltLane & { medium?: 'pipe'; travelTicks: number };
  storage?: number;
  reserveItem?: string;
  submitEveryTicks?: number;
  allowedItem?: string;
}

interface LinkPort {
  node: number;
  entityId?: string;
  key: string;
  inside: string;
  adjacent: string;
  kind: Port['kind'];
  peer: number;
  item?: string;
  medium?: 'pipe';
  fluidDomain?: Port['fluidDomain'];
  activation?: Port['activation'];
  delay: number;
}

export function dispersionInput(
  building: BuildingDefinition,
  recipe: ProductionRecipe,
  fluidDomain: (id: string) => Port['fluidDomain'],
) {
  const [input] = recipe.inputs;
  if (
    building.environmentPadding !== undefined &&
    input &&
    recipe.inputs.length === 1 &&
    fluidDomain(input.itemId) === 'gas' &&
    recipe.tags?.includes('ConsumptionChannelRecipe') &&
    !recipe.outputs.length
  )
    return input;
  return undefined;
}

export function coversEnvironment(
  supply: NonNullable<Node['environmentSupply']>,
  demand: NonNullable<Node['environmentDemand']>,
) {
  const { x, y, width, height } = demand.area;
  return (
    supply.itemId === demand.itemId &&
    supply.area.x <= x &&
    supply.area.y <= y &&
    supply.area.x + supply.area.width >= x + width &&
    supply.area.y + supply.area.height >= y + height
  );
}

function ingredients(entries: readonly { itemId: string; quantity: number }[]) {
  const quantities = new Map<string, number>();
  for (const { itemId, quantity } of entries)
    quantities.set(itemId, (quantities.get(itemId) ?? 0) + quantity);
  return [...quantities].map(([item, quantity]) => ({ item, quantity }));
}

function compareId(a: PlacedEntity, b: PlacedEntity) {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function compileTopology(
  entities: readonly PlacedEntity[],
  model: PlannerFixture,
) {
  if (!model.logistics)
    throw new Error('Simulation requires package logistics.');
  const solidItems = new Set(
    model.items
      ?.filter(({ transport }) => transport === 'belt')
      .map(({ id }) => id),
  );
  const fluidItems = new Set(
    model.items
      ?.filter(({ transport }) => transport === 'pipe')
      .map(({ id }) => id),
  );
  const fluidDomains = new Map(
    model.items?.map(({ id, fluidDomain }) => [id, fluidDomain]),
  );
  const travelTicks = Math.ceil(
    (model.logistics.beltSecondsPerCell * 1000) / TICK_MS,
  );
  const portTicks = Math.ceil(
    60_000 / (model.logistics.beltItemsPerMinute * TICK_MS),
  );
  const pipeTravelTicks = Math.ceil(
    ((model.logistics.pipeSecondsPerCell ??
      model.logistics.beltSecondsPerCell) *
      1000) /
      TICK_MS,
  );
  const pipePortTicks = Math.ceil(
    60_000 /
      ((model.logistics.pipeItemsPerMinute ??
        model.logistics.beltItemsPerMinute) *
        TICK_MS),
  );
  const definitions = new Map(
    model.buildings.map((building) => [building.id, building]),
  );
  const known = entities
    .filter(({ typeId }) => definitions.has(typeId))
    .toSorted(compareId);
  const infrastructure = createSiteInfrastructure(
    model.infrastructure ?? [],
    definitions,
  );
  const { issues, occupied } = inspectLayout(
    model.site,
    known,
    definitions,
    new Set(),
    infrastructure,
  );
  const { unpowered } = resolvePowerCoverage(known, definitions, issues);
  const nodes: Node[] = [];
  const ports: LinkPort[] = [];
  const inputs = new Map<string, number>();
  const linked = conduitPairs(
    known.filter(({ id }) => !issues.has(id)),
    definitions,
  );
  const linkedOutlets = new Set([...linked.values()].map(({ id }) => id));

  function addNode(
    node: Node,
    position: PlacedEntity,
    footprint: { width: number; height: number },
    localPorts: readonly Port[],
  ) {
    const index = nodes.push(node) - 1;
    addPorts(index, position, footprint, localPorts);
    return index;
  }

  function addPorts(
    index: number,
    position: PlacedEntity,
    footprint: { width: number; height: number },
    localPorts: readonly Port[],
  ) {
    const node = nodes[index]!;
    for (const port of localPorts) {
      const { inside, adjacent } = portContact(position, footprint, port);
      const key = portKey(port);
      const item =
        port.kind === 'out' ? position.config?.portItems?.[key] : undefined;
      const limit = position.config?.portLimits?.[key];
      const entry: LinkPort = {
        node: index,
        ...(position.id !== node.id ? { entityId: position.id } : {}),
        key,
        kind: port.kind,
        inside: cellKey(inside),
        adjacent: cellKey(adjacent),
        peer: -1,
        item:
          item &&
          (port.medium ? fluidItems : solidItems).has(item) &&
          (!definitions.get(position.typeId)?.configurableRecipeOutputs ||
            (node.recipe?.outputs.some((output) => output.item === item) &&
              (!port.fluidDomain ||
                fluidDomains.get(item) === port.fluidDomain)))
            ? item
            : undefined,
        medium: port.medium,
        fluidDomain: port.fluidDomain,
        activation: port.activation,
        delay: Math.max(
          port.medium ? pipePortTicks : portTicks,
          limit ? Math.ceil(60_000 / (limit * TICK_MS)) : 0,
          port.activation
            ? Math.ceil(60_000 / (port.activation.perMinute * TICK_MS))
            : 0,
        ),
      };
      const portIndex = ports.push(entry) - 1;
      if (port.kind === 'in') {
        node.inputs.push(portIndex);
        inputs.set(
          `${entry.inside}|${entry.adjacent}|${entry.medium ?? 'belt'}`,
          portIndex,
        );
      } else {
        node.outputs.push(portIndex);
      }
    }
  }

  for (const entity of known) {
    if (issues.has(entity.id) || linkedOutlets.has(entity.id)) continue;
    const building = definitions.get(entity.typeId)!;
    const base = { id: entity.id, inputs: [], outputs: [] };
    const outlet = linked.get(entity.id);
    if (outlet) {
      // The two physical ends share one bounded transit lane, not the depot.
      const index = addNode(
        { ...base, kind: 'lane' },
        entity,
        building,
        building.ports,
      );
      const target = definitions.get(outlet.typeId)!;
      addPorts(index, { ...outlet, config: undefined }, target, target.ports);
      continue;
    }
    if (
      building.transport === 'belt' ||
      building.transport === 'bridge' ||
      building.transport === 'admission'
    ) {
      const medium = building.transportMedium;
      const input = building.ports.find(({ kind }) => kind === 'in');
      const output = building.ports.find(({ kind }) => kind === 'out');
      const admissionKey =
        building.transport === 'admission' && output
          ? portKey(output)
          : undefined;
      const admissionRate = admissionKey
        ? entity.config?.portLimits?.[admissionKey]
        : undefined;
      const lanes =
        building.transport === 'belt'
          ? [entity.lanes?.[0] ?? straightBelt(entity.rotation)]
          : building.transport === 'admission' && input && output
            ? [
                {
                  from: rotatePort(input, entity.rotation).side,
                  to: rotatePort(output, entity.rotation).side,
                },
              ]
            : (
                entity.lanes ??
                (medium
                  ? manualPipeBridgeLanes(entity, occupied, definitions, issues)
                  : [])
              ).slice(0, 2);
      const used = new Set<Port['side']>();
      for (const { from, to } of lanes) {
        if (from === to || used.has(from) || used.has(to)) continue;
        used.add(from);
        used.add(to);
        addNode(
          {
            ...base,
            kind: 'lane',
            inputs: [],
            outputs: [],
            allowedItem: admissionKey
              ? entity.config?.portItems?.[admissionKey]
              : undefined,
            track: {
              x: entity.x,
              y: entity.y,
              from,
              to,
              medium,
              travelTicks: Math.max(
                medium ? pipeTravelTicks : travelTicks,
                admissionRate
                  ? Math.ceil(60_000 / (admissionRate * TICK_MS))
                  : 0,
              ),
            },
          },
          { ...entity, rotation: 0 },
          building,
          [
            { side: from, index: 0, kind: 'in', medium },
            { side: to, index: 0, kind: 'out', medium },
          ],
        );
      }
    } else if (
      building.transport === 'splitter' ||
      building.transport === 'converger'
    ) {
      addNode({ ...base, kind: 'junction' }, entity, building, building.ports);
    } else if (building.depot) {
      addNode(
        { ...base, kind: 'depot', unpowered: unpowered.has(entity.id) },
        entity,
        building,
        building.ports,
      );
    } else if (
      building.fluidStorage ||
      (building.solidStorage &&
        entity.config?.reserve &&
        !entity.config?.submitToDepot)
    ) {
      const reserve = entity.config?.reserve;
      addNode(
        {
          ...base,
          kind: 'tank',
          storage: reserve
            ? Math.min(
                reserve.capacity,
                building.fluidStorage ?? building.solidStorage!,
              )
            : building.fluidStorage,
          reserveItem: reserve?.itemId,
          unpowered: unpowered.has(entity.id),
        },
        entity,
        building,
        building.ports,
      );
    } else if (building.solidStorage) {
      const seconds = entity.config?.submitToDepot
        ? storageSubmissionSeconds(building)
        : undefined;
      addNode(
        {
          ...base,
          kind: 'stash',
          storage: building.solidStorage,
          unpowered: unpowered.has(entity.id),
          submitEveryTicks: seconds
            ? Math.ceil((seconds * 1000) / TICK_MS)
            : undefined,
        },
        entity,
        building,
        building.ports,
      );
    } else if (
      building.recipes?.length ||
      building.ports.some(
        ({ medium, kind }) => medium === 'pipe' && kind === 'in',
      )
    ) {
      const source = building.recipes?.find(
        ({ id }) => id === entity.config?.recipeId,
      );
      const outcomes = source && recipeOutcomes(source, building);
      const maxima = new Map<string, number>();
      for (const outcome of outcomes ?? []) {
        for (const { item, quantity } of ingredients(outcome.outputs))
          maxima.set(item, Math.max(quantity, maxima.get(item) ?? 0));
      }
      const recipe = source &&
        outcomes && {
          ticks: Math.ceil((source.duration * 1000) / TICK_MS),
          inputs: ingredients(source.inputs),
          outputs: Array.from(maxima, ([item, quantity]) => ({
            item,
            quantity,
          })),
          outcomes:
            outcomes.length > 1
              ? outcomes.map((outcome) => ({
                  probability: outcome.probability,
                  outputs: ingredients(outcome.outputs),
                }))
              : undefined,
        };
      const area = {
        x: entity.x,
        y: entity.y,
        ...rotateFootprint(building.width, building.height, entity.rotation),
      };
      const padding = building.environmentPadding;
      const dispersion =
        source &&
        dispersionInput(building, source, (id) => fluidDomains.get(id));
      const needsFluid = source
        ? source.inputs.some(({ itemId }) => fluidItems.has(itemId))
        : !building.recipes?.length &&
          building.ports.some(
            ({ medium, kind }) => medium === 'pipe' && kind === 'in',
          ) &&
          !building.ports.some(({ medium, kind }) => !medium && kind === 'in');
      addNode(
        {
          ...base,
          kind: 'machine',
          recipe,
          buffers: building.buffers,
          unpowered: unpowered.has(entity.id),
          needsFluid,
          environmentDemand: source?.environmentItemId
            ? { itemId: source.environmentItemId, area }
            : undefined,
          environmentSupply:
            dispersion && padding !== undefined
              ? {
                  itemId: dispersion.itemId,
                  area: {
                    x: area.x - padding,
                    y: area.y - padding,
                    width: area.width + 2 * padding,
                    height: area.height + 2 * padding,
                  },
                }
              : undefined,
          needsActivation: building.ports.some(({ activation }) =>
            Boolean(activation),
          ),
        },
        entity,
        building,
        building.ports,
      );
    }
  }

  for (const [index, port] of ports.entries()) {
    if (port.kind !== 'out') continue;
    const peer = inputs.get(
      `${port.adjacent}|${port.inside}|${port.medium ?? 'belt'}`,
    );
    const target = peer === undefined ? undefined : ports[peer];
    if (!target || target.peer !== -1) continue;
    if (
      port.fluidDomain &&
      target.fluidDomain &&
      port.fluidDomain !== target.fluidDomain
    )
      continue;
    const sourceKind = nodes[port.node]!.kind;
    const targetKind = nodes[target.node]!.kind;
    if (
      (sourceKind === 'machine' || sourceKind === 'depot') &&
      (targetKind === 'machine' || targetKind === 'depot')
    )
      continue;
    port.peer = peer!;
    target.peer = index;
  }

  const senders: number[] = [];
  const machines: number[] = [];
  const stashes: number[] = [];
  for (const [index, node] of nodes.entries()) {
    node.inputs = node.inputs.filter((port) => ports[port]!.peer !== -1);
    node.outputs = node.outputs.filter((port) => ports[port]!.peer !== -1);
    if (node.kind === 'machine') machines.push(index);
    if (node.kind === 'stash') stashes.push(index);
    if (node.outputs.length) senders.push(index);
  }
  const environmentSources = machines.filter(
    (index) => nodes[index]!.environmentSupply,
  );
  for (const index of machines) {
    const node = nodes[index]!;
    const demand = node.environmentDemand;
    if (!demand) continue;
    node.environmentProviders = environmentSources.filter((sourceIndex) =>
      coversEnvironment(nodes[sourceIndex]!.environmentSupply!, demand),
    );
  }
  return {
    nodes,
    layout: entities.toSorted(compareId),
    ports,
    senders,
    machines,
    stashes,
    solidItems,
    fluidItems,
    fluidDomains,
    pipeTravelTicks,
  };
}

export type Topology = ReturnType<typeof compileTopology>;

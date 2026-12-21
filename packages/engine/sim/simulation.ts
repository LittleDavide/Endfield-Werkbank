import type { PlannerFixture } from '../data/schema';
import {
  transfersSchema,
  validateTransferItems,
  type PlanTransfer,
} from '../data/transfers';
import type { PlacedEntity } from '../domain/placement';
import {
  accrueRate,
  createInflows,
  createRateAccumulator,
  depotCapacity,
  readDepotCap,
  type DepotCap,
  type Inflow,
  type InflowPerMinute,
} from './depot';
import { compileTopology, TICK_MS, type Node, type Topology } from './topology';

type Inventory = Record<string, number>;
export type MachineStatus =
  | 'running'
  | 'no-recipe'
  | 'no-input'
  | 'no-fluid'
  | 'output-blocked'
  | 'unpowered';

interface MachineState {
  input: Inventory;
  output: Inventory;
  completedCycles: number;
  produced: Inventory;
  consumed: Inventory;
  random?: number;
  timeMs: Record<MachineStatus, number>;
  status: MachineStatus;
  finishAt: number | null;
  activationUntil?: number;
  environmentUntil?: number;
}

interface Cargo {
  item: string;
  readyAt: number;
}

export interface SiteSimulation {
  id: string;
  model: PlannerFixture;
  depotStored: Inventory;
  depotWithdrawn: Inventory;
  machines: Record<string, MachineState>;
  /** Cumulative transfers at the unrotated port keys of each entity. */
  portItems: Record<string, Record<string, number>>;
  topology: Topology;
  cargo: (Cargo | null)[];
  portReady: number[];
  portCounts: number[];
  nextInput: number[];
  nextOutput: number[];
  tanks: ({ item: string; count: number } | null)[];
  stashes: Record<string, Inventory>;
}

export interface SimState {
  regionId: string;
  elapsedMs: number;
  remainderMs: number;
  depot: Inventory;
  depotDeposited: Inventory;
  depotInflow: Inventory;
  depotWithdrawn: Inventory;
  depotDiscarded: Inventory;
  depotFullMs: Inventory;
  transferIn: Inventory;
  transferOut: Inventory;
  depotCap: DepotCap;
  fullItems: readonly string[];
  inflows: Inflow[];
  sites: readonly SiteSimulation[];
}

export interface SimulationSite {
  model: PlannerFixture;
  entities: readonly PlacedEntity[];
}

export interface SimulationOptions {
  depot?: Readonly<Inventory>;
  depotCap?: DepotCap;
  inflowPerMinute?: InflowPerMinute;
  seed?: number;
  fillReserves?: boolean;
  withoutInitialInputs?: boolean;
}

export interface PlanSimulationOptions extends SimulationOptions {
  regions?: Readonly<Record<string, SimulationOptions>>;
  transfers?: readonly PlanTransfer[];
}

interface SimTransfer {
  settings: PlanTransfer;
  rate: ReturnType<typeof createRateAccumulator>;
  moved: number;
  starved: number;
  blocked: number;
}

export interface PlanSimState {
  elapsedMs: number;
  remainderMs: number;
  regions: readonly SimState[];
  transfers: readonly SimTransfer[];
}

function amount(inventory: Inventory, item: string) {
  return Object.hasOwn(inventory, item) ? inventory[item]! : 0;
}

function add(inventory: Inventory, item: string, quantity: number) {
  const next = amount(inventory, item) + quantity;
  if (next === 0) delete inventory[item];
  else
    Object.defineProperty(inventory, item, {
      value: next,
      writable: true,
      enumerable: true,
      configurable: true,
    });
  return next;
}

function portReport(topology: Topology, portCounts: readonly number[]) {
  const reports = new Map<string, Record<string, number>>();
  for (const [index, port] of topology.ports.entries()) {
    const id = port.entityId ?? topology.nodes[port.node]!.id;
    let report = reports.get(id);
    if (!report) {
      report = {};
      reports.set(id, report);
    }
    report[port.key] = portCounts[index]!;
  }
  return Object.fromEntries(reports);
}

function createSiteSimulation(
  { entities, model }: SimulationSite,
  options: SimulationOptions,
): SiteSimulation {
  const topology = compileTopology(entities, model);
  const prefilled = new Set(
    options.withoutInitialInputs
      ? []
      : entities
          .filter(({ config }) => config?.prefillInputsOnStart)
          .map(({ id }) => id),
  );
  const machines = Object.fromEntries(
    topology.machines.map((index) => {
      const { id, recipe, buffers, unpowered, needsFluid, needsActivation } =
        topology.nodes[index]!;
      const state: MachineState = {
        input:
          recipe && buffers?.input && prefilled.has(id)
            ? Object.fromEntries(
                recipe.inputs.map(({ item }) => [item, buffers.input]),
              )
            : {},
        output: {},
        completedCycles: 0,
        produced: {},
        consumed: {},
        random: recipe?.outcomes
          ? Array.from(`${model.site.id}:${id}`).reduce(
              (value, char) =>
                Math.imul(value ^ char.codePointAt(0)!, 16777619),
              options.seed ?? 2166136261,
            ) >>> 0
          : undefined,
        finishAt: null,
        status: unpowered
          ? 'unpowered'
          : needsFluid || (recipe && needsActivation)
            ? 'no-fluid'
            : recipe
              ? 'no-input'
              : 'no-recipe',
        timeMs: {
          running: 0,
          'no-recipe': 0,
          'no-input': 0,
          'no-fluid': 0,
          'output-blocked': 0,
          unpowered: 0,
        },
      };
      return [id, state];
    }),
  );
  const portCounts = topology.ports.map(() => 0);
  return {
    id: model.site.id,
    model,
    depotStored: {},
    depotWithdrawn: {},
    machines,
    topology,
    portItems: portReport(topology, portCounts),
    cargo: topology.nodes.map(() => null),
    portReady: portCounts.slice(),
    portCounts,
    nextInput: topology.nodes.map(() => 0),
    nextOutput: topology.nodes.map(() => 0),
    stashes: Object.fromEntries(
      topology.stashes.map((index) => [topology.nodes[index]!.id, {}]),
    ),
    tanks: topology.nodes.map(({ reserveItem, storage }) =>
      options.fillReserves && reserveItem && storage
        ? { item: reserveItem, count: storage }
        : null,
    ),
  };
}

export function createSimulation(
  layouts: readonly SimulationSite[],
  options: SimulationOptions = {},
): SimState {
  return createRegion(layouts, options, false);
}

function createRegion(
  layouts: readonly SimulationSite[],
  options: SimulationOptions,
  transferItems: ReadonlySet<string> | false,
): SimState {
  const regionId = layouts[0]?.model.region.id;
  const ordered = layouts.toSorted(({ model: a }, { model: b }) =>
    a.site.id < b.site.id ? -1 : a.site.id > b.site.id ? 1 : 0,
  );
  if (
    !regionId ||
    ordered.some(
      ({ model }, index) =>
        model.region.id !== regionId ||
        model.site.id === ordered[index - 1]?.model.site.id,
    )
  )
    throw new Error('A simulation requires distinct sites in one region.');

  const items = ordered.flatMap(({ model }) => model.items ?? []);
  const fluidItems = new Set(
    items.filter(({ transport }) => transport === 'pipe').map(({ id }) => id),
  );
  const hasFluidDepot = ordered.some(({ model }) =>
    model.buildings.some(
      ({ fluidDepot, unavailable }) => fluidDepot && !unavailable,
    ),
  );
  const depotAccepts = (item: string) =>
    hasFluidDepot ||
    !fluidItems.has(item) ||
    Boolean(transferItems && transferItems.has(item));
  const depotEntries = (counts?: Readonly<Inventory>) =>
    Object.entries(counts ?? {}).filter(([item]) => depotAccepts(item));
  const depot = Object.fromEntries(depotEntries(options.depot));
  const depotCap = readDepotCap(options.depotCap);
  if (
    Object.values(depot).some(
      (quantity) => !Number.isSafeInteger(quantity) || quantity < 0,
    )
  )
    throw new RangeError('Depot stock must be a nonnegative whole number.');
  if (
    Object.entries(depot).some(
      ([item, value]) => value > depotCapacity(depotCap, item),
    )
  )
    throw new RangeError('Initial depot stock exceeds the item capacity.');

  const inflowPerMinute = Object.fromEntries(
    depotEntries(options.inflowPerMinute),
  );
  const inflows = createInflows(inflowPerMinute, 60_000 / TICK_MS);
  const depotItems = new Set([
    ...Object.keys(depot),
    ...Object.keys(inflowPerMinute),
    ...(typeof depotCap === 'number'
      ? []
      : Object.keys(depotCap).filter(depotAccepts)),
    ...(depotCap === 0 ? items.map(({ id }) => id).filter(depotAccepts) : []),
  ]);
  return {
    regionId,
    elapsedMs: 0,
    remainderMs: 0,
    depot,
    depotDeposited: {},
    depotInflow: {},
    depotWithdrawn: {},
    depotDiscarded: {},
    depotFullMs: {},
    transferIn: {},
    transferOut: {},
    depotCap,
    fullItems: [...depotItems]
      .filter((item) => amount(depot, item) === depotCapacity(depotCap, item))
      .sort(),
    inflows,
    sites: ordered.map((layout) => createSiteSimulation(layout, options)),
  };
}

export function createPlanSimulation(
  layouts: readonly SimulationSite[],
  options: PlanSimulationOptions = {},
): PlanSimState {
  const groups = new Map<string, SimulationSite[]>();
  for (const layout of layouts) {
    const id = layout.model.region.id;
    const group = groups.get(id);
    if (group) group.push(layout);
    else groups.set(id, [layout]);
  }
  if (!groups.size)
    throw new Error('A simulation requires at least one region.');
  const settings = transfersSchema.parse(options.transfers ?? []);
  validateTransferItems(
    settings,
    [...groups.values()].map(([first]) => first!.model),
  );
  const transferItems = new Map<string, Set<string>>();
  for (const { fromRegion, toRegion, itemId } of settings) {
    for (const id of [fromRegion, toRegion]) {
      const items = transferItems.get(id) ?? new Set<string>();
      items.add(itemId);
      transferItems.set(id, items);
    }
  }
  return {
    elapsedMs: 0,
    remainderMs: 0,
    regions: [...groups.keys()]
      .sort()
      .map((id) =>
        createRegion(
          groups.get(id)!,
          options.regions?.[id] ?? (groups.size === 1 ? options : {}),
          transferItems.get(id) ?? false,
        ),
      ),
    transfers: settings
      .toSorted((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .map((settings) => ({
        settings,
        rate: createRateAccumulator(settings.perMinute, 60_000 / TICK_MS),
        moved: 0,
        starved: 0,
        blocked: 0,
      })),
  };
}

function produce(
  node: Node,
  machine: MachineState,
  tick: number,
  fluidItems: ReadonlySet<string>,
  hasEnvironment: boolean,
) {
  const { recipe, buffers } = node;
  if (node.unpowered) machine.status = 'unpowered';
  else if (!recipe) machine.status = node.needsFluid ? 'no-fluid' : 'no-recipe';
  else if (machine.finishAt !== null) machine.status = 'running';
  else if (!hasEnvironment) machine.status = 'no-fluid';
  else if (node.needsActivation && (machine.activationUntil ?? -1) < tick)
    machine.status = 'no-fluid';
  else if (
    node.needsFluid &&
    recipe.inputs.some(
      ({ item, quantity }) =>
        fluidItems.has(item) && amount(machine.input, item) < quantity,
    )
  )
    machine.status = 'no-fluid';
  else if (
    recipe.inputs.some(
      ({ item, quantity }) => amount(machine.input, item) < quantity,
    )
  )
    machine.status = 'no-input';
  else if (
    recipe.outputs.some(
      ({ item, quantity }) =>
        amount(machine.output, item) + quantity > (buffers?.output ?? 0),
    )
  )
    machine.status = 'output-blocked';
  else {
    // The only running batch owns this space until completion; dispatch can only free space meanwhile.
    for (const { item, quantity } of recipe.inputs) {
      add(machine.input, item, -quantity);
      add(machine.consumed, item, quantity);
    }
    machine.finishAt = tick + recipe.ticks - 1;
    if (node.environmentSupply) machine.environmentUntil = machine.finishAt;
    machine.status = 'running';
  }
  if (recipe && machine.finishAt === tick) {
    let outputs = recipe.outputs;
    if (recipe.outcomes) {
      machine.random = (Math.imul(machine.random!, 1664525) + 1013904223) >>> 0;
      let sample = machine.random / 4294967296;
      outputs = recipe.outcomes.at(-1)!.outputs;
      for (const outcome of recipe.outcomes) {
        sample -= outcome.probability;
        if (sample < 0) {
          outputs = outcome.outputs;
          break;
        }
      }
    }
    for (const { item, quantity } of outputs) {
      add(machine.output, item, quantity);
      add(machine.produced, item, quantity);
    }
    machine.completedCycles += 1;
    machine.finishAt = null;
  }
  machine.timeMs[machine.status] += TICK_MS;
}

function prepareRegion(state: SimState) {
  const depot = { ...state.depot };
  const depotDeposited = { ...state.depotDeposited };
  const depotInflow = { ...state.depotInflow };
  const depotWithdrawn = { ...state.depotWithdrawn };
  const depotDiscarded = { ...state.depotDiscarded };
  const depotFullMs = { ...state.depotFullMs };
  const transferIn = { ...state.transferIn };
  const transferOut = { ...state.transferOut };
  const fullItems = new Set(state.fullItems);
  const inflows = state.inflows.map((inflow) => ({ ...inflow }));
  let tick = state.elapsedMs / TICK_MS;

  function changeDepot(item: string, quantity: number, cap: number) {
    if (add(depot, item, quantity) === cap) fullItems.add(item);
    else fullItems.delete(item);
  }

  function deposit(item: string, quantity: number) {
    const cap = depotCapacity(state.depotCap, item);
    const accepted = Math.min(quantity, cap - amount(depot, item));
    if (accepted > 0) {
      changeDepot(item, accepted, cap);
      add(depotDeposited, item, accepted);
    }
    return accepted;
  }

  function prepareSite(site: SiteSimulation) {
    const { topology } = site;
    const { nodes, ports } = topology;
    const siteStored = { ...site.depotStored };
    const siteWithdrawn = { ...site.depotWithdrawn };
    const machines = Object.fromEntries(
      Object.entries(site.machines).map(([id, machine]) => [
        id,
        {
          ...machine,
          input: { ...machine.input },
          output: { ...machine.output },
          produced: { ...machine.produced },
          consumed: { ...machine.consumed },
          timeMs: { ...machine.timeMs },
        },
      ]),
    );
    const machineByNode = nodes.map((node) =>
      node.kind === 'machine' ? machines[node.id] : undefined,
    );
    const cargo = site.cargo.slice();
    const tanks = site.tanks.map((tank) => tank && { ...tank });
    const stashes = Object.fromEntries(
      Object.entries(site.stashes).map(([id, inventory]) => [
        id,
        { ...inventory },
      ]),
    );
    const portReady = site.portReady.slice();
    const portCounts = site.portCounts.slice();
    const nextInput = site.nextInput.slice();
    const nextOutput = site.nextOutput.slice();
    const queue: number[] = [];
    const queued = new Uint8Array(nodes.length);

    function offer(index: number) {
      if (portReady[index]! > tick) return undefined;
      const port = ports[index]!;
      const node = nodes[port.node]!;
      if (node.kind === 'depot')
        return port.item && amount(depot, port.item) >= 1
          ? port.item
          : undefined;
      if (node.kind === 'machine') {
        const output = machineByNode[port.node]!.output;
        return node.recipe?.outputs.find(
          ({ item }) =>
            (port.medium ? topology.fluidItems : topology.solidItems).has(
              item,
            ) &&
            (!port.fluidDomain ||
              topology.fluidDomains.get(item) === port.fluidDomain) &&
            (!port.item || port.item === item) &&
            amount(output, item) >= 1,
        )?.item;
      }
      if (node.kind === 'stash') return Object.keys(stashes[node.id]!)[0];
      if (node.kind === 'tank')
        return node.unpowered ? undefined : tanks[port.node]?.item;
      const load = cargo[port.node];
      return load && load.readyAt <= tick ? load.item : undefined;
    }

    function enqueue(index: number) {
      if (queued[index]) return;
      const node = nodes[index]!;
      if (!node.outputs.length) return;
      if (node.kind === 'lane' || node.kind === 'junction') {
        const load = cargo[index];
        if (!load || load.readyAt > tick) return;
      }
      queued[index] = 1;
      queue.push(index);
    }

    function wakeInputs(node: Node) {
      for (const input of node.inputs) enqueue(ports[ports[input]!.peer]!.node);
    }

    function transfer(source: number, item: string) {
      const outgoing = ports[source]!;
      const input = outgoing.peer;
      if (portReady[input]! > tick) return false;
      const incoming = ports[input]!;
      if (
        incoming.fluidDomain &&
        topology.fluidDomains.get(item) !== incoming.fluidDomain
      )
        return false;
      const target = nodes[incoming.node]!;
      if (target.kind === 'lane' || target.kind === 'junction') {
        if (
          cargo[incoming.node] ||
          (target.allowedItem && target.allowedItem !== item)
        )
          return false;
        if (target.inputs.length > 1) {
          const cursor = nextInput[incoming.node]!;
          for (let offset = 0; offset < target.inputs.length; offset++) {
            const slot = (cursor + offset) % target.inputs.length;
            const candidate = target.inputs[slot]!;
            if (portReady[candidate]! > tick || !offer(ports[candidate]!.peer))
              continue;
            if (candidate !== input) return false;
            nextInput[incoming.node] = (slot + 1) % target.inputs.length;
            break;
          }
        }
        cargo[incoming.node] = {
          item,
          readyAt:
            tick +
            (target.track?.travelTicks ??
              (incoming.medium ? topology.pipeTravelTicks : 1)),
        };
      } else if (target.kind === 'depot') {
        if (target.unpowered || !deposit(item, 1)) return false;
        add(siteStored, item, 1);
      } else if (target.kind === 'stash') {
        const inventory = stashes[target.id]!;
        if (
          Object.values(inventory).reduce((total, count) => total + count, 0) >=
          target.storage!
        )
          return false;
        add(inventory, item, 1);
      } else if (target.kind === 'tank') {
        const tank = tanks[incoming.node];
        if (
          target.unpowered ||
          (target.reserveItem && target.reserveItem !== item)
        )
          return false;
        if (tank && (tank.item !== item || tank.count >= target.storage!))
          return false;
        if (tank) tank.count++;
        else tanks[incoming.node] = { item, count: 1 };
      } else {
        const machine = machineByNode[incoming.node]!;
        if (target.unpowered || !target.recipe) return false;
        if (incoming.activation) {
          if (item !== incoming.activation.itemId) return false;
          add(machine.consumed, item, 1);
          // One unit covers one activation interval. Keep this separate from the recipe buffer.
          machine.activationUntil =
            tick +
            Math.ceil(60_000 / (incoming.activation.perMinute * TICK_MS));
        } else {
          if (
            !target.recipe.inputs.some(
              (ingredient) => ingredient.item === item,
            ) ||
            amount(machine.input, item) + 1 > (target.buffers?.input ?? 0)
          )
            return false;
          add(machine.input, item, 1);
        }
      }
      if (target.kind !== 'lane') portReady[input] = tick + incoming.delay;
      portCounts[input]!++;
      portCounts[source]!++;
      return true;
    }

    function dispatch(index: number) {
      const node = nodes[index]!;
      const cursor = nextOutput[index]!;
      for (let offset = 0; offset < node.outputs.length; offset++) {
        const slot = (cursor + offset) % node.outputs.length;
        const output = node.outputs[slot]!;
        const item =
          node.kind === 'stash' && portReady[output]! <= tick
            ? Object.keys(stashes[node.id]!).find((stored) =>
                transfer(output, stored),
              )
            : offer(output);
        if (!item || (node.kind !== 'stash' && !transfer(output, item)))
          continue;
        nextOutput[index] = (slot + 1) % node.outputs.length;
        if (node.kind !== 'lane')
          portReady[output] = tick + ports[output]!.delay;
        if (node.kind === 'depot') {
          changeDepot(item, -1, depotCapacity(state.depotCap, item));
          add(depotWithdrawn, item, 1);
          add(siteWithdrawn, item, 1);
        } else if (node.kind === 'machine') {
          add(machineByNode[index]!.output, item, -1);
        } else if (node.kind === 'stash') {
          add(stashes[node.id]!, item, -1);
          wakeInputs(node);
        } else if (node.kind === 'tank') {
          if (--tanks[index]!.count === 0) tanks[index] = null;
        } else {
          cargo[index] = null;
          // A downstream vacancy can release an entire ready convoy in this tick.
          wakeInputs(node);
        }
        for (const candidate of node.outputs) {
          const targetIndex = ports[ports[candidate]!.peer]!.node;
          const target = nodes[targetIndex]!;
          if (
            target.kind === 'junction' &&
            target.inputs.length > 1 &&
            !cargo[targetIndex]
          )
            wakeInputs(target);
        }
        if (node.kind === 'lane' || node.kind === 'junction') break;
      }
    }

    const machineOrder = topology.machines.toSorted(
      (a, b) =>
        Number(Boolean(nodes[b]!.environmentSupply)) -
        Number(Boolean(nodes[a]!.environmentSupply)),
    );
    function runTick() {
      for (const index of machineOrder) {
        const node = nodes[index]!;
        const hasEnvironment =
          !node.environmentProviders ||
          node.environmentProviders.some(
            (source) => (machineByNode[source]!.environmentUntil ?? -1) >= tick,
          );
        produce(
          node,
          machineByNode[index]!,
          tick,
          topology.fluidItems,
          hasEnvironment,
        );
      }
      for (const index of topology.senders) enqueue(index);
      for (let head = 0; head < queue.length; head++) {
        const index = queue[head]!;
        queued[index] = 0;
        dispatch(index);
      }
      queue.length = 0;
      for (const index of topology.stashes) {
        const { id, submitEveryTicks, unpowered } = nodes[index]!;
        if (unpowered || !submitEveryTicks || tick % submitEveryTicks !== 0)
          continue;
        const inventory = stashes[id]!;
        for (const [item, count] of Object.entries(inventory)) {
          const submitted = deposit(item, count);
          if (submitted > 0) {
            add(inventory, item, -submitted);
            add(siteStored, item, submitted);
          }
        }
      }
    }
    return {
      runTick,
      finish: (): SiteSimulation => ({
        ...site,
        machines,
        cargo,
        nextInput,
        nextOutput,
        portReady,
        portCounts,
        tanks,
        stashes,
        depotStored: siteStored,
        depotWithdrawn: siteWithdrawn,
        portItems: portReport(topology, portCounts),
      }),
    };
  }

  const sites = state.sites.map(prepareSite);
  return {
    beginTick(now: number) {
      tick = now;
      for (const inflow of inflows) {
        const quantity = accrueRate(inflow);
        if (!quantity) continue;
        const accepted = deposit(inflow.item, quantity);
        if (accepted) add(depotInflow, inflow.item, accepted);
        const rejected = quantity - accepted;
        if (rejected) add(depotDiscarded, inflow.item, rejected);
      }
    },
    processSites() {
      for (const site of sites) site.runTick();
      for (const item of fullItems) add(depotFullMs, item, TICK_MS);
    },
    available(item: string) {
      return amount(depot, item);
    },
    free(item: string) {
      return depotCapacity(state.depotCap, item) - amount(depot, item);
    },
    transfer(item: string, quantity: number) {
      changeDepot(item, quantity, depotCapacity(state.depotCap, item));
      add(quantity > 0 ? transferIn : transferOut, item, Math.abs(quantity));
    },
    finish: (elapsedMs: number, remainderMs: number): SimState => ({
      ...state,
      elapsedMs,
      remainderMs,
      depot,
      depotDeposited,
      depotInflow,
      depotWithdrawn,
      depotDiscarded,
      depotFullMs,
      transferIn,
      transferOut,
      fullItems: [...fullItems].sort(),
      inflows,
      sites: sites.map((site) => site.finish()),
    }),
  };
}

export function stepPlanSimulation(
  state: PlanSimState,
  ms: number,
): PlanSimState {
  if (
    !Number.isFinite(ms) ||
    ms < 0 ||
    state.elapsedMs + state.remainderMs + ms > Number.MAX_SAFE_INTEGER
  )
    throw new RangeError('Simulation duration is out of range.');
  const available = state.remainderMs + ms;
  const ticks = Math.floor(available / TICK_MS);
  const remainderMs = available % TICK_MS;
  if (!ticks)
    return remainderMs === state.remainderMs
      ? state
      : {
          ...state,
          remainderMs,
          regions: state.regions.map((region) => ({ ...region, remainderMs })),
        };

  const regions = state.regions.map(prepareRegion);
  const byId = new Map(
    state.regions.map(({ regionId }, index) => [regionId, regions[index]!]),
  );
  const transfers = state.transfers.map((transfer) => ({
    ...transfer,
    rate: { ...transfer.rate },
  }));
  const routes = transfers.map((transfer) => ({
    transfer,
    source: byId.get(transfer.settings.fromRegion)!,
    target: byId.get(transfer.settings.toRegion)!,
    item: transfer.settings.itemId,
  }));
  const start = state.elapsedMs / TICK_MS;
  const end = start + ticks;
  for (let tick = start + 1; tick <= end; tick++) {
    for (const region of regions) region.beginTick(tick);
    for (const { transfer, source, target, item } of routes) {
      const requested = accrueRate(transfer.rate);
      if (!requested) continue;
      const offered = Math.min(requested, source.available(item));
      const moved = Math.min(offered, target.free(item));
      transfer.starved += requested - offered;
      transfer.blocked += offered - moved;
      if (!moved) continue;
      source.transfer(item, -moved);
      target.transfer(item, moved);
      transfer.moved += moved;
    }
    for (const region of regions) region.processSites();
  }
  const elapsedMs = end * TICK_MS;
  return {
    elapsedMs,
    remainderMs,
    transfers,
    regions: regions.map((region) => region.finish(elapsedMs, remainderMs)),
  };
}

export function step(state: SimState, ms: number): SimState {
  return stepPlanSimulation(
    {
      elapsedMs: state.elapsedMs,
      remainderMs: state.remainderMs,
      regions: [state],
      transfers: [],
    },
    ms,
  ).regions[0]!;
}

import type { BuildingDefinition } from '../data/schema';
import { unknownBuilding } from '../data/unknownBuilding';
import type { Cell } from '../domain/geometry';
import {
  createSiteInfrastructure,
  inspectLayout,
  layoutStats,
} from '../domain/placement';
import { resolvePowerCoverage } from '../domain/power';
import { depotCapacity } from './depot';
import type {
  MachineStatus,
  PlanSimState,
  SimState,
  SiteSimulation,
} from './simulation';

export const reportStatuses = [
  'no-input',
  'no-fluid',
  'output-blocked',
  'unpowered',
  'no-recipe',
  'running',
] as const satisfies readonly MachineStatus[];
export const statusLabels: Record<MachineStatus, string> = {
  running: 'Läuft',
  'no-input': 'Eingabe fehlt',
  'no-fluid': 'Flüssigkeit oder Gas fehlt',
  'output-blocked': 'Ausgang blockiert',
  'no-recipe': 'Kein Rezept',
  unpowered: 'Nicht versorgt',
};
type StatusTimes = Record<MachineStatus, number>;
type Stop = 'no-input' | 'output-blocked';
type Counts = Readonly<Record<string, number>>;

interface Rate {
  perMinute: number;
  perHour: number;
}
interface ReportRegion {
  regionId: string;
  regionName: string;
}
interface ReportSite extends ReportRegion {
  siteId: string;
  siteName: string;
}
interface SiteFlow extends ReportSite {
  stored: Rate;
  withdrawn: Rate;
  net: Rate;
}
interface DepotRow extends ReportRegion {
  itemId: string;
  name: string;
  fluid: boolean;
  inflow: Rate;
  withdrawn: Rate;
  stored: Rate;
  transferIn: Rate;
  transferOut: Rate;
  net: Rate;
  endStock: number;
  emptyInHours: number | null;
  capReached: boolean;
  sites: SiteFlow[];
}
interface RecipeMaterial {
  itemId: string;
  name: string;
  quantity: number;
  fluid: boolean;
}
interface ReportRecipe {
  inputs: RecipeMaterial[];
  outputs: RecipeMaterial[];
}
interface Group extends ReportSite {
  key: string;
  typeName: string;
  recipeName: string;
  recipe?: ReportRecipe;
  entityIds: string[];
  theoreticalPerMinute: number | null;
  cycles: number;
  times: StatusTimes;
}
interface MachineRow extends ReportSite {
  key: string;
  typeName: string;
  recipeName: string;
  recipe?: ReportRecipe;
  entityIds: string[];
  count: number;
  theoreticalPerMinute: number | null;
  cyclesPerMinute: number;
  utilizationPercent: number | null;
  states: StatusTimes;
  dominant: MachineStatus;
}
interface Bottleneck extends ReportSite {
  id: string;
  name: string;
  x: number;
  y: number;
  minutes: number;
}
interface BeltRow extends ReportSite {
  entityIds: string[];
  cells: number;
  start: Cell;
  end: Cell;
  itemsPerMinute: number;
}

type Area = ReturnType<typeof layoutStats> & { unpoweredCount: number };
type SiteArea = Area & ReportSite;
type RegionArea = Area & ReportRegion;

interface TransferRow {
  id: string;
  fromRegion: string;
  toRegion: string;
  itemId: string;
  from: string;
  to: string;
  item: string;
  planned: Rate;
  actual: Rate;
  starved: number;
  blocked: number;
}

export interface SimulationReport {
  measuredMs: number;
  measuredFromMs: number;
  measuredToMs: number;
  depot: DepotRow[];
  machines: MachineRow[];
  bottlenecks: Record<Stop, Bottleneck[]>;
  belts: BeltRow[];
  pipes: BeltRow[];
  fluids: (ReportRegion & {
    itemId: string;
    name: string;
    madePerMinute: number;
    usedPerMinute: number;
  })[];
  area: Area & { sites: SiteArea[] };
  regions: RegionArea[];
  transfers: TransferRow[];
}

function quantity(counts: Counts, key: string) {
  return Object.hasOwn(counts, key) ? Number(counts[key]) : 0;
}

function difference(before: Counts, after: Counts, key: string) {
  return quantity(after, key) - quantity(before, key);
}

function byName(a: string, b: string) {
  return a.localeCompare(b, 'de') || (a < b ? -1 : a > b ? 1 : 0);
}

function reportSite(site: SiteSimulation): ReportSite {
  return {
    ...reportRegion(site.model.region),
    siteId: site.id,
    siteName: site.model.site.name,
  };
}

function reportRegion(region: { id: string; name: string }): ReportRegion {
  return { regionId: region.id, regionName: region.name };
}

function rate(count: number, minutes: number): Rate {
  return { perMinute: count / minutes, perHour: (count * 60) / minutes };
}

function depotRows(
  middle: SimState,
  end: SimState,
  minutes: number,
  plannedItems: ReadonlySet<string>,
): DepotRow[] {
  const items = new Map(
    end.sites.flatMap(({ model }) =>
      (model.items ?? []).map((item) => [item.id, item] as const),
    ),
  );
  const ids = new Set([
    ...Object.keys(middle.depot),
    ...Object.keys(end.depot),
    ...Object.keys(end.depotDeposited),
    ...Object.keys(end.depotWithdrawn),
    ...Object.keys(end.depotFullMs),
    ...Object.keys(end.transferIn),
    ...Object.keys(end.transferOut),
    ...plannedItems,
  ]);
  const measured = (count: number) => rate(count, minutes);
  const region = reportRegion(end.sites[0]!.model.region);
  const pairs = end.sites.map((site) => ({
    site,
    before: middle.sites.find(({ id }) => id === site.id)!,
  }));
  return [...ids]
    .map((itemId) => {
      const inflow = difference(middle.depotInflow, end.depotInflow, itemId);
      const deposited = difference(
        middle.depotDeposited,
        end.depotDeposited,
        itemId,
      );
      const withdrawn = difference(
        middle.depotWithdrawn,
        end.depotWithdrawn,
        itemId,
      );
      const endStock = quantity(end.depot, itemId);
      const transferredIn = difference(
        middle.transferIn,
        end.transferIn,
        itemId,
      );
      const transferredOut = difference(
        middle.transferOut,
        end.transferOut,
        itemId,
      );
      const net = measured(
        deposited - withdrawn + transferredIn - transferredOut,
      );
      const sites = pairs.flatMap(({ site, before }) => {
        const stored = difference(before.depotStored, site.depotStored, itemId);
        const withdrawn = difference(
          before.depotWithdrawn,
          site.depotWithdrawn,
          itemId,
        );
        return stored || withdrawn
          ? [
              {
                ...reportSite(site),
                stored: measured(stored),
                withdrawn: measured(withdrawn),
                net: measured(stored - withdrawn),
              },
            ]
          : [];
      });
      return {
        ...region,
        itemId,
        name: items.get(itemId)?.name ?? itemId,
        fluid: items.get(itemId)?.transport === 'pipe',
        inflow: measured(inflow),
        withdrawn: measured(withdrawn),
        stored: measured(deposited - inflow),
        transferIn: measured(transferredIn),
        transferOut: measured(transferredOut),
        net,
        sites,
        endStock,
        emptyInHours: net.perHour < 0 ? endStock / -net.perHour : null,
        capReached:
          endStock >= depotCapacity(end.depotCap, itemId) ||
          difference(middle.depotFullMs, end.depotFullMs, itemId) > 0,
      };
    })
    .filter(
      (row) =>
        row.endStock ||
        row.inflow.perMinute ||
        row.stored.perMinute ||
        row.withdrawn.perMinute ||
        row.transferIn.perMinute ||
        row.transferOut.perMinute ||
        plannedItems.has(row.itemId) ||
        row.capReached,
    )
    .sort((a, b) => byName(a.name, b.name) || byName(a.itemId, b.itemId));
}

function emptyTimes(): StatusTimes {
  return {
    'no-input': 0,
    'no-fluid': 0,
    'output-blocked': 0,
    unpowered: 0,
    'no-recipe': 0,
    running: 0,
  };
}

function reportRecipe(
  recipe: NonNullable<BuildingDefinition['recipes']>[number],
  fluidItems: ReadonlySet<string>,
): ReportRecipe {
  const materials = (entries: typeof recipe.inputs) =>
    entries.map(({ itemId, name, quantity }) => ({
      itemId,
      name,
      quantity,
      fluid: fluidItems.has(itemId),
    }));
  return {
    inputs: materials(recipe.inputs),
    outputs: materials(recipe.outputs),
  };
}

function recipeLabel(recipe: ReportRecipe) {
  const names = (entries: RecipeMaterial[]) =>
    entries
      .map(({ name, quantity, fluid }) =>
        fluid ? `${quantity} Einh. ${name}` : `${quantity}× ${name}`,
      )
      .join(' + ');
  return `${names(recipe.inputs) || 'Ohne Eingabe'} → ${names(recipe.outputs) || 'Ohne Ausgabe'}`;
}

function machineRows(
  middle: SiteSimulation,
  end: SiteSimulation,
  definitions: ReadonlyMap<string, BuildingDefinition>,
  measuredMs: number,
) {
  const site = reportSite(end);
  const groups = new Map<string, Group>();
  const bottlenecks: Record<Stop, Bottleneck[]> = {
    'no-input': [],
    'output-blocked': [],
  };
  for (const entity of end.topology.layout) {
    if (!Object.hasOwn(end.machines, entity.id)) continue;
    const machine = end.machines[entity.id]!;
    const before = middle.machines[entity.id];
    const building = definitions.get(entity.typeId)!;
    const recipe = building.recipes?.find(
      ({ id }) => id === entity.config?.recipeId,
    );
    const key = JSON.stringify([
      site.regionId,
      site.siteId,
      building.id,
      recipe?.id ?? '',
    ]);
    let group = groups.get(key);
    if (!group) {
      const materials = recipe && reportRecipe(recipe, end.topology.fluidItems);
      group = {
        ...site,
        key,
        typeName: building.name,
        recipe: materials,
        recipeName: materials ? recipeLabel(materials) : 'Kein Rezept',
        entityIds: [],
        theoreticalPerMinute: recipe ? 60 / recipe.duration : null,
        cycles: 0,
        times: emptyTimes(),
      };
      groups.set(key, group);
    }
    group.entityIds.push(entity.id);
    group.cycles +=
      Number(machine.completedCycles) - Number(before?.completedCycles ?? 0);
    for (const status of reportStatuses) {
      const time =
        Number(machine.timeMs[status]) - Number(before?.timeMs[status] ?? 0);
      group.times[status] += time;
      if ((status === 'no-input' || status === 'output-blocked') && time > 0) {
        bottlenecks[status].push({
          ...site,
          id: entity.id,
          name: building.name,
          x: entity.x,
          y: entity.y,
          minutes: time / 60_000,
        });
      }
    }
  }
  const machines: MachineRow[] = [...groups.values()]
    .map(({ cycles, times, ...group }) => {
      const count = group.entityIds.length;
      const cyclesPerMinute = (cycles * 60_000) / (measuredMs * count);
      const states = emptyTimes();
      let dominant: MachineStatus = reportStatuses[0];
      for (const status of reportStatuses) {
        states[status] = (times[status] * 100) / (measuredMs * count);
        if (times[status] > times[dominant]) dominant = status;
      }
      return {
        ...group,
        count,
        cyclesPerMinute,
        utilizationPercent: group.theoreticalPerMinute
          ? (cyclesPerMinute / group.theoreticalPerMinute) * 100
          : null,
        states,
        dominant,
      };
    })
    .sort(
      (a, b) =>
        byName(a.typeName, b.typeName) || byName(a.recipeName, b.recipeName),
    );
  return { machines, bottlenecks };
}

function saturatedRuns(
  middle: SiteSimulation,
  end: SiteSimulation,
  rate: number,
  minutes: number,
  medium?: 'pipe',
): BeltRow[] {
  const { nodes, ports } = end.topology;
  const saturated = new Map<number, number>();
  nodes.forEach((node, index) => {
    const port = node.outputs[0];
    if (!node.track || node.track.medium !== medium || port === undefined)
      return;
    const speed =
      (Number(end.portCounts[port]) - Number(middle.portCounts[port])) /
      minutes;
    if (speed >= rate) saturated.set(index, speed);
  });
  const next = new Map<number, number>();
  const hasPredecessor = new Set<number>();
  for (const index of saturated.keys()) {
    const target = ports[ports[nodes[index]!.outputs[0]!]!.peer]!.node;
    if (saturated.has(target)) {
      next.set(index, target);
      hasPredecessor.add(target);
    }
  }
  const visited = new Set<number>();
  const rows: BeltRow[] = [];
  for (const startIndex of [...saturated.keys()]
    .filter((index) => !hasPredecessor.has(index))
    .concat([...saturated.keys()])) {
    if (visited.has(startIndex)) continue;
    const ids = new Set<string>();
    let index: number | undefined = startIndex;
    let last = startIndex;
    let speed = Infinity;
    let cells = 0;
    while (index !== undefined && !visited.has(index)) {
      visited.add(index);
      ids.add(nodes[index]!.id);
      speed = Math.min(speed, saturated.get(index)!);
      cells++;
      last = index;
      index = next.get(index);
    }
    const { x, y } = nodes[startIndex]!.track!;
    const endCell = nodes[last]!.track!;
    rows.push({
      ...reportSite(end),
      entityIds: [...ids],
      cells,
      start: { x, y },
      end: { x: endCell.x, y: endCell.y },
      itemsPerMinute: speed,
    });
  }
  return rows;
}

function fluidProduction(middle: SimState, end: SimState, minutes: number) {
  const totals = new Map<
    string,
    {
      itemId: string;
      name: string;
      madePerMinute: number;
      usedPerMinute: number;
    }
  >();
  for (const site of end.sites) {
    const before = middle.sites.find(({ id }) => id === site.id)!;
    const names = new Map(site.model.items?.map(({ id, name }) => [id, name]));
    for (const index of site.topology.machines) {
      const { id, recipe, inputs } = site.topology.nodes[index]!;
      if (!recipe) continue;
      const cycles =
        Number(site.machines[id]!.completedCycles) -
        Number(before.machines[id]!.completedCycles);
      const activationUsed = inputs.flatMap((input) => {
        const { key, activation } = site.topology.ports[input]!;
        if (!activation) return [];
        const quantity = difference(
          before.portItems[id] ?? {},
          site.portItems[id] ?? {},
          key,
        );
        return quantity ? [{ item: activation.itemId, quantity }] : [];
      });
      if (!cycles && !activationUsed.length) continue;
      const produced = site.machines[id]!.produced;
      const previousProduction = before.machines[id]!.produced;
      for (const [ingredients, field] of [
        [
          [
            ...recipe.inputs.map(({ item, quantity }) => ({
              item,
              quantity: cycles * quantity,
            })),
            ...activationUsed,
          ],
          'usedPerMinute',
        ],
        [
          recipe.outputs.map(({ item }) => ({
            item,
            quantity: difference(previousProduction, produced, item),
          })),
          'madePerMinute',
        ],
      ] as const) {
        for (const { item, quantity } of ingredients) {
          if ((!cycles && !quantity) || !site.topology.fluidItems.has(item))
            continue;
          const total = totals.get(item) ?? {
            itemId: item,
            name: names.get(item) ?? item,
            usedPerMinute: 0,
            madePerMinute: 0,
          };
          total[field] += quantity / minutes;
          totals.set(item, total);
        }
      }
    }
  }
  return [...totals.values()].sort((a, b) => byName(a.name, b.name));
}

function describeSite(end: SiteSimulation) {
  const { model, topology } = end;
  const kinds = new Map(
    model.categories.map(({ id, countAs }) => [id, countAs]),
  );
  const definitions = new Map(
    model.buildings.map((building) => [
      building.id,
      {
        ...building,
        countAs:
          building.countAs ??
          kinds.get(building.categoryId) ??
          ('building' as const),
      },
    ]),
  );
  const unknown = new Set<string>();
  const entities = topology.layout;
  for (const { typeId } of entities) {
    if (!definitions.has(typeId)) {
      unknown.add(typeId);
      definitions.set(typeId, {
        ...unknownBuilding(typeId),
        countAs: 'building',
      });
    }
  }
  const { occupied, issues } = inspectLayout(
    model.site,
    entities,
    definitions,
    unknown,
    createSiteInfrastructure(model.infrastructure ?? [], definitions),
  );
  return {
    definitions,
    area: {
      ...reportSite(end),
      ...layoutStats(model.site, occupied, entities, definitions),
      unpoweredCount: resolvePowerCoverage(entities, definitions, issues)
        .unpowered.size,
    },
  };
}

function regionReport(
  middle: SimState,
  end: SimState,
  measuredMs: number,
  plannedItems: ReadonlySet<string>,
) {
  const minutes = measuredMs / 60_000;
  const sites = end.sites.map((site) => {
    const before = middle.sites.find(({ id }) => id === site.id)!;
    const { definitions, area } = describeSite(site);
    return {
      ...machineRows(before, site, definitions, measuredMs),
      belts: saturatedRuns(
        before,
        site,
        site.model.logistics!.beltItemsPerMinute,
        minutes,
      ),
      pipes: site.model.logistics?.pipeItemsPerMinute
        ? saturatedRuns(
            before,
            site,
            site.model.logistics.pipeItemsPerMinute,
            minutes,
            'pipe',
          )
        : [],
      area,
      factoryPlanning: site.model.site.factoryPlanning !== false,
    };
  });
  const areas = sites.flatMap(({ area, factoryPlanning }) =>
    factoryPlanning ? [area] : [],
  );
  return {
    depot: depotRows(middle, end, minutes, plannedItems),
    machines: sites.flatMap(({ machines }) => machines),
    bottlenecks: {
      'no-input': sites.flatMap(({ bottlenecks }) => bottlenecks['no-input']),
      'output-blocked': sites.flatMap(
        ({ bottlenecks }) => bottlenecks['output-blocked'],
      ),
    },
    belts: sites.flatMap(({ belts }) => belts),
    pipes: sites.flatMap(({ pipes }) => pipes),
    fluids: fluidProduction(middle, end, minutes).map((row) => ({
      ...reportRegion(end.sites[0]!.model.region),
      ...row,
    })),
    area: { ...reportRegion(end.sites[0]!.model.region), ...sumArea(areas) },
    sites: areas,
  };
}

function sumArea(areas: readonly Area[]): Area {
  const sum = (key: keyof Area) =>
    areas.reduce((total, area) => total + area[key], 0);
  return {
    usedCoreCells: sum('usedCoreCells'),
    totalCoreCells: sum('totalCoreCells'),
    buildingCount: sum('buildingCount'),
    logisticsCount: sum('logisticsCount'),
    pipeCells: sum('pipeCells'),
    pipeDevices: sum('pipeDevices'),
    unpoweredCount: sum('unpoweredCount'),
  };
}

export function createPlanReport(
  middle: PlanSimState,
  end: PlanSimState,
): SimulationReport {
  const measuredMs = end.elapsedMs - middle.elapsedMs;
  if (!(measuredMs > 0))
    throw new RangeError('A report requires a nonempty measurement window.');
  const minutes = measuredMs / 60_000;
  const models = new Map(
    end.regions.map((region) => [region.regionId, region.sites[0]!.model]),
  );
  const reports = end.regions.map((region) => {
    const before = middle.regions.find(
      ({ regionId }) => regionId === region.regionId,
    )!;
    const plannedItems = new Set(
      end.transfers.flatMap(({ settings }) =>
        settings.fromRegion === region.regionId ||
        settings.toRegion === region.regionId
          ? [settings.itemId]
          : [],
      ),
    );
    return regionReport(before, region, measuredMs, plannedItems);
  });
  const transfers = end.transfers.map(
    ({ settings, moved, starved, blocked }) => {
      const { id, fromRegion, toRegion, itemId, perMinute } = settings;
      const before = middle.transfers.find(
        (transfer) => transfer.settings.id === id,
      )!;
      return {
        id,
        fromRegion,
        toRegion,
        itemId,
        from: models.get(fromRegion)!.region.name,
        to: models.get(toRegion)!.region.name,
        item:
          models.get(fromRegion)!.items?.find(({ id }) => id === itemId)
            ?.name ?? itemId,
        planned: { perMinute, perHour: perMinute * 60 },
        actual: rate(moved - before.moved, minutes),
        starved: starved - before.starved,
        blocked: blocked - before.blocked,
      };
    },
  );
  const topStops = (status: Stop) =>
    reports
      .flatMap(({ bottlenecks }) => bottlenecks[status])
      .sort(
        (a, b) =>
          b.minutes - a.minutes ||
          byName(a.regionId, b.regionId) ||
          byName(a.siteId, b.siteId) ||
          byName(a.id, b.id),
      )
      .slice(0, 10);
  const regions = reports.map(({ area }) => area);
  return {
    measuredMs,
    measuredFromMs: middle.elapsedMs,
    measuredToMs: end.elapsedMs,
    depot: reports.flatMap(({ depot }) => depot),
    machines: reports.flatMap(({ machines }) => machines),
    bottlenecks: {
      'no-input': topStops('no-input'),
      'output-blocked': topStops('output-blocked'),
    },
    belts: reports.flatMap(({ belts }) => belts),
    pipes: reports.flatMap(({ pipes }) => pipes),
    fluids: reports.flatMap(({ fluids }) => fluids),
    area: { ...sumArea(regions), sites: reports.flatMap(({ sites }) => sites) },
    regions,
    transfers,
  };
}

export function createReport(
  middle: SimState,
  end: SimState,
): SimulationReport {
  return createPlanReport(
    {
      elapsedMs: middle.elapsedMs,
      remainderMs: middle.remainderMs,
      regions: [middle],
      transfers: [],
    },
    {
      elapsedMs: end.elapsedMs,
      remainderMs: end.remainderMs,
      regions: [end],
      transfers: [],
    },
  );
}

function csvCell(value: string | number | null) {
  if (value === null) return '';
  if (typeof value === 'number')
    return String(Number(value.toFixed(6))).replace('.', ',');
  const safe = /^[\s]*[=+@-]/.test(value) ? `'${value}` : value;
  return /[;"\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

function csvRows(rows: ReadonlyArray<ReadonlyArray<string | number | null>>) {
  return rows.map((row) => row.map(csvCell).join(';')).join('\r\n') + '\r\n';
}

export function reportCsv(
  report: SimulationReport,
  table: 'depot' | 'machines' | 'transfers',
) {
  if (table === 'transfers')
    return csvRows([
      [
        'Region von',
        'Region nach',
        'Item',
        'Geplant/min',
        'Geplant/h',
        'Tatsächlich/min',
        'Tatsächlich/h',
        'Unterversorgt',
        'Ziel voll',
      ],
      ...report.transfers.map((row) => [
        row.from,
        row.to,
        row.item,
        row.planned.perMinute,
        row.planned.perHour,
        row.actual.perMinute,
        row.actual.perHour,
        row.starved,
        row.blocked,
      ]),
    ]);
  const rows =
    table === 'depot'
      ? [
          [
            'Item',
            'Baufläche',
            'Zufluss/min',
            'Zufluss/h',
            'Entnahme/min',
            'Entnahme/h',
            'Einlagerung/min',
            'Einlagerung/h',
            'Netto/min',
            'Netto/h',
            'Bestand',
            'Leer in h',
            'Grenze erreicht',
            'Einheit',
            'Region',
            'Transfer ein/min',
            'Transfer ein/h',
            'Transfer aus/min',
            'Transfer aus/h',
          ],
          ...report.depot.flatMap((row) => [
            [
              row.name,
              'Region',
              row.inflow.perMinute,
              row.inflow.perHour,
              row.withdrawn.perMinute,
              row.withdrawn.perHour,
              row.stored.perMinute,
              row.stored.perHour,
              row.net.perMinute,
              row.net.perHour,
              row.endStock,
              row.emptyInHours,
              row.capReached ? 'Ja' : 'Nein',
              row.fluid ? 'Einheiten' : 'Stück',
              row.regionName,
              row.transferIn.perMinute,
              row.transferIn.perHour,
              row.transferOut.perMinute,
              row.transferOut.perHour,
            ],
            ...row.sites.map((site) => [
              row.name,
              site.siteName,
              null,
              null,
              site.withdrawn.perMinute,
              site.withdrawn.perHour,
              site.stored.perMinute,
              site.stored.perHour,
              site.net.perMinute,
              site.net.perHour,
              null,
              null,
              null,
              row.fluid ? 'Einheiten' : 'Stück',
              row.regionName,
              null,
              null,
              null,
              null,
            ]),
          ]),
        ]
      : [
          [
            'Baufläche',
            'Maschine',
            'Rezept',
            'Anzahl',
            'Zyklen/min je Maschine',
            'Theoretisches Maximum/min',
            'Auslastung %',
            ...reportStatuses.map((status) => `${statusLabels[status]} %`),
            'Region',
          ],
          ...report.machines.map((row) => [
            row.siteName,
            row.typeName,
            row.recipeName,
            row.count,
            row.cyclesPerMinute,
            row.theoreticalPerMinute,
            row.utilizationPercent,
            ...reportStatuses.map((status) => row.states[status]),
            row.regionName,
          ]),
        ];
  return csvRows(rows);
}

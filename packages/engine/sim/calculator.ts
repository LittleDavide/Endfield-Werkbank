import gasFieldRecipes from '../../../data/planning/gas-fields.json';
import type { PlacedEntity } from '../domain/placement';
import {
  isEventRecipe,
  selectEventRecipes,
  selectFixtureEventRecipes,
} from '../data/eventRecipes';
import {
  planSite,
  updatePlanSite,
  withPipeMargin,
  type Plan,
} from '../data/plan';
import type { BuildingDefinition, PlannerFixture } from '../data/schema';
import { groupFormationRows } from '../domain/formations';
import {
  buildLimitRules,
  exceededBuildLimit,
  reservedCount,
} from '../domain/buildLimits';
import { portKey } from '../domain/ports';
import { recipeOutcomes, type ProductionRecipe } from '../domain/recipes';
import { optimizeMachineInputs, type Track } from './factoryRoutes';
import { inspectSite } from './siteInspection';
import { statusLabels } from './report';
import {
  buildProductionModule,
  compactBeltChains,
  routeCapacity,
  type ProposedRoute,
  type RouteNeed,
} from './calculatorLayout';
import {
  createPlanSimulation,
  stepPlanSimulation,
  type SimState,
  type SiteSimulation,
} from './simulation';
import {
  compileTopology,
  coversEnvironment,
  dispersionInput,
  type Node,
} from './topology';

export type GoalKind =
  | 'production'
  | 'repair'
  | 'event'
  | 'battery'
  | 'equipment'
  | 'stock'
  | 'sale';
export interface FactoryGoal {
  id: string;
  kind: GoalKind;
  itemId: string;
  siteId?: string;
  recipeId?: string;
  amount: number;
  priority: number;
  reservePerMinute?: number;
  price?: number;
}

export interface FactoryRequest {
  regionId: string;
  lockedSiteIds: readonly string[];
  goals: readonly FactoryGoal[];
  eventTags?: readonly string[];
}

type Draft = {
  entities: ReturnType<typeof planSite>['entities'];
  routes: ProposedRoute[];
};
type Book = { sites: Map<string, Draft>; rates: Map<string, number> };
type Study = { middle: SimState; end: SimState; minutes: number };
type Goods = Readonly<Record<string, number>>;
type PriorityRetry = {
  remaining: number;
  floors: { itemId: string; siteId?: string; rate: number }[];
};
const warmupMs = 10 * 60_000;
const measurementMs = 10 * 60_000;
const epsilon = 1e-7;
const missingAcidInflow =
  'Für den Gasverteiler fehlt ausreichender Depotzufluss an saurem Gas.';

function amount(stock: Goods | undefined, item: string) {
  return stock && Object.hasOwn(stock, item) ? stock[item]! : 0;
}

function delta(from: Goods | undefined, to: Goods | undefined, item: string) {
  return amount(to, item) - amount(from, item);
}

function sumInputs(recipe: ProductionRecipe) {
  const items = new Map<string, number>();
  for (const { itemId, quantity } of recipe.inputs)
    items.set(itemId, (items.get(itemId) ?? 0) + quantity);
  return items;
}

function forecast(recipe: ProductionRecipe, building: BuildingDefinition) {
  const outcomes = recipeOutcomes(recipe, building);
  if (!outcomes) return undefined;
  const expected = new Map<string, number>();
  const peak = new Map<string, number>();
  for (const outcome of outcomes) {
    const batch = new Map<string, number>();
    for (const { itemId, quantity } of outcome.outputs)
      batch.set(itemId, (batch.get(itemId) ?? 0) + quantity);
    for (const [itemId, quantity] of batch) {
      expected.set(
        itemId,
        (expected.get(itemId) ?? 0) + quantity * outcome.probability,
      );
      peak.set(itemId, Math.max(peak.get(itemId) ?? 0, quantity));
    }
  }
  return {
    cycleRate: 60 / recipe.duration,
    expected,
    peak,
    inputs: sumInputs(recipe),
    random: outcomes.length > 1,
  };
}

function netRate(study: Study, itemId: string, siteId?: string) {
  const { middle, end, minutes } = study;
  if (siteId) {
    const before = middle.sites.find(({ id }) => id === siteId);
    const after = end.sites.find(({ id }) => id === siteId);
    return (
      (delta(before?.depotStored, after?.depotStored, itemId) -
        delta(before?.depotWithdrawn, after?.depotWithdrawn, itemId)) /
      minutes
    );
  }
  return (
    (delta(middle.depotDeposited, end.depotDeposited, itemId) -
      delta(middle.depotInflow, end.depotInflow, itemId) -
      delta(middle.depotWithdrawn, end.depotWithdrawn, itemId)) /
    minutes
  );
}

function stored(state: SimState, itemId: string, siteId?: string) {
  return state.sites
    .filter(({ id }) => !siteId || siteId === id)
    .reduce(
      (total, site) =>
        total +
        site.topology.nodes.reduce(
          (sum, node, index) =>
            sum +
            (node.reserveItem === itemId ? (site.tanks[index]?.count ?? 0) : 0),
          0,
        ),
      0,
    );
}

function totalLines(state: SimState, itemId: string, siteId?: string) {
  return state.sites
    .filter(({ id }) => !siteId || siteId === id)
    .flatMap((site) =>
      site.topology.nodes.filter(
        (node) =>
          node.kind === 'machine' &&
          node.recipe?.outputs.some(({ item }) => item === itemId),
      ),
    ).length;
}

function measured(goal: FactoryGoal, study: Study) {
  if (goal.kind === 'stock') return stored(study.end, goal.itemId, goal.siteId);
  return Math.max(
    0,
    netRate(study, goal.itemId, goal.siteId) - (goal.reservePerMinute ?? 0),
  );
}

function producedPerMinute(study: Study, itemId: string, siteId?: string) {
  return (
    study.end.sites
      .filter(({ id }) => !siteId || siteId === id)
      .reduce((sum, site) => {
        const before = study.middle.sites.find(({ id }) => id === site.id);
        return (
          sum +
          Object.entries(site.machines).reduce(
            (total, [id, machine]) =>
              total +
              delta(before?.machines[id]?.produced, machine.produced, itemId),
            0,
          )
        );
      }, 0) / study.minutes
  );
}

function siteFlows(
  site: SiteSimulation,
  before: SiteSimulation,
  routes: ProposedRoute[],
  itemName: (id: string) => string,
  minutes: number,
) {
  function flow({ id, lane }: Track) {
    const index = site.topology.nodes.find(
      (node) =>
        node.id === id &&
        node.track?.from === lane.from &&
        node.track.to === lane.to,
    )?.outputs[0];
    return index === undefined
      ? 0
      : (site.portCounts[index]! - before.portCounts[index]!) / minutes;
  }
  return routes.map(({ tracks, crossings, itemId, machineId, ...route }) => {
    const actualPerMinute = tracks.length ? Math.min(...tracks.map(flow)) : 0;
    const machine = site.topology.layout.find(({ id }) => id === machineId);
    return {
      ...route,
      itemId,
      item: itemName(itemId),
      ids: tracks.map(({ id }) => id),
      actualPerMinute,
      crossings: crossings.map((track) => ({
        ...track,
        actualPerMinute: flow(track),
      })),
      machineId,
      machine:
        site.model.buildings.find(({ id }) => id === machine?.typeId)?.name ??
        machineId,
    };
  });
}

export type FactoryMachineCount = {
  typeId: string;
  name: string;
  count: number;
};

// IDs for the workbench only, in the same order as the proposal detail rows.
export type FactoryDetailItems = {
  gasBySite: Record<string, string[]>;
  optimizationInputs: string[][];
};

export function calculateFactory(
  source: Plan,
  allFixtures: readonly PlannerFixture[],
  request: FactoryRequest,
  progress?: (done: number, total: number) => void,
  onMachineCounts?: (siteId: string, counts: FactoryMachineCount[]) => void,
  onDetailItems?: (items: FactoryDetailItems) => void,
) {
  const fixtures = allFixtures.map((fixture) =>
    selectFixtureEventRecipes(
      withPipeMargin(fixture, source.pipeMargin),
      source.eventTags,
    ),
  );
  const region = source.regions.find(({ id }) => id === request.regionId);
  const models = fixtures.filter(
    ({ region, site }) =>
      region.id === request.regionId && site.factoryPlanning !== false,
  );
  if (!region || !models.length)
    throw new Error('Wähle eine Region mit Bauflächen.');
  for (const { siteId } of request.goals) {
    if (siteId !== undefined && !models.some(({ site }) => site.id === siteId))
      throw new Error(
        `Ungültige Ziel-Baufläche für die Fabrikplanung in ${request.regionId}: ${siteId}`,
      );
  }
  if (
    !request.goals.length ||
    request.goals.some(
      ({ amount, kind, priority }) =>
        !Number.isFinite(amount) ||
        amount < 0 ||
        (amount === 0 && kind !== 'sale') ||
        !Number.isSafeInteger(priority) ||
        (kind === 'stock' && !Number.isSafeInteger(amount)),
    )
  )
    throw new Error(
      'Jedes Ziel benötigt eine positive Mindestmenge. Vorratsziele verwenden ganze Einheiten.',
    );
  const items = new Map(
    (models[0]!.items ?? []).map((item) => [item.id, item]),
  );
  const name = (id: string) => items.get(id)?.name ?? id;
  const locked = new Set(request.lockedSiteIds);
  const drafts = new Map(
    models.map((model) => [
      model.site.id,
      { entities: planSite(source, model).entities, routes: [] },
    ]),
  );
  const linkedRegions = new Set([request.regionId]);
  for (let size = 0; size !== linkedRegions.size;) {
    size = linkedRegions.size;
    for (const { fromRegion, toRegion } of source.transfers) {
      if (!linkedRegions.has(fromRegion) && !linkedRegions.has(toRegion))
        continue;
      linkedRegions.add(fromRegion);
      linkedRegions.add(toRegion);
    }
  }
  const transfers = source.transfers.filter(({ fromRegion }) =>
    linkedRegions.has(fromRegion),
  );
  const linkedDepots = source.regions.filter(({ id }) => linkedRegions.has(id));
  const regionalLayouts = fixtures
    .filter(({ region }) => region.id === request.regionId)
    .map((model) => ({ model, entities: planSite(source, model).entities }));
  const externalLayouts = fixtures
    .filter(
      ({ region: { id } }) => id !== request.regionId && linkedRegions.has(id),
    )
    .map((model) => ({ model, entities: planSite(source, model).entities }));
  const fixedLayouts = [
    ...regionalLayouts.filter(({ model }) => !drafts.has(model.site.id)),
    ...externalLayouts,
  ];
  const depots = region.depot;
  function simulate(
    sites: ReadonlyMap<string, Draft>,
    fillReserves = false,
    stockedItem?: string,
    seed?: number,
    withoutStartStock = false,
  ): Study {
    const regions = Object.fromEntries(
      linkedDepots.map(({ id, depot }) => {
        const stock = withoutStartStock ? {} : { ...depot?.initialStock };
        if (id === request.regionId && stockedItem)
          stock[stockedItem] = depot?.cap ?? 100_000;
        return [
          id,
          {
            depot: stock,
            inflowPerMinute: depot?.inflowPerMinute,
            depotCap: depot?.cap,
            fillReserves,
            withoutInitialInputs: withoutStartStock,
            seed,
          },
        ];
      }),
    );
    const initial = createPlanSimulation(
      [
        ...regionalLayouts.map(({ model, entities }) => ({
          model,
          entities: sites.get(model.site.id)?.entities ?? entities,
        })),
        ...externalLayouts,
      ],
      { regions, transfers },
    );
    const middle = stepPlanSimulation(initial, warmupMs);
    const end = stepPlanSimulation(middle, measurementMs);
    return {
      middle: middle.regions.find(
        ({ regionId }) => regionId === request.regionId,
      )!,
      end: end.regions.find(({ regionId }) => regionId === request.regionId)!,
      minutes: measurementMs / 60_000,
    };
  }
  let study = simulate(drafts);
  const reference = study;
  const hasStartupStock =
    linkedDepots.some(({ depot }) =>
      Object.values(depot?.initialStock ?? {}).some((value) => value > 0),
    ) ||
    [...drafts.values(), ...fixedLayouts].some(({ entities }) =>
      entities.some(({ config }) => config?.prefillInputsOnStart),
    );
  let sustainable = hasStartupStock
    ? simulate(drafts, false, undefined, undefined, true)
    : study;
  const sourceWithoutStartup = sustainable;
  const hasReserves = (layouts: ReadonlyMap<string, Draft>) =>
    [...layouts.values(), ...fixedLayouts].some(({ entities }) =>
      entities.some(({ config }) => config?.reserve),
    );
  let fullStudy = hasReserves(drafts) ? simulate(drafts, true) : study;
  let book: Book = {
    sites: drafts,
    rates: new Map(
      [...items.keys()].map((id) => {
        // Trade changes what can feed new machines, not what they produce.
        const transferred =
          (delta(study.middle.transferIn, study.end.transferIn, id) -
            delta(study.middle.transferOut, study.end.transferOut, id)) /
          study.minutes;
        return [
          id,
          Math.max(
            0,
            amount(depots?.inflowPerMinute, id) +
              netRate(study, id) +
              transferred,
          ),
        ];
      }),
    ),
  };
  const plans = new Map<string, { expected: number; reasons: string[] }>();
  const preserved: FactoryGoal[] = [];
  const recipeSelected = selectEventRecipes(
    source.eventTags ?? request.eventTags ?? [],
  );
  const goals = request.goals.toSorted(
    (a, b) => a.priority - b.priority || a.id.localeCompare(b.id, 'en'),
  );
  let work = 0;

  const catalog = models.flatMap((model) =>
    model.buildings.flatMap((building) =>
      !building.placeable || locked.has(model.site.id)
        ? []
        : (building.recipes ?? []).flatMap((recipe) => {
            const rates = forecast(recipe, building);
            return rates?.expected.size
              ? [{ recipe, building, model, rates }]
              : [];
          }),
    ),
  );
  const keepsExistingLayout = models.some(({ buildings }) =>
    buildings.some(({ recipes }) =>
      recipes?.some(
        (recipe) =>
          recipe.environmentItemId &&
          goals.some(
            (goal) =>
              (!goal.recipeId || goal.recipeId === recipe.id) &&
              recipe.outputs.some(({ itemId }) => itemId === goal.itemId),
          ),
      ),
    ),
  );
  const fieldRecipes = new Set(
    Object.entries(gasFieldRecipes).find(
      ([id]) => id === request.regionId,
    )?.[1],
  );
  type Field = NonNullable<Node['environmentSupply']>;
  function suppliedFields(
    siteId: string,
    gas: string,
    measured: Study,
  ): Field[] {
    const site = measured.end.sites.find(({ id }) => id === siteId)!;
    const start = measured.middle.sites.find(({ id }) => id === siteId)!;
    return site.topology.nodes.flatMap(({ environmentSupply, id }) =>
      environmentSupply?.itemId === gas &&
      (site.machines[id]?.completedCycles ?? 0) >
        (start.machines[id]?.completedCycles ?? 0)
        ? [environmentSupply]
        : [],
    );
  }

  function planGasField(
    model: PlannerFixture,
    draft: Draft,
    gas: string,
    available: number,
  ) {
    for (const building of model.buildings) {
      if (!building.placeable) continue;
      for (const recipe of building.recipes ?? []) {
        const input = dispersionInput(
          building,
          recipe,
          (id) => items.get(id)?.fluidDomain,
        );
        if (input?.itemId !== gas) continue;
        const rate = (input.quantity * 60) / recipe.duration;
        if (available + epsilon < rate)
          return {
            reason: missingAcidInflow,
          } as const;
        const field = buildProductionModule(
          model,
          draft,
          building,
          recipe.id,
          [
            {
              itemId: gas,
              kind: 'in',
              medium: 'pipe',
              fluidDomain: 'gas',
              perMinute: rate,
            },
          ],
          { keepExisting: true },
        );
        if (!field) continue;
        const ids = new Set(draft.entities.map(({ id }) => id));
        const supply = compileTopology(field.entities, model).nodes.find(
          ({ id, environmentSupply }) =>
            !ids.has(id) && environmentSupply?.itemId === gas,
        )?.environmentSupply;
        if (supply) return { draft: field, supply, rate };
      }
    }
    return {
      reason:
        'Für den Gasverteiler wurde kein gültiger Platz mit Depotanschluss gefunden.',
    } as const;
  }
  function addLine(
    state: Book,
    goal: FactoryGoal,
    path: readonly string[],
    retry?: PriorityRetry,
    inheritedDemand = false,
    preferredSite = goal.siteId,
  ): { book?: Book; actual: number; reasons: string[] } {
    const itemId = goal.itemId;
    const options = catalog.filter(
      ({ recipe, model, rates }) =>
        rates.expected.has(itemId) &&
        // A recursive demand-sized chain must use depot feeds, not assume a new extraction source.
        !(inheritedDemand && recipe.tags?.includes('自然资源采集')) &&
        (!goal.recipeId || recipe.id === goal.recipeId) &&
        (!goal.siteId || model.site.id === goal.siteId) &&
        (goal.kind === 'event'
          ? isEventRecipe(recipe)
          : recipeSelected(recipe)),
    );
    const initialReasons: string[] = [];
    if (goal.siteId && locked.has(goal.siteId))
      initialReasons.push('Die gewählte Baufläche ist gesperrt.');
    else if (!options.length)
      initialReasons.push(
        `Für ${name(itemId)} fehlt auf den erlaubten Bauflächen ein freigegebenes Rezept.`,
      );
    if (path.includes(itemId))
      return {
        actual: 0,
        reasons: [
          `Kreislauf für ${name(itemId)} benötigt eine eigene Start- und Rückführung.`,
        ],
      };
    if (path.length > 8 || work <= 0)
      return {
        actual: 0,
        reasons: [`Suchgrenze bei ${name(itemId)} erreicht.`],
      };

    function rank(option: (typeof options)[number]) {
      const shortage = [...option.rates.inputs].filter(
        ([input]) => (state.rates.get(input) ?? 0) <= epsilon,
      ).length;
      return (
        shortage * 100 +
        (option.building.ports.some(
          ({ activation }) =>
            activation &&
            (state.rates.get(activation.itemId) ?? 0) < activation.perMinute,
        )
          ? 300
          : 0) +
        option.building.width * option.building.height -
        Math.min(
          40,
          option.rates.cycleRate * (option.rates.expected.get(itemId) ?? 0),
        )
      );
    }
    // Prefer the selected site for precursors before spending the shared search
    // budget on other sites. Keep those sites available as valid fallbacks.
    const ranked = options
      .toSorted(
        (a, b) =>
          Number(b.model.site.id === preferredSite) -
            Number(a.model.site.id === preferredSite) ||
          rank(a) - rank(b) ||
          a.recipe.id.localeCompare(b.recipe.id, 'en'),
      )
      .slice(0, 16);
    const fieldFallbacks =
      goal.kind === 'production' && path.length === 0
        ? ranked.filter(
            ({ recipe }) =>
              recipe.environmentItemId && fieldRecipes.has(recipe.id),
          )
        : [];
    for (const [option, buildField] of [
      ...fieldFallbacks.map((entry) => [entry, false] as const),
      ...fieldFallbacks.map((entry) => [entry, true] as const),
      ...ranked
        .filter((entry) => !fieldFallbacks.includes(entry))
        .map((entry) => [entry, false] as const),
    ]) {
      const { building, model, recipe, rates } = option;
      const environmentItemId = recipe.environmentItemId;
      const fields =
        environmentItemId && !buildField
          ? suppliedFields(
              model.site.id,
              environmentItemId,
              fieldRecipes.has(recipe.id) ? sustainable : sourceWithoutStartup,
            )
          : [];
      if (environmentItemId && !fields.length && !buildField) {
        if (!fieldFallbacks.includes(option))
          initialReasons.push(
            'Auf der Baufläche fehlt eine passende, dauerhaft versorgte Gasumgebung im Ausgangsplan.',
          );
        continue;
      }
      if (
        buildField &&
        environmentItemId &&
        amount(depots?.inflowPerMinute, environmentItemId) <= epsilon
      ) {
        initialReasons.push(missingAcidInflow);
        continue;
      }
      if (work-- <= 0) break;
      let next = { sites: new Map(state.sites), rates: new Map(state.rates) };
      const reasons: string[] = [];
      let fraction = 1;
      const activation = building.ports.find(
        (port) => port.activation,
      )?.activation;
      const [onlyInput] = rates.inputs.keys();
      const protectedRate = retry
        ? Math.max(
            0,
            ...retry.floors
              .filter(
                ({ itemId, siteId }) =>
                  itemId === onlyInput && (!siteId || siteId === model.site.id),
              )
              .map(({ rate }) => rate),
          )
        : 0;
      if (
        retry &&
        (!onlyInput ||
          protectedRate <= epsilon ||
          activation ||
          rates.random ||
          rates.inputs.size !== 1 ||
          rates.peak.size !== 1 ||
          items.get(onlyInput)?.transport !== 'belt' ||
          items.get(itemId)?.transport !== 'belt' ||
          rates.inputs.get(onlyInput)! * rates.cycleRate >
            routeCapacity(model, 'belt') + epsilon ||
          rates.peak.get(itemId)! * rates.cycleRate >
            routeCapacity(model, 'belt') + epsilon)
      )
        continue;
      // Even a single missing direct input can have several upstream feeds.
      // Build a sub-capacity goal's missing chain for its requested rate.
      const useDemand =
        !retry &&
        !rates.random &&
        !activation &&
        !environmentItemId &&
        (inheritedDemand ||
          (goal.kind === 'production' &&
            path.length === 0 &&
            goal.amount < rates.expected.get(itemId)! * rates.cycleRate &&
            [...rates.inputs.keys()].filter(
              (input) => (state.rates.get(input) ?? 0) <= epsilon,
            ).length >= 1));
      const requestedFraction = retry
        ? Math.min(
            1,
            retry.remaining / (rates.expected.get(itemId)! * rates.cycleRate),
          )
        : useDemand
          ? Math.min(
              1,
              goal.amount / (rates.expected.get(itemId)! * rates.cycleRate),
            )
          : 1;
      const recipeInputs = [...rates.inputs];
      // Give pipe-fed dependency chains access to the layout before belt-only chains.
      if (useDemand)
        recipeInputs.sort(
          ([a], [b]) =>
            Number(items.get(b)?.transport === 'pipe') -
            Number(items.get(a)?.transport === 'pipe'),
        );
      const inputs = [
        ...(activation
          ? [[activation.itemId, activation.perMinute, true] as const]
          : []),
        ...recipeInputs.map(
          ([input, quantity]) =>
            [
              input,
              rates.cycleRate * quantity * requestedFraction,
              false,
            ] as const,
        ),
      ];
      // Allow a deterministic two-stage fluid loop to use part of this
      // recipe's expected return when planning its direct precursor. A real
      // depot feed must bootstrap the loop; the simulation still validates it.
      const returnCredits = new Map<string, number>();
      if (useDemand && rates.inputs.size === 1 && onlyInput) {
        for (const [output, quantity] of rates.expected) {
          const supplied = state.rates.get(output) ?? 0;
          const credit = quantity * rates.cycleRate * requestedFraction;
          if (
            output === itemId ||
            items.get(output)?.transport !== 'pipe' ||
            supplied <= epsilon ||
            amount(depots?.inflowPerMinute, output) <= epsilon ||
            !catalog.some(
              ({ model: producerSite, rates: producer }) =>
                producerSite.site.id === model.site.id &&
                !producer.random &&
                producer.expected.has(onlyInput) &&
                (producer.inputs.get(output) ?? 0) *
                  (rates.inputs.get(onlyInput)! /
                    producer.expected.get(onlyInput)!) >
                  quantity + epsilon,
            )
          )
            continue;
          returnCredits.set(output, credit);
          next.rates.set(output, supplied + credit);
        }
      }
      for (const [input, required, isActivation] of inputs) {
        const available = () =>
          Math.max(0, (next.rates.get(input) ?? 0) - protectedRate);
        for (
          let i = 0;
          !environmentItemId &&
          i < 3 &&
          available() + epsilon < required &&
          work > 0;
          i++
        ) {
          const previous = available();
          const built = addLine(
            next,
            {
              ...goal,
              itemId: input,
              kind: 'production',
              siteId: undefined,
              recipeId: undefined,
              amount: useDemand
                ? required - previous
                : required + protectedRate,
              reservePerMinute: undefined,
            },
            [...path, itemId],
            undefined,
            useDemand,
            preferredSite,
          );
          if (
            built.book &&
            (built.book.rates.get(input) ?? 0) > previous + epsilon
          )
            next = built.book;
          else {
            reasons.push(...built.reasons.slice(0, 2));
            break;
          }
        }
        if (available() + epsilon < required) {
          reasons.unshift(
            `${name(input)}: ${available().toFixed(2)} von ${required.toFixed(2)} pro Minute verfügbar.`,
          );
          fraction = isActivation
            ? 0
            : Math.min(fraction, available() / required);
        }
        if (fraction <= epsilon) break;
        if (isActivation)
          next.rates.set(input, Math.max(0, available() - required));
      }
      if (fraction <= epsilon) {
        initialReasons.push(...reasons);
        continue;
      }
      fraction *= requestedFraction;
      const needs: RouteNeed[] = activation
        ? [
            {
              itemId: activation.itemId,
              medium: 'pipe',
              kind: 'in',
              fluidDomain: items.get(activation.itemId)?.fluidDomain,
              perMinute: activation.perMinute,
              activation: true,
            },
          ]
        : [];
      const useSustainableSolidInputs =
        !rates.random &&
        [...rates.inputs.keys()].filter(
          (item) => (items.get(item)?.transport ?? 'belt') === 'belt',
        ).length > 1;
      for (const [kind, quantities] of [
        ['in', rates.inputs],
        ['out', rates.peak],
      ] as const) {
        for (const [item, quantity] of quantities) {
          const definition = items.get(item);
          const medium = definition?.transport ?? 'belt';
          const cap = routeCapacity(model, medium);
          // Use the full output peak in the ordinary search. Demand-sized
          // lines use limited belt inlets to share the depot with other lines.
          const routeFraction =
            retry ||
            useDemand ||
            (kind === 'in' && medium === 'belt' && useSustainableSolidInputs)
              ? fraction
              : 1;
          const rate = quantity * rates.cycleRate * routeFraction;
          const reserve =
            goal.kind === 'stock' && item === itemId && kind === 'out'
              ? goal.amount
              : undefined;
          const count = Math.ceil(rate / cap - epsilon);
          if (
            !Number.isFinite(count) ||
            count >
              building.ports.filter(
                (port) =>
                  port.kind === kind &&
                  !port.activation &&
                  (port.medium ?? 'belt') === medium &&
                  (!port.fluidDomain ||
                    port.fluidDomain === definition?.fluidDomain),
              ).length ||
            (reserve && count !== 1)
          ) {
            reasons.push(
              `${building.name}: Portkapazität für ${name(item)} (${rate.toFixed(2)}/min) reicht nicht.`,
            );
            break;
          }
          for (let index = 0; index < count; index++)
            needs.push({
              itemId: item,
              medium,
              kind,
              fluidDomain: definition?.fluidDomain,
              perMinute: Math.min(cap, rate - index * cap),
              ...(kind === 'in' &&
              (retry ||
                (useDemand && medium === 'belt' && fraction < 1 - epsilon))
                ? { limitInput: true as const }
                : {}),
              reserve,
            });
        }
      }
      if (reasons.some((reason) => reason.includes('Portkapazität'))) {
        initialReasons.push(...reasons);
        continue;
      }
      // A proposal never adds beyond a build limit, see `reservedCount`.
      const built = (site: typeof model, entities: readonly PlacedEntity[]) =>
        reservedCount(
          entities,
          building.id,
          site.buildings.find(({ id }) => id === building.id),
        );
      const draft = next.sites.get(model.site.id)!;
      const exceeded = exceededBuildLimit(
        buildLimitRules(model.buildLimits),
        building.id,
        built(model, draft.entities) + 1,
        regionalLayouts
          .filter((layout) => layout.model.site.id !== model.site.id)
          .reduce(
            (total, layout) =>
              total +
              built(
                layout.model,
                next.sites.get(layout.model.site.id)?.entities ??
                  layout.entities,
              ),
            0,
          ),
      );
      if (exceeded) {
        initialReasons.push(
          `${model.site.name}: Baulimit von ${exceeded.limit} × ${building.name} ${exceeded.scope === 'region' ? 'in dieser Region' : 'auf dieser Baufläche'} erreicht.`,
        );
        continue;
      }
      const placeMachine = (layout: Draft, gasFields: readonly Field[]) =>
        buildProductionModule(
          model,
          layout,
          building,
          recipe.id,
          needs,
          keepsExistingLayout || environmentItemId || useDemand
            ? {
                keepExisting: keepsExistingLayout || Boolean(environmentItemId),
                demandSized: useDemand,
                acceptsFootprint: environmentItemId
                  ? (area) =>
                      gasFields.some((field) =>
                        coversEnvironment(field, {
                          itemId: environmentItemId,
                          area,
                        }),
                      )
                  : undefined,
              }
            : undefined,
        );
      let target = buildField ? undefined : placeMachine(draft, fields);
      if (buildField && environmentItemId) {
        const available = Math.min(
          amount(depots?.inflowPerMinute, environmentItemId),
          next.rates.get(environmentItemId) ?? 0,
        );
        const field = planGasField(model, draft, environmentItemId, available);
        if (!field.draft) {
          initialReasons.push(field.reason);
          continue;
        }
        target = placeMachine(field.draft, [field.supply]);
        if (target)
          next.rates.set(
            environmentItemId,
            Math.max(0, (next.rates.get(environmentItemId) ?? 0) - field.rate),
          );
      }
      if (!target) {
        if (environmentItemId) {
          initialReasons.push(
            'In der passenden Gasumgebung wurde kein gültiger Anlagenplatz mit freien Anschlüssen gefunden.',
          );
          continue;
        }
        initialReasons.push(
          `${model.site.name}: kein gültiger Platz mit Strom und freien ${needs.some(({ medium }) => medium === 'pipe') ? 'Rohr-' : 'Band-'} und Depotanschlüssen für ${building.name} gefunden.`,
        );
        continue;
      }
      next.sites.set(model.site.id, target);
      for (const [input, quantity] of rates.inputs)
        next.rates.set(
          input,
          Math.max(
            0,
            (next.rates.get(input) ?? 0) -
              quantity * rates.cycleRate * fraction,
          ),
        );
      for (const [output, quantity] of rates.expected) {
        if (goal.kind === 'stock' && output === itemId) continue;
        next.rates.set(
          output,
          Math.max(
            0,
            (next.rates.get(output) ?? 0) +
              quantity * rates.cycleRate * fraction -
              (returnCredits.get(output) ?? 0),
          ),
        );
      }
      return {
        book: next,
        actual: rates.expected.get(itemId)! * rates.cycleRate * fraction,
        reasons,
      };
    }
    return { actual: 0, reasons: [...new Set(initialReasons)].slice(0, 8) };
  }
  function goalScore(
    goal: FactoryGoal,
    normal: Study,
    full: Study,
    longRun: Study,
  ) {
    const value = measured(goal, normal);
    return goal.kind === 'stock'
      ? value
      : Math.min(value, measured(goal, full), measured(goal, longRun));
  }
  function disruptsBookings(candidate: Study) {
    for (const id of locked) {
      const baseline = reference.end.sites.find((site) => site.id === id);
      const initial = reference.middle.sites.find((site) => site.id === id);
      const before = candidate.middle.sites.find((site) => site.id === id);
      const after = candidate.end.sites.find((site) => site.id === id);
      for (const field of ['depotStored', 'depotWithdrawn'] as const) {
        for (const item of Object.keys(baseline?.[field] ?? {})) {
          // Allow one counted unit at the edge of the same sample window.
          if (
            delta(before?.[field], after?.[field], item) + 1 <
            delta(initial?.[field], baseline?.[field], item)
          )
            return `${baseline!.model.site.name}: gemessener Depotfluss für ${name(item)} würde sinken.`;
        }
      }
    }
    return undefined;
  }
  const detailItems: FactoryDetailItems | undefined = onDetailItems
    ? { gasBySite: Object.create(null), optimizationInputs: [] }
    : undefined;
  const optimizations: {
    siteId: string;
    machineId: string;
    before: { cells: number; bends: number };
    after: { cells: number; bends: number };
    inputs: { item: string; before: number; after: number }[];
  }[] = [];
  for (const site of reference.end.sites) {
    if (keepsExistingLayout || !drafts.has(site.id) || locked.has(site.id))
      continue;
    const candidates = site.topology.nodes.filter(
      ({ recipe, inputs }) =>
        recipe &&
        inputs.length >= 3 &&
        recipe.inputs.some(
          ({ quantity }) =>
            (quantity * 60_000) / (recipe.ticks * 100) >
            routeCapacity(site.model, 'belt'),
        ),
    );
    for (const { id } of candidates.slice(0, 6)) {
      const draft = book.sites.get(site.id)!;
      const compact = optimizeMachineInputs(site.model, draft.entities, id);
      if (!compact) continue;
      const layouts = new Map(book.sites);
      layouts.set(site.id, { ...draft, entities: compact.entities });
      const candidate = simulate(layouts);
      const inputRate = (measure: Study, port: string) => {
        const after = measure.end.sites.find((entry) => entry.id === site.id)!;
        const before = measure.middle.sites.find(
          (entry) => entry.id === site.id,
        )!;
        return (
          delta(before.portItems[id], after.portItems[id], port) /
          measure.minutes
        );
      };
      const inputs = compact.original.map(({ itemId, input, source }) => {
        const fixed = compact.fixed.some(
          (route) => portKey(route.input) === portKey(input),
        );
        const before = inputRate(study, portKey(input));
        const revised = fixed
          ? input
          : compact.paths.find(({ sourceId }) => sourceId === source.entity.id)
              ?.input;
        return {
          item: name(itemId),
          before,
          after: revised ? inputRate(candidate, portKey(revised)) : 0,
        };
      });
      const beforeCycles =
        study.end.sites.find((entry) => entry.id === site.id)?.machines[id]
          ?.completedCycles ?? 0;
      const afterCycles =
        candidate.end.sites.find((entry) => entry.id === site.id)?.machines[id]
          ?.completedCycles ?? 0;
      if (
        !inputs.every(
          ({ before, after }) => before > 0 && after + 0.1 >= before,
        ) ||
        afterCycles < beforeCycles ||
        disruptsBookings(candidate)
      )
        continue;
      book = { ...book, sites: layouts };
      study = candidate;
      fullStudy = hasReserves(layouts) ? simulate(layouts, true) : candidate;
      sustainable = hasStartupStock
        ? simulate(layouts, false, undefined, undefined, true)
        : study;
      detailItems?.optimizationInputs.push(
        compact.original.map(({ itemId }) => itemId),
      );
      optimizations.push({
        siteId: site.id,
        machineId: id,
        before: compact.before,
        after: compact.after,
        inputs,
      });
    }
  }
  for (const goal of goals) {
    work = 44;
    let expected = 0;
    let retriedPriority = false;
    const reasons: string[] = [];
    const startingScore = goalScore(goal, study, fullStudy, sustainable);
    let score = startingScore;
    const protectedScore = (previous: FactoryGoal) =>
      Math.min(
        previous.amount,
        goalScore(previous, study, fullStudy, sustainable),
      );
    function evaluate(layouts: Book['sites']) {
      const normal = simulate(layouts);
      const filled = hasReserves(layouts) ? simulate(layouts, true) : normal;
      const longRun = hasStartupStock
        ? simulate(layouts, false, undefined, undefined, true)
        : normal;
      return {
        normal,
        filled,
        longRun,
        candidate: goalScore(goal, normal, filled, longRun),
        bookingIssue: disruptsBookings(normal) ?? disruptsBookings(filled),
        harmsPriority: preserved.some(
          (previous) =>
            (previous.kind === 'equipment' &&
              totalLines(normal.end, previous.itemId) > 1) ||
            goalScore(previous, normal, filled, longRun) + epsilon <
              protectedScore(previous),
        ),
      };
    }
    if (!items.has(goal.itemId))
      reasons.push(`Dem Datenpaket fehlt ${name(goal.itemId)}.`);
    if (goal.kind === 'repair')
      reasons.push(
        'Eine dauerhafte Abnahme durch den Reparaturanschluss ist im nativen Simulator nicht modelliert.',
      );
    if (goal.kind === 'battery' && goal.reservePerMinute === undefined)
      reasons.push(
        'Batterie-Eigenbedarf fehlt. Die Stromabdeckung berechnet keinen Brennstoffverbrauch.',
      );
    if (goal.kind === 'equipment' && totalLines(study.end, goal.itemId) > 1)
      reasons.push(
        'Im Ausgangsplan sind bereits mehrere Maschinen für dieses Ausrüstungsziel vorhanden.',
      );
    for (
      let attempt = 0;
      items.has(goal.itemId) &&
      work > 0 &&
      score + epsilon < (goal.amount || Infinity) &&
      attempt < (goal.kind === 'equipment' || goal.kind === 'stock' ? 1 : 3);
      attempt++
    ) {
      if (goal.kind === 'equipment' && totalLines(study.end, goal.itemId) >= 1)
        break;
      let result = addLine(book, goal, []);
      let next = result.book;
      if (!next) {
        reasons.push(...result.reasons);
        break;
      }
      let check = evaluate(next.sites);
      if (
        goal.kind === 'production' &&
        check.candidate > score + epsilon &&
        !check.bookingIssue &&
        check.harmsPriority &&
        !retriedPriority &&
        work > 0
      ) {
        const floors = preserved.flatMap((previous) =>
          previous.kind === 'production' &&
          goalScore(previous, check.normal, check.filled, check.longRun) +
            epsilon <
            protectedScore(previous)
            ? [
                {
                  itemId: previous.itemId,
                  siteId: previous.siteId,
                  rate: protectedScore(previous),
                },
              ]
            : [],
        );
        if (floors.length) {
          retriedPriority = true;
          const limited = addLine(book, goal, [], {
            remaining: goal.amount - score,
            floors,
          });
          if (limited.book) {
            const measured = evaluate(limited.book.sites);
            if (
              measured.candidate > score + epsilon &&
              !measured.bookingIssue &&
              !measured.harmsPriority
            ) {
              result = limited;
              next = limited.book;
              check = measured;
            }
          }
        }
      }
      reasons.push(...result.reasons);
      const {
        normal,
        filled,
        longRun,
        candidate,
        bookingIssue,
        harmsPriority,
      } = check;
      if (candidate <= score + epsilon) {
        const blocked = normal.end.sites.flatMap((site) =>
          Object.entries(site.machines)
            .filter(
              ([id, machine]) =>
                !study.end.sites.find((base) => base.id === site.id)?.machines[
                  id
                ] && machine.status !== 'running',
            )
            .slice(0, 4)
            .map(([id, machine]) => {
              const entity = site.topology.layout.find(
                (entity) => entity.id === id,
              );
              const building = site.model.buildings.find(
                ({ id }) => id === entity?.typeId,
              );
              return `${site.model.site.name}, ${building?.name ?? id}: ${statusLabels[machine.status]}.`;
            }),
        );
        reasons.push(...blocked);
        if (score <= startingScore + epsilon)
          reasons.push(
            'Der Vorschlag verbessert das Ziel im Messfenster nicht.',
          );
        break;
      }
      if (bookingIssue) {
        reasons.push(bookingIssue);
        break;
      }
      if (harmsPriority) {
        reasons.push(
          'Der zusätzliche Bedarf würde ein höher priorisiertes Ziel verschlechtern.',
        );
        break;
      }
      study = normal;
      fullStudy = filled;
      sustainable = longRun;
      score = candidate;
      expected += result.actual;
      book = next;
    }
    if (goal.kind !== 'sale') preserved.push(goal);
    if (work <= 0 && score + epsilon < goal.amount)
      reasons.push('Das Suchlimit für dieses Ziel wurde erreicht.');
    plans.set(goal.id, { expected, reasons });
    progress?.(plans.size, goals.length + 1);
  }

  // Private, same-site solid intermediates need not occupy the regional depot.
  // Keep this pass bounded and leave layouts with existing production alone.
  if (
    !keepsExistingLayout &&
    transfers.length === 0 &&
    goals.length === 1 &&
    goals[0]!.kind === 'production' &&
    goalScore(goals[0]!, study, fullStudy, sustainable) + epsilon >=
      goals[0]!.amount
  ) {
    const goal = goals[0]!;
    const nodes = study.end.sites.flatMap(({ id, topology }) =>
      topology.nodes.flatMap((node) =>
        node.recipe ? [{ siteId: id, node }] : [],
      ),
    );
    for (const model of models) {
      const siteId = model.site.id;
      if (
        locked.has(siteId) ||
        drafts
          .get(siteId)!
          .entities.some(
            ({ id, config }) =>
              config?.recipeId ||
              !model.fixedEntities?.some((e) => e.id === id),
          )
      )
        continue;
      const draft = book.sites.get(siteId)!;
      const links = new Map<ProposedRoute, ProposedRoute>();
      for (const outbound of draft.routes) {
        const { itemId } = outbound;
        if (
          outbound.kind !== 'out' ||
          outbound.medium !== 'belt' ||
          outbound.reserve ||
          itemId === goal.itemId ||
          amount(depots?.initialStock, itemId) > epsilon ||
          amount(depots?.inflowPerMinute, itemId) > epsilon
        )
          continue;
        const routes = draft.routes.filter((route) => route.itemId === itemId);
        const inbound = routes.find((route) => route.kind === 'in');
        if (
          routes.length !== 2 ||
          !inbound ||
          inbound.medium !== 'belt' ||
          inbound.machineId === outbound.machineId ||
          Math.abs(inbound.perMinute - outbound.perMinute) > epsilon
        )
          continue;
        const producers = nodes.filter(({ node }) =>
          node.recipe!.outputs.some(({ item }) => item === itemId),
        );
        const consumers = nodes.filter(({ node }) =>
          node.recipe!.inputs.some(({ item }) => item === itemId),
        );
        if (
          producers.length !== 1 ||
          consumers.length !== 1 ||
          producers[0]!.siteId !== siteId ||
          consumers[0]!.siteId !== siteId ||
          producers[0]!.node.id !== outbound.machineId ||
          consumers[0]!.node.id !== inbound.machineId ||
          producers[0]!.node.recipe!.outcomes ||
          consumers[0]!.node.recipe!.outcomes
        )
          continue;
        links.set(inbound, outbound);
        links.set(outbound, inbound);
      }
      if (!links.size) continue;
      const options = compactBeltChains(
        model,
        draft,
        links,
        drafts.get(siteId)!.entities,
      );
      for (const compact of options) {
        const layouts = new Map(book.sites);
        layouts.set(siteId, compact);
        const candidate = simulate(layouts);
        const filled = hasReserves(layouts)
          ? simulate(layouts, true)
          : candidate;
        const longRun = hasStartupStock
          ? simulate(layouts, false, undefined, undefined, true)
          : candidate;
        if (
          goalScore(goal, candidate, filled, longRun) + epsilon >=
            goalScore(goal, study, fullStudy, sustainable) &&
          !disruptsBookings(candidate)
        ) {
          book = { ...book, sites: layouts };
          study = candidate;
          fullStudy = filled;
          sustainable = longRun;
          break;
        }
      }
    }
  }

  let proposal = source;
  const sites = models.map((model) => {
    const id = model.site.id;
    const { entities, routes } = book.sites.get(id)!;
    const before = drafts.get(id)!;
    if (entities !== before.entities)
      proposal = updatePlanSite(proposal, model, entities);
    const current = study.end.sites.find((site) => site.id === id)!;
    const middle = study.middle.sites.find((site) => site.id === id)!;
    const baseIds = new Set(before.entities.map(({ id }) => id));
    const machines = current.topology.nodes.filter(
      ({ kind }) => kind === 'machine',
    );
    const { definitions } = inspectSite(model, entities);
    // The simulated layout carries the regional selection.
    const { issues } = current.topology;
    const gasItems: string[] | undefined = detailItems
      ? (detailItems.gasBySite[id] = [])
      : undefined;
    const gas = machines.flatMap((machine) => {
      if (!machine.recipe) return [];
      return machine.recipe.inputs
        .filter(({ item }) => items.get(item)?.fluidDomain === 'gas')
        .map(({ item, quantity }) => {
          gasItems?.push(item);
          const limits = routes.filter(
            (route) =>
              route.machineId === machine.id &&
              route.itemId === item &&
              !route.activation &&
              route.kind === 'in',
          );
          const ports = machine.inputs.filter((index) => {
            const port = current.topology.ports[index]!;
            return port.medium === 'pipe' && !port.activation;
          });
          // For an existing multi-gas input, port totals do not identify the individual gas.
          const gasInputs = machine.recipe!.inputs.filter(
            ({ item }) => items.get(item)?.fluidDomain === 'gas',
          );
          const actualPerMinute =
            limits.length || gasInputs.length === 1
              ? ports.reduce((sum, index) => {
                  const port = current.topology.ports[index]!;
                  if (
                    limits.length &&
                    !limits.some(({ tracks }) =>
                      tracks.some(
                        ({ id }) =>
                          id ===
                          current.topology.nodes[
                            current.topology.ports[port.peer]!.node
                          ]!.id,
                      ),
                    )
                  )
                    return sum;
                  return (
                    sum + current.portCounts[index]! - middle.portCounts[index]!
                  );
                }, 0) / study.minutes
              : null;
          const entity = current.topology.layout.find(
            ({ id }) => id === machine.id,
          )!;
          return {
            id: machine.id,
            machine:
              model.buildings.find(({ id }) => id === entity.typeId)?.name ??
              machine.id,
            item: name(item),
            minimumPerMinute:
              (quantity * 60_000) / (machine.recipe!.ticks * 100),
            plannedPerMinute:
              limits.reduce((sum, route) => sum + route.perMinute, 0) || null,
            actualPerMinute,
            filledDuringWarmup: middle.machines[machine.id]?.input[item] ?? 0,
            x: entity.x,
            y: entity.y,
          };
        });
    });
    const machineCounts = new Map<string, number>();
    const byType = new Map<string, FactoryMachineCount>();
    for (const { id } of machines) {
      const { typeId } = current.topology.layout.find(
        (entity) => entity.id === id,
      )!;
      const name =
        model.buildings.find(({ id }) => id === typeId)?.name ?? typeId;
      machineCounts.set(name, (machineCounts.get(name) ?? 0) + 1);
      if (onMachineCounts) {
        const previous = byType.get(typeId);
        if (previous) previous.count++;
        else byType.set(typeId, { typeId, name, count: 1 });
      }
    }
    onMachineCounts?.(id, [...byType.values()]);
    return {
      id,
      name: model.site.name,
      locked: locked.has(id),
      entities,
      priorIds: [...baseIds],
      addedMachines: machines.filter(({ id }) => !baseIds.has(id)).length,
      machines: Array.from(machineCounts, ([name, count]) => ({ name, count })),
      paths: siteFlows(current, middle, routes, name, study.minutes),
      gas,
      formationRows: groupFormationRows(entities, definitions),
      issues: [...issues.values()].reduce<Record<string, number>>(
        (counts, { kind }) => ({
          ...counts,
          [kind]: (counts[kind] ?? 0) + 1,
        }),
        {},
      ),
      formations: (['L', 'T', 'E'] as const).map((kind) => ({
        kind,
        projectors: entities.filter(({ config }) => config?.formation === kind)
          .length,
      })),
    };
  });
  const probeItems = new Set(
    study.end.sites.flatMap(({ topology }) =>
      topology.nodes.flatMap(({ recipe }) =>
        recipe?.outcomes ? recipe.outputs.map(({ item }) => item) : [],
      ),
    ),
  );
  const branchChecks = [...probeItems].map((item) => {
    const blocked = simulate(book.sites, true, item, 4242);
    return {
      item: name(item),
      itemId: item,
      blocked: blocked.end.sites.flatMap((site) =>
        site.topology.nodes
          .filter(
            ({ id, recipe }) =>
              recipe?.outcomes &&
              recipe.outputs.some((entry) => entry.item === item) &&
              site.machines[id]?.status === 'output-blocked',
          )
          .map(({ id }) => ({ id, site: site.model.site.name })),
      ),
    };
  });
  if (detailItems) onDetailItems?.(detailItems);
  progress?.(goals.length + 1, goals.length + 1);
  return {
    plan: proposal,
    sites,
    branchChecks,
    optimizations,
    warmupMinutes: warmupMs / 60_000,
    measurementMinutes: study.minutes,
    goals: goals.map((goal) => {
      const { expected, reasons } = plans.get(goal.id)!;
      const actual = measured(goal, study);
      const whenFull = measured(goal, fullStudy);
      const withoutStartStock = measured(goal, sustainable);
      const lines = totalLines(study.end, goal.itemId);
      const met =
        (goal.amount > 0
          ? actual + epsilon >= goal.amount
          : actual > epsilon && whenFull > epsilon) &&
        (goal.kind === 'stock' || whenFull + epsilon >= goal.amount) &&
        (goal.kind === 'stock' ||
          (goal.amount
            ? withoutStartStock + epsilon >= goal.amount
            : withoutStartStock > epsilon)) &&
        goal.kind !== 'repair' &&
        (goal.kind !== 'battery' || goal.reservePerMinute !== undefined) &&
        (goal.kind !== 'equipment' || lines === 1);
      if (whenFull + epsilon < actual)
        reasons.push('Bei vollem Vorrat fällt die gemessene Rate.');
      if (goal.kind !== 'stock' && withoutStartStock + epsilon < actual)
        reasons.push(
          'Ohne Startbestand fällt die Rate. Ein dauerhafter Nachschub ist nicht nachgewiesen.',
        );
      if (!met && !reasons.length)
        reasons.push('Im Messfenster bleibt das Ziel unter der Mindestmenge.');
      return {
        ...goal,
        item: name(goal.itemId),
        actual,
        whenFull,
        expected,
        withoutStartStock,
        producedPerMinute: producedPerMinute(study, goal.itemId, goal.siteId),
        perHour: goal.kind === 'stock' ? undefined : actual * 60,
        revenuePerHour:
          goal.kind === 'sale' && goal.price !== undefined
            ? actual * 60 * goal.price
            : undefined,
        endStock: amount(study.end.depot, goal.itemId),
        lines,
        status: met ? ('met' as const) : ('limited' as const),
        reasons: [...new Set(reasons)],
      };
    }),
  };
}

export type FactoryProposal = ReturnType<typeof calculateFactory>;

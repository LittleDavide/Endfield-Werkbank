import solidStorageDefaults from '../../../data/planning/solid-storage.json' with { type: 'json' };
import { selectEventRecipes } from './eventRecipes';
import { packSchema } from './pack';
import {
  fixtureSchema,
  type BuildingDefinition,
  type PlannerFixture,
} from './schema';

type PackSelection = { eventTags?: readonly string[] };

const catalogStorage = solidStorageDefaults as Readonly<
  Record<string, Readonly<Record<string, number>>>
>;

export function fromPack(
  raw: unknown,
  selection?: PackSelection,
): PlannerFixture {
  return fromPackSites(raw, selection)[0];
}

export function fromPackSites(
  raw: unknown,
  selection?: PackSelection,
): [PlannerFixture, ...PlannerFixture[]] {
  const pack = packSchema.parse(raw);
  const mainSites = pack.sites.filter(({ kind }) => kind === 'main');
  const site = mainSites[0];
  if (!site || mainSites.length !== 1)
    throw new Error('Das Datenpaket braucht genau ein Haupt-AIC.');

  const belt = pack.buildings.find(
    ({ transport, transportMedium }) =>
      transport === 'belt' && !transportMedium,
  );
  const pipe = pack.buildings.find(
    ({ transport, transportMedium }) =>
      transport === 'belt' && transportMedium === 'pipe',
  );
  const pipeCategory = pack.buildings.find(
    ({ transport, transportMedium }) =>
      transport === 'splitter' && transportMedium === 'pipe',
  )?.category;
  if (!belt) throw new Error('Dem Datenpaket fehlt ein Bandtyp.');
  const logisticsCategory = pack.categories.find(
    ({ countAs }) => countAs === 'logistics',
  )?.id;
  if (!logisticsCategory)
    throw new Error('Dem Datenpaket fehlt die Logistikkategorie.');
  const pacTypes = new Set(
    pack.sites.flatMap(({ pac }) => (pac ? [pac.buildingId] : [])),
  );
  const infrastructure = new Set(
    pack.sites.flatMap(({ pac, infrastructure }) => [
      ...(pac ? [pac.buildingId] : []),
      ...infrastructure.map(({ buildingId }) => buildingId),
    ]),
  );
  const beltAliases: NonNullable<PlannerFixture['beltAliases']> = {};
  const items = new Map(pack.items.map(({ id, name }) => [id, name]));
  const recipesByBuilding = new Map<
    string,
    NonNullable<BuildingDefinition['recipes']>
  >();
  const activationBuildings = new Set(
    pack.buildings
      .filter(({ ports }) => ports.some(({ activation }) => activation))
      .map(({ id }) => id),
  );
  const recipeSelected = selectEventRecipes(selection?.eventTags);
  for (const recipe of pack.recipes) {
    if (
      !recipeSelected(recipe) ||
      recipe.powerFuel ||
      (activationBuildings.has(recipe.buildingId) &&
        recipe.tags.includes('ConsumptionChannelRecipe'))
    )
      continue;
    const describe = ({
      itemId,
      quantity,
    }: {
      itemId: string;
      quantity: number;
    }) => ({ itemId, name: items.get(itemId)!, quantity });
    const recipes = recipesByBuilding.get(recipe.buildingId) ?? [];
    recipes.push({
      id: recipe.id,
      duration: recipe.duration,
      inputs: recipe.inputs.map(describe),
      outputs: recipe.outputs.map(describe),
      probability: recipe.probability,
      environmentItemId: recipe.environmentItemId,
      tags: recipe.tags,
    });
    recipesByBuilding.set(recipe.buildingId, recipes);
  }

  const buildings = pack.buildings
    .toSorted((a, b) => a.displayOrder - b.displayOrder)
    .flatMap((building) => {
      const { id, name, category, icon, beltShape, unavailable, transport } =
        building;
      if (beltShape && beltShape !== 'straight') {
        const input = building.ports.find(({ kind }) => kind === 'in');
        const output = building.ports.find(({ kind }) => kind === 'out');
        const segment = building.transportMedium === 'pipe' ? pipe : belt;
        if (!input || !output || !segment)
          throw new Error(
            `Transportkurve ohne Ein- oder Ausgang oder gerades Gegenstück: ${id}`,
          );
        beltAliases[id] = {
          typeId: segment.id,
          from: input.side,
          to: output.side,
        };
        return [];
      }
      const initials = name
        .trim()
        .split(/[^\p{L}\p{N}]+/u)
        .slice(0, 2)
        .map((word) => word[0])
        .join('')
        .toUpperCase();
      return [
        {
          ...building,
          // Older Tal IV releases omitted this field because solid storage was
          // imported only when pipe support was enabled. Raw pack/DB stay intact.
          solidStorage:
            building.solidStorage ?? catalogStorage[pack.region.id]?.[id],
          categoryId:
            transport === 'belt'
              ? building.transportMedium === 'pipe'
                ? (pipeCategory ?? category)
                : logisticsCategory
              : category,
          countAs: infrastructure.has(id)
            ? 'infrastructure'
            : building.busDock || building.busRole
              ? 'logistics'
              : undefined,
          depot:
            pacTypes.has(id) ||
            Boolean(building.busDock || building.fluidDepot),
          icon: icon.available
            ? { kind: 'asset', name: icon.name }
            : { kind: 'glyph', text: initials || '?' },
          placeable: building.placeable && !unavailable,
          recipes: unavailable ? [] : (recipesByBuilding.get(id) ?? []),
        },
      ];
    });

  const categories = pack.categories.toSorted(
    (a, b) => a.displayOrder - b.displayOrder,
  );
  function adapt(site: (typeof pack.sites)[number]) {
    if (!Object.values(site.border).every((width) => width === site.border.top))
      throw new Error('Der Editor benötigt einen gleich breiten Randstreifen.');
    const pac = site.pac;
    return fixtureSchema.parse({
      region: pack.region,
      items: pack.items,
      logistics: pack.logistics,
      dataVersion: pack.dataVersion ?? pack.source.commit,
      beltAliases,
      site: {
        id: site.id,
        name: site.name,
        width: site.width,
        height: site.height,
        border: site.border.top,
        factoryPlanning: site.factoryPlanning,
        pipeLimit: site.pipeLimit,
      },
      categories,
      buildings: buildings.map((building) =>
        building.siteIds && !building.siteIds.includes(site.id)
          ? {
              ...building,
              unavailable: 'Andere Baufläche',
              placeable: false,
              recipes: [],
            }
          : building,
      ),
      fixedEntities: pac
        ? [
            {
              id: 'hub-pac',
              typeId: pac.buildingId,
              x: pac.x,
              y: pac.y,
              rotation: pac.rotation,
            },
          ]
        : [],
      infrastructure: site.infrastructure.map(({ buildingId, ...entry }) => ({
        ...entry,
        typeId: buildingId,
      })),
    });
  }
  return [
    adapt(site),
    ...pack.sites.filter((candidate) => candidate !== site).map(adapt),
  ];
}

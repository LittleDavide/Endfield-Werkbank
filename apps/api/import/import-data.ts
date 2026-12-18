import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { z } from 'zod';
import {
  packOverridesSchema,
  packSchema,
  type DataPack,
} from '../../../packages/engine/data/pack';
import { categorySchema } from '../../../packages/engine/data/schema';
import {
  rotateFootprint,
  type Rotation,
} from '../../../packages/engine/domain/geometry';
import {
  applyOverrides,
  convertPort,
  serializePack,
  type SourcePort,
} from './pack-import';
import {
  projectRoot,
  source,
  sourceDirectory,
  verifyCheckout,
} from './industrialplanner';

type Sides = DataPack['sites'][number]['border'];
type SourcePlacement = {
  id: string;
  definitionId: string;
  position: { x: number; y: number };
  rotation: number;
  config?: Record<string, unknown>;
};
type SourceArea = {
  id: string;
  bounds: Record<'minX' | 'maxX' | 'minY' | 'maxY', number | null>;
  outerRing: Sides;
};
type SourceBase = {
  id: string;
  tag: string;
  tags: string[];
  areas: SourceArea[];
  builtinEntities?: SourcePlacement[];
};
type SourceBuilding = {
  id: string;
  nameKey: string;
  footprint: { width: number; height: number };
  uiGroup: string;
  displayOrder: number;
  tags: string[];
  placementBehaviors?: {
    type: string;
    targetDeviceIds?: readonly string[];
    range?: number;
  }[];
  placementWhitelist?: { baseId: string; areaIds?: string[] }[];
  powerDemand: number;
  inspectors: { type: string }[];
  simulationBehaviors: { type: string; strategy?: string }[];
  ranges?: {
    id: string;
    interactionKind?: string;
    localRect: { x: number; y: number; width: number; height: number };
  }[];
  storageSlotGroups: { id: string; slots: { capacity: number }[] }[];
  recipeChannels: {
    ingredientStorageGroupIds: string[];
    productStorageGroupIds: string[];
    projectionRangeIds?: readonly string[];
  }[];
  portGroups: {
    isPipe: boolean;
    direction: 'input' | 'output' | 'bidirectional';
    ports: SourcePort[];
  }[];
};
type SourceIngredient = { itemId: string; amount: number };
type SourceRecipe = {
  id: string;
  durationSeconds: number;
  inputs: SourceIngredient[];
  outputs: SourceIngredient[];
  machineId: string;
  tags: string[];
  recipeType?: string;
  powerOutput?: number;
  probability?: number;
};

const importSettingsSchema = z.strictObject({
  region: z.strictObject({
    id: z.string().min(1),
    name: z.string().min(1),
    sourceTag: z.string().min(1),
  }),
  sites: z.record(z.string(), z.strictObject({ name: z.string().min(1) })),
  categories: z.array(categorySchema).nonempty(),
  defaultBufferCapacity: z.int().positive(),
  busSourceTypes: z.array(z.string().min(1)).default([]),
  includePipePorts: z.boolean().default(false),
  icons: z.record(z.string(), z.string().regex(/^[a-zA-Z0-9_-]+$/)),
});

async function loadSource(path: string) {
  return import(pathToFileURL(join(sourceDirectory, 'src', `${path}.ts`)).href);
}

function bufferCapacity(
  building: SourceBuilding,
  direction: 'ingredientStorageGroupIds' | 'productStorageGroupIds',
  fallback: number,
) {
  const ids = new Set(
    building.recipeChannels.flatMap((channel) => channel[direction]),
  );
  const slots = building.storageSlotGroups
    .filter(({ id }) => ids.has(id))
    .flatMap(({ slots }) => slots);
  return slots.length
    ? Math.max(...slots.map(({ capacity }) => capacity))
    : fallback;
}

async function importData(regionId: string) {
  const [settingsText, overridesText, iconFiles, license] = await Promise.all([
    readFile(join(projectRoot, 'data', 'import', `${regionId}.json`), 'utf8'),
    readFile(
      join(projectRoot, 'data', 'overrides', `${regionId}.json`),
      'utf8',
    ),
    readdir(join(projectRoot, 'reference', 'game', 'top')),
    readFile(join(sourceDirectory, 'LICENSE'), 'utf8'),
  ]);
  const settings = importSettingsSchema.parse(JSON.parse(settingsText));
  const overrides = packOverridesSchema.parse(JSON.parse(overridesText));
  if (settings.region.id !== regionId)
    throw new Error(
      `Importdatei und Region stimmen für ${regionId} nicht überein.`,
    );

  const [
    entityModule,
    itemModule,
    recipeModule,
    baseModule,
    logistics,
    logisticsIds,
    baseTags,
    itemDomains,
    cores,
    coreEditor,
    english,
  ] = await Promise.all([
    loadSource('registry/entity-definition'),
    loadSource('registry/item-definition'),
    loadSource('registry/recipe-definition'),
    loadSource('registry/base-definition'),
    loadSource('domain/registry/types/logistics-constants'),
    loadSource('registry/logistics-definition-ids'),
    loadSource('shared/base-tags'),
    loadSource('domain/shared/item-domain-flags'),
    loadSource('shared/protocol-core'),
    loadSource('editor/ensure-protocol-core'),
    loadSource('shared/i18n/en-us/registry'),
  ]);
  const entities: SourceBuilding[] = entityModule.ENTITY_DEFINITIONS;
  const recipes: SourceRecipe[] = recipeModule.RECIPE_DEFINITIONS;
  const bases: SourceBase[] = baseModule.BASE_DEFINITIONS;
  const items: { id: string; nameKey: string; tags: string[] }[] =
    itemModule.ITEM_DEFINITIONS;
  const names: Record<string, string> = english.default;
  const selectedBases = bases.filter(
    (base) => base.tag === settings.region.sourceTag,
  );
  if (!selectedBases.length)
    throw new Error(`Keine Bauflächen für ${regionId} gefunden.`);
  const straightBelt: string =
    logisticsIds.LOGISTICS_DEFINITION_ID_BY_KIND_AND_SHAPE.belt.straight;
  const beltShapes: Record<string, string> =
    logisticsIds.LOGISTICS_DEFINITION_ID_BY_KIND_AND_SHAPE.belt;
  const beltShapeById = new Map(
    Object.entries(beltShapes).map(([shape, id]) => [id, shape]),
  );
  const beltEquipment: Record<string, string> =
    logisticsIds.LOGISTICS_DEFINITION_ID_BY_KIND_AND_ROLE.belt;
  const transportById = new Map<
    string,
    NonNullable<DataPack['buildings'][number]['transport']>
  >([
    [straightBelt, 'belt'],
    [beltEquipment.splitter!, 'splitter'],
    [beltEquipment.converger!, 'converger'],
    [beltEquipment.connector!, 'bridge'],
  ]);
  const pipeIds = new Set<string>();
  const pipeSeconds: number | undefined = settings.includePipePorts
    ? logistics.PIPE_TRANSPORT_DURATION_SECONDS
    : undefined;
  if (pipeSeconds !== undefined) {
    transportById.set(beltEquipment.admission!, 'admission');
    const shapes: Record<string, string> =
      logisticsIds.LOGISTICS_DEFINITION_ID_BY_KIND_AND_SHAPE.pipe;
    for (const [shape, id] of Object.entries(shapes)) {
      pipeIds.add(id);
      beltShapeById.set(id, shape);
      if (shape === 'straight') transportById.set(id, 'belt');
    }
    const devices: Record<
      'splitter' | 'converger' | 'connector' | 'admission',
      string
    > = logisticsIds.LOGISTICS_DEFINITION_ID_BY_KIND_AND_ROLE.pipe;
    for (const role of [
      'splitter',
      'converger',
      'connector',
      'admission',
    ] as const) {
      pipeIds.add(devices[role]);
      transportById.set(devices[role], role === 'connector' ? 'bridge' : role);
    }
  }

  const fixedTypes = new Set<string>();
  const pacTypes = new Set<string>();
  const busDocks = new Map(
    entities.flatMap(({ id, placementBehaviors }) => {
      if (
        !placementBehaviors?.some(
          ({ type }) => type === 'must-connect-to-hub-via-opposite-port-edge',
        )
      )
        return [];
      const targets = placementBehaviors.find(
        ({ type }) => type === 'rotate-to-snap-on-building',
      )?.targetDeviceIds;
      if (!targets?.length)
        throw new Error(`Depot-Gerät ohne Andockziele: ${id}.`);
      return [[id, [...targets].sort()] as const];
    }),
  );
  const busTypes = new Set([...busDocks.values()].flat());
  const busSources = new Set(settings.busSourceTypes);
  for (const id of busSources) {
    if (!busTypes.has(id))
      throw new Error(`Unbekannter Depot-Busanschluss: ${id}.`);
  }
  const definitions = new Map(entities.map((entity) => [entity.id, entity]));
  const areas = selectedBases.flatMap((base) =>
    base.areas.map((area) => ({ base, area })),
  );
  const sites = areas.map(({ base, area }) => {
    const label = settings.sites[area.id]?.name;
    if (!label) throw new Error(`Für Baufläche ${area.id} fehlt der Name.`);
    const { minX, maxX, minY, maxY } = area.bounds;
    if (minX === null || maxX === null || minY === null || maxY === null)
      throw new Error(`Baufläche ${base.id} ist unbeschränkt.`);
    const border = area.outerRing;
    const place = ({ definitionId, position, rotation }: SourcePlacement) => ({
      buildingId: definitionId,
      x: position.x - minX + border.left,
      y: position.y - minY + border.top,
      rotation,
    });
    const coreDocument: { entities: Record<string, SourcePlacement> } =
      coreEditor.ensureProtocolCoreEntity({
        document: {
          baseId: base.id,
          entities: {},
          entityOrder: [],
          slotLinks: [],
        },
        queries: { isProtocolCore: cores.isProtocolCoreDefinitionId },
        baseDefinitions: bases,
        isNewDocument: true,
      });
    const pac = Object.values(coreDocument.entities).find(
      ({ position }) =>
        position.x >= minX &&
        position.x < maxX &&
        position.y >= minY &&
        position.y < maxY,
    );
    if (pac) pacTypes.add(pac.definitionId);
    const infrastructure = (base.builtinEntities ?? [])
      .filter((entity) => {
        const definition = definitions.get(entity.definitionId);
        if (!definition)
          throw new Error(`Infrastrukturtyp fehlt: ${entity.definitionId}.`);
        const { width, height } = rotateFootprint(
          definition.footprint.width,
          definition.footprint.height,
          entity.rotation as Rotation,
        );
        const { x, y } = place(entity);
        return (
          x >= 0 &&
          y >= 0 &&
          x + width <= maxX - minX + border.left + border.right &&
          y + height <= maxY - minY + border.top + border.bottom
        );
      })
      .map((entity) => {
        fixedTypes.add(entity.definitionId);
        const bus = busTypes.has(entity.definitionId)
          ? entity.config?.warehouseBusSeed === true ||
            busSources.has(entity.definitionId)
            ? ('seed' as const)
            : ('segment' as const)
          : undefined;
        return { id: entity.id, ...place(entity), bus };
      });
    return {
      id: area.id,
      name: label,
      kind:
        pac?.definitionId === cores.PRIMARY_PROTOCOL_CORE_DEFINITION_ID
          ? 'main'
          : 'sub',
      width: maxX - minX + border.left + border.right,
      height: maxY - minY + border.top + border.bottom,
      border,
      pipeLimit:
        pipeSeconds === undefined
          ? undefined
          : (baseTags.resolveBaseMaxPipeLogistics(base.tags ?? []) ??
            undefined),
      pac: pac && place(pac),
      infrastructure,
    };
  });
  const placedInfrastructure = new Set(
    sites.flatMap(({ infrastructure }) => infrastructure.map(({ id }) => id)),
  );
  for (const { builtinEntities } of selectedBases) {
    for (const entity of builtinEntities ?? []) {
      if (!placedInfrastructure.has(entity.id))
        throw new Error(
          `Infrastruktur liegt außerhalb der Bauflächen: ${entity.id}.`,
        );
    }
  }

  function allowedSites(building: SourceBuilding) {
    return areas
      .filter(
        ({ base, area }) =>
          building.placementWhitelist === undefined ||
          building.placementWhitelist.some(
            ({ baseId, areaIds }) =>
              baseId === base.id &&
              (areaIds === undefined || areaIds.includes(area.id)),
          ),
      )
      .map(({ area }) => area.id)
      .sort();
  }
  const allowed = entities.filter(
    (building) =>
      fixedTypes.has(building.id) ||
      pacTypes.has(building.id) ||
      (building.uiGroup !== 'cheat' && allowedSites(building).length > 0),
  );
  const buildingIds = new Set(allowed.map(({ id }) => id));
  for (const id of Object.keys(settings.icons)) {
    if (!buildingIds.has(id))
      throw new Error(`Icon-Zuordnung für unbekannte Gebäude-ID: ${id}`);
  }
  const icons = new Set(iconFiles);
  function englishName(key: string) {
    const name = names[key];
    if (!name) throw new Error(`Englischer Registry-Name fehlt: ${key}`);
    return name;
  }

  const buildings = allowed.map((building) => {
    const {
      id,
      nameKey,
      footprint: { width, height },
    } = building;
    const icon = settings.icons[id] ?? id;
    const transport = transportById.get(id);
    const pipe = pipeIds.has(id);
    const behavior = (type: string) =>
      settings.includePipePorts
        ? building.placementBehaviors?.find((entry) => entry.type === type)
        : undefined;
    const busDock = busDocks.get(id);
    const placeable =
      !pacTypes.has(id) &&
      !fixedTypes.has(id) &&
      !building.tags.includes('不可摆放');
    const siteIds = placeable ? allowedSites(building) : [];
    const busRole =
      placeable && busTypes.has(id)
        ? busSources.has(id)
          ? 'seed'
          : 'segment'
        : undefined;
    const buffers = recipes.some(({ machineId }) => machineId === id)
      ? {
          input: bufferCapacity(
            building,
            'ingredientStorageGroupIds',
            settings.defaultBufferCapacity,
          ),
          output: bufferCapacity(
            building,
            'productStorageGroupIds',
            settings.defaultBufferCapacity,
          ),
        }
      : undefined;
    const ports = building.portGroups.flatMap(({ direction, ports, isPipe }) =>
      ports.flatMap((port) => {
        const convert = (kind: 'in' | 'out') => {
          const fluid = isPipe && settings.includePipePorts;
          const flags = port.acceptRule?.base.flags;
          return {
            ...convertPort(port, kind, width, height),
            medium: fluid ? ('pipe' as const) : undefined,
            fluidDomain: !fluid
              ? undefined
              : flags === itemDomains.ItemDomainFlag.Liquid
                ? ('liquid' as const)
                : flags === itemDomains.ItemDomainFlag.Gas
                  ? ('gas' as const)
                  : undefined,
          };
        };
        if (direction === 'bidirectional')
          return [convert('in'), convert('out')];
        return [convert(direction === 'input' ? 'in' : 'out')];
      }),
    );
    const storage = building.storageSlotGroups[0];
    const projectionIds = new Set(
      building.recipeChannels.flatMap(
        ({ projectionRangeIds }) => projectionRangeIds ?? [],
      ),
    );
    const formationRanges = building.ranges
      ?.filter(({ id }) => projectionIds.has(id))
      .map(({ localRect }) => localRect);
    const solidStorage =
      settings.includePipePorts &&
      !building.tags.includes('不可摆放') &&
      building.inspectors?.some(({ type }) => type === 'submit-to-warehouse') &&
      ports.length > 0 &&
      ports.every(({ medium }) => !medium) &&
      ports.some(({ kind }) => kind === 'in') &&
      ports.some(({ kind }) => kind === 'out')
        ? building.storageSlotGroups
            .flatMap(({ slots }) => slots)
            .reduce((sum, { capacity }) => sum + capacity, 0) || undefined
        : undefined;
    const fluidDepot =
      settings.includePipePorts &&
      ports.some(({ medium }) => medium === 'pipe') &&
      (building.simulationBehaviors?.some(
        ({ type, strategy }) =>
          type === 'input-routing' &&
          strategy === 'warehouse-sink-when-unlinked',
      ) ||
        (building.inspectors?.some(({ type }) => type === 'dark-pipe-link') &&
          building.inspectors.some(
            ({ type }) => type === 'warehouse-item-link',
          )));
    const fluidStorage =
      settings.includePipePorts &&
      !pipe &&
      !building.recipeChannels.length &&
      building.storageSlotGroups.length === 1 &&
      storage?.slots.length === 1 &&
      ports.length === 2 &&
      ports[0]?.fluidDomain &&
      ports[0]?.fluidDomain === ports[1]?.fluidDomain
        ? storage.slots[0]!.capacity
        : undefined;
    return {
      id,
      name: overrides.buildings[id]?.name ?? englishName(nameKey),
      nameLanguage: overrides.buildings[id]?.name ? 'de' : 'en',
      category: building.uiGroup,
      displayOrder: building.displayOrder,
      placeable,
      beltShape: beltShapeById.get(id),
      width,
      height,
      ports,
      busDock,
      busRole,
      siteIds:
        siteIds.length > 0 && siteIds.length !== sites.length
          ? siteIds
          : undefined,
      power: building.powerDemand,
      powerRange: building.ranges?.find(
        ({ interactionKind }) => interactionKind === 'power',
      )?.localRect,
      buffers,
      transport,
      transportMedium: pipe ? 'pipe' : undefined,
      allowPipeOverlap: behavior('allow-pipe-overlap') ? true : undefined,
      allowBeltOverlap: behavior('allow-belt-overlap') ? true : undefined,
      fluidStorage,
      solidStorage,
      formationRanges: formationRanges?.length ? formationRanges : undefined,
      fluidDepot: fluidDepot ? true : undefined,
      outerEdgePort:
        behavior('snap-to-outer-ring-edge') &&
        building.tags.includes('InnerRingNotAllowed')
          ? ports.find(({ kind }) => kind === 'out')?.side
          : undefined,
      sameTypeSpacing: behavior('no-near-same-entity')?.range,
      unique: pacTypes.has(id),
      removable: !pacTypes.has(id) && !fixedTypes.has(id),
      allowsBorder:
        fixedTypes.has(id) ||
        Boolean(busDock) ||
        building.tags.includes('OuterRingAllowed') ||
        (settings.includePipePorts &&
          building.ranges?.some(
            ({ interactionKind }) => interactionKind === 'power',
          ) &&
          !behavior('cannot-be-placed-outside-base')) ||
        logisticsIds.isLogisticsFamilyDefinitionId('belt', id) ||
        pipe,
      icon: { name: icon, available: icons.has(`${icon}.webp`) },
    };
  });

  const knownItems = new Set(items.map(({ id }) => id));
  const selectedRecipes = recipes.filter(
    ({ machineId, recipeType, inputs, outputs }) =>
      buildingIds.has(machineId) &&
      // Internal transport recipes use domain placeholders instead of catalogue items.
      (recipeType !== 'reserved-item' ||
        [...inputs, ...outputs].every(({ itemId }) => knownItems.has(itemId))),
  );
  const itemIds = new Set(
    selectedRecipes.flatMap(({ inputs, outputs }) =>
      [...inputs, ...outputs].map(({ itemId }) => itemId),
    ),
  );
  const ingredient = ({ itemId, amount }: SourceIngredient) => ({
    itemId,
    quantity: amount,
  });
  const seconds = logistics.BELT_TRANSPORT_DURATION_SECONDS;
  const pack = packSchema.parse({
    schemaVersion: 2,
    region: settings.region,
    categories: settings.categories.map((category, displayOrder) => ({
      ...category,
      displayOrder,
    })),
    sites,
    buildings,
    items: items
      .filter(({ id }) => itemIds.has(id))
      .map(({ id, nameKey, tags }) => ({
        id,
        name: englishName(nameKey),
        transport:
          tags.includes('liquid') || tags.includes('gas') ? 'pipe' : 'belt',
        fluidDomain: !settings.includePipePorts
          ? undefined
          : tags.includes('liquid')
            ? 'liquid'
            : tags.includes('gas')
              ? 'gas'
              : undefined,
      })),
    recipes: selectedRecipes.map(
      ({
        id,
        durationSeconds,
        machineId,
        inputs,
        outputs,
        tags,
        powerOutput,
        probability,
      }) => ({
        id,
        buildingId: machineId,
        duration: durationSeconds,
        inputs: inputs.map(ingredient),
        outputs: outputs.map(ingredient),
        tags,
        powerFuel: powerOutput !== undefined ? true : undefined,
        probability,
      }),
    ),
    logistics: {
      beltSecondsPerCell: seconds,
      beltItemsPerMinute: 60 / seconds,
      pipeSecondsPerCell: pipeSeconds,
      pipeItemsPerMinute:
        pipeSeconds === undefined ? undefined : 60 / pipeSeconds,
    },
    source: {
      ...source,
      license: 'MIT',
      notice: license.replaceAll('\r\n', '\n').trim(),
    },
  });

  const finalPack = applyOverrides(pack, overrides);
  const hash = createHash('sha256')
    .update(serializePack(finalPack))
    .digest('hex');
  const result = serializePack({ ...finalPack, dataVersion: hash });
  await writeFile(
    join(projectRoot, 'data', 'packs', `${regionId}.json`),
    result,
    'utf8',
  );
  const englishBuildingNames = Object.fromEntries(
    allowed.flatMap(({ id, nameKey }) =>
      names[nameKey] ? [[id, names[nameKey]]] : [],
    ),
  );
  await mkdir(join(projectRoot, 'data', 'names'), { recursive: true });
  await writeFile(
    join(projectRoot, 'data', 'names', `${regionId}.buildings.en.json`),
    `${JSON.stringify(englishBuildingNames, null, 2)}\n`,
    'utf8',
  );
  console.log(
    `${pack.region.name}: ${sites.length} Bauflächen, ${buildings.length} Gebäudetypen, ${pack.items.length} Items und ${pack.recipes.length} Rezepte importiert.`,
  );
}

try {
  const args = process.argv.slice(2);
  const child = args[0] === '--source-tsconfig';
  if (child) args.shift();
  const regions = args.length
    ? args
    : (await readdir(join(projectRoot, 'data', 'import')))
        .filter((file) => file.endsWith('.json'))
        .map((file) => file.slice(0, -5))
        .sort();
  if (!regions.length || regions.some((id) => !/^[a-z0-9-]+$/.test(id)))
    throw new Error('Gib eine gültige Regions-ID für den Import an.');
  if (!existsSync(sourceDirectory))
    throw new Error(
      'Der Quellcache fehlt. Führe zuerst bun run data:fetch aus.',
    );
  verifyCheckout(sourceDirectory);
  if (child) {
    for (const regionId of regions) await importData(regionId);
  } else {
    // Bun resolves the source's @/ aliases with its app tsconfig, without installing upstream packages.
    const result = spawnSync(
      process.execPath,
      [
        '--tsconfig-override',
        join(sourceDirectory, 'tsconfig.app.json'),
        fileURLToPath(import.meta.url),
        '--source-tsconfig',
        ...regions,
      ],
      {
        cwd: projectRoot,
        stdio: 'inherit',
        windowsHide: true,
      },
    );
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
  }
} catch (error) {
  console.error(
    `Datenimport abgebrochen. ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exitCode = 1;
}

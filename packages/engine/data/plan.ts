import { z } from 'zod';
import {
  findDuplicateUniqueType,
  type PlacedEntity,
} from '../domain/placement';
import { rotateSide } from '../domain/ports';
import { depotSettingsSchema, type DepotSettings } from './depotSettings';
import { pipeMarginSchema, type PlannerFixture } from './schema';
import { transfersSchema, validateTransferItems } from './transfers';

const id = z.string().min(1);
const side = z.enum(['N', 'E', 'S', 'W']);
const entitySchema = z.object({
  id,
  typeId: id,
  x: z.int(),
  y: z.int(),
  rotation: z.union([
    z.literal(0),
    z.literal(90),
    z.literal(180),
    z.literal(270),
  ]),
  lanes: z.array(z.object({ from: side, to: side })).optional(),
  config: z
    .object({
      recipeId: id.optional(),
      prefillInputsOnStart: z.boolean().optional(),
      portItems: z
        .record(z.string().regex(/^[NESW]:(0|[1-9]\d*)$/), id)
        .optional(),
      portLimits: z
        .record(
          z.string().regex(/^[NESW]:(0|[1-9]\d*)$/),
          z.number().positive(),
        )
        .optional(),
      reserve: z
        .object({ itemId: id, capacity: z.int().positive() })
        .optional(),
      formation: z.enum(['L', 'T', 'E']).optional(),
      submitToDepot: z.boolean().optional(),
      conduitOutletId: id.optional(),
    })
    .optional(),
});
const siteSchema = z
  .object({
    id,
    entities: z.array(entitySchema),
  })
  .refine(({ entities }) => distinctIds(entities), {
    path: ['entities'],
    message: 'Entitäts-IDs müssen je Baufläche eindeutig sein.',
  });
const regionSchema = z
  .object({
    id,
    sites: z.array(siteSchema),
    depot: depotSettingsSchema.optional(),
  })
  .refine(({ sites }) => distinctIds(sites), {
    path: ['sites'],
    message: 'Bauflächen-IDs müssen je Region eindeutig sein.',
  });
const planShape = {
  pipeMargin: pipeMarginSchema.optional(),
  eventTags: z.array(id).optional(),
  dataVersion: z.string().min(1),
  regions: z.array(regionSchema),
  transfers: transfersSchema,
};
const versionedPlan = z
  .object({
    ...planShape,
    schemaVersion: z.literal(2),
  })
  .refine(({ regions }) => distinctIds(regions), {
    path: ['regions'],
    message: 'Regions-IDs müssen eindeutig sein.',
  });
const versionSchema = z.object({ schemaVersion: z.int() });

export type Plan = z.infer<typeof versionedPlan>;

function distinctIds(items: readonly { id: string }[]) {
  return new Set(items.map(({ id }) => id)).size === items.length;
}

export function parsePlan(raw: unknown): Plan {
  const version = versionSchema.safeParse(raw);
  if (!version.success)
    throw new Error(
      'Ungültige Plandatei. Die Schema-Version fehlt oder ist ungültig.',
    );
  const schemaVersion = version.data.schemaVersion;
  if (schemaVersion === 1)
    throw new Error('Alte Pläne im Schema 1 werden nicht mehr unterstützt.');
  if (schemaVersion !== 2) {
    throw new Error(`Schema-Version ${schemaVersion} wird nicht unterstützt.`);
  }
  const result = versionedPlan.safeParse(raw);
  if (!result.success) {
    const issue = result.error.issues[0];
    if (issue?.code === 'custom')
      throw new Error(`Ungültige Plandatei. ${issue.message}`);
    const field = issue?.path.join('.') || 'Plan';
    throw new Error(
      `Ungültige Plandatei. Das Feld ${field} fehlt oder ist ungültig.`,
    );
  }
  return result.data;
}

function groupFixtures(
  fixture: PlannerFixture,
  additionalSites: readonly PlannerFixture[],
) {
  const groups = new Map<string, PlannerFixture[]>();
  for (const model of [fixture, ...additionalSites]) {
    const region = groups.get(model.region.id);
    if (region) region.push(model);
    else groups.set(model.region.id, [model]);
  }
  return groups;
}

export function currentDataVersion(
  fixture: PlannerFixture,
  additionalSites: readonly PlannerFixture[] = [],
) {
  const groups = groupFixtures(fixture, additionalSites);
  const versions = [...groups].map(
    ([id, [model]]) => [id, model!.dataVersion ?? 'fixture-1'] as const,
  );
  return versions.length === 1
    ? versions[0]![1]
    : JSON.stringify(versions.toSorted(([a], [b]) => a.localeCompare(b, 'en')));
}

export function withPipeMargin(
  model: PlannerFixture,
  margin = 0,
): PlannerFixture {
  if (
    (model.site.pipeMargin ?? 0) === margin ||
    model.site.factoryPlanning === false ||
    model.logistics?.pipeSecondsPerCell === undefined
  )
    return model;
  return { ...model, site: { ...model.site, pipeMargin: margin } };
}

export function createPlan(
  fixture: PlannerFixture,
  additionalSites: readonly PlannerFixture[] = [],
): Plan {
  return {
    schemaVersion: 2,
    dataVersion: currentDataVersion(fixture, additionalSites),
    regions: [...groupFixtures(fixture, additionalSites)].map(
      ([id, models]) => ({
        id,
        sites: models.map(startingSite),
      }),
    ),
    transfers: [],
  };
}

function startingSite(
  fixture: PlannerFixture,
): Plan['regions'][number]['sites'][number] {
  return { id: fixture.site.id, entities: fixture.fixedEntities.slice() };
}

export function planSite(plan: Plan, fixture: PlannerFixture) {
  const site = plan.regions
    .find(({ id }) => id === fixture.region.id)
    ?.sites.find(({ id }) => id === fixture.site.id);
  if (!site)
    throw new Error(
      `Der Plan enthält die Baufläche „${fixture.site.name}“ nicht.`,
    );
  return site;
}

export function updatePlanSite(
  plan: Plan,
  fixture: PlannerFixture,
  entities: readonly PlacedEntity[],
): Plan {
  return {
    ...plan,
    regions: plan.regions.map((region) =>
      region.id === fixture.region.id
        ? {
            ...region,
            sites: region.sites.map((site) =>
              site.id === fixture.site.id
                ? { ...site, entities: entities.slice() }
                : site,
            ),
          }
        : region,
    ),
  };
}

export function updatePlanDepot(
  plan: Plan,
  regionId: string,
  depot: DepotSettings,
): Plan {
  return {
    ...plan,
    regions: plan.regions.map((region) =>
      region.id === regionId ? { ...region, depot } : region,
    ),
  };
}

export function readPlan(
  raw: unknown,
  fixture: PlannerFixture,
  additionalSites: readonly PlannerFixture[] = [],
): Plan {
  const plan = parsePlan(raw);
  validateTransferItems(plan.transfers, [fixture, ...additionalSites]);
  const groups = groupFixtures(fixture, additionalSites);
  const regions = plan.regions.map((region) => {
    const models = groups.get(region.id);
    if (!models) return region;
    const existing = new Set(region.sites.map(({ id }) => id));
    const modelsById = new Map(models.map((model) => [model.site.id, model]));
    const sites = region.sites.map((site) => {
      const aliases = modelsById.get(site.id)?.beltAliases;
      if (!aliases) return site;
      return {
        ...site,
        entities: site.entities.map((entity) => {
          const belt =
            Object.hasOwn(aliases, entity.typeId) && aliases[entity.typeId];
          return belt
            ? {
                ...entity,
                typeId: belt.typeId,
                lanes: entity.lanes ?? [
                  {
                    from: rotateSide(belt.from, entity.rotation),
                    to: rotateSide(belt.to, entity.rotation),
                  },
                ],
              }
            : entity;
        }),
      };
    });
    sites.push(
      ...models.filter(({ site }) => !existing.has(site.id)).map(startingSite),
    );
    return { ...region, sites };
  });
  const existing = new Set(regions.map(({ id }) => id));
  for (const [id, models] of groups) {
    if (!existing.has(id))
      regions.push({ id, sites: models.map(startingSite) });
  }
  return { ...plan, regions };
}

function checkImportUniqueness(
  plan: Plan,
  fixture: PlannerFixture,
  additionalSites: readonly PlannerFixture[],
) {
  const groups = groupFixtures(fixture, additionalSites);
  for (const region of plan.regions) {
    const model = groups.get(region.id)?.[0];
    if (!model) continue;
    const definitions = new Map(
      model.buildings.map((building) => [building.id, building]),
    );
    const uniqueTypes = new Set(
      model.buildings.filter(({ unique }) => unique).map(({ id }) => id),
    );
    for (const site of region.sites) {
      const duplicate = findDuplicateUniqueType(site.entities, uniqueTypes);
      if (duplicate)
        throw new Error(
          `${definitions.get(duplicate)!.name} darf pro Baufläche nur einmal vorkommen.`,
        );
    }
  }
}

export function importPlan(
  text: string,
  fixture: PlannerFixture,
  additionalSites: readonly PlannerFixture[] = [],
): Plan {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('Die Datei enthält kein gültiges JSON.');
  }
  const plan = readPlan(raw, fixture, additionalSites);
  checkImportUniqueness(plan, fixture, additionalSites);
  return plan;
}

export function exportPlan(plan: Plan): string {
  return JSON.stringify(plan, null, 2) + '\n';
}

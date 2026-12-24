import { z } from 'zod';
import {
  findDuplicateUniqueType,
  layoutCountKinds,
  MAX_PIPE_MARGIN,
} from '../domain/placement';

const id = z.string().min(1);
const cellIndex = z.number().int().nonnegative();
const cellCount = z.number().int().positive();
export const powerRangeSchema = z.object({
  x: z.int(),
  y: z.int(),
  width: cellCount,
  height: cellCount,
});
export const categorySchema = z.object({
  id,
  label: z.string().min(1),
  countAs: z.enum(layoutCountKinds),
  color: z.enum([
    'category-logistics',
    'category-processing',
    'category-fabrication',
    'category-power',
    'category-core',
  ]),
});

export const activationSchema = z.object({
  itemId: id,
  perMinute: z.number().positive().finite(),
});

export const portSchema = z.object({
  side: z.enum(['N', 'E', 'S', 'W']),
  index: cellIndex,
  kind: z.enum(['in', 'out']),
  medium: z.literal('pipe').optional(),
  fluidDomain: z.enum(['liquid', 'gas']).optional(),
  activation: activationSchema.optional(),
});

export const bufferSchema = z.object({
  input: z.int().nonnegative(),
  output: z.int().nonnegative(),
});

export const itemSchema = z.object({
  id,
  name: id,
  transport: z.enum(['belt', 'pipe']).default('belt'),
  fluidDomain: z.enum(['liquid', 'gas']).optional(),
});

export const logisticsSchema = z.object({
  beltItemsPerMinute: z.number().positive(),
  beltSecondsPerCell: z.number().positive(),
  pipeItemsPerMinute: z.number().positive().optional(),
  pipeSecondsPerCell: z.number().positive().optional(),
});

export const transportProperties = {
  transport: z
    .enum(['belt', 'bridge', 'splitter', 'converger', 'admission'])
    .optional(),
  transportMedium: z.literal('pipe').optional(),
  allowPipeOverlap: z.literal(true).optional(),
  allowBeltOverlap: z.literal(true).optional(),
  fluidStorage: cellCount.optional(),
  solidStorage: cellCount.optional(),
  formationRanges: z.array(powerRangeSchema).nonempty().optional(),
  environmentPadding: cellIndex.optional(),
  fluidDepot: z.literal(true).optional(),
  outerEdgePort: portSchema.shape.side.optional(),
  sameTypeSpacing: cellIndex.optional(),
  configurableRecipeOutputs: z.literal(true).optional(),
  conduitEnd: z.enum(['inlet', 'outlet']).optional(),
};

const recipeItem = z.object({
  itemId: id,
  name: id,
  quantity: z.number().positive(),
});

const buildingSchema = z
  .object({
    id,
    name: z.string().min(1),
    categoryId: id,
    width: cellCount,
    height: cellCount,
    icon: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('asset'), name: id }),
      z.object({ kind: z.literal('glyph'), text: z.string().min(1) }),
    ]),
    ports: z.array(portSchema),
    allowsBorder: z.boolean().default(false),
    placeable: z.boolean().default(true),
    removable: z.boolean().default(true),
    unique: z.boolean().default(false),
    power: z.number().nonnegative().optional(),
    powerRange: powerRangeSchema.optional(),
    buffers: bufferSchema.optional(),
    depot: z.boolean().optional(),
    busDock: z.array(id).nonempty().optional(),
    busRole: z.enum(['seed', 'segment']).optional(),
    countAs: z.enum(layoutCountKinds).optional(),
    unavailable: id.optional(),
    recipes: z
      .array(
        z.object({
          id,
          duration: z.number().positive(),
          inputs: z.array(recipeItem),
          outputs: z.array(recipeItem),
          probability: z.number().positive().lt(1).optional(),
          environmentItemId: id.optional(),
          tags: z.array(id).optional(),
        }),
      )
      .optional(),
    ...transportProperties,
  })
  .refine(
    ({ ports, width, height }) =>
      ports.every(
        ({ side, index }) =>
          index < (side === 'N' || side === 'S' ? width : height),
      ),
    { path: ['ports'], message: 'Port index is outside its side' },
  )
  .refine(
    ({ transport, width, height, placeable }) =>
      !transport || (width === 1 && height === 1 && placeable),
    {
      path: ['transport'],
      message: 'Transport types must be placeable 1×1 buildings',
    },
  )
  .refine(
    ({ transport, ports }) => {
      if (transport !== 'splitter' && transport !== 'converger') return true;
      const stemKind = transport === 'splitter' ? 'in' : 'out';
      return (
        ports.length === 4 &&
        new Set(ports.map(({ side }) => side)).size === 4 &&
        ports.filter(({ kind }) => kind === stemKind).length === 1
      );
    },
    {
      path: ['ports'],
      message: 'Junctions need one port per side and exactly one stem port',
    },
  );

export const pipeMarginSchema = z.int().min(0).max(MAX_PIPE_MARGIN);

const siteSchema = z
  .object({
    id,
    name: z.string().min(1),
    width: cellCount,
    height: cellCount,
    border: cellIndex,
    factoryPlanning: z.boolean().optional(),
    pipeLimit: cellIndex.optional(),
    pipeMargin: pipeMarginSchema.optional(),
  })
  .refine(({ width, height, border }) => 2 * border < Math.min(width, height), {
    path: ['border'],
    message: 'Site needs a nonempty core',
  });

const fixedEntitySchema = z.object({
  id,
  typeId: id,
  x: cellIndex,
  y: cellIndex,
  rotation: z.union([
    z.literal(0),
    z.literal(90),
    z.literal(180),
    z.literal(270),
  ]),
});

export const fixtureSchema = z
  .object({
    region: z.object({ id, name: z.string().min(1) }),
    items: z.array(itemSchema).optional(),
    logistics: logisticsSchema.optional(),
    dataVersion: id.optional(),
    buildLimits: z
      .object({
        order: cellIndex,
        site: z.record(id, cellIndex),
        region: z.record(id, cellIndex),
      })
      .optional(),
    beltAliases: z
      .record(
        id,
        z.object({
          typeId: id,
          from: portSchema.shape.side,
          to: portSchema.shape.side,
        }),
      )
      .optional(),
    site: siteSchema,
    categories: z.array(categorySchema).nonempty(),
    buildings: z.array(buildingSchema),
    fixedEntities: z.array(fixedEntitySchema),
    infrastructure: z
      .array(
        fixedEntitySchema.extend({
          bus: z.enum(['seed', 'segment']).optional(),
        }),
      )
      .optional(),
  })
  .refine(
    ({ buildings }) => {
      const roles = buildings.flatMap(({ transport, transportMedium }) =>
        transport ? [`${transportMedium ?? 'belt'}:${transport}`] : [],
      );
      return new Set(roles).size === roles.length;
    },
    { path: ['buildings'], message: 'Transport types must be unique' },
  )
  .refine(
    ({ buildings, categories }) =>
      buildings.every((building) =>
        categories.some((category) => category.id === building.categoryId),
      ),
    { path: ['buildings'], message: 'Building category is missing' },
  )
  .refine(
    ({ buildings, fixedEntities, infrastructure }) =>
      [...fixedEntities, ...(infrastructure ?? [])].every((entity) =>
        buildings.some(
          (building) => building.id === entity.typeId && !building.placeable,
        ),
      ),
    {
      path: ['fixedEntities'],
      message: 'Fixed entity needs a non-placeable building type',
    },
  )
  .refine(
    ({ buildings, fixedEntities }) =>
      !findDuplicateUniqueType(
        fixedEntities,
        new Set(buildings.filter(({ unique }) => unique).map(({ id }) => id)),
      ),
    {
      path: ['fixedEntities'],
      message: 'Unique building types may appear only once per site',
    },
  );

export type PlannerFixture = z.infer<typeof fixtureSchema>;
export type BuildingDefinition = z.infer<typeof buildingSchema>;
export type BuildingCategory = z.infer<typeof categorySchema>;

export function paletteCategories(model: PlannerFixture) {
  const visible = new Set(
    model.buildings
      .filter(({ placeable }) => placeable)
      .map(({ categoryId }) => categoryId),
  );
  return model.categories.filter(({ id }) => visible.has(id));
}

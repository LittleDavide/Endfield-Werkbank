import { z } from 'zod';
import { rotateFootprint } from '../domain/geometry';
import {
  bufferSchema,
  categorySchema,
  itemSchema,
  logisticsSchema,
  transportProperties,
  portSchema,
  powerRangeSchema,
} from './schema';

const id = z.string().min(1);
const size = z.int().positive();
const cell = z.int().nonnegative();
const rotation = z.union([
  z.literal(0),
  z.literal(90),
  z.literal(180),
  z.literal(270),
]);
const placement = z.object({ buildingId: id, x: cell, y: cell, rotation });
const siteSchema = z
  .object({
    id,
    name: id,
    factoryPlanning: z.boolean().optional(),
    kind: z.enum(['main', 'sub']),
    width: size,
    height: size,
    border: z.object({ top: cell, right: cell, bottom: cell, left: cell }),
    pipeLimit: cell.optional(),
    pac: placement.optional(),
    infrastructure: z
      .array(
        placement.extend({ id, bus: z.enum(['seed', 'segment']).optional() }),
      )
      .default([]),
  })
  .refine(
    ({ width, height, border }) =>
      border.left + border.right < width && border.top + border.bottom < height,
    {
      path: ['border'],
      message: 'Site needs a nonempty core',
    },
  );

const buildingSchema = z
  .object({
    id,
    name: id,
    nameLanguage: z.enum(['de', 'en']),
    category: id,
    displayOrder: z.number().default(0),
    placeable: z.boolean().default(true),
    unavailable: id.optional(),
    beltShape: z.enum(['straight', 'turn-cw', 'turn-ccw']).optional(),
    width: size,
    height: size,
    ports: z.array(portSchema),
    busDock: z.array(id).nonempty().optional(),
    busRole: z.enum(['seed', 'segment']).optional(),
    siteIds: z.array(id).nonempty().optional(),
    power: z.number().nonnegative(),
    powerRange: powerRangeSchema.optional(),
    buffers: bufferSchema.optional(),
    ...transportProperties,
    removable: z.boolean().default(true),
    unique: z.boolean().default(false),
    allowsBorder: z.boolean().default(false),
    icon: z.object({
      name: z.string().regex(/^[a-zA-Z0-9_-]+$/),
      available: z.boolean(),
    }),
  })
  .refine(
    ({ ports, width, height }) =>
      ports.every(
        ({ side, index }) =>
          index < (side === 'N' || side === 'S' ? width : height),
      ),
    {
      path: ['ports'],
      message: 'Port index is outside its side',
    },
  );

const ingredient = z.object({ itemId: id, quantity: z.number().positive() });
const recipeSchema = z.object({
  id,
  buildingId: id,
  duration: z.number().positive(),
  inputs: z.array(ingredient),
  outputs: z.array(ingredient),
  tags: z.array(id).default([]),
  probability: z.number().positive().lt(1).optional(),
  powerFuel: z.literal(true).optional(),
  environmentItemId: id.optional(),
});

export const packSchema = z
  .object({
    schemaVersion: z.literal(2),
    dataVersion: id.optional(),
    region: z.object({ id, name: id }),
    categories: z
      .array(categorySchema.extend({ displayOrder: z.number() }))
      .default([]),
    sites: z.array(siteSchema),
    buildings: z.array(buildingSchema),
    items: z.array(itemSchema),
    recipes: z.array(recipeSchema),
    logistics: logisticsSchema,
    source: z.object({
      repository: z.url(),
      branch: id,
      commit: z.string().regex(/^[a-f0-9]{40}$/),
      retrievedOn: z.iso.date(),
      license: z.literal('MIT'),
      notice: id,
    }),
  })
  .superRefine((pack, ctx) => {
    for (const key of [
      'sites',
      'categories',
      'buildings',
      'items',
      'recipes',
    ] as const) {
      if (
        new Set(pack[key].map((entry) => entry.id)).size !== pack[key].length
      ) {
        ctx.addIssue({ code: 'custom', path: [key], message: 'Duplicate ID' });
      }
    }

    const buildings = new Map(
      pack.buildings.map((building) => [building.id, building]),
    );
    const items = new Map(pack.items.map((item) => [item.id, item]));
    const gases = new Set(
      pack.items
        .filter((item) => item.fluidDomain === 'gas')
        .map((item) => item.id),
    );
    for (const [index, recipe] of pack.recipes.entries()) {
      if (
        !buildings.has(recipe.buildingId) ||
        (recipe.environmentItemId && !gases.has(recipe.environmentItemId)) ||
        [...recipe.inputs, ...recipe.outputs].some(
          ({ itemId }) => !items.has(itemId),
        )
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['recipes', index],
          message: 'Recipe references an unknown building or item',
        });
      }
    }
    for (const [index, site] of pack.sites.entries()) {
      const pac = site.pac && buildings.get(site.pac.buildingId);
      if (
        (site.pac || site.kind === 'main') &&
        (!pac?.unique || pac.removable)
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['sites', index, 'pac'],
          message: 'Site needs a unique, non-removable PAC',
        });
      }
      for (const entry of site.pac
        ? [site.pac, ...site.infrastructure]
        : site.infrastructure) {
        const building = buildings.get(entry.buildingId);
        const footprint =
          building &&
          rotateFootprint(building.width, building.height, entry.rotation);
        if (
          !footprint ||
          entry.x + footprint.width > site.width ||
          entry.y + footprint.height > site.height
        ) {
          ctx.addIssue({
            code: 'custom',
            path: ['sites', index],
            message: `Invalid placement of ${entry.buildingId}`,
          });
        }
      }
    }
    for (const [index, building] of pack.buildings.entries()) {
      const activators = building.ports.filter(({ activation }) => activation);
      if (
        activators.length > 1 ||
        activators.some(({ activation, kind, medium, fluidDomain }) => {
          const item = items.get(activation!.itemId);
          return (
            kind !== 'in' ||
            medium !== 'pipe' ||
            item?.transport !== 'pipe' ||
            (fluidDomain && item.fluidDomain !== fluidDomain)
          );
        })
      )
        ctx.addIssue({
          code: 'custom',
          path: ['buildings', index, 'ports'],
          message: 'Activation needs one fluid inlet and a matching fluid item',
        });
      if (
        building.siteIds?.some(
          (id) => !pack.sites.some((site) => site.id === id),
        )
      )
        ctx.addIssue({
          code: 'custom',
          path: ['buildings', index, 'siteIds'],
          message: 'Unknown allowed site',
        });
      if (
        building.busDock &&
        (building.ports.length === 0 ||
          building.ports.some(({ side }) => side !== building.ports[0]!.side) ||
          building.busDock.some((id) => !buildings.has(id)))
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['buildings', index, 'busDock'],
          message: 'Depot dock needs one port edge and known targets',
        });
      }
    }
  });

const overrideSchema = z
  .strictObject({
    name: id.optional(),
    unavailable: id.optional(),
    environmentPadding: cell.optional(),
    configurableRecipeOutputs: z.literal(true).optional(),
    conduitEnd: transportProperties.conduitEnd,
    activationPort: z
      .string()
      .regex(/^[NESW]:[0-9]+$/)
      .optional(),
    icon: z
      .string()
      .regex(/^[a-zA-Z0-9_-]+$/)
      .optional(),
  })
  .refine(
    ({
      name,
      unavailable,
      icon,
      activationPort,
      environmentPadding,
      configurableRecipeOutputs,
      conduitEnd,
    }) =>
      name ||
      unavailable ||
      icon ||
      activationPort ||
      environmentPadding !== undefined ||
      configurableRecipeOutputs ||
      conduitEnd,
  );
export const packOverridesSchema = z.strictObject({
  buildings: z.record(id, overrideSchema),
  additionalItems: z.array(itemSchema.strict()).default([]),
  additionalRecipes: z
    .array(
      recipeSchema.strict().extend({
        inputs: z.array(ingredient.strict()),
        outputs: z.array(ingredient.strict()),
      }),
    )
    .default([]),
  recipeEnvironments: z.record(id, id).default({}),
  categories: z.record(id, z.strictObject({ label: id })).default({}),
  sites: z
    .record(
      id,
      z.strictObject({ name: id, factoryPlanning: z.boolean().optional() }),
    )
    .default({}),
});

export type DataPack = z.infer<typeof packSchema>;

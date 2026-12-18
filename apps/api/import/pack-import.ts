import { portKey, type Port } from '../../../packages/engine/domain/ports';
import {
  packOverridesSchema,
  packSchema,
  type DataPack,
} from '../../../packages/engine/data/pack';

export type SourcePort = {
  edge: 'NORTH' | 'EAST' | 'SOUTH' | 'WEST';
  localCellX: number;
  localCellY: number;
  acceptRule?: { base: { kind: string; flags?: number } };
};

const sides = { NORTH: 'N', EAST: 'E', SOUTH: 'S', WEST: 'W' } as const;

export function convertPort(
  port: SourcePort,
  kind: Port['kind'],
  width: number,
  height: number,
): Port {
  const { edge, localCellX: x, localCellY: y } = port;
  const side = sides[edge];
  const face = {
    N: y === 0,
    E: x === width - 1,
    S: y === height - 1,
    W: x === 0,
  };
  if (
    !side ||
    !face[side] ||
    !Number.isInteger(x) ||
    !Number.isInteger(y) ||
    x < 0 ||
    x >= width ||
    y < 0 ||
    y >= height
  ) {
    throw new Error(
      `Ungültiger Quellport ${edge} (${x}, ${y}) auf ${width}×${height}.`,
    );
  }
  const indices = { N: x, E: y, S: width - 1 - x, W: height - 1 - y };
  return { side, index: indices[side], kind };
}

export function applyOverrides(base: DataPack, raw: unknown): DataPack {
  const parsed = packOverridesSchema.parse(raw);
  // Stop on a collision when a newer import supplies a previously missing row.
  const pack =
    parsed.additionalItems.length || parsed.additionalRecipes.length
      ? packSchema.parse({
          ...base,
          items: [...base.items, ...parsed.additionalItems],
          recipes: [...base.recipes, ...parsed.additionalRecipes],
        })
      : base;
  const overrides = new Map(Object.entries(parsed.buildings));
  const knownIds = new Set(pack.buildings.map(({ id }) => id));
  for (const id of overrides.keys()) {
    if (!knownIds.has(id))
      throw new Error(`Override für unbekannte Gebäude-ID: ${id}`);
  }

  for (const id of Object.keys(parsed.categories)) {
    if (!pack.categories.some((category) => category.id === id))
      throw new Error(`Override für unbekannte Kategorie-ID: ${id}`);
  }

  for (const id of Object.keys(parsed.sites)) {
    if (!pack.sites.some((site) => site.id === id))
      throw new Error(`Override für unbekannte Bauflächen-ID: ${id}`);
  }

  for (const [recipeId, itemId] of Object.entries(parsed.recipeEnvironments)) {
    if (
      !pack.recipes.some(({ id }) => id === recipeId) ||
      !pack.items.some(
        (item) => item.id === itemId && item.fluidDomain === 'gas',
      )
    )
      throw new Error(`Ungültige Gasumgebung: ${recipeId} ${itemId}`);
  }

  return {
    ...pack,
    recipes: pack.recipes.map((recipe) =>
      parsed.recipeEnvironments[recipe.id]
        ? { ...recipe, environmentItemId: parsed.recipeEnvironments[recipe.id] }
        : recipe,
    ),
    categories: pack.categories.map((category) => ({
      ...category,
      ...parsed.categories[category.id],
    })),
    sites: pack.sites.map((site) => ({
      ...site,
      ...parsed.sites[site.id],
    })),
    buildings: pack.buildings.map((building) => {
      const override = overrides.get(building.id);
      const activationPort = override?.activationPort;
      let activation: Port['activation'];
      if (activationPort) {
        const port = building.ports.find(
          (port) =>
            portKey(port) === activationPort &&
            port.kind === 'in' &&
            port.medium === 'pipe',
        );
        const channels = pack.recipes.filter(
          ({ buildingId, tags }) =>
            buildingId === building.id &&
            tags.includes('ConsumptionChannelRecipe'),
        );
        const [channel] = channels;
        if (
          !port ||
          channels.length !== 1 ||
          channel?.inputs.length !== 1 ||
          channel.outputs.length
        )
          throw new Error(
            `Ungültiger Aktivierungsanschluss oder Verbrauchskanal: ${building.id} ${activationPort}`,
          );
        const { itemId, quantity } = channel.inputs[0]!;
        activation = { itemId, perMinute: (quantity * 60) / channel.duration };
      }
      return override
        ? {
            ...building,
            icon: override.icon
              ? { name: override.icon, available: true }
              : building.icon,
            name: override.name ?? building.name,
            nameLanguage: override.name ? 'de' : building.nameLanguage,
            unavailable: override.unavailable ?? building.unavailable,
            ...(override.conduitEnd ? { conduitEnd: override.conduitEnd } : {}),
            ...(override.configurableRecipeOutputs
              ? {
                  configurableRecipeOutputs: override.configurableRecipeOutputs,
                }
              : {}),
            ...(override.environmentPadding !== undefined
              ? { environmentPadding: override.environmentPadding }
              : {}),
            ports: activation
              ? building.ports.map((port) =>
                  portKey(port) === activationPort
                    ? { ...port, activation }
                    : port,
                )
              : building.ports,
          }
        : building;
    }),
  };
}

function compareText(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function byId(a: { id: string }, b: { id: string }) {
  return compareText(a.id, b.id);
}

function byItem(
  a: { itemId: string; quantity: number },
  b: { itemId: string; quantity: number },
) {
  return compareText(a.itemId, b.itemId) || a.quantity - b.quantity;
}

export function serializePack(raw: unknown) {
  const pack = packSchema.parse(raw);
  const sideOrder = ['N', 'E', 'S', 'W'];
  pack.categories.sort((a, b) => a.displayOrder - b.displayOrder || byId(a, b));
  pack.sites
    .sort(byId)
    .forEach(({ infrastructure }) => infrastructure.sort(byId));
  pack.buildings
    .sort(byId)
    .forEach(({ ports }) =>
      ports.sort(
        (a, b) =>
          sideOrder.indexOf(a.side) - sideOrder.indexOf(b.side) ||
          a.index - b.index ||
          compareText(a.kind, b.kind),
      ),
    );
  pack.items.sort(byId);
  pack.recipes.sort(byId).forEach(({ inputs, outputs, tags }) => {
    inputs.sort(byItem);
    outputs.sort(byItem);
    tags.sort(compareText);
  });
  return `${JSON.stringify(pack, null, 2)}\n`;
}

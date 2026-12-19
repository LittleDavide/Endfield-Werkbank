import { packSchema } from '../../packages/engine/data/pack';
import { serializePack } from './import/pack-import';
import { sha256, sourcePacks } from './sources';
import selection from './selection.json';

// Reconstruct the shipped #53 pilot only for upgrade and rollback tests.
export function samplePacks() {
  return sourcePacks().map((pack) => {
    const source = { ...pack, dataVersion: undefined };
    const region = source.region.id as keyof typeof selection;
    const ids = selection[region];
    const recipes = source.recipes.filter(({ id }) => ids.includes(id));
    if (recipes.length !== ids.length)
      throw new Error(`Invalid recipe selection: ${region}`);
    const types = new Set(recipes.map((r) => r.buildingId));
    const items = new Set<string>();
    for (const recipe of recipes) {
      for (const line of [...recipe.inputs, ...recipe.outputs])
        items.add(line.itemId);
      if (recipe.environmentItemId) items.add(recipe.environmentItemId);
    }
    const sample = {
      ...source,
      items: source.items.filter((item) => items.has(item.id)),
      buildings: source.buildings.filter(
        (b) => types.has(b.id) || b.transport || !b.placeable,
      ),
      recipes,
    };
    return packSchema.parse({
      ...sample,
      dataVersion: sha256(serializePack(sample)),
    });
  });
}

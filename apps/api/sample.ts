import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { packSchema } from '../../packages/engine/data/pack';
import { serializePack } from './import/pack-import';
import selection from './selection.json';

export function sha256(text: string) {
  return createHash('sha256').update(text).digest('hex');
}

// Use the pinned importer's outputs, including reviewed local overrides.
// The pilot has its own hashes and never replaces the planner's full packs.
export function samplePacks() {
  return Object.entries(selection).map(([region, ids]) => {
    const text = readFileSync(
      new URL(`../../data/packs/${region}.json`, import.meta.url),
      'utf8',
    );
    const pack = packSchema.parse(JSON.parse(text));
    const { dataVersion, ...source } = pack;
    if (
      source.region.id !== region ||
      sha256(serializePack(source)) !== dataVersion ||
      serializePack(pack) !== text
    )
      throw new Error(`Unexpected source pack: ${region}`);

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

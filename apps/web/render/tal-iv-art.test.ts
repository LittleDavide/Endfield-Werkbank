import { describe, expect, it } from 'vitest';
import talIv from '../../../data/packs/tal-iv.json';
import { iconUrl, itemIconUrl } from './icons';

describe('Tal IV art', () => {
  it('uses the shared overhead art for the Protocol Stash', () => {
    const stash = talIv.buildings.find(({ id }) => id === 'storager_1');
    expect(stash?.icon).toEqual({
      name: 'wuling-storager_1',
      available: true,
    });
    expect(iconUrl(stash!.icon.name)).toContain('wuling-storager_1.webp');
  });

  it('resolves product art for every non-event craft in the Tal IV production palette', () => {
    const craftBuildings = new Set(
      talIv.buildings
        .filter(
          (b) =>
            b.placeable &&
            !('unavailable' in b && b.unavailable) &&
            ['basicProduction', 'advancedManufacturing'].includes(b.category),
        )
        .map(({ id }) => id),
    );
    const products = new Set(
      talIv.recipes
        .filter(
          (r) =>
            craftBuildings.has(r.buildingId) &&
            !r.tags.some((tag) => tag.startsWith('activity:')),
        )
        .flatMap((r) => r.outputs.map(({ itemId }) => itemId)),
    );
    expect(products.size).toBeGreaterThan(100);
    expect([...products].filter((id) => !itemIconUrl(id))).toEqual([]);
  });
});

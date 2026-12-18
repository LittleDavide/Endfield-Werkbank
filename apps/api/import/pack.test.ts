import { describe, expect, it } from 'vitest';
import { applyOverrides, convertPort, serializePack } from './pack-import';
import { packSchema } from '../../../packages/engine/data/pack';

const region = { id: 'test-region', name: 'Testregion' };
const building = {
  id: 'machine',
  name: 'Machine',
  nameLanguage: 'en',
  category: 'processing',
  width: 6,
  height: 4,
  ports: [],
  power: 10,
  removable: true,
  unique: false,
  allowsBorder: false,
  icon: { name: 'machine', available: false },
};
const input = {
  schemaVersion: 2,
  region,
  sites: [],
  buildings: [building],
  items: [
    { id: 'z', name: 'Z' },
    { id: 'a', name: 'A' },
  ],
  recipes: [],
  logistics: { beltItemsPerMinute: 30, beltSecondsPerCell: 2 },
  source: {
    repository: 'https://example.org/source',
    branch: 'v3',
    commit: 'a'.repeat(40),
    retrievedOn: '2026-11-28',
    license: 'MIT',
    notice: 'MIT per upstream README',
  },
};

describe('port conversion', () => {
  it.each([
    ['NORTH', 1, 0, 'N', 1],
    ['EAST', 5, 1, 'E', 1],
    ['SOUTH', 1, 3, 'S', 4],
    ['WEST', 0, 1, 'W', 2],
  ] as const)(
    'converts %s to clockwise indices on a 6×4 footprint',
    (edge, localCellX, localCellY, side, index) => {
      expect(convertPort({ edge, localCellX, localCellY }, 'in', 6, 4)).toEqual(
        { side, index, kind: 'in' },
      );
    },
  );

  it('rejects offsets outside the relevant face', () => {
    expect(() =>
      convertPort({ edge: 'WEST', localCellX: 0, localCellY: 4 }, 'out', 6, 4),
    ).toThrow();
    expect(() =>
      convertPort({ edge: 'WEST', localCellX: 2, localCellY: 1 }, 'out', 6, 4),
    ).toThrow();
  });
});

describe('data packs', () => {
  it('rejects invalid versions, port bounds and references', () => {
    expect(packSchema.safeParse(input).success).toBe(true);
    expect(packSchema.safeParse({ ...input, schemaVersion: 1 }).success).toBe(
      false,
    );
    expect(
      packSchema.safeParse({
        ...input,
        buildings: [
          { ...building, ports: [{ side: 'W', index: 4, kind: 'in' }] },
        ],
      }).success,
    ).toBe(false);
    expect(
      packSchema.safeParse({
        ...input,
        recipes: [
          {
            id: 'x',
            buildingId: 'missing',
            duration: 1,
            inputs: [],
            outputs: [{ itemId: 'a', quantity: 1 }],
          },
        ],
      }).success,
    ).toBe(false);
  });

  it('applies validated names and rejects unknown IDs and unknown override fields', () => {
    const pack = packSchema.parse(input);
    expect(
      applyOverrides(pack, { buildings: { machine: { name: 'Maschine' } } })
        .buildings[0],
    ).toMatchObject({ name: 'Maschine', nameLanguage: 'de' });
    expect(pack.buildings[0]?.name).toBe('Machine');
    expect(() =>
      applyOverrides(pack, { buildings: { missing: { name: 'Maschine' } } }),
    ).toThrow(/missing/);
    expect(() =>
      applyOverrides(pack, { buildings: { machine: { width: 4 } } }),
    ).toThrow();
  });

  it('validates additions against the combined catalog and never shadows upstream data', () => {
    const base = packSchema.parse(input);
    const recipe = {
      id: 'added',
      buildingId: 'machine',
      inputs: [{ itemId: 'a', quantity: 1 }],
      outputs: [{ itemId: 'product', quantity: 1 }],
      duration: 2,
    };
    const additions = {
      buildings: {},
      additionalItems: [{ id: 'product', name: 'Product' }],
      additionalRecipes: [recipe],
    };
    const updated = applyOverrides(base, additions);
    expect(updated.recipes).toMatchObject([recipe]);
    expect(base.recipes).toHaveLength(0);
    expect(() =>
      applyOverrides(base, { ...additions, additionalItems: [] }),
    ).toThrow(/unknown building or item/);
    expect(() => applyOverrides(updated, additions)).toThrow(/Duplicate ID/);
    expect(() =>
      applyOverrides(updated, { ...additions, additionalItems: [] }),
    ).toThrow(/Duplicate ID/);
  });

  it('serializes byte-identically across imports and registry ordering', () => {
    const first = serializePack(input);
    const second = serializePack({
      ...input,
      items: [...input.items].reverse(),
    });
    expect(first).toBe(second);
    expect(
      JSON.parse(first).items.map((item: { id: string }) => item.id),
    ).toEqual(['a', 'z']);
  });

  it('validates availability reasons and translated category IDs', () => {
    const pack = packSchema.parse({
      ...input,
      categories: [
        {
          id: 'processing',
          label: 'Production',
          color: 'category-processing',
          countAs: 'building',
          displayOrder: 3,
        },
      ],
    });
    const translated = applyOverrides(pack, {
      buildings: { machine: { unavailable: 'Wuling' } },
      categories: { processing: { label: 'Verarbeitung' } },
    });
    expect(translated.buildings[0]).toMatchObject({
      name: 'Machine',
      nameLanguage: 'en',
      unavailable: 'Wuling',
    });
    expect(translated.categories[0]).toMatchObject({
      label: 'Verarbeitung',
      displayOrder: 3,
    });
    expect(() =>
      applyOverrides(pack, { buildings: { machine: { unavailable: true } } }),
    ).toThrow();
    expect(() =>
      applyOverrides(pack, {
        buildings: {},
        categories: { missing: { label: 'Fehlt' } },
      }),
    ).toThrow(/missing/);
  });
});

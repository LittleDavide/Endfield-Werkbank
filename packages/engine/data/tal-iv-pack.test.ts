import { describe, expect, it } from 'vitest';
import json from '../../../data/packs/tal-iv.json';
import { packSchema } from './pack';
import { fromPackSites } from './fromPack';

describe('generated Tal IV pack', () => {
  const pack = () => packSchema.parse(json);
  const building = (id: string) =>
    pack().buildings.find((entry) => entry.id === id)!;

  it('fills omitted Protocol Stash capacity without changing the released pack', () => {
    const raw = pack();
    const stash = raw.buildings.find(({ id }) => id === 'storager_1')!;
    expect(stash.solidStorage).toBeUndefined();
    const capacities = (source: unknown) =>
      fromPackSites(source).map(
        ({ buildings }) =>
          buildings.find(({ id }) => id === 'storager_1')?.solidStorage,
      );
    expect(capacities(raw)).toEqual([300, 300, 300, 300]);
    expect(stash.solidStorage).toBeUndefined();
    const explicit = {
      ...raw,
      buildings: raw.buildings.map((entry) =>
        entry.id === stash.id ? { ...entry, solidStorage: 450 } : entry,
      ),
    };
    expect(capacities(explicit)).toEqual([450, 450, 450, 450]);
  });

  it.each(['furnance_1', 'grinder_1'])(
    'has three north inputs and three south outputs on a 3×3 %s',
    (id) => {
      const machine = building(id);
      expect(machine).toMatchObject({ width: 3, height: 3 });
      expect(machine.ports).toEqual([
        ...[0, 1, 2].map((index) => ({ side: 'N', index, kind: 'in' })),
        ...[0, 1, 2].map((index) => ({ side: 'S', index, kind: 'out' })),
      ]);
    },
  );

  it('preserves the exact main PAC footprint, roles and port positions', () => {
    const pac = building('sp_hub_1');
    expect(pac).toMatchObject({
      width: 9,
      height: 9,
      unique: true,
      removable: false,
    });
    expect(pac.ports).toEqual([
      ...[1, 2, 3, 4, 5, 6, 7].map((index) => ({
        side: 'N',
        index,
        kind: 'in',
      })),
      ...[1, 4, 7].map((index) => ({ side: 'E', index, kind: 'out' })),
      ...[1, 2, 3, 4, 5, 6, 7].map((index) => ({
        side: 'S',
        index,
        kind: 'in',
      })),
      ...[1, 4, 7].map((index) => ({ side: 'W', index, kind: 'out' })),
    ]);
  });

  it('preserves the gearing unit and pylon footprints and the belt throughput', () => {
    expect(building('winder_1')).toMatchObject({ width: 6, height: 4 });
    expect(building('power_diffuser_1')).toMatchObject({ width: 2, height: 2 });
    expect(pack().logistics).toMatchObject({ beltItemsPerMinute: 30 });
  });

  it('imports exactly the four Tal IV sites with their separate border and core placement', () => {
    const { region, sites } = pack();
    expect(region).toEqual({ id: 'tal-iv', name: 'Tal IV' });
    expect(sites).toHaveLength(4);
    expect(sites.filter((site) => site.kind === 'main')).toEqual([
      expect.objectContaining({
        width: 80,
        height: 80,
        border: { top: 5, right: 5, bottom: 5, left: 5 },
        pac: { buildingId: 'sp_hub_1', x: 5, y: 5, rotation: 0 },
      }),
    ]);
    for (const site of sites.filter((entry) => entry.kind === 'sub')) {
      expect(site).toMatchObject({
        width: 50,
        height: 50,
        border: { top: 5, right: 5, bottom: 5, left: 5 },
        pac: { buildingId: 'sp_sub_hub_1', x: 5, y: 5, rotation: 0 },
      });
    }
  });
});

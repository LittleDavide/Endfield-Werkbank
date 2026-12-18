import { describe, expect, it } from 'vitest';
import talIv from '../../../../data/packs/tal-iv.json';
import wuling from '../../../../data/packs/wuling.json';
import { buildingName } from './buildingName';

describe('building names', () => {
  it('gives every placeable type a distinct name per language and region', () => {
    for (const pack of [talIv, wuling]) {
      for (const language of ['de', 'en'] as const) {
        const labels = pack.buildings
          .filter(({ placeable }) => placeable)
          .map((b) => buildingName(b, language));
        expect(new Set(labels).size).toBe(labels.length);
      }
    }
  });

  it('displays sourced German facility names by stable ID', () => {
    for (const pack of [talIv, wuling]) {
      expect(
        ['furnance_1', 'grinder_1'].map((id) =>
          buildingName(
            pack.buildings.find((b) => b.id === id)!,
            'de',
          ),
        ),
      ).toEqual(['Veredelungseinheit', 'Zerkleinerungseinheit']);
    }
  });

  it('retains distinct modes when they share a game name', () => {
    const modes = ['liquid_purifier_1', 'liquid_purifier_1_gas'].map((id) =>
      wuling.buildings.find((building) => building.id === id)!,
    );
    expect(modes.map((b) => buildingName(b, 'en'))).toEqual([
      'Purification Unit (Liquid)',
      'Purification Unit (Gas)',
    ]);
    expect(modes.map((b) => buildingName(b, 'de'))).toEqual([
      'Kläreinheit (Flüssigkeit)',
      'Kläreinheit (Gas)',
    ]);
  });

  it('retains the existing label when no sourced name is available', () => {
    expect(buildingName({ id: 'unmapped', name: 'Example' }, 'en')).toBe(
      'Example',
    );
  });
});

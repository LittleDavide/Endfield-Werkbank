import { describe, expect, it } from 'vitest';
import { itemName } from './itemName';

describe('item display names', () => {
  it.each([
    ['item_bottled_food_1', 'Dosen-Zitromen [C]', 'Canned Citrome [C]'],
    ['item_bottled_food_3', 'Dosen-Zitromen [A]', 'Canned Citrome [A]'],
    ['item_proc_battery_4', 'Wuling-LC-Batterie', 'LC Wuling Battery'],
    ['item_proc_bomb_1', 'Industriesprengstoff', 'Industrial Explosive'],
    ['item_equip_script_3', 'Cryston-Komponente', 'Cryston Component'],
    ['item_iron_nugget', 'Ferrium', 'Ferrium'],
    ['item_iron_ore', 'Ferrium-Erz', 'Ferrium Ore'],
    ['item_iron_powder', 'Ferrium-Pulver', 'Ferrium Powder'],
  ])('uses the sourced names for %s', (id, de, en) => {
    expect(itemName(id, 'fallback', 'de')).toBe(de);
    expect(itemName(id, 'fallback', 'en')).toBe(en);
  });

  it('leaves an unverified name untouched', () => {
    for (const language of ['de', 'en'] as const) {
      expect(
        itemName(
          'item_iron_bottle_filled_water',
          'Ferrium Bottle (Clean Water)',
          language,
        ),
      ).toBe('Ferrium Bottle (Clean Water)');
      expect(itemName('unknown', 'Original', language)).toBe('Original');
    }
  });
});

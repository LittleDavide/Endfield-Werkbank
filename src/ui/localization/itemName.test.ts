import { describe, expect, it } from 'vitest';
import { itemName } from './itemName';

describe('item display names', () => {
  it.each([
    ['item_iron_nugget', 'Ferrium', 'Ferrium'],
    ['item_iron_ore', 'Ferrium-Erz', 'Ferrium Ore'],
    ['item_iron_powder', 'Ferrium-Pulver', 'Ferrium Powder'],
  ])('uses the sourced names for %s', (id, de, en) => {
    expect(itemName(id, 'fallback', 'de')).toBe(de);
    expect(itemName(id, 'fallback', 'en')).toBe(en);
  });

  it('leaves an unverified name untouched', () => {
    expect(itemName('unknown', 'Original', 'de')).toBe('Original');
    expect(itemName('unknown', 'Original', 'en')).toBe('Original');
  });
});

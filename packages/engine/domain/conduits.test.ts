import { describe, expect, it } from 'vitest';
import type { BuildingDefinition } from '../data/schema';
import type { PlacedEntity } from './placement';
import { selectedConduitPartner } from './conduits';

const definitions = new Map<string, Pick<BuildingDefinition, 'conduitEnd'>>([
  ['inlet', { conduitEnd: 'inlet' }],
  ['outlet', { conduitEnd: 'outlet' }],
]);
const outlet: PlacedEntity = {
  id: 'out',
  typeId: 'outlet',
  x: 10,
  y: 6,
  rotation: 90,
};
const inlet: PlacedEntity = {
  id: 'in',
  typeId: 'inlet',
  x: 2,
  y: 6,
  rotation: 0,
  config: { conduitOutletId: outlet.id },
};
const unlinked: PlacedEntity = { ...outlet, id: 'unlinked', x: 20 };
const entities = [inlet, outlet, unlinked];
const valid = new Map<string, unknown>();

describe('selected conduit partner', () => {
  it('returns the valid counterpart from either end of the link', () => {
    expect(
      selectedConduitPartner(entities, definitions, [inlet.id], valid),
    ).toBe(outlet);
    expect(
      selectedConduitPartner(entities, definitions, [outlet.id], valid),
    ).toBe(inlet);
  });

  it('has no marker for no selection, multi-selection or a standalone outlet', () => {
    for (const ids of [[], [inlet.id, outlet.id], [unlinked.id]]) {
      expect(
        selectedConduitPartner(entities, definitions, ids, valid),
      ).toBeUndefined();
    }
  });

  it('omits broken, invalid and ambiguous connections', () => {
    const invalid = new Map([[outlet.id, true]]);
    expect(
      selectedConduitPartner(entities, definitions, [inlet.id], invalid),
    ).toBeUndefined();
    expect(
      selectedConduitPartner([inlet], definitions, [inlet.id], valid),
    ).toBeUndefined();
    const ambiguous = [...entities, { ...inlet, id: 'duplicate', x: 5 }];
    expect(
      selectedConduitPartner(ambiguous, definitions, [outlet.id], valid),
    ).toBeUndefined();
  });
});

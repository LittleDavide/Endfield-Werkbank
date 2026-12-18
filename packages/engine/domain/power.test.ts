import { expect, it } from 'vitest';
import pack from '../../../data/packs/tal-iv.json';
import { fromPack } from '../data/fromPack';
import type { Rotation } from './geometry';
import type { PlacedEntity } from './placement';
import { powerArea, resolvePowerCoverage } from './power';

const model = fromPack(pack);
const definitions = new Map(
  model.buildings.map((building) => [building.id, building]),
);
function at(
  id: string,
  typeId: string,
  x: number,
  y: number,
  rotation: Rotation = 0,
): PlacedEntity {
  return { id, typeId, x, y, rotation };
}
const mast = at('mast', 'power_diffuser_1', 10, 10);

it('includes one cell at the inside edge of the imported 12×12 range and excludes touching rectangles', () => {
  expect(powerArea(mast, definitions.get(mast.typeId)!)).toEqual({
    x: 5,
    y: 5,
    width: 12,
    height: 12,
  });
  expect(
    powerArea({ ...mast, rotation: 90 }, definitions.get(mast.typeId)!),
  ).toEqual(powerArea(mast, definitions.get(mast.typeId)!));
  const coverage = resolvePowerCoverage(
    [
      mast,
      at('edge', 'furnance_1', 16, 10),
      at('outside', 'furnance_1', 17, 10),
    ],
    definitions,
  );
  expect([...coverage.supplied.keys()]).toEqual(['edge']);
  expect([...coverage.unpowered.keys()]).toEqual(['outside']);
});

it('uses rotated footprints, combines mast areas and leaves zero-demand transport supplied', () => {
  const coverage = resolvePowerCoverage(
    [
      mast,
      at('rotated-edge', 'winder_1', 2, 8, 90),
      at('rotated-outside', 'winder_1', 1, 8, 90),
      at('unrotated-edge', 'winder_1', 1, 8),
      at('remote', 'furnance_1', 45, 44),
      at('remote-mast', 'power_diffuser_1', 42, 44),
      at('belt', 'belt_straight_1x1', 60, 60),
    ],
    definitions,
  );
  expect([...coverage.supplied.keys()]).toEqual([
    'rotated-edge',
    'unrotated-edge',
    'remote',
  ]);
  expect([...coverage.unpowered.keys()]).toEqual(['rotated-outside']);
  expect(coverage.areas.size).toBe(2);
});

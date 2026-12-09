import { expect, it } from 'vitest';
import { connectDepotBus, docksAtDepotBus } from './depotBus';
import type { Rotation } from './geometry';

const target = 'bus';
const rect = { x: 10, y: 10, width: 4, height: 4 };
const bus = connectDepotBus([{ ...rect, typeId: target, seed: true }]);
const unloader = {
  width: 3,
  height: 1,
  ports: [{ side: 'S' as const }],
  busDock: [target],
};
const loader = { ...unloader, ports: [{ side: 'N' as const }] };

it.each([
  [{ x: 10, y: 14 }, 0, 180],
  [{ x: 9, y: 10 }, 90, 270],
  [{ x: 10, y: 9 }, 180, 0],
  [{ x: 14, y: 10 }, 270, 90],
] as const)(
  'requires the rotated edge opposite the belt port at %o',
  (cell, output, input) => {
    expect(docksAtDepotBus(unloader, cell, output, bus)).toBe(true);
    expect(docksAtDepotBus(loader, cell, input, bus)).toBe(true);
    expect(docksAtDepotBus(unloader, cell, input, bus)).toBe(false);
    expect(docksAtDepotBus(loader, cell, output, bus)).toBe(false);
  },
);

it('allows partial edge contact but no gaps, diagonal contacts or disconnected segments', () => {
  const network = connectDepotBus([
    { ...rect, typeId: target, seed: true },
    { ...rect, x: 14, typeId: target, seed: false },
    { ...rect, x: 18, y: 14, typeId: target, seed: false },
  ]);
  const check = (x: number, y: number, rotation: Rotation = 0) =>
    docksAtDepotBus(unloader, { x, y }, rotation, network);
  expect(check(8, 14)).toBe(true);
  expect(check(7, 14)).toBe(false);
  expect(check(10, 15)).toBe(false);
  expect(check(16, 14)).toBe(true);
  expect(check(19, 18)).toBe(false);
  expect(
    docksAtDepotBus(
      { ...unloader, busDock: ['other'] },
      { x: 10, y: 14 },
      0,
      network,
    ),
  ).toBe(false);
});

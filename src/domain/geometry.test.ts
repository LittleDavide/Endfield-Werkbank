import { describe, expect, it } from 'vitest';
import { cellsOf, rotateFootprint } from './geometry';

describe('rotateFootprint', () => {
  it.each([
    [0, 6, 4],
    [90, 4, 6],
    [180, 6, 4],
    [270, 4, 6],
  ] as const)(
    'rotates a 6 by 4 footprint by %i degrees',
    (rotation, width, height) => {
      expect(rotateFootprint(6, 4, rotation)).toEqual({ width, height });
    },
  );
});

describe('cellsOf', () => {
  it.each([
    [0, 6, 4],
    [90, 4, 6],
    [180, 6, 4],
    [270, 4, 6],
  ] as const)(
    'occupies the rotated rectangle at %i degrees',
    (rotation, width, height) => {
      const x = 12;
      const y = 7;
      const expected = Array.from({ length: width * height }, (_, index) => ({
        x: x + (index % width),
        y: y + Math.floor(index / width),
      }));

      expect(cellsOf({ x, y, width: 6, height: 4, rotation })).toEqual(
        expected,
      );
    },
  );
});

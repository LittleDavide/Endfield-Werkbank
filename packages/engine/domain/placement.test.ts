import { describe, expect, it } from 'vitest';
import {
  anchorAtCursor,
  classifyPlacement,
  createOccupancy,
  inspectLayout,
  layoutStats,
  type CountedBuilding,
} from './placement';

const site = { width: 80, height: 80, border: 5 };
const refinery = {
  name: 'Raffinerie',
  width: 3,
  height: 3,
  allowsBorder: false,
};
const belt = { name: 'Band', width: 1, height: 1, allowsBorder: true };
const occupied = createOccupancy(
  [
    {
      id: 'first',
      typeId: 'refiner',
      x: 10,
      y: 10,
      rotation: 0,
    },
  ],
  new Map([['refiner', refinery]]),
);

describe('classifyPlacement', () => {
  it('accepts a free core footprint and logistics in the border', () => {
    expect(
      classifyPlacement(site, occupied, refinery, { x: 5, y: 5 }, 0),
    ).toEqual({ kind: 'valid' });
    expect(classifyPlacement(site, occupied, belt, { x: 79, y: 0 }, 0)).toEqual(
      { kind: 'valid' },
    );
  });

  it('rejects a building crossing the core edge', () => {
    expect(
      classifyPlacement(site, occupied, refinery, { x: 73, y: 40 }, 0),
    ).toEqual({ kind: 'border' });
  });

  it.each([
    { x: -1, y: 0 },
    { x: 80, y: 0 },
    { x: 78, y: 78 },
  ])('rejects footprints outside the site at $x, $y', (cell) => {
    expect(classifyPlacement(site, occupied, refinery, cell, 0)).toEqual({
      kind: 'outside',
    });
  });

  it('reports an overlap even when the anchor itself is free', () => {
    expect(
      classifyPlacement(site, occupied, refinery, { x: 8, y: 9 }, 0),
    ).toEqual({
      kind: 'overlap',
      name: 'Raffinerie',
      typeId: 'refiner',
    });
  });

  it('uses the rotated footprint for the core boundary', () => {
    const machine = { ...refinery, width: 6, height: 4 };
    expect(
      classifyPlacement(site, occupied, machine, { x: 71, y: 30 }, 0),
    ).toEqual({ kind: 'border' });
    expect(
      classifyPlacement(site, occupied, machine, { x: 71, y: 30 }, 90),
    ).toEqual({ kind: 'valid' });
  });
});

describe('footprint cells of a rotated building', () => {
  // Turned by 90 degrees, 6 by 4 covers x 20..23 and y 30..35.
  const machine = { ...refinery, width: 6, height: 4, unique: false };
  const turned = {
    id: 'turned',
    typeId: 'machine',
    x: 20,
    y: 30,
    rotation: 90,
  } as const;
  const buildings = new Map([
    ['machine', machine],
    ['belt', { ...belt, unique: false }],
  ]);
  const layouts = {
    createOccupancy: createOccupancy([turned], buildings),
    inspectLayout: inspectLayout(site, [turned], buildings, new Set()).occupied,
  };

  it.each(Object.entries(layouts))('are occupied by %s', (_, cells) => {
    const at = (x: number, y: number) =>
      classifyPlacement(site, cells, belt, { x, y }, 0).kind;

    expect([at(20, 30), at(23, 35)]).toEqual(['overlap', 'overlap']);
    expect([at(19, 30), at(20, 29), at(24, 30), at(20, 36)]).toEqual([
      'valid',
      'valid',
      'valid',
      'valid',
    ]);
  });

  it('are checked against what is already there', () => {
    const cells = createOccupancy(
      [{ id: 'belt', typeId: 'belt', x: 23, y: 35, rotation: 0 }],
      buildings,
    );
    const at = (rotation: 0 | 90) =>
      classifyPlacement(site, cells, machine, { x: 20, y: 30 }, rotation).kind;

    expect([at(0), at(90)]).toEqual(['valid', 'overlap']);
  });
});

describe('anchorAtCursor', () => {
  it.each([
    [1, 1, 0, 10, 20],
    [1, 1, 90, 10, 20],
    [1, 1, 180, 10, 20],
    [1, 1, 270, 10, 20],
    [3, 3, 0, 9, 19],
    [3, 3, 90, 9, 19],
    [3, 3, 180, 9, 19],
    [3, 3, 270, 9, 19],
    [6, 4, 0, 8, 19],
    [6, 4, 90, 9, 18],
    [6, 4, 180, 8, 19],
    [6, 4, 270, 9, 18],
  ] as const)(
    'anchors a %i by %i footprint at %i degrees',
    (width, height, rotation, x, y) => {
      expect(
        anchorAtCursor({ x: 10, y: 20 }, { width, height }, rotation),
      ).toEqual({ x, y });
    },
  );

  it('keeps an out-of-bounds anchor so the placement rules can reject it', () => {
    expect(anchorAtCursor({ x: 0, y: 0 }, { width: 3, height: 3 }, 0)).toEqual({
      x: -1,
      y: -1,
    });
  });
});

it('counts logistics separately and includes fixed infrastructure only in core occupancy', () => {
  const entities = [
    { id: 'one', typeId: 'refiner', x: 10, y: 10, rotation: 0 },
    { id: 'two', typeId: 'belt', x: 0, y: 0, rotation: 0 },
    { id: 'three', typeId: 'belt', x: 15, y: 15, rotation: 0 },
    { id: 'fixed', typeId: 'pac', x: 35, y: 35, rotation: 0 },
  ] as const;
  const buildings = new Map<string, CountedBuilding>([
    ['refiner', { ...refinery, countAs: 'building' }],
    ['belt', { ...belt, countAs: 'logistics' }],
    [
      'pac',
      {
        name: 'PAC',
        width: 9,
        height: 9,
        allowsBorder: false,
        countAs: 'infrastructure',
      },
    ],
  ] as const);
  const cells = createOccupancy(entities, buildings);

  expect(layoutStats(site, cells, entities, buildings)).toEqual({
    usedCoreCells: 91,
    totalCoreCells: 4900,
    buildingCount: 1,
    logisticsCount: 2,
    pipeCells: 0,
    pipeDevices: 0,
  });
});

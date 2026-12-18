import { expect, it } from 'vitest';
import type { BeltLane } from './belts';
import { cellKey, type Cell } from './geometry';
import { traceTransportSection } from './transportSections';

const east = { from: 'W', to: 'E' } as const;
const south = { from: 'N', to: 'S' } as const;

function network(tracks: Record<string, readonly BeltLane[]>) {
  return (cell: Cell) => tracks[cellKey(cell)] ?? [];
}

it('follows the selected axis through a bridge without switching tracks', () => {
  const lanes = network({
    '0,1': [east],
    '1,0': [south],
    '1,1': [east, south],
    '2,1': [east],
    '1,2': [south],
  });
  expect(traceTransportSection({ x: 1, y: 1 }, lanes)).toBeNull();
  expect(traceTransportSection({ x: 2, y: 1 }, lanes)).toEqual({
    tracks: [
      { x: 0, y: 1, ...east },
      { x: 1, y: 1, ...east },
      { x: 2, y: 1, ...east },
    ],
    closed: false,
  });
  expect(
    traceTransportSection({ x: 1, y: 0 }, lanes)?.tracks.map(({ y }) => y),
  ).toEqual([0, 1, 2]);
});

it('stops at gaps and facing outlets rather than jumping to nearby transport fields', () => {
  const lanes = network({
    '0,1': [east],
    '1,1': [east],
    '2,1': [{ from: 'E', to: 'W' }],
    '3,1': [east],
    '1,0': [south],
  });
  const section = traceTransportSection({ x: 1, y: 1 }, lanes);
  expect(section?.tracks.map(({ x, y }) => [x, y])).toEqual([
    [0, 1],
    [1, 1],
  ]);
});

it('terminates on a loop without counting a track twice', () => {
  const lanes = network({
    '0,0': [{ from: 'S', to: 'E' }],
    '1,0': [{ from: 'W', to: 'S' }],
    '1,1': [{ from: 'N', to: 'W' }],
    '0,1': [{ from: 'E', to: 'N' }],
  });
  const section = traceTransportSection({ x: 0, y: 0 }, lanes);
  expect(section?.closed).toBe(true);
  expect(section?.tracks.map(({ x, y }) => [x, y])).toEqual([
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ]);
});

import { describe, expect, it } from 'vitest';
import {
  beltJunctionRotation,
  classifyBeltOverlap,
  traceBeltPath,
  sideVector,
} from './belts';

it('takes the junction orientation from the single input or output of its port data', () => {
  const lane = { from: 'W', to: 'E' } as const;
  expect(
    beltJunctionRotation(
      'splitter',
      [{ kind: 'in', side: 'E', index: 0 }],
      lane,
    ),
  ).toBe(180);
  expect(
    beltJunctionRotation(
      'converger',
      [{ kind: 'out', side: 'N', index: 0 }],
      lane,
    ),
  ).toBe(90);
});

it('distinguishes junctions, crossings and the reasons a band cannot be replaced', () => {
  const lane = { from: 'W', to: 'E' } as const;
  const crossing = { from: 'N', to: 'S' } as const;
  const reverse = { from: 'E', to: 'W' } as const;
  expect(classifyBeltOverlap(lane, crossing, 'start')).toBe('splitter');
  expect(classifyBeltOverlap(lane, crossing, 'end')).toBe('converger');
  expect(classifyBeltOverlap(lane, crossing, 'middle')).toBe('bridge');
  expect(classifyBeltOverlap(lane, lane, 'middle')).toBe('parallel-belt');
  expect(classifyBeltOverlap(lane, lane, 'start')).toBe('connect-belt');
  expect(classifyBeltOverlap(lane, lane, 'end')).toBe('connect-belt');
  expect(classifyBeltOverlap(lane, reverse, 'start')).toBe(
    'junction-side-only',
  );
  expect(classifyBeltOverlap(lane, reverse, 'end')).toBe('junction-side-only');
  expect(classifyBeltOverlap(null, crossing, 'end')).toBe(
    'bridge-needs-straight',
  );
});

describe('belt paths', () => {
  it('starts along the dominant axis and keeps the direction of a corner', () => {
    expect(
      traceBeltPath([
        { x: 3, y: 2 },
        { x: 4, y: 5 },
        { x: 6, y: 5 },
      ]),
    ).toEqual([
      { x: 3, y: 2, from: 'N', to: 'S' },
      { x: 3, y: 3, from: 'N', to: 'S' },
      { x: 3, y: 4, from: 'N', to: 'S' },
      { x: 3, y: 5, from: 'N', to: 'E' },
      { x: 4, y: 5, from: 'W', to: 'E' },
      { x: 5, y: 5, from: 'W', to: 'E' },
      { x: 6, y: 5, from: 'W', to: 'E' },
    ]);
  });

  it('supports reverse travel and resolves diagonal ties horizontally', () => {
    expect(
      traceBeltPath([
        { x: 4, y: 4 },
        { x: 2, y: 2 },
      ]),
    ).toEqual([
      { x: 4, y: 4, from: 'E', to: 'W' },
      { x: 3, y: 4, from: 'E', to: 'W' },
      { x: 2, y: 4, from: 'E', to: 'N' },
      { x: 2, y: 3, from: 'S', to: 'N' },
      { x: 2, y: 2, from: 'S', to: 'N' },
    ]);
  });

  it('ignores repeated waypoints and gives an isolated field an eastward direction', () => {
    expect(
      traceBeltPath([
        { x: 3, y: 2 },
        { x: 3, y: 2 },
      ]),
    ).toEqual([{ x: 3, y: 2, from: 'W', to: 'E' }]);
    expect(traceBeltPath([])).toEqual([]);
  });
});

for (const side of ['N', 'S', 'W', 'E'] as const) {
  it.each([-1, 1])(
    `routes both ways at a ${side} port with lateral offset %i`,
    (offset) => {
      const inside = { x: 0, y: 0 };
      const adjacent = sideVector(side);
      const outside = {
        x: 4 * adjacent.x + 2 * offset * adjacent.y,
        y: 4 * adjacent.y + 2 * offset * adjacent.x,
      };
      const ports = (kind: 'in' | 'out') => ({
        contactsAt: (cell: typeof inside) =>
          cell.x === 0 && cell.y === 0
            ? [{ kind, side, inside, adjacent }]
            : undefined,
        canStartAt: () => true,
      });
      const approach = traceBeltPath([outside, inside], ports('in'));
      expect(approach.at(-1)).toMatchObject({ ...adjacent, endsAtPort: true });
      const departure = traceBeltPath([inside, outside], ports('out'));
      expect(departure[0]).toMatchObject({ ...adjacent, to: side });
      expect(departure.at(-1)).toMatchObject(outside);
    },
  );
}

describe('direct machine-to-machine belt routes', () => {
  function routeTo(
    inputAt: { x: number; y: number },
    side: 'N' | 'W',
    medium: 'belt' | 'pipe' = 'belt',
  ) {
    const start = { x: 10, y: 10 };
    const adjacent = sideVector(side);
    return traceBeltPath([start, inputAt], {
      medium,
      contactsAt: (cell) => {
        if (cell.x === start.x && cell.y === start.y)
          return [
            {
              kind: 'out',
              side: 'E',
              inside: start,
              adjacent: { x: 11, y: 10 },
            },
          ];
        if (cell.x === inputAt.x && cell.y === inputAt.y)
          return [
            {
              kind: 'in',
              side,
              inside: inputAt,
              adjacent: {
                x: inputAt.x + adjacent.x,
                y: inputAt.y + adjacent.y,
              },
            },
          ];
        return undefined;
      },
      canStartAt: () => true,
    });
  }

  it('leaves an east output without reversing through the source to reach a north input behind it', () => {
    const path = routeTo({ x: 7, y: 13 }, 'N');
    expect(path[0]).toEqual({ x: 11, y: 10, from: 'W', to: 'E' });
    expect(path.at(-1)).toEqual({
      x: 7,
      y: 12,
      from: 'N',
      to: 'S',
      endsAtPort: true,
    });
    expect(path.some(({ x, y }) => x === 10 && y === 10)).toBe(false);
    expect(path).toHaveLength(9);
  });

  it('keeps a single corner when one L already matches both ports', () => {
    const path = routeTo({ x: 14, y: 13 }, 'N');
    expect(path).toHaveLength(6);
    expect(
      path.filter(
        ({ from, to }) =>
          sideVector(from).x * sideVector(to).x +
            sideVector(from).y * sideVector(to).y ===
          0,
      ),
    ).toHaveLength(1);
    expect(path.at(-1)).toMatchObject({ x: 14, y: 12, endsAtPort: true });
  });

  it('does not add an automatic corner to the pipe path', () => {
    const path = routeTo({ x: 14, y: 13 }, 'N', 'pipe');
    expect(path.at(-1)).toMatchObject({ x: 14, y: 13, missingPort: 'in' });
    expect(path.some(({ y }) => y > 10)).toBe(true);
    expect(path.slice(0, -1).every(({ y }) => y === 10)).toBe(true);
  });
});

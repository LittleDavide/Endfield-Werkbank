import { describe, expect, it } from 'vitest';
import { locatePort, rotatePort } from './ports';

describe('rotating ports on a 6 by 4 footprint', () => {
  const port = { side: 'N', index: 1, kind: 'in' } as const;

  it.each([
    [0, 'N', { x: 1.5, y: 0 }, { x: 0, y: -1 }],
    [90, 'E', { x: 4, y: 1.5 }, { x: 1, y: 0 }],
    [180, 'S', { x: 4.5, y: 4 }, { x: 0, y: 1 }],
    [270, 'W', { x: 0, y: 4.5 }, { x: -1, y: 0 }],
  ] as const)(
    'turns the side and keeps the clockwise index at %i degrees',
    (rotation, side, point, outward) => {
      expect(rotatePort(port, rotation)).toEqual({
        side,
        index: 1,
        kind: 'in',
      });
      expect(locatePort(port, { width: 6, height: 4 }, rotation)).toEqual({
        point,
        outward,
      });
    },
  );

  it('handles a mirrored south-edge index becoming a west-edge output', () => {
    const output = { side: 'S', index: 5, kind: 'out' } as const;
    expect(rotatePort(output, 90)).toEqual({
      side: 'W',
      index: 5,
      kind: 'out',
    });
    expect(locatePort(output, { width: 6, height: 4 }, 90).point).toEqual({
      x: 0,
      y: 0.5,
    });
  });
});

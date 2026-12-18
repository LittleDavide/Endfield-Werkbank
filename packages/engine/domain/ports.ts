import { rotateFootprint, type Footprint, type Rotation } from './geometry';

const sides = ['N', 'E', 'S', 'W'] as const;

export type TransportMedium = 'belt' | 'pipe';

export interface Port {
  side: (typeof sides)[number];
  index: number;
  kind: 'in' | 'out';
  medium?: 'pipe';
  fluidDomain?: 'liquid' | 'gas';
  activation?: { itemId: string; perMinute: number };
}

export function portKey({ side, index }: Pick<Port, 'side' | 'index'>) {
  return `${side}:${index}`;
}

export function rotateSide(
  side: Port['side'],
  rotation: Rotation,
): Port['side'] {
  const index = (sides.indexOf(side) + rotation / 90) % sides.length;
  return sides[index]!;
}

export function rotatePort(port: Port, rotation: Rotation): Port {
  return { ...port, side: rotateSide(port.side, rotation) };
}

export function locatePort(
  port: Port,
  footprint: Footprint,
  rotation: Rotation,
) {
  const { side, index } = rotatePort(port, rotation);
  const { width, height } = rotateFootprint(
    footprint.width,
    footprint.height,
    rotation,
  );
  const offset = index + 0.5;

  switch (side) {
    case 'N':
      return { point: { x: offset, y: 0 }, outward: { x: 0, y: -1 } };
    case 'E':
      return { point: { x: width, y: offset }, outward: { x: 1, y: 0 } };
    case 'S':
      return {
        point: { x: width - offset, y: height },
        outward: { x: 0, y: 1 },
      };
    case 'W':
      return { point: { x: 0, y: height - offset }, outward: { x: -1, y: 0 } };
  }
}

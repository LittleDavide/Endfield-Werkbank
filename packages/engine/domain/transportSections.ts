import { sideVector, type BeltLane } from './belts';
import { cellKey, type Cell } from './geometry';
import type { Port } from './ports';

export type TransportTrack = Cell & BeltLane;

export interface TransportSection {
  tracks: readonly TransportTrack[];
  closed: boolean;
}

const opposite: Record<Port['side'], Port['side']> = {
  N: 'S',
  E: 'W',
  S: 'N',
  W: 'E',
};

type PipeLanesAt = (cell: Cell) => readonly BeltLane[];

export function traceTransportSection(
  start: Cell,
  lanesAt: PipeLanesAt,
): TransportSection | null {
  const lanes = lanesAt(start).filter(({ from, to }) => from !== to);
  if (lanes.length !== 1) return null;
  const seed = { x: start.x, y: start.y, ...lanes[0]! };
  const visited = new Set([trackKey(seed)]);

  function walk(direction: 'from' | 'to') {
    const incoming = direction === 'to' ? 'from' : 'to';
    const tracks: TransportTrack[] = [];
    let track = seed;
    while (true) {
      const step = sideVector(track[direction]);
      const cell = { x: track.x + step.x, y: track.y + step.y };
      const side = opposite[track[direction]];
      const matching = lanesAt(cell).filter(
        (lane) => lane.from !== lane.to && lane[incoming] === side,
      );
      if (matching.length !== 1) return { tracks, closed: false };
      const next = { ...cell, ...matching[0]! };
      const key = trackKey(next);
      if (visited.has(key)) return { tracks, closed: true };
      visited.add(key);
      tracks.push(next);
      track = next;
    }
  }

  const upstream = walk('from');
  if (upstream.closed)
    return { tracks: [seed, ...upstream.tracks.reverse()], closed: true };
  const downstream = walk('to');
  return {
    tracks: [...upstream.tracks.reverse(), seed, ...downstream.tracks],
    closed: downstream.closed,
  };
}

function trackKey(track: TransportTrack) {
  return `${cellKey(track)}:${track.from}:${track.to}`;
}

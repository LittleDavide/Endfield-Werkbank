import { sameCell, type Cell, type Footprint, type Rotation } from './geometry';
import {
  locatePort,
  rotatePort,
  type Port,
  type TransportMedium,
} from './ports';

type Side = Port['side'];

export interface BeltLane {
  from: Side;
  to: Side;
}

export type BeltJunction = 'splitter' | 'converger';
export type BeltConflict =
  'bridge-needs-straight' | 'parallel-belt' | 'junction-side-only';

export function isBeltJunction(role: string | undefined): role is BeltJunction {
  return role === 'splitter' || role === 'converger';
}

interface BeltPathTile extends Cell, BeltLane {
  missingPort?: Port['kind'];
  endsAtPort?: true;
}

interface BeltPortContact {
  kind: Port['kind'];
  side: Side;
  inside: Cell;
  adjacent: Cell;
  connected?: boolean;
}

interface BeltPorts {
  medium?: TransportMedium;
  contactsAt: (cell: Cell) => readonly BeltPortContact[] | undefined;
  canStartAt: (cell: Cell) => boolean;
  canRouteThrough?: (cell: Cell) => boolean;
}

interface TransportNeighbor {
  lanes: readonly BeltLane[];
  contacts: readonly BeltPortContact[];
}

type TransportAt = (cell: Cell) => TransportNeighbor | undefined;

const vectors: Record<Side, Cell> = {
  N: { x: 0, y: -1 },
  E: { x: 1, y: 0 },
  S: { x: 0, y: 1 },
  W: { x: -1, y: 0 },
};
const opposite: Record<Side, Side> = { N: 'S', E: 'W', S: 'N', W: 'E' };
const clockwise: readonly Side[] = ['E', 'S', 'W', 'N'];

export function sideVector(side: Side) {
  return vectors[side];
}

export function straightBelt(rotation: Rotation): BeltLane {
  const to = clockwise[rotation / 90]!;
  return { from: opposite[to], to };
}

export function bridgeLanes(cell: Cell, neighborAt: TransportAt): BeltLane[] {
  const position = { ...cell, rotation: 0 as const };
  const footprint = { width: 1, height: 1 };
  const connected = (side: Side, kind: Port['kind']) =>
    portConnectsToTransport(
      position,
      footprint,
      { side, kind, index: 0 },
      neighborAt,
    );
  return (['N', 'W'] as const).flatMap<BeltLane>((side) => {
    const other = opposite[side];
    if (connected(side, 'in') || connected(other, 'out'))
      return [{ from: side, to: other }];
    if (connected(other, 'in') || connected(side, 'out'))
      return [{ from: other, to: side }];
    return [];
  });
}

export function beltRotation(lane: BeltLane): Rotation {
  return (clockwise.indexOf(lane.to) * 90) as Rotation;
}

export function isStraightBelt(lane: BeltLane) {
  return lane.from === opposite[lane.to];
}

export function classifyBeltOverlap(
  existing: BeltLane | null,
  incoming: BeltLane,
  position: 'start' | 'middle' | 'end',
): BeltJunction | 'bridge' | 'connect-belt' | BeltConflict {
  if (!existing || !isStraightBelt(existing)) return 'bridge-needs-straight';
  if (position === 'middle' && !isStraightBelt(incoming))
    return 'bridge-needs-straight';

  const side = position === 'end' ? incoming.from : incoming.to;
  if (side === existing.from || side === existing.to) {
    if (position === 'middle') return 'parallel-belt';
    const connectionSide = position === 'start' ? existing.to : existing.from;
    return side === connectionSide ? 'connect-belt' : 'junction-side-only';
  }
  if (position === 'middle') return 'bridge';
  return position === 'start' ? 'splitter' : 'converger';
}

export function beltJunctionRotation(
  junction: BeltJunction,
  ports: readonly Port[],
  lane: BeltLane,
) {
  const kind = junction === 'splitter' ? 'in' : 'out';
  const stem = ports.find((port) => port.kind === kind);
  if (!stem) return undefined;
  const side = junction === 'splitter' ? lane.from : lane.to;
  return ([0, 90, 180, 270] as const).find(
    (rotation) => rotatePort(stem, rotation).side === side,
  );
}

export function projectBeltTarget(start: Cell, target: Cell): Cell {
  return Math.abs(target.x - start.x) >= Math.abs(target.y - start.y)
    ? { x: target.x, y: start.y }
    : { x: start.x, y: target.y };
}

function travelSide(dx: number, dy: number): Side {
  return dx > 0 ? 'E' : dx < 0 ? 'W' : dy > 0 ? 'S' : 'N';
}

// Try the two L shapes first, then short detours that leave and enter
// the ports in their actual directions. This is not a general pathfinder.
function routeBetweenPorts(
  output: BeltPortContact,
  inputs: readonly BeltPortContact[],
  ports: BeltPorts,
): Cell[] | undefined {
  const start = output.adjacent;
  const shift = (cell: Cell, side: Side): Cell => ({
    x: cell.x + vectors[side].x,
    y: cell.y + vectors[side].y,
  });
  let best: { points: Cell[]; distance: number; turns: number } | undefined;
  function consider(points: Cell[], input: BeltPortContact) {
    const legs = points.filter(
      (point, index) => index === 0 || !sameCell(point, points[index - 1]!),
    );
    let direction: Side | undefined;
    let distance = 0;
    let turns = 0;
    const visited = new Set<string>();
    for (let index = 1; index < legs.length; index += 1) {
      const from = legs[index - 1]!;
      const to = legs[index]!;
      const next = travelSide(to.x - from.x, to.y - from.y);
      if (index === 1 && next !== output.side) return;
      if (index === legs.length - 1 && next !== opposite[input.side]) return;
      if (direction === opposite[next]) return;
      if (direction && direction !== next) turns += 1;
      direction = next;
      const length = Math.abs(to.x - from.x) + Math.abs(to.y - from.y);
      distance += length;
      const step = vectors[next];
      for (let offset = 0; offset < length; offset += 1) {
        const cell = {
          x: from.x + step.x * offset,
          y: from.y + step.y * offset,
        };
        const key = `${cell.x},${cell.y}`;
        if (
          visited.has(key) ||
          sameCell(cell, output.inside) ||
          sameCell(cell, input.inside) ||
          ports.canRouteThrough?.(cell) === false
        )
          return;
        visited.add(key);
      }
    }
    if (
      direction &&
      (!best ||
        distance < best.distance ||
        (distance === best.distance && turns < best.turns))
    )
      best = { points: legs.slice(1), distance, turns };
  }
  for (const input of inputs) {
    for (const leave of [start, shift(start, output.side)]) {
      for (const enter of [input.inside, shift(input.adjacent, input.side)]) {
        consider(
          [start, leave, { x: enter.x, y: leave.y }, enter, input.inside],
          input,
        );
        consider(
          [start, leave, { x: leave.x, y: enter.y }, enter, input.inside],
          input,
        );
      }
    }
  }
  return best?.points;
}

export function traceBeltPath(
  waypoints: readonly Cell[],
  ports?: BeltPorts,
): BeltPathTile[] {
  const [start] = waypoints;
  if (!start) return [];
  const targets = waypoints
    .slice(1)
    .filter((target, index) => !sameCell(target, waypoints[index]!));
  const startContacts = ports?.contactsAt(start);
  const outputs = startContacts?.filter(({ kind }) => kind === 'out');
  const firstTarget = targets[0];
  const projected = firstTarget && projectBeltTarget(start, firstTarget);
  const preferred =
    projected && travelSide(projected.x - start.x, projected.y - start.y);
  const output =
    outputs?.find(({ side }) => side === preferred) ??
    outputs?.find(
      ({ adjacent, connected }) => !connected && ports?.canStartAt(adjacent),
    ) ??
    outputs?.[0];
  let current = output?.adjacent ?? start;
  const cells = [current];
  const directions: Side[] = [];
  const autoL = ports?.medium !== 'pipe';

  function appendLeg(end: Cell) {
    const dx = end.x - current.x;
    const dy = end.y - current.y;
    const direction = travelSide(dx, dy);
    const step = vectors[direction];
    for (
      let remaining = Math.abs(dx) + Math.abs(dy);
      remaining > 0;
      remaining -= 1
    ) {
      current = { x: current.x + step.x, y: current.y + step.y };
      cells.push(current);
      directions.push(direction);
    }
  }

  const target = targets.at(-1);
  const endContacts = target && ports?.contactsAt(target);
  // Preserve manual waypoints and the existing pipe tool's axis projection.
  const automatic =
    autoL && ports && output && !output.connected && targets.length === 1
      ? routeBetweenPorts(
          output,
          endContacts?.filter(
            ({ kind, connected }) => kind === 'in' && !connected,
          ) ?? [],
          ports,
        )
      : undefined;
  for (const [index, waypoint] of (automatic ?? targets).entries()) {
    let corner = projectBeltTarget(current, waypoint);
    if (
      autoL &&
      !automatic &&
      current.x !== waypoint.x &&
      current.y !== waypoint.y
    ) {
      const dx = current.x - waypoint.x;
      const dy = current.y - waypoint.y;
      const input =
        index === targets.length - 1 &&
        endContacts?.find(
          ({ kind, side, connected }) =>
            kind === 'in' &&
            !connected &&
            dx * vectors[side].x + dy * vectors[side].y > 0,
        );
      if (input || (index === 0 && output)) {
        const horizontalFirst = input
          ? vectors[input.side].x === 0
          : vectors[output!.side].x !== 0;
        corner = horizontalFirst
          ? { x: waypoint.x, y: current.y }
          : { x: current.x, y: waypoint.y };
      }
    }
    appendLeg(corner);
    if (autoL) appendLeg(waypoint);
  }

  const path: BeltPathTile[] = cells.map((cell, index) => ({
    ...cell,
    from: opposite[
      (index === 0 ? output?.side : directions[index - 1]) ??
        directions[0] ??
        'E'
    ],
    to: directions[index] ?? directions[index - 1] ?? output?.side ?? 'E',
  }));
  if (startContacts && (!output || output.connected))
    path[0]!.missingPort = 'out';

  if (target && endContacts) {
    const last = path.at(-1)!;
    const previous = path.at(-2);
    if (!sameCell(last, target)) {
      path.push({ ...target, from: last.from, to: last.to, missingPort: 'in' });
    } else if (
      previous &&
      endContacts.some(
        ({ kind, adjacent, connected }) =>
          kind === 'in' && !connected && sameCell(previous, adjacent),
      )
    ) {
      path.pop();
      previous.endsAtPort = true;
    } else {
      last.missingPort = 'in';
    }
  }
  return path;
}

type PortEntity = Cell & { rotation: Rotation };

export function portContact(
  entity: PortEntity,
  footprint: Footprint,
  port: Port,
): BeltPortContact {
  const { point, outward } = locatePort(port, footprint, entity.rotation);
  const { side } = rotatePort(port, entity.rotation);
  return {
    kind: port.kind,
    side,
    inside: {
      x: entity.x + Math.floor(point.x - outward.x / 2),
      y: entity.y + Math.floor(point.y - outward.y / 2),
    },
    adjacent: {
      x: entity.x + Math.floor(point.x + outward.x / 2),
      y: entity.y + Math.floor(point.y + outward.y / 2),
    },
  };
}

export function beltPortContactsAt(
  cell: Cell,
  entity: PortEntity,
  footprint: Footprint,
  ports: readonly Port[],
  connectedPorts: readonly number[] = [],
  medium: TransportMedium = 'belt',
) {
  return ports
    .flatMap((port, index) =>
      (port.medium ?? 'belt') === medium
        ? [
            {
              ...portContact(entity, footprint, port),
              connected: connectedPorts.includes(index),
            },
          ]
        : [],
    )
    .filter(({ inside }) => sameCell(inside, cell));
}

export function portConnectsToTransport(
  entity: PortEntity,
  footprint: Footprint,
  port: Port,
  neighborAt: TransportAt,
) {
  const contact = portContact(entity, footprint, port);
  return transportMatchesPort(contact, neighborAt(contact.adjacent));
}

export function beltConnectionOccupied(
  cell: Cell,
  side: Side,
  kind: Port['kind'],
  neighborAt: TransportAt,
) {
  const contact = portContact(
    { ...cell, rotation: 0 },
    { width: 1, height: 1 },
    { kind, side, index: 0 },
  );
  const neighbor = neighborAt(contact.adjacent);
  return kind === 'out'
    ? neighbor !== undefined
    : transportMatchesPort(contact, neighbor);
}

function transportMatchesPort(
  { kind, side, inside }: BeltPortContact,
  neighbor: TransportNeighbor | undefined,
) {
  if (!neighbor) return false;
  return (
    neighbor.lanes.some(
      (lane) => (kind === 'out' ? lane.from : lane.to) === opposite[side],
    ) ||
    neighbor.contacts.some(
      (contact) => contact.kind !== kind && sameCell(contact.adjacent, inside),
    )
  );
}

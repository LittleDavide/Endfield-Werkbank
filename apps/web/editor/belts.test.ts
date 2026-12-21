import { expect, it } from 'vitest';
import pack from '../../../data/packs/tal-iv.json';
import { fromPack } from '../../../packages/engine/data/fromPack';
import { fixtureSchema } from '../../../packages/engine/data/schema';
import {
  sameCell,
  type Cell,
  type Rotation,
} from '../../../packages/engine/domain/geometry';
import { rotatePort } from '../../../packages/engine/domain/ports';
import { createEditor } from './editor';

const talIv = fromPack(pack);
const planner = {
  ...talIv,
  fixedEntities: talIv.fixedEntities.map((entity) => ({
    ...entity,
    x: 50,
    y: 50,
  })),
};

const draw = (...waypoints: Cell[]) =>
  ({ kind: 'draw-belt', waypoints }) as const;
const place = (typeId: string, x: number, y: number, rotation: Rotation = 0) =>
  ({ kind: 'place', typeId, cell: { x, y }, rotation }) as const;

it('replaces a perpendicular crossing with a bridge and undoes the entire draw at once', () => {
  const editor = createEditor(planner);
  expect(
    editor.getState().execute(draw({ x: 24, y: 13 }, { x: 20, y: 13 })),
  ).toBe(true);
  const before = editor.getState().layout;
  const crossing = draw({ x: 22, y: 15 }, { x: 22, y: 11 });
  expect(editor.getState().previewBelt(crossing.waypoints)[2]).toMatchObject({
    typeId: 'log_connector',
    result: { kind: 'valid' },
  });
  expect(editor.getState().execute(crossing)).toBe(true);
  const after = editor.getState().layout;
  expect(after.entities.filter(({ x, y }) => x === 22 && y === 13)).toEqual([
    expect.objectContaining({
      id: before.entities.find(({ x, y }) => x === 22 && y === 13)?.id,
      typeId: 'log_connector',
      lanes: [
        { from: 'E', to: 'W' },
        { from: 'S', to: 'N' },
      ],
    }),
  ]);
  expect(editor.getState().getStats().logisticsCount).toBe(9);
  expect(editor.getState().undo()).toBe(true);
  expect(editor.getState().layout).toEqual(before);
  expect(editor.getState().redo()).toBe(true);
  expect(editor.getState().layout).toEqual(after);
});

it('rejects parallel overlaps, turns on occupied cells, and a path crossing itself', () => {
  const editor = createEditor(planner);
  expect(editor.getState().execute(draw({ x: 8, y: 6 }, { x: 11, y: 6 }))).toBe(
    true,
  );
  const before = editor.getState().layout;
  for (const [route, kind] of [
    [draw({ x: 9, y: 6 }, { x: 12, y: 6 }), 'parallel-belt'],
    [
      draw({ x: 9, y: 3 }, { x: 9, y: 6 }, { x: 7, y: 6 }),
      'bridge-needs-straight',
    ],
    [draw({ x: 5, y: 9 }, { x: 9, y: 9 }, { x: 7, y: 9 }), 'overlap'],
  ] as const) {
    expect(editor.getState().previewBelt(route.waypoints)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          result: expect.objectContaining({ kind }),
        }),
      ]),
    );
    expect(editor.getState().execute(route)).toBe(false);
    expect(editor.getState().layout).toBe(before);
  }
});

const junction = { x: 20, y: 20 };
const orientations = [
  { dx: 1, dy: 0, rotation: 270 },
  { dx: 0, dy: 1, rotation: 0 },
  { dx: -1, dy: 0, rotation: 90 },
  { dx: 0, dy: -1, rotation: 180 },
] as const;
const cases = orientations.flatMap(({ dx, dy, rotation }) =>
  [-1, 1].map((side) => ({
    dx,
    dy,
    rotation,
    side,
    branch: { x: junction.x - 3 * side * dy, y: junction.y + 3 * side * dx },
  })),
);

it.each(cases)(
  'merges from side $side at rotation $rotation and undoes both changes',
  ({ dx, dy, rotation, branch }) => {
    const { x, y } = junction;
    const editor = createEditor(planner);
    const state = editor.getState();
    expect(
      state.execute(
        draw(
          { x: x - 2 * dx, y: y - 2 * dy },
          { x: x + 2 * dx, y: y + 2 * dy },
        ),
      ),
    ).toBe(true);
    const before = editor.getState().layout;
    const existing = before.entities.find(
      (entity) => entity.x === x && entity.y === y,
    )!;
    const route = draw(branch, junction);
    expect(state.previewBelt(route.waypoints).at(-1)).toMatchObject({
      ...junction,
      typeId: 'log_converger',
      rotation,
      result: { kind: 'valid' },
    });
    expect(state.execute(route)).toBe(true);
    const after = editor.getState().layout;
    expect(after.entities.find(({ id }) => id === existing.id)).toMatchObject({
      ...junction,
      typeId: 'log_converger',
      rotation,
    });
    expect(state.getConnectedPorts().get(existing.id)).toHaveLength(3);
    expect(state.undo()).toBe(true);
    expect(editor.getState().layout).toEqual(before);
    expect(state.redo()).toBe(true);
    expect(editor.getState().layout).toEqual(after);
  },
);

it.each(cases)(
  'splits to side $side at rotation $rotation',
  ({ dx, dy, rotation, branch }) => {
    const { x, y } = junction;
    const editor = createEditor(planner);
    const state = editor.getState();
    expect(
      state.execute(
        draw(
          { x: x - 2 * dx, y: y - 2 * dy },
          { x: x + 2 * dx, y: y + 2 * dy },
        ),
      ),
    ).toBe(true);
    const before = editor.getState().layout;
    const existing = before.entities.find(
      (entity) => entity.x === x && entity.y === y,
    )!;
    expect(state.execute(draw(junction))).toBe(false);
    const route = draw(junction, branch);
    expect(state.previewBelt(route.waypoints)[0]).toMatchObject({
      ...junction,
      typeId: 'log_splitter',
      rotation,
      result: { kind: 'valid' },
    });
    expect(state.execute(route)).toBe(true);
    expect(state.getConnectedPorts().get(existing.id)).toHaveLength(3);
    expect(state.undo()).toBe(true);
    expect(editor.getState().layout).toEqual(before);
  },
);

it.each(orientations)(
  'extends both ends of a belt travelling ($dx, $dy)',
  ({ dx, dy }) => {
    const editor = createEditor(planner);
    const state = editor.getState();
    const cell = (offset: number) => ({
      x: junction.x + offset * dx,
      y: junction.y + offset * dy,
    });
    expect(state.execute(draw(cell(0), cell(2)))).toBe(true);
    const original = editor.getState().layout.entities;
    const lane = original.find((entity) => sameCell(entity, junction))!.lanes;

    const inlet = draw(cell(-2), cell(0));
    expect(state.previewBelt(inlet.waypoints)).toMatchObject([
      {
        ...cell(-2),
        typeId: 'belt_straight_1x1',
        lanes: lane,
        result: { kind: 'valid' },
      },
      {
        ...cell(-1),
        typeId: 'belt_straight_1x1',
        lanes: lane,
        result: { kind: 'valid' },
        endsAtPort: true,
      },
    ]);
    expect(state.execute(inlet)).toBe(true);

    const outlet = draw(cell(2), cell(4));
    expect(state.previewBelt(outlet.waypoints)).toMatchObject([
      {
        ...cell(3),
        typeId: 'belt_straight_1x1',
        lanes: lane,
        result: { kind: 'valid' },
      },
      {
        ...cell(4),
        typeId: 'belt_straight_1x1',
        lanes: lane,
        result: { kind: 'valid' },
      },
    ]);
    expect(state.execute(outlet)).toBe(true);
    const final = editor.getState().layout.entities;
    expect(final).toHaveLength(original.length + 4);
    expect(final.slice(0, original.length)).toEqual(original);
  },
);

it.each(orientations)(
  'rejects occupied straight connections travelling ($dx, $dy)',
  ({ dx, dy }) => {
    const editor = createEditor(planner);
    const state = editor.getState();
    const cell = (offset: number) => ({
      x: junction.x + offset * dx,
      y: junction.y + offset * dy,
    });
    expect(state.execute(draw(cell(-1), cell(1)))).toBe(true);
    const before = editor.getState().layout;
    for (const route of [draw(cell(-3), junction), draw(junction, cell(3))]) {
      expect(state.previewBelt(route.waypoints)).toContainEqual(
        expect.objectContaining({
          ...junction,
          result: { kind: 'belt-connection-occupied' },
        }),
      );
      expect(state.execute(route)).toBe(false);
      expect(editor.getState().layout).toBe(before);
    }
  },
);

it('connects through a perpendicular belt at the rear when it does not feed the target', () => {
  const editor = createEditor(planner);
  const state = editor.getState();
  expect(state.execute(draw(junction))).toBe(true);
  expect(state.execute(draw({ x: 19, y: 18 }, { x: 19, y: 22 }))).toBe(true);
  expect(state.execute(draw({ x: 17, y: 20 }, junction))).toBe(true);
  expect(editor.getState().layout.entities).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        x: 19,
        y: 20,
        typeId: 'log_connector',
        lanes: [
          { from: 'N', to: 'S' },
          { from: 'W', to: 'E' },
        ],
      }),
      expect.objectContaining({
        ...junction,
        typeId: 'belt_straight_1x1',
        lanes: [{ from: 'W', to: 'E' }],
      }),
    ]),
  );
});

it('rejects a forward extension when the next field holds a perpendicular belt', () => {
  const editor = createEditor(planner);
  const state = editor.getState();
  expect(state.execute(draw(junction))).toBe(true);
  expect(state.execute(draw({ x: 21, y: 18 }, { x: 21, y: 22 }))).toBe(true);
  const before = editor.getState().layout;
  const route = draw(junction, { x: 23, y: 20 });
  expect(state.previewBelt(route.waypoints)[0]).toMatchObject({
    ...junction,
    result: { kind: 'belt-connection-occupied' },
  });
  expect(state.execute(route)).toBe(false);
  expect(editor.getState().layout).toBe(before);
});

it('recognizes that a straight belt is already fed by a machine output', () => {
  const editor = createEditor(planner);
  const state = editor.getState();
  const output = { x: 20, y: 19 };
  expect(state.execute(place('furnance_1', 19, 17))).toBe(true);
  expect(state.execute(draw(output))).toBe(true);
  const route = draw(output, junction);
  expect(state.previewBelt(route.waypoints)).toMatchObject([
    { ...junction, result: { kind: 'belt-connection-occupied' } },
  ]);
  expect(state.execute(route)).toBe(false);
});

it('rejects entry from the front, exit to the rear, and junctions on bends and bridges', () => {
  const editor = createEditor(planner);
  const state = editor.getState();
  expect(
    state.execute(draw({ x: 18, y: 20 }, { x: 22, y: 20 }, { x: 22, y: 23 })),
  ).toBe(true);
  expect(state.execute(draw({ x: 20, y: 18 }, { x: 20, y: 22 }))).toBe(true);
  const before = editor.getState().layout;
  const routes = [
    [draw({ x: 18, y: 20 }, { x: 16, y: 20 }), 'junction-side-only'],
    [draw({ x: 22, y: 25 }, { x: 22, y: 23 }), 'junction-side-only'],
    [draw({ x: 22, y: 18 }, { x: 22, y: 20 }), 'bridge-needs-straight'],
    [draw(junction, { x: 21, y: 20 }), 'bridge-needs-straight'],
  ] as const;
  for (const [route, kind] of routes) {
    expect(state.previewBelt(route.waypoints)).toContainEqual(
      expect.objectContaining({ result: { kind } }),
    );
    expect(state.execute(route)).toBe(false);
    expect(editor.getState().layout).toBe(before);
  }
});

it('uses the remaining ports of an existing splitter without replacing it', () => {
  const editor = createEditor(planner);
  const state = editor.getState();
  expect(state.execute(place('log_splitter', 20, 20))).toBe(true);
  expect(state.execute(draw(junction, { x: 23, y: 20 }))).toBe(true);
  expect(state.execute(draw({ x: 20, y: 17 }, junction))).toBe(true);
  expect(state.execute(draw(junction, { x: 17, y: 20 }))).toBe(true);
  expect(state.getConnectedPorts().get('placed-1')).toEqual([0, 1, 3]);
  expect(editor.getState().layout.entities[1]).toMatchObject({
    typeId: 'log_splitter',
    rotation: 0,
  });

  const before = editor.getState().layout;
  expect(state.execute(draw(junction, { x: 25, y: 20 }))).toBe(false);
  expect(state.execute(draw({ x: 20, y: 15 }, junction))).toBe(false);
  expect(editor.getState().layout).toBe(before);
});

it('uses the role and ports of a junction definition with a different ID and base rotation', () => {
  const fixture = fixtureSchema.parse({
    ...planner,
    buildings: planner.buildings.map((building) =>
      building.transport === 'converger'
        ? {
            ...building,
            id: 'joiner',
            ports: building.ports.map((port) => rotatePort(port, 270)),
          }
        : building,
    ),
  });
  const editor = createEditor(fixture);
  const state = editor.getState();
  expect(state.execute(draw({ x: 18, y: 20 }, { x: 22, y: 20 }))).toBe(true);
  expect(state.execute(draw({ x: 20, y: 17 }, junction))).toBe(true);
  expect(editor.getState().layout.entities[3]).toMatchObject({
    ...junction,
    typeId: 'joiner',
    rotation: 0,
  });
});

it('preserves a direct machine connection when replacing the adjacent belt', () => {
  const editor = createEditor(planner);
  const state = editor.getState();
  expect(state.execute(place('furnance_1', 19, 17))).toBe(true);
  expect(state.execute(draw({ x: 20, y: 19 }))).toBe(true);
  expect(state.execute(draw({ x: 18, y: 20 }, junction))).toBe(true);
  expect(state.getConnectedPorts().get('placed-1')).toEqual([4]);
  expect(state.getConnectedPorts().get('placed-2')).toEqual([0, 3]);
});

it('marks blocked, border and out-of-bounds fields invalid and commits no partial route', () => {
  const editor = createEditor(planner);
  expect(editor.getState().execute(place('log_splitter', 6, 25))).toBe(true);
  const route = draw({ x: -1, y: 25 }, { x: 7, y: 25 });
  expect(
    editor
      .getState()
      .previewBelt(route.waypoints)
      .map(({ result }) => result.kind),
  ).toEqual([
    'outside',
    ...Array<string>(5).fill('belt-core'),
    'valid',
    'overlap',
    'valid',
  ]);
  expect(editor.getState().execute(route)).toBe(false);
  expect(editor.getState().layout.entities).toHaveLength(2);
});

it('connects the facing output and rotated input and updates connections on undo and redo', () => {
  const editor = createEditor(planner);
  expect(editor.getState().execute(place('furnance_1', 11, 13))).toBe(true);
  expect(editor.getState().execute(place('grinder_1', 20, 19, 270))).toBe(true);
  expect(
    editor
      .getState()
      .execute(draw({ x: 12, y: 15 }, { x: 12, y: 20 }, { x: 20, y: 20 })),
  ).toBe(true);
  expect(Object.fromEntries(editor.getState().getConnectedPorts())).toEqual({
    'placed-1': [4],
    'placed-2': [1],
  });
  expect(editor.getState().undo()).toBe(true);
  expect(editor.getState().getConnectedPorts().size).toBe(0);
  expect(editor.getState().redo()).toBe(true);
  expect(editor.getState().getConnectedPorts().size).toBe(2);
});

it('places a detour between two refineries and undoes it as one draw', () => {
  const editor = createEditor(planner);
  const state = editor.getState();
  expect(state.execute(place('furnance_1', 19, 19))).toBe(true);
  expect(state.execute(place('furnance_1', 11, 11, 90))).toBe(true);
  const before = editor.getState().layout;
  const route = draw({ x: 20, y: 21 }, { x: 13, y: 12 });
  const preview = state.previewBelt(route.waypoints);

  expect(preview[0]).toMatchObject({
    x: 20,
    y: 22,
    lanes: [{ from: 'N', to: 'S' }],
  });
  expect(preview.at(-1)).toMatchObject({
    x: 14,
    y: 12,
    lanes: [{ from: 'E', to: 'W' }],
    endsAtPort: true,
  });
  expect(preview.every(({ result }) => result.kind === 'valid')).toBe(true);
  expect(state.execute(route)).toBe(true);
  expect(Object.fromEntries(state.getConnectedPorts())).toEqual({
    'placed-1': [4],
    'placed-2': [1],
  });
  expect(state.undo()).toBe(true);
  expect(editor.getState().layout).toEqual(before);
});

it('leaves the output straight before turning toward the cursor', () => {
  const editor = createEditor(planner);
  expect(editor.getState().execute(place('furnance_1', 11, 13))).toBe(true);
  const route = draw({ x: 12, y: 15 }, { x: 14, y: 18 });
  expect(editor.getState().execute(route)).toBe(true);
  expect(editor.getState().layout.entities.slice(2)).toMatchObject([
    { x: 12, y: 16, lanes: [{ from: 'N', to: 'S' }] },
    { x: 12, y: 17 },
    { x: 12, y: 18 },
    { x: 13, y: 18 },
    { x: 14, y: 18 },
  ]);
  expect(editor.getState().getConnectedPorts().get('placed-1')).toEqual([4]);
});

it('offers a free output when another output on the same starting field is blocked', () => {
  const editor = createEditor(planner);
  expect(editor.getState().execute(place('log_splitter', 74, 70))).toBe(true);
  const start = { x: 74, y: 70 };
  expect(editor.getState().previewBelt([start])).toMatchObject([
    {
      x: 74,
      y: 71,
      lanes: [{ from: 'N', to: 'S' }],
      result: { kind: 'valid' },
    },
  ]);
  expect(editor.getState().execute(draw(start, { x: 71, y: 70 }))).toBe(true);
  expect(editor.getState().getConnectedPorts().get('placed-1')).toEqual([3]);
});

it('rejects a building start without an output, an end without an input, and a misaligned approach', () => {
  const editor = createEditor(planner);
  expect(editor.getState().execute(place('furnance_1', 11, 13))).toBe(true);
  expect(editor.getState().execute(place('grinder_1', 20, 19, 270))).toBe(true);
  const before = editor.getState().layout;
  const cases = [
    {
      route: draw({ x: 12, y: 13 }, { x: 12, y: 9 }),
      cell: { x: 12, y: 13 },
      portKind: 'out',
    },
    {
      route: draw({ x: 21, y: 16 }, { x: 21, y: 19 }),
      cell: { x: 21, y: 19 },
      portKind: 'in',
    },
    {
      route: draw({ x: 20, y: 17 }, { x: 20, y: 20 }),
      cell: { x: 20, y: 20 },
      portKind: 'in',
    },
  ];
  for (const { route, cell, portKind } of cases) {
    expect(editor.getState().previewBelt(route.waypoints)).toContainEqual(
      expect.objectContaining({
        ...cell,
        result: { kind: 'missing-port', portKind },
      }),
    );
    expect(editor.getState().execute(route)).toBe(false);
    expect(editor.getState().layout).toBe(before);
  }
});

it('matches splitter and converger port directions and ignores wrong-way belts', () => {
  const editor = createEditor(planner);
  expect(editor.getState().execute(place('log_splitter', 5, 9))).toBe(true);
  expect(editor.getState().execute(place('log_converger', 10, 9))).toBe(true);
  expect(editor.getState().execute(draw({ x: 6, y: 9 }, { x: 9, y: 9 }))).toBe(
    true,
  );
  expect(editor.getState().execute(draw({ x: 5, y: 8 }, { x: 5, y: 6 }))).toBe(
    true,
  );
  expect(Object.fromEntries(editor.getState().getConnectedPorts())).toEqual({
    'placed-1': [1],
    'placed-2': [3],
  });
});

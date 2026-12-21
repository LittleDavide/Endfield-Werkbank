import { expect, it } from 'vitest';
import { talIvFixture } from '../../../packages/engine/data/fixtures/tal-iv-m1';
import { fixtureSchema } from '../../../packages/engine/data/schema';
import { createEditor } from './editor';

function setup() {
  const editor = createEditor(talIvFixture);
  return {
    state: editor.getState,
    place(typeId: string, x: number, y: number) {
      expect(
        editor
          .getState()
          .execute({ kind: 'place', typeId, cell: { x, y }, rotation: 0 }),
      ).toBe(true);
    },
    belt(x: number, y: number, endX: number, endY: number) {
      expect(
        editor.getState().execute({
          kind: 'draw-belt',
          waypoints: [
            { x, y },
            { x: endX, y: endY },
          ],
        }),
      ).toBe(true);
    },
  };
}

it('copies a group around its center, rotates the belt lanes, and undoes the paste in one step', () => {
  const { state, place, belt } = setup();
  expect(state().selectionCenter()).toBeNull();
  place('gearing', 8, 8);
  belt(15, 8, 16, 8);
  state().selectRectangle({ x: 7, y: 7 }, { x: 16, y: 12 });
  expect(state().selectedIds).toHaveLength(3);
  expect(state().selectionCenter()).toEqual({ x: 12, y: 9 });
  expect(state().copySelection()).toBe(true);
  const before = state().layout;
  expect(
    state().execute({ kind: 'paste', cursor: { x: 12, y: 9 }, rotation: 0 }),
  ).toBe(false);
  expect(state().layout).toBe(before);
  const paste = {
    kind: 'paste',
    cursor: { x: 25, y: 25 },
    rotation: 90,
  } as const;
  expect(state().previewPaste(paste.cursor, paste.rotation)).toMatchObject([
    {
      typeId: 'gearing',
      x: 24,
      y: 21,
      rotation: 90,
      result: { kind: 'valid' },
    },
    {
      typeId: 'belt',
      x: 27,
      y: 28,
      rotation: 90,
      lanes: [{ from: 'N', to: 'S' }],
    },
    {
      typeId: 'belt',
      x: 27,
      y: 29,
      rotation: 90,
      lanes: [{ from: 'N', to: 'S' }],
    },
  ]);
  expect(state().execute(paste)).toBe(true);
  expect(state().layout.entities).toHaveLength(before.entities.length + 3);
  expect(state().selectedIds).toEqual(
    state()
      .layout.entities.slice(-3)
      .map(({ id }) => id),
  );
  expect(state().undo()).toBe(true);
  expect(state().layout).toEqual(before);
});

it('rotates a 6×4 building through four orientations about its center and undoes one turn', () => {
  const { state, place } = setup();
  place('gearing', 10, 12);
  state().selectAt({ x: 12, y: 13 });
  const before = state().layout;
  const id = state().selectedIds[0];
  for (const { x, y, rotation } of [
    { x: 11, y: 11, rotation: 90 },
    { x: 10, y: 12, rotation: 180 },
    { x: 11, y: 11, rotation: 270 },
    { x: 10, y: 12, rotation: 0 },
  ]) {
    expect(
      state().execute({
        kind: 'move-selection',
        delta: { x: 0, y: 0 },
        rotation: 90,
      }),
    ).toBe(true);
    expect(state().layout.entities[1]).toMatchObject({ id, x, y, rotation });
  }
  expect(state().layout).toEqual(before);
  expect(state().undo()).toBe(true);
  expect(state().layout.entities[1]).toMatchObject({
    id,
    x: 11,
    y: 11,
    rotation: 270,
  });
  expect(state().redo()).toBe(true);
  expect(state().layout).toEqual(before);
});

it('turns a refinery and its selected belt together while leaving an external belt in place', () => {
  const { state, place, belt } = setup();
  place('refiner', 11, 13);
  belt(12, 16, 12, 19);
  state().selectRectangle({ x: 11, y: 13 }, { x: 13, y: 18 });
  const before = state().layout;
  expect(state().getConnectedPorts().get('placed-1')).toEqual([4]);
  expect(
    state().execute({
      kind: 'move-selection',
      delta: { x: 0, y: 0 },
      rotation: 90,
    }),
  ).toBe(true);
  expect(state().layout.entities.slice(1, -1)).toMatchObject([
    { typeId: 'refiner', x: 13, y: 14, rotation: 90 },
    { typeId: 'belt', x: 12, y: 15, lanes: [{ from: 'E', to: 'W' }] },
    { typeId: 'belt', x: 11, y: 15, lanes: [{ from: 'E', to: 'W' }] },
    { typeId: 'belt', x: 10, y: 15, lanes: [{ from: 'E', to: 'W' }] },
  ]);
  expect(state().layout.entities.at(-1)).toBe(before.entities.at(-1));
  expect(state().getConnectedPorts().get('placed-1')).toEqual([4]);
  expect(state().undo()).toBe(true);
  expect(state().layout).toEqual(before);
});

it('rejects rotation into another building without changing the layout or history', () => {
  const { state, place } = setup();
  place('gearing', 10, 10);
  place('refiner', 11, 14);
  state().selectAt({ x: 12, y: 11 });
  const before = state().layout;
  const delta = { x: 0, y: 0 };
  expect(state().previewMove(delta, 90)).toMatchObject([
    { result: { kind: 'overlap', name: 'Raffinerie', typeId: 'refiner' } },
  ]);
  expect(state().execute({ kind: 'move-selection', delta, rotation: 90 })).toBe(
    false,
  );
  expect(state().layout).toBe(before);
  expect(state().undo()).toBe(true);
  expect(state().layout.entities.map(({ typeId }) => typeId)).toEqual([
    'pac',
    'gearing',
  ]);
});

it('rejects rotations into the border strip or beyond the site', () => {
  const { state, place, belt } = setup();
  place('gearing', 10, 5);
  state().selectAt({ x: 12, y: 6 });
  const delta = { x: 0, y: 0 };
  const command = { kind: 'move-selection', delta, rotation: 90 } as const;
  expect(state().previewMove(delta, 90)[0]?.result.kind).toBe('border');
  expect(state().execute(command)).toBe(false);
  belt(20, 5, 24, 5);
  state().selectAt(null);
  state().selectRectangle({ x: 20, y: 5 }, { x: 24, y: 5 });
  const outside = { x: 0, y: -5 };
  expect(
    state()
      .previewMove(outside, 90)
      .map(({ result }) => result.kind),
  ).toContain('outside');
  expect(state().execute({ ...command, delta: outside })).toBe(false);
});

it('previews and commits a translated rotation as one move and can turn the PAC in place', () => {
  const { state } = setup();
  state().selectAt({ x: 40, y: 40 });
  const before = state().layout;
  const delta = { x: 4, y: -2 };
  expect(state().previewMove(delta, 270)).toMatchObject([
    { typeId: 'pac', x: 39, y: 33, rotation: 270, result: { kind: 'valid' } },
  ]);
  expect(state().layout).toBe(before);
  expect(
    state().execute({ kind: 'move-selection', delta, rotation: 270 }),
  ).toBe(true);
  expect(state().layout.entities[0]).toMatchObject({
    typeId: 'pac',
    x: 39,
    y: 33,
    rotation: 270,
  });
  expect(state().undo()).toBe(true);
  expect(state().layout).toEqual(before);
  expect(
    state().execute({
      kind: 'move-selection',
      delta: { x: 0, y: 0 },
      rotation: 90,
    }),
  ).toBe(true);
  expect(state().layout.entities[0]).toMatchObject({
    typeId: 'pac',
    x: 35,
    y: 35,
    rotation: 90,
  });
});

it('moves the selected PAC with a mixed group, rejects collisions atomically, and keeps it when deleting the group', () => {
  const { state, place, belt } = setup();
  place('refiner', 8, 10);
  belt(11, 11, 13, 11);
  place('refiner', 18, 10);
  state().selectRectangle({ x: 7, y: 9 }, { x: 14, y: 12 });
  state().selectAt({ x: 40, y: 40 }, true);
  expect(state().selectedIds).toHaveLength(5);
  const before = state().layout;
  expect(state().previewMove({ x: 6, y: 0 })).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        result: { kind: 'overlap', name: 'Raffinerie', typeId: 'refiner' },
      }),
    ]),
  );
  expect(
    state().execute({ kind: 'move-selection', delta: { x: 6, y: 0 } }),
  ).toBe(false);
  expect(state().layout).toBe(before);

  expect(
    state().execute({ kind: 'move-selection', delta: { x: 1, y: 0 } }),
  ).toBe(true);
  expect(state().layout.entities).toMatchObject([
    { typeId: 'pac', x: 36, y: 35 },
    { typeId: 'refiner', x: 9, y: 10 },
    { typeId: 'belt', x: 12, y: 11 },
    { typeId: 'belt', x: 13, y: 11 },
    { typeId: 'belt', x: 14, y: 11 },
    { typeId: 'refiner', x: 18, y: 10 },
  ]);
  expect(state().undo()).toBe(true);
  expect(state().layout).toEqual(before);

  expect(state().execute({ kind: 'delete-selection' })).toBe(true);
  expect(state().layout.entities.map(({ typeId }) => typeId)).toEqual([
    'pac',
    'refiner',
  ]);
  expect(state().selectedIds).toEqual(['hub-pac']);
  expect(state().execute({ kind: 'delete-selection' })).toBe(false);
});

it('moves the PAC alone with collision checks and Undo while leaving its connected belts in place', () => {
  const { state, belt } = setup();
  belt(44, 39, 46, 39);
  state().selectAt({ x: 40, y: 40 });
  const before = state().layout;
  expect(state().getConnectedPorts().get('hub-pac')).toHaveLength(1);
  expect(state().previewMove({ x: 1, y: 0 })).toMatchObject([
    {
      typeId: 'pac',
      result: { kind: 'overlap', name: 'Band', typeId: 'belt' },
    },
  ]);
  expect(
    state().execute({ kind: 'move-selection', delta: { x: 1, y: 0 } }),
  ).toBe(false);
  expect(state().layout).toBe(before);

  expect(
    state().execute({ kind: 'move-selection', delta: { x: -3, y: 0 } }),
  ).toBe(true);
  expect(state().layout.entities[0]).toMatchObject({
    typeId: 'pac',
    x: 32,
    y: 35,
  });
  expect(state().layout.entities.slice(1)).toEqual(before.entities.slice(1));
  expect(state().getConnectedPorts().has('hub-pac')).toBe(false);
  expect(state().undo()).toBe(true);
  expect(state().layout).toEqual(before);
  expect(state().getConnectedPorts().get('hub-pac')).toHaveLength(1);
});

it('skips a unique entity when copying a selection', () => {
  const { state, place } = setup();
  place('refiner', 8, 10);
  state().selectAt({ x: 40, y: 40 });
  expect(state().copySelection()).toBe(false);
  expect(state().clipboard).toBeNull();
  state().selectAt({ x: 9, y: 11 }, true);
  expect(state().copySelection()).toBe(true);
  expect(state().previewPaste({ x: 20, y: 20 }, 0)).toMatchObject([
    { typeId: 'refiner' },
  ]);
  expect(
    state().execute({ kind: 'paste', cursor: { x: 20, y: 20 }, rotation: 0 }),
  ).toBe(true);
  expect(state().layout.entities.map(({ typeId }) => typeId)).toEqual([
    'pac',
    'refiner',
    'refiner',
  ]);
});

it('enforces the unique flag for an ordinarily placeable type', () => {
  const fixture = fixtureSchema.parse({
    ...talIvFixture,
    buildings: talIvFixture.buildings.map((building) =>
      building.id === 'refiner' ? { ...building, unique: true } : building,
    ),
  });
  const state = createEditor(fixture).getState();
  const command = {
    kind: 'place',
    typeId: 'refiner',
    cell: { x: 8, y: 10 },
    rotation: 0,
  } as const;
  expect(state.execute(command)).toBe(true);
  expect(state.execute({ ...command, cell: { x: 18, y: 10 } })).toBe(false);
  expect(state.undo()).toBe(true);
  expect(state.execute(command)).toBe(true);
});

it('rotates both lanes of an automatic bridge in place and in a copy, and keeps it when an approach is deleted', () => {
  const { state, belt } = setup();
  belt(9, 20, 13, 20);
  belt(11, 18, 11, 22);
  state().selectAt({ x: 11, y: 20 });
  const turnedLanes = [
    { from: 'N', to: 'S' },
    { from: 'E', to: 'W' },
  ];
  expect(
    state().execute({
      kind: 'move-selection',
      delta: { x: 0, y: 0 },
      rotation: 90,
    }),
  ).toBe(true);
  expect(state().entityAt({ x: 11, y: 20 })).toMatchObject({
    typeId: 'bridge',
    lanes: turnedLanes,
  });
  expect(state().undo()).toBe(true);
  expect(state().copySelection()).toBe(true);
  expect(
    state().execute({ kind: 'paste', cursor: { x: 20, y: 20 }, rotation: 90 }),
  ).toBe(true);
  expect(state().entityAt({ x: 20, y: 20 })).toMatchObject({
    typeId: 'bridge',
    lanes: turnedLanes,
  });
  state().selectAt({ x: 10, y: 20 });
  expect(state().execute({ kind: 'delete-selection' })).toBe(true);
  expect(state().entityAt({ x: 11, y: 20 })?.typeId).toBe('bridge');
});

it('keeps automatic junctions after deleting their side branches and moves them as normal entities', () => {
  const { state, belt } = setup();
  belt(22, 20, 28, 20);
  belt(24, 20, 24, 23);
  belt(26, 17, 26, 20);
  const splitter = state().entityAt({ x: 24, y: 20 });
  const converger = state().entityAt({ x: 26, y: 20 });
  expect(splitter?.typeId).toBe('splitter');
  expect(converger?.typeId).toBe('converger');

  state().selectRectangle({ x: 24, y: 21 }, { x: 24, y: 23 });
  state().selectRectangle({ x: 26, y: 17 }, { x: 26, y: 19 });
  expect(state().execute({ kind: 'delete-selection' })).toBe(true);
  expect(state().entityAt({ x: 24, y: 20 })).toEqual(splitter);
  expect(state().entityAt({ x: 26, y: 20 })).toEqual(converger);

  state().selectAt({ x: 24, y: 20 });
  state().selectAt({ x: 26, y: 20 }, true);
  expect(
    state().execute({ kind: 'move-selection', delta: { x: 0, y: 6 } }),
  ).toBe(true);
  expect(state().entityAt({ x: 24, y: 26 })).toEqual({ ...splitter, y: 26 });
  expect(state().entityAt({ x: 26, y: 26 })).toEqual({ ...converger, y: 26 });
});

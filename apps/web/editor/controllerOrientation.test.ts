import { expect, it } from 'vitest';
import wuling from '../../../data/packs/wuling.json';
import { fromPackSites } from '../../../packages/engine/data/fromPack';
import { createEditor } from './editor';

const [main] = fromPackSites(wuling);
const machineCell = { x: 34, y: 34 };

it.each([
  ['log_admission', 'grinder_1', { x: 35, y: 33 }, 180, 0, 'in'],
  ['log_admission', 'grinder_1', { x: 35, y: 37 }, 180, 0, 'out'],
  ['pipe_admission', 'liquid_purifier_1', { x: 33, y: 37 }, 90, 270, 'in'],
  ['pipe_admission', 'liquid_purifier_1', { x: 39, y: 35 }, 90, 270, 'out'],
] as const)(
  'snaps %s directly to %s at %j from %d° to %d°',
  (typeId, machine, cursor, rotation, corrected, kind) => {
    const state = createEditor(main!).getState;
    expect(
      state().execute({
        kind: 'place',
        typeId: machine,
        cell: machineCell,
        rotation: 0,
      }),
    ).toBe(true);
    const preview = state().preview({ typeId, rotation }, cursor)!;
    expect(preview).toMatchObject({
      rotation: corrected,
      result: { kind: 'valid' },
    });
    expect(
      state().execute({
        kind: 'place',
        typeId,
        cell: preview.anchor,
        rotation: preview.rotation,
      }),
    ).toBe(true);
    for (const [id, connectedKind] of [
      [machine, kind],
      [typeId, kind === 'in' ? 'out' : 'in'],
    ] as const) {
      const entity = state().layout.entities.find(
        ({ typeId }) => typeId === id,
      )!;
      expect(state().inspectPorts(entity)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ kind: connectedKind, connected: true }),
        ]),
      );
    }
  },
);

it('keeps the chosen orientation without a compatible port', () => {
  const state = createEditor(main!).getState;
  expect(
    state().execute({
      kind: 'place',
      typeId: 'grinder_1',
      cell: machineCell,
      rotation: 0,
    }),
  ).toBe(true);
  const tool = { typeId: 'pipe_admission', rotation: 90 } as const;
  const free = state().preview(tool, { x: 24, y: 24 });
  const wrongMedium = state().preview(tool, { x: 35, y: 33 });
  expect(free).toMatchObject({ rotation: 90, result: { kind: 'valid' } });
  expect(wrongMedium).toMatchObject({
    rotation: 90,
    result: { kind: 'valid' },
  });
});

it('does not override a manual rotation if two different machine connections are possible', () => {
  const state = createEditor(main!).getState;
  for (const y of [34, 38])
    expect(
      state().execute({
        kind: 'place',
        typeId: 'grinder_1',
        cell: { x: 34, y },
        rotation: y === 34 ? 0 : 180,
      }),
    ).toBe(true);
  expect(
    state().preview(
      { typeId: 'log_admission', rotation: 90 },
      { x: 35, y: 37 },
    ),
  ).toMatchObject({ rotation: 90, result: { kind: 'valid' } });
});

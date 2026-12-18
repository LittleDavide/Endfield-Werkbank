import { expect, it } from 'vitest';
import pack from '../../../data/packs/tal-iv.json';
import { fromPack } from '../../../packages/engine/data/fromPack';
import { createEditor } from './editor';

const model = fromPack(pack);
const cursor = { x: 17, y: 5 };
it.each([
  ['loader_1', 180],
  ['unloader_1', 0],
] as const)(
  'previews the only valid bus rotation for %s',
  (typeId, rotation) => {
    const state = createEditor(model).getState();
    const tool = { typeId, rotation: 90 as const };
    const anchor = { x: 16, y: 5 };
    expect(state.preview(tool, cursor)).toMatchObject({
      anchor,
      rotation,
      result: { kind: 'valid' },
    });
    expect(
      state.execute({ kind: 'place', typeId, rotation, cell: anchor }),
    ).toBe(true);
    expect(state.preview(tool, cursor)?.result.kind).not.toBe('valid');
    expect(state.undo()).toBe(true);
    expect(state.preview(tool, { x: 30, y: 30 })).toMatchObject({
      rotation: 90,
      result: { kind: 'depot-bus' },
    });
  },
);

it('preserves the manual choice between two bus faces and refuses an ambiguous correction', () => {
  const seed = model.infrastructure!.find((tile) => tile.bus === 'seed')!;
  const state = createEditor({
    ...model,
    infrastructure: [
      { ...seed, id: 'north', x: 20, y: 16, rotation: 90 },
      { ...seed, id: 'south', x: 20, y: 21, rotation: 90 },
    ],
  }).getState();
  const point = { x: 23, y: 20 };
  for (const rotation of [0, 180] as const)
    expect(
      state.preview({ typeId: 'unloader_1', rotation }, point),
    ).toMatchObject({ rotation, result: { kind: 'valid' } });
  expect(
    state.preview({ typeId: 'unloader_1', rotation: 90 }, point),
  ).toMatchObject({ rotation: 90 });
  expect(
    state.preview({ typeId: 'unloader_1', rotation: 90 }, point)?.result.kind,
  ).not.toBe('valid');
});

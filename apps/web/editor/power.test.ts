import { expect, it } from 'vitest';
import pack from '../../../data/packs/tal-iv.json';
import { fromPack } from '../../../packages/engine/data/fromPack';
import { createEditor } from './editor';

it('recalculates coverage after rotating a consumer, moving a mast and undoing', () => {
  const editor = createEditor(fromPack(pack));
  const { execute, undo, selectEntity, getPowerCoverage } = editor.getState();
  expect(
    execute({
      kind: 'place',
      typeId: 'power_diffuser_1',
      cell: { x: 30, y: 30 },
      rotation: 0,
    }),
  ).toBe(true);
  expect(
    execute({
      kind: 'place',
      typeId: 'winder_1',
      cell: { x: 20, y: 27 },
      rotation: 0,
    }),
  ).toBe(true);
  const [, provider, plant] = editor.getState().layout.entities;
  expect(getPowerCoverage().supplied.has(plant!.id)).toBe(true);

  selectEntity(plant!.id);
  expect(
    execute({ kind: 'move-selection', delta: { x: 0, y: 0 }, rotation: 90 }),
  ).toBe(true);
  expect(getPowerCoverage().unpowered.has(plant!.id)).toBe(true);
  expect(undo()).toBe(true);
  expect(getPowerCoverage().supplied.has(plant!.id)).toBe(true);

  selectEntity(provider!.id);
  expect(execute({ kind: 'move-selection', delta: { x: 20, y: 0 } })).toBe(
    true,
  );
  expect(getPowerCoverage().unpowered.has(plant!.id)).toBe(true);
  expect(undo()).toBe(true);
  expect(getPowerCoverage().supplied.has(plant!.id)).toBe(true);
});

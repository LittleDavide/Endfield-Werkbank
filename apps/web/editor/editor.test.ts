import { describe, expect, it } from 'vitest';
import { talIvFixture } from '../../../packages/engine/data/fixtures/tal-iv-m1';
import { createEditor } from './editor';

const placeRefinery = (x: number, y: number) =>
  ({ kind: 'place', typeId: 'refiner', cell: { x, y }, rotation: 90 }) as const;

describe('placement commands', () => {
  it('starts with a centered PAC and preserves it through undo and redo', () => {
    const editor = createEditor(talIvFixture);
    const pac = {
      id: 'hub-pac',
      typeId: 'pac',
      x: 35,
      y: 35,
      rotation: 0,
    };
    expect(editor.getState().layout.entities).toEqual([pac]);
    expect(editor.getState().undo()).toBe(false);

    expect(editor.getState().execute(placeRefinery(10, 10))).toBe(true);
    const placed = editor.getState().layout.entities;
    expect(placed[1]).toMatchObject({
      x: 10,
      y: 10,
      rotation: 90,
    });
    expect(editor.getState().undo()).toBe(true);
    expect(editor.getState().layout.entities).toEqual([pac]);
    expect(editor.getState().redo()).toBe(true);
    expect(editor.getState().layout.entities).toEqual(placed);
  });

  it('rejects overlaps and extra PACs without consuming an undo step', () => {
    const editor = createEditor(talIvFixture);
    expect(editor.getState().execute(placeRefinery(10, 10))).toBe(true);
    expect(editor.getState().execute(placeRefinery(11, 11))).toBe(false);
    expect(
      editor.getState().execute({ ...placeRefinery(20, 20), typeId: 'pac' }),
    ).toBe(false);
    expect(editor.getState().undo()).toBe(true);
    expect(editor.getState().layout.entities).toHaveLength(1);
  });

  it('keeps redo after a failed attempt and clears redo after a different placement', () => {
    const editor = createEditor(talIvFixture);
    editor.getState().execute(placeRefinery(10, 10));
    editor.getState().undo();
    expect(editor.getState().execute(placeRefinery(35, 35))).toBe(false);
    expect(editor.getState().redo()).toBe(true);
    editor.getState().undo();
    expect(editor.getState().execute(placeRefinery(20, 20))).toBe(true);
    expect(editor.getState().redo()).toBe(false);
    expect(editor.getState().layout.entities[1]).toMatchObject({
      x: 20,
      y: 20,
    });
  });
});

it('keeps the tool active after placement and rotates both ways', () => {
  const editor = createEditor(talIvFixture);
  editor.getState().selectTool('refiner');
  editor.getState().rotateTool(-1);
  expect(editor.getState().tool).toEqual({ typeId: 'refiner', rotation: 270 });
  editor.getState().rotateTool(1);
  expect(editor.getState().tool).toEqual({ typeId: 'refiner', rotation: 0 });
  editor.getState().execute(placeRefinery(10, 10));
  expect(editor.getState().tool).toEqual({ typeId: 'refiner', rotation: 0 });
  editor.getState().cancelTool();
  expect(editor.getState().tool).toBeNull();
});

it('reports occupied cells for fixed and placed entities, including after undo', () => {
  const editor = createEditor(talIvFixture);
  const state = editor.getState();
  const cell = { x: 12, y: 12 };
  expect(state.isCellOccupied({ x: 40, y: 40 })).toBe(true);
  expect(state.isCellOccupied(cell)).toBe(false);
  state.execute(placeRefinery(10, 10));
  expect(state.isCellOccupied(cell)).toBe(true);
  state.undo();
  expect(state.isCellOccupied(cell)).toBe(false);
});

it('computes the statistics from fixture categories and updates them on undo and redo', () => {
  const editor = createEditor({
    ...talIvFixture,
    categories: talIvFixture.categories.map((category) =>
      category.id === 'logistics' ? { ...category, id: 'transport' } : category,
    ),
    buildings: talIvFixture.buildings.map((building) =>
      building.categoryId === 'logistics'
        ? { ...building, categoryId: 'transport' }
        : building,
    ),
  });

  expect(editor.getState().getStats()).toMatchObject({
    buildingCount: 0,
    logisticsCount: 0,
    usedCoreCells: 81,
  });
  editor.getState().execute(placeRefinery(10, 10));
  editor.getState().execute({
    kind: 'place',
    typeId: 'belt',
    cell: { x: 0, y: 0 },
    rotation: 0,
  });
  expect(editor.getState().getStats()).toMatchObject({
    buildingCount: 1,
    logisticsCount: 1,
    usedCoreCells: 90,
  });
  editor.getState().undo();
  expect(editor.getState().getStats()).toMatchObject({
    buildingCount: 1,
    logisticsCount: 0,
    usedCoreCells: 90,
  });
  editor.getState().redo();
  expect(editor.getState().getStats()).toMatchObject({
    buildingCount: 1,
    logisticsCount: 1,
    usedCoreCells: 90,
  });
});

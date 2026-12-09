import { expect, it } from 'vitest';
import pack from '../../data/packs/wuling.json';
import { fromPackSites } from '../data/fromPack';
import { createEditor } from './editor';

const [model] = fromPackSites(pack);
const line = [
  { x: 24, y: 30 },
  { x: 35, y: 30 },
];
const crossing = [
  { x: 30, y: 27 },
  { x: 30, y: 33 },
];

it('connects pipes to fluid ports and rejects solid ports', () => {
  const state = createEditor(model).getState;
  const place = (typeId: string, x: number, y: number) =>
    state().execute({ kind: 'place', typeId, cell: { x, y }, rotation: 0 });
  expect(place('vaporizer_1', 35, 29)).toBe(true);
  expect(
    state().execute({ kind: 'draw-belt', medium: 'pipe', waypoints: line }),
  ).toBe(true);
  expect(
    state().layout.entities.some(
      ({ typeId, x }) => typeId === 'pipe_straight_1x1' && x === 34,
    ),
  ).toBe(true);
  expect(place('furnance_1', 40, 30)).toBe(true);
  expect(
    state()
      .previewBelt(
        [
          { x: 41, y: 26 },
          { x: 41, y: 30 },
        ],
        'pipe',
      )
      .at(-1)?.result.kind,
  ).toBe('missing-port');
});

it.each(['pipe', 'belt'] as const)(
  'allows a pipe and belt to overlap when %s is drawn first',
  (medium) => {
    const state = createEditor(model).getState;
    const pipe = {
      kind: 'draw-belt',
      medium: 'pipe',
      waypoints: crossing,
    } as const;
    const belt = { kind: 'draw-belt', waypoints: line } as const;
    const routes = medium === 'pipe' ? [pipe, belt] : [belt, pipe];
    for (const route of routes) expect(state().execute(route)).toBe(true);
    expect(
      state().layout.entities.filter(({ x, y }) => x === 30 && y === 30),
    ).toHaveLength(2);
    expect(state().getIssues().size).toBe(0);
    const branch = [
      { x: 30, y: 30 },
      { x: 33, y: 30 },
    ];
    expect(
      state().execute({ kind: 'draw-belt', medium: 'pipe', waypoints: branch }),
    ).toBe(false);
  },
);

it('counts automatic pipe devices against the limit without counting segments', () => {
  expect(model.site.pipeLimit).toBe(128);
  const state = createEditor({
    ...model,
    site: { ...model.site, pipeLimit: 1 },
  }).getState;
  const draw = (waypoints: typeof line) =>
    state().execute({ kind: 'draw-belt', medium: 'pipe', waypoints });
  expect(draw(line)).toBe(true);
  expect(
    draw([
      { x: 27, y: 30 },
      { x: 27, y: 34 },
    ]),
  ).toBe(true);
  const branch = [
    { x: 32, y: 30 },
    { x: 32, y: 26 },
  ];
  expect(state().previewBelt(branch, 'pipe')[0]?.result).toEqual({
    kind: 'pipe-limit',
    limit: 1,
  });
  expect(draw(branch)).toBe(false);
  expect(state().getStats()).toMatchObject({ pipeDevices: 1, pipeCells: 16 });
});

it('starts and ends routes at the independent axes of a manually placed connector', () => {
  const state = createEditor(model).getState;
  const draw = (waypoints: typeof line) =>
    state().execute({ kind: 'draw-belt', medium: 'pipe', waypoints });
  expect(
    state().execute({
      kind: 'place',
      typeId: 'pipe_connector',
      cell: { x: 30, y: 30 },
      rotation: 0,
    }),
  ).toBe(true);
  expect(
    draw([
      { x: 26, y: 30 },
      { x: 30, y: 30 },
    ]),
  ).toBe(true);
  expect(
    draw([
      { x: 30, y: 30 },
      { x: 34, y: 30 },
    ]),
  ).toBe(true);
  expect(
    draw([
      { x: 30, y: 26 },
      { x: 30, y: 30 },
    ]),
  ).toBe(true);
  expect(
    draw([
      { x: 30, y: 30 },
      { x: 30, y: 34 },
    ]),
  ).toBe(true);
  const bridge = state().entityAt({ x: 30, y: 30 })!;
  expect(
    state()
      .inspectPorts(bridge)
      .filter(({ connected }) => connected),
  ).toHaveLength(4);
});

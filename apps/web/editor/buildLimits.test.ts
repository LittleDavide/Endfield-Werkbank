import { expect, it } from 'vitest';
import wuling from '../../../data/packs/wuling.json';
import talIv from '../../../data/packs/tal-iv.json';
import { fromPackSites } from '../../../packages/engine/data/fromPack';
import type { PlacedEntity } from '../../../packages/engine/domain/placement';
import { createEditor } from './editor';
import { copyGroup } from './groups';

const sites = fromPackSites(wuling);
const main = sites.find(({ site }) => site.id === 'wuling_protocol_core')!;
const dam = sites.find(
  ({ site }) => site.id === 'wuling_old_dam_construction_site',
)!;
const port = 'log_hongs_bus_source';
const segment = 'log_hongs_bus';
const forge = 'xiranite_oven_1';

function place(
  editor: ReturnType<typeof createEditor>,
  typeId: string,
  x: number,
  y: number,
) {
  return editor
    .getState()
    .execute({ kind: 'place', typeId, cell: { x, y }, rotation: 0 });
}

it('blocks a third Wuling City depot port in placement and paste, but permits three at Old Dam', () => {
  const model = createEditor(main);
  expect(place(model, port, 25, 25)).toBe(true);
  expect(place(model, port, 35, 25)).toBe(true);
  const state = model.getState();
  expect(
    state.preview({ typeId: port, rotation: 0 }, { x: 46, y: 26 })?.result,
  ).toMatchObject({ kind: 'build-limit', limit: 2, scope: 'site' });
  expect(place(model, port, 45, 25)).toBe(false);
  state.selectAt({ x: 25, y: 25 });
  expect(state.copySelection()).toBe(true);
  expect(state.previewPaste({ x: 46, y: 26 }, 0)[0]?.result.kind).toBe(
    'build-limit',
  );
  expect(
    state.execute({ kind: 'paste', cursor: { x: 46, y: 26 }, rotation: 0 }),
  ).toBe(false);
  const other = createEditor(dam);
  for (const x of [25, 35, 45]) expect(place(other, port, x, 25)).toBe(true);
  expect(place(other, port, 55, 25)).toBe(false);
});

it('marks an older plan above the bus cap without removing anything and lets the user repair it', () => {
  const editor = createEditor(main);
  const loaded: PlacedEntity[] = [25, 35, 45].map((x, i) => ({
    id: String(i),
    x,
    y: 25,
    rotation: 0,
    typeId: port,
  }));
  editor.getState().replaceLayout(loaded);
  expect(editor.getState().layout.entities).toEqual(loaded);
  expect(editor.getState().getIssues().get('2')).toMatchObject({
    kind: 'build-limit',
    limit: 2,
  });
  editor.getState().selectEntity('2');
  expect(editor.getState().execute({ kind: 'delete-selection' })).toBe(true);
  expect(editor.getState().getIssues().size).toBe(0);
  expect(editor.getState().undo()).toBe(false);
  expect(editor.getState().blockedPlacement?.kind).toBe('build-limit');
});

it('rejects placing a detached segment or moving/deleting the seed while a segment depends on it', () => {
  const editor = createEditor(main);
  expect(place(editor, segment, 29, 25)).toBe(false);
  expect(place(editor, port, 25, 25)).toBe(true);
  expect(place(editor, segment, 29, 25)).toBe(true);
  editor.getState().selectAt({ x: 25, y: 25 });
  expect(editor.getState().previewMove({ x: 0, y: 20 })[0]?.result.kind).toBe(
    'depot-bus-dependent',
  );
  expect(
    editor
      .getState()
      .execute({ kind: 'move-selection', delta: { x: 0, y: 20 } }),
  ).toBe(false);
  expect(editor.getState().execute({ kind: 'delete-selection' })).toBe(false);
  expect(editor.getState().blockedPlacement?.kind).toBe('depot-bus-dependent');
  const ids = editor
    .getState()
    .layout.entities.filter(
      ({ typeId }) => typeId === port || typeId === segment,
    )
    .map(({ id }) => id);
  editor.getState().selectEntities(ids);
  expect(
    editor
      .getState()
      .execute({ kind: 'move-selection', delta: { x: 0, y: 20 } }),
  ).toBe(true);
  expect(editor.getState().execute({ kind: 'delete-selection' })).toBe(true);
});

it('counts Forges of the Sky across sites, even when the current site still has space', () => {
  const editor = createEditor(main);
  const peer = createEditor(dam);
  editor.getState().setRegionPeers([peer]);
  peer.getState().setRegionPeers([editor]);
  const regionLimit = 16;
  for (let i = 0; i < regionLimit; i++)
    expect(
      place(editor, forge, 25 + (i % 8) * 5, 25 + Math.floor(i / 8) * 5),
    ).toBe(true);
  expect(
    peer.getState().preview({ typeId: forge, rotation: 0 }, { x: 37, y: 37 })
      ?.result,
  ).toMatchObject({ kind: 'build-limit', limit: regionLimit, scope: 'region' });
  expect(place(peer, forge, 35, 35)).toBe(false);
  expect(editor.getState().undo()).toBe(true);
  expect(place(peer, forge, 35, 35)).toBe(true);
  expect(editor.getState().redo()).toBe(false);
  expect(editor.getState().blockedPlacement).toMatchObject({
    kind: 'build-limit',
    scope: 'region',
  });
  expect(peer.getState().undo()).toBe(true);
  expect(editor.getState().redo()).toBe(true);
});

it('keeps a belt route, a pasted splitter and moved belts in the core while allowing outer pipes', () => {
  const editor = createEditor({
    ...main,
    site: { ...main.site, pipeMargin: 4 },
  });
  const state = editor.getState();
  const draw = {
    kind: 'draw-belt',
    waypoints: [
      { x: 10, y: 35 },
      { x: 8, y: 35 },
    ],
  } as const;
  expect(
    state
      .previewBelt(draw.waypoints)
      .some(({ result }) => result.kind === 'belt-core'),
  ).toBe(true);
  expect(state.execute(draw)).toBe(false);
  expect(place(editor, 'log_splitter', 9, 35)).toBe(false);
  expect(place(editor, 'log_splitter', 10, 35)).toBe(true);
  state.selectAt({ x: 10, y: 35 });
  expect(state.copySelection()).toBe(true);
  expect(
    state.execute({ kind: 'paste', cursor: { x: 9, y: 35 }, rotation: 0 }),
  ).toBe(false);
  expect(
    state.execute({ kind: 'move-selection', delta: { x: -1, y: 0 } }),
  ).toBe(false);
  expect(
    state.execute({
      kind: 'draw-belt',
      medium: 'pipe',
      waypoints: [
        { x: -2, y: 35 },
        { x: 3, y: 35 },
      ],
    }),
  ).toBe(true);
});

it('selects by site order, whichever site was opened first', () => {
  const forgeAt = (id: string, x: number, y: number): PlacedEntity => ({
    id,
    typeId: forge,
    x,
    y,
    rotation: 0,
  });
  const full = Array.from({ length: 16 }, (_, i) =>
    forgeAt(`f${i}`, 25 + (i % 8) * 5, 25 + Math.floor(i / 8) * 5),
  );
  const editor = createEditor(main);
  const peer = createEditor(dam);
  editor.getState().setRegionPeers([peer]);
  peer.getState().setRegionPeers([editor]);
  peer.getState().replaceLayout([forgeAt('dam', 35, 35)]);
  expect(peer.getState().getIssues().size).toBe(0);
  editor.getState().replaceLayout(full);
  expect(editor.getState().getIssues().size).toBe(0);
  expect(peer.getState().getIssues().get('dam')).toMatchObject({
    kind: 'build-limit',
    scope: 'region',
  });
  // A forge outside the site takes up nothing, so the one at Old Dam is valid.
  editor.getState().replaceLayout([...full.slice(1), forgeAt('out', -20, -20)]);
  expect([...editor.getState().getIssues().keys()]).toEqual(['out']);
  expect(peer.getState().getIssues().size).toBe(0);
  // It still counts for new placements.
  expect(place(peer, forge, 45, 35)).toBe(false);
});

it('copies no building of a kind that cannot be placed', () => {
  const [tal] = fromPackSites(talIv);
  const editor = createEditor(tal!);
  editor
    .getState()
    .replaceLayout([
      ...tal!.fixedEntities,
      { id: 'miner', typeId: 'miner_3', x: 25, y: 25, rotation: 0 },
    ]);
  const state = editor.getState();
  state.selectEntity('miner');
  expect(state.copySelection()).toBe(false);
  expect(editor.getState().clipboard).toBeNull();
});

// Copying already refuses the miner, so the clipboard is filled directly here.
it('pastes no building of a kind that cannot be placed', () => {
  const [tal] = fromPackSites(talIv);
  const editor = createEditor(tal!);
  const miner: PlacedEntity = {
    id: 'miner',
    typeId: 'miner_3',
    x: 25,
    y: 25,
    rotation: 0,
  };
  const before = [...tal!.fixedEntities];
  editor.getState().replaceLayout(before);
  editor.setState({
    clipboard: {
      ...copyGroup(
        [miner],
        new Map(tal!.buildings.map((building) => [building.id, building])),
      ),
      regionId: tal!.region.id,
    },
  });
  const cursor = { x: 40, y: 40 };
  expect(editor.getState().previewPaste(cursor, 0)[0]?.result).toEqual({
    kind: 'unavailable',
    reason: 'Nicht platzierbar',
  });
  expect(
    editor.getState().execute({ kind: 'paste', cursor, rotation: 0 }),
  ).toBe(false);
  expect(editor.getState().layout.entities).toEqual(before);
});

const farm = sites.find(({ site }) => site.id === 'wuling_agricultural_land')!;

it('removes an imported hub that does not belong there, but no starting hub', () => {
  const hub = main.fixedEntities[0]!;
  const onFarm = createEditor(farm);
  onFarm.getState().replaceLayout([{ ...hub, id: 'fake-hub', x: 30, y: 30 }]);
  onFarm.getState().selectEntity('fake-hub');
  expect(onFarm.getState().execute({ kind: 'delete-selection' })).toBe(true);
  expect(onFarm.getState().layout.entities).toEqual([]);

  const onMain = createEditor(main);
  onMain.getState().selectEntity(hub.id);
  expect(onMain.getState().execute({ kind: 'delete-selection' })).toBe(false);
  expect(onMain.getState().layout.entities).toEqual([hub]);
});

// Forges at the main base, one illegal record on the farm area, and Old Dam
// where the next one is placed.
function nextForge(atMain: number, onFarm: boolean) {
  const editors = [main, farm, dam].map((model) => createEditor(model));
  for (const editor of editors)
    editor.getState().setRegionPeers(editors.filter((peer) => peer !== editor));
  const forges = Array.from({ length: atMain }, (_, i) => ({
    id: `forge-${i + 1}`,
    typeId: forge,
    x: 25 + (i % 8) * 5,
    y: 25 + Math.floor(i / 8) * 5,
    rotation: 0 as const,
  }));
  editors[0]!.getState().replaceLayout([...main.fixedEntities, ...forges]);
  editors[1]!
    .getState()
    .replaceLayout(
      onFarm
        ? [{ id: 'illegal', typeId: forge, x: 35, y: 35, rotation: 0 }]
        : [],
    );
  return {
    placed: place(editors[2]!, forge, 35, 35),
    used: editors[2]!
      .getState()
      .getBuildLimits()
      .find(({ typeId }) => typeId === forge)!.used,
  };
}

it('lets a forge on the farm area take up no place for a new one', () => {
  expect(nextForge(15, true)).toEqual({ placed: true, used: 16 });
  expect(nextForge(16, false)).toEqual({ placed: false, used: 16 });
});

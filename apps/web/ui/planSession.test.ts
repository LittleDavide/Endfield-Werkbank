import { afterEach, expect, it, vi } from 'vitest';
import { talIvFixture } from '../../../packages/engine/data/fixtures/tal-iv-m1';
import {
  PlanWriteConflict,
  type ExpectedPlanRevision,
  type PlanStore,
  type StoredPlan,
} from '../storage/planStore';
import { createEditor } from '../editor/editor';
import { createPlanSession } from './planSession';
import { connectSimulation, simulationSites } from './simulationConnection';
import { createSimulationRunner } from '../workers/runner';
import pack from '../../../data/packs/tal-iv.json';
import wuling from '../../../data/packs/wuling.json';
import {
  fromPack,
  fromPackSites,
} from '../../../packages/engine/data/fromPack';
import {
  createPlan,
  currentDataVersion,
  parsePlan,
  planSite,
  readPlan,
  updatePlanSite,
} from '../../../packages/engine/data/plan';

function memoryStore(seed?: StoredPlan<unknown>): PlanStore {
  const records = new Map<string, StoredPlan<unknown>>(
    seed ? [[seed.id, seed]] : [],
  );
  let lastOpened: string | undefined = seed?.id;
  function ensureRevision(id: string, expected: ExpectedPlanRevision) {
    const record = records.get(id);
    if (expected !== (record === undefined ? null : record.revision))
      throw new PlanWriteConflict(id);
  }
  return {
    list: async () =>
      [...records.values()].map(({ id, name }) => ({ id, name })),
    load: async (id) => structuredClone(records.get(id)),
    save: async (entry, expected) => {
      ensureRevision(entry.id, expected);
      const revision = crypto.randomUUID();
      records.set(entry.id, structuredClone({ ...entry, revision }));
      return revision;
    },
    delete: async (id, expected) => {
      ensureRevision(id, expected);
      records.delete(id);
    },
    getLastOpened: async () => lastOpened,
    setLastOpened: async (id) => {
      lastOpened = id;
    },
  };
}

afterEach(() => vi.useRealTimers());

it('keeps a file import selected during plan storage initialization', async () => {
  const store = memoryStore();
  const list = store.list;
  let finishLoading!: () => void;
  const loading = new Promise<void>((resolve) => {
    finishLoading = resolve;
  });
  store.list = async () => {
    await loading;
    return list();
  };
  const model = fromPack(pack);
  const session = createPlanSession(store, model, createEditor(model));

  const ready = session.initialize();
  expect(session.getState().busy).toBe(true);
  const imported = session.importFile(
    'Event-Altplan.json',
    JSON.stringify(createPlan(model)),
  );
  finishLoading();
  await Promise.all([ready, imported]);

  expect(session.getState().active?.name).toBe('Event-Altplan');
  expect((await store.list()).map(({ name }) => name)).toContain(
    'Event-Altplan',
  );
});

it('switches the visible depot without resetting the shared simulation and saves independent settings', async () => {
  const [main, ...talSites] = fromPackSites(pack);
  const wulingSites = fromPackSites(wuling);
  const session = createPlanSession(memoryStore(), main, createEditor(main), [
    ...talSites,
    ...wulingSites,
  ]);
  const runner = createSimulationRunner(simulationSites(session));
  const disconnect = connectSimulation(runner, session, () => {});
  await session.initialize();
  const item = 'item_iron_ore';
  const tal = {
    initialStock: { [item]: 40 },
    inflowPerMinute: { [item]: 2 },
    cap: 200,
  };
  const other = {
    initialStock: { [item]: 17 },
    inflowPerMinute: { [item]: 5 },
    cap: 300,
  };
  expect(session.setDepot(tal)).toBe(true);
  runner.advance(60_000);
  expect(runner.snapshot().depot[item]).toBe(42);
  session.selectRegion(wulingSites[0].region.id);
  expect(runner.snapshot()).toMatchObject({
    depot: {},
    elapsedMs: 60_000,
    regionId: wulingSites[0].region.id,
  });
  expect(session.setDepot(other)).toBe(true);
  runner.advance(60_000);
  expect(runner.snapshot().depot[item]).toBe(22);
  session.selectRegion(main.region.id);
  expect(session.getState().depot).toEqual(tal);
  expect(runner.snapshot().depot[item]).toBe(42);
  expect(
    JSON.parse(session.exportCurrent()!.contents).regions.map(
      ({ depot }: { depot: unknown }) => depot,
    ),
  ).toEqual([tal, other]);
  await session.flush();
  disconnect();
});

it('undoes and redoes transfers, autosaves the list, and resets the whole simulation', async () => {
  vi.useFakeTimers();
  const tal = fromPack(pack);
  const other = fromPack(wuling);
  const store = memoryStore();
  const session = createPlanSession(store, tal, createEditor(tal), [other]);
  const runner = createSimulationRunner(simulationSites(session));
  const disconnect = connectSimulation(runner, session, () => {});
  await session.initialize();
  const transfer = {
    id: 'ore',
    fromRegion: tal.region.id,
    toRegion: other.region.id,
    itemId: 'item_originium_ore',
    perMinute: 2.5,
  };
  runner.advance(60_000);
  expect(session.saveTransfer(transfer)).toBe(true);
  expect(runner.snapshot().elapsedMs).toBe(0);
  expect(session.getState().transfers).toEqual([transfer]);
  expect(session.undoTransfer()).toBe(true);
  expect(session.getState().transfers).toEqual([]);
  expect(session.redoTransfer()).toBe(true);
  await vi.advanceTimersByTimeAsync(500);
  const id = session.getState().active!.id;
  expect(parsePlan((await store.load(id))?.plan).transfers).toEqual([transfer]);
  expect(session.deleteTransfer(transfer.id)).toBe(true);
  expect(session.getState().transfers).toEqual([]);
  runner.advance(1000);
  expect(
    session
      .getSite(other.site.id, other.region.id)
      .editor.getState()
      .execute({
        kind: 'place',
        typeId: 'furnance_1',
        rotation: 0,
        cell: { x: 25, y: 30 },
      }),
  ).toBe(true);
  expect(runner.snapshot()).toMatchObject({
    regionId: tal.region.id,
    elapsedMs: 0,
  });
  await session.flush();
  disconnect();
});

it('resets playback only on committed edits and persists depot settings through autosave and export', async () => {
  const store = memoryStore();
  const model = fromPack(pack);
  const editor = createEditor(model);
  const session = createPlanSession(store, model, editor);
  const runner = createSimulationRunner(simulationSites(session));
  const notify = vi.fn();
  const disconnect = connectSimulation(runner, session, notify);
  const stopWatching = session.watchEditor();
  await session.initialize();
  runner.start();
  runner.advance(1000);
  editor.getState().selectCategory('basicProduction');
  expect(runner.snapshot().elapsedMs).toBe(1000);
  editor.getState().execute({
    kind: 'place',
    typeId: 'furnance_1',
    cell: { x: 18, y: 20 },
    rotation: 0,
  });
  expect(runner.snapshot()).toMatchObject({ elapsedMs: 0, running: false });
  expect(notify).toHaveBeenCalledTimes(1);

  runner.advance(1000);
  const depot = {
    initialStock: { item_iron_ore: 4 },
    cap: 200,
    inflowPerMinute: { item_iron_ore: 2.5 },
  };
  session.setDepot(depot);
  expect(runner.snapshot()).toMatchObject({
    elapsedMs: 0,
    depot: { item_iron_ore: 4 },
  });
  expect(notify).toHaveBeenCalledTimes(2);
  await session.flush();
  const exported = session.exportCurrent()!.contents;
  expect(JSON.parse(exported)).toMatchObject({
    schemaVersion: 2,
    regions: [{ depot }],
  });
  const reopened = createPlanSession(store, model, createEditor(model));
  await reopened.initialize();
  expect(reopened.getState().depot).toEqual(depot);
  await reopened.importFile('Depot.json', exported);
  expect(reopened.getState().depot).toEqual(depot);
  disconnect();
  stopWatching();
});

it('debounces writes to PlanStore by 500 ms, isolates variants and reopens the last plan with no history', async () => {
  vi.useFakeTimers();
  const store = memoryStore();
  const save = vi.spyOn(store, 'save');
  const editor = createEditor(talIvFixture);
  const session = createPlanSession(store, talIvFixture, editor);
  const disconnect = session.watchEditor();
  await session.initialize();
  const original = session.getState().active!;
  const place = {
    kind: 'place',
    typeId: 'refiner',
    cell: { x: 11, y: 11 },
    rotation: 0,
  } as const;
  expect(editor.getState().execute(place)).toBe(true);
  await vi.advanceTimersByTimeAsync(300);
  expect(editor.getState().execute({ ...place, cell: { x: 16, y: 11 } })).toBe(
    true,
  );
  await vi.advanceTimersByTimeAsync(499);
  expect(save).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(save).toHaveBeenCalledTimes(2);
  await session.duplicate('Variante');
  const variant = session.getState().active!;
  expect(variant.id).not.toBe(original.id);
  expect(editor.getState().undo()).toBe(false);
  expect(editor.getState().execute({ ...place, cell: { x: 20, y: 11 } })).toBe(
    true,
  );
  await session.open(original.id);
  expect(editor.getState().layout.entities).toHaveLength(3);
  await session.open(variant.id);
  expect(editor.getState().layout.entities).toHaveLength(4);
  disconnect();

  const reopened = createEditor(talIvFixture);
  const nextSession = createPlanSession(store, talIvFixture, reopened);
  await nextSession.initialize();
  expect(nextSession.getState().active).toEqual(variant);
  expect(reopened.getState().layout.entities).toHaveLength(4);
  expect(reopened.getState().undo()).toBe(false);
  await nextSession.rename('Umbenannt');
  expect(await store.list()).toContainEqual({
    id: variant.id,
    name: 'Umbenannt',
  });
  await nextSession.deleteCurrent();
  expect(await store.list()).toEqual([original]);
  expect(nextSession.getState().active).toEqual(original);
});

it('preserves an unreadable last record and autosaves a separate fallback plan', async () => {
  const broken = { id: 'old', name: 'Alter Plan', plan: { schemaVersion: 1 } };
  const store = memoryStore(broken);
  const model = fromPack(pack);
  const editor = createEditor(model);
  const session = createPlanSession(store, model, editor);
  const disconnect = session.watchEditor();
  await session.initialize();
  expect(session.getState().active?.id).not.toBe(broken.id);
  expect(session.getState().error).toMatch(
    /Alter Plan.*Schema 1.*nicht mehr unterstützt/,
  );
  expect(await store.load(broken.id)).toEqual(broken);
  expect(editor.getState().layout.entities).toEqual(model.fixedEntities);
  expect(
    editor.getState().execute({
      kind: 'place',
      typeId: 'furnance_1',
      cell: { x: 25, y: 25 },
      rotation: 0,
    }),
  ).toBe(true);
  await session.flush();
  expect(await store.load(session.getState().active!.id)).toEqual(
    expect.objectContaining({
      plan: expect.objectContaining({
        regions: [
          expect.objectContaining({
            sites: [
              expect.objectContaining({
                entities: expect.arrayContaining([
                  expect.objectContaining({ typeId: 'furnance_1' }),
                ]),
              }),
            ],
          }),
        ],
      }),
    }),
  );
  expect(await store.load(broken.id)).toEqual(broken);
  disconnect();
});

it('notifies once after refreshing the data version of a v2 plan', async () => {
  const model = fromPack(pack);
  const record = {
    id: 'saved',
    name: 'Gespeichert',
    plan: { ...createPlan(model), dataVersion: 'older-data-pack' },
  };
  const store = memoryStore(record);
  const first = createPlanSession(store, model, createEditor(model));
  await first.initialize();
  expect(first.getState().notice).toMatch(/Spieldaten wurden aktualisiert/);
  expect(await store.load(record.id)).toMatchObject({
    plan: { schemaVersion: 2, dataVersion: currentDataVersion(model) },
  });
  const next = createPlanSession(store, model, createEditor(model));
  await next.initialize();
  expect(next.getState().notice).toBeNull();
});

it('leaves the active plan untouched when an import fails', async () => {
  const store = memoryStore();
  const editor = createEditor(talIvFixture);
  const session = createPlanSession(store, talIvFixture, editor);
  await session.initialize();
  const before = session.getState().active;
  const layout = editor.getState().layout;
  await session.importFile('broken.json', '{');
  expect(session.getState().error).toMatch(/JSON/);
  expect(session.getState().active).toBe(before);
  expect(editor.getState().layout).toBe(layout);
  expect(await store.list()).toEqual([before]);
});

const refinery = {
  kind: 'place',
  typeId: 'furnance_1',
  cell: { x: 20, y: 20 },
  rotation: 0,
} as const;

it('fills missing sites with their PACs while retaining the old main layout', () => {
  const [main, ...subSites] = fromPackSites(pack);
  const legacy = createPlan(main);
  const entities = legacy.regions[0]!.sites[0]!.entities;
  const hub = { ...entities[0]!, x: 24, rotation: 90 as const };
  entities[0] = hub;
  const loaded = readPlan(legacy, main, subSites);
  expect(loaded.schemaVersion).toBe(2);
  expect(loaded.regions[0]!.sites).toHaveLength(4);
  expect(planSite(loaded, main).entities).toEqual([hub]);
  for (const site of subSites)
    expect(planSite(loaded, site).entities).toEqual(site.fixedEntities);
});

it('saves the added sites when opening a plan with the current data version', async () => {
  const [main, ...subSites] = fromPackSites(pack);
  const store = memoryStore({
    id: 'legacy',
    name: 'Legacy',
    plan: createPlan(main),
  });
  const session = createPlanSession(store, main, createEditor(main), subSites);
  await session.initialize();
  expect(session.getState().notice).toBeNull();
  expect((await store.load('legacy'))?.plan).toEqual(
    createPlan(main, subSites),
  );
});

it('keeps selection, undo, and redo per site and shares a copied group across sites', async () => {
  const [main, ...subSites] = fromPackSites(pack);
  const sub = subSites[0]!;
  const mainEditor = createEditor(main);
  const session = createPlanSession(memoryStore(), main, mainEditor, subSites);
  const runner = createSimulationRunner(simulationSites(session));
  const notify = vi.fn();
  const disconnectSimulation = connectSimulation(runner, session, notify);
  const unsubscribe = session.watchEditor();
  await session.initialize();
  expect(mainEditor.getState().execute(refinery)).toBe(true);
  const selected = mainEditor.getState().layout.entities.at(-1)!.id;
  mainEditor.getState().selectEntity(selected);
  expect(mainEditor.getState().copySelection()).toBe(true);
  runner.start();
  runner.advance(60_000);
  session.selectSite(sub.site.id);
  expect(runner.snapshot()).toMatchObject({
    elapsedMs: 60_000,
    running: true,
    siteId: sub.site.id,
  });
  expect(
    mainEditor.getState().execute({ ...refinery, cell: { x: 30, y: 30 } }),
  ).toBe(true);
  expect(runner.snapshot()).toMatchObject({
    elapsedMs: 0,
    running: false,
    siteId: sub.site.id,
  });
  expect(notify).toHaveBeenCalledWith(
    'Layout geändert – Simulation zurückgesetzt',
  );
  expect(mainEditor.getState().undo()).toBe(true);
  const { editor: subEditor } = session.getSite();
  expect(subEditor.getState().selectedIds).toEqual([]);
  expect(subEditor.getState().undo()).toBe(false);
  expect(
    subEditor
      .getState()
      .execute({ kind: 'paste', cursor: { x: 25, y: 25 }, rotation: 0 }),
  ).toBe(true);
  expect(
    subEditor
      .getState()
      .layout.entities.some(({ typeId }) => typeId === refinery.typeId),
  ).toBe(true);
  session.selectSite(main.site.id);
  expect(mainEditor.getState().selectedIds).toEqual([selected]);
  expect(mainEditor.getState().undo()).toBe(true);
  session.selectSite(sub.site.id);
  expect(subEditor.getState().layout.entities).toHaveLength(2);
  expect(subEditor.getState().undo()).toBe(true);
  session.selectSite(main.site.id);
  expect(mainEditor.getState().redo()).toBe(true);
  session.selectSite(sub.site.id);
  expect(subEditor.getState().redo()).toBe(true);
  expect(
    JSON.parse(session.exportCurrent()!.contents).regions[0].sites,
  ).toHaveLength(4);
  await session.flush();
  disconnectSimulation();
  unsubscribe();
});

it('keeps bus cells occupied and protected from move, paste, and delete', () => {
  const [main] = fromPackSites(pack);
  const editor = createEditor(main).getState;
  const cell = { x: 15, y: 2 };
  expect(editor().isCellOccupied(cell)).toBe(true);
  editor().selectAt(cell);
  expect(editor().execute({ kind: 'delete-selection' })).toBe(false);
  expect(
    editor().execute({ kind: 'move-selection', delta: { x: 2, y: 2 } }),
  ).toBe(false);
  expect(editor().copySelection()).toBe(false);
  expect(
    editor().execute({
      kind: 'place',
      typeId: 'belt_straight_1x1',
      cell,
      rotation: 0,
    }),
  ).toBe(false);
  const free = { x: 15, y: 6 };
  expect(
    editor().execute({
      kind: 'place',
      typeId: 'belt_straight_1x1',
      cell: free,
      rotation: 0,
    }),
  ).toBe(true);
  editor().selectAt(free);
  expect(
    editor().execute({ kind: 'move-selection', delta: { x: 0, y: -4 } }),
  ).toBe(false);
  expect(editor().copySelection()).toBe(true);
  expect(editor().execute({ kind: 'paste', cursor: cell, rotation: 0 })).toBe(
    false,
  );
  expect(editor().isCellOccupied(cell)).toBe(true);
});

it.each([
  { talCount: 0, wulingCount: 1, opensWuling: true },
  { talCount: 1, wulingCount: 2, opensWuling: true },
  { talCount: 2, wulingCount: 1, opensWuling: false },
  { talCount: 1, wulingCount: 1, opensWuling: true },
  { talCount: 0, wulingCount: 0, opensWuling: false },
])(
  'selects the busiest known site on import: %o',
  async ({ talCount, wulingCount, opensWuling }) => {
    const [tal] = fromPackSites(pack);
    const [wulingMain, ...wulingSubs] = fromPackSites(wuling);
    const wulingSub = wulingSubs[0]!;
    const sites = [wulingMain, wulingSub];
    const session = createPlanSession(
      memoryStore(),
      tal,
      createEditor(tal),
      sites,
    );
    await session.initialize();

    const addBelts = (model: typeof tal, count: number) => [
      ...model.fixedEntities,
      ...Array.from({ length: count }, (_, i) => ({
        id: `test-belt-${i}`,
        typeId: 'belt_straight_1x1',
        x: 30 + i,
        y: 30,
        rotation: 0 as const,
      })),
    ];
    let plan = createPlan(tal, sites);
    plan = updatePlanSite(plan, tal, addBelts(tal, talCount));
    plan = updatePlanSite(plan, wulingSub, addBelts(wulingSub, wulingCount));
    // Reverse region order so a tie proves we follow the JSON, not app order.
    plan.regions.reverse();
    await session.importFile('Busiest site.json', JSON.stringify(plan));

    const expected = opensWuling ? wulingSub : tal;
    expect(session.getState()).toMatchObject({
      regionId: expected.region.id,
      siteId: expected.site.id,
      error: null,
    });
    const imported = session.getState().active!;
    expect(imported.name).toBe('Busiest site');

    await session.create('Zwischenplan');
    await session.open(imported.id);
    expect(session.getState()).toMatchObject({
      regionId: tal.region.id,
      siteId: tal.site.id,
    });
  },
);

it('rejects a stale autosave without losing the local draft', async () => {
  const store = memoryStore();
  const createSession = () =>
    createPlanSession(store, talIvFixture, createEditor(talIvFixture));
  const first = createSession();
  const second = createSession();
  await first.initialize();
  await second.initialize();
  const id = first.getState().active!.id;
  expect(second.getState().active?.id).toBe(id);
  const settings = (cap: number) => ({
    initialStock: {},
    inflowPerMinute: {},
    cap,
  });

  first.setDepot(settings(100));
  await first.flush();
  second.setDepot(settings(200));
  await second.flush();

  expect(await store.load(id)).toMatchObject({
    plan: { regions: [expect.objectContaining({ depot: settings(100) })] },
  });
  expect(JSON.parse(second.exportCurrent()!.contents).regions[0].depot).toEqual(
    settings(200),
  );
  expect(second.getState()).toMatchObject({ dirty: true, saveConflict: true });
});

it('rejects renaming or deleting a stale saved plan without creating a fallback', async () => {
  const store = memoryStore();
  const createSession = () =>
    createPlanSession(store, talIvFixture, createEditor(talIvFixture));
  const current = createSession();
  const staleRename = createSession();
  const staleDelete = createSession();
  await current.initialize();
  await staleRename.initialize();
  await staleDelete.initialize();
  const id = current.getState().active!.id;

  await current.rename('Aktueller Name');
  await staleRename.rename('Veralteter Name');
  await staleDelete.deleteCurrent();

  expect(await store.list()).toEqual([{ id, name: 'Aktueller Name' }]);
  expect(staleRename.getState()).toMatchObject({
    active: { id },
    dirty: false,
    saveConflict: true,
  });
  expect(staleDelete.getState()).toMatchObject({
    active: { id },
    dirty: false,
    saveConflict: true,
  });
});

it('preserves a legacy plan on first save and cannot resurrect it after deletion', async () => {
  const store = memoryStore({
    id: 'legacy-plan',
    name: 'Bestehender Plan',
    plan: createPlan(talIvFixture),
  });
  const createSession = () =>
    createPlanSession(store, talIvFixture, createEditor(talIvFixture));
  const current = createSession();
  await current.initialize();
  await current.rename('Neuer Name');
  expect(await store.load('legacy-plan')).toMatchObject({
    name: 'Neuer Name',
    revision: expect.any(String),
  });
  const stale = createSession();
  await stale.initialize();
  await current.deleteCurrent();

  stale.setDepot({ initialStock: {}, inflowPerMinute: {}, cap: 50 });
  await stale.flush();

  expect(await store.load('legacy-plan')).toBeUndefined();
  expect(stale.getState()).toMatchObject({ dirty: true, saveConflict: true });
});

it('clears the deleted plan when opening its replacement fails', async () => {
  const store = memoryStore();
  const session = createPlanSession(
    store,
    talIvFixture,
    createEditor(talIvFixture),
  );
  await session.initialize();
  const remaining = session.getState().active!;
  await session.duplicate('Zu löschen');
  const deleted = session.getState().active!;
  session.setDepot({ initialStock: {}, inflowPerMinute: {}, cap: 50 });
  vi.spyOn(store, 'setLastOpened').mockRejectedValueOnce(
    new Error('Speicher nicht verfügbar'),
  );

  await session.deleteCurrent();

  expect(await store.load(deleted.id)).toBeUndefined();
  expect(session.getState()).toMatchObject({
    active: null,
    plans: [remaining],
    depot: undefined,
    dirty: false,
    saveConflict: false,
    error: expect.stringContaining('Plan wurde gelöscht'),
  });
  expect(session.exportCurrent()).toBeUndefined();
  await session.open(remaining.id);
  expect(session.getState().active).toEqual(remaining);
  expect(session.getState().error).toBeNull();
});

it('does not block the active draft after an outdated target migration conflicts', async () => {
  const store = memoryStore();
  const session = createPlanSession(
    store,
    talIvFixture,
    createEditor(talIvFixture),
  );
  await session.initialize();
  const active = session.getState().active!;
  await session.duplicate('Anderer Plan');
  const target = session.getState().active!;
  await session.open(active.id);
  vi.spyOn(store, 'load').mockResolvedValueOnce({
    ...target,
    revision: 'older-target-revision',
    plan: { ...createPlan(talIvFixture), dataVersion: 'older-target-data' },
  });

  await session.open(target.id);

  expect(session.getState()).toMatchObject({
    active,
    saveConflict: false,
    error: expect.stringContaining('Öffne ihn erneut'),
  });
  expect(await store.getLastOpened()).toBe(active.id);
  const depot = { initialStock: {}, inflowPerMinute: {}, cap: 55 };
  session.setDepot(depot);
  await session.flush();
  expect(await store.load(active.id)).toMatchObject({
    plan: { regions: [expect.objectContaining({ depot })] },
  });
  await session.open(target.id);
  expect(session.getState().active).toEqual(target);
});

it('preserves pipes on other sites when shrinking and restores the needed margin on redo', async () => {
  const [main, ...others] = fromPackSites(wuling);
  const editor = createEditor(main);
  const store = memoryStore();
  const session = createPlanSession(store, main, editor, others);
  const stop = session.watchEditor();
  await session.initialize();
  expect(session.setPipeMargin(4)).toBe(true);
  expect(
    editor.getState().execute({
      kind: 'draw-belt',
      medium: 'pipe',
      waypoints: [
        { x: 1, y: 35 },
        { x: -3, y: 35 },
      ],
    }),
  ).toBe(true);
  session.selectSite(others[0]!.site.id);
  expect(session.minimumPipeMargin()).toBe(3);
  expect(session.setPipeMargin(2)).toBe(false);
  expect(session.setPipeMargin(3)).toBe(true);
  editor.getState().undo();
  expect(session.setPipeMargin(0)).toBe(true);
  expect(JSON.parse(session.exportCurrent()!.contents)).not.toHaveProperty(
    'pipeMargin',
  );
  editor.getState().redo();
  expect(session.getState().pipeMargin).toBe(3);
  expect(editor.getState().getIssues().size).toBe(0);
  await session.flush();
  stop();
  const reopened = createPlanSession(store, main, createEditor(main), others);
  await reopened.initialize();
  expect(reopened.getState().pipeMargin).toBe(3);
  expect(reopened.minimumPipeMargin()).toBe(3);
  await reopened.create('Neu');
  expect(reopened.getState().pipeMargin).toBe(0);
  expect(reopened.getSite(main.site.id).fixture.site.pipeMargin ?? 0).toBe(0);
});

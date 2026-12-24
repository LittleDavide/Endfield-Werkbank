import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { talIvFixture } from '../../../packages/engine/data/fixtures/tal-iv-m1';
import {
  PlanWriteConflict,
  type ExpectedPlanRevision,
  type PlanStore,
  type StoredPlan,
} from '../storage/planStore';
import { createEditor } from '../editor/editor';
import { createPlanSession, type PlanSession } from './planSession';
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
  exportPlan,
  parsePlan,
  planSite,
  readPlan,
  updatePlanSite,
  type Plan,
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

it('offers a farm area only while an imported plan has something there', async () => {
  const [main, ...others] = fromPackSites(wuling);
  const farm = others.find(
    ({ site }) => site.id === 'wuling_agricultural_land',
  )!;
  const session = createPlanSession(
    memoryStore(),
    main,
    createEditor(main),
    others,
  );
  await session.initialize();
  const offered = () =>
    session.getFactorySites().map(({ fixture }) => fixture.site.id);
  expect(offered()).not.toContain(farm.site.id);

  await session.importFile(
    'Hof-Altplan.json',
    exportPlan(
      updatePlanSite(createPlan(main, others), farm, [
        { id: 'old', typeId: 'furnance_1', x: 25, y: 25, rotation: 0 },
      ]),
    ),
  );
  expect(offered()).toContain(farm.site.id);
  session.selectSite(farm.site.id);
  const { editor } = session.getSite();
  expect(editor.getState().getIssues().get('old')).toMatchObject({
    kind: 'unavailable',
  });

  editor.getState().selectEntity('old');
  expect(editor.getState().execute({ kind: 'delete-selection' })).toBe(true);
  // Still offered while it is open, gone once another area is shown.
  expect(offered()).toContain(farm.site.id);
  session.selectSite(main.site.id);
  expect(offered()).not.toContain(farm.site.id);
  session.selectSite(farm.site.id);
  expect(session.getState().siteId).toBe(main.site.id);
  await session.flush();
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

// Read once and never written: every variation below is a parsed copy.
const referencePlan = readFileSync(
  new URL(
    '../../../packages/engine/sim/fixtures/wuling-jingyu-hetonite.v2.json',
    import.meta.url,
  ),
  'utf8',
);
const AID = 'wuling_tianwangping_aid';

// The same sites as in the app: Tal IV first, then Wuling.
function openApp(store: PlanStore) {
  const [main, ...talSites] = fromPackSites(pack);
  return createPlanSession(store, main, createEditor(main), [
    ...talSites,
    ...fromPackSites(wuling),
  ]);
}

function editedReference(edit: (plan: Plan) => void) {
  const plan = JSON.parse(referencePlan) as Plan;
  edit(plan);
  return plan;
}

function aidEntities(plan: Plan) {
  return plan.regions[0]!.sites.find(({ id }) => id === AID)!.entities;
}

// What the reference file does not contain. Old bent belts are the one entity
// shape the importer rewrites, so they are given before and after.
function syntheticPlan(eventTags: string[], belts: 'old' | 'current') {
  return editedReference((plan) => {
    plan.eventTags = eventTags;
    plan.pipeMargin = 4;
    plan.transfers = [
      {
        id: 'synthetic-transfer',
        fromRegion: 'tal-iv',
        toRegion: 'wuling',
        itemId: 'item_originium_ore',
        perMinute: 2.5,
      },
    ];
    plan.regions.push({
      id: 'tal-iv',
      sites: [],
      depot: {
        initialStock: { item_iron_ore: 4 },
        inflowPerMinute: { item_originium_ore: 2.5 },
        cap: 200,
      },
    });
    const turn = { y: 50, rotation: 90 } as const;
    aidEntities(plan).push(
      {
        id: 'synthetic-unknown',
        typeId: 'synthetic_future_machine',
        x: 50,
        y: 50,
        rotation: 270,
        lanes: [{ from: 'W', to: 'N' }],
        config: {
          recipeId: 'synthetic_recipe',
          prefillInputsOnStart: false,
          portItems: { 'W:0': 'item_iron_ore' },
          portLimits: { 'N:1': 7.5 },
          reserve: { itemId: 'item_iron_ore', capacity: 30 },
          formation: 'T',
          submitToDepot: true,
          conduitOutletId: 'synthetic-outlet',
        },
      },
      belts === 'old'
        ? { ...turn, id: 'old-belt', typeId: 'belt_turn_ccw_1x1', x: 52 }
        : {
            ...turn,
            id: 'old-belt',
            typeId: 'belt_straight_1x1',
            x: 52,
            lanes: [{ from: 'E', to: 'S' }],
          },
      belts === 'old'
        ? { ...turn, id: 'old-pipe', typeId: 'pipe_turn_cw_1x1', x: 54 }
        : {
            ...turn,
            id: 'old-pipe',
            typeId: 'pipe_straight_1x1',
            x: 54,
            lanes: [{ from: 'S', to: 'E' }],
          },
    );
  });
}

// The importer also stamps the loaded data version and starts every site the
// file does not list with its fixed entities. No case here lists a Tal IV site.
function asImported(plan: Plan): Plan {
  const [main, ...talSites] = fromPackSites(pack);
  const sites = [main, ...talSites].map(({ site, fixedEntities }) => ({
    id: site.id,
    entities: fixedEntities,
  }));
  const listed = plan.regions.some(({ id }) => id === main.region.id);
  return {
    ...plan,
    dataVersion: currentDataVersion(main, [
      ...talSites,
      ...fromPackSites(wuling),
    ]),
    regions: listed
      ? plan.regions.map((region) =>
          region.id === main.region.id ? { ...region, sites } : region,
        )
      : [...plan.regions, { id: main.region.id, sites }],
  };
}

function firstDifference(
  actual: unknown,
  expected: unknown,
  path = 'plan',
): string | undefined {
  if (Object.is(actual, expected)) return;
  if (
    typeof actual !== 'object' ||
    typeof expected !== 'object' ||
    actual === null ||
    expected === null ||
    Array.isArray(actual) !== Array.isArray(expected)
  )
    return path;
  const left = actual as Record<string, unknown>;
  const right = expected as Record<string, unknown>;
  for (const key of new Set([...Object.keys(right), ...Object.keys(left)])) {
    if (!Object.hasOwn(left, key) || !Object.hasOwn(right, key))
      return `${path}.${key}`;
    const difference = firstDifference(left[key], right[key], `${path}.${key}`);
    if (difference) return difference;
  }
}

function expectSamePlan(actual: unknown, expected: Plan) {
  const difference = firstDifference(
    JSON.parse(JSON.stringify(actual)),
    JSON.parse(JSON.stringify(expected)),
  );
  // Without its own message Vitest cuts a long path off.
  expect(difference, `first differing field: ${difference}`).toBeUndefined();
}

function expectSameLayouts(session: PlanSession, expected: Plan) {
  for (const region of expected.regions)
    for (const site of region.sites)
      expect(
        session.getSite(site.id, region.id).editor.getState().layout.entities,
      ).toEqual(site.entities);
}

// A normal editor command on a site outside the main region.
function deleteSmelter(session: PlanSession) {
  const { getState: editor } = session.getSite(AID, 'wuling').editor;
  editor().selectEntity('cu-smelt');
  expect(editor().execute({ kind: 'delete-selection' })).toBe(true);
}

function withoutSmelter(plan: Plan) {
  const site = plan.regions[0]!.sites.find(({ id }) => id === AID)!;
  site.entities = site.entities.filter(({ id }) => id !== 'cu-smelt');
  return plan;
}

it.each([
  {
    name: 'the unchanged reference file',
    file: referencePlan,
    expected: () => asImported(JSON.parse(referencePlan) as Plan),
  },
  {
    name: 'synthetic cases, empty events',
    file: JSON.stringify(syntheticPlan([], 'old')),
    expected: () => asImported(syntheticPlan([], 'current')),
  },
  {
    name: 'synthetic cases, one event',
    file: JSON.stringify(syntheticPlan(['synthetic-event'], 'old')),
    expected: () => asImported(syntheticPlan(['synthetic-event'], 'current')),
  },
])('keeps $name through import, save and reopen', async (testCase) => {
  const expected = testCase.expected();
  const store = memoryStore();
  const first = openApp(store);
  await first.importFile('Altplan.json', testCase.file);
  expect(first.getState().error).toBeNull();
  expect(first.getState().notice).toMatch(/Spieldaten wurden aktualisiert/);

  const reopened = openApp(store);
  await reopened.initialize();
  const exported = reopened.exportCurrent()!.contents;
  expectSamePlan(JSON.parse(exported), expected);
  expect(reopened.getState()).toMatchObject({
    active: { name: 'Altplan' },
    error: null,
    notice: null,
    pipeMargin: expected.pipeMargin ?? 0,
    transfers: expected.transfers,
  });
  expect(reopened.getState().eventTags).toStrictEqual(expected.eventTags);
  expect(reopened.getState().depots).toEqual(
    Object.fromEntries(expected.regions.map(({ id, depot }) => [id, depot])),
  );
  expectSameLayouts(reopened, expected);
  for (const region of expected.regions)
    for (const site of region.sites)
      expect(
        reopened.getSite(site.id, region.id).editor.getState().eventTags,
      ).toStrictEqual(expected.eventTags);

  const elsewhere = openApp(memoryStore());
  await elsewhere.importFile('Altplan.json', exported);
  expect(elsewhere.exportCurrent()!.contents).toBe(exported);
});

it('keeps a layout edit on a Wuling site through autosave and reopen', async () => {
  vi.useFakeTimers();
  const store = memoryStore();
  const session = openApp(store);
  const stopSaving = session.watchEditor();
  await session.importFile(
    'Altplan.json',
    JSON.stringify(syntheticPlan([], 'old')),
  );
  const expected = withoutSmelter(asImported(syntheticPlan([], 'current')));

  deleteSmelter(session);
  await vi.advanceTimersByTimeAsync(500);
  stopSaving();

  const record = await store.load(session.getState().active!.id);
  expectSamePlan(record!.plan, expected);
  const reopened = openApp(store);
  await reopened.initialize();
  expectSamePlan(JSON.parse(reopened.exportCurrent()!.contents), expected);
  expectSameLayouts(reopened, expected);
});

it('keeps an unknown building selectable and removable after reopening', async () => {
  const store = memoryStore();
  await openApp(store).importFile(
    'Altplan.json',
    JSON.stringify(syntheticPlan([], 'old')),
  );
  const reopened = openApp(store);
  await reopened.initialize();
  const { getState: editor } = reopened.getSite(AID, 'wuling').editor;

  expect(editor().getIssues().get('synthetic-unknown')).toEqual({
    kind: 'unknown',
  });
  editor().selectAt({ x: 50, y: 50 });
  expect(editor().selectedIds).toEqual(['synthetic-unknown']);
  expect(editor().execute({ kind: 'delete-selection' })).toBe(true);
});

async function storedState(store: PlanStore) {
  return {
    records: await Promise.all(
      (await store.list()).map(({ id }) => store.load(id)),
    ),
    lastOpened: await store.getLastOpened(),
  };
}

async function importedReference() {
  const store = memoryStore();
  const session = openApp(store);
  await session.importFile('Altplan.json', referencePlan);
  return { store, session };
}

async function captureState(store: PlanStore, session: PlanSession) {
  return {
    active: session.getState().active,
    exported: session.exportCurrent()!.contents,
    layouts: session
      .getAllSites()
      .map(({ editor }) => editor.getState().layout),
    stored: await storedState(store),
  };
}

async function expectUnchanged(
  store: PlanStore,
  session: PlanSession,
  before: Awaited<ReturnType<typeof captureState>>,
) {
  const after = await captureState(store, session);
  expect(after).toEqual(before);
  // Reloading an editor with equal content would already be a change.
  after.layouts.forEach((layout, index) =>
    expect(layout).toBe(before.layouts[index]),
  );
}

it.each([
  {
    name: 'a truncated file',
    input: referencePlan.slice(0, referencePlan.length / 2),
    message: /kein gültiges JSON/,
  },
  {
    name: 'schema 1',
    input: JSON.stringify({
      ...(JSON.parse(referencePlan) as Plan),
      schemaVersion: 1,
    }),
    message: /Schema 1 werden nicht mehr unterstützt/,
  },
  {
    name: 'a later schema',
    input: JSON.stringify({
      ...(JSON.parse(referencePlan) as Plan),
      schemaVersion: 3,
    }),
    message: /Schema-Version 3 wird nicht unterstützt/,
  },
  {
    name: 'an invalid rotation',
    input: JSON.stringify(
      editedReference((plan) => {
        Object.assign(aidEntities(plan)[0]!, { rotation: 45 });
      }),
    ),
    message: /Feld regions\.0\.sites\.5\.entities\.0\.rotation/,
  },
  {
    name: 'a repeated entity ID',
    input: JSON.stringify(
      editedReference((plan) => {
        aidEntities(plan).push(aidEntities(plan)[1]!);
      }),
    ),
    message: /Entitäts-IDs müssen je Baufläche eindeutig sein/,
  },
  {
    name: 'a repeated site ID',
    input: JSON.stringify(
      editedReference((plan) => {
        const { sites } = plan.regions[0]!;
        sites.push(structuredClone(sites.find(({ id }) => id === AID)!));
      }),
    ),
    message: /Bauflächen-IDs müssen je Region eindeutig sein/,
  },
  {
    name: 'a repeated region ID',
    input: JSON.stringify(
      editedReference((plan) => {
        plan.regions.push(structuredClone(plan.regions[0]!));
      }),
    ),
    message: /Regions-IDs müssen eindeutig sein/,
  },
  {
    name: 'a transfer of an unknown item',
    input: JSON.stringify(
      editedReference((plan) => {
        plan.transfers = [
          {
            id: 'bad',
            fromRegion: 'tal-iv',
            toRegion: 'wuling',
            itemId: 'synthetic_item',
            perMinute: 1,
          },
        ];
      }),
    ),
    message: /beiden Regionen/,
  },
  {
    name: 'a second PAC on one site',
    input: JSON.stringify(
      editedReference((plan) => {
        const entities = aidEntities(plan);
        entities.push({ ...entities[0]!, id: 'second-pac', x: 50 });
      }),
    ),
    message: /darf pro Baufläche nur einmal vorkommen/,
  },
])(
  'keeps the active and stored plan when importing $name',
  async ({ input, message }) => {
    const { store, session } = await importedReference();
    const before = await captureState(store, session);
    const save = vi.spyOn(store, 'save');

    await session.importFile('Kaputt.json', input);

    expect(session.getState().error).toMatch(message);
    expect(save).not.toHaveBeenCalled();
    await expectUnchanged(store, session, before);
  },
);

it('keeps an unsaved edit when an import is rejected', async () => {
  vi.useFakeTimers();
  const { store, session } = await importedReference();
  const stopSaving = session.watchEditor();
  deleteSmelter(session);
  expect(session.getState().dirty).toBe(true);
  const before = await captureState(store, session);

  await session.importFile('Kaputt.json', '{');

  expect(session.getState().error).toMatch(/kein gültiges JSON/);
  expect(session.getState().dirty).toBe(true);
  await expectUnchanged(store, session, before);

  await vi.advanceTimersByTimeAsync(500);
  stopSaving();
  expect(session.getState().dirty).toBe(false);
  const expected = withoutSmelter(
    asImported(JSON.parse(referencePlan) as Plan),
  );
  const reopened = openApp(store);
  await reopened.initialize();
  expectSamePlan(JSON.parse(reopened.exportCurrent()!.contents), expected);
  expectSameLayouts(reopened, expected);
});

it('keeps the active plan and layouts when an imported copy cannot be saved', async () => {
  const { store, session } = await importedReference();
  const before = await captureState(store, session);
  // A copy that differs, so an early reload of the editors would show.
  const incoming = withoutSmelter(JSON.parse(referencePlan) as Plan);
  vi.spyOn(store, 'save').mockRejectedValueOnce(new Error('Speicher voll'));

  await session.importFile('Zweite Kopie.json', JSON.stringify(incoming));

  expect(session.getState().error).toBe('Speicher voll');
  await expectUnchanged(store, session, before);
});

import { eventRecipeGroups } from '../../../packages/engine/data/eventRecipes';
import { createStore } from 'zustand/vanilla';
import {
  createPlan,
  currentDataVersion,
  exportPlan,
  importPlan,
  planSite,
  readPlan,
  updatePlanDepot,
  updatePlanSite,
  withPipeMargin,
  type Plan,
} from '../../../packages/engine/data/plan';
import {
  PlanWriteConflict,
  type PlanStore,
  type PlanSummary,
  type StoredPlan,
} from '../storage/planStore';
import {
  depotSettingsSchema,
  sameDepotSettings,
  type DepotSettings,
} from '../../../packages/engine/data/depotSettings';
import {
  pipeMarginSchema,
  type PlannerFixture,
} from '../../../packages/engine/data/schema';
import {
  transferableItems,
  transfersSchema,
  validateTransferItems,
  type PlanTransfer,
} from '../../../packages/engine/data/transfers';
import { createEditor, type PlannerEditor } from '../editor/editor';

const AUTOSAVE_MS = 500;
const DEFAULT_NAME = 'Mein Plan';

interface PlanSessionState {
  pipeMargin: number;
  eventTags?: readonly string[];
  plans: PlanSummary[];
  active: PlanSummary | null;
  busy: boolean;
  dirty: boolean;
  saveConflict: boolean;
  error: string | null;
  notice: string | null;
  depot: DepotSettings | undefined;
  depots: Record<string, DepotSettings | undefined>;
  transfers: PlanTransfer[];
  canUndoTransfer: boolean;
  canRedoTransfer: boolean;
  regionId: string;
  siteId: string;
}

export function createPlanSession(
  store: PlanStore,
  fixture: PlannerFixture,
  editor: PlannerEditor,
  additionalSites: readonly PlannerFixture[] = [],
) {
  const allSites = [
    { fixture, editor },
    ...additionalSites.map((fixture) => ({
      fixture,
      editor: createEditor(fixture),
    })),
  ];
  const eventGroups = eventRecipeGroups([fixture, ...additionalSites]);
  const regions = new Map<string, Map<string, (typeof allSites)[number]>>();
  for (const site of allSites) {
    const { region, site: bounds } = site.fixture;
    let sites = regions.get(region.id);
    if (!sites) {
      sites = new Map();
      regions.set(region.id, sites);
    }
    sites.set(bounds.id, site);
  }
  for (const sites of regions.values()) {
    const editors = [...sites.values()].map(({ editor }) => editor);
    for (const editor of editors)
      editor
        .getState()
        .setRegionPeers(editors.filter((peer) => peer !== editor));
  }
  const lastSites = new Map<string, string>();
  const state = createStore<PlanSessionState>(() => ({
    pipeMargin: 0,
    plans: [],
    active: null,
    busy: false,
    dirty: false,
    saveConflict: false,
    error: null,
    notice: null,
    depot: undefined,
    depots: {},
    transfers: [],
    canUndoTransfer: false,
    canRedoTransfer: false,
    regionId: fixture.region.id,
    siteId: fixture.site.id,
  }));
  let current: StoredPlan | undefined;
  // Capture the last committed revision separately from snapshots queued by the editor.
  let currentRevision: string | undefined;
  let pending: StoredPlan | undefined;
  let writing: Promise<void> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let replacing = false;
  let initialization: Promise<void> | undefined;
  const pastTransfers: PlanTransfer[][] = [];
  const futureTransfers: PlanTransfer[][] = [];
  const models = [fixture, ...additionalSites];
  const dataVersion = currentDataVersion(fixture, additionalSites);
  const updateNotice =
    'Die Spieldaten wurden aktualisiert. Prüfe markierte Gebäude im Inspektor.';

  function report(error: unknown) {
    if (error instanceof PlanWriteConflict) {
      if (error.planId === current?.id) {
        state.setState({
          saveConflict: true,
          error:
            'Dieser Plan wurde auf einem anderen Gerät oder in einem anderen Tab geändert oder gelöscht. Exportiere deinen Stand als JSON, bevor du neu lädst.',
        });
      } else {
        state.setState({
          error:
            'Der ausgewählte Plan wurde auf einem anderen Gerät oder in einem anderen Tab geändert oder gelöscht. Öffne ihn erneut.',
        });
      }
      return;
    }
    state.setState({
      error:
        error instanceof Error
          ? error.message
          : 'Der Plan konnte nicht verarbeitet werden.',
    });
  }

  function persistPending(): Promise<void> {
    clearTimeout(timer);
    if (writing) return writing.then(persistPending);
    if (!pending) return Promise.resolve();
    if (state.getState().saveConflict)
      return Promise.reject(new PlanWriteConflict(pending.id));
    const record = pending;
    pending = undefined;
    writing = store
      .save(record, currentRevision)
      .then((revision) => {
        currentRevision = revision;
        if (!pending) state.setState({ dirty: false });
      })
      .catch((error: unknown) => {
        pending ??= record;
        throw error;
      })
      .finally(() => {
        writing = undefined;
      });
    return writing;
  }

  function flush() {
    return persistPending().catch(report);
  }

  function queueSave(entry: StoredPlan) {
    current = pending = entry;
    state.setState({ dirty: true });
    clearTimeout(timer);
    timer = setTimeout(() => {
      void flush();
    }, AUTOSAVE_MS);
  }

  function applyPipeMargin(margin: number) {
    for (const site of allSites) {
      const model = withPipeMargin(site.fixture, margin);
      if (model === site.fixture) continue;
      site.fixture = model;
      site.editor.setState({ site: model.site });
    }
  }

  function minimumPipeMargin() {
    return Math.max(
      ...allSites.map(({ editor, fixture }) =>
        editor.getState().requiredPipeMargin(fixture.site.pipeMargin ?? 0),
      ),
    );
  }

  // Undo may restore a deleted route after the user has shrunk the margin.
  let largestMargin = 0;
  function setPipeMargin(value: number) {
    if (!current || state.getState().busy) return false;
    const margin = pipeMarginSchema.parse(value);
    const previous = state.getState().pipeMargin;
    if (margin === previous) return true;
    if (margin < previous && minimumPipeMargin() > margin) return false;
    const plan = { ...current.plan };
    if (margin) plan.pipeMargin = margin;
    else delete plan.pipeMargin;
    largestMargin = Math.max(largestMargin, margin);
    applyPipeMargin(margin);
    queueSave({ ...current, plan });
    state.setState({ pipeMargin: margin });
    return true;
  }

  function watchEditor() {
    const unsubscribes = allSites.map((site) =>
      site.editor.subscribe((next, previous) => {
        if (
          !current ||
          replacing ||
          next.layout.entities === previous.layout.entities
        )
          return;
        const margin = state.getState().pipeMargin;
        if (margin < largestMargin && next.getIssues().size) {
          const restored = next.requiredPipeMargin(largestMargin);
          if (restored > margin) setPipeMargin(restored);
        }
        queueSave({
          ...current,
          plan: updatePlanSite(
            current.plan,
            site.fixture,
            next.layout.entities,
          ),
        });
      }),
    );
    return () => unsubscribes.forEach((unsubscribe) => unsubscribe());
  }

  async function run(action: () => Promise<void>) {
    if (state.getState().busy) return;
    state.setState({ busy: true, error: null });
    try {
      await action();
    } catch (error) {
      report(error);
    } finally {
      state.setState({ busy: false });
    }
  }

  async function load(id: string): Promise<StoredPlan> {
    const entry = await store.load(id);
    if (!entry) throw new Error('Dieser Plan wurde nicht gefunden.');
    const plan = readPlan(entry.plan, fixture, additionalSites);
    const siteCount = (plan: Plan) =>
      plan.regions.reduce((count, { sites }) => count + sites.length, 0);
    const normalized = { ...entry, plan };
    if (
      !store.shared &&
      plan.dataVersion === dataVersion &&
      siteCount(plan) !== siteCount(entry.plan as Plan)
    )
      normalized.revision = await store.save(normalized, entry.revision);
    return normalized;
  }

  function busiestImportedSite(plan: Plan) {
    let best: { regionId: string; siteId: string } | undefined;
    let highestCount = 0;
    for (const region of plan.regions) {
      for (const site of region.sites) {
        const model = regions.get(region.id)?.get(site.id)?.fixture;
        if (!model || model.site.factoryPlanning === false) continue;
        const fixed = new Set(model.fixedEntities.map(({ id }) => id));
        const count = site.entities.filter(({ id }) => !fixed.has(id)).length;
        if (count > highestCount) {
          highestCount = count;
          best = { regionId: region.id, siteId: site.id };
        }
      }
    }
    return best;
  }

  function activate(
    entry: StoredPlan | undefined,
    updated = false,
    location = { regionId: fixture.region.id, siteId: fixture.site.id },
  ) {
    replacing = true;
    try {
      largestMargin = entry?.plan.pipeMargin ?? 0;
      applyPipeMargin(largestMargin);
      for (const site of allSites) {
        site.editor.setState({ eventTags: entry?.plan.eventTags });
        site.editor
          .getState()
          .replaceLayout(
            entry
              ? planSite(entry.plan, site.fixture).entities
              : site.fixture.fixedEntities,
          );
      }
      current = entry;
      currentRevision = entry?.revision;
      lastSites.clear();
      pastTransfers.length = 0;
      futureTransfers.length = 0;
      const depots = Object.fromEntries(
        (entry?.plan.regions ?? []).map(({ id, depot }) => [id, depot]),
      );
      state.setState({
        active: entry ? summary(entry) : null,
        pipeMargin: largestMargin,
        dirty: false,
        saveConflict: false,
        notice: updated ? updateNotice : null,
        ...location,
        depot: depots[location.regionId],
        depots,
        transfers: entry?.plan.transfers ?? [],
        eventTags: entry?.plan.eventTags,
        canUndoTransfer: false,
        canRedoTransfer: false,
      });
    } finally {
      replacing = false;
    }
  }

  function applyTransfers(transfers: PlanTransfer[]) {
    if (!current) return false;
    queueSave({ ...current, plan: { ...current.plan, transfers } });
    state.setState({
      transfers,
      canUndoTransfer: pastTransfers.length > 0,
      canRedoTransfer: futureTransfers.length > 0,
    });
    return true;
  }

  function changeTransfers(transfers: PlanTransfer[]) {
    if (!current || state.getState().busy) return false;
    const checked = transfersSchema.parse(transfers);
    validateTransferItems(checked, models);
    pastTransfers.push(current.plan.transfers);
    futureTransfers.length = 0;
    return applyTransfers(checked);
  }

  async function openRecord(
    entry: StoredPlan,
    updatedOnImport = false,
    location?: { regionId: string; siteId: string },
  ) {
    const updated = entry.plan.dataVersion !== dataVersion;
    if (updated) {
      entry = { ...entry, plan: { ...entry.plan, dataVersion } };
      if (!store.shared)
        entry.revision = await store.save(entry, entry.revision);
    }
    await store.setLastOpened(entry.id);
    activate(entry, updated || updatedOnImport, location);
  }

  async function createRecord(name: string, plan: Plan) {
    const entry: StoredPlan = {
      id: crypto.randomUUID(),
      name: cleanName(name),
      plan,
    };
    entry.revision = await store.save(entry, null);
    state.setState(({ plans }) => ({ plans: [...plans, summary(entry)] }));
    return entry;
  }

  // An area without factory planning is only offered while it holds more than it
  // started with, so that an imported plan can be repaired.
  function isOffered({ fixture, editor }: (typeof allSites)[number]) {
    if (fixture.site.factoryPlanning !== false) return true;
    const current = state.getState();
    if (
      fixture.region.id === current.regionId &&
      fixture.site.id === current.siteId
    )
      return true;
    const fixed = new Set(fixture.fixedEntities.map(({ id }) => id));
    return editor.getState().layout.entities.some(({ id }) => !fixed.has(id));
  }

  function activateSite(regionId: string, siteId: string) {
    const currentSite = state.getState();
    const target = regions.get(regionId)?.get(siteId);
    if (
      !current ||
      currentSite.busy ||
      !target ||
      !isOffered(target) ||
      (currentSite.regionId === regionId && currentSite.siteId === siteId)
    )
      return;
    const previous = regions
      .get(currentSite.regionId)!
      .get(currentSite.siteId)!;
    target.editor.setState({ clipboard: previous.editor.getState().clipboard });
    lastSites.set(currentSite.regionId, currentSite.siteId);
    state.setState({
      regionId,
      siteId,
      depot: current.plan.regions.find(({ id }) => id === regionId)?.depot,
    });
  }

  function initialize() {
    const createDefault = () =>
      createRecord(DEFAULT_NAME, createPlan(fixture, additionalSites));
    initialization ??= run(async () => {
      const plans = await store.list();
      state.setState({ plans });
      const lastOpened = await store.getLastOpened();
      const selected = plans.find(({ id }) => id === lastOpened) ?? plans[0];
      if (selected) {
        try {
          const entry = await load(selected.id);
          await openRecord(
            entry,
            false,
            store.shared ? busiestImportedSite(entry.plan) : undefined,
          );
          return;
        } catch (error) {
          if (store.shared) throw error;
          await openRecord(await createDefault());
          const reason = error instanceof Error ? error.message : String(error);
          report(
            new Error(
              `„${selected.name}“ konnte nicht geöffnet werden. ${reason} Ein neuer Plan wurde geöffnet.`,
            ),
          );
          return;
        }
      }
      if (!store.shared) await openRecord(await createDefault());
    });
    return initialization;
  }

  return {
    ...state,
    watchEditor,
    setPipeMargin,
    minimumPipeMargin,
    eventGroups,
    setEventTags(eventTags: readonly string[] | undefined) {
      if (!current || state.getState().busy) return;
      const plan = { ...current.plan };
      if (eventTags === undefined) delete plan.eventTags;
      else plan.eventTags = [...eventTags];
      queueSave({ ...current, plan });
      for (const { editor } of allSites)
        editor.setState({ eventTags: plan.eventTags });
      state.setState({ eventTags: plan.eventTags });
    },
    getFactorySites: (regionId = state.getState().regionId) =>
      [...(regions.get(regionId)?.values() ?? [])].filter(isOffered),
    getAllSites: () => allSites,
    getSite: (
      id = state.getState().siteId,
      regionId = state.getState().regionId,
    ) => regions.get(regionId)!.get(id)!,
    selectRegion(id: string) {
      const sites = regions.get(id);
      const last = sites?.get(lastSites.get(id) ?? '');
      const siteId =
        last && isOffered(last)
          ? last.fixture.site.id
          : sites?.keys().next().value;
      if (siteId) activateSite(id, siteId);
    },
    selectSite(id: string, regionId = state.getState().regionId) {
      activateSite(regionId, id);
    },
    setDepot(settings: DepotSettings) {
      if (!current || state.getState().busy) return false;
      const depot = depotSettingsSchema.parse(settings);
      if (sameDepotSettings(state.getState().depot, depot)) return false;
      queueSave({
        ...current,
        plan: updatePlanDepot(current.plan, state.getState().regionId, depot),
      });
      state.setState(({ regionId, depots }) => ({
        depot,
        depots: { ...depots, [regionId]: depot },
      }));
      return true;
    },
    getTransferItems(fromRegion: string, toRegion: string) {
      const modelFor = (id: string) =>
        regions.get(id)?.values().next().value?.fixture;
      return transferableItems(modelFor(fromRegion), modelFor(toRegion));
    },
    saveTransfer(transfer: PlanTransfer) {
      const existing = state.getState().transfers;
      const index = existing.findIndex(({ id }) => id === transfer.id);
      const before = existing[index];
      if (
        before &&
        before.fromRegion === transfer.fromRegion &&
        before.toRegion === transfer.toRegion &&
        before.itemId === transfer.itemId &&
        before.perMinute === transfer.perMinute
      )
        return false;
      return changeTransfers(
        index < 0 ? [...existing, transfer] : existing.with(index, transfer),
      );
    },
    deleteTransfer(id: string) {
      const { transfers } = state.getState();
      return (
        transfers.some((entry) => entry.id === id) &&
        changeTransfers(transfers.filter((entry) => entry.id !== id))
      );
    },
    undoTransfer() {
      if (!current || state.getState().busy) return false;
      const previous = pastTransfers.pop();
      if (!previous) return false;
      futureTransfers.push(current.plan.transfers);
      return applyTransfers(previous);
    },
    redoTransfer() {
      if (!current || state.getState().busy) return false;
      const next = futureTransfers.pop();
      if (!next) return false;
      pastTransfers.push(current.plan.transfers);
      return applyTransfers(next);
    },
    flush,
    initialize,
    shared: !!store.shared,
    async refreshPlans() {
      const before = state.getState().plans;
      try {
        const plans = await store.list();
        if (before === state.getState().plans && !state.getState().busy)
          state.setState({ plans });
      } catch (error) {
        report(error);
      }
    },
    listLocalBackups: () => store.listLocalBackups?.() ?? Promise.resolve([]),
    async exportLocalBackup(id: string) {
      const entry = await store.loadLocalBackup?.(id);
      if (!entry) throw new Error('Dieser Plan wurde nicht gefunden.');
      return {
        name: entry.name,
        contents: exportPlan(readPlan(entry.plan, fixture, additionalSites)),
      };
    },
    open: (id: string) =>
      run(async () => {
        if (current?.id === id) return;
        await persistPending();
        const entry = await load(id);
        await openRecord(
          entry,
          false,
          store.shared ? busiestImportedSite(entry.plan) : undefined,
        );
      }),
    create: (name: string) =>
      run(async () => {
        await persistPending();
        await openRecord(
          await createRecord(name, createPlan(fixture, additionalSites)),
        );
      }),
    rename: (name: string) =>
      run(async () => {
        if (!current) return;
        await persistPending();
        const entry = { ...current, name: cleanName(name) };
        currentRevision = await store.save(entry, currentRevision);
        current = entry;
        state.setState(({ plans }) => ({
          active: summary(entry),
          plans: plans.map((plan) =>
            plan.id === entry.id ? summary(entry) : plan,
          ),
        }));
      }),
    duplicate: (name: string) =>
      run(async () => {
        if (!current) return;
        await persistPending();
        await openRecord(await createRecord(name, current.plan));
      }),
    deleteCurrent: () =>
      run(async () => {
        if (!current) return;
        await persistPending();
        const id = current.id;
        const other = (
          store.shared ? await store.list() : state.getState().plans
        ).find((plan) => plan.id !== id);
        let next: StoredPlan | undefined;
        if (other) {
          try {
            next = await load(other.id);
          } catch (error) {
            if (error instanceof PlanWriteConflict) throw error;
          }
        }
        await store.delete(id, currentRevision);
        state.setState(({ plans }) => ({
          plans: plans.filter((plan) => plan.id !== id),
        }));
        if (store.shared && !next) {
          activate(undefined);
          return;
        }
        try {
          await openRecord(
            next ??
              (await createRecord(
                DEFAULT_NAME,
                createPlan(fixture, additionalSites),
              )),
          );
        } catch (error) {
          activate(undefined);
          throw new Error(
            'Der Plan wurde gelöscht, aber es konnte kein anderer Plan geöffnet werden. Wähle im Planmenü einen Plan aus oder erstelle einen neuen.',
            { cause: error },
          );
        }
      }),
    async importFile(filename: string, contents: string) {
      // Do not drop an import selected while the saved plans are loading.
      await initialize();
      await run(async () => {
        const plan = importPlan(contents, fixture, additionalSites);
        const name =
          filename.replace(/\.json$/i, '').trim() || 'Importierter Plan';
        await persistPending();
        await openRecord(
          await createRecord(name, { ...plan, dataVersion }),
          plan.dataVersion !== dataVersion,
          busiestImportedSite(plan),
        );
      });
    },
    exportCurrent: () =>
      current && { name: current.name, contents: exportPlan(current.plan) },
    calculationSource: () => current,
    async saveCalculationVariant(source: StoredPlan, proposal: Plan) {
      let variant: StoredPlan | undefined;
      await run(async () => {
        if (current?.id !== source.id || current.plan !== source.plan)
          throw new Error(
            'Der Ausgangsplan hat sich geändert. Berechne den Vorschlag erneut.',
          );
        const checked = importPlan(
          exportPlan(proposal),
          fixture,
          additionalSites,
        );
        await persistPending();
        variant = await createRecord(
          `${source.name} – Fabrikvorschlag`,
          checked,
        );
        await openRecord(variant);
      });
      return (
        variant !== undefined && state.getState().active?.id === variant.id
      );
    },
    report,
    clearError: () => state.setState({ error: null }),
    clearNotice: () => state.setState({ notice: null }),
  };
}

function summary({ id, name }: StoredPlan): PlanSummary {
  return { id, name };
}

function cleanName(name: string) {
  const trimmed = name.trim();
  if (!trimmed) throw new Error('Gib einen Namen für den Plan ein.');
  return trimmed;
}

export type PlanSession = ReturnType<typeof createPlanSession>;

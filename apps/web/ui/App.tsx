import { buildingName } from './localization/buildingName';
import { regionName as displayRegionName } from './localization/regionName';
import { siteName as displaySiteName } from './localization/siteName';
import { useCallback, useEffect, useState } from 'react';
import { useStore } from 'zustand';
import type { fromPackSites } from '../../../packages/engine/data/fromPack';
import type { PlanStore } from '../storage/planStore';
import type { Cell } from '../../../packages/engine/domain/geometry';
import { createEditor } from '../editor/editor';
import { createSimulationRunner } from '../workers/runner';
import type {
  WorkerResponse,
  WorkerTransport,
} from '../workers/workerProtocol';
import type { CanvasView } from './canvasControls';
import { DepotDialog } from './DepotDialog';
import { FactoryCalculator } from './FactoryCalculator';
import { Inspector } from './Inspector';
import { useLocale } from './localization/LocaleProvider';
import { localizedSimulationMessage } from './localization/appDiagnostic';
import { WorkbenchNavigation } from './WorkbenchNavigation';
import { TouchSheet, useTouchWorkbench } from './TouchSheet';
import { Palette } from './Palette';
import { PlannerCanvas } from './PlannerCanvas';
import { PlanMenu, PlanStatus } from './PlanMenu';
import { createPlanSession } from './planSession';
import { ShortcutHelp } from './ShortcutHelp';
import { connectSimulation, simulationSites } from './simulationConnection';
import { SimulationControls } from './SimulationControls';
import { StressControls } from './StressControls';
import { TransfersDialog } from './TransfersDialog';

function createSimulationWorker(): WorkerTransport {
  const worker = new Worker(new URL('../workers/worker.ts', import.meta.url), {
    type: 'module',
  });
  return {
    postMessage: (message) => worker.postMessage(message),
    subscribe(listener, onError) {
      worker.onmessage = (event: MessageEvent<WorkerResponse>) =>
        listener(event.data);
      worker.onerror = (event) => {
        event.preventDefault();
        onError(
          'Vorspulen fehlgeschlagen. Der Simulationsstand bleibt erhalten.',
        );
      };
      worker.onmessageerror = () =>
        onError('Die Simulation konnte nicht übertragen werden.');
    },
    terminate: () => worker.terminate(),
  };
}

export function App({
  planStore,
  regionModels,
}: {
  planStore: PlanStore;
  regionModels: ReturnType<typeof fromPackSites>[];
}) {
  const [firstRegion, ...otherRegions] = regionModels;
  if (!firstRegion) throw new Error('Kein regionales Datenpaket vorhanden.');
  const [mainSite, ...subSites] = firstRegion;
  const otherSites = [...subSites, ...otherRegions.flat()];
  const regionOptions = regionModels.map(([{ region }]) => region);

  const { language, t } = useLocale();
  const mobile = useTouchWorkbench();
  const [mobileControlsOpen, setMobileControlsOpen] = useState(false);
  const [plans] = useState(() =>
    createPlanSession(planStore, mainSite, createEditor(mainSite), otherSites),
  );
  const [views] = useState(() => new Map<string, CanvasView>());
  const siteId = useStore(plans, (state) => state.siteId);
  const regionId = useStore(plans, (state) => state.regionId);
  const transfers = useStore(plans, (state) => state.transfers);
  const { editor } = plans.getSite(siteId, regionId);
  const fixture = useStore(
    plans,
    (state) => plans.getSite(state.siteId, state.regionId).fixture,
  );
  const siteOptions = plans
    .getFactorySites(regionId)
    .map(({ fixture }) => fixture.site);
  const [runner] = useState(() =>
    createSimulationRunner(
      simulationSites(plans),
      {},
      {
        request: (callback) => window.requestAnimationFrame(callback),
        cancel: (frame) => window.cancelAnimationFrame(frame),
      },
      createSimulationWorker,
    ),
  );
  const [simulationNotice, setSimulationNotice] = useState<string | null>(null);
  const active = useStore(plans, (state) => state.active);
  const busy = useStore(plans, (state) => state.busy);
  const canEdit = useCallback(() => !plans.getState().busy, [plans]);
  useEffect(() => {
    const disconnect = plans.watchEditor();
    let noticeTimer: number | undefined;
    let pausedInBackground = false;
    function notify(message: string) {
      window.clearTimeout(noticeTimer);
      setSimulationNotice(message);
      noticeTimer = window.setTimeout(() => setSimulationNotice(null), 2600);
    }
    const disconnectSimulation = connectSimulation(runner, plans, notify);
    void plans.initialize();
    const flush = () => {
      void plans.flush();
    };
    function warnBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    function updateUnloadWarning(dirty: boolean) {
      if (dirty) window.addEventListener('beforeunload', warnBeforeUnload);
      else window.removeEventListener('beforeunload', warnBeforeUnload);
    }
    // The editor marks the plan dirty synchronously. Don't wait for a render
    // before protecting an immediate reload after that edit.
    const unsubscribeSave = plans.subscribe(({ dirty }, previous) => {
      if (dirty !== previous.dirty) updateUnloadWarning(dirty);
    });
    updateUnloadWarning(plans.getState().dirty);

    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        flush();
        if (runner.snapshot().running) {
          runner.pause();
          pausedInBackground = true;
        }
      } else if (pausedInBackground) {
        pausedInBackground = false;
        notify('Simulation pausiert');
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', flush);
    return () => {
      disconnect();
      disconnectSimulation();
      unsubscribeSave();
      updateUnloadWarning(false);
      runner.cancelFastForward();
      window.clearTimeout(noticeTimer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', flush);
    };
  }, [plans, runner]);
  const [cursor, setCursor] = useState<Cell | null>(null);
  const {
    usedCoreCells,
    totalCoreCells,
    buildingCount,
    logisticsCount,
    pipeCells,
    pipeDevices,
  } = useStore(editor, (state) => state.getStats());
  const unpowered = useStore(
    editor,
    (state) => state.getPowerCoverage().unpowered.size,
  );
  const issueCount = useStore(editor, (state) => state.getIssues().size);
  const limitSummary = useStore(editor, (state) =>
    state
      .getBuildLimits()
      .map(
        ({ typeId, name, used, limit, scope }) =>
          `${buildingName({ id: typeId, name }, language)} ${used}/${limit}${
            scope === 'region'
              ? language === 'de'
                ? ' (Region)'
                : ' (region)'
              : ''
          }`,
      )
      .join(' · '),
  );
  const onCursorCell = useCallback((cell: Cell | null) => {
    setCursor((previous) =>
      previous?.x === cell?.x && previous?.y === cell?.y ? previous : cell,
    );
  }, []);

  const navigation = (
    <WorkbenchNavigation
      machine={fixture.buildings.find(
        (building) =>
          building.recipes?.length && building.icon.kind === 'asset',
      )}
    />
  );
  const actions = (
    <div className="toolbar-actions" id="toolbar-actions">
      <FactoryCalculator runner={runner} disabled={busy || !active} />
      <DepotDialog
        key={regionId}
        items={(fixture.items ?? []).filter(
          ({ id, transport }) =>
            transport === 'belt' ||
            fixture.buildings.some(({ fluidDepot }) => fluidDepot) ||
            transfers.some(
              ({ itemId, fromRegion, toRegion }) =>
                itemId === id &&
                (fromRegion === regionId || toRegion === regionId),
            ),
        )}
        plans={plans}
        runner={runner}
        disabled={busy || !active}
      />
      <TransfersDialog
        plans={plans}
        regions={regionOptions}
        disabled={busy || !active}
      />
      {!mobile && <ShortcutHelp />}
    </div>
  );
  const simulation = (
    <div className="toolbar-simulation" id="toolbar-simulation">
      <SimulationControls
        runner={runner}
        disabled={busy || !active}
        selectEntities={(regionId, siteId, ids, focus) => {
          setMobileControlsOpen(false);
          plans.selectSite(siteId, regionId);
          plans
            .getSite(siteId, regionId)
            .editor.getState()
            .selectEntities(ids, focus);
        }}
      />
      {!mobile && <PlanStatus session={plans} />}
      {import.meta.env.DEV && !mobile && (
        <StressControls editor={editor} disabled={busy || !active} />
      )}
    </div>
  );
  const stats = (
    <footer className="status-bar">
      <span className="status-cursor" data-testid="status-cursor">
        X {cursor?.x ?? '–'} · Y {cursor?.y ?? '–'}
      </span>
      <span data-testid="status-core">
        {t.appCoreTiles} {usedCoreCells} / {totalCoreCells}
      </span>
      <span>
        <span data-testid="status-buildings">
          {t.buildings} {buildingCount}
        </span>
        {' · '}
        <span data-testid="status-logistics">
          {t.appLogistics} {logisticsCount}
        </span>
      </span>
      <span data-testid="status-power">
        {t.unpoweredBuildings} {unpowered}
      </span>
      {fixture.logistics?.pipeSecondsPerCell !== undefined && (
        <span data-testid="status-pipes">
          {t.appPipeTiles} {pipeCells} · {t.appPipeDevices} {pipeDevices} /{' '}
          {fixture.site.pipeLimit ?? '∞'}
        </span>
      )}
      {limitSummary && (
        <span
          data-testid="status-build-limits"
          title={
            language === 'de'
              ? 'Limits bei vollem Ausbau'
              : 'Limits at full expansion'
          }
        >
          {limitSummary}
        </span>
      )}
      {issueCount > 0 && (
        <span data-testid="status-build-issues">
          {language === 'de' ? 'Bauverstösse' : 'Build violations'}:{' '}
          {issueCount}
        </span>
      )}
      {!mobile && <span>{t.appPanHint}</span>}
    </footer>
  );
  const overlay = useStore(editor, (state) => state.powerOverlay);
  return (
    <div className="planner" data-touch={mobile}>
      <header className="toolbar">
        {!mobile && navigation}
        <div className="toolbar-main">
          {!mobile && (
            <h1 aria-label="Endfield Factory Planner">Factory Planner</h1>
          )}
          <div className="site-picker">
            <PlanMenu session={plans} />
            <label>
              {!mobile && t.region}
              <select
                disabled={busy || !active}
                aria-label={t.region}
                data-testid="region-select"
                value={regionId}
                onChange={(event) =>
                  plans.selectRegion(event.currentTarget.value)
                }
              >
                {regionOptions.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {displayRegionName(id, name, language)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {!mobile && t.site}
              <select
                disabled={busy || !active}
                aria-label={t.site}
                data-testid="site-select"
                value={siteId}
                onChange={(event) =>
                  plans.selectSite(event.currentTarget.value)
                }
              >
                {siteOptions.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {displaySiteName(id, name, language)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {mobile ? (
            <button
              className="panel-button"
              type="button"
              aria-haspopup="dialog"
              onClick={() => setMobileControlsOpen(true)}
            >
              {t.mobileControls}
            </button>
          ) : (
            actions
          )}
        </div>
        {mobile ? (
          <>
            <PlanStatus session={plans} />
            <TouchSheet
              title={t.mobileControls}
              open={mobileControlsOpen}
              onDismiss={() => setMobileControlsOpen(false)}
            >
              {navigation}
              {actions}
              {simulation}
              <button
                type="button"
                className="panel-button"
                aria-pressed={overlay}
                onClick={() => editor.getState().togglePowerOverlay()}
              >
                {t.mobilePower} {overlay ? '✓' : ''}
              </button>
              {stats}
              <p>{t.mobileHelp}</p>
            </TouchSheet>
          </>
        ) : (
          simulation
        )}
      </header>

      <div className="planner-body">
        {!mobile && <Palette fixture={fixture} editor={editor} />}
        <main className="workspace" aria-label={t.workspace}>
          {active ? (
            <PlannerCanvas
              mobile={mobile}
              editingDisabled={busy}
              key={JSON.stringify([active.id, regionId, siteId])}
              viewId={JSON.stringify([active.id, regionId, siteId])}
              views={views}
              fixture={fixture}
              editor={editor}
              runner={runner}
              onCursorCell={onCursorCell}
              canEdit={canEdit}
            />
          ) : (
            <p className="stage-empty">
              {busy ? t.appLoadingPlan : t.appNoPlan}
            </p>
          )}
          {!mobile && (
            <Inspector
              fixture={fixture}
              editor={editor}
              runner={runner}
              editingDisabled={busy}
            />
          )}
          {simulationNotice && (
            <p className="simulation-notice" role="status">
              {localizedSimulationMessage(simulationNotice, language)}
            </p>
          )}
        </main>
      </div>
      {!mobile && stats}
    </div>
  );
}

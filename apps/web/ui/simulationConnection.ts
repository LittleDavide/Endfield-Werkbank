import { selectFixtureEventRecipes } from '../../../packages/engine/data/eventRecipes';
import type { SimulationRunner } from '../workers/runner';
import type { PlanSession } from './planSession';

export function simulationSites(plans: PlanSession) {
  const { eventTags } = plans.getState();
  return plans.getAllSites().map(({ editor, fixture }) => ({
    model: selectFixtureEventRecipes(fixture, eventTags),
    entities: editor.getState().layout.entities,
  }));
}

export function connectSimulation(
  runner: SimulationRunner,
  plans: PlanSession,
  notify: (message: string) => void,
) {
  function reset(message?: string) {
    const { depots, transfers } = plans.getState();
    const { started, fastForward } = runner.snapshot();
    runner.reset(simulationSites(plans), {
      regions: Object.fromEntries(
        Object.entries(depots).map(([id, depot]) => [
          id,
          {
            depot: depot?.initialStock,
            depotCap: depot?.cap,
            inflowPerMinute: depot?.inflowPerMinute,
          },
        ]),
      ),
      transfers,
    });
    if (message && (started || fastForward)) notify(message);
  }
  reset();
  runner.viewSite(plans.getState().siteId, plans.getState().regionId);
  const unwatchLayouts = plans.getAllSites().map(({ editor }) =>
    editor.subscribe((next, previous) => {
      if (
        next.layout.entities !== previous.layout.entities &&
        !plans.getState().busy
      )
        reset('Layout geändert – Simulation zurückgesetzt');
    }),
  );
  const unwatchPlan = plans.subscribe((next, previous) => {
    if (next.active?.id !== previous.active?.id) reset();
    else if (next.pipeMargin !== previous.pipeMargin)
      reset('Layout geändert – Simulation zurückgesetzt');
    else if (next.eventTags !== previous.eventTags)
      reset('Event-Auswahl geändert – Simulation zurückgesetzt');
    else if (next.depots !== previous.depots)
      reset('Depot geändert – Simulation zurückgesetzt');
    else if (next.transfers !== previous.transfers)
      reset('Transfer geändert – Simulation zurückgesetzt');
    if (next.siteId !== previous.siteId || next.regionId !== previous.regionId)
      runner.viewSite(next.siteId, next.regionId);
  });
  return () => {
    unwatchLayouts.forEach((unsubscribe) => unsubscribe());
    unwatchPlan();
    runner.pause();
  };
}

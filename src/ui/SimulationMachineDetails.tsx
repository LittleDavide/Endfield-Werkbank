import { useSyncExternalStore } from 'react';
import type { PlannerFixture } from '../data/schema';
import { statusLabels } from '../sim/report';
import type { SimulationRunner } from '../sim/runner';
const rate = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 });

export function SimulationMachineDetails({
  runner,
  id,
  siteId,
  regionId,
  items,
}: {
  runner: SimulationRunner;
  id: string;
  siteId: string;
  regionId: string;
  items: PlannerFixture['items'];
}) {
  const snapshot = useSyncExternalStore(runner.subscribe, runner.snapshot);
  const machine = Object.hasOwn(snapshot.machines, id)
    ? snapshot.machines[id]
    : undefined;
  if (
    !snapshot.started ||
    snapshot.siteId !== siteId ||
    snapshot.regionId !== regionId ||
    !machine
  )
    return null;
  const minutes = snapshot.elapsedMs / 60_000;
  const progress = machine.progress ?? 0;
  const inventory = (buffer: Readonly<Record<string, number>>) =>
    Object.entries(buffer)
      .map(
        ([item, amount]) =>
          `${items?.find(({ id }) => id === item)?.name ?? item} × ${amount}`,
      )
      .join(', ') || 'Leer';
  return (
    <section className="machine-simulation" aria-label="Simulation">
      <dl className="inspector-values">
        <dt>Status</dt>
        <dd>{statusLabels[machine.status]}</dd>
        <dt>Zyklusfortschritt</dt>
        <dd>
          <progress aria-label="Zyklusfortschritt" max={1} value={progress} />{' '}
          {Math.floor(progress * 100)} %
        </dd>
        <dt>Eingangspuffer</dt>
        <dd>{inventory(machine.input)}</dd>
        <dt>Ausgangspuffer</dt>
        <dd>{inventory(machine.output)}</dd>
        <dt>Abgeschlossene Zyklen</dt>
        <dd>{machine.completedCycles}</dd>
        <dt>Zyklen pro Minute</dt>
        <dd>
          {rate.format(minutes > 0 ? machine.completedCycles / minutes : 0)}
        </dd>
      </dl>
    </section>
  );
}

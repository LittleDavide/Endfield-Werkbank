import { useSyncExternalStore } from 'react';
import type { PlannerFixture } from '../../../packages/engine/data/schema';
import type { SimulationRunner } from '../workers/runner';
import { useLocale } from './localization/LocaleProvider';
import { itemName } from './localization/itemName';
import { makeNumberFormatter } from './localization/locale';
import { machineStatusKeys } from './localization/machineStatus';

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
  const { language, t } = useLocale();
  const snapshot = useSyncExternalStore(runner.subscribe, runner.snapshot);
  const machine = Object.hasOwn(snapshot.machines, id)
    ? snapshot.machines[id]
    : undefined;
  const stash = Object.hasOwn(snapshot.stashes, id)
    ? snapshot.stashes[id]
    : undefined;
  if (
    !snapshot.started ||
    snapshot.siteId !== siteId ||
    snapshot.regionId !== regionId ||
    (!machine && !stash)
  )
    return null;
  const rate = makeNumberFormatter(language, { maximumFractionDigits: 2 });
  const minutes = snapshot.elapsedMs / 60_000;
  const inventory = (buffer: Readonly<Record<string, number>>) =>
    Object.entries(buffer)
      .map(([itemId, amount]) => {
        const fallback = items?.find(({ id }) => id === itemId)?.name ?? itemId;
        return `${itemName(itemId, fallback, language)} × ${rate.format(amount)}`;
      })
      .join(', ') || t.emptyBuffer;
  if (!machine)
    return (
      <section className="machine-simulation" aria-label={t.simulation}>
        <dl className="inspector-values" data-testid="stash-contents">
          <dt>{t.storageContents}</dt>
          <dd>{inventory(stash ?? {})}</dd>
        </dl>
      </section>
    );
  const progress = machine.progress ?? 0;
  return (
    <section className="machine-simulation" aria-label={t.simulation}>
      <dl className="inspector-values">
        <dt>{t.machineStatus}</dt>
        <dd>{t[machineStatusKeys[machine.status]]}</dd>
        <dt>{t.cycleProgress}</dt>
        <dd>
          <progress aria-label={t.cycleProgress} max={1} value={progress} />{' '}
          {Math.floor(progress * 100)} %
        </dd>
        <dt>{t.inputBuffer}</dt>
        <dd>{inventory(machine.input)}</dd>
        <dt>{t.outputBuffer}</dt>
        <dd>{inventory(machine.output)}</dd>
        <dt>{t.completedCycles}</dt>
        <dd>{rate.format(machine.completedCycles)}</dd>
        <dt>{t.cyclesPerMinute}</dt>
        <dd>
          {rate.format(minutes > 0 ? machine.completedCycles / minutes : 0)}
        </dd>
      </dl>
    </section>
  );
}

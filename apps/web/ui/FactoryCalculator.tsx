import { useStore } from 'zustand';
import { selectEventRecipes } from '../../../packages/engine/data/eventRecipes';
import { regionName as displayRegionName } from './localization/regionName';
import { siteName as displaySiteName } from './localization/siteName';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { exportPlan } from '../../../packages/engine/data/plan';
import type { StoredPlan } from '../storage/planStore';
import type { PlannerFixture } from '../../../packages/engine/data/schema';
import { rotateFootprint } from '../../../packages/engine/domain/geometry';
import type {
  FactoryDetailItems,
  FactoryGoal,
  FactoryMachineCount,
  FactoryProposal,
  GoalKind,
} from '../../../packages/engine/sim/calculator';
import type {
  CalculatorInput,
  CalculatorOutput,
} from '../workers/calculatorWorker';
import { tokens } from '../theme/tokens';
import type { PlanSession } from './planSession';

import { buildingName } from './localization/buildingName';
import { localizedCalculatorDiagnostic } from './localization/calculatorDiagnostic';
import { useLocale } from './localization/LocaleProvider';
import { itemName } from './localization/itemName';
import { makeNumberFormatter } from './localization/locale';

const goalLabelKeys = {
  production: 'calcProduction',
  repair: 'calcRepair',
  event: 'calcEvent',
  battery: 'calcBattery',
  equipment: 'calcEquipment',
  stock: 'calcStock',
  sale: 'calcSale',
} as const satisfies Record<GoalKind, string>;

function useCalculatorLocale() {
  const { language, t } = useLocale();
  const number = makeNumberFormatter(language, { maximumFractionDigits: 2 });
  return {
    language,
    t,
    format: (value: number | null | undefined) =>
      value == null ? '–' : number.format(value),
  };
}

function download(proposal: FactoryProposal) {
  const url = URL.createObjectURL(
    new Blob([exportPlan(proposal.plan)], { type: 'application/json' }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = 'fabrikvorschlag.json';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function FactoryCalculator({
  plans,
  fixture,
  disabled,
}: {
  plans: PlanSession;
  fixture: PlannerFixture;
  disabled: boolean;
}) {
  const { language, t, format } = useCalculatorLocale();
  const dialog = useRef<HTMLDialogElement>(null);
  const worker = useRef<Worker | null>(null);
  const calculatorPlanId = useRef<string | undefined>(undefined);
  const [regionId, setRegionId] = useState(fixture.region.id);
  const [selectedSite, setSelectedSite] = useState(fixture.site.id);
  const [goalSite, setGoalSite] = useState(fixture.site.id);
  const [goals, setGoals] = useState<FactoryGoal[]>([]);
  const [locked, setLocked] = useState<string[]>([]);
  const [kind, setKind] = useState<GoalKind>('production');
  const [item, setItem] = useState('');
  const [recipeId, setRecipeId] = useState('');
  const [amount, setAmount] = useState('');
  const [reserve, setReserve] = useState('');
  const [price, setPrice] = useState('');
  const [priority, setPriority] = useState('1');
  const [error, setError] = useState('');
  const [progress, setProgress] = useState<{ done: number; total: number }>();
  const [result, setResult] = useState<{
    proposal: FactoryProposal;
    machinesBySite: Record<string, FactoryMachineCount[]>;
    detailItems?: FactoryDetailItems;
    source: StoredPlan;
  }>();
  const [adopted, setAdopted] = useState(false);
  const [stale, setStale] = useState(false);
  const eventTags = useStore(plans, (state) => state.eventTags);
  const recipeSelected = selectEventRecipes(eventTags);
  const models = plans.getFactorySites(regionId).map(({ fixture }) => fixture);
  const items = (models[0]?.items ?? [])
    .map(({ id, name }) => ({ id, name: itemName(id, name, language) }))
    .toSorted((a, b) => a.name.localeCompare(b.name, language));
  const recipes =
    models[0]?.buildings.flatMap((building) =>
      (building.recipes ?? [])
        .filter(recipeSelected)
        .filter(({ outputs }) => outputs.some(({ itemId }) => itemId === item))
        .map((recipe) => ({
          ...recipe,
          machine: buildingName(building, language),
        })),
    ) ?? [];
  const selectedRecipeId = recipes.some(({ id }) => id === recipeId)
    ? recipeId
    : undefined;
  const visible = result?.proposal.sites.find(({ id }) => id === selectedSite);
  const model = models.find(({ site }) => site.id === selectedSite);

  useEffect(() => () => worker.current?.terminate(), []);

  function stop() {
    worker.current?.terminate();
    worker.current = null;
    setProgress(undefined);
  }

  function isCurrentSource(source: StoredPlan) {
    const active = plans.calculationSource();
    return active?.id === source.id && active.plan === source.plan;
  }

  function open() {
    const activePlanId = plans.getState().active?.id;
    if (
      calculatorPlanId.current !== activePlanId ||
      regionId !== fixture.region.id
    ) {
      calculatorPlanId.current = activePlanId;
      setRegionId(fixture.region.id);
      setGoals([]);
      setLocked([]);
      setItem('');
      setRecipeId('');
      setResult(undefined);
      setAdopted(false);
      setGoalSite(fixture.site.id);
      setStale(false);
    } else {
      setStale(
        result !== undefined && !adopted && !isCurrentSource(result.source),
      );
    }
    setSelectedSite(fixture.site.id);
    setError('');
    dialog.current?.showModal();
  }

  function addGoal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const decimal = (value: string) => Number(value.trim().replace(',', '.'));
    const amountValue = decimal(amount);
    const priorityValue = decimal(priority);
    const reserveValue =
      reserve.trim() && (kind === 'battery' || kind === 'sale')
        ? decimal(reserve)
        : undefined;
    const priceValue =
      kind === 'sale' && price.trim() ? decimal(price) : undefined;
    if (
      !item ||
      !Number.isFinite(amountValue) ||
      amountValue < 0 ||
      (kind !== 'sale' && amountValue === 0) ||
      !Number.isSafeInteger(priorityValue) ||
      priorityValue <= 0 ||
      (kind === 'stock' && !Number.isSafeInteger(amountValue)) ||
      [reserveValue, priceValue].some(
        (value) =>
          value !== undefined && (!Number.isFinite(value) || value < 0),
      )
    ) {
      setError(t.calcInvalidGoal);
      return;
    }
    setGoals([
      ...goals,
      {
        id: crypto.randomUUID(),
        kind,
        itemId: item,
        siteId: goalSite || undefined,
        recipeId: selectedRecipeId,
        amount: amountValue,
        priority: priorityValue,
        reservePerMinute: reserveValue,
        price: priceValue,
      },
    ]);
    setError('');
    setResult(undefined);
    setAdopted(false);
  }

  function calculate() {
    const source = plans.calculationSource();
    if (!source || !goals.length) return;
    stop();
    setResult(undefined);
    setAdopted(false);
    setStale(false);
    setError('');
    setProgress({ done: 0, total: goals.length + 1 });
    const task = new Worker(
      new URL('../workers/calculatorWorker.ts', import.meta.url),
      { type: 'module' },
    );
    worker.current = task;
    task.onerror = () => {
      stop();
      setError(t.calcFailed);
    };
    task.onmessage = ({ data }: MessageEvent<CalculatorOutput>) => {
      if (worker.current !== task) return;
      if (data.type === 'progress') {
        setProgress(data);
        return;
      }
      stop();
      if (data.type === 'error')
        setError(
          localizedCalculatorDiagnostic(data.message, language, t.calcFailed),
        );
      else
        setResult({
          proposal: data.proposal,
          machinesBySite: data.machinesBySite,
          detailItems: data.detailItems,
          source,
        });
    };
    const input: CalculatorInput = {
      plan: source.plan,
      fixtures: plans.getAllSites().map(({ fixture }) => fixture),
      request: { regionId, lockedSiteIds: locked, goals },
    };
    task.postMessage(input);
  }

  async function adopt() {
    if (!result || stale) return;
    if (!isCurrentSource(result.source)) {
      setStale(true);
      return;
    }
    if (
      !(await plans.saveCalculationVariant(result.source, result.proposal.plan))
    ) {
      if (!isCurrentSource(result.source)) setStale(true);
      else
        setError(
          (language === 'de' ? plans.getState().error : undefined) ??
            t.calcAdoptionFailed,
        );
      return;
    }
    // Keep the result and undo available on the variant opened by this dialog.
    calculatorPlanId.current = plans.getState().active?.id;
    plans.selectRegion(regionId);
    if (selectedSite) plans.selectSite(selectedSite);
    setAdopted(true);
  }

  async function undo() {
    if (!result) return;
    await plans.open(result.source.id);
    const original = plans.calculationSource();
    if (original?.id !== result.source.id) return;
    calculatorPlanId.current = original.id;
    plans.selectRegion(regionId);
    if (selectedSite) plans.selectSite(selectedSite);
    // Reopening reads a new object from storage. Keep the proposal valid only
    // if its restored source still contains the exact plan it was built from.
    const unchanged =
      exportPlan(original.plan) === exportPlan(result.source.plan);
    if (unchanged) setResult({ ...result, source: original });
    setStale(!unchanged);
    setAdopted(false);
  }

  return (
    <>
      <button
        type="button"
        className="panel-button factory-trigger"
        disabled={disabled}
        aria-haspopup="dialog"
        onClick={open}
      >
        {t.calculator}
      </button>
      <dialog
        ref={dialog}
        className="plan-dialog report-dialog depot-dialog factory-calculator"
        aria-labelledby="factory-calculator-title"
        onClose={stop}
      >
        <div className="report-heading">
          <h2 id="factory-calculator-title">
            {t.calculator} ·{' '}
            {displayRegionName(
              regionId,
              models[0]?.region.name ?? '',
              language,
            )}
          </h2>
          <button
            type="button"
            className="panel-button"
            onClick={() => dialog.current?.close()}
          >
            {t.close}
          </button>
        </div>
        {result && (
          <nav
            aria-label={t.calculatorSections}
            className="calculator-sections"
          >
            <a href="#factory-goals">{t.calcGoals}</a>
            <a href="#factory-results">{t.calcResults}</a>
            <a href="#factory-layout">{t.calcLayout}</a>
          </nav>
        )}
        <section aria-label={t.calcGoalsAndLocks} id="factory-goals">
          <form onSubmit={addGoal} className="factory-goal-form">
            <label className="inspector-choice">
              {t.calcGoalType}
              <select
                value={kind}
                onChange={(event) =>
                  setKind(event.currentTarget.value as GoalKind)
                }
              >
                {Object.entries(goalLabelKeys).map(([id, key]) => (
                  <option key={id} value={id}>
                    {t[key]}
                  </option>
                ))}
              </select>
            </label>
            <label className="inspector-choice">
              {t.item}
              <select
                aria-label={t.item}
                value={item}
                required
                onChange={(event) => {
                  setItem(event.currentTarget.value);
                  setRecipeId('');
                }}
              >
                <option value="">{t.chooseItem}</option>
                {items.map(({ id, name }) => (
                  <option value={id} key={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            {recipes.length > 1 && (
              <label className="inspector-choice">
                {t.recipe}
                <select
                  value={selectedRecipeId ?? ''}
                  onChange={(event) => setRecipeId(event.currentTarget.value)}
                >
                  <option value="">{t.automatic}</option>
                  {recipes.map((recipe) => (
                    <option value={recipe.id} key={recipe.id}>
                      {recipe.machine} ·{' '}
                      {recipe.inputs
                        .map(({ itemId, name }) =>
                          itemName(itemId, name, language),
                        )
                        .join(' + ') || t.noRecipeInput}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="inspector-choice">
              {t.site}
              <select
                value={goalSite}
                aria-label={t.calcGoalSite}
                onChange={(event) => setGoalSite(event.currentTarget.value)}
              >
                <option value="">{t.calcAllSites}</option>
                {models.map(({ site }) => (
                  <option value={site.id} key={site.id}>
                    {displaySiteName(site.id, site.name, language)}
                  </option>
                ))}
              </select>
            </label>
            <label className="inspector-choice">
              {kind === 'stock'
                ? t.calcMinUnits
                : kind === 'sale'
                  ? t.calcOptionalRate
                  : t.calcMinRate}
              <input
                required={kind !== 'sale'}
                inputMode="decimal"
                value={amount}
                onChange={(event) => setAmount(event.currentTarget.value)}
              />
            </label>
            <label className="inspector-choice">
              {t.calcPriorityInput}
              <input
                required
                inputMode="numeric"
                value={priority}
                onChange={(event) => setPriority(event.currentTarget.value)}
              />
            </label>
            {(kind === 'battery' || kind === 'sale') && (
              <label className="inspector-choice">
                {t.calcInternalUse}
                <input
                  inputMode="decimal"
                  value={reserve}
                  onChange={(event) => setReserve(event.currentTarget.value)}
                />
              </label>
            )}
            {kind === 'sale' && (
              <label className="inspector-choice">
                {t.calcUnitPrice}
                <input
                  inputMode="decimal"
                  value={price}
                  onChange={(event) => setPrice(event.currentTarget.value)}
                />
              </label>
            )}
            <button
              type="submit"
              className="panel-button"
              disabled={!!progress || adopted}
            >
              {t.calcAddGoal}
            </button>
          </form>
          {goals.length > 0 && (
            <ul className="report-belts">
              {goals.map((goal) => {
                const site = models.find(
                  ({ site }) => site.id === goal.siteId,
                )?.site;
                return (
                  <li key={goal.id}>
                    {t[goalLabelKeys[goal.kind]]} ·{' '}
                    {items.find(({ id }) => id === goal.itemId)?.name} ·{' '}
                    {goal.amount
                      ? `${format(goal.amount)}${goal.kind !== 'stock' ? ' /min' : ` ${t.calcUnits}`}`
                      : t.calcSaleSurplus}
                    {' · '}
                    {site
                      ? displaySiteName(site.id, site.name, language)
                      : t.region}
                    {' · '}
                    {t.calcPriority} {format(goal.priority)}{' '}
                    <button
                      type="button"
                      className="panel-button"
                      disabled={!!progress || adopted}
                      onClick={() => {
                        setGoals(goals.filter(({ id }) => id !== goal.id));
                        setResult(undefined);
                      }}
                    >
                      {t.calcRemove}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <fieldset disabled={!!progress || adopted} className="factory-locks">
            <legend>{t.calcLockSites}</legend>
            {models.map(({ site }) => (
              <label key={site.id}>
                <input
                  type="checkbox"
                  checked={locked.includes(site.id)}
                  onChange={(event) => {
                    setLocked(
                      event.currentTarget.checked
                        ? [...locked, site.id]
                        : locked.filter((id) => id !== site.id),
                    );
                    setResult(undefined);
                  }}
                />
                {displaySiteName(site.id, site.name, language)}
              </label>
            ))}
          </fieldset>
          <div className="plan-dialog-actions">
            {progress && (
              <button type="button" className="panel-button" onClick={stop}>
                {t.calcCancel}
              </button>
            )}
            <button
              type="button"
              className="panel-button"
              onClick={calculate}
              disabled={!goals.length || !!progress || disabled || adopted}
            >
              {t.calcCalculate}
            </button>
          </div>
          {progress && (
            <p role="status">
              <progress
                max={progress.total}
                value={progress.done}
                aria-label={t.calcCalculating}
              />{' '}
              {t.calcChecking}
            </p>
          )}
          {error && <p role="alert">{error}</p>}
        </section>
        {result && (
          <>
            <section
              id="factory-results"
              aria-label={t.calcResults}
              data-testid="goal-result"
            >
              <h3>{t.calcResults}</h3>
              <p>
                {language === 'de'
                  ? `${format(result.proposal.warmupMinutes)} min Anlauf, danach ${format(result.proposal.measurementMinutes)} min Messfenster.`
                  : `${format(result.proposal.warmupMinutes)} min warm-up, then a ${format(result.proposal.measurementMinutes)} min measurement window.`}
              </p>
              <div className="report-table-scroll" tabIndex={0}>
                <table className="report-table">
                  <thead>
                    <tr>
                      <th>{t.calcGoal}</th>
                      <th>{t.calcMet}</th>
                      <th>{t.calcWhenFull}</th>
                      <th>{t.calcWithoutStart}</th>
                      <th>{t.calcNetHour}</th>
                      <th>{t.calcDepotStock}</th>
                      <th>{t.bottlenecks}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.proposal.goals.map((goal) => (
                      <tr key={goal.id}>
                        <th scope="row">
                          {itemName(goal.itemId, goal.item, language)} ·{' '}
                          {t[goalLabelKeys[goal.kind]]}
                          <br />
                          {goal.amount
                            ? `${format(goal.amount)} ${goal.kind === 'stock' ? t.calcUnits : '/min'}`
                            : t.calcSaleSurplus}
                        </th>
                        <td>
                          <strong>
                            {goal.status === 'met' ? t.calcMet : t.calcLimited}
                          </strong>
                          <br />
                          {format(goal.actual)}{' '}
                          {goal.kind === 'stock' ? t.calcUnits : '/min'}
                          <br />
                          {goal.kind !== 'stock' && (
                            <span>
                              {t.calcGross} {format(goal.producedPerMinute)}{' '}
                              /min
                            </span>
                          )}
                        </td>
                        <td>{format(goal.whenFull)}</td>
                        <td>
                          {goal.kind === 'stock'
                            ? '–'
                            : format(goal.withoutStartStock)}
                        </td>
                        <td>
                          {format(goal.perHour)}{' '}
                          {goal.revenuePerHour !== undefined && (
                            <>
                              <br />
                              {format(goal.revenuePerHour)} {t.calcRevenue}
                            </>
                          )}
                        </td>
                        <td>{format(goal.endStock)}</td>
                        <td>
                          {goal.reasons.length ? (
                            <ul>
                              {goal.reasons.map((reason) => (
                                <li key={reason}>
                                  {localizedCalculatorDiagnostic(
                                    reason,
                                    language,
                                  )}
                                </li>
                              ))}
                            </ul>
                          ) : (
                            '–'
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {result.proposal.branchChecks.length > 0 && (
                <details>
                  <summary>{t.calcRandomOutputs}</summary>
                  <ul>
                    {result.proposal.branchChecks.map((branch) => (
                      <li key={branch.itemId}>
                        {itemName(branch.itemId, branch.item, language)} ·{' '}
                        {branch.blocked.length
                          ? `${language === 'de' ? 'Ausgang blockiert in' : 'Output blocked in'} ${[...new Set(branch.blocked.map(({ site }) => site))].join(', ')}`
                          : t.calcNoBlockage}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </section>
            <section id="factory-layout" aria-label={t.calcLayoutProposal}>
              <h3>{t.calcLayouts}</h3>
              <label className="inspector-choice">
                {t.calcPreviewSite}
                <select
                  value={selectedSite}
                  onChange={(event) =>
                    setSelectedSite(event.currentTarget.value)
                  }
                >
                  {result.proposal.sites.map((site) => (
                    <option value={site.id} key={site.id}>
                      {displaySiteName(site.id, site.name, language)} ·{' '}
                      {site.locked
                        ? t.calcLocked
                        : site.addedMachines
                          ? `+${format(site.addedMachines)} ${t.machines}`
                          : t.calcUnchanged}
                    </option>
                  ))}
                </select>
              </label>
              {visible && model && (
                <SitePreview
                  site={visible}
                  model={model}
                  machineCounts={result.machinesBySite[visible.id]}
                  gasItems={result.detailItems?.gasBySite[visible.id]}
                />
              )}
              {result.proposal.optimizations
                .map((entry, index) => ({ entry, index }))
                .filter(({ entry }) => entry.siteId === selectedSite)
                .map(({ entry, index }) => (
                  <p key={entry.machineId}>
                    {language === 'de'
                      ? `Zuläufe an ${entry.machineId}: ${entry.before.cells} → ${entry.after.cells} Felder und ${entry.before.bends} → ${entry.after.bends} Knicke.`
                      : `Inputs to ${entry.machineId}: ${entry.before.cells} → ${entry.after.cells} tiles and ${entry.before.bends} → ${entry.after.bends} turns.`}{' '}
                    {entry.inputs
                      .map(
                        (line, input) =>
                          `${itemName(result.detailItems?.optimizationInputs[index]?.[input] ?? '', line.item, language)} ${format(line.before)} → ${format(line.after)} /min`,
                      )
                      .join(' · ')}
                  </p>
                ))}
            </section>
            {stale && <p role="alert">{t.calcStale}</p>}
            <div className="plan-dialog-actions">
              <button
                type="button"
                className="panel-button"
                onClick={() => download(result.proposal)}
              >
                {t.calcExport}
              </button>
              {adopted ? (
                <button
                  type="button"
                  className="panel-button"
                  disabled={disabled}
                  onClick={() => void undo()}
                >
                  {t.calcUndoAdoption}
                </button>
              ) : (
                <button
                  type="button"
                  className="panel-button"
                  disabled={disabled || stale}
                  onClick={() => void adopt()}
                >
                  {t.calcAdopt}
                </button>
              )}
            </div>
          </>
        )}
      </dialog>
    </>
  );
}

function SitePreview({
  site,
  model,
  machineCounts,
  gasItems,
}: {
  site: FactoryProposal['sites'][number];
  model: PlannerFixture;
  machineCounts?: FactoryMachineCount[];
  gasItems?: string[];
}) {
  const { language, t, format } = useCalculatorLocale();
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const context = canvas.current?.getContext('2d');
    if (!context) return;
    const old = new Set(site.priorIds);
    const types = new Map(model.buildings.map((type) => [type.id, type]));
    const { width, height, border, pipeMargin: margin = 0 } = model.site;
    const scale = canvas.current!.width / (width + 2 * margin);
    context.setTransform(scale, 0, 0, scale, margin * scale, margin * scale);
    context.fillStyle = tokens['board-edge'];
    context.fillRect(-margin, -margin, width + 2 * margin, height + 2 * margin);
    context.fillStyle = tokens['surface-alt'];
    context.fillRect(0, 0, width, height);
    context.fillStyle = tokens.surface;
    context.fillRect(border, border, width - 2 * border, height - 2 * border);
    context.strokeStyle = tokens['grid-line'];
    context.lineWidth = 0.08;
    for (let x = 0; x <= width; x++) {
      context.beginPath();
      context.moveTo(x, 0);
      context.lineTo(x, height);
      context.stroke();
    }
    for (let y = 0; y <= height; y++) {
      context.beginPath();
      context.moveTo(0, y);
      context.lineTo(width, y);
      context.stroke();
    }
    const entities = [...(model.infrastructure ?? []), ...site.entities];
    for (const entity of entities.toSorted(
      (a, b) =>
        Number(types.get(a.typeId)?.transportMedium === 'pipe') -
        Number(types.get(b.typeId)?.transportMedium === 'pipe'),
    )) {
      const definition = types.get(entity.typeId);
      const size = rotateFootprint(
        definition?.width ?? 1,
        definition?.height ?? 1,
        entity.rotation,
      );
      const pipe = definition?.transportMedium === 'pipe';
      context.fillStyle = !definition
        ? tokens.warn
        : pipe
          ? tokens['pipe-track']
          : old.has(entity.id) || !site.priorIds.length
            ? tokens['category-logistics']
            : tokens['category-processing'];
      const inset = pipe ? 0.22 : 0.08;
      context.fillRect(
        entity.x + inset,
        entity.y + inset,
        size.width - 2 * inset,
        size.height - 2 * inset,
      );
    }
  }, [model, site]);
  const entityTypes = new Map(
    [...(model.infrastructure ?? []), ...site.entities].map(
      ({ id, typeId }) => [id, typeId],
    ),
  );
  const proposalMachineName = (id: string, fallback: string) => {
    const typeId = entityTypes.get(id);
    return typeId === undefined
      ? fallback
      : buildingName({ id: typeId, name: fallback }, language);
  };
  const scale = 7;
  return (
    <>
      <canvas
        ref={canvas}
        className="factory-preview"
        role="img"
        aria-label={
          language === 'de'
            ? `Layoutvorschlag für ${displaySiteName(site.id, site.name, language)}`
            : `Proposed layout for ${displaySiteName(site.id, site.name, language)}`
        }
        width={(model.site.width + 2 * (model.site.pipeMargin ?? 0)) * scale}
        height={(model.site.height + 2 * (model.site.pipeMargin ?? 0)) * scale}
      />
      <p>
        {site.locked && (language === 'de' ? 'Gesperrt · ' : 'Locked · ')}
        {language === 'de'
          ? `${format(site.addedMachines)} neue Maschinen. Bestand grau, Ergänzungen grün, Rohre türkis.`
          : `${format(site.addedMachines)} new machines. Existing entities are grey, additions green and pipes teal.`}
      </p>
      {Object.values(site.issues).some((count) => count > 0) && (
        <p>
          {Object.values(site.issues).reduce((sum, count) => sum + count, 0)}{' '}
          {language === 'de'
            ? 'ungültig platzierte oder nicht zugeordnete Entitäten im Ausgangslayout.'
            : 'invalidly placed or unassigned entities in the source layout.'}
        </p>
      )}
      {site.machines.length > 0 && (
        <p data-testid="proposal-machine-counts">
          {(machineCounts ?? site.machines)
            .map((machine) => {
              const name =
                'typeId' in machine && typeof machine.typeId === 'string'
                  ? buildingName(
                      { id: machine.typeId, name: machine.name },
                      language,
                    )
                  : machine.name;
              return `${name} × ${format(machine.count)}`;
            })
            .join(' · ')}
        </p>
      )}
      <p>
        {language === 'de'
          ? 'Bekannte L/T/E-Projektoren:'
          : 'Known L/T/E projectors:'}{' '}
        {site.formations
          .map(({ kind, projectors }) => `${kind} ${projectors}`)
          .join(' · ')}
        {language === 'de'
          ? '. Die Wirkung der Reihen wird im Simulator noch nicht ausgewertet.'
          : '. The simulator does not yet model the effects of these rows.'}
      </p>
      {site.formationRows.length > 0 && (
        <ul>
          {site.formationRows.map(({ kind, area, layers }) => (
            <li key={JSON.stringify(area)}>
              {kind} · {area.x},{area.y} · {area.width} × {area.height}{' '}
              {t.tiles} · L {layers.L}, T {layers.T}, E {layers.E}
            </li>
          ))}
        </ul>
      )}
      {site.paths.length > 0 && (
        <div className="report-table-scroll" tabIndex={0}>
          <table className="report-table">
            <thead>
              <tr>
                <th>{t.calcRoute}</th>
                <th>{t.calcCoordinates}</th>
                <th>{t.calcPlannedRate}</th>
                <th>{t.calcMeasuredRate}</th>
                <th>{t.calcCapacityRate}</th>
              </tr>
            </thead>
            <tbody>
              {site.paths.map((route) => (
                <tr key={route.ids[0]}>
                  <th scope="row">
                    {route.medium === 'pipe' ? t.pipe : t.calcBelt} ·{' '}
                    {itemName(route.itemId, route.item, language)} ·{' '}
                    {proposalMachineName(route.machineId, route.machine)}
                  </th>
                  <td>
                    {route.from.x},{route.from.y} → {route.to.x},{route.to.y}
                  </td>
                  <td>{format(route.perMinute)}</td>
                  <td>{format(route.actualPerMinute)}</td>
                  <td>{format(route.capacityPerMinute)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {site.paths.flatMap(({ crossings }) => crossings).length > 0 && (
            <p>
              {t.calcBridgeTracks}{' '}
              {site.paths
                .flatMap(({ crossings }) => crossings)
                .map(
                  (crossing) =>
                    `${crossing.lane.from} → ${crossing.lane.to} ${format(crossing.actualPerMinute)} /min`,
                )
                .join(' · ')}
            </p>
          )}
        </div>
      )}
      {site.gas.length > 0 && (
        <details>
          <summary>{t.calcGasSupply}</summary>
          <ul>
            {site.gas.map((entry, index) => (
              <li key={`${entry.id}-${gasItems?.[index] ?? entry.item}`}>
                {proposalMachineName(entry.id, entry.machine)}{' '}
                {language === 'de' ? 'bei' : 'at'} {entry.x},{entry.y} ·{' '}
                {itemName(gasItems?.[index] ?? '', entry.item, language)} ·{' '}
                {t.calcMinimumDemand} {format(entry.minimumPerMinute)} /min ·{' '}
                {t.calcPlanned} {format(entry.plannedPerMinute)} /min ·{' '}
                {t.calcMeasured} {format(entry.actualPerMinute)} /min ·{' '}
                {t.calcBufferAfterWarmup} {format(entry.filledDuringWarmup)}
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

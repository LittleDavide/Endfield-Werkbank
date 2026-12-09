import { useEffect, useRef, useState, type FormEvent } from 'react';
import { exportPlan } from '../data/plan';
import type { StoredPlan } from '../data/planStore';
import type { PlannerFixture } from '../data/schema';
import { rotateFootprint } from '../domain/geometry';
import type { FactoryGoal, FactoryProposal, GoalKind } from '../sim/calculator';
import type {
  CalculatorInput,
  CalculatorOutput,
} from '../sim/calculatorWorker';
import { tokens } from '../theme/tokens';
import type { PlanSession } from './planSession';

const staleProposal =
  'Der Ausgangsplan hat sich geändert. Berechne den Vorschlag erneut.';

const goalNames: Record<GoalKind, string> = {
  production: 'Produktion',
  repair: 'Reparatur',
  event: 'Event',
  battery: 'Batterieüberschuss',
  equipment: 'Ausrüstung (eine Linie)',
  stock: 'Vorrat',
  sale: 'Verkauf',
};
const number = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 });
const format = (value: number | null | undefined) =>
  value == null ? '–' : number.format(value);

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
    source: StoredPlan;
  }>();
  const [adopted, setAdopted] = useState(false);
  const [stale, setStale] = useState(false);
  const models = plans.getFactorySites(regionId).map(({ fixture }) => fixture);
  const items = (models[0]?.items ?? []).toSorted((a, b) =>
    a.name.localeCompare(b.name, 'de'),
  );
  const recipes =
    models[0]?.buildings.flatMap(({ name, recipes }) =>
      (recipes ?? [])
        .filter(({ outputs }) => outputs.some(({ itemId }) => itemId === item))
        .map((recipe) => ({ ...recipe, machine: name })),
    ) ?? [];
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
      setError(
        'Prüfe Item, Mindestmenge und Priorität. Ein Vorratsziel benötigt eine ganze Stückzahl.',
      );
      return;
    }
    setGoals([
      ...goals,
      {
        id: crypto.randomUUID(),
        kind,
        itemId: item,
        siteId: goalSite || undefined,
        recipeId: recipeId || undefined,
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
      new URL('../sim/calculatorWorker.ts', import.meta.url),
      { type: 'module' },
    );
    worker.current = task;
    task.onerror = () => {
      stop();
      setError('Die Berechnung konnte nicht ausgeführt werden.');
    };
    task.onmessage = ({ data }: MessageEvent<CalculatorOutput>) => {
      if (worker.current !== task) return;
      if (data.type === 'progress') {
        setProgress(data);
        return;
      }
      stop();
      if (data.type === 'error') setError(data.message);
      else setResult({ proposal: data.proposal, source });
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
          plans.getState().error ??
            'Der Vorschlag konnte nicht übernommen werden.',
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
        Fabrikrechner
      </button>
      <dialog
        ref={dialog}
        className="plan-dialog report-dialog depot-dialog factory-calculator"
        aria-labelledby="factory-calculator-title"
        onClose={stop}
      >
        <div className="report-heading">
          <h2 id="factory-calculator-title">
            Fabrikrechner · {models[0]?.region.name}
          </h2>
          <button
            type="button"
            className="panel-button"
            onClick={() => dialog.current?.close()}
          >
            Schließen
          </button>
        </div>
        {result && (
          <nav aria-label="Rechnerbereiche" className="calculator-sections">
            <a href="#factory-goals">Ziele</a>
            <a href="#factory-results">Zielergebnisse</a>
            <a href="#factory-layout">Layout</a>
          </nav>
        )}
        <section aria-label="Ziele und gesperrte Bauflächen" id="factory-goals">
          <form onSubmit={addGoal} className="factory-goal-form">
            <label className="inspector-choice">
              Zielart
              <select
                value={kind}
                onChange={(event) =>
                  setKind(event.currentTarget.value as GoalKind)
                }
              >
                {Object.entries(goalNames).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className="inspector-choice">
              Item
              <select
                aria-label="Item"
                value={item}
                required
                onChange={(event) => {
                  setItem(event.currentTarget.value);
                  setRecipeId('');
                }}
              >
                <option value="">Item wählen</option>
                {items.map(({ id, name }) => (
                  <option value={id} key={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            {recipes.length > 1 && (
              <label className="inspector-choice">
                Rezept
                <select
                  value={recipeId}
                  onChange={(event) => setRecipeId(event.currentTarget.value)}
                >
                  <option value="">Automatisch</option>
                  {recipes.map((recipe) => (
                    <option value={recipe.id} key={recipe.id}>
                      {recipe.machine} ·{' '}
                      {recipe.inputs.map(({ name }) => name).join(' + ') ||
                        'Ohne Eingabe'}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="inspector-choice">
              Baufläche
              <select
                value={goalSite}
                aria-label="Ziel-Baufläche"
                onChange={(event) => setGoalSite(event.currentTarget.value)}
              >
                <option value="">Alle Bauflächen</option>
                {models.map(({ site }) => (
                  <option value={site.id} key={site.id}>
                    {site.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="inspector-choice">
              {kind === 'stock'
                ? 'Mindestmenge (Stück)'
                : kind === 'sale'
                  ? 'Zielrate /min (optional)'
                  : 'Mindestmenge /min'}
              <input
                required={kind !== 'sale'}
                inputMode="decimal"
                value={amount}
                onChange={(event) => setAmount(event.currentTarget.value)}
              />
            </label>
            <label className="inspector-choice">
              Priorität (1 zuerst)
              <input
                required
                inputMode="numeric"
                value={priority}
                onChange={(event) => setPriority(event.currentTarget.value)}
              />
            </label>
            {(kind === 'battery' || kind === 'sale') && (
              <label className="inspector-choice">
                Eigenbedarf /min
                <input
                  inputMode="decimal"
                  value={reserve}
                  onChange={(event) => setReserve(event.currentTarget.value)}
                />
              </label>
            )}
            {kind === 'sale' && (
              <label className="inspector-choice">
                Belegter Preis pro Item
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
              Ziel hinzufügen
            </button>
          </form>
          {goals.length > 0 && (
            <ul className="report-belts">
              {goals.map((goal) => (
                <li key={goal.id}>
                  {goalNames[goal.kind]} ·{' '}
                  {items.find(({ id }) => id === goal.itemId)?.name} ·{' '}
                  {goal.amount
                    ? `${format(goal.amount)}${goal.kind !== 'stock' ? ' /min' : ' Stück'}`
                    : 'Verkaufsrest'}
                  {' · '}
                  {models.find(({ site }) => site.id === goal.siteId)?.site
                    .name ?? 'Region'}
                  {' · '}Priorität {goal.priority}{' '}
                  <button
                    type="button"
                    className="panel-button"
                    disabled={!!progress || adopted}
                    onClick={() => {
                      setGoals(goals.filter(({ id }) => id !== goal.id));
                      setResult(undefined);
                    }}
                  >
                    Entfernen
                  </button>
                </li>
              ))}
            </ul>
          )}
          <fieldset disabled={!!progress || adopted} className="factory-locks">
            <legend>Fertig gebaute Standorte sperren</legend>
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
                {site.name}
              </label>
            ))}
          </fieldset>
          <div className="plan-dialog-actions">
            {progress && (
              <button type="button" className="panel-button" onClick={stop}>
                Berechnung abbrechen
              </button>
            )}
            <button
              type="button"
              className="panel-button"
              onClick={calculate}
              disabled={!goals.length || !!progress || disabled || adopted}
            >
              Berechnen
            </button>
          </div>
          {progress && (
            <p role="status">
              <progress
                max={progress.total}
                value={progress.done}
                aria-label="Berechnung"
              />{' '}
              Ziele und Layout werden geprüft …
            </p>
          )}
          {error && <p role="alert">{error}</p>}
        </section>
        {result && (
          <>
            <section
              id="factory-results"
              aria-label="Zielergebnisse"
              data-testid="goal-result"
            >
              <h3>Zielergebnisse</h3>
              <p>
                {result.proposal.warmupMinutes} min Anlauf, danach{' '}
                {result.proposal.measurementMinutes} min Messfenster.
              </p>
              <div className="report-table-scroll" tabIndex={0}>
                <table className="report-table">
                  <thead>
                    <tr>
                      <th>Ziel</th>
                      <th>Erreicht</th>
                      <th>Bei vollem Vorrat</th>
                      <th>Ohne Startbestand</th>
                      <th>Netto pro Stunde</th>
                      <th>Depotbestand</th>
                      <th>Engpässe</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.proposal.goals.map((goal) => (
                      <tr key={goal.id}>
                        <th scope="row">
                          {goal.item} · {goalNames[goal.kind]}
                          <br />
                          {goal.amount
                            ? `${format(goal.amount)} ${goal.kind === 'stock' ? 'Stück' : '/min'}`
                            : 'Verkaufsrest'}
                        </th>
                        <td>
                          <strong>
                            {goal.status === 'met' ? 'Erreicht' : 'Begrenzt'}
                          </strong>
                          <br />
                          {format(goal.actual)}{' '}
                          {goal.kind === 'stock' ? 'Stück' : '/min'}
                          <br />
                          {goal.kind !== 'stock' && (
                            <span>
                              Brutto {format(goal.producedPerMinute)} /min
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
                              {format(goal.revenuePerHour)} Verkaufserlös
                            </>
                          )}
                        </td>
                        <td>{format(goal.endStock)}</td>
                        <td>
                          {goal.reasons.length ? (
                            <ul>
                              {goal.reasons.map((reason) => (
                                <li key={reason}>{reason}</li>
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
                  <summary>Zufallsausgänge bei vollem Depot</summary>
                  <ul>
                    {result.proposal.branchChecks.map((branch) => (
                      <li key={branch.itemId}>
                        {branch.item} ·{' '}
                        {branch.blocked.length
                          ? `Ausgang blockiert in ${[...new Set(branch.blocked.map(({ site }) => site))].join(', ')}`
                          : 'keine Blockade im Messfenster beobachtet'}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </section>
            <section id="factory-layout" aria-label="Layoutvorschlag">
              <h3>Layout je Baufläche</h3>
              <label className="inspector-choice">
                Vorschau-Baufläche
                <select
                  value={selectedSite}
                  onChange={(event) =>
                    setSelectedSite(event.currentTarget.value)
                  }
                >
                  {result.proposal.sites.map((site) => (
                    <option value={site.id} key={site.id}>
                      {site.name} ·{' '}
                      {site.locked
                        ? 'gesperrt'
                        : site.addedMachines
                          ? `+${site.addedMachines} Maschinen`
                          : 'unverändert'}
                    </option>
                  ))}
                </select>
              </label>
              {visible && model && <SitePreview site={visible} model={model} />}
              {result.proposal.optimizations
                .filter(({ siteId }) => siteId === selectedSite)
                .map((entry) => (
                  <p key={entry.machineId}>
                    Zuläufe an {entry.machineId}: {entry.before.cells} →{' '}
                    {entry.after.cells} Felder und {entry.before.bends} →{' '}
                    {entry.after.bends} Knicke.{' '}
                    {entry.inputs
                      .map(
                        (line) =>
                          `${line.item} ${format(line.before)} → ${format(line.after)} /min`,
                      )
                      .join(' · ')}
                  </p>
                ))}
            </section>
            {stale && <p role="alert">{staleProposal}</p>}
            <div className="plan-dialog-actions">
              <button
                type="button"
                className="panel-button"
                onClick={() => download(result.proposal)}
              >
                Vorschlag als JSON
              </button>
              {adopted ? (
                <button
                  type="button"
                  className="panel-button"
                  disabled={disabled}
                  onClick={() => void undo()}
                >
                  Übernahme rückgängig
                </button>
              ) : (
                <button
                  type="button"
                  className="panel-button"
                  disabled={disabled || stale}
                  onClick={() => void adopt()}
                >
                  Als Planvariante übernehmen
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
}: {
  site: FactoryProposal['sites'][number];
  model: PlannerFixture;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const context = canvas.current?.getContext('2d');
    if (!context) return;
    const old = new Set(site.priorIds);
    const types = new Map(model.buildings.map((type) => [type.id, type]));
    const { width, height, border } = model.site;
    const scale = canvas.current!.width / width;
    context.setTransform(scale, 0, 0, scale, 0, 0);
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
  const scale = 7;
  return (
    <>
      <canvas
        ref={canvas}
        className="factory-preview"
        role="img"
        aria-label={`Layoutvorschlag für ${site.name}`}
        width={model.site.width * scale}
        height={model.site.height * scale}
      />
      <p>
        {site.locked ? 'Gesperrt · ' : ''}
        {site.addedMachines} neue Maschinen. Bestand grau, Ergänzungen grün,
        Rohre türkis.
      </p>
      {Object.values(site.issues).some((count) => count > 0) && (
        <p>
          {Object.values(site.issues).reduce((sum, count) => sum + count, 0)}{' '}
          ungültig platzierte oder nicht zugeordnete Entitäten im
          Ausgangslayout.
        </p>
      )}
      {site.machines.length > 0 && (
        <p>
          {site.machines
            .map((machine) => `${machine.name} × ${machine.count}`)
            .join(' · ')}
        </p>
      )}
      <p>
        Bekannte L/T/E-Projektoren:{' '}
        {site.formations
          .map(({ kind, projectors }) => `${kind} ${projectors}`)
          .join(' · ')}
        . Die Wirkung der Reihen wird im Simulator noch nicht ausgewertet.
      </p>
      {site.formationRows.length > 0 && (
        <ul>
          {site.formationRows.map(({ kind, area, layers }) => (
            <li key={JSON.stringify(area)}>
              {kind} · {area.x},{area.y} · {area.width} × {area.height} Felder ·
              L {layers.L}, T {layers.T}, E {layers.E}
            </li>
          ))}
        </ul>
      )}
      {site.paths.length > 0 && (
        <div className="report-table-scroll" tabIndex={0}>
          <table className="report-table">
            <thead>
              <tr>
                <th>Strecke</th>
                <th>Koordinaten</th>
                <th>Geplant /min</th>
                <th>Gemessen /min</th>
                <th>Kapazität /min</th>
              </tr>
            </thead>
            <tbody>
              {site.paths.map((route) => (
                <tr key={route.ids[0]}>
                  <th scope="row">
                    {route.medium === 'pipe' ? 'Rohr' : 'Band'} · {route.item} ·{' '}
                    {route.machine}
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
              Querspuren der Brücken:{' '}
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
          <summary>Gasversorgung je Verbraucher</summary>
          <ul>
            {site.gas.map((entry) => (
              <li key={`${entry.id}-${entry.item}`}>
                {entry.machine} bei {entry.x},{entry.y} · {entry.item} ·
                Mindestbedarf {format(entry.minimumPerMinute)} /min · geplant{' '}
                {format(entry.plannedPerMinute)} /min · gemessen{' '}
                {format(entry.actualPerMinute)} /min · Puffer nach Anlauf{' '}
                {format(entry.filledDuringWarmup)}
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

import { useId, useRef, useState, useSyncExternalStore } from 'react';
import type { SimulationReport } from '../../../packages/engine/sim/report';
import type { SimulationRunner } from '../workers/runner';
import { itemIconUrl } from '../render/icons';
import { useLocale } from './localization/LocaleProvider';
import { itemName } from './localization/itemName';
import { makeNumberFormatter } from './localization/locale';
import { machineStatusKeys } from './localization/machineStatus';
import { regionName } from './localization/regionName';
import { reportMachineName } from './localization/reportMachineName';
import { siteName } from './localization/siteName';
import { formatSimulationTime } from './formatSimulationTime';

const WINDOW_MS = 3_600_000;

export function FactoryCalculator({
  runner,
  disabled,
}: {
  runner: SimulationRunner;
  disabled: boolean;
}) {
  const { language, t } = useLocale();
  const title = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const revision = useSyncExternalStore(
    runner.subscribe,
    runner.analysisRevision,
  );
  const progress = useSyncExternalStore(
    runner.subscribe,
    () => runner.snapshot().fastForward,
  );
  const [result, setResult] = useState<{
    revision: number;
    report: SimulationReport;
  }>();
  const [running, setRunning] = useState(false);
  const [error, setError] = useState(false);
  const [filter, setFilter] = useState('');
  const report = result?.revision === revision ? result.report : undefined;
  const n = makeNumberFormatter(language, { maximumFractionDigits: 2 });
  const signed = makeNumberFormatter(language, {
    maximumFractionDigits: 2,
    signDisplay: 'exceptZero',
  });
  const term = filter.trim().toLocaleLowerCase(language);
  const materials = report?.materials.filter((row) =>
    [row.itemId, row.name, itemName(row.itemId, row.name, language)].some(
      (value) => value.toLocaleLowerCase(language).includes(term),
    ),
  );
  const machines = report?.machineUsage.filter(
    (row) =>
      !term ||
      [...(row.recipe?.inputs ?? []), ...(row.recipe?.outputs ?? [])].some(
        ({ itemId, name }) =>
          [itemId, name, itemName(itemId, name, language)].some((value) =>
            value.toLocaleLowerCase(language).includes(term),
          ),
      ),
  );

  async function analyze() {
    setRunning(true);
    setError(false);
    try {
      const measured = await runner.analyze(WINDOW_MS);
      if (measured) setResult({ revision, report: measured });
    } catch {
      setError(true);
    } finally {
      setRunning(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className="panel-button"
        disabled={disabled}
        onClick={() => dialog.current?.showModal()}
      >
        {t.calculator}
      </button>
      <dialog
        ref={dialog}
        className="plan-dialog report-dialog factory-calculator"
        aria-labelledby={title}
      >
        <div className="report-heading">
          <h2 id={title}>{t.calculator}</h2>
          <form method="dialog">
            <button className="panel-button">{t.close}</button>
          </form>
        </div>
        <p>{t.analysisIntro}</p>
        <div className="factory-analysis-actions">
          <button
            type="button"
            className="panel-button"
            disabled={running || !!progress}
            onClick={() => void analyze()}
          >
            {t.analyzeFactory}
          </button>
          {running && (
            <button
              type="button"
              className="panel-button"
              onClick={() => runner.cancelFastForward()}
            >
              {t.analysisCancel}
            </button>
          )}
          {running && progress && (
            <progress
              aria-label={t.analyzeFactory}
              max={progress.totalMs}
              value={progress.elapsedMs}
            />
          )}
        </div>
        {error && <p role="alert">{t.analysisFailed}</p>}
        {result && !report && <p role="status">{t.analysisStale}</p>}
        {report && (
          <>
            <p className="report-window">
              {t.analysisWindow} ({formatSimulationTime(report.measuredFromMs)}–
              {formatSimulationTime(report.measuredToMs)}).
            </p>
            <label className="factory-analysis-filter">
              {t.analysisFilter}
              <input
                type="search"
                value={filter}
                onChange={(event) => setFilter(event.currentTarget.value)}
              />
            </label>
            <section>
              <h3>{t.analysisMaterials}</h3>
              <p>{t.analysisNetHint}</p>
              {materials?.length ? (
                <div className="report-table-scroll" tabIndex={0}>
                  <table className="report-table">
                    <thead>
                      <tr>
                        <th>{t.region}</th>
                        <th>{t.analysisItem}</th>
                        <th>{t.analysisProduced}</th>
                        <th>{t.analysisUsed}</th>
                        <th>{t.analysisNet}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {materials.map((row) => {
                        const icon = itemIconUrl(row.itemId);
                        return (
                          <tr
                            key={JSON.stringify([row.regionId, row.itemId])}
                            data-item-id={row.itemId}
                          >
                            <td>
                              {regionName(
                                row.regionId,
                                row.regionName,
                                language,
                              )}
                            </td>
                            <th scope="row">
                              {icon && (
                                <img
                                  className="recipe-product-icon"
                                  src={icon}
                                  width={24}
                                  height={24}
                                  alt=""
                                  onError={(event) => {
                                    event.currentTarget.hidden = true;
                                  }}
                                />
                              )}
                              {itemName(row.itemId, row.name, language)}
                            </th>
                            <td>{n.format(row.madePerMinute)}</td>
                            <td>{n.format(row.usedPerMinute)}</td>
                            <td>
                              {signed.format(
                                row.madePerMinute - row.usedPerMinute,
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p>{term ? t.analysisNoMatches : t.analysisNoMaterials}</p>
              )}
            </section>
            <section>
              <h3>{t.machines}</h3>
              {machines?.length ? (
                <div className="report-table-scroll" tabIndex={0}>
                  <table className="report-table">
                    <thead>
                      <tr>
                        <th>{t.site}</th>
                        <th>{t.machineTypeRecipe}</th>
                        <th>{t.cyclesActualMaximum}</th>
                        <th>{t.utilization}</th>
                        <th>{t.machineStatus}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {machines.map((row) => (
                        <tr key={row.key}>
                          <td>
                            {siteName(row.siteId, row.siteName, language)}
                            {row.position && (
                              <small>
                                ({row.position.x}, {row.position.y})
                              </small>
                            )}
                          </td>
                          <th scope="row">
                            {reportMachineName(row, language)}
                            {row.recipe?.outputs.length ? (
                              <small>
                                {row.recipe.outputs
                                  .map((output) =>
                                    itemName(
                                      output.itemId,
                                      output.name,
                                      language,
                                    ),
                                  )
                                  .join(', ')}
                              </small>
                            ) : null}
                          </th>
                          <td>
                            {n.format(row.cyclesPerMinute)} /{' '}
                            {row.theoreticalPerMinute == null
                              ? '–'
                              : n.format(row.theoreticalPerMinute)}
                          </td>
                          <td>
                            {row.utilizationPercent == null
                              ? '–'
                              : `${n.format(row.utilizationPercent)} %`}
                          </td>
                          <td>{t[machineStatusKeys[row.dominant]]}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p>{term ? t.analysisNoMatches : t.noProductionMachines}</p>
              )}
            </section>
          </>
        )}
      </dialog>
    </>
  );
}

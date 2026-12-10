import { regionName as displayRegionName } from './localization/regionName';
import { siteName as displaySiteName } from './localization/siteName';
import type { Ref } from 'react';
import {
  reportCsv,
  reportStatuses,
  statusLabels,
  type SimulationReport,
} from '../sim/report';
import { formatSimulationTime } from './formatSimulationTime';
import { useLocale } from './localization/LocaleProvider';
import { itemName } from './localization/itemName';
import { makeNumberFormatter } from './localization/locale';
import { reportMachineName } from './localization/reportMachineName';
import { machineStatusKeys } from './localization/machineStatus';

export type SelectReportEntities = (
  regionId: string,
  siteId: string,
  ids: readonly string[],
  focus: boolean,
) => void;

function downloadReport(
  report: SimulationReport,
  table: 'depot' | 'machines' | 'transfers',
) {
  const url = URL.createObjectURL(
    new Blob(['\ufeff', reportCsv(report, table)], {
      type: 'text/csv;charset=utf-8',
    }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = {
    depot: 'depot-bilanz.csv',
    machines: 'maschinen.csv',
    transfers: 'transfers.csv',
  }[table];
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

function ReportRate({
  value,
  format,
}: {
  value: { perMinute: number; perHour: number };
  format: Intl.NumberFormat;
}) {
  return (
    <td className="report-rate">
      {format.format(value.perMinute)} /min
      <br />
      {format.format(value.perHour)} /h
    </td>
  );
}

function localizedRecipeLabel(
  label: string,
  t: ReturnType<typeof useLocale>['t'],
  format: Intl.NumberFormat,
) {
  if (label === statusLabels['no-recipe']) return t.noRecipe;
  // The report also backs CSV export. Translate its display-only unit markers
  // here, without altering the exported label or the source-data item names.
  return label
    .split(' → ')
    .map((side) => {
      if (side === 'Ohne Eingabe') return t.noRecipeInput;
      if (side === 'Ohne Ausgabe') return t.noRecipeOutput;
      return side
        .split(' + ')
        .map((entry) =>
          entry.replace(/^(\d+(?:\.\d+)?)( Einh\. |× )/, (_, value, unit) => {
            const count = format.format(Number(value));
            return unit === '× ' ? `${count}× ` : `${count} ${t.shortUnits} `;
          }),
        )
        .join(' + ');
    })
    .join(' → ');
}

export function ReportDialog({
  dialog,
  report,
  selectEntities,
}: {
  dialog: Ref<HTMLDialogElement>;
  report: SimulationReport | null;
  selectEntities: SelectReportEntities;
}) {
  const { language, t } = useLocale();
  // Match report rows by scoped entity ID, never by display name.
  const machineNames = new Map<string, string>();
  for (const row of report?.machines ?? []) {
    const name = reportMachineName(row, language);
    for (const id of row.entityIds) {
      machineNames.set(JSON.stringify([row.regionId, row.siteId, id]), name);
    }
  }
  const amount = makeNumberFormatter(language, { maximumFractionDigits: 2 });
  const signed = makeNumberFormatter(language, {
    maximumFractionDigits: 2,
    signDisplay: 'exceptZero',
  });
  // Transfer report rows store labels, not IDs. Use the report's own
  // region index rather than current editor state or text replacement.
  const transferRegionName = (name: string) => {
    const matching = report?.regions.filter(
      ({ regionName }) => regionName === name,
    );
    return matching?.length === 1
      ? displayRegionName(matching[0]!.regionId, name, language)
      : name;
  };
  return (
    <dialog
      ref={dialog}
      className="plan-dialog report-dialog"
      aria-labelledby="report-title"
    >
      <div className="report-heading">
        <h2 id="report-title">{t.report}</h2>
        <form method="dialog">
          <button className="panel-button">{t.close}</button>
        </form>
      </div>
      {report && (
        <>
          <p className="report-window">
            {t.measurementWindow} ({formatSimulationTime(report.measuredFromMs)}
            –{formatSimulationTime(report.measuredToMs)}).
          </p>
          <section aria-labelledby="report-area">
            <h3 id="report-area">{t.areaOverview}</h3>
            <div className="report-table-scroll" tabIndex={0}>
              <table className="report-table">
                <thead>
                  <tr>
                    <th>{t.region}</th>
                    <th>{t.site}</th>
                    <th>{t.coreCells}</th>
                    <th>{t.buildings}</th>
                    <th>{t.unpoweredBuildings}</th>
                  </tr>
                </thead>
                <tbody>
                  {[
                    ...report.area.sites,
                    ...report.regions.map((region) => ({
                      ...region,
                      siteId: '',
                      siteName: t.regionTotal,
                    })),
                    {
                      ...report.area,
                      regionId: '',
                      regionName: t.allRegions,
                      siteId: '',
                      siteName: t.total,
                    },
                  ].map((area) => (
                    <tr key={JSON.stringify([area.regionId, area.siteId])}>
                      <td>
                        {displayRegionName(
                          area.regionId,
                          area.regionName,
                          language,
                        )}
                      </td>
                      <th scope="row">
                        {displaySiteName(area.siteId, area.siteName, language)}
                      </th>
                      <td>
                        {amount.format(area.usedCoreCells)} /{' '}
                        {amount.format(area.totalCoreCells)}
                      </td>
                      <td>{amount.format(area.buildingCount)}</td>
                      <td>{amount.format(area.unpoweredCount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <section aria-labelledby="report-depot">
            <div className="report-heading">
              <h3 id="report-depot">{t.regionalDepot}</h3>
              <button
                type="button"
                className="panel-button"
                onClick={() => downloadReport(report, 'depot')}
              >
                {t.depotCsv}
              </button>
            </div>
            {report.depot.length === 0 ? (
              <p>{t.emptyDepotWindow}</p>
            ) : (
              <div
                className="report-table-scroll"
                tabIndex={0}
                role="region"
                aria-labelledby="report-depot"
              >
                <table className="report-table" data-testid="regional-depot">
                  <thead>
                    <tr>
                      <th>{t.region}</th>
                      <th>{t.item}</th>
                      <th>{t.inflow}</th>
                      <th>{t.reportWithdrawals}</th>
                      <th>{t.reportDeposits}</th>
                      <th>{t.transferIn}</th>
                      <th>{t.transferOut}</th>
                      <th>{t.net}</th>
                      <th>{t.closingStock}</th>
                      <th>{t.warnings}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.depot.map((row) => (
                      <tr key={JSON.stringify([row.regionId, row.itemId])}>
                        <td>
                          {displayRegionName(
                            row.regionId,
                            row.regionName,
                            language,
                          )}
                        </td>
                        <th scope="row">
                          {itemName(row.itemId, row.name, language)}
                          {row.fluid && ` (${t.shortUnits})`}
                        </th>
                        <ReportRate value={row.inflow} format={amount} />
                        <ReportRate value={row.withdrawn} format={amount} />
                        <ReportRate value={row.stored} format={amount} />
                        <ReportRate value={row.transferIn} format={amount} />
                        <ReportRate value={row.transferOut} format={amount} />
                        <ReportRate value={row.net} format={signed} />
                        <td>{amount.format(row.endStock)}</td>
                        <td className="report-warning">
                          {row.emptyInHours !== null && (
                            <span>
                              {t.stockRunsOut} ~
                              {amount.format(row.emptyInHours)} h
                            </span>
                          )}
                          {row.capReached && <span>{t.capacityReached}</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          <section
            aria-labelledby="report-transfers"
            data-testid="report-transfers"
          >
            <div className="report-heading">
              <h3 id="report-transfers">{t.transfers}</h3>
              <button
                type="button"
                className="panel-button"
                onClick={() => downloadReport(report, 'transfers')}
              >
                {t.transfersCsv}
              </button>
            </div>
            {report.transfers.length ? (
              <div className="report-table-scroll" tabIndex={0}>
                <table className="report-table">
                  <thead>
                    <tr>
                      <th>{t.from}</th>
                      <th>{t.to}</th>
                      <th>{t.item}</th>
                      <th>{t.plannedRate}</th>
                      <th>{t.actualRate}</th>
                      <th>{t.windowWarnings}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.transfers.map((row) => (
                      <tr key={row.id}>
                        <td>{transferRegionName(row.from)}</td>
                        <td>{transferRegionName(row.to)}</td>
                        <th scope="row">{row.item}</th>
                        <ReportRate value={row.planned} format={amount} />
                        <ReportRate value={row.actual} format={amount} />
                        <td className="report-warning">
                          {row.starved > 0 && (
                            <span>
                              {t.transferStarved} ({amount.format(row.starved)})
                            </span>
                          )}
                          {row.blocked > 0 && (
                            <span>
                              {t.destinationFull} ({amount.format(row.blocked)})
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p>{t.emptyTransfers}</p>
            )}
          </section>
          <section aria-labelledby="report-depot-sites">
            <h3 id="report-depot-sites">{t.depotBySite}</h3>
            {report.depot.every(({ sites }) => sites.length === 0) ? (
              <p>{t.noDepotFlow}</p>
            ) : (
              <div className="report-table-scroll" tabIndex={0}>
                <table className="report-table">
                  <thead>
                    <tr>
                      <th>{t.item}</th>
                      <th>{t.region}</th>
                      <th>{t.site}</th>
                      <th>{t.reportWithdrawals}</th>
                      <th>{t.reportDeposits}</th>
                      <th>{t.net}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.depot.flatMap(({ itemId, name, sites }) =>
                      sites.map((site) => (
                        <tr
                          key={JSON.stringify([
                            itemId,
                            site.regionId,
                            site.siteId,
                          ])}
                        >
                          <th scope="row">
                            {itemName(itemId, name, language)}
                          </th>
                          <td>
                            {displayRegionName(
                              site.regionId,
                              site.regionName,
                              language,
                            )}
                          </td>
                          <td>
                            {displaySiteName(
                              site.siteId,
                              site.siteName,
                              language,
                            )}
                          </td>
                          <td>
                            {amount.format(site.withdrawn.perMinute)} /min
                          </td>
                          <td>{amount.format(site.stored.perMinute)} /min</td>
                          <td>{signed.format(site.net.perMinute)} /min</td>
                        </tr>
                      )),
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          <section aria-labelledby="report-machines">
            <div className="report-heading">
              <h3 id="report-machines">{t.machines}</h3>
              <button
                type="button"
                className="panel-button"
                onClick={() => downloadReport(report, 'machines')}
              >
                {t.machinesCsv}
              </button>
            </div>
            {report.machines.length === 0 ? (
              <p>{t.noProductionMachines}</p>
            ) : (
              <div
                className="report-table-scroll"
                tabIndex={0}
                role="region"
                aria-labelledby="report-machines"
              >
                <table className="report-table">
                  <thead>
                    <tr>
                      <th>{t.region}</th>
                      <th>{t.site}</th>
                      <th>{t.machineTypeRecipe}</th>
                      <th>{t.machineCount}</th>
                      <th>{t.cyclesActualMaximum}</th>
                      <th>{t.utilization}</th>
                      <th>{t.statusDistribution}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.machines.map((row) => (
                      <tr
                        key={row.key}
                        onClick={() =>
                          selectEntities(
                            row.regionId,
                            row.siteId,
                            row.entityIds,
                            false,
                          )
                        }
                      >
                        <td>
                          {displayRegionName(
                            row.regionId,
                            row.regionName,
                            language,
                          )}
                        </td>
                        <td>
                          {displaySiteName(row.siteId, row.siteName, language)}
                        </td>
                        <th scope="row">
                          <button
                            type="button"
                            className="panel-button"
                            onClick={(event) => {
                              event.stopPropagation();
                              selectEntities(
                                row.regionId,
                                row.siteId,
                                row.entityIds,
                                false,
                              );
                            }}
                          >
                            {reportMachineName(row, language)}
                          </button>
                          <span className="report-recipe">
                            {localizedRecipeLabel(row.recipeName, t, amount)}
                          </span>
                        </th>
                        <td>{amount.format(row.count)}</td>
                        <td>
                          {amount.format(row.cyclesPerMinute)} /{' '}
                          {row.theoreticalPerMinute === null
                            ? '–'
                            : amount.format(row.theoreticalPerMinute)}
                        </td>
                        <td>
                          {row.utilizationPercent === null
                            ? '–'
                            : `${amount.format(row.utilizationPercent)} %`}
                        </td>
                        <td>
                          <ul className="report-states">
                            {reportStatuses.map((status) => (
                              <li key={status}>
                                {t[machineStatusKeys[status]]}{' '}
                                {amount.format(row.states[status])} %
                              </li>
                            ))}
                          </ul>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          <section aria-labelledby="report-bottlenecks">
            <h3 id="report-bottlenecks">{t.bottlenecks}</h3>
            <div className="report-bottlenecks">
              {(['no-input', 'output-blocked'] as const).map((status) => (
                <div key={status}>
                  <h4>{t[machineStatusKeys[status]]}</h4>
                  {report.bottlenecks[status].length === 0 ? (
                    <p>{t.none}</p>
                  ) : (
                    <table className="report-table">
                      <thead>
                        <tr>
                          <th>{t.region}</th>
                          <th>{t.site}</th>
                          <th>{t.machine}</th>
                          <th>{t.duration}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {report.bottlenecks[status].map(
                          ({
                            id,
                            regionId,
                            regionName,
                            siteId,
                            siteName,
                            name,
                            x,
                            y,
                            minutes,
                          }) => (
                            <tr key={JSON.stringify([regionId, siteId, id])}>
                              <td>
                                {displayRegionName(
                                  regionId,
                                  regionName,
                                  language,
                                )}
                              </td>
                              <td>
                                {displaySiteName(siteId, siteName, language)}
                              </td>
                              <th scope="row">
                                <button
                                  type="button"
                                  className="panel-button"
                                  onClick={() =>
                                    selectEntities(regionId, siteId, [id], true)
                                  }
                                >
                                  {machineNames.get(
                                    JSON.stringify([regionId, siteId, id]),
                                  ) ?? name}{' '}
                                  · X {x} · Y {y}
                                </button>
                              </th>
                              <td>{amount.format(minutes)} min</td>
                            </tr>
                          ),
                        )}
                      </tbody>
                    </table>
                  )}
                </div>
              ))}
            </div>
          </section>
          {report.fluids.length > 0 && (
            <section aria-labelledby="report-fluids">
              <h3 id="report-fluids">{t.productionFluids}</h3>
              <ul className="report-belts">
                {report.fluids.map(
                  ({
                    regionId,
                    regionName,
                    itemId,
                    name,
                    madePerMinute,
                    usedPerMinute,
                  }) => (
                    <li key={JSON.stringify([regionId, itemId])}>
                      {displayRegionName(regionId, regionName, language)} ·{' '}
                      {itemName(itemId, name, language)} · {t.produced}{' '}
                      {amount.format(madePerMinute)} {t.shortUnits}/min ·{' '}
                      {t.consumed} {amount.format(usedPerMinute)} {t.shortUnits}
                      /min
                    </li>
                  ),
                )}
              </ul>
            </section>
          )}
          <section aria-labelledby="report-belts">
            <h3 id="report-belts">{t.beltsAndPipes}</h3>
            {report.belts.length === 0 && report.pipes.length === 0 ? (
              <p>{t.noSaturatedRoutes}</p>
            ) : (
              <ul className="report-belts">
                {[
                  ...report.belts.map((row) => ({ ...row, pipe: false })),
                  ...report.pipes.map((row) => ({ ...row, pipe: true })),
                ].map(
                  (
                    {
                      regionId,
                      regionName,
                      siteId,
                      siteName,
                      start,
                      end,
                      itemsPerMinute,
                      cells,
                      pipe,
                    },
                    index,
                  ) => (
                    <li key={index}>
                      <strong>{t.fullCapacity}</strong> ·{' '}
                      {pipe ? `${t.pipe} · ` : ''}
                      {displayRegionName(regionId, regionName, language)} ·{' '}
                      {displaySiteName(siteId, siteName, language)} · X{' '}
                      {start.x}, Y {start.y} → X {end.x}, Y {end.y} ·{' '}
                      {amount.format(cells)} {cells === 1 ? t.tile : t.tiles} ·{' '}
                      {amount.format(itemsPerMinute)}{' '}
                      {pipe ? `${t.shortUnits}/min` : '/min'}
                    </li>
                  ),
                )}
              </ul>
            )}
          </section>
        </>
      )}
    </dialog>
  );
}

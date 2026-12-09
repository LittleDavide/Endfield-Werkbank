import type { Ref } from 'react';
import {
  reportCsv,
  reportStatuses,
  statusLabels,
  type SimulationReport,
} from '../sim/report';
import { formatSimulationTime } from './formatSimulationTime';

const amount = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 });
const signed = new Intl.NumberFormat('de-DE', {
  maximumFractionDigits: 2,
  signDisplay: 'exceptZero',
});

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
  net = false,
}: {
  value: { perMinute: number; perHour: number };
  net?: boolean;
}) {
  const format = net ? signed : amount;
  return (
    <td className="report-rate">
      {format.format(value.perMinute)} /min
      <br />
      {format.format(value.perHour)} /h
    </td>
  );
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
  return (
    <dialog
      ref={dialog}
      className="plan-dialog report-dialog"
      aria-labelledby="report-title"
    >
      <div className="report-heading">
        <h2 id="report-title">Bericht</h2>
        <form method="dialog">
          <button className="panel-button">Schließen</button>
        </form>
      </div>
      {report && (
        <>
          <p className="report-window">
            Messfenster für den eingeschwungenen Zustand: zweite Hälfte des
            Vorspulens ({formatSimulationTime(report.measuredFromMs)}–
            {formatSimulationTime(report.measuredToMs)}).
          </p>
          <section aria-labelledby="report-area">
            <h3 id="report-area">Gesamtübersicht</h3>
            <div className="report-table-scroll" tabIndex={0}>
              <table className="report-table">
                <thead>
                  <tr>
                    <th>Region</th>
                    <th>Baufläche</th>
                    <th>Belegte / bebaubare Kernfelder</th>
                    <th>Gebäude</th>
                    <th>Unversorgt</th>
                  </tr>
                </thead>
                <tbody>
                  {[
                    ...report.area.sites,
                    ...report.regions.map((region) => ({
                      ...region,
                      siteId: '',
                      siteName: 'Region gesamt',
                    })),
                    {
                      ...report.area,
                      regionId: '',
                      regionName: 'Alle Regionen',
                      siteId: '',
                      siteName: 'Gesamt',
                    },
                  ].map((area) => (
                    <tr key={JSON.stringify([area.regionId, area.siteId])}>
                      <td>{area.regionName}</td>
                      <th scope="row">{area.siteName}</th>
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
              <h3 id="report-depot">Depot-Bilanz je Region</h3>
              <button
                type="button"
                className="panel-button"
                onClick={() => downloadReport(report, 'depot')}
              >
                Depot als CSV
              </button>
            </div>
            {report.depot.length === 0 ? (
              <p>Kein Bestand oder Umschlag im Messfenster.</p>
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
                      <th>Region</th>
                      <th>Item</th>
                      <th>Zufluss</th>
                      <th>Entnahme</th>
                      <th>Einlagerung</th>
                      <th>Transfer ein</th>
                      <th>Transfer aus</th>
                      <th>Netto</th>
                      <th>Bestand am Ende</th>
                      <th>Warnungen</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.depot.map((row) => (
                      <tr key={JSON.stringify([row.regionId, row.itemId])}>
                        <td>{row.regionName}</td>
                        <th scope="row">
                          {row.name}
                          {row.fluid && ' (Einh.)'}
                        </th>
                        <ReportRate value={row.inflow} />
                        <ReportRate value={row.withdrawn} />
                        <ReportRate value={row.stored} />
                        <ReportRate value={row.transferIn} />
                        <ReportRate value={row.transferOut} />
                        <ReportRate value={row.net} net />
                        <td>{amount.format(row.endStock)}</td>
                        <td className="report-warning">
                          {row.emptyInHours !== null && (
                            <span>
                              läuft leer in ~{amount.format(row.emptyInHours)} h
                            </span>
                          )}
                          {row.capReached && <span>Grenze erreicht</span>}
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
              <h3 id="report-transfers">Transfers</h3>
              <button
                type="button"
                className="panel-button"
                onClick={() => downloadReport(report, 'transfers')}
              >
                Transfers als CSV
              </button>
            </div>
            {report.transfers.length ? (
              <div className="report-table-scroll" tabIndex={0}>
                <table className="report-table">
                  <thead>
                    <tr>
                      <th>Von</th>
                      <th>Nach</th>
                      <th>Item</th>
                      <th>Geplant</th>
                      <th>Tatsächlich</th>
                      <th>Warnungen im Messfenster</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.transfers.map((row) => (
                      <tr key={row.id}>
                        <td>{row.from}</td>
                        <td>{row.to}</td>
                        <th scope="row">{row.item}</th>
                        <ReportRate value={row.planned} />
                        <ReportRate value={row.actual} />
                        <td className="report-warning">
                          {row.starved > 0 && (
                            <span>
                              unterversorgt ({amount.format(row.starved)})
                            </span>
                          )}
                          {row.blocked > 0 && (
                            <span>
                              Ziel voll ({amount.format(row.blocked)})
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p>Keine Transfers eingerichtet.</p>
            )}
          </section>
          <section aria-labelledby="report-depot-sites">
            <h3 id="report-depot-sites">Depot-Flüsse je Baufläche</h3>
            {report.depot.every(({ sites }) => sites.length === 0) ? (
              <p>Keine Entnahme oder Einlagerung im Messfenster.</p>
            ) : (
              <div className="report-table-scroll" tabIndex={0}>
                <table className="report-table">
                  <thead>
                    <tr>
                      <th>Item</th>
                      <th>Region</th>
                      <th>Baufläche</th>
                      <th>Entnahme</th>
                      <th>Einlagerung</th>
                      <th>Netto</th>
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
                          <th scope="row">{name}</th>
                          <td>{site.regionName}</td>
                          <td>{site.siteName}</td>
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
              <h3 id="report-machines">Maschinen</h3>
              <button
                type="button"
                className="panel-button"
                onClick={() => downloadReport(report, 'machines')}
              >
                Maschinen als CSV
              </button>
            </div>
            {report.machines.length === 0 ? (
              <p>Keine Produktionsmaschinen im Plan.</p>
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
                      <th>Region</th>
                      <th>Baufläche</th>
                      <th>Typ und Rezept</th>
                      <th>Anzahl</th>
                      <th>Zyklen/min je Maschine (Ist / Max.)</th>
                      <th>Auslastung</th>
                      <th>Zustandsverteilung</th>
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
                        <td>{row.regionName}</td>
                        <td>{row.siteName}</td>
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
                            {row.typeName}
                          </button>
                          <span className="report-recipe">
                            {row.recipeName}
                          </span>
                        </th>
                        <td>{row.count}</td>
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
                                {statusLabels[status]}{' '}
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
            <h3 id="report-bottlenecks">Engpässe</h3>
            <div className="report-bottlenecks">
              {(['no-input', 'output-blocked'] as const).map((status) => (
                <div key={status}>
                  <h4>{statusLabels[status]}</h4>
                  {report.bottlenecks[status].length === 0 ? (
                    <p>Keine</p>
                  ) : (
                    <table className="report-table">
                      <thead>
                        <tr>
                          <th>Region</th>
                          <th>Baufläche</th>
                          <th>Maschine</th>
                          <th>Dauer</th>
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
                              <td>{regionName}</td>
                              <td>{siteName}</td>
                              <th scope="row">
                                <button
                                  type="button"
                                  className="panel-button"
                                  onClick={() =>
                                    selectEntities(regionId, siteId, [id], true)
                                  }
                                >
                                  {name} · X {x} · Y {y}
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
              <h3 id="report-fluids">
                Flüssigkeiten und Gase in der Produktion
              </h3>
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
                      {regionName} · {name} · erzeugt{' '}
                      {amount.format(madePerMinute)} Einh./min · verbraucht{' '}
                      {amount.format(usedPerMinute)} Einh./min
                    </li>
                  ),
                )}
              </ul>
            </section>
          )}
          <section aria-labelledby="report-belts">
            <h3 id="report-belts">Bänder und Rohre</h3>
            {report.belts.length === 0 && report.pipes.length === 0 ? (
              <p>Keine Strecken unter Volllast.</p>
            ) : (
              <ul className="report-belts">
                {[
                  ...report.belts.map((row) => ({ ...row, pipe: false })),
                  ...report.pipes.map((row) => ({ ...row, pipe: true })),
                ].map(
                  (
                    {
                      regionName,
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
                      <strong>Volllast</strong> · {pipe ? 'Rohr · ' : ''}
                      {regionName} · {siteName} · X {start.x}, Y {start.y} → X{' '}
                      {end.x}, Y {end.y} · {cells}{' '}
                      {cells === 1 ? 'Feld' : 'Felder'} ·{' '}
                      {amount.format(itemsPerMinute)}{' '}
                      {pipe ? 'Einh./min' : '/min'}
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

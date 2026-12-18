import { useRef, useState, useSyncExternalStore } from 'react';
import {
  speeds,
  type SimulationRunner,
  type SimulationSpeed,
} from '../workers/runner';
import { TICK_MS } from '../../../packages/engine/sim/topology';
import { formatSimulationTime } from './formatSimulationTime';
import { useLocale } from './localization/LocaleProvider';
import { localizedSimulationMessage } from './localization/appDiagnostic';
import { ReportDialog, type SelectReportEntities } from './ReportDialog';

export function SimulationControls({
  runner,
  disabled,
  selectEntities,
}: {
  runner: SimulationRunner;
  disabled: boolean;
  selectEntities: SelectReportEntities;
}) {
  const { language, t } = useLocale();
  const { running, speed, elapsedMs, fastForward, report } =
    useSyncExternalStore(runner.subscribe, runner.snapshot);
  const chooser = useRef<HTMLDialogElement>(null);
  const reportDialog = useRef<HTMLDialogElement>(null);
  const [period, setPeriod] = useState('1');
  const [hours, setHours] = useState('');
  const [error, setError] = useState<string | null>(null);
  const duration = Math.round(
    (period === 'custom'
      ? Number(hours.trim().replace(',', '.'))
      : period === '10min'
        ? 1 / 6
        : Number(period)) * 3_600_000,
  );
  const durationValid =
    Number.isSafeInteger(duration) && duration >= 2 * TICK_MS;

  async function run() {
    if (!durationValid) return;
    chooser.current?.close();
    setError(null);
    try {
      const result = await runner.fastForward(duration);
      if (result && result === runner.snapshot().report)
        reportDialog.current?.showModal();
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : 'Vorspulen fehlgeschlagen.',
      );
    }
  }

  return (
    <div className="simulation-controls" role="group" aria-label={t.simulation}>
      <span className="simulation-controls-title">{t.simulation}</span>
      <button
        type="button"
        className="panel-button"
        disabled={disabled || !!fastForward}
        onClick={() => (running ? runner.pause() : runner.start())}
      >
        {running ? t.pause : t.start}
      </button>
      <label>
        {t.speed}
        <select
          value={speed}
          disabled={disabled || !!fastForward}
          onChange={(event) =>
            runner.setSpeed(
              Number(event.currentTarget.value) as SimulationSpeed,
            )
          }
        >
          {speeds.map((value) => (
            <option key={value} value={value}>
              {value}×
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        className="panel-button"
        disabled={disabled}
        onClick={() => runner.reset()}
      >
        {t.reset}
      </button>
      <span
        className="simulation-time"
        data-testid="sim-time"
        aria-label={t.simulationTime}
      >
        {formatSimulationTime(elapsedMs)}
      </span>
      <button
        type="button"
        className="panel-button"
        disabled={disabled || !!fastForward}
        onClick={() => chooser.current?.showModal()}
      >
        {t.fastForward}
      </button>
      <button
        type="button"
        className="panel-button"
        disabled={disabled || !report}
        onClick={() => reportDialog.current?.showModal()}
      >
        {t.report}
      </button>
      {fastForward && (
        <div className="simulation-progress">
          <progress
            aria-label={t.fastForwardProgress}
            value={fastForward.elapsedMs}
            max={fastForward.totalMs}
          />
          <span>
            {formatSimulationTime(fastForward.elapsedMs)} /{' '}
            {formatSimulationTime(fastForward.totalMs)}
          </span>
          <button
            type="button"
            className="panel-button"
            onClick={runner.cancelFastForward}
          >
            {t.cancel}
          </button>
        </div>
      )}
      {error && (
        <span className="simulation-error" role="alert">
          {localizedSimulationMessage(error, language, t.fastForwardFailed)}
        </span>
      )}
      <dialog
        ref={chooser}
        className="plan-dialog"
        aria-labelledby="fast-forward-title"
      >
        <h2 id="fast-forward-title">{t.fastForward}</h2>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void run();
          }}
        >
          <label>
            {t.timePeriod}
            <select
              value={period}
              onChange={(event) => setPeriod(event.currentTarget.value)}
            >
              <option value="10min">10 min</option>
              <option value="1">1 h</option>
              <option value="4">4 h</option>
              <option value="8">8 h</option>
              <option value="custom">{t.custom}</option>
            </select>
          </label>
          {period === 'custom' && (
            <label>
              {t.hours}
              <input
                inputMode="decimal"
                value={hours}
                onChange={(event) => setHours(event.currentTarget.value)}
              />
            </label>
          )}
          <div className="plan-dialog-actions">
            <button
              type="button"
              className="panel-button"
              onClick={() => chooser.current?.close()}
            >
              {t.close}
            </button>
            <button
              type="submit"
              className="panel-button"
              disabled={!durationValid}
            >
              {t.fastForward}
            </button>
          </div>
        </form>
      </dialog>
      <ReportDialog
        dialog={reportDialog}
        report={report}
        selectEntities={(regionId, siteId, ids, focus) => {
          reportDialog.current?.close();
          selectEntities(regionId, siteId, ids, focus);
        }}
      />
    </div>
  );
}

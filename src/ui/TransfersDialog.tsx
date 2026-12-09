import { useRef, useState, type FormEvent } from 'react';
import { useStore } from 'zustand';
import type { PlanTransfer } from '../data/transfers';
import type { PlanSession } from './planSession';

const rate = new Intl.NumberFormat('de-DE', { maximumSignificantDigits: 16 });
const inputRate = new Intl.NumberFormat('de-DE', {
  maximumSignificantDigits: 21,
  useGrouping: false,
});
type Draft = Omit<PlanTransfer, 'perMinute'> & { perMinute: string };

export function TransfersDialog({
  plans,
  regions,
  disabled,
}: {
  plans: PlanSession;
  regions: readonly { id: string; name: string }[];
  disabled: boolean;
}) {
  const transfers = useStore(plans, (state) => state.transfers);
  const canUndo = useStore(plans, (state) => state.canUndoTransfer);
  const canRedo = useStore(plans, (state) => state.canRedoTransfer);
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const names = new Map(regions.map(({ id, name }) => [id, name]));
  const items = draft
    ? plans
        .getTransferItems(draft.fromRegion, draft.toRegion)
        .toSorted((a, b) => a.name.localeCompare(b.name, 'de'))
    : [];
  const perMinute = draft?.perMinute.trim() ?? '';
  const parsed = /^\d+(?:[,.]\d+)?$/.test(perMinute)
    ? Number(perMinute.replace(',', '.'))
    : NaN;
  const validRate =
    Number.isFinite(parsed) && parsed > 0 && parsed <= Number.MAX_SAFE_INTEGER;

  function edit(value: Draft | null) {
    setDraft(value);
    setError(null);
  }

  function add() {
    const fromRegion = plans.getState().regionId;
    const toRegion = regions.find(({ id }) => id !== fromRegion)?.id;
    if (toRegion)
      edit({
        id: crypto.randomUUID(),
        fromRegion,
        toRegion,
        itemId: '',
        perMinute: '',
      });
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || !validRate) {
      setError('Gib eine positive Menge pro Minute ein.');
      return;
    }
    try {
      plans.saveTransfer({ ...draft, perMinute: parsed });
      edit(null);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : 'Transfer konnte nicht gespeichert werden.',
      );
    }
  }

  return (
    <>
      <button
        type="button"
        className="panel-button"
        aria-haspopup="dialog"
        disabled={disabled || regions.length < 2}
        onClick={() => dialog.current?.showModal()}
      >
        Transfers
      </button>
      <dialog
        className="plan-dialog report-dialog depot-dialog"
        aria-labelledby="transfers-title"
        ref={dialog}
        onClose={() => edit(null)}
      >
        <div className="report-heading">
          <h2 id="transfers-title">Transfers</h2>
          <button
            type="button"
            className="panel-button"
            onClick={() => dialog.current?.close()}
          >
            Schließen
          </button>
        </div>
        <div className="plan-dialog-actions">
          <button
            type="button"
            className="panel-button"
            disabled={disabled || !!draft}
            onClick={add}
          >
            Hinzufügen
          </button>
          <button
            type="button"
            className="panel-button"
            disabled={disabled || !canUndo || !!draft}
            onClick={() => plans.undoTransfer()}
          >
            Rückgängig
          </button>
          <button
            type="button"
            className="panel-button"
            disabled={disabled || !canRedo || !!draft}
            onClick={() => plans.redoTransfer()}
          >
            Wiederholen
          </button>
        </div>
        {transfers.length ? (
          <div className="report-table-scroll" tabIndex={0}>
            <table className="report-table">
              <thead>
                <tr>
                  <th>Von</th>
                  <th>Nach</th>
                  <th>Item</th>
                  <th>Menge /min</th>
                  <th>Menge /h</th>
                  <th>Aktionen</th>
                </tr>
              </thead>
              <tbody>
                {transfers.map((row) => (
                  <tr key={row.id}>
                    <td>{names.get(row.fromRegion)}</td>
                    <td>{names.get(row.toRegion)}</td>
                    <th scope="row">
                      {plans
                        .getTransferItems(row.fromRegion, row.toRegion)
                        .find(({ id }) => id === row.itemId)?.name ??
                        row.itemId}
                    </th>
                    <td>{rate.format(row.perMinute)}</td>
                    <td>{rate.format(row.perMinute * 60)}</td>
                    <td>
                      <div className="plan-dialog-actions">
                        <button
                          type="button"
                          className="panel-button"
                          disabled={disabled || !!draft}
                          onClick={() =>
                            edit({
                              ...row,
                              perMinute: inputRate.format(row.perMinute),
                            })
                          }
                        >
                          Bearbeiten
                        </button>
                        <button
                          type="button"
                          className="panel-button"
                          disabled={disabled || !!draft}
                          onClick={() => plans.deleteTransfer(row.id)}
                        >
                          Löschen
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>Keine Transfers eingerichtet.</p>
        )}
        {draft && (
          <form className="transfer-form" onSubmit={save}>
            <label className="inspector-choice">
              Von
              <select
                value={draft.fromRegion}
                onChange={(event) => {
                  const fromRegion = event.currentTarget.value;
                  edit({
                    ...draft,
                    fromRegion,
                    toRegion:
                      fromRegion === draft.toRegion
                        ? draft.fromRegion
                        : draft.toRegion,
                    itemId: '',
                  });
                }}
              >
                {regions.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label className="inspector-choice">
              Nach
              <select
                value={draft.toRegion}
                onChange={(event) =>
                  edit({
                    ...draft,
                    toRegion: event.currentTarget.value,
                    itemId: '',
                  })
                }
              >
                {regions
                  .filter(({ id }) => id !== draft.fromRegion)
                  .map(({ id, name }) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
              </select>
            </label>
            <label className="inspector-choice">
              Item
              <select
                required
                value={draft.itemId}
                onChange={(event) =>
                  edit({ ...draft, itemId: event.currentTarget.value })
                }
              >
                <option value="">Item wählen</option>
                {items.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label className="inspector-choice">
              Menge pro Minute
              <input
                required
                inputMode="decimal"
                value={draft.perMinute}
                onChange={(event) =>
                  edit({ ...draft, perMinute: event.currentTarget.value })
                }
              />
            </label>
            <p>{validRate ? rate.format(parsed * 60) : '–'} pro Stunde</p>
            {error && <p role="alert">{error}</p>}
            <div className="plan-dialog-actions">
              <button
                type="button"
                className="panel-button"
                onClick={() => edit(null)}
              >
                Abbrechen
              </button>
              <button
                type="submit"
                className="panel-button"
                disabled={disabled}
              >
                Speichern
              </button>
            </div>
          </form>
        )}
      </dialog>
    </>
  );
}

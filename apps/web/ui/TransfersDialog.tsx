import { regionName as displayRegionName } from './localization/regionName';
import { useRef, useState, type FormEvent } from 'react';
import { useStore } from 'zustand';
import type { PlanTransfer } from '../../../packages/engine/data/transfers';
import { useLocale } from './localization/LocaleProvider';
import { itemName } from './localization/itemName';
import { makeNumberFormatter } from './localization/locale';
import type { PlanSession } from './planSession';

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
  const { language, t } = useLocale();
  const rate = makeNumberFormatter(language, { maximumSignificantDigits: 16 });
  const inputRate = makeNumberFormatter(language, {
    maximumSignificantDigits: 21,
    useGrouping: false,
  });
  const transfers = useStore(plans, (state) => state.transfers);
  const canUndo = useStore(plans, (state) => state.canUndoTransfer);
  const canRedo = useStore(plans, (state) => state.canRedoTransfer);
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const names = new Map(
    regions.map(({ id, name }) => [id, displayRegionName(id, name, language)]),
  );
  const label = ({ id, name }: { id: string; name: string }) =>
    itemName(id, name, language);
  const items = draft
    ? plans
        .getTransferItems(draft.fromRegion, draft.toRegion)
        .toSorted((a, b) => label(a).localeCompare(label(b), language))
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
      setError(t.positiveTransferRate);
      return;
    }
    try {
      plans.saveTransfer({ ...draft, perMinute: parsed });
      edit(null);
    } catch (reason) {
      setError(
        reason instanceof Error && language === 'de'
          ? reason.message
          : t.transferSaveFailed,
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
        {t.transfers}
      </button>
      <dialog
        className="plan-dialog report-dialog depot-dialog"
        aria-labelledby="transfers-title"
        ref={dialog}
        onClose={() => edit(null)}
      >
        <div className="report-heading">
          <h2 id="transfers-title">{t.transfers}</h2>
          <button
            type="button"
            className="panel-button"
            onClick={() => dialog.current?.close()}
          >
            {t.close}
          </button>
        </div>
        <div className="plan-dialog-actions">
          <button
            type="button"
            className="panel-button"
            disabled={disabled || !!draft}
            onClick={add}
          >
            {t.add}
          </button>
          <button
            type="button"
            className="panel-button"
            disabled={disabled || !canUndo || !!draft}
            onClick={() => plans.undoTransfer()}
          >
            {t.undo}
          </button>
          <button
            type="button"
            className="panel-button"
            disabled={disabled || !canRedo || !!draft}
            onClick={() => plans.redoTransfer()}
          >
            {t.redo}
          </button>
        </div>
        {transfers.length ? (
          <div className="report-table-scroll" tabIndex={0}>
            <table className="report-table">
              <thead>
                <tr>
                  <th>{t.from}</th>
                  <th>{t.to}</th>
                  <th>{t.item}</th>
                  <th>{t.amountPerMinuteShort}</th>
                  <th>{t.amountPerHourShort}</th>
                  <th>{t.actions}</th>
                </tr>
              </thead>
              <tbody>
                {transfers.map((row) => (
                  <tr key={row.id}>
                    <td>{names.get(row.fromRegion)}</td>
                    <td>{names.get(row.toRegion)}</td>
                    <th scope="row">
                      {itemName(
                        row.itemId,
                        plans
                          .getTransferItems(row.fromRegion, row.toRegion)
                          .find(({ id }) => id === row.itemId)?.name ??
                          row.itemId,
                        language,
                      )}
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
                          {t.edit}
                        </button>
                        <button
                          type="button"
                          className="panel-button"
                          disabled={disabled || !!draft}
                          onClick={() => plans.deleteTransfer(row.id)}
                        >
                          {t.delete}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>{t.emptyTransfers}</p>
        )}
        {draft && (
          <form className="transfer-form" onSubmit={save}>
            <label className="inspector-choice">
              {t.from}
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
                {regions.map(({ id }) => (
                  <option key={id} value={id}>
                    {names.get(id)}
                  </option>
                ))}
              </select>
            </label>
            <label className="inspector-choice">
              {t.to}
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
                  .map(({ id }) => (
                    <option key={id} value={id}>
                      {names.get(id)}
                    </option>
                  ))}
              </select>
            </label>
            <label className="inspector-choice">
              {t.item}
              <select
                required
                value={draft.itemId}
                onChange={(event) =>
                  edit({ ...draft, itemId: event.currentTarget.value })
                }
              >
                <option value="">{t.chooseItem}</option>
                {items.map((item) => (
                  <option key={item.id} value={item.id}>
                    {label(item)}
                  </option>
                ))}
              </select>
            </label>
            <label className="inspector-choice">
              {t.amountPerMinute}
              <input
                required
                inputMode="decimal"
                value={draft.perMinute}
                onChange={(event) =>
                  edit({ ...draft, perMinute: event.currentTarget.value })
                }
              />
            </label>
            <p>
              {validRate ? rate.format(parsed * 60) : '–'} {t.perHour}
            </p>
            {error && <p role="alert">{error}</p>}
            <div className="plan-dialog-actions">
              <button
                type="button"
                className="panel-button"
                onClick={() => edit(null)}
              >
                {t.cancel}
              </button>
              <button
                type="submit"
                className="panel-button"
                disabled={disabled}
              >
                {t.save}
              </button>
            </div>
          </form>
        )}
      </dialog>
    </>
  );
}

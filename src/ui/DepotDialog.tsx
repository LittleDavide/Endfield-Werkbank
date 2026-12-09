import { useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { useStore } from 'zustand';
import {
  depotSettingsSchema,
  emptyDepotSettings,
  type DepotSettings,
} from '../data/depotSettings';
import type { PlannerFixture } from '../data/schema';
import type { SimulationRunner } from '../sim/runner';
import type { PlanSession } from './planSession';

type Items = NonNullable<PlannerFixture['items']>;

export function DepotDialog({
  items,
  plans,
  runner,
  disabled,
}: {
  items: Items;
  plans: PlanSession;
  runner: SimulationRunner;
  disabled: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const settings =
    useStore(plans, (state) => state.depot) ?? emptyDepotSettings;
  return (
    <>
      <button
        type="button"
        className="panel-button"
        disabled={disabled}
        aria-haspopup="dialog"
        onClick={() => {
          setOpen(true);
          dialog.current?.showModal();
        }}
      >
        Depot
      </button>
      <dialog
        className="depot-dialog"
        aria-labelledby="depot-title"
        ref={dialog}
        onClose={() => setOpen(false)}
      >
        {open && (
          <DepotForm
            items={items}
            runner={runner}
            settings={settings}
            onClose={() => dialog.current?.close()}
            onSave={(next) => {
              plans.setDepot(next);
              dialog.current?.close();
            }}
            disabled={disabled}
          />
        )}
      </dialog>
    </>
  );
}

function DepotForm({
  items,
  runner,
  settings,
  onSave,
  onClose,
  disabled,
}: {
  items: Items;
  runner: SimulationRunner;
  settings: DepotSettings;
  onSave(settings: DepotSettings): void;
  onClose(): void;
  disabled: boolean;
}) {
  const [rows, setRows] = useState(() => [
    ...new Set([
      ...Object.keys(settings.initialStock),
      ...Object.keys(settings.inflowPerMinute),
    ]),
  ]);
  const [item, setItem] = useState('');
  const [error, setError] = useState<string | null>(null);
  const names = new Map(items.map(({ id, name }) => [id, name]));
  const label = (id: string) => names.get(id) ?? id;
  const available = items
    .filter(({ id }) => !rows.includes(id))
    .toSorted((a, b) => a.name.localeCompare(b.name, 'de'));

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const amounts = (field: 'stock' | 'inflow') =>
      Object.fromEntries(
        rows
          .map(
            (id) =>
              [
                id,
                Number(
                  String(form.get(`${field}:${id}`) ?? '')
                    .trim()
                    .replace(',', '.'),
                ),
              ] as const,
          )
          .filter(([, count]) => count !== 0),
      );
    const result = depotSettingsSchema.safeParse({
      cap: Number(form.get('cap')),
      initialStock: amounts('stock'),
      inflowPerMinute: amounts('inflow'),
    });
    if (!result.success) {
      const issue = result.error.issues[0];
      setError(
        issue?.code === 'custom'
          ? issue.message
          : 'Gib einen gültigen Startbestand, Zufluss und eine gültige Grenze ein.',
      );
      return;
    }
    onSave(result.data);
  }

  return (
    <form onSubmit={submit}>
      <header className="panel-header">
        <h2 id="depot-title">Depot</h2>
        <button
          className="panel-button"
          type="button"
          aria-label="Schließen"
          onClick={onClose}
        >
          ×
        </button>
      </header>
      <label className="inspector-choice">
        Depot-Grenze je Item
        <input
          type="number"
          name="cap"
          min="0"
          step="1"
          required
          defaultValue={settings.cap}
        />
      </label>
      <div className="depot-add">
        <select
          aria-label="Item hinzufügen"
          value={item}
          onChange={(event) => setItem(event.currentTarget.value)}
        >
          <option value="">Item auswählen</option>
          {available.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="panel-button"
          disabled={!item}
          onClick={() => {
            setRows([...rows, item]);
            setItem('');
          }}
        >
          Hinzufügen
        </button>
      </div>
      {!!rows.length && (
        <table className="depot-table">
          <thead>
            <tr>
              <th>Item</th>
              <th>Startbestand</th>
              <th>Zufluss (/min)</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((id) => (
              <tr key={id}>
                <th scope="row">{label(id)}</th>
                <td>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    name={`stock:${id}`}
                    aria-label={`Startbestand ${label(id)}`}
                    defaultValue={settings.initialStock[id] ?? 0}
                  />
                </td>
                <td>
                  <input
                    type="text"
                    inputMode="decimal"
                    name={`inflow:${id}`}
                    aria-label={`Zufluss ${label(id)} (/min)`}
                    defaultValue={String(
                      settings.inflowPerMinute[id] ?? 0,
                    ).replace('.', ',')}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <DepotInventory runner={runner} label={label} />
      {error && <p role="alert">{error}</p>}
      <div className="plan-dialog-actions">
        <button type="button" className="panel-button" onClick={onClose}>
          Abbrechen
        </button>
        <button type="submit" className="panel-button" disabled={disabled}>
          Speichern
        </button>
      </div>
    </form>
  );
}

function DepotInventory({
  runner,
  label,
}: {
  runner: SimulationRunner;
  label(id: string): string;
}) {
  const depot = useSyncExternalStore(
    runner.subscribe,
    () => runner.snapshot().depot,
  );
  const current = Object.entries(depot)
    .filter(([, count]) => count > 0)
    .sort(([a], [b]) => label(a).localeCompare(label(b), 'de'));
  return (
    <section className="depot-stock" aria-label="Aktueller Bestand">
      <h3>Aktueller Bestand</h3>
      {current.length ? (
        <dl>
          {current.map(([id, count]) => (
            <div key={id}>
              <dt>{label(id)}</dt>
              <dd data-testid={`depot-stock-${id}`}>{count}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p>Depot leer</p>
      )}
    </section>
  );
}

import { localizedPlanMessage } from './localization/appDiagnostic';
import { useLocale } from './localization/LocaleProvider';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useStore } from 'zustand';
import { MAX_PIPE_MARGIN } from '../../../packages/engine/domain/placement';
import type { PlanSummary } from '../storage/planStore';
import type { PlanSession } from './planSession';

type Action = 'create' | 'rename' | 'duplicate' | 'delete' | 'pipeMargin';

function planLabel(plan: PlanSummary, plans: readonly PlanSummary[]) {
  const matches = plans.filter(
    ({ id, name }) => id !== plan.id && name === plan.name,
  );
  if (!matches.length) return plan.name;
  let chars = 6;
  while (
    matches.some(({ id }) => id.slice(0, chars) === plan.id.slice(0, chars))
  )
    chars++;
  return `${plan.id.slice(0, chars)} · ${plan.name}`;
}

export function PlanMenu({ session }: { session: PlanSession }) {
  const { language, t } = useLocale();
  const actions = {
    pipeMargin: { title: t.pipeMargin, submit: t.save },
    create: { title: t.newPlan, submit: t.create },
    rename: { title: t.renamePlan, submit: t.rename },
    duplicate: { title: t.duplicatePlan, submit: t.duplicate },
    delete: { title: t.deletePlan, submit: t.delete },
  } satisfies Record<Action, { title: string; submit: string }>;
  const {
    active,
    plans,
    busy,
    error,
    notice,
    eventTags,
    pipeMargin,
    dirty,
    saveConflict,
  } = useStore(session);
  const [minimum, setMinimum] = useState(0);
  const activeGroups = eventTags ?? session.eventGroups;
  const [open, setOpen] = useState(false);
  const [backups, setBackups] = useState<PlanSummary[]>([]);
  const [action, setAction] = useState<Action | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (action && !dialog.current?.open) dialog.current?.showModal();
  }, [action]);

  function choose(next: Action) {
    setOpen(false);
    setMinimum(0);
    setAction(next);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!action) return;
    const data = new FormData(event.currentTarget);
    if (action === 'pipeMargin') {
      if (session.setPipeMargin(Number(data.get('pipeMargin'))))
        dialog.current?.close();
      else setMinimum(session.minimumPipeMargin());
      return;
    }
    const name = String(data.get('name') ?? '');
    dialog.current?.close();
    if (action === 'delete') void session.deleteCurrent();
    else void session[action](name);
  }

  async function readFile(file: File) {
    try {
      await session.importFile(file.name, await file.text());
    } catch {
      session.report(new Error('Die Datei konnte nicht gelesen werden.'));
    }
  }

  function download() {
    setOpen(false);
    const file = session.exportCurrent();
    if (!file) return;
    saveJson(file, active ? planLabel(active, plans) : file.name);
  }

  function saveJson(file: { contents: string }, label: string) {
    const url = URL.createObjectURL(
      new Blob([file.contents], { type: 'application/json' }),
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = label.replace(/[^\p{L}\p{N} _.-]/gu, '-') + '.json';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
    button.current?.focus();
  }

  const suggestedName =
    action === 'rename'
      ? active?.name
      : action === 'duplicate'
        ? `${active?.name} (${t.variant})`
        : t.newPlan;

  return (
    <div
      className="plan-control"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (!open || event.key !== 'Escape') return;
        event.stopPropagation();
        setOpen(false);
        button.current?.focus();
      }}
    >
      <button
        ref={button}
        type="button"
        className="panel-button"
        aria-expanded={open}
        aria-controls="plan-menu"
        disabled={busy}
        onClick={() => {
          if (!open) {
            session.clearError();
            if (session.shared) {
              void session.refreshPlans();
              void session
                .listLocalBackups()
                .then(setBackups)
                .catch(() => setBackups([]));
            }
          }
          setOpen(!open);
        }}
      >
        Plan
      </button>
      {open && (
        <div id="plan-menu" className="plan-dropdown">
          <div role="group" aria-label={t.planActions}>
            {session.shared && active && (
              <button
                type="button"
                disabled={!dirty || saveConflict}
                onClick={() => void session.flush()}
              >
                {t.save}
              </button>
            )}
            <button type="button" onClick={() => choose('create')}>
              {t.newAction}
            </button>
            <button
              type="button"
              disabled={!active}
              onClick={() => choose('rename')}
            >
              {t.rename}
            </button>
            <button
              type="button"
              disabled={!active}
              onClick={() => choose('duplicate')}
            >
              {t.duplicateAction}
            </button>
            <button
              type="button"
              disabled={!active}
              onClick={() => choose('delete')}
            >
              {t.delete}
            </button>
            <button type="button" disabled={!active} onClick={download}>
              {t.exportJson}
            </button>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                fileInput.current?.click();
                button.current?.focus();
              }}
            >
              {t.importJson}
            </button>
            <button
              type="button"
              disabled={!active}
              onClick={() => choose('pipeMargin')}
            >
              {t.pipeMargin} · {pipeMargin}
            </button>
          </div>
          {active && session.eventGroups.length > 0 && (
            <fieldset className="plan-event-groups">
              <legend>{t.planEventRecipes}</legend>
              {session.eventGroups.map((tag, index) => (
                <label key={tag}>
                  <input
                    type="checkbox"
                    checked={activeGroups.includes(tag)}
                    onChange={(event) => {
                      const value = new Set(activeGroups);
                      if (event.currentTarget.checked) value.add(tag);
                      else value.delete(tag);
                      session.setEventTags([...value].sort());
                    }}
                  />
                  {t.planEventGroup} {index + 1}
                </label>
              ))}
              {eventTags === undefined ? (
                <p>{t.planEventDefault}</p>
              ) : (
                <button
                  type="button"
                  onClick={() => session.setEventTags(undefined)}
                >
                  {t.planEventReset}
                </button>
              )}
            </fieldset>
          )}
          {session.shared && backups.length > 0 && (
            <details className="plan-list">
              <summary>{t.localPlanBackups}</summary>
              {backups.map((backup) => (
                <button
                  type="button"
                  key={backup.id}
                  onClick={() => {
                    void session
                      .exportLocalBackup(backup.id)
                      .then((file) => {
                        setOpen(false);
                        saveJson(file, planLabel(backup, backups));
                      })
                      .catch(session.report);
                  }}
                >
                  {planLabel(backup, backups)}
                </button>
              ))}
            </details>
          )}
          {plans.length > 0 && (
            <div className="plan-list" role="group" aria-label={t.savedPlans}>
              {plans.map((plan) => (
                <button
                  type="button"
                  key={plan.id}
                  aria-current={active?.id === plan.id ? 'true' : undefined}
                  onClick={() => {
                    setOpen(false);
                    void session.open(plan.id);
                  }}
                >
                  {planLabel(plan, plans)}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      <input
        ref={fileInput}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (file) void readFile(file);
        }}
      />
      <dialog
        ref={dialog}
        className="plan-dialog"
        aria-labelledby="plan-dialog-title"
        onClose={() => {
          setAction(null);
          button.current?.focus();
        }}
      >
        {action && (
          <form onSubmit={submit}>
            <header className="panel-header">
              <h2 id="plan-dialog-title">{actions[action].title}</h2>
            </header>
            {action === 'pipeMargin' ? (
              <>
                <p id="pipe-margin-help">{t.pipeMarginHelp}</p>
                <label>
                  {t.pipeMarginCells} (0–{MAX_PIPE_MARGIN})
                  <input
                    name="pipeMargin"
                    type="number"
                    required
                    min={0}
                    max={MAX_PIPE_MARGIN}
                    step={1}
                    defaultValue={pipeMargin}
                    aria-describedby="pipe-margin-help"
                    onChange={() => setMinimum(0)}
                  />
                </label>
                {minimum > 0 && (
                  <p role="alert">
                    {t.pipeMarginOccupied.replace('{min}', String(minimum))}
                  </p>
                )}
              </>
            ) : action === 'delete' ? (
              <p>
                {t.deletePrefix}
                {active ? planLabel(active, plans) : ''}
                {session.shared ? t.deleteSharedSuffix : t.deleteSuffix}
              </p>
            ) : (
              <label>
                {t.planName}{' '}
                <input
                  name="name"
                  type="text"
                  required
                  maxLength={120}
                  defaultValue={suggestedName}
                />
              </label>
            )}
            <div className="plan-dialog-actions">
              <button
                type="button"
                className="panel-button"
                onClick={() => dialog.current?.close()}
              >
                {t.cancel}
              </button>
              <button type="submit" className="panel-button">
                {actions[action].submit}
              </button>
            </div>
          </form>
        )}
      </dialog>
      {notice && !error && (
        <div className="plan-notice" role="status" data-testid="plan-notice">
          <span>{localizedPlanMessage(notice, language)}</span>
          <button
            className="panel-button"
            type="button"
            aria-label={t.dismissNotice}
            onClick={session.clearNotice}
          >
            ×
          </button>
        </div>
      )}
      {error && (
        <div className="plan-error" role="alert">
          <span>{localizedPlanMessage(error, language)}</span>
          <button
            className="panel-button"
            type="button"
            aria-label={t.dismissError}
            onClick={session.clearError}
          >
            ×
          </button>
        </div>
      )}
    </div>
  );
}

export function PlanStatus({ session }: { session: PlanSession }) {
  const { t } = useLocale();
  const active = useStore(session, (state) => state.active);
  const plans = useStore(session, (state) => state.plans);
  const dirty = useStore(session, (state) => state.dirty);
  const saveConflict = useStore(session, (state) => state.saveConflict);
  if (!active) return null;
  const label = planLabel(active, plans);

  return (
    <div className="toolbar-plan-status">
      <span
        className="active-plan-name"
        title={label}
        data-testid="active-plan"
      >
        {label}
      </span>
      <span className="plan-save-status" data-testid="plan-save-status">
        {saveConflict ? t.saveConflict : dirty ? t.saving : t.saved}
      </span>
    </div>
  );
}

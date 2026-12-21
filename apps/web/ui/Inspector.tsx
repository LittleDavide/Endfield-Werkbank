import { selectEventRecipes } from '../../../packages/engine/data/eventRecipes';
import { buildingName } from './localization/buildingName';
import { memo, type ReactNode } from 'react';
import { useStore } from 'zustand';
import type {
  BuildingDefinition,
  PlannerFixture,
} from '../../../packages/engine/data/schema';
import { unknownBuilding } from '../../../packages/engine/data/unknownBuilding';
import { conduitPairs } from '../../../packages/engine/domain/conduits';
import { storageSubmissionSeconds } from '../../../packages/engine/domain/storage';
import { portKey } from '../../../packages/engine/domain/ports';
import { recipeOutputMatchesPort } from '../../../packages/engine/domain/recipes';
import type { PlannerEditor } from '../editor/editor';
import type { SimulationRunner } from '../workers/runner';
import { RecipeDialog } from './RecipeDialog';
import { RecipePicker } from './RecipePicker';
import { BuildingIcon } from './BuildingIcon';
import { issueMessage } from './issueMessage';
import { SimulationMachineDetails } from './SimulationMachineDetails';

import { useLocale } from './localization/LocaleProvider';
import { itemName } from './localization/itemName';
import {
  makeNumberFormatter,
  sideLabelKeys,
  type Language,
} from './localization/locale';

const focusClass =
  'wb:focus-visible:[outline:2px_solid_var(--panel-rail)] wb:focus-visible:outline-offset-2';
const controlClass =
  'wb:py-(--space-1) wb:px-(--space-2) wb:[border:1px_solid_var(--border)] wb:bg-(--surface-alt) wb:text-(color:--text)';
const buttonClass = `${controlClass} ${focusClass} wb:[min-inline-size:var(--space-5)] wb:rounded-(--radius-sm) wb:[font-family:var(--font-heading)] wb:[font-weight:600] wb:text-(length:--text-body) wb:cursor-pointer wb:hover:border-(--text-muted) wb:disabled:text-(color:--text-muted) wb:disabled:cursor-default`;
const choiceClass =
  'wb:grid wb:gap-(--space-1) wb:[margin-block:var(--space-1)_var(--space-2)] wb:text-(length:--text-small)';
const selectClass = `${controlClass} ${focusClass} wb:[inline-size:100%] wb:[min-inline-size:0] wb:[min-block-size:var(--space-6)] wb:rounded-(--radius-panel)`;
const entityClass =
  'inspected-entity wb:[margin-block-start:var(--space-3)] wb:[padding-block-start:var(--space-2)] wb:[border-top:1px_solid_var(--border)] wb:[overflow-wrap:anywhere]';

function formatRecipe(
  {
    inputs,
    outputs,
    duration,
  }: NonNullable<BuildingDefinition['recipes']>[number],
  t: ReturnType<typeof useLocale>['t'],
  language: Language,
  format: (value: number) => string,
) {
  const materials = (items: typeof inputs) =>
    items
      .map(
        ({ itemId, name, quantity }) =>
          `${format(quantity)}× ${itemName(itemId, name, language)}`,
      )
      .join(' + ');
  return `${materials(inputs) || t.noRecipeInput} → ${materials(outputs) || t.noRecipeOutput} · ${format(duration)} s`;
}

export const Inspector = memo(function Inspector({
  fixture,
  editor,
  runner,
  editingDisabled,
  actions,
}: {
  fixture: PlannerFixture;
  editor: PlannerEditor;
  runner: SimulationRunner;
  editingDisabled: boolean;
  actions?: ReactNode;
}) {
  const { language, t } = useLocale();
  const format = makeNumberFormatter(language, {
    maximumSignificantDigits: 15,
  }).format;
  const recipeLabel = (
    recipe: NonNullable<BuildingDefinition['recipes']>[number],
  ) => formatRecipe(recipe, t, language, format);
  const eventTags = useStore(editor, (state) => state.eventTags);
  const recipeSelected = selectEventRecipes(eventTags);
  const selectedIds = useStore(editor, (state) => state.selectedIds);
  const entities = useStore(editor, (state) => state.layout.entities);
  const issues = useStore(editor, (state) => state.getIssues());
  const unpowered = useStore(
    editor,
    (state) => state.getPowerCoverage().unpowered,
  );
  if (!selectedIds.length && !issues.size) return null;

  const ids = new Set(selectedIds);
  const selected = entities.filter(({ id }) => ids.has(id));
  const state = editor.getState();
  const items = (fixture.items ?? [])
    .map((item) => ({ ...item, name: itemName(item.id, item.name, language) }))
    .sort((a, b) => a.name.localeCompare(b.name, language));
  const definition = (typeId: string) =>
    fixture.buildings.find(({ id }) => id === typeId) ??
    unknownBuilding(typeId);
  const definitions = new Map(
    fixture.buildings.map((building) => [building.id, building]),
  );
  const links = conduitPairs(
    entities.filter(({ id }) => !issues.has(id)),
    definitions,
  );
  const claimed = new Map<string, string>();
  for (const [inletId, outlet] of links) claimed.set(outlet.id, inletId);
  const otherIssues = entities.filter(
    ({ id }) => issues.has(id) && !ids.has(id),
  );
  return (
    <aside
      className="inspector"
      aria-label={t.inspector}
      data-testid="inspector"
    >
      {actions ?? (
        <header className="panel-header">
          <h2>{t.inspector}</h2>
          {!!selected.length && (
            <button
              type="button"
              className={buttonClass}
              aria-label={t.clearSelection}
              onClick={() => state.selectAt(null)}
            >
              ×
            </button>
          )}
        </header>
      )}
      {selected.length > 1 && (
        <p className="selection-count">
          {language === 'de'
            ? `${selected.length} ausgewählt`
            : `${selected.length} selected`}
        </p>
      )}
      {otherIssues.length > 0 && (
        <section className={entityClass}>
          <details open={!selected.length}>
            <summary>
              {language === 'de'
                ? `Markierte Entitäten (${otherIssues.length})`
                : `Flagged entities (${otherIssues.length})`}
            </summary>
            <ul>
              {otherIssues.map(({ id, typeId, x, y }) => (
                <li key={id}>
                  <button
                    type="button"
                    className={buttonClass}
                    onClick={() => state.selectEntity(id)}
                  >
                    {buildingName(definition(typeId), language)} · X {x} · Y {y}
                  </button>
                </li>
              ))}
            </ul>
          </details>
        </section>
      )}
      {selected.map((entity) => {
        const building = definition(entity.typeId);
        const issue = issues.get(entity.id);
        const ports = state.inspectPorts(entity);
        const connected = ports.filter((port) => port.connected).length;
        const recipeId = entity.config?.recipeId ?? '';
        const recipes = building.solidStorage
          ? []
          : (building.recipes?.filter(recipeSelected) ?? []);
        const savedRecipe = building.recipes?.find(({ id }) => id === recipeId);
        const disabledRecipe = savedRecipe && !recipeSelected(savedRecipe);
        const selectedRecipe = disabledRecipe ? undefined : savedRecipe;
        const inletId = claimed.get(entity.id);
        const inlet = inletId && entities.find(({ id }) => id === inletId);
        const partner = links.get(entity.id);
        const submitSeconds = storageSubmissionSeconds(building);
        const picker = !building.solidStorage && (
          <>
            {' '}
            {disabledRecipe && (
              <p className="tool-lock">{t.disabledEventRecipe}</p>
            )}
            {!!building.recipes?.length && (
              <RecipePicker
                choiceClass={choiceClass}
                selectClass={selectClass}
                recipes={recipes}
                items={items}
                value={recipeId}
                unavailableLabel={
                  selectedRecipe
                    ? undefined
                    : disabledRecipe
                      ? t.inactiveRecipe
                      : t.unknownRecipe
                }
                disabled={editingDisabled}
                onChange={(value) =>
                  state.execute({
                    kind: 'set-recipe',
                    id: entity.id,
                    recipeId: value || undefined,
                  })
                }
              />
            )}
          </>
        );
        return (
          <section key={entity.id} className={entityClass}>
            <h3>
              <BuildingIcon icon={building.icon} />
              {buildingName(building, language)}
            </h3>
            {actions !== undefined && picker}
            {issue && (
              <p className="entity-issue" data-testid="entity-issue">
                {issueMessage(issue, language)}
              </p>
            )}
            {!building.removable && (
              <p className="tool-lock">{t.notRemovable}</p>
            )}
            {building.unique && <p className="tool-lock">{t.uniqueBuilding}</p>}
            <dl className="inspector-values">
              <dt>{t.position}</dt>
              <dd>
                X {entity.x} · Y {entity.y}
              </dd>
              <dt>{t.rotation}</dt>
              <dd>{entity.rotation}°</dd>
              {building.power !== undefined && (
                <>
                  <dt>{t.powerDemand}</dt>
                  <dd>{format(building.power)}</dd>
                </>
              )}
              {(building.power ?? 0) > 0 && (
                <>
                  <dt>{t.powerSupply}</dt>
                  <dd>
                    {unpowered.has(entity.id) ? t.unpowered : t.poweredByPylon}
                  </dd>
                </>
              )}
            </dl>
            {!!building.solidStorage && (
              <dl className="inspector-values">
                <dt>{t.storageCapacity}</dt>
                <dd>
                  {format(
                    entity.config?.reserve && !entity.config.submitToDepot
                      ? Math.min(
                          building.solidStorage,
                          entity.config.reserve.capacity,
                        )
                      : building.solidStorage,
                  )}
                </dd>
              </dl>
            )}
            {submitSeconds !== undefined && (
              <label className={choiceClass}>
                {t.storageMode}
                <select
                  className={selectClass}
                  disabled={editingDisabled}
                  value={entity.config?.submitToDepot ? 'depot' : 'local'}
                  onChange={(event) =>
                    state.execute({
                      kind: 'set-storage-mode',
                      id: entity.id,
                      submitToDepot: event.currentTarget.value === 'depot',
                    })
                  }
                >
                  <option value="local">{t.storageLocal}</option>
                  <option value="depot">{t.storageDepot}</option>
                </select>
              </label>
            )}
            <SimulationMachineDetails
              runner={runner}
              regionId={fixture.region.id}
              siteId={fixture.site.id}
              id={entity.id}
              items={fixture.items}
            />
            {actions === undefined && picker}
            {building.conduitEnd === 'inlet' && (
              <label className={choiceClass}>
                {t.linkConduitOutlet}
                <select
                  className={selectClass}
                  value={partner?.id ?? ''}
                  disabled={editingDisabled}
                  onChange={(event) =>
                    state.execute({
                      kind: 'set-conduit-outlet',
                      id: entity.id,
                      outletId: event.currentTarget.value || undefined,
                    })
                  }
                >
                  <option value="">{t.unlinkedDepot}</option>
                  {entities
                    .filter(
                      (candidate) =>
                        definitions.get(candidate.typeId)?.conduitEnd ===
                          'outlet' &&
                        !issues.has(candidate.id) &&
                        (!claimed.has(candidate.id) ||
                          claimed.get(candidate.id) === entity.id),
                    )
                    .map((outlet) => (
                      <option key={outlet.id} value={outlet.id}>
                        {t.conduitOutlet} · X {outlet.x} · Y {outlet.y}
                      </option>
                    ))}
                </select>
              </label>
            )}
            {inlet && (
              <p>
                {t.linkedToConduitInlet} · X {inlet.x} · Y {inlet.y}
              </p>
            )}
            {!!recipes.length && (
              <RecipeDialog
                triggerClassName={`${buttonClass} wb:my-(--space-2)`}
                recipes={recipes}
                current={recipeId}
                disabled={editingDisabled}
                onApply={(id) =>
                  state.execute({
                    kind: 'set-recipe',
                    id: entity.id,
                    recipeId: id,
                  })
                }
              />
            )}
            {ports.length ? (
              <details>
                <summary>
                  {t.ports}{' '}
                  <span>
                    {language === 'de'
                      ? `${connected} von ${ports.length} verbunden`
                      : `${connected} of ${ports.length} connected`}
                  </span>
                </summary>
                <ul>
                  {ports.map((port, index) => {
                    const basePort = building.ports[index];
                    const activation = basePort?.activation;
                    const controller = building.transport === 'admission';
                    const recipeOutlet =
                      building.configurableRecipeOutputs &&
                      basePort?.kind === 'out';
                    const available = items.filter((item) =>
                      recipeOutlet
                        ? recipeOutputMatchesPort(
                            selectedRecipe,
                            basePort,
                            item,
                          )
                        : item.transport === (port.medium ?? 'belt') &&
                          (!port.fluidDomain ||
                            item.fluidDomain === port.fluidDomain),
                    );
                    const outputKey =
                      basePort?.kind === 'out' &&
                      ((building.depot && !inlet) ||
                        controller ||
                        (recipeOutlet && available.length))
                        ? portKey(basePort)
                        : undefined;
                    const configuredItem =
                      (outputKey && entity.config?.portItems?.[outputKey]) ||
                      '';
                    const itemId =
                      recipeOutlet &&
                      !available.some(({ id }) => id === configuredItem)
                        ? ''
                        : configuredItem;
                    const limit = outputKey
                      ? entity.config?.portLimits?.[outputKey]
                      : undefined;
                    return (
                      <li key={index}>
                        {port.kind === 'in' ? t.inputPort : t.outputPort}{' '}
                        {t[sideLabelKeys[port.side]]} {port.index + 1}
                        {port.medium && ` · ${t.pipe}`}
                        {activation &&
                          ` · ${t.activation}: ${items.find(({ id }) => id === activation.itemId)?.name ?? itemName(activation.itemId, activation.itemId, language)} (${format(activation.perMinute)}/min)`}
                        {' · '}
                        {port.connected ? t.linkedPort : t.freePort}
                        {outputKey && (
                          <label className={choiceClass}>
                            {controller
                              ? port.medium === 'pipe'
                                ? t.allowedFluid
                                : t.allowedItem
                              : language === 'de'
                                ? `${recipeOutlet ? 'Produkt' : 'Item'} für Ausgang ${t[sideLabelKeys[port.side]]} ${port.index + 1}`
                                : `${recipeOutlet ? 'Product' : 'Item'} for ${t[sideLabelKeys[port.side]]} output ${port.index + 1}`}
                            <select
                              className={selectClass}
                              disabled={editingDisabled}
                              value={itemId}
                              onChange={(event) =>
                                state.execute({
                                  kind: 'set-port-item',
                                  id: entity.id,
                                  port: outputKey,
                                  itemId:
                                    event.currentTarget.value || undefined,
                                })
                              }
                            >
                              <option value="">
                                {controller
                                  ? t.noFilter
                                  : recipeOutlet
                                    ? t.automatic
                                    : t.noItem}
                              </option>
                              {itemId &&
                                !available.some(({ id }) => id === itemId) && (
                                  <option value={itemId} disabled>
                                    {t.unknownItem} ({itemId})
                                  </option>
                                )}
                              {available.map(({ id, name }) => (
                                <option key={id} value={id}>
                                  {name}
                                </option>
                              ))}
                            </select>
                          </label>
                        )}
                        {controller && outputKey && (
                          <label className={choiceClass}>
                            {t.controllerLimit}
                            <input
                              className={focusClass}
                              key={limit ?? 'unset'}
                              disabled={editingDisabled}
                              type="number"
                              min="0"
                              step="any"
                              placeholder={t.unlimited}
                              defaultValue={limit ?? ''}
                              onKeyDown={(event) => {
                                if (event.key === 'Enter')
                                  event.currentTarget.blur();
                              }}
                              onBlur={(event) => {
                                const input = event.currentTarget;
                                const perMinute =
                                  input.value === ''
                                    ? undefined
                                    : input.valueAsNumber;
                                if (
                                  input.validity.valid &&
                                  (perMinute === undefined || perMinute > 0)
                                )
                                  state.execute({
                                    kind: 'set-controller-limit',
                                    id: entity.id,
                                    port: outputKey,
                                    perMinute,
                                  });
                                else input.value = String(limit ?? '');
                              }}
                            />
                          </label>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </details>
            ) : (
              <p className="tool-lock">{t.noPorts}</p>
            )}
            {!!recipes.length && (
              <details>
                <summary>
                  {t.recipes} <span>{recipes.length}</span>
                </summary>
                <ul>
                  {recipes.map((recipe) => (
                    <li key={recipe.id}>{recipeLabel(recipe)}</li>
                  ))}
                </ul>
              </details>
            )}
          </section>
        );
      })}
    </aside>
  );
});

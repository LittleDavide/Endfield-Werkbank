import { memo, type CSSProperties } from 'react';
import { useStore } from 'zustand';
import type { BuildingDefinition, PlannerFixture } from '../data/schema';
import { unknownBuilding } from '../data/unknownBuilding';
import { conduitPairs } from '../domain/conduits';
import { portKey, type Port } from '../domain/ports';
import { recipeOutputMatchesPort } from '../domain/recipes';
import type { PlannerEditor } from '../editor/editor';
import { itemIconUrl } from '../render/icons';
import type { SimulationRunner } from '../sim/runner';
import { RecipeDialog } from './RecipeDialog';
import { BuildingIcon } from './BuildingIcon';
import { issueMessage } from './issueMessage';
import { SimulationMachineDetails } from './SimulationMachineDetails';

const sideNames: Record<Port['side'], string> = {
  N: 'Norden',
  E: 'Osten',
  S: 'Süden',
  W: 'Westen',
};

function recipeLabel({
  inputs,
  outputs,
  duration,
}: NonNullable<BuildingDefinition['recipes']>[number]) {
  const materials = (items: typeof inputs) =>
    items.map(({ name, quantity }) => `${quantity}× ${name}`).join(' + ');
  return `${materials(inputs) || 'Ohne Eingabe'} → ${materials(outputs) || 'Ohne Ausgabe'} · ${duration} s`;
}

function recipeProductIcons(
  outputs: NonNullable<BuildingDefinition['recipes']>[number]['outputs'],
): CSSProperties | undefined {
  const products = new Set(outputs.map(({ itemId }) => itemId));
  const icons = [...products].map(itemIconUrl).filter((url) => !!url);
  if (!icons.length) return undefined;

  const size = 1.5;
  const gap = 0.25;
  return {
    '--recipe-products': icons
      .map(
        (url, index) =>
          `url(${JSON.stringify(url)}) ${index * (size + gap)}rem center / ${size}rem ${size}rem no-repeat`,
      )
      .join(', '),
    '--recipe-products-width': `${icons.length * (size + gap) - gap}rem`,
  } as CSSProperties;
}

export const Inspector = memo(function Inspector({
  fixture,
  editor,
  runner,
  editingDisabled,
}: {
  fixture: PlannerFixture;
  editor: PlannerEditor;
  runner: SimulationRunner;
  editingDisabled: boolean;
}) {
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
  const items =
    fixture.items?.toSorted((a, b) => a.name.localeCompare(b.name, 'de')) ?? [];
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
    <aside className="inspector" aria-label="Inspektor" data-testid="inspector">
      <header className="panel-header">
        <h2>Inspektor</h2>
        {!!selected.length && (
          <button
            type="button"
            className="panel-button"
            aria-label="Auswahl aufheben"
            onClick={() => state.selectAt(null)}
          >
            ×
          </button>
        )}
      </header>
      {selected.length > 1 && (
        <p className="selection-count">{selected.length} ausgewählt</p>
      )}
      {otherIssues.length > 0 && (
        <section className="inspected-entity">
          <details open={!selected.length}>
            <summary>Markierte Entitäten ({otherIssues.length})</summary>
            <ul>
              {otherIssues.map(({ id, typeId, x, y }) => (
                <li key={id}>
                  <button
                    type="button"
                    className="panel-button"
                    onClick={() => state.selectEntity(id)}
                  >
                    {definition(typeId).name} · X {x} · Y {y}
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
        const selectedRecipe = building.recipes?.find(
          ({ id }) => id === recipeId,
        );
        const inletId = claimed.get(entity.id);
        const inlet = inletId && entities.find(({ id }) => id === inletId);
        const partner = links.get(entity.id);
        return (
          <section key={entity.id} className="inspected-entity">
            <h3>
              <BuildingIcon icon={building.icon} />
              {building.name}
            </h3>
            {issue && (
              <p className="entity-issue" data-testid="entity-issue">
                {issueMessage(issue)}
              </p>
            )}
            {!building.removable && <p className="tool-lock">Nicht löschbar</p>}
            {building.unique && (
              <p className="tool-lock">Einmal pro Baufläche</p>
            )}
            <dl className="inspector-values">
              <dt>Position</dt>
              <dd>
                X {entity.x} · Y {entity.y}
              </dd>
              <dt>Rotation</dt>
              <dd>{entity.rotation}°</dd>
              {building.power !== undefined && (
                <>
                  <dt>Strombedarf</dt>
                  <dd>{building.power}</dd>
                </>
              )}
              {(building.power ?? 0) > 0 && (
                <>
                  <dt>Stromversorgung</dt>
                  <dd>
                    {unpowered.has(entity.id)
                      ? 'Nicht versorgt'
                      : 'Versorgt durch Strommast'}
                  </dd>
                </>
              )}
            </dl>
            <SimulationMachineDetails
              runner={runner}
              regionId={fixture.region.id}
              siteId={fixture.site.id}
              id={entity.id}
              items={fixture.items}
            />
            {!!building.recipes?.length && (
              <label className="inspector-choice">
                Rezept
                <select
                  className="recipe-picker"
                  disabled={editingDisabled}
                  value={recipeId}
                  onChange={(event) =>
                    state.execute({
                      kind: 'set-recipe',
                      id: entity.id,
                      recipeId: event.currentTarget.value || undefined,
                    })
                  }
                >
                  <option value="">Kein Rezept</option>
                  {recipeId &&
                    !building.recipes.some(({ id }) => id === recipeId) && (
                      <option value={recipeId} disabled>
                        Unbekanntes Rezept ({recipeId})
                      </option>
                    )}
                  {building.recipes.map((recipe) => (
                    <option
                      key={recipe.id}
                      value={recipe.id}
                      style={recipeProductIcons(recipe.outputs)}
                    >
                      {recipeLabel(recipe)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {building.conduitEnd === 'inlet' && (
              <label className="inspector-choice">
                Leitungsauslass koppeln
                <select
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
                  <option value="">Depot (nicht gekoppelt)</option>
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
                        Leitungsauslass · X {outlet.x} · Y {outlet.y}
                      </option>
                    ))}
                </select>
              </label>
            )}
            {inlet && (
              <p>
                Gekoppelt mit Leitungseinlass · X {inlet.x} · Y {inlet.y}
              </p>
            )}
            {!!building.recipes?.length && (
              <RecipeDialog
                recipes={building.recipes}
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
                  Ports{' '}
                  <span>
                    {connected} von {ports.length} verbunden
                  </span>
                </summary>
                <ul>
                  {ports.map((port, index) => {
                    const basePort = building.ports[index];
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
                        {port.kind === 'in' ? 'Eingang' : 'Ausgang'}{' '}
                        {sideNames[port.side]} {port.index + 1}
                        {port.medium && ' · Rohr'}
                        {basePort?.activation &&
                          ` · Aktivierung: ${items.find(({ id }) => id === basePort.activation!.itemId)?.name ?? basePort.activation.itemId} (${basePort.activation.perMinute}/min)`}
                        {' · '}
                        {port.connected ? 'Verbunden' : 'Frei'}
                        {outputKey && (
                          <label className="inspector-choice">
                            {controller
                              ? port.medium === 'pipe'
                                ? 'Erlaubter Stoff'
                                : 'Erlaubtes Item'
                              : `${recipeOutlet ? 'Produkt' : 'Item'} für Ausgang ${sideNames[port.side]} ${port.index + 1}`}
                            <select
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
                                  ? 'Kein Filter'
                                  : recipeOutlet
                                    ? 'Automatisch'
                                    : 'Kein Item'}
                              </option>
                              {itemId &&
                                !available.some(({ id }) => id === itemId) && (
                                  <option value={itemId} disabled>
                                    Unbekanntes Item ({itemId})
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
                          <label className="inspector-choice">
                            Mengenlimit (Einheiten/min)
                            <input
                              key={limit ?? 'unset'}
                              disabled={editingDisabled}
                              type="number"
                              min="0"
                              step="any"
                              placeholder="Ohne Limit"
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
              <p className="tool-lock">Keine Ports</p>
            )}
            {!!building.recipes?.length && (
              <details>
                <summary>
                  Rezepte <span>{building.recipes.length}</span>
                </summary>
                <ul>
                  {building.recipes.map((recipe) => (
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

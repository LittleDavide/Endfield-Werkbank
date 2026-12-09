import { useLocale } from './localization/LocaleProvider';
import { useRef, useState } from 'react';
import type { BuildingDefinition } from '../data/schema';
import { itemIconUrl } from '../render/icons';

type Recipe = NonNullable<BuildingDefinition['recipes']>[number];

export function RecipeDialog({
  recipes,
  current,
  disabled,
  onApply,
}: {
  recipes: readonly Recipe[];
  current: string;
  disabled: boolean;
  onApply: (id: string) => void;
}) {
  const { t } = useLocale();
  const dialog = useRef<HTMLDialogElement>(null);
  const [choice, setChoice] = useState('');
  const recipe = recipes.find(({ id }) => id === choice);
  return (
    <>
      <button
        type="button"
        className="panel-button recipe-details"
        aria-haspopup="dialog"
        onClick={() => {
          setChoice(
            recipes.some(({ id }) => id === current)
              ? current
              : (recipes[0]?.id ?? ''),
          );
          dialog.current?.showModal();
        }}
      >
        {t.recipeDetails}
      </button>
      <dialog
        ref={dialog}
        className="plan-dialog recipe-dialog"
        aria-label={t.selectRecipe}
      >
        <h2>{t.selectRecipe}</h2>
        <div className="recipe-columns">
          <label>
            {t.previewRecipe}
            <select
              value={choice}
              onChange={(event) => setChoice(event.target.value)}
            >
              {recipes.map((item) => (
                <option value={item.id} key={item.id}>
                  {item.outputs.map((output) => output.name).join(' + ') ||
                    item.inputs.map((input) => input.name).join(' + ')}{' '}
                  · {item.duration} s
                </option>
              ))}
            </select>
          </label>
          {recipe && (
            <section>
              <strong>
                {t.cycle} · {recipe.duration} s
              </strong>
              {(
                [
                  [t.inputs, recipe.inputs, false],
                  [t.outputs, recipe.outputs, true],
                ] as const
              ).map(([label, materials, showProductIcons]) => (
                <div key={label}>
                  <h3>{label}</h3>
                  {materials.length ? (
                    <ul>
                      {materials.map((material) => {
                        const icon =
                          showProductIcons && itemIconUrl(material.itemId);
                        return (
                          <li key={material.itemId}>
                            {icon && (
                              <img
                                className="recipe-product-icon"
                                src={icon}
                                alt=""
                              />
                            )}
                            {material.quantity} × {material.name}
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    t.none
                  )}
                </div>
              ))}
            </section>
          )}
        </div>
        <div className="plan-dialog-actions">
          <button
            type="button"
            className="panel-button"
            onClick={() => dialog.current?.close()}
          >
            {t.close}
          </button>
          <button
            type="button"
            className="panel-button module-launch"
            disabled={disabled || !recipe}
            onClick={() => {
              if (choice !== current) onApply(choice);
              dialog.current?.close();
            }}
          >
            {t.applyRecipe}
          </button>
        </div>
      </dialog>
    </>
  );
}

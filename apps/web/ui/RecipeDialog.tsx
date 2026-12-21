import { useLocale } from './localization/LocaleProvider';
import { itemName } from './localization/itemName';
import { useRef, useState } from 'react';
import type { BuildingDefinition } from '../../../packages/engine/data/schema';
import { itemIconUrl } from '../render/icons';

type Recipe = NonNullable<BuildingDefinition['recipes']>[number];

export function RecipeDialog({
  triggerClassName,
  recipes,
  current,
  disabled,
  onApply,
}: {
  triggerClassName: string;
  recipes: readonly Recipe[];
  current: string;
  disabled: boolean;
  onApply: (id: string) => void;
}) {
  const { language, t } = useLocale();
  const materialLabel = ({ itemId, name }: Recipe['inputs'][number]) =>
    itemName(itemId, name, language);
  const dialog = useRef<HTMLDialogElement>(null);
  const [choice, setChoice] = useState('');
  const recipe = recipes.find(({ id }) => id === choice);
  return (
    <>
      <button
        type="button"
        className={triggerClassName}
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
                  {item.outputs.map(materialLabel).join(' + ') ||
                    item.inputs.map(materialLabel).join(' + ')}{' '}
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
                            {material.quantity} × {materialLabel(material)}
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

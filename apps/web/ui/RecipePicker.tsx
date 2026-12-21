import { createElement } from 'react';
import type { BuildingDefinition } from '../../../packages/engine/data/schema';
import { itemIconUrl } from '../render/icons';
import { useLocale } from './localization/LocaleProvider';
import { itemName } from './localization/itemName';
import { makeNumberFormatter } from './localization/locale';

type Recipe = NonNullable<BuildingDefinition['recipes']>[number];

const customizableSelect =
  Boolean(Reflect.get(globalThis, 'HTMLSelectedContentElement')) &&
  CSS.supports('appearance', 'base-select') &&
  CSS.supports('selector(::picker(select))');

function RecipeProducts({
  label,
  itemIds,
}: {
  label: string;
  itemIds: string[];
}) {
  return (
    <span className="recipe-picker-item">
      {itemIds.map((id) => {
        const icon = itemIconUrl(id);
        return icon ? (
          <img className="recipe-product-icon" src={icon} alt="" key={id} />
        ) : null;
      })}
      <span>{label}</span>
    </span>
  );
}

export function RecipePicker({
  choiceClass,
  selectClass,
  recipes,
  items,
  value,
  unavailableLabel,
  disabled,
  onChange,
}: {
  choiceClass: string;
  selectClass: string;
  recipes: readonly Recipe[];
  items: readonly { id: string; name: string }[];
  value: string;
  unavailableLabel?: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const { language, t } = useLocale();
  const format = makeNumberFormatter(language, {
    maximumSignificantDigits: 15,
  }).format;
  const materialName = ({ itemId, name }: Recipe['inputs'][number]) =>
    itemName(itemId, name, language);
  const choices = recipes.map((recipe) => {
    const materials = [
      ...new Map(
        (recipe.outputs.length ? recipe.outputs : recipe.inputs).map((item) => [
          item.itemId,
          item,
        ]),
      ).values(),
    ];
    const label = materials.map(materialName).join(' + ') || t.noRecipeOutput;
    const environment = recipe.environmentItemId;
    const variation = [
      ...recipe.inputs.map(
        (item) => `${format(item.quantity)}× ${materialName(item)}`,
      ),
      ...(environment
        ? [items.find(({ id }) => id === environment)?.name ?? environment]
        : []),
    ].join(' + ');
    return {
      recipe,
      label,
      itemIds: materials.map(({ itemId }) => itemId),
      variation,
    };
  });
  const selected = choices.find(({ recipe }) => recipe.id === value);

  return (
    <label className={`inspector-choice ${choiceClass}`}>
      {t.recipe}
      <span className="recipe-picker-control">
        {!customizableSelect && selected && (
          <span aria-hidden="true" className="recipe-picker-fallback">
            <RecipeProducts {...selected} />
          </span>
        )}
        <select
          className={`${selectClass} ${
            customizableSelect
              ? 'recipe-picker'
              : selected
                ? 'recipe-picker-native recipe-picker-native-summary'
                : 'recipe-picker-native'
          }`}
          disabled={disabled}
          value={value}
          onChange={(event) => onChange(event.currentTarget.value)}
        >
          {customizableSelect && (
            <button type="button">{createElement('selectedcontent')}</button>
          )}
          <option value="">{t.noRecipe}</option>
          {value && unavailableLabel && (
            <option value={value} disabled>
              {unavailableLabel} ({value})
            </option>
          )}
          {choices.map(({ recipe, label, itemIds, variation }) => {
            const sameProduct = choices.filter(
              (choice) => choice.label === label,
            );
            const sameVariation = sameProduct.filter(
              (choice) => choice.variation === variation,
            );
            const index = sameVariation.findIndex(
              (choice) => choice.recipe.id === recipe.id,
            );
            const hint =
              sameProduct.length > 1
                ? [
                    variation,
                    sameVariation.length > 1 && `${t.variant} ${index + 1}`,
                  ]
                    .filter(Boolean)
                    .join(' · ')
                : '';
            return (
              <option key={recipe.id} value={recipe.id}>
                {customizableSelect ? (
                  <>
                    <RecipeProducts label={label} itemIds={itemIds} />
                    {hint && (
                      <span className="recipe-picker-variant"> · {hint}</span>
                    )}
                  </>
                ) : hint ? (
                  `${label} · ${hint}`
                ) : (
                  label
                )}
              </option>
            );
          })}
        </select>
      </span>
    </label>
  );
}

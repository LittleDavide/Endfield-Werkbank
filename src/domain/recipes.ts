import type { BuildingDefinition, PlannerFixture } from '../data/schema';
import type { Port } from './ports';

export type ProductionRecipe = NonNullable<
  BuildingDefinition['recipes']
>[number];

function inputSignature(recipe: ProductionRecipe) {
  return JSON.stringify(
    recipe.inputs.map(({ itemId, quantity }) => [itemId, quantity]).sort(),
  );
}

export function recipeOutcomes(
  recipe: ProductionRecipe,
  building: BuildingDefinition,
) {
  if (recipe.probability === undefined)
    return [{ probability: 1, outputs: recipe.outputs }];
  const signature = inputSignature(recipe);
  const outcomes = (building.recipes ?? []).filter(
    (entry) =>
      entry.probability !== undefined &&
      entry.duration === recipe.duration &&
      inputSignature(entry) === signature,
  );
  if (
    Math.abs(outcomes.reduce((sum, entry) => sum + entry.probability!, 0) - 1) >
    1e-9
  )
    return undefined;
  return outcomes.map(({ probability, outputs }) => ({
    probability: probability!,
    outputs,
  }));
}

type RecipeItem = NonNullable<PlannerFixture['items']>[number];

export function recipeOutputMatchesPort(
  recipe: ProductionRecipe | undefined,
  port: Port,
  item: RecipeItem | undefined,
) {
  return (
    port.kind === 'out' &&
    item !== undefined &&
    item.transport === (port.medium ?? 'belt') &&
    (!port.fluidDomain || item.fluidDomain === port.fluidDomain) &&
    recipe?.outputs.some(({ itemId }) => itemId === item.id) === true
  );
}

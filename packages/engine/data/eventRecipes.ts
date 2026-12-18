import type { PlannerFixture } from './schema';

type TaggedRecipe = { tags?: readonly string[] };

function isEventTag(tag: string) {
  return tag.startsWith('activity:');
}

export function isEventRecipe({ tags }: TaggedRecipe) {
  return tags?.some(isEventTag) ?? false;
}

// An omitted selection keeps the full model for existing callers and plans.
export function selectEventRecipes(eventTags?: readonly string[]) {
  const enabled = eventTags === undefined ? undefined : new Set(eventTags);
  return ({ tags }: TaggedRecipe) =>
    !enabled ||
    !tags ||
    tags.every((tag) => !isEventTag(tag) || enabled.has(tag));
}

export function eventRecipeGroups(fixtures: readonly PlannerFixture[]) {
  return [
    ...new Set(
      fixtures.flatMap(({ buildings }) =>
        buildings.flatMap(
          ({ recipes }) =>
            recipes?.flatMap(({ tags }) => tags?.filter(isEventTag) ?? []) ??
            [],
        ),
      ),
    ),
  ].sort();
}

export function selectFixtureEventRecipes(
  fixture: PlannerFixture,
  eventTags?: readonly string[],
): PlannerFixture {
  if (eventTags === undefined) return fixture;
  const selected = selectEventRecipes(eventTags);
  return {
    ...fixture,
    buildings: fixture.buildings.map((building) =>
      building.recipes?.some((recipe) => !selected(recipe))
        ? { ...building, recipes: building.recipes.filter(selected) }
        : building,
    ),
  };
}

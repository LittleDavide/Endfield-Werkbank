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

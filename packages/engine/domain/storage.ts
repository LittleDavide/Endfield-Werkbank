import type { BuildingDefinition } from '../data/schema';

/** The imported warehouse submission is a timing row, not a craftable recipe. */
export function storageSubmissionSeconds(building: BuildingDefinition) {
  if (!building.solidStorage) return undefined;
  return building.recipes?.find(
    ({ tags, inputs, outputs }) =>
      tags?.includes('ToolboxHidden') && !inputs.length && !outputs.length,
  )?.duration;
}

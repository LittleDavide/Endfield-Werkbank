import { expect, it } from 'vitest';
import talIv from '../../../data/packs/tal-iv.json';
import wuling from '../../../data/packs/wuling.json';
import { compileTopology } from '../sim/topology';
import { isEventRecipe } from './eventRecipes';
import { fromPack, fromPackSites } from './fromPack';
import {
  createPlan,
  exportPlan,
  importPlan,
  planSite,
  updatePlanSite,
} from './plan';

const first = 'activity:activity-limited-formula-1';
const second = 'activity:activity-limited-formula-2';

it.each([talIv, wuling])(
  'selects event recipes independently on every $region.id site',
  (pack) => {
    const full = fromPackSites(pack);
    const disabled = fromPackSites(pack, { eventTags: [] });
    const groups = [first, second].map((tag) =>
      fromPackSites(pack, { eventTags: [tag] }),
    );
    expect(fromPackSites(pack, { eventTags: [first, second] })).toEqual(full);
    expect(fromPack(pack, { eventTags: [] })).toEqual(disabled[0]);

    for (const [index, site] of full.entries()) {
      for (const [selected, tags] of [
        [disabled[index], []],
        [groups[0]![index], [first]],
        [groups[1]![index], [second]],
      ] as const) {
        expect(selected).toEqual({
          ...site,
          buildings: site.buildings.map((building) => ({
            ...building,
            recipes: building.recipes?.filter(
              (recipe) =>
                !isEventRecipe(recipe) ||
                recipe.tags?.some((tag) =>
                  tags.some((enabled) => enabled === tag),
                ),
            ),
          })),
        });
      }
    }
    for (const [index, tag] of [first, second].entries()) {
      const active = groups[index]![0].buildings.flatMap(
        ({ recipes }) => recipes ?? [],
      ).filter(isEventRecipe);
      expect(active.length).toBeGreaterThan(0);
      expect(active.every(({ tags }) => tags?.includes(tag))).toBe(true);
    }
  },
);

it.each([
  [
    first,
    'cmpt_mc_1',
    'r_component_activity_xiranite_cmpt_from_xiranite_powder_basic',
  ],
  [second, 'furnance_1', 'furnance_activity_xiranite_nugget_1'],
])(
  'preserves an inactive %s recipe ID on import and restores it when re-enabled',
  (tag, typeId, recipeId) => {
    const full = fromPack(wuling);
    const disabled = fromPack(wuling, { eventTags: [] });
    const enabled = fromPack(wuling, { eventTags: [tag] });
    const original = updatePlanSite(createPlan(full), full, [
      ...full.fixedEntities,
      {
        id: 'event-machine',
        typeId,
        x: 30,
        y: 30,
        rotation: 0,
        config: { recipeId },
      },
    ]);
    const saved = exportPlan(original);
    const imported = importPlan(saved, disabled);
    expect(imported).toEqual(original);
    expect(exportPlan(imported)).toBe(exportPlan(importPlan(saved, full)));
    for (const [model, active] of [
      [disabled, false],
      [enabled, true],
    ] as const) {
      const topology = compileTopology(
        planSite(imported, model).entities,
        model,
      );
      const machine = topology.nodes.find(({ id }) => id === 'event-machine');
      expect(machine).toBeDefined();
      expect(Boolean(machine?.recipe)).toBe(active);
    }
  },
);

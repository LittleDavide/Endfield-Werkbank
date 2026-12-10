import coreGerman from '../../../data/names/core.buildings.de.json';
import talIv from '../../../data/names/tal-iv.buildings.en.json';
import wuling from '../../../data/names/wuling.buildings.en.json';
import type { Language } from './locale';

const germanNames = new Map(Object.entries(coreGerman));
const englishNames = new Map(Object.entries({ ...talIv, ...wuling }));

// Workbench labels distinguish variants that share a registry name.
const modeSuffixes: ReadonlyMap<string, string> = new Map([
  ['filling_pd_mc_1', 'Belt feed'],
  ['filling_pd_mc_1_liquid', 'Liquid & gas'],
  ['furnance_1_liquid', 'Liquid'],
  ['liquid_purifier_1', 'Liquid'],
  ['liquid_purifier_1_gas', 'Gas'],
  ['planter_1_liquid', 'Liquid'],
  ['shaper_1_gas', 'Gas'],
  ['transmuter_1_gastrans', 'Gas output'],
  ['transmuter_1_liquidtrans', 'Liquid output'],
  ['transmuter_2_gastrans', 'Gas output'],
  ['transmuter_2_solidtrans', 'Solid output'],
]);

export function buildingName(
  building: { id: string; name: string },
  language: Language,
) {
  if (language === 'de') return germanNames.get(building.id) ?? building.name;
  const name = englishNames.get(building.id);
  if (name === undefined) return building.name;
  const suffix = modeSuffixes.get(building.id);
  return suffix === undefined ? name : `${name} (${suffix})`;
}

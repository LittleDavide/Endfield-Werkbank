import coreGerman from '../../../../data/names/core.buildings.de.json';
import talIv from '../../../../data/names/tal-iv.buildings.en.json';
import wuling from '../../../../data/names/wuling.buildings.en.json';
import type { Language } from './locale';

const germanNames = new Map(Object.entries(coreGerman));
const englishNames = new Map(Object.entries({ ...talIv, ...wuling }));

// Workbench labels distinguish variants that share a registry name.
const modeSuffixes = new Map<string, Record<Language, string>>([
  ['filling_pd_mc_1', { de: 'Bandzufuhr', en: 'Belt feed' }],
  ['filling_pd_mc_1_liquid', { de: 'Flüssigkeit & Gas', en: 'Liquid & gas' }],
  ['furnance_1_liquid', { de: 'Flüssigkeit', en: 'Liquid' }],
  ['liquid_purifier_1', { de: 'Flüssigkeit', en: 'Liquid' }],
  ['liquid_purifier_1_gas', { de: 'Gas', en: 'Gas' }],
  ['planter_1_liquid', { de: 'Flüssigkeit', en: 'Liquid' }],
  ['shaper_1_gas', { de: 'Gas', en: 'Gas' }],
  ['transmuter_1_gastrans', { de: 'Gasausgabe', en: 'Gas output' }],
  [
    'transmuter_1_liquidtrans',
    { de: 'Flüssigkeitsausgabe', en: 'Liquid output' },
  ],
  ['transmuter_2_gastrans', { de: 'Gasausgabe', en: 'Gas output' }],
  ['transmuter_2_solidtrans', { de: 'Feststoffausgabe', en: 'Solid output' }],
]);

export function buildingName(
  building: { id: string; name: string },
  language: Language,
) {
  const names = language === 'de' ? germanNames : englishNames;
  const name = names.get(building.id);
  if (name === undefined) return building.name;
  const suffix = modeSuffixes.get(building.id)?.[language];
  return suffix === undefined ? name : `${name} (${suffix})`;
}

import type { Language } from './locale';

// Site IDs are from the planner packs. Names match workbench.base.* in the
// pinned IndustrialPlanner en-us/ui.ts, except Old Dam and the excluded
// agricultural land, whose existing English labels are in data/import/wuling.json.
const englishSites: ReadonlyMap<string, string> = new Map([
  ['valley4_protocol_core', 'Protocol Core'],
  ['valley4_refugee_shelter', 'Refugee Camp'],
  ['valley4_infra_outpost', 'Infra-Station'],
  ['valley4_rebuilt_command', 'Reconstruction HQ'],
  ['wuling_protocol_core', 'Protocol Core'],
  ['wuling_tianwangping_aid', 'Sky King Flats Construction Site'],
  ['wuling_heart_repair_station', 'Cardiac Remediation Station'],
  ['stm_hongs_3', 'Xiranflow Cloudseeder Station'],
  ['wuling_old_dam_construction_site', 'Old Dam Construction Site'],
  ['wuling_agricultural_land', 'Wuling Agricultural Land'],
]);

export function siteName(
  id: string,
  fallback: string,
  language: Language,
): string {
  return language === 'en' ? (englishSites.get(id) ?? fallback) : fallback;
}

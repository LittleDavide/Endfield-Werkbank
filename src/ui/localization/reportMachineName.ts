import { buildingName } from './buildingName';
import type { Language } from './locale';

export function reportMachineName(
  row: { key: string; regionId: string; siteId: string; typeName: string },
  language: Language,
): string {
  if (language === 'de') return row.typeName;

  // The report's existing group key encodes region, site, building and recipe.
  // Reading it here keeps the report and its CSV export locale-independent.
  try {
    const key: unknown = JSON.parse(row.key);
    if (
      Array.isArray(key) &&
      key.length === 4 &&
      key[0] === row.regionId &&
      key[1] === row.siteId &&
      typeof key[2] === 'string' &&
      typeof key[3] === 'string'
    )
      return buildingName({ id: key[2], name: row.typeName }, language);
  } catch {
    // Leave the report's original text visible if a key cannot be decoded.
  }
  return row.typeName;
}

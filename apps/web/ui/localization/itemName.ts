import coreItems from '../../../../data/names/core.items.json';
import type { Language } from './locale';

const names = new Map(Object.entries(coreItems));

export function itemName(id: string, fallback: string, language: Language) {
  return names.get(id)?.[language] ?? fallback;
}

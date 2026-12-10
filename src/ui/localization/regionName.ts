import type { Language } from './locale';

// Official English spelling: https://endfield.gryphline.com/en-us/news/4499
export function regionName(
  id: string,
  fallback: string,
  language: Language,
): string {
  return id === 'tal-iv' && language === 'en' ? 'Valley IV' : fallback;
}

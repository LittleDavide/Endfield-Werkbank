export const LANGUAGE_STORAGE_KEY = 'endfield-workbench-language';

export type Language = 'de' | 'en';

const de = {
  language: 'Sprache',
  workbench: 'Werkbank',
  modules: 'Module',
  moduleOverview: 'Modulübersicht',
  plannerDescription: 'Fabriklayouts, Rezepte und Materialwege planen.',
  openPlanner: 'Planner öffnen',
  knowledgeBase: 'Wissensdatenbank',
  planned: 'Vorgesehen',
  region: 'Region',
  site: 'Baufläche',
  workspace: 'Zeichenfläche',
} as const;

type MessageKey = keyof typeof de;
type Messages = Record<MessageKey, string>;

const en = {
  language: 'Language',
  workbench: 'Workbench',
  modules: 'Modules',
  moduleOverview: 'Module overview',
  plannerDescription: 'Plan factory layouts, recipes, and material routes.',
  openPlanner: 'Open planner',
  knowledgeBase: 'Knowledge base',
  planned: 'Planned',
  region: 'Region',
  site: 'Build site',
  workspace: 'Planning canvas',
} satisfies Messages;

export const messages: Record<Language, Messages> = { de, en };

export function readLanguage(storage: Pick<Storage, 'getItem'>): Language {
  try {
    return storage.getItem(LANGUAGE_STORAGE_KEY) === 'en' ? 'en' : 'de';
  } catch {
    return 'de';
  }
}

export function saveLanguage(
  storage: Pick<Storage, 'setItem'>,
  language: Language,
) {
  try {
    storage.setItem(LANGUAGE_STORAGE_KEY, language);
  } catch {
    // The choice still applies to the current session if storage is unavailable.
  }
}

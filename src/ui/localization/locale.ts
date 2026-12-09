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
  shortcutHelp: 'Tastenübersicht',
  close: 'Schließen',
  cancel: 'Abbrechen',
  simulation: 'Simulation',
  pause: 'Pause',
  start: 'Start',
  speed: 'Tempo',
  reset: 'Zurücksetzen',
  simulationTime: 'Simulierte Zeit',
  fastForward: 'Vorspulen',
  report: 'Bericht',
  fastForwardProgress: 'Vorspulfortschritt',
  timePeriod: 'Zeitraum',
  custom: 'Benutzerdefiniert',
  hours: 'Stunden',
  fastForwardFailed: 'Vorspulen fehlgeschlagen.',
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
  shortcutHelp: 'Keyboard shortcuts',
  close: 'Close',
  cancel: 'Cancel',
  simulation: 'Simulation',
  pause: 'Pause',
  start: 'Start',
  speed: 'Speed',
  reset: 'Reset',
  simulationTime: 'Simulated time',
  fastForward: 'Fast-forward',
  report: 'Report',
  fastForwardProgress: 'Fast-forward progress',
  timePeriod: 'Time period',
  custom: 'Custom',
  hours: 'Hours',
  fastForwardFailed: 'Fast-forward failed.',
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

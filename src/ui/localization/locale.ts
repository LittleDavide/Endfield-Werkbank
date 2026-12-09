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
  newPlan: 'Neuer Plan',
  create: 'Erstellen',
  renamePlan: 'Plan umbenennen',
  rename: 'Umbenennen',
  duplicatePlan: 'Plan als Variante duplizieren',
  duplicate: 'Duplizieren',
  duplicateAction: 'Als Variante duplizieren',
  variant: 'Variante',
  deletePlan: 'Plan löschen',
  delete: 'Löschen',
  deletePrefix: '„',
  deleteSuffix: '“ endgültig löschen?',
  newAction: 'Neu',
  planName: 'Planname',
  planActions: 'Planaktionen',
  savedPlans: 'Gespeicherte Pläne',
  importJson: 'JSON importieren',
  exportJson: 'JSON exportieren',
  dismissNotice: 'Hinweis schließen',
  dismissError: 'Meldung schließen',
  saveConflict: 'Speicherkonflikt',
  saving: 'Speichert …',
  saved: 'Gespeichert',
  categories: 'Kategorien',
  tools: 'Werkzeuge',
  collapseTools: 'Werkzeuge einklappen',
  expandTools: 'Werkzeuge ausklappen',
  recipeDetails: 'Rezeptdetails',
  selectRecipe: 'Rezept wählen',
  previewRecipe: 'Rezeptvorschau',
  cycle: 'Zyklus',
  inputs: 'Eingabe',
  outputs: 'Ausgabe',
  none: 'Keine',
  applyRecipe: 'Rezept übernehmen',
  depot: 'Depot',
  depotItemCap: 'Depot-Grenze je Item',
  addItem: 'Item hinzufügen',
  selectItem: 'Item auswählen',
  chooseItem: 'Item wählen',
  add: 'Hinzufügen',
  item: 'Item',
  initialStock: 'Startbestand',
  inflow: 'Zufluss',
  save: 'Speichern',
  currentStock: 'Aktueller Bestand',
  emptyDepot: 'Depot leer',
  depotInvalid:
    'Gib einen gültigen Startbestand, Zufluss und eine gültige Grenze ein.',
  depotStockAboveCap:
    'Der Startbestand eines Items darf die Depot-Grenze nicht überschreiten.',
  transfers: 'Transfers',
  positiveTransferRate: 'Gib eine positive Menge pro Minute ein.',
  transferSaveFailed: 'Transfer konnte nicht gespeichert werden.',
  undo: 'Rückgängig',
  redo: 'Wiederholen',
  from: 'Von',
  to: 'Nach',
  amountPerMinuteShort: 'Menge /min',
  amountPerHourShort: 'Menge /h',
  actions: 'Aktionen',
  edit: 'Bearbeiten',
  emptyTransfers: 'Keine Transfers eingerichtet.',
  amountPerMinute: 'Menge pro Minute',
  perHour: 'pro Stunde',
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
  newPlan: 'New plan',
  create: 'Create',
  renamePlan: 'Rename plan',
  rename: 'Rename',
  duplicatePlan: 'Duplicate plan as a variant',
  duplicate: 'Duplicate',
  duplicateAction: 'Duplicate as a variant',
  variant: 'Variant',
  deletePlan: 'Delete plan',
  delete: 'Delete',
  deletePrefix: 'Permanently delete “',
  deleteSuffix: '”?',
  newAction: 'New',
  planName: 'Plan name',
  planActions: 'Plan actions',
  savedPlans: 'Saved plans',
  importJson: 'Import JSON',
  exportJson: 'Export JSON',
  dismissNotice: 'Dismiss notice',
  dismissError: 'Dismiss error',
  saveConflict: 'Save conflict',
  saving: 'Saving …',
  saved: 'Saved',
  categories: 'Categories',
  tools: 'Tools',
  collapseTools: 'Collapse tools',
  expandTools: 'Expand tools',
  recipeDetails: 'Recipe details',
  selectRecipe: 'Select recipe',
  previewRecipe: 'Recipe preview',
  cycle: 'Cycle',
  inputs: 'Inputs',
  outputs: 'Outputs',
  none: 'None',
  applyRecipe: 'Apply recipe',
  depot: 'Depot',
  depotItemCap: 'Depot capacity per item',
  addItem: 'Add item',
  selectItem: 'Select item',
  chooseItem: 'Choose item',
  add: 'Add',
  item: 'Item',
  initialStock: 'Initial stock',
  inflow: 'Inflow',
  save: 'Save',
  currentStock: 'Current stock',
  emptyDepot: 'Depot is empty',
  depotInvalid: 'Enter valid values for initial stock, inflow and capacity.',
  depotStockAboveCap:
    'An item’s initial stock cannot exceed the depot capacity.',
  transfers: 'Transfers',
  positiveTransferRate: 'Enter a positive amount per minute.',
  transferSaveFailed: 'Could not save the transfer.',
  undo: 'Undo',
  redo: 'Redo',
  from: 'From',
  to: 'To',
  amountPerMinuteShort: 'Amount /min',
  amountPerHourShort: 'Amount /h',
  actions: 'Actions',
  edit: 'Edit',
  emptyTransfers: 'No transfers configured.',
  amountPerMinute: 'Amount per minute',
  perHour: 'per hour',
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

const numberLanguageTags = { de: 'de-DE', en: 'en-US' } as const;

export function makeNumberFormatter(
  language: Language,
  options?: Intl.NumberFormatOptions,
) {
  return new Intl.NumberFormat(numberLanguageTags[language], options);
}

export function formatDecimalInput(value: number, language: Language) {
  return String(value).replace('.', language === 'de' ? ',' : '.');
}

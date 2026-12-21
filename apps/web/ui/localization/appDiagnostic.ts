import { messages, type Language } from './locale';

const planKeys = [
  'planDataUpdated',
  'planOtherTabActive',
  'planOtherTabSelected',
  'planProcessingFailed',
  'planNotFound',
  'planSharedUnavailable',
  'planSharedTooLarge',
  'planSharedFull',
  'planNoReplacement',
  'planMissingName',
  'planInvalidJson',
  'planInvalidSchema',
  'planSchemaOne',
] as const;

const simulationKeys = [
  'simulationPaused',
  'simulationLayoutReset',
  'simulationDepotReset',
  'simulationTransferReset',
  'simulationEventReset',
  'simulationWorkerFailed',
  'simulationTransferFailed',
  'fastForwardFailed',
] as const;

// Present known session/worker messages without changing the original
// diagnostics returned to CLI clients or persisted in other data flows.
export function localizedPlanMessage(
  message: string,
  language: Language,
): string {
  if (language === 'de') return message;
  const t = messages[language];
  const key = planKeys.find((key) => messages.de[key] === message);
  if (key) return t[key];

  const recovered =
    /^„(.+)“ konnte nicht geöffnet werden\. (.+) Ein neuer Plan wurde geöffnet\.$/.exec(
      message,
    );
  if (recovered)
    return `Could not open “${recovered[1]}”. ${localizedPlanMessage(recovered[2]!, language)} A new plan was opened.`;

  for (const [pattern, replacement] of [
    [
      /^Schema-Version (\d+) wird nicht unterstützt\.$/,
      'Schema version $1 is not supported.',
    ],
    [
      /^Ungültige Plandatei\. Das Feld (.+) fehlt oder ist ungültig\.$/,
      'Invalid plan file. The field $1 is missing or invalid.',
    ],
    [
      /^Der Plan enthält die Baufläche „(.+)“ nicht\.$/,
      'The plan does not contain the building area “$1”.',
    ],
    [
      /^(.+) darf pro Baufläche nur einmal vorkommen\.$/,
      'Only one $1 is allowed per building area.',
    ],
  ] as const) {
    if (pattern.test(message)) return message.replace(pattern, replacement);
  }

  if (message.startsWith(messages.de.planInvalidFile)) return t.planInvalidFile;
  return t.planProcessingFailed;
}

export function localizedSimulationMessage(
  message: string,
  language: Language,
  fallback = message,
): string {
  if (language === 'de') return message;
  const key = simulationKeys.find((key) => messages.de[key] === message);
  return key ? messages[language][key] : fallback;
}

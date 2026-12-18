import { statusLabels } from '../../../../packages/engine/sim/report';
import { makeNumberFormatter, messages, type Language } from './locale';
import { machineStatusKeys } from './machineStatus';

const englishMessages = new Map([
  [
    'Für den Gasverteiler fehlt ausreichender Depotzufluss an saurem Gas.',
    'The gas disperser needs more acidic gas inflow from the depot.',
  ],
  [
    'Für den Gasverteiler wurde kein gültiger Platz mit Depotanschluss gefunden.',
    'No valid location with a depot connection was found for the gas disperser.',
  ],
  [
    'Die gewählte Baufläche ist gesperrt.',
    'The selected building area is locked.',
  ],
  [
    'Auf der Baufläche fehlt eine passende, dauerhaft versorgte Gasumgebung im Ausgangsplan.',
    'The source plan has no matching gas environment with a sustained supply at this building area.',
  ],
  [
    'In der passenden Gasumgebung wurde kein gültiger Anlagenplatz mit freien Anschlüssen gefunden.',
    'No valid facility location with available connections was found in the matching gas environment.',
  ],
  [
    'Eine dauerhafte Abnahme durch den Reparaturanschluss ist im nativen Simulator nicht modelliert.',
    'The simulation does not model continuous consumption at the repair connection.',
  ],
  [
    'Batterie-Eigenbedarf fehlt. Die Stromabdeckung berechnet keinen Brennstoffverbrauch.',
    'Internal battery demand is missing. Power coverage does not calculate fuel consumption.',
  ],
  [
    'Im Ausgangsplan sind bereits mehrere Maschinen für dieses Ausrüstungsziel vorhanden.',
    'The source plan already contains multiple machines for this equipment goal.',
  ],
  [
    'Der Vorschlag verbessert das Ziel im Messfenster nicht.',
    'The proposal does not improve this goal during the measurement window.',
  ],
  [
    'Der zusätzliche Bedarf würde ein höher priorisiertes Ziel verschlechtern.',
    'The extra demand would reduce production for a higher-priority goal.',
  ],
  [
    'Das Suchlimit für dieses Ziel wurde erreicht.',
    'The search limit for this goal was reached.',
  ],
  [
    'Bei vollem Vorrat fällt die gemessene Rate.',
    'The measured rate drops when stock is full.',
  ],
  [
    'Ohne Startbestand fällt die Rate. Ein dauerhafter Nachschub ist nicht nachgewiesen.',
    'The rate drops without initial stock. A steady supply could not be confirmed.',
  ],
  [
    'Im Messfenster bleibt das Ziel unter der Mindestmenge.',
    'The goal stays below the minimum during the measurement window.',
  ],
  ['Wähle eine Region mit Bauflächen.', 'Select a region with building areas.'],
  [
    'Jedes Ziel benötigt eine positive Mindestmenge. Vorratsziele verwenden ganze Einheiten.',
    'Each goal requires a positive minimum amount. Stock goals use whole units.',
  ],
  ['Berechnung fehlgeschlagen.', 'Calculation failed.'],
]);

// The calculation and its CLI still expose the original diagnostics.
// Translate recognized messages at the display boundary without translating
// the item, machine or site names that came from the data pack.
export function localizedCalculatorDiagnostic(
  message: string,
  language: Language,
  fallback = message,
): string {
  const amount = makeNumberFormatter(language, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const shortage =
    /^(.+): (\d+\.\d{2}) von (\d+\.\d{2}) pro Minute verfügbar\.$/.exec(
      message,
    );
  if (shortage) {
    const available = amount.format(Number(shortage[2]));
    const needed = amount.format(Number(shortage[3]));
    return language === 'de'
      ? `${shortage[1]}: ${available} von ${needed} pro Minute verfügbar.`
      : `${shortage[1]}: ${available} of ${needed} per minute available.`;
  }
  const capacity =
    /^(.+): Portkapazität für (.+) \((\d+\.\d{2})\/min\) reicht nicht\.$/.exec(
      message,
    );
  if (capacity) {
    const rate = amount.format(Number(capacity[3]));
    return language === 'de'
      ? `${capacity[1]}: Portkapazität für ${capacity[2]} (${rate}/min) reicht nicht.`
      : `${capacity[1]}: Port capacity is too low for ${capacity[2]} (${rate}/min).`;
  }
  if (language === 'de') return message;
  const direct = englishMessages.get(message);
  if (direct) return direct;
  const placement =
    /^(.+): kein gültiger Platz mit Strom und freien (Rohr|Band)- und Depotanschlüssen für (.+) gefunden\.$/.exec(
      message,
    );
  if (placement)
    return `${placement[1]}: No valid location with power, available ${placement[2] === 'Rohr' ? 'pipe' : 'belt'} ports and depot connections for ${placement[3]}.`;
  for (const [pattern, replacement] of [
    [
      /^Für (.+) fehlt auf den erlaubten Bauflächen ein freigegebenes Rezept\.$/,
      'No available recipe for $1 in the allowed building areas.',
    ],
    [
      /^Kreislauf für (.+) benötigt eine eigene Start- und Rückführung\.$/,
      'The loop for $1 requires a separate startup supply and return line.',
    ],
    [/^Suchgrenze bei (.+) erreicht\.$/, 'Search limit reached for $1.'],
    [
      /^(.+): gemessener Depotfluss für (.+) würde sinken\.$/,
      '$1: Measured depot flow for $2 would drop.',
    ],
    [/^Dem Datenpaket fehlt (.+)\.$/, 'The data pack does not contain $1.'],
    [
      /^Ungültige Ziel-Baufläche für die Fabrikplanung in (.+): (.+)$/,
      'Invalid goal building area in $1: $2',
    ],
  ] as const) {
    if (pattern.test(message)) return message.replace(pattern, replacement);
  }
  for (const status of Object.keys(
    machineStatusKeys,
  ) as (keyof typeof machineStatusKeys)[]) {
    const suffix = `: ${statusLabels[status]}.`;
    if (message.endsWith(suffix))
      return `${message.slice(0, -suffix.length)}: ${messages.en[machineStatusKeys[status]]}.`;
  }
  return fallback;
}

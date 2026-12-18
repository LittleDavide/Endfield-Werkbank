import { describe, expect, it } from 'vitest';
import { localizedCalculatorDiagnostic } from './calculatorDiagnostic';

describe('localizing calculator diagnostics without changing their payload', () => {
  it('keeps the item name and formats a shortage for the selected language', () => {
    const message = 'Ferrium Ore: 0.50 von 12.00 pro Minute verfügbar.';
    expect(localizedCalculatorDiagnostic(message, 'en')).toBe(
      'Ferrium Ore: 0.50 of 12.00 per minute available.',
    );
    expect(localizedCalculatorDiagnostic(message, 'de')).toBe(
      'Ferrium Ore: 0,50 von 12,00 pro Minute verfügbar.',
    );
  });

  it('formats the port demand in both languages without relabelling the data', () => {
    const message =
      'Anlage: Portkapazität für Ferrium (12.50/min) reicht nicht.';
    expect(localizedCalculatorDiagnostic(message, 'de')).toBe(
      'Anlage: Portkapazität für Ferrium (12,50/min) reicht nicht.',
    );
    expect(localizedCalculatorDiagnostic(message, 'en')).toBe(
      'Anlage: Port capacity is too low for Ferrium (12.50/min).',
    );
  });

  it('translates a simulation status but not the site or machine name', () => {
    expect(
      localizedCalculatorDiagnostic('AIC, Furnace: Ausgang blockiert.', 'en'),
    ).toBe('AIC, Furnace: Output blocked.');
  });

  it('passes through unknown details without guessing', () => {
    expect(localizedCalculatorDiagnostic('Unexpected condition.', 'en')).toBe(
      'Unexpected condition.',
    );
  });
});

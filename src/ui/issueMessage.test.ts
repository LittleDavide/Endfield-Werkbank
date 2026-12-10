import { describe, expect, it } from 'vitest';
import { issueMessage } from './issueMessage';

describe('localized availability warnings', () => {
  it('keeps the known region context in both languages', () => {
    const issue = { kind: 'unavailable', reason: 'Wuling' } as const;
    expect(issueMessage(issue, 'de')).toBe(
      'In dieser Region nicht verfügbar (Wuling)',
    );
    expect(issueMessage(issue, 'en')).toBe(
      'Not available in this region (Wuling)',
    );
  });

  it('distinguishes a site restriction from a region restriction', () => {
    const issue = { kind: 'unavailable', reason: 'Andere Baufläche' } as const;
    expect(issueMessage(issue, 'de')).toBe(
      'Nur auf einer anderen Baufläche verfügbar',
    );
    expect(issueMessage(issue, 'en')).toBe(
      'Only available in another building area',
    );
  });

  it('does not infer a translation for unknown reasons', () => {
    expect(
      issueMessage({ kind: 'unavailable', reason: 'Wuling 2' }, 'en'),
    ).toBe('Not available in this region');
  });
});

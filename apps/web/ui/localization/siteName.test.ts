import { describe, expect, it } from 'vitest';
import { siteName } from './siteName';

describe('site display names', () => {
  it('maps the same site ID without interpreting the current German label', () => {
    const id = 'wuling_tianwangping_aid';
    expect(siteName(id, 'Existing label', 'en')).toBe(
      'Sky King Flats Construction Site',
    );
    expect(siteName(id, 'Baustelle', 'de')).toBe('Baustelle');
  });

  it('retains an unknown name or a translated subtotal without a site ID', () => {
    expect(siteName('unknown', 'Local label', 'en')).toBe('Local label');
    expect(siteName('', 'Region total', 'en')).toBe('Region total');
  });
});

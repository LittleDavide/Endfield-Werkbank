import { describe, expect, it } from 'vitest';
import { reportMachineName } from './reportMachineName';

const row = {
  key: JSON.stringify(['wuling', 'site', 'furnance_1', 'recipe']),
  regionId: 'wuling',
  siteId: 'site',
  typeName: 'Raffinerie',
};

describe('report machine names', () => {
  it('uses the encoded building ID, not a name match', () => {
    expect(reportMachineName(row, 'en')).toBe('Refining Unit');
    expect(reportMachineName(row, 'de')).toBe('Veredelungseinheit');
  });

  it('retains the displayed name when the key does not match its row', () => {
    expect(reportMachineName({ ...row, siteId: 'other' }, 'en')).toBe(
      'Raffinerie',
    );
    expect(reportMachineName({ ...row, key: 'invalid' }, 'en')).toBe(
      'Raffinerie',
    );
  });
});

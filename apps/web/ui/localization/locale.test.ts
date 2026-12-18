import { describe, expect, it, vi } from 'vitest';
import {
  LANGUAGE_STORAGE_KEY,
  messages,
  readLanguage,
  saveLanguage,
} from './locale';

describe('workbench language', () => {
  it('defaults to German for missing or unsupported stored choices', () => {
    expect(readLanguage({ getItem: () => null })).toBe('de');
    expect(readLanguage({ getItem: () => 'es' })).toBe('de');
  });

  it('restores English and stores only the UI language preference', () => {
    const getItem = vi.fn(() => 'en');
    const setItem = vi.fn();
    expect(readLanguage({ getItem })).toBe('en');
    expect(getItem).toHaveBeenCalledWith(LANGUAGE_STORAGE_KEY);
    saveLanguage({ setItem }, 'de');
    expect(setItem).toHaveBeenCalledWith(LANGUAGE_STORAGE_KEY, 'de');
  });

  it('keeps the session usable when browser storage is blocked', () => {
    const blocked = () => {
      throw new Error('Storage is unavailable');
    };
    expect(readLanguage({ getItem: blocked })).toBe('de');
    expect(() => saveLanguage({ setItem: blocked }, 'en')).not.toThrow();
  });

  it('has a nonempty translation for every message in both catalogs', () => {
    expect(Object.keys(messages.en).sort()).toEqual(
      Object.keys(messages.de).sort(),
    );
    expect(Object.values(messages.de).every(Boolean)).toBe(true);
    expect(Object.values(messages.en).every(Boolean)).toBe(true);
  });
});

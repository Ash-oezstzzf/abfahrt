import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { EN, TranslationKey } from './en';
import { DICTIONARIES, I18nService, initialLanguage } from './i18n.service';

describe('I18nService', () => {
  it('has every key in every language', () => {
    const keys = Object.keys(EN).sort();
    for (const dict of Object.values(DICTIONARIES)) expect(Object.keys(dict).sort()).toEqual(keys);
  });

  it('keeps the same placeholders in every translation', () => {
    const placeholders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
    for (const dict of Object.values(DICTIONARIES)) {
      for (const key of Object.keys(EN) as TranslationKey[]) expect(placeholders(dict[key])).toEqual(placeholders(EN[key]));
    }
  });

  it('picks the saved language, then the browser language, then English', () => {
    expect(initialLanguage('de', 'fr-CH')).toBe('de');
    expect(initialLanguage(null, 'it-CH')).toBe('it');
    expect(initialLanguage('xx', 'hi-IN')).toBe('en');
  });

  it('fills parameters and formats numbers for the language', () => {
    const i18n = TestBed.inject(I18nService);
    i18n.use('en');
    expect(i18n.t('map.count', { count: 12345 })).toBe('12,345 vehicles on the way');
    i18n.use('fr');
    expect(i18n.distance(1234)).toBe('1,2 km');
    expect(i18n.distance(344)).toBe('340 m');
    i18n.use('de');
    expect(i18n.t('search.noMatch', { query: 'Bärn' })).toBe('Keine Haltestelle passt zu «Bärn».');
  });

  it('shows clock times in Swiss time', () => {
    const i18n = TestBed.inject(I18nService);
    i18n.use('de');
    expect(i18n.clock(Date.UTC(2026, 11, 3, 15, 5))).toBe('16:05');
    expect(i18n.clock(Date.UTC(2026, 6, 1, 15, 5))).toBe('17:05');
    expect(i18n.clockSeconds(Date.UTC(2026, 11, 3, 15, 5, 9))).toBe('16:05:09');
  });
});

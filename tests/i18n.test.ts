import { describe, expect, it } from 'vitest';
import { createTranslator, interpolate, resolveLocale, translate } from '../src/i18n/index.js';
import { en } from '../src/i18n/locales/en.js';
import { fr } from '../src/i18n/locales/fr.js';

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('i18n', () => {
  it('has the same keys in every locale', () => {
    expect(Object.keys(fr).sort()).toEqual(Object.keys(en).sort());
  });

  it('keeps the same placeholders across locales', () => {
    for (const key of Object.keys(en) as (keyof typeof en)[]) {
      expect(placeholders(fr[key]), key).toEqual(placeholders(en[key]));
    }
  });

  it('keeps slash command descriptions within the Discord limit', () => {
    for (const key of Object.keys(en) as (keyof typeof en)[]) {
      if (!key.startsWith('cmd.') && !key.startsWith('opt.')) continue;
      expect(en[key].length, key).toBeLessThanOrEqual(100);
      expect(fr[key].length, key).toBeLessThanOrEqual(100);
    }
  });

  it('interpolates variables and leaves unknown ones intact', () => {
    expect(interpolate('Hi {name}, {missing}', { name: 'Ana' })).toBe('Hi Ana, {missing}');
    expect(translate('fr', 'mod.warnRemoved', { id: 4 })).toBe('Avertissement #4 révoqué.');
    expect(createTranslator('en')('core.cooldown', { time: '3s' })).toBe('Slow down! Try again in 3s.');
  });

  it('resolves the guild override, then the Discord locale, then the fallback', () => {
    expect(resolveLocale('fr', 'en-US', 'en')).toBe('fr');
    expect(resolveLocale(null, 'fr', 'en')).toBe('fr');
    expect(resolveLocale(null, 'en-GB', 'fr')).toBe('en');
    expect(resolveLocale(undefined, 'ja', 'fr')).toBe('fr');
  });
});

import { en, type MessageKey } from './locales/en.js';
import { fr } from './locales/fr.js';

export const LOCALES = ['en', 'fr'] as const;
export type Locale = (typeof LOCALES)[number];
export type { MessageKey };

export type TranslationVars = Record<string, string | number>;
export type Translator = (key: MessageKey, vars?: TranslationVars) => string;

const dictionaries: Record<Locale, Record<MessageKey, string>> = { en, fr };

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (LOCALES as readonly string[]).includes(value);
}

export function interpolate(template: string, vars: TranslationVars = {}): string {
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.hasOwn(vars, name) ? String(vars[name]) : match,
  );
}

export function translate(locale: Locale, key: MessageKey, vars?: TranslationVars): string {
  const template = dictionaries[locale][key] ?? en[key] ?? key;
  return interpolate(template, vars);
}

export function createTranslator(locale: Locale): Translator {
  return (key, vars) => translate(locale, key, vars);
}

export function resolveLocale(
  configured: Locale | null | undefined,
  discordLocale: string | null | undefined,
  fallback: Locale,
): Locale {
  if (configured) return configured;
  const short = discordLocale?.split('-')[0];
  return isLocale(short) ? short : fallback;
}

export function commandLocalizations(key: MessageKey): { fr: string } {
  return { fr: fr[key] };
}

export function localize<T extends {
  setDescription(description: string): T;
  setDescriptionLocalizations(localizations: Record<string, string> | null): T;
}>(builder: T, key: MessageKey): T {
  return builder.setDescription(en[key]).setDescriptionLocalizations(commandLocalizations(key));
}

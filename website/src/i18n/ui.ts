import type { Locale } from './config';
import { en, type TranslationKey } from './en';
import { de } from './de';
import { es } from './es';
import { zh } from './zh';
import { fr } from './fr';
import { ja } from './ja';
import { ar } from './ar';

export const ui = {
  en,
  de,
  es,
  zh,
  fr,
  ja,
  ar,
} as const satisfies Record<Locale, Record<TranslationKey, string>>;

export function useTranslations(locale: Locale) {
  return function t(key: TranslationKey): string {
    return ui[locale][key];
  };
}

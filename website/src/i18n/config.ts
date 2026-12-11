export const LOCALES = ['en', 'de', 'es', 'fr', 'zh', 'ja', 'ar'] as const;
export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = 'en';
export const X_DEFAULT_LOCALE: Locale = 'en';

export const LOCALE_META: Record<
  Locale,
  { label: string; short: string; ogLocale: string; htmlLang: string; dir: 'ltr' | 'rtl' }
> = {
  en: { label: 'English', short: 'EN', ogLocale: 'en_US', htmlLang: 'en', dir: 'ltr' },
  de: { label: 'Deutsch', short: 'DE', ogLocale: 'de_DE', htmlLang: 'de', dir: 'ltr' },
  es: { label: 'Español', short: 'ES', ogLocale: 'es_ES', htmlLang: 'es', dir: 'ltr' },
  fr: { label: 'Français', short: 'FR', ogLocale: 'fr_FR', htmlLang: 'fr', dir: 'ltr' },
  zh: { label: '简体中文', short: '中文', ogLocale: 'zh_CN', htmlLang: 'zh-CN', dir: 'ltr' },
  ja: { label: '日本語', short: '日本語', ogLocale: 'ja_JP', htmlLang: 'ja', dir: 'ltr' },
  ar: { label: 'العربية', short: 'العربية', ogLocale: 'ar_AR', htmlLang: 'ar', dir: 'rtl' },
};

export function isLocale(value: string | undefined): value is Locale {
  return (
    value === 'en' ||
    value === 'de' ||
    value === 'es' ||
    value === 'zh' ||
    value === 'fr' ||
    value === 'ja' ||
    value === 'ar'
  );
}

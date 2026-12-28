export type SiteLanguage = 'English';

export type LanguageCode = 'EN';

export const DEFAULT_LANGUAGE: SiteLanguage = 'English';

export const STORAGE_KEY = 'rw_site_language';

export interface LanguageOption {
  value: SiteLanguage;
  code: LanguageCode;
  label: string;
  nativeLabel: string;
  bcp47: string;
}

export const LANGUAGE_OPTIONS: LanguageOption[] = [
  {
    value: 'English',
    code: 'EN',
    label: 'English',
    nativeLabel: 'English',
    bcp47: 'en',
  },
];

export const LANGUAGE_TO_CODE: Record<SiteLanguage, LanguageCode> = {
  English: 'EN',
};

export const CODE_TO_LANGUAGE: Record<LanguageCode, SiteLanguage> = {
  EN: 'English',
};

export const BCP47_MAP: Record<SiteLanguage, string> = {
  English: 'en',
};

export function normalizeSiteLanguage(_raw?: string | null): SiteLanguage {
  return DEFAULT_LANGUAGE;
}

export type TranslationDictionary = Record<string, string>;

export type LocaleBundle = Record<SiteLanguage, TranslationDictionary>;

export type TranslationParams = Record<string, string | number>;

export interface LanguageAuditStats {
  code: LanguageCode;
  totalKeys: number;
  translatedCount: number;
  missingKeys: string[];
  emptyKeys: string[];
  placeholderMismatchKeys: string[];
  coveragePercent: number;
}

export interface TranslationCompletenessReport {
  defaultLanguage: SiteLanguage;
  totalKeys: number;
  complete: boolean;
  languages: Record<SiteLanguage, LanguageAuditStats>;
  generatedAt: string;
}

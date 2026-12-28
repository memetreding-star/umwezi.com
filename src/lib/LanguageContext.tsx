import React, { createContext, useContext, useEffect, useMemo, useCallback } from 'react';
import {
  DEFAULT_LANGUAGE,
  LANGUAGE_OPTIONS,
  LANGUAGE_TO_CODE,
  LanguageCode,
  SiteLanguage,
  TranslationParams,
  formatLocalizedCurrency,
  formatLocalizedDate,
  formatLocalizedNumber,
  formatLocalizedRelativeTime,
  formatLocalizedToday,
  saveStoredLanguage,
  translate,
} from './i18n';

export type { SiteLanguage, LanguageCode, TranslationParams };
export { DEFAULT_LANGUAGE, LANGUAGE_OPTIONS };

interface LanguageContextValue {
  language: SiteLanguage;
  languageCode: LanguageCode;
  t: (key: string, paramsOrFallback?: TranslationParams | string, fallback?: string) => string;
  formatDate: (
    value: unknown,
    style?: 'short' | 'medium' | 'long' | 'full' | 'datetime',
    fallback?: string
  ) => string;
  formatToday: () => string;
  formatRelativeTime: (value: unknown, nowMs?: number) => string;
  formatNumber: (value: number, options?: Intl.NumberFormatOptions) => string;
  formatCurrency: (amount: number, currency?: string) => string;
}

const LanguageContext = createContext<LanguageContextValue>({
  language: DEFAULT_LANGUAGE,
  languageCode: LANGUAGE_TO_CODE[DEFAULT_LANGUAGE],
  t: (key, paramsOrFallback, fallback) => {
    const params = typeof paramsOrFallback === 'object' ? paramsOrFallback : undefined;
    const fb = typeof paramsOrFallback === 'string' ? paramsOrFallback : fallback;
    return translate(DEFAULT_LANGUAGE, key, params, fb);
  },
  formatDate: (value, style, fallback) =>
    formatLocalizedDate(value, DEFAULT_LANGUAGE, style, fallback),
  formatToday: () => formatLocalizedToday(DEFAULT_LANGUAGE),
  formatRelativeTime: (value, nowMs) =>
    formatLocalizedRelativeTime(value, DEFAULT_LANGUAGE, nowMs),
  formatNumber: (value, options) => formatLocalizedNumber(value, DEFAULT_LANGUAGE, options),
  formatCurrency: (amount, currency) =>
    formatLocalizedCurrency(amount, currency, DEFAULT_LANGUAGE),
});

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const language: SiteLanguage = DEFAULT_LANGUAGE;

  useEffect(() => {
    document.documentElement.lang = 'en';
    saveStoredLanguage(DEFAULT_LANGUAGE);
  }, []);

  const t = useCallback(
    (key: string, paramsOrFallback?: TranslationParams | string, fallback?: string): string => {
      const params = typeof paramsOrFallback === 'object' ? paramsOrFallback : undefined;
      const fb = typeof paramsOrFallback === 'string' ? paramsOrFallback : fallback;
      return translate(DEFAULT_LANGUAGE, key, params, fb);
    },
    []
  );

  const formatDate = useCallback(
    (value: unknown, style: 'short' | 'medium' | 'long' | 'full' | 'datetime' = 'medium', fallback = '—') =>
      formatLocalizedDate(value, DEFAULT_LANGUAGE, style, fallback),
    []
  );

  const formatToday = useCallback(() => formatLocalizedToday(DEFAULT_LANGUAGE), []);

  const formatRelativeTime = useCallback(
    (value: unknown, nowMs?: number) => formatLocalizedRelativeTime(value, DEFAULT_LANGUAGE, nowMs),
    []
  );

  const formatNumber = useCallback(
    (value: number, options?: Intl.NumberFormatOptions) =>
      formatLocalizedNumber(value, DEFAULT_LANGUAGE, options),
    []
  );

  const formatCurrency = useCallback(
    (amount: number, currency: string = 'RWF') =>
      formatLocalizedCurrency(amount, currency, DEFAULT_LANGUAGE),
    []
  );

  const value = useMemo<LanguageContextValue>(
    () => ({
      language,
      languageCode: LANGUAGE_TO_CODE[DEFAULT_LANGUAGE],
      t,
      formatDate,
      formatToday,
      formatRelativeTime,
      formatNumber,
      formatCurrency,
    }),
    [language, t, formatDate, formatToday, formatRelativeTime, formatNumber, formatCurrency]
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export const useLanguage = () => useContext(LanguageContext);

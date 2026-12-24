import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from './locales/en.json';
import es from './locales/es.json';

const SUPPORTED_LOCALES = ['en', 'es'] as const;
export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];

const STORAGE_KEY = 'i18nextLng';

function resolveInitialLocale(): SupportedLocale {
  if (typeof window === 'undefined') return 'en';
  const stored = window.localStorage.getItem(STORAGE_KEY);
  if (stored && (SUPPORTED_LOCALES as readonly string[]).includes(stored)) {
    return stored as SupportedLocale;
  }
  const browser = window.navigator.language?.slice(0, 2).toLowerCase();
  if (browser && (SUPPORTED_LOCALES as readonly string[]).includes(browser)) {
    return browser as SupportedLocale;
  }
  return 'en';
}

i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    es: { translation: es },
  },
  lng: resolveInitialLocale(),
  fallbackLng: 'en',
  supportedLngs: SUPPORTED_LOCALES as unknown as string[],
  interpolation: {
    escapeValue: false,
  },
});

export function getCurrentLocale(): SupportedLocale {
  const lng = i18n.language?.slice(0, 2).toLowerCase();
  return (SUPPORTED_LOCALES as readonly string[]).includes(lng ?? '')
    ? (lng as SupportedLocale)
    : 'en';
}

/**
 * Format a USDC amount for the current (or provided) locale.
 * USDC uses 6 decimals on-chain; callers pass a human-readable number.
 */
export function formatUsdc(
  amount: number,
  locale: SupportedLocale = getCurrentLocale(),
  options: Intl.NumberFormatOptions = {}
): string {
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 6,
    ...options,
  }).format(safeAmount);
}

/**
 * Format a timestamp for the current (or provided) locale.
 * Accepts a Date, epoch milliseconds, or ISO string.
 */
export function formatDateTime(
  value: Date | number | string,
  locale: SupportedLocale = getCurrentLocale(),
  options: Intl.DateTimeFormatOptions = {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }
): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(locale, options).format(date);
}

export default i18n;

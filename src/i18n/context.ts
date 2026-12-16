import { createContext } from 'react';
import type { TranslationKey } from './en';

export interface LocaleMeta {
  code: string;
  name: string;
  version: number;
  bundled?: boolean;
}

export type LoadStatus = 'ready' | 'loading' | 'error';

export interface I18nContextValue {
  locale: string;
  status: LoadStatus;
  availableLocales: LocaleMeta[];
  changeLocale: (locale: string) => void;
  isLocaleCached: (code: string) => boolean;
  t: (key: TranslationKey, params?: Record<string, string | number>) => string;
  formatDate: (date: Date, options: Intl.DateTimeFormatOptions) => string;
  formatNumber: (value: number, options?: Intl.NumberFormatOptions) => string;
}

export const I18nContext = createContext<I18nContextValue | null>(null);

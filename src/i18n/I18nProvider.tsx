import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { getAppLocale, saveAppLocale } from '../storage';
import { I18nContext, type I18nContextValue, type LoadStatus, type LocaleMeta } from './context';
import { en, type Messages, type TranslationKey } from './en';
import { zh } from './zh';

interface LocaleManifest {
  version: number;
  locales: LocaleMeta[];
}

const BASE = import.meta.env.BASE_URL;
const BUNDLED: Record<string, Messages> = { en, zh };
const RTL_LOCALES = new Set(['ar', 'fa', 'he', 'ur']);
const LOCALE_TO_BCP47: Record<string, string> = { en: 'en-US', zh: 'zh-CN' };

const FALLBACK_MANIFEST: LocaleManifest = {
  version: 1,
  locales: [
    { code: 'en', name: 'English', version: 1, bundled: true },
    { code: 'zh', name: '中文', version: 1, bundled: true },
  ],
};

function cacheKey(code: string, version: number): string {
  return `classkeep.locale.${code}.${version}`;
}

function readCached(code: string, version: number): Messages | null {
  try {
    const raw = localStorage.getItem(cacheKey(code, version));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return normalizeMessages(parsed);
  } catch {
    return null;
  }
}

function writeCached(code: string, version: number, messages: Messages): void {
  try {
    localStorage.setItem(cacheKey(code, version), JSON.stringify(messages));
  } catch {
    // Storage unavailable; the next visit will download the pack again.
  }
}

/** Keep the English key list authoritative; missing pack keys fall back to English. */
function normalizeMessages(raw: Record<string, unknown>): Messages {
  const result: Messages = { ...en };
  for (const key of Object.keys(en) as TranslationKey[]) {
    const value = raw[key];
    if (typeof value === 'string') result[key] = value;
    else if (value !== undefined) console.warn(`[i18n] Missing or invalid translation for "${key}"`);
  }
  return result;
}

function normalizeManifest(raw: unknown): LocaleManifest {
  if (!raw || typeof raw !== 'object') return FALLBACK_MANIFEST;
  const candidate = raw as Partial<LocaleManifest>;
  if (!Array.isArray(candidate.locales)) return FALLBACK_MANIFEST;
  const locales = candidate.locales.filter(
    (item): item is LocaleMeta =>
      !!item &&
      typeof item.code === 'string' &&
      typeof item.name === 'string' &&
      typeof item.version === 'number'
  );
  return {
    version: typeof candidate.version === 'number' ? candidate.version : 1,
    locales: [...FALLBACK_MANIFEST.locales, ...locales.filter((l) => !BUNDLED[l.code])],
  };
}

interface I18nProviderProps {
  children: ReactNode;
  initialLocale: string;
  onLocaleChange?: (locale: string) => void;
}

export function I18nProvider({ children, initialLocale, onLocaleChange }: I18nProviderProps) {
  const [locale, setLocale] = useState<string>(() => getAppLocale() || initialLocale || 'en');
  const [messages, setMessages] = useState<Messages>(() => BUNDLED[locale] ?? en);
  const [manifest, setManifest] = useState<LocaleManifest | null>(null);
  const [status, setStatus] = useState<LoadStatus>('ready');

  useEffect(() => {
    let alive = true;
    fetch(`${BASE}locales/manifest.json`)
      .then((response) => (response.ok ? response.json() : null))
      .then((raw) => {
        if (alive) setManifest(normalizeManifest(raw));
      })
      .catch(() => {
        if (alive) setManifest(FALLBACK_MANIFEST);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    let alive = true;

    const bundled = BUNDLED[locale];
    if (bundled) {
      setMessages(bundled);
      setStatus('ready');
      return;
    }
    if (!manifest) {
      setStatus('loading');
      return;
    }

    const meta = manifest.locales.find((item) => item.code === locale);
    if (!meta) {
      setMessages(en);
      setStatus('error');
      return;
    }

    const cached = readCached(locale, meta.version);
    if (cached) {
      setMessages(cached);
      setStatus('ready');
      return;
    }

    setStatus('loading');
    fetch(`${BASE}locales/${encodeURIComponent(locale)}.json?v=${meta.version}`)
      .then((response) => {
        if (!response.ok) throw new Error(`Locale pack ${locale} unavailable`);
        return response.json();
      })
      .then((raw) => {
        if (!alive) return;
        const normalized = normalizeMessages(raw as Record<string, unknown>);
        writeCached(locale, meta.version, normalized);
        setMessages(normalized);
        setStatus('ready');
      })
      .catch(() => {
        if (!alive) return;
        setMessages(en);
        setStatus('error');
      });

    return () => {
      alive = false;
    };
  }, [locale, manifest]);

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = RTL_LOCALES.has(locale) ? 'rtl' : 'ltr';
  }, [locale]);

  const changeLocale = useCallback(
    (next: string) => {
      if (next === locale) return;
      saveAppLocale(next);
      setLocale(next);
      onLocaleChange?.(next);
    },
    [locale, onLocaleChange]
  );

  const isLocaleCached = useCallback(
    (code: string) => {
      if (BUNDLED[code]) return true;
      const meta = manifest?.locales.find((item) => item.code === code);
      return meta ? readCached(code, meta.version) !== null : false;
    },
    [manifest]
  );

  const t = useCallback(
    (key: TranslationKey, params?: Record<string, string | number>) => {
      let value = messages[key] ?? en[key] ?? key;
      if (params) {
        value = value.replace(/\{(\w+)\}/g, (match, name: string) =>
          params[name] === undefined ? match : String(params[name])
        );
      }
      return value;
    },
    [messages]
  );

  const dateLocale = LOCALE_TO_BCP47[locale] ?? locale;
  const formatDate = useCallback(
    (date: Date, options: Intl.DateTimeFormatOptions) =>
      new Intl.DateTimeFormat(dateLocale, options).format(date),
    [dateLocale]
  );
  const formatNumber = useCallback(
    (value: number, options?: Intl.NumberFormatOptions) =>
      new Intl.NumberFormat(dateLocale, options).format(value),
    [dateLocale]
  );

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      status,
      availableLocales: manifest?.locales ?? FALLBACK_MANIFEST.locales,
      changeLocale,
      isLocaleCached,
      t,
      formatDate,
      formatNumber,
    }),
    [locale, status, manifest, changeLocale, isLocaleCached, t, formatDate, formatNumber]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

import { useI18n } from '../i18n';

/**
 * Bundled languages apply instantly. Other languages are downloaded from
 * /locales on first selection and cached by version for offline reuse.
 */
export function LanguagePicker() {
  const { locale, status, availableLocales, changeLocale, isLocaleCached, t } = useI18n();

  return (
    <div className="space-y-2">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-400 dark:text-gray-500">
        {t('settings.availableLanguages')}
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {availableLocales.map((meta) => {
          const active = meta.code === locale;
          const needsDownload = !meta.bundled && !isLocaleCached(meta.code);
          const detail = active && status === 'error'
            ? t('settings.languageFailed')
            : active && status === 'loading'
              ? t('settings.languageDownloading')
              : needsDownload
                ? t('settings.languageDownload')
                : meta.bundled
                  ? t('settings.languageBundled')
                  : t('settings.languageDownloaded');

          return (
            <button
              key={meta.code}
              type="button"
              onClick={() => changeLocale(meta.code)}
              aria-pressed={active}
              className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left transition-colors ${
                active
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                  : 'border-slate-200 dark:border-gray-700 hover:bg-slate-50 dark:hover:bg-gray-700/50'
              }`}
            >
              <span className="text-sm font-medium text-slate-800 dark:text-gray-100">{meta.name}</span>
              <span className="text-[11px] text-slate-500 dark:text-gray-400 shrink-0">{detail}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

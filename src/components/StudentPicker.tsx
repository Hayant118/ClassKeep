import { useI18n } from '../i18n';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { ChevronDown, Search, X } from 'lucide-react';

export interface PickerOption {
  id: string;
  name: string;
  color?: string;
  secondary?: string;
  tag?: string;
  actionLabel?: string;
}

export interface PickerSection {
  key: string;
  title: string;
  description?: string;
  options: PickerOption[];
  defaultOpen?: boolean;
}

interface StudentPickerProps {
  sections: PickerSection[];
  value: string;
  onChange: (id: string) => void;
  placeholder?: string;
  emptyMessage?: string;
  footer?: ReactNode;
}

const INPUT_CLASS =
  'w-full rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-slate-900 dark:text-gray-100 pl-9 pr-9 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--accent)]';

export function StudentPicker({
  sections,
  value,
  onChange,
  placeholder,
  emptyMessage,
  footer,
}: StudentPickerProps) {
  const { t } = useI18n();
  const searchPlaceholder = placeholder ?? t('picker.search');
  const searchEmptyMessage = emptyMessage ?? t('picker.noMatch');
  const [query, setQuery] = useState('');
  const [manualOpen, setManualOpen] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(sections.map((section) => [section.key, section.defaultOpen ?? false]))
  );

  const normalizedQuery = query.trim().toLowerCase();
  const matchingSections = useMemo(
    () =>
      sections
        .map((section) => ({
          ...section,
          options: normalizedQuery
            ? section.options.filter((option) =>
                [option.name, option.secondary ?? '', option.tag ?? '']
                  .join(' ')
                  .toLowerCase()
                  .includes(normalizedQuery)
              )
            : section.options,
        }))
        .filter((section) => section.options.length > 0),
    [sections, normalizedQuery]
  );

  const totalMatches = matchingSections.reduce((sum, section) => sum + section.options.length, 0);

  return (
    <div className="space-y-2">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
        <input
          type="text"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') setQuery('');
          }}
          placeholder={searchPlaceholder}
          className={INPUT_CLASS}
          aria-label={searchPlaceholder}
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-gray-200"
            aria-label={t('picker.clearSearch')}
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {value && (
        <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-gray-400">
          <span>
            Showing {totalMatches} {totalMatches === 1 ? 'student' : 'students'}
          </span>
          <button
            type="button"
            onClick={() => onChange('')}
            className="font-medium text-[var(--accent)] hover:underline"
          >
            Clear selection
          </button>
        </div>
      )}

      <div className="max-h-64 overflow-y-auto rounded-lg border border-slate-300 dark:border-gray-600 divide-y divide-slate-100 dark:divide-gray-700">
        {matchingSections.length === 0 && (
          <p className="px-3 py-4 text-center text-sm text-slate-500 dark:text-gray-400">
            {searchEmptyMessage}
          </p>
        )}

        {matchingSections.map((section) => {
          // While searching, every matching section is forced open so matches
          // are never hidden behind a collapsed header.
          const isOpen = normalizedQuery ? true : manualOpen[section.key] ?? false;
          return (
            <div key={section.key}>
              <button
                type="button"
                onClick={() =>
                  setManualOpen((previous) => ({
                    ...previous,
                    [section.key]: !(previous[section.key] ?? false),
                  }))
                }
                aria-expanded={isOpen}
                className="w-full min-h-[40px] flex items-center gap-2 px-3 py-2 text-left bg-slate-50 dark:bg-gray-900/50 hover:bg-slate-100 dark:hover:bg-gray-800/70 transition-colors"
              >
                <ChevronDown
                  className={`w-4 h-4 shrink-0 text-slate-400 transition-transform ${
                    isOpen ? '' : '-rotate-90'
                  }`}
                />
                <span className="flex-1 text-xs font-semibold text-slate-700 dark:text-gray-200">
                  {section.title}
                </span>
                <span className="text-xs text-slate-400 dark:text-gray-500">{section.options.length}</span>
              </button>

              {section.description && (
                <p className="px-3 pt-2 text-[11px] text-slate-500 dark:text-gray-400">
                  {section.description}
                </p>
              )}

              {isOpen && (
                <div role="listbox" aria-label={section.title}>
                  {section.options.map((option) => {
                    const selected = value === option.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        onClick={() => onChange(option.id)}
                        className={`w-full flex items-center gap-2 px-3 py-2 text-left transition-colors ${
                          selected
                            ? 'bg-[var(--accent-soft)]'
                            : 'hover:bg-slate-50 dark:hover:bg-gray-800'
                        }`}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: option.color || '#6366f1' }}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-2 min-w-0">
                            <span className="truncate text-sm font-medium text-slate-900 dark:text-gray-100">
                              {option.name}
                            </span>
                            {option.tag && (
                              <span className="shrink-0 px-1.5 py-0.5 rounded-full text-[10px] font-medium bg-slate-100 dark:bg-gray-700 text-slate-600 dark:text-gray-300">
                                {option.tag}
                              </span>
                            )}
                          </span>
                          {option.secondary && (
                            <span className="block truncate text-[11px] text-slate-500 dark:text-gray-400">
                              {option.secondary}
                            </span>
                          )}
                        </span>
                        {(selected || option.actionLabel) && (
                          <span
                            className={`shrink-0 text-[11px] font-medium ${
                              selected
                                ? 'text-[var(--accent)]'
                                : 'text-slate-500 dark:text-gray-400'
                            }`}
                          >
                            {selected ? t('picker.selected') : option.actionLabel}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {footer && <p className="text-[11px] text-slate-500 dark:text-gray-400">{footer}</p>}
    </div>
  );
}

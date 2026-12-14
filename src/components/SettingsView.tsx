import { useEffect, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import type { AccentTheme, CalendarPreferences, ColorPaletteName, LanguagePreference, Student, ThemePreference } from '../types';
import {
  Bell,
  CalendarDays,
  ChevronDown,
  AlertCircle,
  Check,
  ClipboardCheck,
  Clock,
  CreditCard,
  Download,
  FileText,
  Home,
  Monitor,
  Moon,
  Palette,
  Search,
  Sparkles,
  Sun,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { usePreferences } from '../hooks/usePreferences';
import { useReminderSettings } from '../hooks/useReminderSettings';
import { getLanguage, saveLanguage } from '../storage';
import { getSessionColor, type SessionWithOverlap } from '../utils/calendar';
import { COLOR_PALETTES } from '../utils/colors';
import { COMMON_TIMEZONES, getDisplayTimezone, setDisplayTimezone } from '../utils/timezone';
import { TimePicker } from './TimePicker';

const SLOT_OPTIONS = [15, 30, 60];

const THEME_OPTIONS: { value: ThemePreference; label: string; icon: ReactNode }[] = [
  { value: 'light', label: 'Light', icon: <Sun className="w-4 h-4" /> },
  { value: 'dark', label: 'Dark', icon: <Moon className="w-4 h-4" /> },
  { value: 'system', label: 'System', icon: <Monitor className="w-4 h-4" /> },
];

const ACCENT_OPTIONS: { value: AccentTheme; label: string; swatch: string }[] = [
  { value: 'indigo', label: 'Indigo', swatch: '#4f46e5' },
  { value: 'emerald', label: 'Emerald', swatch: '#059669' },
  { value: 'amber', label: 'Amber', swatch: '#d97706' },
];

const PALETTE_OPTIONS: { value: ColorPaletteName; label: string; colors: readonly string[] }[] = [
  { value: 'vivid', label: 'Vivid', colors: COLOR_PALETTES.vivid },
  { value: 'pastel', label: 'Pastel', colors: COLOR_PALETTES.pastel },
  { value: 'earth', label: 'Earth', colors: COLOR_PALETTES.earth },
];

const LANGUAGE_OPTIONS: { value: LanguagePreference; label: string }[] = [
  { value: 'en', label: 'English' },
  { value: 'zh', label: '中文' },
];

const CURRENCY_CHIPS = ['¥', '$', '£', '€', 'HK$'];

const SETTING_SECTIONS = [
  { id: 'settings-appearance', label: 'Appearance' },
  { id: 'settings-calendar', label: 'Calendar' },
  { id: 'settings-notifications', label: 'Notifications' },
  { id: 'settings-billing', label: 'Billing' },
  { id: 'settings-proposals', label: 'Proposals' },
  { id: 'settings-data', label: 'Data' },
  { id: 'settings-features', label: 'Features' },
] as const;

const SAMPLE_SESSIONS: SessionWithOverlap[] = [
  {
    id: 'sample-1',
    userId: 'sample',
    classId: 'sample-class',
    plannedDate: new Date().toISOString().slice(0, 10),
    plannedTime: '09:00',
    actualDate: null,
    actualTime: null,
    durationMinutes: 60,
    rateMode: 'auto',
    rateValue: null,
    totalCharge: null,
    prepaidDeducted: false,
    status: 'scheduled',
    movedFromDate: null,
    movedFromTime: null,
    originalPlannedDate: null,
    originalPlannedTime: null,
    notes: 'Confirmed/scheduled preview',
    createdAt: new Date().toISOString(),
    hasOverlap: false,
  },
  {
    id: 'sample-2',
    userId: 'sample',
    classId: 'sample-class',
    plannedDate: new Date().toISOString().slice(0, 10),
    plannedTime: '09:00',
    actualDate: null,
    actualTime: null,
    durationMinutes: 60,
    rateMode: 'auto',
    rateValue: null,
    totalCharge: null,
    prepaidDeducted: false,
    status: 'moved',
    movedFromDate: null,
    movedFromTime: null,
    originalPlannedDate: null,
    originalPlannedTime: null,
    notes: 'Moved preview',
    createdAt: new Date().toISOString(),
    hasOverlap: false,
  },
  {
    id: 'sample-3',
    userId: 'sample',
    classId: 'sample-class',
    plannedDate: new Date().toISOString().slice(0, 10),
    plannedTime: '09:00',
    actualDate: null,
    actualTime: null,
    durationMinutes: 60,
    rateMode: 'auto',
    rateValue: null,
    totalCharge: null,
    prepaidDeducted: false,
    status: 'cancelled',
    movedFromDate: null,
    movedFromTime: null,
    originalPlannedDate: null,
    originalPlannedTime: null,
    notes: 'Cancelled preview',
    createdAt: new Date().toISOString(),
    hasOverlap: false,
  },
  {
    id: 'sample-4',
    userId: 'sample',
    classId: 'sample-class',
    plannedDate: new Date().toISOString().slice(0, 10),
    plannedTime: '09:00',
    actualDate: null,
    actualTime: null,
    durationMinutes: 60,
    rateMode: 'auto',
    rateValue: null,
    totalCharge: null,
    prepaidDeducted: false,
    status: 'scheduled',
    movedFromDate: null,
    movedFromTime: null,
    originalPlannedDate: null,
    originalPlannedTime: null,
    notes: 'Draft preview (shown as scheduled)',
    createdAt: new Date().toISOString(),
    hasOverlap: false,
  },
  {
    id: 'sample-5',
    userId: 'sample',
    classId: 'sample-class',
    plannedDate: new Date().toISOString().slice(0, 10),
    plannedTime: '09:00',
    actualDate: null,
    actualTime: null,
    durationMinutes: 60,
    rateMode: 'auto',
    rateValue: null,
    totalCharge: null,
    prepaidDeducted: false,
    status: 'scheduled',
    movedFromDate: null,
    movedFromTime: null,
    originalPlannedDate: null,
    originalPlannedTime: null,
    notes: 'Conflict preview',
    createdAt: new Date().toISOString(),
    hasOverlap: true,
  },
];

const DEFAULT_COLORS: Record<string, string> = {
  colorConfirmed: '#22c55e',
  colorMoved: '#f97316',
  colorCancelled: '#6b7280',
  colorDraft: '#3b82f6',
  colorConflict: '#ef4444',
};

function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const str = typeof value === 'string' ? value : JSON.stringify(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function rowsToCsv(rows: Record<string, unknown>[]): string {
  if (rows.length === 0) return '';
  const keys = Array.from(new Set(rows.flatMap((row) => Object.keys(row))));
  const lines = [
    keys.join(','),
    ...rows.map((row) => keys.map((key) => escapeCsvCell(row[key])).join(',')),
  ];
  return lines.join('\n');
}

function downloadFile(filename: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function downloadCsv(filename: string, csv: string) {
  downloadFile(filename, csv, 'text/csv;charset=utf-8;');
}

function SegmentedControl<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
}: {
  value: T;
  options: { value: T; label: string; icon?: ReactNode }[];
  onChange: (value: T) => void;
  ariaLabel: string;
}) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className="inline-flex self-start rounded-lg border border-slate-200 dark:border-gray-700 bg-slate-50 dark:bg-gray-700/50 p-1"
    >
      {options.map(({ value: v, label, icon }) => (
        <button
          key={v}
          type="button"
          onClick={() => onChange(v)}
          aria-pressed={value === v}
          className={`flex items-center gap-2 px-4 py-2 rounded-md text-sm font-medium transition-colors ${
            value === v
              ? 'bg-white dark:bg-gray-800 text-[var(--accent)] shadow-sm'
              : 'text-slate-600 dark:text-gray-400 hover:text-slate-900 dark:hover:text-gray-200'
          }`}
        >
          {icon}
          {label}
        </button>
      ))}
    </div>
  );
}

function DisclosureSection({
  title,
  children,
  defaultOpen = false,
  className = '',
  contentClassName = '',
  icon,
  id,
  terms = '',
}: {
  title: string;
  children: ReactNode;
  defaultOpen?: boolean;
  className?: string;
  contentClassName?: string;
  icon?: ReactNode;
  id?: string;
  terms?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div
      id={id}
      data-settings-section="true"
      data-terms={`${title} ${terms}`.toLowerCase()}
      className={`scroll-mt-24 bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-slate-200 dark:border-gray-700 ${className}`}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between p-4 text-left"
        aria-expanded={open}
      >
        <div className="flex items-center gap-3">
          {icon}
          <h2 className="text-lg font-semibold text-slate-800 dark:text-gray-100">{title}</h2>
        </div>
        <ChevronDown
          className={`w-5 h-5 text-slate-500 dark:text-gray-400 transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>
      {open && (
        <div className={`p-6 pt-0 border-t border-slate-100 dark:border-gray-700 ${contentClassName}`}>
          {children}
        </div>
      )}
    </div>
  );
}

export function SettingsView({ students = [] }: { students?: Student[] }) {
  const { preferences, setPreferences, error: prefsError } = usePreferences();
  const { settings, updateSettings } = useReminderSettings();
  const [notificationPermission, setNotificationPermission] = useState<NotificationPermission>('default');
  const [language, setLanguage] = useState<LanguagePreference>(getLanguage);
  const [displayTimezone, setDisplayTimezoneState] = useState<string>(getDisplayTimezone);
  const [sectionQuery, setSectionQuery] = useState('');
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const saveTimer = useRef<number | null>(null);
  const [lowBalanceDraft, setLowBalanceDraft] = useState(String(preferences.lowBalanceThreshold));
  const [currencyDraft, setCurrencyDraft] = useState(preferences.currency);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [savingFields, setSavingFields] = useState<Record<string, boolean>>({});

  function markSaved() {
    setSaveState('saved');
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => setSaveState('idle'), 2000);
  }

  async function savePreferences(updates: Partial<CalendarPreferences>): Promise<boolean> {
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    setSaveState('saving');
    const saved = await setPreferences(updates);
    if (saved) markSaved();
    else setSaveState('error');
    return saved;
  }

  async function commitLowBalance() {
    const value = Number(lowBalanceDraft);
    if (lowBalanceDraft.trim() === '' || !Number.isFinite(value) || value < 0) {
      setFieldErrors((previous) => ({
        ...previous,
        lowBalance: 'Enter a number of zero or more.',
      }));
      return;
    }
    setFieldErrors((previous) => ({ ...previous, lowBalance: '' }));
    if (value === preferences.lowBalanceThreshold) return;
    setSavingFields((previous) => ({ ...previous, lowBalance: true }));
    await savePreferences({ lowBalanceThreshold: value });
    setSavingFields((previous) => ({ ...previous, lowBalance: false }));
  }

  async function commitCurrency() {
    const value = currencyDraft.trim();
    if (!value) {
      setFieldErrors((previous) => ({ ...previous, currency: 'Enter a currency symbol.' }));
      return;
    }
    setFieldErrors((previous) => ({ ...previous, currency: '' }));
    if (value === preferences.currency) return;
    setSavingFields((previous) => ({ ...previous, currency: true }));
    await savePreferences({ currency: value });
    setSavingFields((previous) => ({ ...previous, currency: false }));
  }

  useEffect(() => {
    if ('Notification' in window) {
      setNotificationPermission(Notification.permission);
    }
  }, []);

  useEffect(() => {
    setLowBalanceDraft(String(preferences.lowBalanceThreshold));
  }, [preferences.lowBalanceThreshold]);

  useEffect(() => {
    setCurrencyDraft(preferences.currency);
  }, [preferences.currency]);

  useEffect(() => {
    const query = sectionQuery.trim().toLowerCase();
    document.querySelectorAll<HTMLElement>('[data-settings-section]').forEach((node) => {
      const terms = node.dataset.terms ?? '';
      node.classList.toggle('hidden', Boolean(query) && !terms.includes(query));
    });
  }, [sectionQuery]);

  useEffect(() => {
    return () => {
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
    };
  }, []);

  useEffect(() => {
    if (prefsError) {
      toast.error(`Settings couldn't be saved: ${prefsError}`);
    }
  }, [prefsError]);

  const requestNotificationPermission = async () => {
    if (!('Notification' in window)) return;
    const result = await Notification.requestPermission();
    setNotificationPermission(result);
    if (result === 'granted') {
      await updateSettings({ browserNotificationsEnabled: true });
    }
  };

  const updateColor = (key: keyof CalendarPreferences, value: string) => {
    if (key.startsWith('color')) {
      savePreferences({ [key]: value } as Partial<CalendarPreferences>);
    }
  };

  const updateTimeScale = (key: 'calendarStartTime' | 'calendarEndTime' | 'calendarSlotMinutes', value: string | number) => {
    savePreferences({ [key]: value } as Partial<CalendarPreferences>);
  };

  const resetColors = () => {
    savePreferences({
      colorConfirmed: DEFAULT_COLORS.colorConfirmed,
      colorMoved: DEFAULT_COLORS.colorMoved,
      colorCancelled: DEFAULT_COLORS.colorCancelled,
      colorDraft: DEFAULT_COLORS.colorDraft,
      colorConflict: DEFAULT_COLORS.colorConflict,
    });
  };

  const resetTimeScale = () => {
    savePreferences({
      calendarStartTime: '08:00:00',
      calendarEndTime: '22:00:00',
      calendarSlotMinutes: 30,
    });
  };

  const timeScaleValid = preferences.calendarEndTime > preferences.calendarStartTime;
  const studentsBelowThreshold = students.filter(
    (student) =>
      student.prepaidBalance != null &&
      student.prepaidBalance <= preferences.lowBalanceThreshold
  ).length;

  const colorKeys: (keyof CalendarPreferences)[] = [
    'colorConfirmed',
    'colorMoved',
    'colorCancelled',
    'colorDraft',
    'colorConflict',
  ];

  const exportAllData = async (format: 'csv' | 'json') => {
    try {
      const { data: userData, error: authError } = await supabase.auth.getUser();
      if (authError || !userData.user) {
        toast.error('You must be signed in to export data');
        return;
      }
      const userId = userData.user.id;

      const tables = [
        { name: 'students', table: 'ck_students' },
        { name: 'classes', table: 'ck_classes' },
        { name: 'enrollments', table: 'ck_enrollments' },
        { name: 'sessions', table: 'ck_sessions' },
        { name: 'payments', table: 'ck_payments' },
        { name: 'proposals', table: 'ck_proposals' },
      ] as const;

      const results = await Promise.all(
        tables.map(async ({ name, table }) => {
          const { data, error } = await supabase
            .from(table)
            .select('*')
            .eq('user_id', userId);
          return { name, table, data: (data ?? []) as Record<string, unknown>[], error };
        })
      );

      const failed = results.filter((result) => result.error);
      if (failed.length > 0) {
        throw new Error(`Failed to fetch ${failed.map((result) => result.table).join(', ')}`);
      }

      const dateStr = new Date().toISOString().split('T')[0];
      let totalRows = 0;
      for (const { name, data } of results) {
        if (format === 'csv') {
          downloadCsv(`classkeep-${name}-${dateStr}.csv`, rowsToCsv(data));
        } else {
          downloadFile(
            `classkeep-${name}-${dateStr}.json`,
            JSON.stringify(data, null, 2),
            'application/json;charset=utf-8;'
          );
        }
        totalRows += data.length;
      }

      toast.success(`Exported ${totalRows} rows across ${tables.length} tables as ${format.toUpperCase()}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Export failed');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-gray-100">Settings</h1>
          <p className="text-sm text-slate-500 dark:text-gray-400 mt-1">
            Customise how ClassKeep looks, schedules, bills, and reminds you.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium ${
              saveState === 'saving'
                ? 'bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300'
                : saveState === 'error'
                ? 'bg-red-50 dark:bg-red-900/30 text-red-700 dark:text-red-300'
                : 'bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300'
            }`}
          >
            {saveState === 'saving' ? (
              <Clock className="w-3.5 h-3.5" />
            ) : saveState === 'error' ? (
              <AlertCircle className="w-3.5 h-3.5" />
            ) : (
              <Check className="w-3.5 h-3.5" />
            )}
            {saveState === 'saving' ? 'Saving…' : saveState === 'error' ? 'Save failed' : 'All changes saved'}
          </span>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input
              type="search"
              value={sectionQuery}
              onChange={(event) => setSectionQuery(event.target.value)}
              placeholder="Search settings…"
              aria-label="Search settings"
              className="w-full sm:w-56 rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-800 pl-9 pr-3 py-2 text-sm text-slate-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
        <aside className="flex lg:flex-col gap-2 overflow-x-auto pb-2 lg:pb-0 lg:sticky lg:top-20 self-start">
          {SETTING_SECTIONS.map((section) => (
            <button
              key={section.id}
              type="button"
              onClick={() => document.getElementById(section.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
              className="shrink-0 rounded-lg px-3 py-2 text-left text-sm font-medium text-slate-600 dark:text-gray-300 hover:bg-slate-100 dark:hover:bg-gray-700 transition-colors"
            >
              {section.label}
            </button>
          ))}
        </aside>

      <div className="space-y-8">
      <DisclosureSection id="settings-appearance" terms="theme accent palette language color preview" title="Appearance" icon={<Palette className="w-5 h-5 text-[var(--accent)]" />} defaultOpen>
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-800 dark:text-gray-100">Theme</h3>
              <p className="text-sm text-slate-500 dark:text-gray-400 mt-1">
                Choose the app appearance, or follow your system setting.
              </p>
            </div>
            <SegmentedControl
              ariaLabel="Theme"
              value={preferences.theme}
              options={THEME_OPTIONS}
              onChange={(theme) => savePreferences({ theme })}
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-800 dark:text-gray-100">Accent color</h3>
              <p className="text-sm text-slate-500 dark:text-gray-400 mt-1">
                Used for primary buttons, active tabs, and links.
              </p>
            </div>
            <SegmentedControl
              ariaLabel="Accent color"
              value={preferences.accentTheme}
              options={ACCENT_OPTIONS.map(({ value, label, swatch }) => ({
                value,
                label,
                icon: <span className="w-3.5 h-3.5 rounded-full shrink-0" style={{ backgroundColor: swatch }} />,
              }))}
              onChange={(accentTheme) => savePreferences({ accentTheme })}
            />
          </div>

          <div>
            <h3 className="text-sm font-semibold text-slate-800 dark:text-gray-100">Color palette</h3>
            <p className="text-sm text-slate-500 dark:text-gray-400 mt-1">
              Colors are auto-assigned from this palette when you add new students or classes.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-3 max-w-2xl">
              {PALETTE_OPTIONS.map(({ value, label, colors }) => {
                const active = preferences.colorPalette === value;
                return (
                  <button
                    key={value}
                    type="button"
                    onClick={() => savePreferences({ colorPalette: value })}
                    aria-pressed={active}
                    className={`rounded-xl border p-3 text-left transition-colors ${
                      active
                        ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]'
                        : 'border-slate-200 dark:border-gray-700 hover:border-slate-300 dark:hover:border-gray-600'
                    }`}
                  >
                    <div className="flex flex-wrap gap-1 mb-2">
                      {colors.slice(0, 8).map((c) => (
                        <span
                          key={c}
                          className="w-4 h-4 rounded-full border border-white dark:border-gray-800"
                          style={{ backgroundColor: c }}
                        />
                      ))}
                    </div>
                    <div className={`text-sm font-medium ${active ? 'text-[var(--accent)]' : 'text-slate-700 dark:text-gray-200'}`}>
                      {label}
                    </div>
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-slate-500 mt-2">
              Applies to new students and classes only — existing colors and manual picks are not changed.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-800 dark:text-gray-100">Language</h3>
              <p className="text-sm text-slate-500 dark:text-gray-400 mt-1">
                Interface language (applied app-wide in an upcoming release).
              </p>
            </div>
            <SegmentedControl
              ariaLabel="Language"
              value={language}
              options={LANGUAGE_OPTIONS}
              onChange={(next) => {
                setLanguage(next);
                saveLanguage(next);
              }}
            />
          </div>

          <div className="pt-4 border-t border-slate-100 dark:border-gray-700">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-slate-800 dark:text-gray-100">Session Status Colors</h3>
              <button
                type="button"
                onClick={resetColors}
                className="text-sm font-medium text-slate-600 hover:text-slate-900 dark:hover:text-slate-100 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-gray-600 hover:bg-slate-50 dark:hover:bg-gray-700 transition-colors"
              >
                Reset colors
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {colorKeys.map((key) => (
                <div key={key} className="space-y-2">
                  <label className="block text-sm font-medium text-slate-700 capitalize">
                    {key.replace('color', '')}
                  </label>
                  <div className="flex items-center gap-3">
                    <input
                      type="color"
                      value={preferences[key] as string}
                      onChange={(e) => updateColor(key, e.target.value)}
                      className="h-10 w-16 rounded cursor-pointer border border-slate-300 p-1"
                    />
                    <input
                      type="text"
                      value={preferences[key] as string}
                      onChange={(e) => updateColor(key, e.target.value)}
                      className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-6">
              <h3 className="text-sm font-semibold text-slate-700 mb-3">Preview</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3">
                {SAMPLE_SESSIONS.map((session) => (
                  <div
                    key={session.id}
                    className="rounded-md px-3 py-2 text-xs text-white shadow-sm"
                    style={{ backgroundColor: getSessionColor(session, []) }}
                  >
                    <div className="font-semibold truncate">Sample Student</div>
                    <div className="opacity-90">09:00 - 10:00</div>
                    <div className="opacity-80">{session.notes}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </DisclosureSection>

      <DisclosureSection id="settings-calendar" terms="time scale start end slot timezone view holidays china festival make-up workday" title="Calendar & Schedule" icon={<CalendarDays className="w-5 h-5 text-[var(--accent)]" />}>
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-semibold text-slate-800 dark:text-gray-100">Time Scale</h3>
          <button
            type="button"
            onClick={resetTimeScale}
            className="text-sm font-medium text-slate-600 hover:text-slate-900 dark:hover:text-slate-100 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-gray-600 hover:bg-slate-50 dark:hover:bg-gray-700 transition-colors"
          >
            Reset time scale
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Start time</label>
            <TimePicker
              value={preferences.calendarStartTime.slice(0, 5)}
              onChange={(v) => updateTimeScale('calendarStartTime', v + ':00')}
              className="w-full"
              aria-label="Start time"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">End time</label>
            <TimePicker
              value={preferences.calendarEndTime.slice(0, 5)}
              onChange={(v) => updateTimeScale('calendarEndTime', v + ':00')}
              className="w-full"
              aria-label="End time"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Slot increment</label>
            <select
              value={preferences.calendarSlotMinutes}
              onChange={(e) => updateTimeScale('calendarSlotMinutes', parseInt(e.target.value, 10))}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            >
              {SLOT_OPTIONS.map((mins) => (
                <option key={mins} value={mins}>
                  {mins} minutes
                </option>
              ))}
            </select>
          </div>
        </div>

        {!timeScaleValid && (
          <p className="text-sm text-red-600 mt-4">
            End time must be after start time.
          </p>
        )}
        <p className="text-sm text-slate-500 mt-4">
          Calendar will show slots from {preferences.calendarStartTime.slice(0, 5)} to {preferences.calendarEndTime.slice(0, 5)} in{' '}
          {preferences.calendarSlotMinutes}-minute increments.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-6 pt-6 border-t border-slate-100 dark:border-gray-700">
          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-gray-200 mb-1">Default calendar view</label>
            <SegmentedControl
              ariaLabel="Default calendar view"
              value={preferences.defaultCalendarView ?? 'week'}
              options={(['day', 'week', 'month'] as const).map((v) => ({ value: v, label: v }))}
              onChange={(defaultCalendarView) => savePreferences({ defaultCalendarView })}
            />
            <p className="text-xs text-slate-500 mt-2">The calendar opens with this view.</p>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-gray-200 mb-1">Display timezone</label>
            <input
              type="text"
              list="ck-common-timezones"
              value={displayTimezone}
              onChange={(e) => setDisplayTimezoneState(e.target.value)}
              onBlur={() => setDisplayTimezone(displayTimezone)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              aria-label="Display timezone"
            />
            <datalist id="ck-common-timezones">
              {COMMON_TIMEZONES.map((tz) => (
                <option key={tz} value={tz} />
              ))}
            </datalist>
            <p className="text-xs text-slate-500 mt-2">
              Dates and times across the app are shown in this timezone.
            </p>
          </div>
        </div>

        <div className="mt-6 pt-6 border-t border-slate-100 dark:border-gray-700 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-800 dark:text-gray-100">China public holidays</h3>
            <p className="text-sm text-slate-500 dark:text-gray-400 mt-1">
              Shade official Chinese holidays and mark 调休 make-up workdays on the calendar.
            </p>
          </div>
          <label className="relative inline-flex items-center cursor-pointer">
            <span className="sr-only">Show China public holidays</span>
            <input
              type="checkbox"
              checked={preferences.showCnHolidays ?? true}
              onChange={(event) => savePreferences({ showCnHolidays: event.target.checked })}
              className="sr-only peer"
            />
            <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-[var(--accent-soft)] rounded-full peer dark:bg-gray-600 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all dark:border-gray-600 peer-checked:bg-[var(--accent)]"></div>
          </label>
        </div>
      </DisclosureSection>

      <DisclosureSection id="settings-homepage" terms="homepage dashboard earned today income tile widget customize" title="Homepage" icon={<Home className="w-5 h-5 text-[var(--accent)]" />}>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-800 dark:text-gray-100">Earned today</h3>
            <p className="text-sm text-slate-500 dark:text-gray-400 mt-1">
              Show a tile on the homepage with income from sessions completed today. Group classes count once, regardless of roster size.
            </p>
          </div>
          <label className="relative inline-flex items-center cursor-pointer">
            <span className="sr-only">Show earned today on the homepage</span>
            <input
              type="checkbox"
              checked={preferences.showEarnedToday ?? false}
              onChange={(event) => savePreferences({ showEarnedToday: event.target.checked })}
              className="sr-only peer"
            />
            <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-[var(--accent-soft)] dark:peer-focus:ring-[var(--accent-soft)] rounded-full peer dark:bg-gray-600 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all dark:border-gray-600 peer-checked:bg-[var(--accent)]"></div>
          </label>
        </div>
      </DisclosureSection>

      <DisclosureSection id="settings-notifications" terms="alerts browser quiet hours digest reminders" title="Notifications" icon={<Bell className="w-5 h-5 text-[var(--accent)]" />}>
        <div className="space-y-5">
          {/* Toggles */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="flex items-center justify-between p-3 rounded-lg border border-slate-200 dark:border-gray-700 cursor-pointer hover:bg-slate-50 dark:hover:bg-gray-700/50 transition-colors">
              <div className="flex items-center gap-3">
                <Clock className="w-4 h-4 text-blue-500" />
                <span className="text-sm font-medium text-slate-700 dark:text-gray-200">Pre-class alerts</span>
              </div>
              <input
                type="checkbox"
                checked={settings.preClassEnabled}
                onChange={(e) => updateSettings({ preClassEnabled: e.target.checked })}
                className="w-4 h-4 text-[var(--accent)] rounded border-slate-300"
              />
            </label>

            <label className="flex items-center justify-between p-3 rounded-lg border border-slate-200 dark:border-gray-700 cursor-pointer hover:bg-slate-50 dark:hover:bg-gray-700/50 transition-colors">
              <div className="flex items-center gap-3">
                <ClipboardCheck className="w-4 h-4 text-purple-500" />
                <span className="text-sm font-medium text-slate-700 dark:text-gray-200">Unreviewed sessions</span>
              </div>
              <input
                type="checkbox"
                checked={settings.unreviewedEnabled}
                onChange={(e) => updateSettings({ unreviewedEnabled: e.target.checked })}
                className="w-4 h-4 text-[var(--accent)] rounded border-slate-300"
              />
            </label>

            <label className="flex items-center justify-between p-3 rounded-lg border border-slate-200 dark:border-gray-700 cursor-pointer hover:bg-slate-50 dark:hover:bg-gray-700/50 transition-colors">
              <div className="flex items-center gap-3">
                <Sun className="w-4 h-4 text-emerald-500" />
                <span className="text-sm font-medium text-slate-700 dark:text-gray-200">Daily digest</span>
              </div>
              <input
                type="checkbox"
                checked={settings.dailyDigestEnabled}
                onChange={(e) => updateSettings({ dailyDigestEnabled: e.target.checked })}
                className="w-4 h-4 text-[var(--accent)] rounded border-slate-300"
              />
            </label>
          </div>

          {/* Thresholds */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-gray-200 mb-1">Pre-class minutes</label>
              <select
                value={settings.preClassMinutes}
                onChange={(e) => updateSettings({ preClassMinutes: parseInt(e.target.value, 10) })}
                className="w-full rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-700 px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              >
                {[15, 30, 45, 60].map((m) => (
                  <option key={m} value={m}>{m} min</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-gray-200 mb-1">Daily digest time</label>
              <TimePicker
                value={settings.dailyDigestTime}
                onChange={(v) => updateSettings({ dailyDigestTime: v })}
                className="w-full"
                aria-label="Daily digest time"
              />
            </div>
          </div>

          {/* Browser notifications */}
          <div className="p-4 rounded-lg border border-slate-200 dark:border-gray-700 bg-slate-50 dark:bg-gray-700/30">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <div className="text-sm font-medium text-slate-800 dark:text-white">Browser notifications</div>
                <div className="text-xs text-slate-500 dark:text-gray-400">
                  Status: {notificationPermission === 'granted' ? 'Permission granted' : notificationPermission === 'denied' ? 'Permission denied' : 'Permission not requested'}
                </div>
              </div>
              <div className="flex items-center gap-3">
                <label className="relative inline-flex items-center cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.browserNotificationsEnabled}
                    onChange={(e) => updateSettings({ browserNotificationsEnabled: e.target.checked })}
                    className="sr-only peer"
                  />
                  <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-[var(--accent-soft)] dark:peer-focus:ring-[var(--accent-soft)] rounded-full peer dark:bg-gray-600 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all dark:border-gray-600 peer-checked:bg-[var(--accent)]"></div>
                </label>
                {notificationPermission !== 'granted' && (
                  <button
                    type="button"
                    onClick={requestNotificationPermission}
                    className="text-xs bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white px-3 py-1.5 rounded-md transition-colors"
                  >
                    Request permission
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </DisclosureSection>

      <DisclosureSection id="settings-billing" terms="currency income metric prepaid low balance warning threshold" title="Billing" icon={<CreditCard className="w-5 h-5 text-[var(--accent)]" />}>
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-800 dark:text-gray-100">Headline income metric</h3>
              <p className="text-sm text-slate-500 dark:text-gray-400 mt-1">
                Which number shows as the large headline figure on the Billing page.
              </p>
            </div>
            <SegmentedControl
              ariaLabel="Headline income metric"
              value={preferences.billingPrimaryMetric ?? 'projected'}
              options={[
                { value: 'projected', label: 'Projected' },
                { value: 'earned', label: 'Earned so far' },
              ]}
              onChange={(billingPrimaryMetric) => savePreferences({ billingPrimaryMetric })}
            />
          </div>

          <div>
            <h3 className="text-sm font-semibold text-slate-800 dark:text-gray-100">Currency</h3>
            <p className="text-sm text-slate-500 dark:text-gray-400 mt-1">
              Symbol shown with amounts throughout the app.
            </p>
            <div className="flex flex-wrap items-center gap-2 mt-3">
              {CURRENCY_CHIPS.map((chip) => {
                const active = preferences.currency === chip;
                return (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => savePreferences({ currency: chip })}
                    aria-pressed={active}
                    className={`min-w-[44px] px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                      active
                        ? 'bg-[var(--accent)] text-white'
                        : 'bg-white dark:bg-gray-800 text-slate-700 dark:text-gray-300 border border-slate-300 dark:border-gray-600 hover:bg-slate-50 dark:hover:bg-gray-700'
                    }`}
                  >
                    {chip}
                  </button>
                );
              })}
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={currencyDraft}
                  onChange={(event) => setCurrencyDraft(event.target.value)}
                  onBlur={() => void commitCurrency()}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') event.currentTarget.blur();
                  }}
                  placeholder="Custom"
                  aria-label="Custom currency symbol"
                  className="w-24 rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-slate-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                />
                {savingFields.currency && <span className="text-xs text-slate-500">Saving…</span>}
              </div>
              {fieldErrors.currency && (
                <p className="text-xs text-red-600 dark:text-red-400 mt-2">{fieldErrors.currency}</p>
              )}
            </div>
          </div>

          <div className="pt-6 border-t border-slate-100 dark:border-gray-700">
            <label htmlFor="low-balance-threshold" className="block text-sm font-medium text-slate-700 dark:text-gray-200 mb-1">
              Low-balance warning
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <input
                id="low-balance-threshold"
                type="number"
                min={0}
                step="1"
                inputMode="numeric"
                value={lowBalanceDraft}
                onChange={(event) => setLowBalanceDraft(event.target.value)}
                onBlur={() => void commitLowBalance()}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') event.currentTarget.blur();
                }}
                className="w-40 rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-slate-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                aria-invalid={Boolean(fieldErrors.lowBalance)}
              />
              <span className="text-sm text-slate-500">{currencyDraft || preferences.currency || '¥'}</span>
              {savingFields.lowBalance && <span className="text-xs text-slate-500">Saving…</span>}
            </div>
            {fieldErrors.lowBalance ? (
              <p className="text-xs text-red-600 dark:text-red-400 mt-2">{fieldErrors.lowBalance}</p>
            ) : (
              <p className="text-xs text-slate-500 dark:text-gray-400 mt-2">
                Global default: tracked students at or below this balance get a low-balance alert. Students can
                override it individually.
              </p>
            )}
            <p className="text-xs text-slate-500 dark:text-gray-400 mt-1">
              {studentsBelowThreshold} tracked {studentsBelowThreshold === 1 ? 'student is' : 'students are'} currently below this amount.
            </p>
          </div>
        </div>
      </DisclosureSection>

      <DisclosureSection id="settings-proposals" terms="proposals quotes templates" title="Proposals" icon={<FileText className="w-5 h-5 text-[var(--accent)]" />}>
        <p className="text-sm text-slate-500 dark:text-gray-400">
          No proposal settings yet.
        </p>
      </DisclosureSection>

      <DisclosureSection id="settings-data" terms="export backup csv json import" title="Data" icon={<Download className="w-5 h-5 text-[var(--accent)]" />}>
        <div className="space-y-3">
          <p className="text-sm text-slate-600 dark:text-gray-300">
            Download all your ClassKeep data. One file is generated for each table.
          </p>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => void exportAllData('csv')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-medium transition-colors"
            >
              <Download className="w-4 h-4" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={() => void exportAllData('json')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-slate-700 dark:text-gray-200 text-sm font-medium hover:bg-slate-50 dark:hover:bg-gray-700 transition-colors"
            >
              <Download className="w-4 h-4" />
              Export JSON backup
            </button>
          </div>
        </div>
      </DisclosureSection>

      <DisclosureSection id="settings-features" terms="features modules coming soon" title="Features" icon={<Sparkles className="w-5 h-5 text-[var(--accent)]" />}>
        <p className="text-sm text-slate-500 dark:text-gray-400">
          Feature settings are coming soon.
        </p>
      </DisclosureSection>
      </div>
      </div>
    </div>
  );
}

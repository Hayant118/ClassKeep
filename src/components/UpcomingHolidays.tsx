import { useI18n } from '../i18n';
import { useMemo } from 'react';
import { CalendarDays } from 'lucide-react';
import type { CalendarEvent } from '../types';
import { getEventColor, getEventTypeLabel } from '../utils/events';
import { formatDateKeyInTz } from '../utils/timezone';

interface UpcomingHolidaysProps {
  events: CalendarEvent[];
  timezone: string;
  onSelect: (dateKey: string) => void;
}

function dateKeyToDate(key: string): Date {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day);
}

function shortRange(event: CalendarEvent): string {
  const start = event.startDate.slice(5).replace('-', '/');
  if (event.startDate === event.endDate) return start;
  return `${start} – ${event.endDate.slice(5).replace('-', '/')}`;
}

export function UpcomingHolidays({ events, timezone, onSelect }: UpcomingHolidaysProps) {
  const { t } = useI18n();
  const todayKey = formatDateKeyInTz(new Date().toISOString(), timezone);

  const items = useMemo(() => {
    const today = dateKeyToDate(todayKey);
    return events
      .filter((event) => event.source === 'system' && event.endDate >= todayKey)
      .sort((a, b) => a.startDate.localeCompare(b.startDate))
      .slice(0, 4)
      .map((event) => ({
        event,
        daysAway: Math.round((dateKeyToDate(event.startDate).getTime() - today.getTime()) / 86_400_000),
      }));
  }, [events, todayKey]);

  if (items.length === 0) return null;

  return (
    <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/60 dark:bg-amber-950/20 p-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mb-2">
        <CalendarDays className="w-4 h-4 text-amber-600 dark:text-amber-400" />
        <h3 className="text-sm font-semibold text-amber-900 dark:text-amber-200">{t('calendar.comingUp')}</h3>
        <span className="text-[11px] text-amber-700/80 dark:text-amber-400/80">
          {t('calendar.comingUpHint')}
        </span>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
        {items.map(({ event, daysAway }) => {
          const accent = getEventColor(event);
          return (
            <button
              key={event.id}
              type="button"
              onClick={() => onSelect(event.startDate)}
              className="flex items-center gap-2 rounded-lg border border-amber-200/70 dark:border-amber-900/50 bg-white/70 dark:bg-gray-800/60 px-2.5 py-2 text-left hover:bg-white dark:hover:bg-gray-800 transition-colors"
            >
              <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: accent }} />
              <span className="min-w-0 flex-1">
                <span className="block text-xs font-medium text-slate-800 dark:text-gray-100 truncate">{event.title}</span>
                <span className="block text-[11px] text-slate-500 dark:text-gray-400">
                  {shortRange(event)} · {getEventTypeLabel(event)}
                </span>
              </span>
              <span className="shrink-0 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                {daysAway === 0 ? t('common.today') : t('calendar.daysAway', { days: daysAway })}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

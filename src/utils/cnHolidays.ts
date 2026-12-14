import type { CalendarEvent } from '../types';
import { CN_HOLIDAYS, CN_MAKEUP_WORKDAYS } from '../data/cnHolidays';

const HOLIDAY_ID_PREFIX = 'cn-holiday-';
const WORKDAY_ID_PREFIX = 'cn-workday-';

export function isSystemHoliday(event: CalendarEvent): boolean {
  return event.source === 'system';
}

function rangesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  return aStart <= bEnd && bStart <= aEnd;
}

/**
 * Turn the static China dataset into CalendarEvent rows for the given inclusive
 * date-key window, so the existing event tint/detail machinery can render them.
 * Synthetic IDs keep these rows out of any persistence path.
 */
export function getCnHolidaysForPeriod(startDate: string, endDate: string): CalendarEvent[] {
  if (startDate > endDate) return [];

  const result: CalendarEvent[] = [];

  for (const holiday of CN_HOLIDAYS) {
    if (!rangesOverlap(holiday.start, holiday.end, startDate, endDate)) continue;
    result.push({
      id: `${HOLIDAY_ID_PREFIX}${holiday.start}`,
      userId: 'system',
      title: `${holiday.name} ${holiday.nameEn}`,
      type: 'holiday',
      color: null,
      notes: null,
      startDate: holiday.start,
      endDate: holiday.end,
      createdAt: '',
      source: 'system',
    });
  }

  for (const workday of CN_MAKEUP_WORKDAYS) {
    if (workday.date < startDate || workday.date > endDate) continue;
    result.push({
      id: `${WORKDAY_ID_PREFIX}${workday.date}`,
      userId: 'system',
      title: `${workday.note} (make-up workday)`,
      type: 'event',
      color: '#f59e0b',
      notes: null,
      startDate: workday.date,
      endDate: workday.date,
      createdAt: '',
      source: 'system',
      kind: 'makeup-workday',
    });
  }

  return result.sort((a, b) => a.startDate.localeCompare(b.startDate));
}

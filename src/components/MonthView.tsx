import { useI18n } from '../i18n';
// MonthView.tsx
import { useMemo, useState } from 'react';
import type { Session, Student, Class, Enrollment, CalendarEvent } from '../types';
import {
  addMonthsInTz,
  formatDateKeyInTz,
  formatDisplayDateInTz,
  formatMonthYearInTz,
  getCalendarDaysForMonth,
  startOfMonthInTz,
} from '../utils/timezone';
import { findOverlappingSessions, getOriginalSlot, type SessionWithOverlap } from '../utils/calendar';
import { buildEventsByDay, getEventColor, getEventTint, getEventTypeLabel } from '../utils/events';
import { SessionCard } from './SessionCard';
import { X } from './icons';
import { SessionGridSymbol, MovedMarker } from '../utils/sessionSymbols';

interface MonthViewProps {
  monthStart: Date;
  timezone: string;
  students: Student[];
  classes: Class[];
  enrollments: Enrollment[];
  sessions: Session[];
  events?: CalendarEvent[];
  onMonthChange: (offset: number) => void;
  onSessionClick?: (session: Session) => void;
  onAddSession?: (dateKey: string) => void;
  onDeleteSession?: (id: string) => void;
  onEditEvent?: (event: CalendarEvent) => void;
  /** Pick-a-day mode (guided move): day taps go to onPickDay instead of the detail sheet. */
  pickMode?: boolean;
  onPickDay?: (dateKey: string) => void;
  inlineDetail?: boolean;
}

function getSessionStudent(session: Session, enrollments: Enrollment[], students: Student[]): Student | undefined {
  if (session.studentId) {
    const direct = students.find(s => s.id === session.studentId);
    if (direct) return direct;
  }
  const classEnrollments = enrollments.filter(e => e.classId === session.classId && e.status === 'active');
  const primaryStudentId = classEnrollments[0]?.studentId;
  return students.find(s => s.id === primaryStudentId);
}

interface DetailContentProps {
  selectedDay: Date;
  timezone: string;
  sessions: SessionWithOverlap[];
  dayEvents?: CalendarEvent[];
  onClose: () => void;
  onAddSession?: (dateKey: string) => void;
  onSessionClick?: (session: Session) => void;
  onDeleteSession?: (id: string) => void;
  onEditEvent?: (event: CalendarEvent) => void;
  students: Student[];
  classes: Class[];
  enrollments: Enrollment[];
}

function DetailContent({
  selectedDay,
  timezone,
  sessions,
  dayEvents = [],
  onClose,
  onAddSession,
  onSessionClick,
  onDeleteSession,
  onEditEvent,
  students,
  classes,
  enrollments,
}: DetailContentProps) {
  const { t } = useI18n();
  const dateKey = formatDateKeyInTz(selectedDay.toISOString(), timezone);
  return (
    <>
      <div className="px-4 sm:px-6 py-3 sm:py-4 border-b border-slate-200 dark:border-gray-700 flex items-center justify-between">
        <h3 className="text-base sm:text-lg font-semibold text-slate-800 dark:text-gray-100">
          {formatDisplayDateInTz(selectedDay.toISOString(), timezone)}
        </h3>
        <button
          type="button"
          onClick={onClose}
          className="text-slate-400 dark:text-gray-500 hover:text-slate-600 dark:hover:text-gray-300"
          aria-label={t('common.closeDetails')}
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="p-4 sm:p-6 space-y-3 sm:space-y-4">
        {dayEvents.length > 0 && (
          <div className="space-y-2">
            {dayEvents.map((event) => {
              const accent = getEventColor(event);
              return (
                <div
                  key={event.id}
                  className="flex items-start gap-2.5 rounded-lg border border-slate-200 dark:border-gray-700 bg-slate-50 dark:bg-gray-900/50 px-3 py-2"
                  style={{ borderLeftColor: accent, borderLeftWidth: 3 }}
                >
                  <span
                    className="mt-1.5 w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: accent }}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-slate-800 dark:text-gray-200 truncate">{event.title}</span>
                      <span
                        className="text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded"
                        style={{ color: accent, backgroundColor: `${accent}1a` }}
                      >
                        {getEventTypeLabel(event)}
                      </span>
                    </div>
                    {event.notes && (
                      <p className="text-xs text-slate-500 dark:text-gray-400 mt-0.5 whitespace-pre-wrap">{event.notes}</p>
                    )}
                  </div>
                  {onEditEvent && (
                    <button
                      type="button"
                      onClick={() => onEditEvent(event)}
                      className="text-xs font-medium text-indigo-600 hover:text-indigo-800 shrink-0"
                    >
                      Edit
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <div className="flex items-center justify-between">
          <span className="text-sm text-slate-500 dark:text-gray-400">
            {sessions.length} session{sessions.length === 1 ? '' : 's'}
          </span>
          {onAddSession && (
            <button
              type="button"
              onClick={() => {
                onAddSession(dateKey);
                onClose();
              }}
              className="text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 px-3 py-1.5 rounded-lg transition-colors"
            >
              + Add session
            </button>
          )}
        </div>

        {sessions.length === 0 ? (
          <p className="text-slate-500 dark:text-gray-400 text-sm">{t('view.noSessionsDay')}</p>
        ) : (
          sessions.map((session) => (
            <SessionCard
              key={session.id}
              session={session}
              student={getSessionStudent(session, enrollments, students)}
              fallbackName={session.classId ? classes.find(c => c.id === session.classId)?.name : undefined}
              timezone={timezone}
              students={students}
              onEdit={onSessionClick}
              onDelete={(id) => {
                onDeleteSession?.(id);
                if (sessions.length <= 1) onClose();
              }}
            />
          ))
        )}
      </div>
    </>
  );
}

export function MonthView({
  monthStart,
  timezone,
  students,
  classes,
  enrollments,
  sessions,
  events = [],
  onMonthChange,
  onSessionClick,
  onAddSession,
  onDeleteSession,
  onEditEvent,
  pickMode = false,
  onPickDay,
  inlineDetail,
}: MonthViewProps) {
  const { t } = useI18n();
  const [selectedDay, setSelectedDay] = useState<Date | null>(null);
  const weekdays = [
    t('weekday.mon'), t('weekday.tue'), t('weekday.wed'), t('weekday.thu'),
    t('weekday.fri'), t('weekday.sat'), t('weekday.sun'),
  ];

  const normalizedMonthStart = useMemo(
    () => startOfMonthInTz(monthStart, timezone),
    [monthStart, timezone]
  );

  const calendarDays = useMemo(
    () => getCalendarDaysForMonth(normalizedMonthStart, timezone),
    [normalizedMonthStart, timezone]
  );

  const sessionsWithOverlap = useMemo<SessionWithOverlap[]>(() => {
    const overlapIds = findOverlappingSessions(sessions);
    return sessions.map((session) => ({
      ...session,
      hasOverlap: overlapIds.has(session.id),
    }));
  }, [sessions]);

  const sessionsByDay = useMemo(() => {
    const map = new Map<string, { session: SessionWithOverlap }[]>();
    calendarDays.forEach((day) => map.set(formatDateKeyInTz(day.toISOString(), timezone), []));
    sessionsWithOverlap.forEach((session) => {
      const list = map.get(session.plannedDate);
      if (list) list.push({ session });
    });
    for (const list of map.values()) {
      list.sort((a, b) => a.session.plannedTime.localeCompare(b.session.plannedTime));
    }
    return map;
  }, [sessionsWithOverlap, calendarDays, timezone]);

  const eventsByDay = useMemo(() => buildEventsByDay(events), [events]);

  const monthEnd = addMonthsInTz(normalizedMonthStart, 1, timezone);
  const isCurrentMonth = (day: Date) => {
    return day.getTime() >= normalizedMonthStart.getTime() && day.getTime() < monthEnd.getTime();
  };

  const todayKey = formatDateKeyInTz(new Date().toISOString(), timezone);

  const handleDayClick = (day: Date) => {
    const dateKey = formatDateKeyInTz(day.toISOString(), timezone);
    // Pick-a-day mode (guided move): day taps go straight to the callback
    // instead of opening the day detail sheet.
    if (pickMode && onPickDay) {
      onPickDay(dateKey);
      return;
    }
    setSelectedDay(day);
  };

  // Orange reschedule markers anchor at the session's ORIGINAL slot.
  const movedByDay = useMemo(() => {
    const map = new Map<string, SessionWithOverlap[]>();
    for (const session of sessionsWithOverlap) {
      const original = getOriginalSlot(session);
      if (!original) continue;
      const list = map.get(original.date) ?? [];
      list.push(session);
      map.set(original.date, list);
    }
    return map;
  }, [sessionsWithOverlap]);

  const handleMonthChange = (offset: number) => {
    setSelectedDay(null);
    onMonthChange(offset);
  };

  const closeDetail = () => setSelectedDay(null);

  const selectedDayKey = selectedDay ? formatDateKeyInTz(selectedDay.toISOString(), timezone) : null;
  const selectedDayEvents = selectedDayKey ? (eventsByDay.get(selectedDayKey) ?? []) : [];
  const selectedDaySessions = selectedDayKey
    ? (sessionsByDay.get(selectedDayKey) ?? [])
        .map((entry) => entry.session)
        .sort((a, b) => a.plannedTime.localeCompare(b.plannedTime))
    : [];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={() => handleMonthChange(-1)}
          className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-slate-700 dark:text-gray-300 text-sm font-medium hover:bg-slate-50 dark:hover:bg-gray-700"
          aria-label={t('view.prevMonth')}
        >
          ← Prev
        </button>
        <h2 className="text-xl font-semibold text-slate-800 dark:text-gray-100">
          {formatMonthYearInTz(normalizedMonthStart, timezone)}
        </h2>
        <button
          type="button"
          onClick={() => handleMonthChange(1)}
          className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-slate-700 dark:text-gray-300 text-sm font-medium hover:bg-slate-50 dark:hover:bg-gray-700"
          aria-label={t('view.nextMonth')}
        >
          Next →
        </button>
      </div>

      <div className="border border-slate-200 dark:border-gray-700 rounded-xl bg-white dark:bg-gray-800 overflow-hidden">
        <div className="grid grid-cols-7 border-b border-slate-200 dark:border-gray-700 bg-slate-50 dark:bg-gray-900/50">
          {weekdays.map((day) => (
            <div key={day} className="py-1.5 sm:py-2 text-center text-[10px] sm:text-xs font-semibold text-slate-600 dark:text-gray-400">
              {day}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 auto-rows-fr">
          {calendarDays.map((day) => {
            const dateKey = formatDateKeyInTz(day.toISOString(), timezone);
            const dayEntries = sessionsByDay.get(dateKey) ?? [];
            const dayEvents = eventsByDay.get(dateKey) ?? [];
            const active = selectedDayKey === dateKey;

            return (
              <button
                key={dateKey}
                type="button"
                onClick={() => handleDayClick(day)}
                className={`min-h-[60px] sm:min-h-[100px] p-1 sm:p-2 text-left border-b border-r border-slate-100 dark:border-gray-700 transition-colors hover:bg-slate-50 dark:hover:bg-gray-700 focus:outline-none ${
                  active ? 'bg-indigo-50 dark:bg-indigo-900/30' : ''
                } ${isCurrentMonth(day) ? '' : 'bg-slate-50/50 dark:bg-gray-900/50 text-slate-400 dark:text-gray-500'} ${
                  isCurrentMonth(day) && dateKey === todayKey
                    ? 'bg-indigo-50/60 dark:bg-indigo-900/20 border-indigo-200 dark:border-indigo-700'
                    : ''
                } ${dayEntries.some((e) => e.session.hasOverlap) ? 'ring-1 ring-inset ring-red-400' : ''}`}
                style={{
                  gridColumn: ((day.getDay() + 6) % 7) + 1,
                  background: dayEvents[0] ? getEventTint(dayEvents[0]) : undefined,
                }}
              >
                <div className={`font-medium ${isCurrentMonth(day) ? 'text-slate-700 dark:text-gray-300' : 'text-slate-400 dark:text-gray-500'} text-xs sm:text-sm`}>
                  {formatDisplayDateInTz(day.toISOString(), timezone).replace(/[^0-9]/g, '')}
                </div>
                {dayEvents.length > 0 && (
                  <div className="flex flex-wrap items-center gap-0.5 sm:gap-1 mt-1" aria-label={`${dayEvents.length} event${dayEvents.length === 1 ? '' : 's'}`}>
                    {dayEvents.slice(0, 3).map((event) => (
                      <span
                        key={event.id}
                        className="w-1 h-1 sm:w-1.5 sm:h-1.5 rounded-full shrink-0"
                        style={{ backgroundColor: getEventColor(event) }}
                      />
                    ))}
                    {dayEvents.length > 3 && (
                      <span className="text-[8px] sm:text-[9px] text-slate-500 dark:text-gray-400 leading-none">+{dayEvents.length - 3}</span>
                    )}
                  </div>
                )}
                <div className="flex flex-wrap gap-0.5 sm:gap-1 mt-1">
                  {dayEntries.slice(0, 6).map((entry) => {
                    const session = entry.session;
                    const name = session.classId
                      ? (classes.find((c) => c.id === session.classId)?.name ?? t('common.class'))
                      : session.guestName
                        ? `Guest: ${session.guestName}`
                        : (students.find((s) => s.id === session.studentId)?.name ?? t('common.student'));
                    return (
                      <SessionGridSymbol
                        key={session.id}
                        session={session}
                        className="w-3.5 h-3.5 sm:w-4 sm:h-4"
                        title={`${name} · ${session.plannedTime.slice(0, 5)}${
                          session.classId ? t('view.groupClassSuffix') : t('view.oneOnOneSuffix')
                        }`}
                      />
                    );
                  })}
                  {dayEntries.length > 6 && (
                    <span className="text-[9px] sm:text-[10px] text-slate-500 dark:text-gray-400 leading-none">+{dayEntries.length - 6}</span>
                  )}
                </div>
                {(movedByDay.get(dateKey) ?? []).length > 0 && (
                  <div className="mt-0.5 space-y-0.5">
                    {(movedByDay.get(dateKey) ?? []).map((session) => (
                      <MovedMarker key={`moved-${session.id}`} session={session} labelClassName="text-[8px] sm:text-[9px]" />
                    ))}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {selectedDay && !inlineDetail && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50"
          onClick={closeDetail}
        >
          <div
            className="bg-white dark:bg-gray-800 w-full max-w-lg sm:rounded-xl rounded-t-xl shadow-lg max-h-[75vh] sm:max-h-[85vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <DetailContent
              selectedDay={selectedDay}
              timezone={timezone}
              sessions={selectedDaySessions}
              dayEvents={selectedDayEvents}
              onClose={closeDetail}
              onAddSession={onAddSession}
              onSessionClick={onSessionClick}
              onDeleteSession={onDeleteSession}
              onEditEvent={onEditEvent}
              students={students}
              classes={classes}
              enrollments={enrollments}
            />
          </div>
        </div>
      )}

      {selectedDay && inlineDetail && (
        <div className="border border-slate-200 dark:border-gray-700 rounded-xl bg-white dark:bg-gray-800 shadow-sm mt-4">
            <DetailContent
            selectedDay={selectedDay}
            timezone={timezone}
            sessions={selectedDaySessions}
            dayEvents={selectedDayEvents}
            onClose={closeDetail}
            onAddSession={onAddSession}
            onSessionClick={onSessionClick}
            onDeleteSession={onDeleteSession}
            onEditEvent={onEditEvent}
            students={students}
            classes={classes}
            enrollments={enrollments}
          />
        </div>
      )}
    </div>
  );
}
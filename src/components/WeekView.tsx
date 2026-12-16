import { useI18n } from '../i18n';
import { useMemo } from 'react';
import { Check, ArrowRightLeft, X, Star } from 'lucide-react';
import type { Session, Student, Class, Enrollment, CalendarPreferences, CalendarEvent } from '../types';
import {
  addDaysInTz,
  formatDateKeyInTz,
  formatDisplayDateInTz,
  formatDisplayWeekdayInTz,
} from '../utils/timezone';
import { addMinutes, getTimeSlots, getSessionPosition, getTimeFromClickY } from '../utils/date';
import { findOverlappingSessions, getOriginalSlot, getSessionColor, type SessionWithOverlap } from '../utils/calendar';
import { isSessionAutoCompleted } from '../hooks/useSessions';
import { SessionSymbol, MovedMarker, SessionKindBadge } from '../utils/sessionSymbols';
import { buildEventsByDay, getEventColor, getEventTint, getEventTypeLabel } from '../utils/events';

const ROW_HEIGHT_PX = 40;

function StatusIcon({ status }: { status: Session['status'] }) {
  const className = 'w-3 h-3 flex-shrink-0';
  switch (status) {
    case 'completed':
      return <Check className={`${className} text-emerald-300`} />;
    case 'moved':
      return <ArrowRightLeft className={`${className} text-amber-300`} />;
    case 'cancelled':
      return <X className={`${className} text-red-300`} />;
    case 'holiday':
      return <Star className={`${className} text-purple-300`} />;
    default:
      return null;
  }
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

interface WeekViewProps {
  weekStart: Date;
  timezone: string;
  students: Student[];
  classes: Class[];
  enrollments: Enrollment[];
  sessions: Session[];
  events?: CalendarEvent[];
  preferences: CalendarPreferences;
  onSlotClick: (dateKey: string, time: string) => void;
  onSessionClick?: (session: Session) => void;
}

export function WeekView({
  weekStart,
  timezone,
  students,
  classes,
  enrollments,
  sessions,
  events = [],
  preferences,
  onSlotClick,
  onSessionClick,
}: WeekViewProps) {
  const { t } = useI18n();
  const startTimeStr = preferences.calendarStartTime.slice(0, 5);
  const endTimeStr = preferences.calendarEndTime.slice(0, 5);
  const slotMinutes = preferences.calendarSlotMinutes;

  const weekDays = useMemo(() => {
    return Array.from({ length: 7 }, (_, i) => addDaysInTz(weekStart, i, timezone));
  }, [weekStart, timezone]);

  const timeSlots = useMemo(
    () => getTimeSlots(startTimeStr, endTimeStr, slotMinutes),
    [startTimeStr, endTimeStr, slotMinutes]
  );
  const totalRows = timeSlots.length;

  const todayKey = formatDateKeyInTz(new Date().toISOString(), timezone);

  const sessionsWithOverlap = useMemo<SessionWithOverlap[]>(() => {
    const overlapIds = findOverlappingSessions(sessions);
    return sessions.map((session) => ({
      ...session,
      hasOverlap: overlapIds.has(session.id),
    }));
  }, [sessions]);

  const sessionsByDay = useMemo(() => {
    const map = new Map<string, SessionWithOverlap[]>();
    weekDays.forEach((day) => map.set(formatDateKeyInTz(day.toISOString(), timezone), []));
    sessionsWithOverlap.forEach((session) => {
      const dateKey = session.plannedDate;
      const list = map.get(dateKey);
      if (list) list.push(session);
    });
    return map;
  }, [sessionsWithOverlap, weekDays, timezone]);

  const eventsByDay = useMemo(() => buildEventsByDay(events), [events]);

  // Sessions moved away from a slot: the orange marker anchors at the
  // ORIGINAL slot, with a "moved to" label pointing at the current one.
  const movedOriginals = useMemo(() => {
    return sessionsWithOverlap
      .map((session) => ({ session, original: getOriginalSlot(session) }))
      .filter(
        (entry): entry is { session: SessionWithOverlap; original: { date: string; time: string } } =>
          entry.original !== null
      );
  }, [sessionsWithOverlap]);

  const renderSessionBlock = (session: SessionWithOverlap) => {
    const student = getSessionStudent(session, enrollments, students);
    const cls = classes.find(c => c.id === session.classId);
    const displayName = session.guestName
      ? `Guest: ${session.guestName}`
      : session.classId
        ? (cls?.name ?? t('common.unknown'))
        : (student?.name ?? t('common.unknown'));
    const color = getSessionColor(session, students, preferences.colorConflict);
    const isOverride = session.rateMode === 'override';
    const isAutoCompleted = isSessionAutoCompleted(session.id);
    const timeStr = session.plannedTime.slice(0, 5);
    const endTime = addMinutes(timeStr, session.durationMinutes);
    const { top, height } = getSessionPosition(timeStr, session.durationMinutes, startTimeStr, endTimeStr);

    if (height <= 0) return null;

    return (
      <button
        key={session.id}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onSessionClick?.(session);
        }}
        className={`absolute left-1 right-1 rounded-md px-2 py-1 text-xs text-white shadow-sm overflow-hidden text-left z-10 ${
          isAutoCompleted ? 'ring-2 ring-amber-300' : ''
        } ${session.hasOverlap ? 'ring-2 ring-red-500' : ''}`}
        style={{
          top: `${top}%`,
          height: `${height}%`,
          backgroundColor: color,
        }}
        title={`${displayName} • ${timeStr} - ${endTime}`}
      >
        <div className="font-semibold truncate flex items-center gap-0.5">
          <span className="inline-flex w-3 h-3 shrink-0 [&_svg]:w-full [&_svg]:h-full">
            <SessionSymbol session={session} />
          </span>
          <span className="truncate">{displayName}</span>
          <SessionKindBadge session={session} compact />
          <StatusIcon status={session.status} />
          {isOverride && <span className="ml-1">⚡</span>}
        </div>
        <div className="truncate opacity-90">
          {timeStr} - {endTime}
        </div>
        <div className="truncate opacity-80">{session.durationMinutes}m</div>
      </button>
    );
  };

  const renderDayColumn = (day: Date, dayIndex: number) => {
    const dateKey = formatDateKeyInTz(day.toISOString(), timezone);
    const daySessions = sessionsByDay.get(dateKey) ?? [];
    const dayEvents = eventsByDay.get(dateKey) ?? [];
    const isToday = dateKey === todayKey;

    const handleColumnClick = (e: React.MouseEvent<HTMLButtonElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      const y = e.clientY - rect.top;
      const time = getTimeFromClickY(y, rect.height, startTimeStr, endTimeStr);
      onSlotClick(dateKey, time);
    };

    return (
      <div
        key={dateKey}
        className="relative bg-white dark:bg-gray-800 border-l border-slate-200 dark:border-gray-700 min-w-[80px]"
        style={{
          gridColumn: dayIndex + 2,
          gridRow: `2 / span ${totalRows}`,
          display: 'grid',
          gridTemplateRows: `repeat(${totalRows}, ${ROW_HEIGHT_PX}px)`,
        }}
      >
        {isToday && (
          <div className="absolute inset-0 bg-indigo-50/60 dark:bg-indigo-900/20 pointer-events-none" />
        )}
        {dayEvents.length > 0 && (
          <div
            className="absolute inset-0 pointer-events-none"
            style={{ background: getEventTint(dayEvents[0]) }}
            aria-hidden="true"
          />
        )}
        {timeSlots.map((time, idx) => (
          <div
            key={time}
            className="w-full border-b border-slate-100 dark:border-gray-700"
            style={{ gridRow: idx + 1 }}
          />
        ))}
        <button
          type="button"
          onClick={handleColumnClick}
          className="absolute inset-0 w-full h-full text-left hover:bg-slate-50/50 dark:hover:bg-gray-700/50 transition-colors focus:outline-none focus:bg-indigo-50/50 dark:focus:bg-indigo-900/30"
          aria-label={`Add session on ${dateKey}`}
        />
        {daySessions.map(renderSessionBlock)}
        {movedOriginals
          .filter(({ original }) => original.date === dateKey)
          .map(({ session, original }) => {
            const timeStr = original.time.slice(0, 5);
            const { top, height } = getSessionPosition(timeStr, session.durationMinutes, startTimeStr, endTimeStr);
            if (height <= 0) return null;
            return (
              <div
                key={`moved-${session.id}`}
                className="absolute left-1 right-1 rounded-md px-1 py-0.5 z-10 pointer-events-none border border-dashed border-orange-400 bg-orange-50/80 dark:bg-orange-900/20 overflow-hidden"
                style={{ top: `${top}%`, height: `${Math.max(height, 5)}%` }}
                title={`moved to ${session.plannedDate} ${session.plannedTime.slice(0, 5)}`}
              >
                <MovedMarker session={session} labelClassName="text-[9px]" />
              </div>
            );
          })}
      </div>
    );
  };

  const renderMobileSession = (session: SessionWithOverlap) => {
    const student = getSessionStudent(session, enrollments, students);
    const cls = classes.find((c) => c.id === session.classId);
    const displayName = session.guestName
      ? `Guest: ${session.guestName}`
      : session.classId
        ? (cls?.name ?? t('common.unknown'))
        : (student?.name ?? t('common.unknown'));
    const color = getSessionColor(session, students, preferences.colorConflict);
    const isOverride = session.rateMode === 'override';
    const isAutoCompleted = isSessionAutoCompleted(session.id);
    const startTime = session.plannedTime;
    const endTime = addMinutes(startTime, session.durationMinutes);

    return (
      <button
        key={session.id}
        type="button"
        onClick={() => onSessionClick?.(session)}
        className={`w-full flex items-center gap-3 p-2.5 rounded-lg border text-left transition-colors ${
          isAutoCompleted ? 'ring-2 ring-amber-300' : ''
        } ${session.hasOverlap ? 'ring-2 ring-red-500' : ''}`}
        style={{ borderColor: color, backgroundColor: `${color}15` }}
      >
        <SessionSymbol session={session} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-gray-100">
            <span className="truncate">{displayName}</span>
            <SessionKindBadge session={session} />
            {isOverride && <span title={t('common.rateOverride')}>⚡</span>}
          </div>
          <div className="text-xs text-slate-600 dark:text-gray-400">
            {startTime.slice(0, 5)} - {endTime.slice(0, 5)} ({session.durationMinutes}m)
          </div>
        </div>
      </button>
    );
  };

  return (
    <>
      {/* Desktop time-grid */}
      <div className="hidden sm:block overflow-x-auto border border-slate-200 dark:border-gray-700 rounded-xl bg-white dark:bg-gray-800">
        <div
          className="min-w-[900px]"
          style={{
            display: 'grid',
            gridTemplateColumns: '64px repeat(7, 1fr)',
            gridTemplateRows: `auto repeat(${totalRows}, ${ROW_HEIGHT_PX}px)`,
          }}
        >
          <div className="border-b border-r border-slate-200 dark:border-gray-700 bg-slate-50 dark:bg-gray-900/50" />
          {weekDays.map((day, idx) => {
            const dateKey = formatDateKeyInTz(day.toISOString(), timezone);
            const dayEvents = eventsByDay.get(dateKey) ?? [];
            const accent = dayEvents[0] ? getEventColor(dayEvents[0]) : undefined;
            return (
              <div
                key={idx}
                className={`px-2 py-3 text-center border-b border-l border-slate-200 dark:border-gray-700 text-sm font-medium text-slate-700 dark:text-gray-300 ${
                  dateKey === todayKey
                    ? 'bg-indigo-50/60 dark:bg-indigo-900/20'
                    : 'bg-slate-50 dark:bg-gray-900/50'
                }`}
              >
                <div>{formatDisplayWeekdayInTz(day.toISOString(), timezone)}</div>
                <div className="text-xs text-slate-500 dark:text-gray-400">
                  {formatDisplayDateInTz(day.toISOString(), timezone)}
                </div>
                {dayEvents.length > 0 && accent && (
                  <div className="mt-1 flex items-center justify-center gap-1 text-[11px] font-normal" title={dayEvents.map((e) => e.title).join(', ')}>
                    <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: accent }} />
                    <span className="truncate max-w-[80px] text-slate-600 dark:text-gray-400">{dayEvents[0].title}</span>
                    {dayEvents.length > 1 && (
                      <span className="text-slate-400 dark:text-gray-500 shrink-0">+{dayEvents.length - 1}</span>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {timeSlots.map((time, idx) => (
            <div
              key={time}
              className="text-xs text-slate-500 dark:text-gray-400 text-right pr-2 border-r border-slate-200 dark:border-gray-700 flex items-start justify-end"
              style={{ gridColumn: 1, gridRow: idx + 2 }}
            >
              {time}
            </div>
          ))}

          {weekDays.map((day, idx) => renderDayColumn(day, idx))}
        </div>
      </div>

      {/* Mobile condensed week list */}
      <div className="sm:hidden space-y-3">
        {weekDays.map((day) => {
          const dateKey = formatDateKeyInTz(day.toISOString(), timezone);
          const daySessions = sessionsByDay.get(dateKey) ?? [];
          const dayEvents = eventsByDay.get(dateKey) ?? [];
          return (
            <div key={dateKey} className="border border-slate-200 dark:border-gray-700 rounded-xl bg-white dark:bg-gray-800 p-3">
              <div className="text-sm font-semibold text-slate-700 dark:text-gray-300 mb-2">
                {formatDisplayWeekdayInTz(day.toISOString(), timezone)}{' '}
                <span className="text-slate-500 dark:text-gray-400 font-normal">
                  {formatDisplayDateInTz(day.toISOString(), timezone)}
                </span>
              </div>
              {dayEvents.length > 0 && (
                <div className="space-y-1 mb-2">
                  {dayEvents.map((event) => {
                    const accent = getEventColor(event);
                    return (
                      <div
                        key={event.id}
                        className="flex items-center gap-2 rounded-md px-2 py-1.5 text-xs"
                        style={{ backgroundColor: getEventTint(event) }}
                      >
                        <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: accent }} />
                        <span className="font-medium text-slate-700 dark:text-gray-300 truncate">{event.title}</span>
                        <span className="text-slate-400 dark:text-gray-500 shrink-0 ml-auto">{getEventTypeLabel(event)}</span>
                      </div>
                    );
                  })}
                </div>
              )}
              {daySessions.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-gray-400 py-1">{t('common.noSessions')}</p>
              ) : (
                <div className="space-y-2">
                  {daySessions.sort((a, b) => a.plannedTime.localeCompare(b.plannedTime)).map(renderMobileSession)}
                </div>
              )}
              {movedOriginals.some(({ original }) => original.date === dateKey) && (
                <div className="space-y-1 mt-2">
                  {movedOriginals
                    .filter(({ original }) => original.date === dateKey)
                    .map(({ session }) => (
                      <div
                        key={`moved-${session.id}`}
                        className="flex items-center gap-2 rounded-md px-2 py-1 border border-dashed border-orange-300 dark:border-orange-800 bg-orange-50/60 dark:bg-orange-900/20"
                      >
                        <MovedMarker session={session} labelClassName="text-[10px]" />
                      </div>
                    ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}
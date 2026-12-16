import { useI18n } from '../i18n';
import { useMemo } from 'react';
import { Check, ArrowRightLeft, X, Star } from 'lucide-react';
import type { Session, Student, Class, Enrollment, CalendarPreferences, CalendarEvent } from '../types';
import {
  formatDateKeyInTz,
  formatDisplayDateInTz,
  formatDisplayWeekdayInTz,
} from '../utils/timezone';
import { addMinutes } from '../utils/date';
import { findOverlappingSessions, getOriginalSlot, getSessionColor, type SessionWithOverlap } from '../utils/calendar';
import { buildEventsByDay, getEventColor, getEventTypeLabel } from '../utils/events';
import { isSessionAutoCompleted } from '../hooks/useSessions';
import { MovedMarker, SessionKindBadge } from '../utils/sessionSymbols';

function StatusIcon({ status }: { status: Session['status'] }) {
  const className = 'w-4 h-4 flex-shrink-0';
  switch (status) {
    case 'completed':
      return <Check className={`${className} text-emerald-600`} />;
    case 'moved':
      return <ArrowRightLeft className={`${className} text-amber-600`} />;
    case 'cancelled':
      return <X className={`${className} text-red-600`} />;
    case 'holiday':
      return <Star className={`${className} text-purple-600`} />;
    default:
      return null;
  }
}

function getSessionStudent(
  session: Session,
  enrollments: Enrollment[],
  students: Student[]
): Student | undefined {
  const classEnrollments = enrollments.filter(
    (e) => e.classId === session.classId && e.status === 'active'
  );
  const primaryStudentId = classEnrollments[0]?.studentId;
  return students.find((s) => s.id === primaryStudentId);
}

interface DayViewProps {
  day: Date;
  timezone: string;
  students: Student[];
  classes: Class[];
  enrollments: Enrollment[];
  sessions: Session[];
  events?: CalendarEvent[];
  preferences: CalendarPreferences;
  onSlotClick: (dateKey: string, time: string) => void;
  onSessionClick?: (session: Session) => void;
  onDeleteSession?: (id: string) => void;
}

export function DayView({
  day,
  timezone,
  students,
  classes,
  enrollments,
  sessions,
  events = [],
  preferences,
  onSlotClick,
  onSessionClick,
}: DayViewProps) {
  const { t } = useI18n();
  const startTimeStr = preferences.calendarStartTime.slice(0, 5);
  const dateKey = formatDateKeyInTz(day.toISOString(), timezone);
  const dayEvents = useMemo(() => buildEventsByDay(events).get(dateKey) ?? [], [events, dateKey]);

  const sessionsWithOverlap = useMemo<SessionWithOverlap[]>(() => {
    const overlapIds = findOverlappingSessions(sessions);
    return sessions.map((session) => ({
      ...session,
      hasOverlap: overlapIds.has(session.id),
    }));
  }, [sessions]);

  const daySessions = useMemo(() => {
    return sessionsWithOverlap
      .filter((session) => session.plannedDate === dateKey)
      .sort((a, b) => a.plannedTime.localeCompare(b.plannedTime));
  }, [sessionsWithOverlap, dateKey]);

  // Orange marker anchored at the original slot for sessions moved away today.
  const movedAwayToday = useMemo(
    () =>
      sessionsWithOverlap.filter((session) => {
        const original = getOriginalSlot(session);
        return original !== null && original.date === dateKey;
      }),
    [sessionsWithOverlap, dateKey]
  );

  const renderSession = (session: SessionWithOverlap) => {
    const student = getSessionStudent(session, enrollments, students);
    const cls = classes.find((c) => c.id === session.classId);
    const color = getSessionColor(session, students, preferences.colorConflict);
    const isOverride = session.rateMode === 'override';
    const isAutoCompleted = isSessionAutoCompleted(session.id);
    const startTime = session.plannedTime.slice(0, 5);
    const endTime = addMinutes(startTime, session.durationMinutes);
    const displayName = session.guestName
      ? `Guest: ${session.guestName}`
      : session.classId
        ? (cls?.name ?? t('common.unknown'))
        : (student?.name ?? t('common.unknown'));

    return (
      <button
        key={session.id}
        type="button"
        onClick={() => onSessionClick?.(session)}
        className={`w-full flex items-center gap-3 p-3 rounded-lg border text-left transition-colors ${
          isAutoCompleted ? 'ring-2 ring-amber-300' : ''
        } ${session.hasOverlap ? 'ring-2 ring-red-500' : ''}`}
        style={{ borderColor: color, backgroundColor: `${color}15` }}
      >
        <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: color }} />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold text-slate-900 dark:text-gray-100 truncate flex items-center gap-1.5">
            <span className="truncate">{displayName}</span>
            <SessionKindBadge session={session} />
            <StatusIcon status={session.status} />
            {isOverride && <span title={t('common.rateOverride')}>⚡</span>}
          </div>
          <div className="text-xs text-slate-600 dark:text-gray-400">
            {startTime} - {endTime} ({session.durationMinutes}m)
          </div>
        </div>
      </button>
    );
  };

  return (
    <div className="border border-slate-200 dark:border-gray-700 rounded-xl bg-white dark:bg-gray-800 overflow-hidden">
      <div className="p-4 border-b border-slate-200 dark:border-gray-700 flex items-center justify-between gap-4">
        <div>
          <h3 className="text-lg font-semibold text-slate-800 dark:text-gray-100">
            {formatDisplayWeekdayInTz(day.toISOString(), timezone)},{' '}
            {formatDisplayDateInTz(day.toISOString(), timezone)}
          </h3>
          <p className="text-sm text-slate-500 dark:text-gray-400 mt-0.5">
            {daySessions.length} session{daySessions.length === 1 ? '' : 's'}
          </p>
          {dayEvents.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mt-1.5">
              {dayEvents.map((event) => (
                <span
                  key={event.id}
                  className="inline-flex items-center gap-1 text-[11px] font-medium px-1.5 py-0.5 rounded"
                  style={{ color: getEventColor(event), backgroundColor: `${getEventColor(event)}1a` }}
                  title={event.notes ?? undefined}
                >
                  <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: getEventColor(event) }} />
                  {event.title} · {getEventTypeLabel(event)}
                </span>
              ))}
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={() => onSlotClick(dateKey, startTimeStr)}
          className="text-sm font-medium text-indigo-600 hover:text-indigo-700 dark:hover:text-indigo-300 px-3 py-1.5 rounded-lg hover:bg-indigo-50 dark:hover:bg-indigo-950/50 border border-indigo-100 dark:border-indigo-800"
        >
          + Add
        </button>
      </div>

      <div className="p-3">
        {movedAwayToday.length > 0 && (
          <div className="space-y-1 mb-3">
            {movedAwayToday.map((session) => (
              <div
                key={`moved-${session.id}`}
                className="flex items-center gap-2 rounded-md px-2 py-1.5 border border-dashed border-orange-300 dark:border-orange-800 bg-orange-50/60 dark:bg-orange-900/20"
              >
                <MovedMarker session={session} labelClassName="text-[10px]" />
              </div>
            ))}
          </div>
        )}
        {daySessions.length === 0 ? (
          <div className="text-center py-10">
            <p className="text-slate-500 dark:text-gray-400 text-sm">{t('view.noSessionsToday')}</p>
            <button
              type="button"
              onClick={() => onSlotClick(dateKey, startTimeStr)}
              className="mt-3 text-sm font-medium text-indigo-600 hover:text-indigo-700 dark:hover:text-indigo-300 px-3 py-1.5 rounded-lg hover:bg-indigo-50 dark:hover:bg-indigo-950/50"
            >
              Add a session
            </button>
          </div>
        ) : (
          <div className="space-y-2">{daySessions.map(renderSession)}</div>
        )}
      </div>
    </div>
  );
}

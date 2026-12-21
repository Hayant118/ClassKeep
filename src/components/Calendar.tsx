import { useI18n } from '../i18n';
import { useMemo, useState, useEffect, useRef } from 'react';
import { toast } from 'sonner';
import { Check, Settings, CalendarPlus, Search, UserRound, Users, X } from 'lucide-react';
import type { Session, Student, Class, Enrollment, CalendarEvent } from '../types';
import { usePreferences } from '../hooks/usePreferences';
import { assignColor, normalizeColor } from '../utils/colors';
import { sessionsOverlap } from '../utils/calendar';
import { DayView } from './DayView';
import { WeekView } from './WeekView';
import { MonthView } from './MonthView';
import { SessionModal } from './SessionModal';
import { EventModal } from './EventModal';
import { TimePicker } from './TimePicker';
import { useSessions } from '../hooks/useSessions';
import { useEvents } from '../hooks/useEvents';
import { getCnHolidaysForPeriod } from '../utils/cnHolidays';
import {
  addDaysInTz,
  addMonthsInTz,
  formatLongDateInTz,
  formatMonthYearInTz,
  formatWeekRangeInTz,
  getDisplayTimezone,
  startOfWeekInTz,
} from '../utils/timezone';
import { Button } from './Button';
import { UpcomingHolidays } from './UpcomingHolidays';

type CalendarView = 'day' | 'week' | 'month';

interface CalendarProps {
  students: Student[];
  classes: Class[];
  enrollments?: Enrollment[];
  updateStudent?: (id: string, updates: Partial<Student>) => Promise<unknown>;
  /** @deprecated Student-first model: no longer used. Safe to remove from callers. */
  onResolveClassForStudent?: (studentId: string) => Promise<string>;
}

export function Calendar({ students, classes, enrollments = [], updateStudent }: CalendarProps) {
  const { t } = useI18n();
  const displayTimezone = getDisplayTimezone();
  const { preferences, loading: prefsLoading, setPreferences } = usePreferences();
  const { sessions, loading, error, fetchSessions, addSession, updateSession, deleteSession } = useSessions();
  const { events, fetchEvents, addEvent, updateEvent, deleteEvent } = useEvents();

  const [view, setView] = useState<CalendarView>('week');
  const didInitView = useRef(false);
  useEffect(() => {
    if (!prefsLoading && !didInitView.current) {
      didInitView.current = true;
      setView(preferences.defaultCalendarView ?? 'week');
    }
  }, [prefsLoading, preferences.defaultCalendarView]);
  const [isDefaultViewMenuOpen, setIsDefaultViewMenuOpen] = useState(false);
  const defaultViewMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isDefaultViewMenuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (defaultViewMenuRef.current && !defaultViewMenuRef.current.contains(e.target as Node)) {
        setIsDefaultViewMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsDefaultViewMenuOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isDefaultViewMenuOpen]);
  const [currentDate, setCurrentDate] = useState(() => new Date());
  const [selectedStudentIds, setSelectedStudentIds] = useState<Set<string>>(() => new Set(students.map((s) => s.id)));
  const [selectedClassIds, setSelectedClassIds] = useState<Set<string>>(() => new Set(classes.map((c) => c.id)));
  const [hasInitializedFilter, setHasInitializedFilter] = useState(false);
  const [filterTab, setFilterTab] = useState<'students' | 'classes' | 'all'>('all');
  const [chipQuery, setChipQuery] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isEventModalOpen, setIsEventModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<CalendarEvent | null>(null);

  useEffect(() => {
    if (!hasInitializedFilter && students.length > 0) {
      setSelectedStudentIds(new Set(students.map((s) => s.id)));
      setSelectedClassIds(new Set(classes.map((c) => c.id)));
      setHasInitializedFilter(true);
    }
  }, [students, classes, hasInitializedFilter]);
  const [editingSession, setEditingSession] = useState<Session | undefined>();
  const [createInitialDate, setCreateInitialDate] = useState('');
  const [createInitialTime, setCreateInitialTime] = useState('08:00');
  const [createInitialTimezone, setCreateInitialTimezone] = useState<string>(() => getDisplayTimezone());

  // Build a map of classId -> studentIds for filtering
  const classToStudents = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const en of enrollments) {
      const arr = map.get(en.classId) || [];
      arr.push(en.studentId);
      map.set(en.classId, arr);
    }
    return map;
  }, [enrollments]);

  // Filter sessions: show if the student's chip is on, OR the class's chip is on,
  // OR any student enrolled in the session's class has their chip on.
  const filteredSessions = useMemo(() => {
    return sessions.filter((session) => {
      // Direct student session: show if that student is selected
      if (session.studentId) {
        return selectedStudentIds.has(session.studentId);
      }
      // Group class session: show if the class itself is selected
      if (session.classId) {
        if (selectedClassIds.has(session.classId)) return true;
        // Or if any enrolled student is selected
        const classStudentIds = classToStudents.get(session.classId) || [];
        return classStudentIds.some((sid) => selectedStudentIds.has(sid));
      }
      // Guest lessons have no student/class chip; always show them.
      if (session.guestName) return true;
      return false;
    });
  }, [sessions, classToStudents, selectedStudentIds, selectedClassIds]);

  // Students shown as filter chips: those with at least one 1-on-1 session
  // (studentId set, classId null), or whose isGroupOnly flag is false/undefined.
  // Group-only students are represented by the class chips instead.
  const filterableStudents = useMemo(() => {
    return students.filter((student) => {
      if (student.isGroupOnly !== true) return true;
      return sessions.some((s) => s.studentId === student.id && !s.classId);
    });
  }, [students, sessions]);

  // Compute the display color for each student filter chip.
  const studentChipColors = useMemo(() => {
    const assigned = new Map<string, string>();
    const existing: string[] = [];
    for (const student of students) {
      const color = normalizeColor(student.color);
      if (color) {
        assigned.set(student.id, color);
        existing.push(color);
      }
    }
    for (const student of students) {
      if (assigned.has(student.id)) continue;
      const color = assignColor(existing);
      assigned.set(student.id, color);
      existing.push(color);
    }
    return assigned;
  }, [students]);

  // Fetch sessions and events for a broad window around the current view
  const { windowStart, windowEnd } = useMemo(() => {
    const start = new Date(currentDate);
    start.setDate(start.getDate() - 35);
    const end = new Date(currentDate);
    end.setDate(end.getDate() + 35);
    return {
      windowStart: start.toISOString().split('T')[0],
      windowEnd: end.toISOString().split('T')[0],
    };
  }, [currentDate]);

  useEffect(() => {
    fetchSessions({ startDate: windowStart, endDate: windowEnd });
    fetchEvents({ startDate: windowStart, endDate: windowEnd });
  }, [windowStart, windowEnd, fetchSessions, fetchEvents]);

  const showCnHolidays = preferences.showCnHolidays ?? true;
  const systemHolidays = useMemo(
    () => getCnHolidaysForPeriod(windowStart, windowEnd),
    [windowStart, windowEnd]
  );
  // User events come first: getEventTint uses the first event of a day.
  const mergedEvents = useMemo(
    () => (showCnHolidays ? [...events, ...systemHolidays] : events),
    [events, systemHolidays, showCnHolidays]
  );

  const toggleStudent = (id: string) => {
    setSelectedStudentIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleClass = (id: string) => {
    setSelectedClassIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAll = () => {
    setSelectedStudentIds(new Set(students.map((s) => s.id)));
    setSelectedClassIds(new Set(classes.map((c) => c.id)));
  };
  const clearAll = () => {
    setSelectedStudentIds(new Set());
    setSelectedClassIds(new Set());
  };

  const goToToday = () => setCurrentDate(new Date());

  const movePrevious = () => {
    if (view === 'day') setCurrentDate(addDaysInTz(currentDate, -1, displayTimezone));
    else if (view === 'week') setCurrentDate(addDaysInTz(currentDate, -7, displayTimezone));
    else setCurrentDate(addMonthsInTz(currentDate, -1, displayTimezone));
  };

  const moveNext = () => {
    if (view === 'day') setCurrentDate(addDaysInTz(currentDate, 1, displayTimezone));
    else if (view === 'week') setCurrentDate(addDaysInTz(currentDate, 7, displayTimezone));
    else setCurrentDate(addMonthsInTz(currentDate, 1, displayTimezone));
  };

  const openCreateModal = (dateKey: string, time: string, timezone?: string) => {
    setEditingSession(undefined);
    setCreateInitialDate(dateKey);
    setCreateInitialTime(time);
    setCreateInitialTimezone(timezone ?? displayTimezone);
    setIsModalOpen(true);
  };

  const openEditModal = (session: Session) => {
    setEditingSession(session);
    setCreateInitialDate('');
    setCreateInitialTime('');
    setCreateInitialTimezone(displayTimezone);
    setIsModalOpen(true);
  };

  const closeModal = () => {
    setIsModalOpen(false);
    setEditingSession(undefined);
  };

  // Guided "Move session" flow: pick-a-day mode over the month view.
  const [moveTarget, setMoveTarget] = useState<Session | null>(null);
  const [moveDay, setMoveDay] = useState<string | null>(null);
  const [moveTime, setMoveTime] = useState('08:00');

  const getMoveTargetName = (session: Session) =>
    session.guestName
      ? `Guest: ${session.guestName}`
      : session.classId
        ? (classes.find((c) => c.id === session.classId)?.name ?? t('common.class'))
        : (students.find((s) => s.id === session.studentId)?.name ?? t('common.student'));

  const cancelMovePick = () => {
    setMoveTarget(null);
    setMoveDay(null);
  };

  const handleMoveRequest = (session: Session) => {
    closeModal();
    setMoveTarget(session);
    setMoveDay(null);
    setMoveTime(session.plannedTime.slice(0, 5));
    setCurrentDate(new Date(`${session.plannedDate}T12:00:00`));
    setView('month');
  };

  const handlePickMoveDay = (dateKey: string) => {
    setMoveDay(dateKey);
    if (moveTarget) setMoveTime(moveTarget.plannedTime.slice(0, 5));
  };

  const handleConfirmMove = async () => {
    if (!moveTarget || !moveDay) return;
    try {
      // Same row, date/time only: billing, prepaid and history stay attached.
      // First move captures the original slot; later moves never overwrite it.
      await updateSession(moveTarget.id, {
        plannedDate: moveDay,
        plannedTime: moveTime,
        originalPlannedDate: moveTarget.originalPlannedDate ?? moveTarget.plannedDate,
        originalPlannedTime: moveTarget.originalPlannedTime ?? moveTarget.plannedTime,
      });
      toast.success(t('calendar.sessionMoved'));
      cancelMovePick();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('calendar.failedMoveSession'));
    }
  };

  const moveConflict = useMemo(() => {
    if (!moveTarget || !moveDay) return false;
    const candidate = { ...moveTarget, plannedDate: moveDay, plannedTime: moveTime };
    return sessions.some((s) => s.id !== moveTarget.id && sessionsOverlap(s, candidate));
  }, [sessions, moveTarget, moveDay, moveTime]);

  const handleSaveSession = async (
    session: Omit<Session, 'id' | 'userId' | 'createdAt'> | Array<Omit<Session, 'id' | 'userId' | 'createdAt'>>
  ): Promise<Session[]> => {
    // Non-draft modal only ever saves one session; array is defensive.
    const items = Array.isArray(session) ? session : [session];
    const created: Session[] = [];
    for (const item of items) {
      created.push(await addSession(item));
    }
    toast.success(items.length > 1 ? `${items.length} sessions saved` : t('calendar.sessionSaved'));
    return created;
  };

  const handleUpdateSession = async (id: string, updates: Partial<Session>) => {
    try {
      await updateSession(id, updates);
      toast.success(t('calendar.sessionUpdated'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('calendar.failedUpdateSession'));
    }
  };

  const handleDeleteSession = async (id: string) => {
    if (!confirm(t('calendar.deleteSessionConfirm'))) return;
    try {
      await deleteSession(id);
      toast.success(t('calendar.sessionDeleted'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('calendar.failedDeleteSession'));
    }
  };

  const openCreateEventModal = () => {
    setEditingEvent(null);
    setIsEventModalOpen(true);
  };

  const openEditEventModal = (event: CalendarEvent) => {
    setEditingEvent(event);
    setIsEventModalOpen(true);
  };

  const closeEventModal = () => {
    setIsEventModalOpen(false);
    setEditingEvent(null);
  };

  const handleSaveEvent = async (event: Omit<CalendarEvent, 'id' | 'userId' | 'createdAt'>) => {
    try {
      await addEvent(event);
      toast.success(t('calendar.eventSaved'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('calendar.failedSaveEvent'));
    }
  };

  const handleUpdateEvent = async (id: string, updates: Partial<CalendarEvent>) => {
    try {
      await updateEvent(id, updates);
      toast.success(t('calendar.eventUpdated'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('calendar.failedUpdateEvent'));
    }
  };

  const handleDeleteEvent = async (id: string) => {
    try {
      await deleteEvent(id);
      toast.success(t('calendar.eventDeleted'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('calendar.failedDeleteEvent'));
    }
  };

  const weekStart = useMemo(
    () => startOfWeekInTz(currentDate, displayTimezone),
    [currentDate, displayTimezone]
  );

  const title = useMemo(() => {
    if (view === 'week') {
      return formatWeekRangeInTz(weekStart, displayTimezone);
    }
    if (view === 'month') {
      return formatMonthYearInTz(currentDate, displayTimezone);
    }
    return formatLongDateInTz(currentDate, displayTimezone);
  }, [view, currentDate, weekStart, displayTimezone]);

  if (loading || prefsLoading) return <div className="p-8 text-center text-slate-500 dark:text-gray-500">Loading...</div>;
  if (error) return <div className="p-8 text-center text-red-600">Error: {error}</div>;

  const groupClasses = classes.filter((c) => c.type === 'group');
  const chipQueryLower = chipQuery.trim().toLowerCase();
  const visibleFilterStudents = filterableStudents.filter((s) => !chipQueryLower || s.name.toLowerCase().includes(chipQueryLower));
  const visibleGroupClasses = groupClasses.filter((c) => !chipQueryLower || c.name.toLowerCase().includes(chipQueryLower));

  return (
    <div className="space-y-4 overflow-x-hidden">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex items-center gap-2 flex-wrap">
          <Button variant="secondary" onClick={movePrevious}>← Prev</Button>
          <Button variant="secondary" onClick={goToToday}>{t('common.today')}</Button>
          <Button variant="secondary" onClick={moveNext}>Next →</Button>
        </div>
        <h2 className="text-lg font-semibold text-slate-800 dark:text-gray-100 order-first lg:order-none">{title}</h2>
        <div className="flex items-center gap-2 flex-wrap">
          <Button variant="secondary" onClick={openCreateEventModal} className="flex items-center gap-1.5">
            <CalendarPlus className="w-4 h-4" />
            Add Event
          </Button>
          <div className="flex bg-slate-100 dark:bg-gray-800 p-1 rounded-lg">
            {(['day', 'week', 'month'] as CalendarView[]).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => {
                  setView(v);
                  // Switching tabs cancels pick-a-day mode.
                  cancelMovePick();
                }}
                className={`px-3 py-1.5 rounded-md text-sm font-medium capitalize transition-colors ${view === v ? 'bg-white dark:bg-gray-700 text-[var(--accent)] shadow-sm' : 'text-slate-600 dark:text-gray-300 hover:text-slate-900 dark:hover:text-gray-100'}`}
              >{v}</button>
            ))}
          </div>
          <div className="relative" ref={defaultViewMenuRef}>
            <button
              type="button"
              onClick={() => setIsDefaultViewMenuOpen((open) => !open)}
              className={`p-2 rounded-lg border text-slate-600 dark:text-gray-300 hover:text-slate-900 dark:hover:text-gray-100 hover:bg-slate-50 dark:hover:bg-gray-800 transition-colors ${isDefaultViewMenuOpen ? 'border-indigo-300 dark:border-indigo-700 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-300' : 'border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-800'}`}
              aria-label={t('calendar.defaultView')}
              aria-expanded={isDefaultViewMenuOpen}
              title={t('calendar.setDefaultView')}
            >
              <Settings className="w-4 h-4" />
            </button>
            {isDefaultViewMenuOpen && (
              <div className="absolute right-0 mt-1 w-44 bg-white dark:bg-gray-800 border border-slate-200 dark:border-gray-700 rounded-lg shadow-lg z-50 p-1">
                <div className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400 dark:text-gray-500">
                  Default view
                </div>
                {(['day', 'week', 'month'] as CalendarView[]).map((v) => {
                  const isDefault = (preferences.defaultCalendarView ?? 'week') === v;
                  return (
                    <button
                      key={v}
                      type="button"
                      onClick={() => {
                        setPreferences({ defaultCalendarView: v });
                        setIsDefaultViewMenuOpen(false);
                      }}
                      className="w-full flex items-center justify-between px-2 py-1.5 rounded-md text-sm capitalize hover:bg-slate-50 dark:hover:bg-gray-700"
                      aria-pressed={isDefault}
                    >
                      <span className={isDefault ? 'font-medium text-[var(--accent)]' : 'text-slate-600 dark:text-gray-400'}>{v}</span>
                      {isDefault && <Check className="w-4 h-4 text-[var(--accent)]" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Guided move: slim pick-a-day banner */}
      {moveTarget && (
        <div className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-indigo-600 text-white text-sm font-medium shadow-sm">
          <span className="truncate">{t('calendar.movingSession', { name: getMoveTargetName(moveTarget) })}</span>
          <button
            type="button"
            onClick={cancelMovePick}
            aria-label={t('calendar.cancelMove')}
            className="shrink-0 p-0.5 rounded hover:bg-indigo-500 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <div className="bg-white dark:bg-gray-800 rounded-xl border border-slate-200 dark:border-gray-700 p-4">
        <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
          <div className="flex bg-slate-100 dark:bg-gray-800 p-0.5 rounded-lg">
            {(['students', 'classes', 'all'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilterTab(tab)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium capitalize transition-colors ${filterTab === tab ? 'bg-white dark:bg-gray-700 text-indigo-600 dark:text-indigo-300 shadow-sm' : 'text-slate-600 dark:text-gray-300 hover:text-slate-900 dark:hover:text-gray-100'}`}
                aria-pressed={filterTab === tab}
              >
                {tab === 'all' ? t('common.all') : tab}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2 top-1/2 -translate-y-1/2 text-slate-400 dark:text-gray-500 pointer-events-none" />
              <input
                type="text"
                value={chipQuery}
                onChange={(e) => setChipQuery(e.target.value)}
                placeholder="Search..."
                className="pl-7 pr-2 py-1 w-36 rounded-lg border border-slate-300 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                aria-label={t('calendar.filterChips')}
              />
            </div>
            <button type="button" onClick={selectAll} className="text-xs font-medium text-indigo-600 hover:text-indigo-700 dark:hover:text-indigo-300 px-2 py-1 rounded hover:bg-indigo-50 dark:hover:bg-indigo-950/50">{t('common.selectAll')}</button>
            <button type="button" onClick={clearAll} className="text-xs font-medium text-slate-600 dark:text-gray-300 hover:text-slate-900 dark:hover:text-gray-100 px-2 py-1 rounded hover:bg-slate-100 dark:hover:bg-gray-700">{t('common.hideAll')}</button>
          </div>
        </div>
        <div className="flex gap-1.5 overflow-x-auto scrollbar-hide pb-1">
          {(filterTab !== 'classes' ? visibleFilterStudents : []).map((student) => (
            <button key={student.id} type="button" onClick={() => toggleStudent(student.id)} className={`flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium border whitespace-nowrap shrink-0 transition-colors ${selectedStudentIds.has(student.id) ? 'bg-slate-100 dark:bg-gray-700 border-slate-300 dark:border-gray-600 text-slate-800 dark:text-gray-100' : 'bg-white dark:bg-gray-800 border-slate-200 dark:border-gray-700 text-slate-400 dark:text-gray-500 hover:bg-slate-50 dark:hover:bg-gray-700'}`}>
              <span
                className="w-2 h-2 rounded-full"
                style={{ backgroundColor: studentChipColors.get(student.id) }}
              />
              <UserRound className="h-3 w-3 shrink-0 text-slate-400 dark:text-gray-500" />
              <span className={selectedStudentIds.has(student.id) ? '' : 'line-through'}>{student.name}</span>
            </button>
          ))}
          {(filterTab !== 'students' ? visibleGroupClasses : []).map((cls) => (
            <button key={cls.id} type="button" onClick={() => toggleClass(cls.id)} className={`flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium border whitespace-nowrap shrink-0 transition-colors ${selectedClassIds.has(cls.id) ? 'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300' : 'bg-white dark:bg-gray-800 border-slate-200 dark:border-gray-700 text-slate-400 dark:text-gray-500 hover:bg-slate-50 dark:hover:bg-gray-700'}`}>
              <span
                className="w-2 h-2 rounded-full"
                style={{ backgroundColor: cls.color || '#6366f1' }}
              />
              <Users className="h-3 w-3 shrink-0 text-slate-400 dark:text-gray-500" />
              <span className={selectedClassIds.has(cls.id) ? '' : 'line-through'}>{cls.name}</span>
            </button>
          ))}
          {filterTab === 'students' && visibleFilterStudents.length === 0 && (
            <span className="text-xs text-slate-400 dark:text-gray-500 py-1">{t('calendar.noStudentsMatch')}</span>
          )}
          {filterTab === 'classes' && visibleGroupClasses.length === 0 && (
            <span className="text-xs text-slate-400 dark:text-gray-500 py-1">{t('calendar.noClassesMatch')}</span>
          )}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-gray-400">
          <span className="inline-flex items-center gap-1">
            <UserRound className="h-3 w-3" /> {t('calendar.oneOnOne')}
          </span>
          <span className="inline-flex items-center gap-1">
            <Users className="h-3 w-3" /> {t('common.groupClass')}
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-full border border-dashed border-cyan-500" />
            {t('calendar.groupSessionLegend')}
          </span>
          {showCnHolidays && (
            <>
              <span className="inline-flex items-center gap-1">
                <span
                  className="h-2.5 w-2.5 rounded-sm border border-slate-400 dark:border-gray-500"
                  style={{ background: 'repeating-linear-gradient(45deg, rgba(107,114,128,0.35) 0px, rgba(107,114,128,0.35) 3px, transparent 3px, transparent 6px)' }}
                />
                Public holiday
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-sm bg-amber-400/60" />
                Make-up workday
              </span>
            </>
          )}
        </div>
      </div>

      {showCnHolidays && (
        <UpcomingHolidays
          events={systemHolidays}
          timezone={displayTimezone}
          onSelect={(dateKey) => setCurrentDate(new Date(`${dateKey}T12:00:00`))}
        />
      )}

      {view === 'day' && (
        <DayView
          day={currentDate}
          timezone={displayTimezone}
          students={students}
          classes={classes}
          enrollments={enrollments}
          sessions={filteredSessions}
          events={mergedEvents}
          preferences={preferences}
          onSlotClick={openCreateModal}
          onSessionClick={openEditModal}
          onDeleteSession={handleDeleteSession}
        />
      )}
      {view === 'week' && (
        <WeekView
          weekStart={weekStart}
          timezone={displayTimezone}
          students={students}
          classes={classes}
          enrollments={enrollments}
          sessions={filteredSessions}
          events={mergedEvents}
          preferences={preferences}
          onSlotClick={openCreateModal}
          onSessionClick={openEditModal}
        />
      )}
      {view === 'month' && (
        <MonthView
          monthStart={currentDate}
          timezone={displayTimezone}
          students={students}
          classes={classes}
          enrollments={enrollments}
          sessions={filteredSessions}
          events={mergedEvents}
          onEditEvent={openEditEventModal}
          onMonthChange={(offset) => {
            setCurrentDate(addMonthsInTz(currentDate, offset, displayTimezone));
          }}
          onSessionClick={openEditModal}
          onAddSession={(dateKey) => openCreateModal(dateKey, preferences.calendarStartTime.slice(0, 5), displayTimezone)}
          onDeleteSession={handleDeleteSession}
          pickMode={!!moveTarget}
          onPickDay={handlePickMoveDay}
        />
      )}

      {/* Guided move: compact confirm sheet for the tapped day */}
      {moveTarget && moveDay && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50"
          onClick={() => setMoveDay(null)}
        >
          <div
            className="bg-white dark:bg-gray-800 w-full max-w-md sm:rounded-xl rounded-t-xl shadow-lg p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-800 dark:text-gray-100">{t('calendar.moveSession')}</h3>
              <button
                type="button"
                onClick={() => setMoveDay(null)}
                aria-label={t('common.close')}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-gray-200 text-xl leading-none"
              >
                ×
              </button>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 dark:text-gray-400 mb-1">{t('common.student')}</label>
              <div className="rounded-lg border border-slate-200 dark:border-gray-700 bg-slate-50 dark:bg-gray-900/50 px-3 py-2 text-sm text-slate-800 dark:text-gray-100">
                {getMoveTargetName(moveTarget)}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-500 dark:text-gray-400 mb-1">{t('calendar.newDate')}</label>
                <div className="rounded-lg border border-slate-200 dark:border-gray-700 bg-slate-50 dark:bg-gray-900/50 px-3 py-2 text-sm text-slate-800 dark:text-gray-100">
                  {moveDay}
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-500 dark:text-gray-400 mb-1">{t('common.time')}</label>
                <TimePicker value={moveTime} onChange={setMoveTime} aria-label={t('calendar.newTime')} />
              </div>
            </div>
            {moveConflict && (
              <p className="text-xs text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-900/30 border border-amber-200 dark:border-amber-800 rounded-lg px-3 py-2">
                {t('calendar.moveConflict')}
              </p>
            )}
            <div className="flex gap-2 pt-1">
              <Button type="button" variant="secondary" className="flex-1" onClick={() => setMoveDay(null)}>
                {t('common.cancel')}
              </Button>
              <Button type="button" variant="primary" className="flex-1" onClick={handleConfirmMove}>
                {t('calendar.confirmMove')}
              </Button>
            </div>
          </div>
        </div>
      )}

      <SessionModal
        isOpen={isModalOpen}
        onClose={closeModal}
        session={editingSession}
        initialDate={createInitialDate}
        initialTime={createInitialTime}
        initialTimezone={createInitialTimezone}
        students={students}
        classes={classes}
        sessions={sessions}
        events={mergedEvents}
        enrollments={enrollments}
        updateStudent={updateStudent}
        onSave={handleSaveSession}
        onUpdate={handleUpdateSession}
        onDelete={handleDeleteSession}
        onMoveRequest={handleMoveRequest}
      />

      <EventModal
        isOpen={isEventModalOpen}
        onClose={closeEventModal}
        onSave={handleSaveEvent}
        onUpdate={handleUpdateEvent}
        onDelete={handleDeleteEvent}
        editingEvent={editingEvent}
      />
    </div>
  );
}
import { useI18n } from '../i18n';
// src/components/HomeView.tsx
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Clock, AlertTriangle, ClipboardCheck, Sun, X, Calendar as CalendarIcon, ChevronLeft, ChevronRight, ChevronDown, Check, ArrowRightLeft, RefreshCw, Search } from 'lucide-react';
import { toast } from 'sonner';
import { usePreferences } from '../hooks/usePreferences';
import { computeSessionCharge, formatMoney, getBillingDate, resolveSessionCharge } from '../utils/billing';
import { useProposals } from '../hooks/useProposals';
import { useReminders } from '../hooks/useReminders';
import { useCurricula } from '../hooks/useCurricula';
import { useProgress } from '../hooks/useProgress';
import { useCatchUpMaterials } from '../hooks/useCatchUpMaterials';
import { SessionModal } from './SessionModal';
import { ProgressLogModal } from './ProgressLogModal';
import { StudentPicker } from './StudentPicker';
import type { PickerOption, PickerSection } from './StudentPicker';
import type { ProgressLogPayload } from './ProgressLogModal';
import type { Reminder, Student, StudentCurriculum, ClassCurriculum, Class, Enrollment, Session } from '../types';
import { SessionSymbol } from '../utils/sessionSymbols';
import { getNowInDisplayTz } from '../utils/timezone';
import { dismissCompletionReminder, isPreClassReminderStale } from '../utils/reminders';
import {
  applyPrepaidSessionDeduction,
  restorePrepaidSessionDeduction,
  getPrepaidClassesRemaining,
} from '../utils/prepaid';
import { Button } from './Button';

interface HomeViewProps {
  students: Student[];
  classes: Class[];
  enrollments: Enrollment[];
  sessions: Session[];
  sessionsLoading: boolean;
  updateStudent: (id: string, updates: Partial<Student>) => Promise<unknown>;
  updateClass: (id: string, updates: Partial<Class>) => Promise<unknown>;
  updateSession: (id: string, updates: Partial<Session>) => Promise<unknown>;
  deleteSession: (id: string) => Promise<unknown>;
  fetchSessions: (opts?: { startDate?: string; endDate?: string }) => Promise<unknown>;
}

function formatLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function todayStr(): string {
  return formatLocalDateKey(getNowInDisplayTz());
}

function formatToday(dateStr: string, formatDate: ReturnType<typeof useI18n>['formatDate']): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return formatDate(date, {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

function dateKey(date: Date): string {
  if (!(date instanceof Date) || isNaN(date.getTime())) {
    return formatLocalDateKey(getNowInDisplayTz());
  }
  return formatLocalDateKey(date);
}

function shiftDateKey(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, m - 1, d + days);
  return formatLocalDateKey(dt);
}

function getWeekStart(date: Date): Date {
  const d = new Date(date);
  if (isNaN(d.getTime())) {
    return getWeekStart(new Date());
  }
  d.setHours(0, 0, 0, 0);
  const day = d.getDay();
  d.setDate(d.getDate() - (day === 0 ? 6 : day - 1));
  return d;
}

function getWeekDays(weekStart: Date): Date[] {
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(weekStart);
    d.setDate(d.getDate() + i);
    return d;
  });
}

const DISMISSED_POSTCLASS_KEY = 'classkeep-dismissed-postclass';
const POSTCLASS_GRACE_MINUTES = 15;

function readDismissedPostClassIds(): Set<string> {
  try {
    const raw = localStorage.getItem(DISMISSED_POSTCLASS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    const ids = new Set(Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string') : []);
    return ids;
  } catch {
    return new Set();
  }
}

function writeDismissedPostClassIds(ids: Set<string>): void {
  try {
    localStorage.setItem(DISMISSED_POSTCLASS_KEY, JSON.stringify(Array.from(ids)));
  } catch {
    // Storage unavailable; dismissal just won't persist.
  }
}

/** End-of-session as a wall-clock Date on the display timezone's calendar. */
function getSessionEndWallClock(session: Session): Date {
  const [y, m, d] = session.plannedDate.split('-').map(Number);
  const [hh, mm] = session.plannedTime.slice(0, 5).split(':').map(Number);
  return new Date(y, m - 1, d, hh, mm + session.durationMinutes);
}

function getSessionDisplayName(
  classes: Class[],
  students: Student[],
  session: Session,
  t: ReturnType<typeof useI18n>['t']
): string {
  if (!session) return t('common.untitled');
  if (session.classId) {
    return classes?.find((c) => c.id === session.classId)?.name ?? t('common.class');
  }
  if (session.studentId) {
    return students?.find((s) => s.id === session.studentId)?.name ?? t('common.student');
  }
  return t('common.untitled');
}

/**
 * Banner text for a reminder. Student-level low_balance reminders are rendered
 * from the live student row (reference_id = student id) so the balance shown
 * is current; everything else uses the stored title.
 */
function getReminderBannerText(reminder: Reminder, students: Student[], currency: string): string {
  if (reminder.type === 'low_balance' && reminder.reference_id) {
    const student = students.find((s) => s.id === reminder.reference_id);
    if (student) {
      return `${student.name}'s prepaid balance is low — ${formatMoney(student.prepaidBalance ?? 0, currency)} remaining`;
    }
  }
  return reminder.title;
}

function getStudentNames(
  session: Session,
  enrollments: Enrollment[],
  students: Student[],
  t: ReturnType<typeof useI18n>['t']
): string {
  if (!session) return t('home.noStudents');
  if (session.studentId) {
    return students?.find((s) => s.id === session.studentId)?.name ?? t('session.noStudents');
  }
  if (session.classId) {
    return (enrollments ?? [])
      .filter((e) => e.classId === session.classId && e.status === 'active' && !e.leftAt)
      .map((e) => students?.find((s) => s.id === e.studentId)?.name)
      .filter(Boolean)
      .join(', ') || t('home.noStudents');
  }
  return t('home.noStudents');
}

interface ProgressPreview {
  title: string;
  color?: string;
  currentPosition?: string;
  nextUp?: string;
  nextBookTitle?: string;
}

/**
 * Curriculum line on a session card: the book title is demoted (small, muted,
 * color dot) and the next-up segment leads, since that's the actionable part
 * and the last thing that should get clipped. Tapping expands the row inline
 * to show the full untruncated text.
 */
function CurriculumProgressRow({ preview }: { preview: ProgressPreview }) {
  const [expanded, setExpanded] = useState(false);
  const { title, color, currentPosition, nextUp, nextBookTitle } = preview;
  const fullText = `${title}\n${nextUp ? `Next: ${nextUp}` : ''}${
    nextUp && currentPosition ? ' · ' : ''
  }${currentPosition ? `covered ${currentPosition}` : ''}${
    nextBookTitle ? `\nNext book: ${nextBookTitle}` : ''
  }`.trim();

  return (
    <button
      type="button"
      onClick={() => setExpanded((v) => !v)}
      title={expanded ? undefined : fullText}
      className="mt-2 flex w-full items-start gap-1.5 rounded-md px-1 py-1 text-left hover:bg-slate-100 dark:hover:bg-gray-700/50"
    >
      <span
        className="mt-[3px] h-2 w-2 shrink-0 rounded-full"
        style={{ backgroundColor: color || '#6366f1' }}
      />
      <span className="min-w-0">
        <span className="block text-[10px] leading-tight text-slate-400 dark:text-gray-500 truncate">
          {title}
        </span>
        <span
          className={`block text-[11px] leading-snug text-indigo-600 dark:text-indigo-400 ${
            expanded ? '' : 'line-clamp-2'
          }`}
        >
          {nextUp && <span className="font-medium">Next: {nextUp}</span>}
          {nextUp && currentPosition && (
            <span className="text-slate-400 dark:text-gray-500"> · </span>
          )}
          {currentPosition && (
            <span className="text-slate-500 dark:text-gray-400">covered {currentPosition}</span>
          )}
          {nextBookTitle && (
            <span className="mt-0.5 block text-[10px] leading-tight text-slate-400 dark:text-gray-500 truncate">
              Next book: {nextBookTitle}
            </span>
          )}
        </span>
      </span>
    </button>
  );
}

function PrepaidChip({
  student,
  enrollments,
  currency,
}: {
  student: Student;
  enrollments: Enrollment[];
  currency: string;
}) {
  if (student.prepaidBalance == null) return null;

  const remaining = getPrepaidClassesRemaining(student, enrollments);
  const balance = formatMoney(student.prepaidBalance, currency);
  const low = remaining != null && remaining <= 2;
  const label = remaining == null ? `Prepaid ${balance}` : `${remaining} left · ${balance}`;

  return (
    <span
      title={`Prepaid balance: ${balance}${remaining == null ? '' : ` · about ${remaining} classes left`}`}
      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-medium whitespace-nowrap ${
        low
          ? 'bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300'
          : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
      }`}
    >
      {low && <AlertTriangle className="w-3 h-3" />}
      {label}
    </span>
  );
}

export function HomeView({
  students,
  classes,
  enrollments,
  sessions,
  sessionsLoading,
  updateStudent,
  updateClass,
  updateSession,
  deleteSession,
  fetchSessions,
}: HomeViewProps) {
  const { t, formatDate } = useI18n();
  const navigate = useNavigate();
  const { preferences } = usePreferences();
  const currency = preferences.currency || '¥';
  const { proposals, loading: proposalsLoading } = useProposals();
  const { reminders, dismissReminder } = useReminders();
  const { curricula } = useCurricula();
  const {
    classCurricula,
    studentCurricula,
    lessonLogs,
    insertLessonLog,
    updateLessonLog,
    advanceCurriculumPosition,
    addStudentCurriculum,
    updateStudentCurriculum,
    fetchAllProgress,
    fetchLessonLogs,
  } = useProgress();
  const { createForProgressPayloads, markCaughtUp } = useCatchUpMaterials();

  const [editingSession, setEditingSession] = useState<Session | undefined>();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [progressSession, setProgressSession] = useState<Session | undefined>();
  const [isProgressModalOpen, setIsProgressModalOpen] = useState(false);
  const [isEditingProgress, setIsEditingProgress] = useState(false);
  const progressExistingLogs = useMemo(
    () =>
      progressSession
        ? lessonLogs.filter((log) => log.sessionId === progressSession.id)
        : [],
    [lessonLogs, progressSession]
  );
  const [showAllReminders, setShowAllReminders] = useState(false);
  const [dismissedPostClassIds, setDismissedPostClassIds] = useState<Set<string>>(() =>
    readDismissedPostClassIds()
  );
  const [statusUpdating, setStatusUpdating] = useState<Set<string>>(() => new Set());

  const today = todayStr();
  const [currentWeekStart, setCurrentWeekStart] = useState(() => getWeekStart(getNowInDisplayTz()));
  const [selectedDayKey, setSelectedDayKey] = useState<string>(today);
  const [focusTarget, setFocusTarget] = useState('');
  const [focusPickerOpen, setFocusPickerOpen] = useState(false);

  const activeEnrollments = useMemo(
    () => enrollments.filter((enrollment) => enrollment.status === 'active' && !enrollment.leftAt),
    [enrollments]
  );

  const direct1On1StudentIds = useMemo(
    () =>
      new Set(
        sessions
          .filter((session) => session.studentId && !session.classId)
          .map((session) => session.studentId as string)
      ),
    [sessions]
  );

  const classToStudents = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const enrollment of activeEnrollments) {
      const arr = map.get(enrollment.classId) || [];
      arr.push(enrollment.studentId);
      map.set(enrollment.classId, arr);
    }
    return map;
  }, [activeEnrollments]);

  const focusSections = useMemo<PickerSection[]>(() => {
    const byFamily = new Map<string, Student[]>();
    for (const student of students) {
      if (student.isGroupOnly && !direct1On1StudentIds.has(student.id)) continue;
      const family = student.familyGroup?.trim();
      const key = family || t('common.ungrouped');
      const list = byFamily.get(key) ?? [];
      list.push(student);
      byFamily.set(key, list);
    }

    const familyKeys = Array.from(byFamily.keys()).sort((a, b) => {
      if (a === t('common.ungrouped')) return 1;
      if (b === t('common.ungrouped')) return -1;
      return a.localeCompare(b);
    });

    const sections: PickerSection[] = familyKeys.map((key, index) => ({
      key: `family:${key}`,
      title: key === t('common.ungrouped') ? t('home.ungroupedStudents') : key,
      description:
        key === t('common.ungrouped')
          ? t('home.ungroupedHint')
          : undefined,
      defaultOpen: index === 0,
      options: (byFamily.get(key) ?? [])
        .sort((a, b) => a.name.localeCompare(b.name))
        .map<PickerOption>((student) => ({
          id: `student:${student.id}`,
          name: student.name,
          color: student.color,
          secondary: [student.familyGroup?.trim() ? t('home.familyLabel', { name: student.familyGroup.trim() }) : '', student.defaultRate > 0 ? `${student.defaultRate}/hr` : '']
            .filter(Boolean)
            .join(' · '),
          tag: student.isGroupOnly ? t('home.oneOnOneHistory') : undefined,
        })),
    }));

    const groupClasses = classes
      .filter((classItem) => classItem.type === 'group')
      .sort((a, b) => a.name.localeCompare(b.name));
    if (groupClasses.length > 0) {
      sections.push({
        key: 'group-classes',
        title: t('home.groupClasses'),
        description: t('home.groupClassesHint'),
        defaultOpen: false,
        options: groupClasses.map<PickerOption>((classItem) => ({
          id: `class:${classItem.id}`,
          name: classItem.name,
          color: classItem.color,
          secondary: t('home.activeStudents', { count: (classToStudents.get(classItem.id) ?? []).length }),
        })),
      });
    }

    return sections;
  }, [students, classes, direct1On1StudentIds, classToStudents, t]);

  const focusedStudentId = focusTarget.startsWith('student:') ? focusTarget.slice(8) : null;
  const focusedClassId = focusTarget.startsWith('class:') ? focusTarget.slice(6) : null;

  const focusedSessionIds = useMemo(() => {
    if (!focusTarget) return new Set<string>();
    return new Set(
      sessions
        .filter((session) => {
          if (focusedClassId) return session.classId === focusedClassId;
          if (!focusedStudentId) return false;
          if (session.studentId === focusedStudentId) return true;
          if (session.classId) {
            return (classToStudents.get(session.classId) ?? []).includes(focusedStudentId);
          }
          return false;
        })
        .map((session) => session.id)
    );
  }, [focusTarget, focusedClassId, focusedStudentId, sessions, classToStudents]);

  const focusLabel = useMemo(() => {
    if (!focusTarget) return '';
    if (focusedClassId) {
      return classes.find((classItem) => classItem.id === focusedClassId)?.name ?? t('common.groupClass');
    }
    return students.find((student) => student.id === focusedStudentId)?.name ?? t('common.student');
  }, [focusTarget, focusedClassId, focusedStudentId, classes, students, t]);

  const weekDays = useMemo(() => getWeekDays(currentWeekStart), [currentWeekStart]);

  const weekSessionsByDay = useMemo(() => {
    const map = new Map<string, { session: Session }[]>();
    for (const day of weekDays) {
      map.set(dateKey(day), []);
    }
    for (const session of sessions) {
      const list = map.get(session.plannedDate);
      if (list) list.push({ session });
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.session.plannedTime.localeCompare(b.session.plannedTime));
    }
    return map;
  }, [sessions, weekDays]);

  const focusedWeekCount = useMemo(
    () =>
      weekDays.reduce(
        (total, day) =>
          total +
          (weekSessionsByDay.get(dateKey(day)) ?? []).filter((entry) =>
            focusedSessionIds.has(entry.session.id)
          ).length,
        0
      ),
    [weekDays, weekSessionsByDay, focusedSessionIds]
  );

  const todaysSessionsCount = useMemo(
    () =>
      sessions.filter(
        (session) =>
          session.plannedDate === today &&
          (session.status === 'scheduled' || session.status === 'completed')
      ).length,
    [sessions, today]
  );

  const earnedToday = useMemo(
    () =>
      sessions
        .filter(
          (session) =>
            session.status === 'completed' && getBillingDate(session) === today
        )
        .reduce(
          (total, session) =>
            total + resolveSessionCharge(session, students, enrollments, classes),
          0
        ),
    [sessions, today, students, enrollments, classes]
  );
  const earnedTodayLabel = formatMoney(earnedToday, currency);

  // Post-class summary: scheduled sessions that still need marking.
  // Past dates always qualify; today's sessions only qualify once the
  // session's end plus a grace period has passed, so upcoming classes
  // (e.g. one starting later tonight) never appear in the banner.
  const unmarkedPostClassSessions = useMemo(() => {
    const now = getNowInDisplayTz();
    return sessions
      .filter((session) => {
        if (session.status !== 'scheduled') return false;
        if (session.plannedDate > today) return false;
        if (session.plannedDate < today) return true;
        const graceMs = POSTCLASS_GRACE_MINUTES * 60 * 1000;
        return now.getTime() > getSessionEndWallClock(session).getTime() + graceMs;
      })
      .sort((a, b) =>
        `${a.plannedDate} ${a.plannedTime}`.localeCompare(`${b.plannedDate} ${b.plannedTime}`)
      );
  }, [sessions, today]);

  const visiblePostClassSessions = useMemo(
    () => unmarkedPostClassSessions.filter((session) => !dismissedPostClassIds.has(session.id)),
    [unmarkedPostClassSessions, dismissedPostClassIds]
  );

  // Self-heal: if a banner session is no longer present in the sessions
  // state at all (e.g. deleted or moved in another tab), refetch to
  // reconcile. Guarded so a refetch can't trigger an infinite loop.
  const postClassRevalidatedRef = useRef(false);
  useEffect(() => {
    const missing = unmarkedPostClassSessions.filter(
      (bannerSession) => !sessions.some((s) => s.id === bannerSession.id)
    );
    if (missing.length > 0) {
      if (!postClassRevalidatedRef.current) {
        postClassRevalidatedRef.current = true;
        fetchSessions();
      }
    } else {
      postClassRevalidatedRef.current = false;
    }
  }, [unmarkedPostClassSessions, sessions, fetchSessions]);

  const dismissPostClassBanner = () => {
    const next = new Set(dismissedPostClassIds);
    for (const session of visiblePostClassSessions) next.add(session.id);
    setDismissedPostClassIds(next);
    writeDismissedPostClassIds(next);
  };

  const pendingProposalsCount = useMemo(
    () =>
      proposals.filter(
        (proposal) =>
          proposal.status !== 'accepted' &&
          proposal.status !== 'rejected' &&
          proposal.status !== 'archived'
      ).length,
    [proposals]
  );

  const selectedDaySessions = useMemo(() => {
    return sessions
      .filter((s) => s.plannedDate === selectedDayKey)
      .sort((a, b) => a.plannedTime.localeCompare(b.plannedTime));
  }, [sessions, selectedDayKey]);

  const sessionsHeading = useMemo(() => {
    if (selectedDayKey === today) return t('home.upcomingToday');
    const [y, m, d] = selectedDayKey.split('-').map(Number);
    const date = new Date(y, m - 1, d);
    return t('home.sessionsOn', {
      date: formatDate(date, { weekday: 'short', day: 'numeric', month: 'short' }),
    });
  }, [selectedDayKey, today, t, formatDate]);

  // Ignore pre_class reminders whose session started >30 min ago, even if the
  // background scan has not dismissed them yet.
  const visibleReminders = useMemo(
    () =>
      reminders.filter(
        (r) => !isPreClassReminderStale(r, sessions, getNowInDisplayTz())
      ),
    [reminders, sessions]
  );

  const isLoading = sessionsLoading || proposalsLoading;

  const TYPE_ACCENTS: Record<Reminder['type'], { dot: string; icon: string; border: string }> = {
    pre_class: { dot: 'bg-blue-500', icon: 'text-blue-600 dark:text-blue-300', border: 'border-l-blue-500' },
    low_balance: { dot: 'bg-amber-500', icon: 'text-amber-600 dark:text-amber-300', border: 'border-l-amber-500' },
    unreviewed: { dot: 'bg-purple-500', icon: 'text-purple-600 dark:text-purple-300', border: 'border-l-purple-500' },
    daily_digest: { dot: 'bg-emerald-500', icon: 'text-emerald-600 dark:text-emerald-300', border: 'border-l-emerald-500' },
  };

  const TYPE_CHIP_ICONS: Record<Reminder['type'], React.ReactNode> = {
    pre_class: <Clock className="w-3.5 h-3.5" />,
    low_balance: <AlertTriangle className="w-3.5 h-3.5" />,
    unreviewed: <ClipboardCheck className="w-3.5 h-3.5" />,
    daily_digest: <Sun className="w-3.5 h-3.5" />,
  };

  const goToToday = () => {
    setCurrentWeekStart(getWeekStart(getNowInDisplayTz()));
    setSelectedDayKey(today);
  };
  const movePrevious = () => {
    const d = new Date(currentWeekStart);
    d.setDate(d.getDate() - 7);
    setCurrentWeekStart(d);
    setSelectedDayKey((prev) => shiftDateKey(prev, -7));
  };
  const moveNext = () => {
    const d = new Date(currentWeekStart);
    d.setDate(d.getDate() + 7);
    setCurrentWeekStart(d);
    setSelectedDayKey((prev) => shiftDateKey(prev, 7));
  };

  const handleDayClick = (key: string) => {
    setSelectedDayKey(key);
  };

  useEffect(() => {
    fetchAllProgress();
    fetchLessonLogs();
  }, [fetchAllProgress, fetchLessonLogs]);

  // Session cards show the most recently logged book as the history line,
  // with the pinned / per-lesson next book called out separately.
  const classProgressPreview = useMemo(() => {
    const map = new Map<string, ProgressPreview>();

    const linksByClass = new Map<string, ClassCurriculum[]>();
    for (const cc of classCurricula) {
      if (cc.status !== 'active') continue;
      const arr = linksByClass.get(cc.classId) ?? [];
      arr.push(cc);
      linksByClass.set(cc.classId, arr);
    }

    // lessonLogs is ordered created_at desc, so the first row per class is
    // its most recent log.
    const lastLogByClass = new Map<
      string,
      { curriculumId: string; nextCurriculumId?: string | null }
    >();
    for (const log of lessonLogs) {
      if (!log.classId || lastLogByClass.has(log.classId)) continue;
      lastLogByClass.set(log.classId, {
        curriculumId: log.curriculumId,
        nextCurriculumId: log.nextCurriculumId,
      });
    }

    for (const cls of classes) {
      const links = linksByClass.get(cls.id);
      if (!links || links.length === 0) continue;
      const history = lastLogByClass.get(cls.id);
      const chosen =
        (history ? links.find((l) => l.curriculumId === history.curriculumId) : undefined) ??
        (cls.nextCurriculumId
          ? links.find((l) => l.curriculumId === cls.nextCurriculumId)
          : undefined) ??
        links[0];
      if (!chosen) continue;
      const curriculum = curricula.find((c) => c.id === chosen.curriculumId);
      const nextBookId = cls.nextCurriculumId ?? history?.nextCurriculumId ?? chosen.curriculumId;
      const nextTitle = curricula.find((c) => c.id === nextBookId)?.title;
      map.set(cls.id, {
        title: curriculum?.title ?? t('home.curriculum'),
        color: curriculum?.color,
        currentPosition: chosen.currentPosition,
        nextUp: chosen.nextUp,
        nextBookTitle:
          nextTitle && nextTitle !== (curriculum?.title ?? '') ? nextTitle : undefined,
      });
    }
    return map;
  }, [classCurricula, curricula, classes, lessonLogs, t]);

  const studentProgressPreview = useMemo(() => {
    const map = new Map<string, ProgressPreview>();

    const linksByStudent = new Map<string, StudentCurriculum[]>();
    for (const sc of studentCurricula) {
      if (sc.status !== 'active') continue;
      const arr = linksByStudent.get(sc.studentId) ?? [];
      arr.push(sc);
      linksByStudent.set(sc.studentId, arr);
    }

    // lessonLogs is ordered created_at desc, so the first row per student is
    // their most recent log.
    const lastLogByStudent = new Map<
      string,
      { curriculumId: string; nextCurriculumId?: string | null }
    >();
    for (const log of lessonLogs) {
      if (!log.studentId || lastLogByStudent.has(log.studentId)) continue;
      lastLogByStudent.set(log.studentId, {
        curriculumId: log.curriculumId,
        nextCurriculumId: log.nextCurriculumId,
      });
    }

    for (const student of students) {
      const links = linksByStudent.get(student.id);
      if (!links || links.length === 0) continue;
      const history = lastLogByStudent.get(student.id);
      const chosen =
        (history ? links.find((l) => l.curriculumId === history.curriculumId) : undefined) ??
        (student.nextCurriculumId
          ? links.find((l) => l.curriculumId === student.nextCurriculumId)
          : undefined) ??
        links[0];
      if (!chosen) continue;
      const curriculum = curricula.find((c) => c.id === chosen.curriculumId);
      const nextBookId =
        student.nextCurriculumId ?? history?.nextCurriculumId ?? chosen.curriculumId;
      const nextTitle = curricula.find((c) => c.id === nextBookId)?.title;
      map.set(student.id, {
        title: curriculum?.title ?? t('home.curriculum'),
        color: curriculum?.color,
        currentPosition: chosen.currentPosition,
        nextUp: chosen.nextUp,
        nextBookTitle:
          nextTitle && nextTitle !== (curriculum?.title ?? '') ? nextTitle : undefined,
      });
    }
    return map;
  }, [studentCurricula, curricula, students, lessonLogs, t]);

  const dismissFromBanner = (sessionId: string) => {
    // Belt and braces: even if a stale refetch momentarily brings back the
    // old status, the dismissed list keeps it out of the banner.
    setDismissedPostClassIds((prev) => {
      if (prev.has(sessionId)) return prev;
      const next = new Set(prev);
      next.add(sessionId);
      writeDismissedPostClassIds(next);
      return next;
    });
  };

  const handleQuickStatus = async (session: Session, status: Session['status']) => {
    if (statusUpdating.has(session.id)) return;
    // Clicking the status a lesson already has is a no-op. In particular,
    // re-clicking "Taught" must not re-price a completed lesson.
    if (status === session.status) {
      dismissFromBanner(session.id);
      return;
    }
    setStatusUpdating((previous) => new Set(previous).add(session.id));

    try {
      const wasCompleted = session.status === 'completed';
      // Store the charge at the moment the class is marked as taught. The RPC
      // deducts this stored charge exactly once, even if this handler is
      // triggered again from stale UI state.
      const charge =
        status === 'completed'
          ? computeSessionCharge(session, students, enrollments, classes)
          : session.totalCharge ?? 0;
      await updateSession(session.id, {
        status,
        totalCharge: status === 'completed' ? charge : session.totalCharge,
        // The original-slot marker disappears once the lesson happens.
        ...(status === 'completed' ? { originalPlannedDate: null, originalPlannedTime: null } : {}),
      });
      await dismissCompletionReminder(session.id);
      if (status === 'completed' && !wasCompleted) {
        await applyPrepaidSessionDeduction(session.id);
      } else if (wasCompleted && status !== 'completed') {
        await restorePrepaidSessionDeduction(session.id);
      }
      await fetchSessions();
      dismissFromBanner(session.id);
      if (status === 'completed') {
        // Students with track_progress=false skip curriculum logging.
        const student = session.studentId
          ? students.find((s) => s.id === session.studentId)
          : undefined;
        const skipProgressLog = Boolean(session.studentId) && student?.trackProgress === false;
        if (!skipProgressLog) {
          setIsEditingProgress(false);
          setProgressSession(session);
          setIsProgressModalOpen(true);
        }
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('home.failedUpdateSession'));
    } finally {
      setStatusUpdating((previous) => {
        const next = new Set(previous);
        next.delete(session.id);
        return next;
      });
    }
  };

  const closeProgressModal = () => {
    setIsProgressModalOpen(false);
    setProgressSession(undefined);
    setIsEditingProgress(false);
  };

  const handleProgressSave = async (payloads: ProgressLogPayload[], editExisting = false) => {
    const first = payloads[0];
    const errorMessage = (err: unknown) => (err instanceof Error ? err.message : t('common.unknownError'));
    const absentIds = new Set(
      payloads.flatMap((p) => p.absentStudents?.map((student) => student.studentId) ?? [])
    );

    // Step 1: mark the session completed. When editing curriculum notes on an
    // already-taught lesson, status and prepaid state must stay untouched.
    const target = sessions.find((s) => s.id === first.sessionId);
    const shouldComplete = !editExisting && target ? target.status !== 'completed' : false;
    if (!editExisting) {
      const charge = target ? computeSessionCharge(target, students, enrollments, classes) : 0;
      try {
        await updateSession(first.sessionId, {
          status: 'completed',
          ...(shouldComplete ? { totalCharge: charge } : {}),
          originalPlannedDate: null,
          originalPlannedTime: null,
        });
      } catch (err) {
        toast.error(`Failed to mark session completed: ${errorMessage(err)}`);
        throw err; // keep the modal open so the user can retry
      }
      await dismissCompletionReminder(first.sessionId);

      // The RPC is idempotent: a second call for the same session is a no-op.
      if (shouldComplete) {
        try {
          await applyPrepaidSessionDeduction(first.sessionId);
        } catch (err) {
          toast.error(`Prepaid deduction failed: ${errorMessage(err)}`);
        }
      }
    }

    // Step 2: all remaining writes are independent of each other — run them
    // in parallel to cut round trips on slow networks.
    const logTasks = payloads.map((p) => {
      if (editExisting) {
        const existing = lessonLogs.find(
          (log) => log.sessionId === first.sessionId && log.curriculumId === p.curriculumId
        );
        if (existing) {
          return updateLessonLog(existing.id, {
            covered: p.covered,
            nextUp: p.nextUp,
            nextCurriculumId: p.nextCurriculumId,
            progressType: p.progressType,
          });
        }
      }
      return insertLessonLog(
        p.sessionId,
        p.classId,
        p.studentId,
        p.curriculumId,
        p.covered,
        p.nextUp,
        p.nextCurriculumId,
        p.progressType
      );
    });

    const positionTasks: Promise<unknown>[] = payloads.map((p) =>
      advanceCurriculumPosition(
        p.progressType,
        p.classId,
        p.studentId,
        p.curriculumId,
        p.covered,
        p.nextUp
      )
    );

    // Group progress also advances every enrolled student's individual
    // position (skipping students with track_progress=false).
    for (const p of payloads) {
      if (p.progressType !== 'group' || !p.classId) continue;
      const memberIds = enrollments
        .filter((e) => e.classId === p.classId && e.status === 'active')
        .map((e) => e.studentId)
        .filter(
          (studentId) =>
            !absentIds.has(studentId) &&
            students.find((s) => s.id === studentId)?.trackProgress !== false
        );
      for (const studentId of memberIds) {
        const existing = studentCurricula.find(
          (sc) => sc.studentId === studentId && sc.curriculumId === p.curriculumId
        );
        positionTasks.push(
          existing
            ? updateStudentCurriculum(existing.id, {
                currentPosition: p.covered,
                nextUp: p.nextUp,
              })
            : addStudentCurriculum({
                studentId,
                curriculumId: p.curriculumId,
                currentPosition: p.covered,
                nextUp: p.nextUp,
                status: 'active',
              })
        );
      }
    }

    // Pin the book chosen in the log modal as the next class: on the class
    // for group sessions (ck_classes.next_curriculum_id), on the student for
    // 1-on-1 (ck_students.next_curriculum_id).
    const pointerTasks: Promise<unknown>[] = [];
    if (first.nextCurriculumId) {
      if (first.classId) {
        pointerTasks.push(updateClass(first.classId, { nextCurriculumId: first.nextCurriculumId }));
      } else if (first.studentId) {
        pointerTasks.push(
          updateStudent(first.studentId, { nextCurriculumId: first.nextCurriculumId })
        );
      }
    }

    const catchUpTasks: Promise<unknown>[] = [];
    if (absentIds.size > 0) {
      catchUpTasks.push(createForProgressPayloads(payloads, target?.plannedDate));
    }
    const caughtUpIds = Array.from(
      new Set(payloads.flatMap((p) => p.caughtUpMaterialIds ?? []))
    );
    if (caughtUpIds.length > 0) {
      catchUpTasks.push(markCaughtUp(caughtUpIds, first.sessionId));
    }

    const [logResults, positionResults, pointerResults, catchUpResults] = await Promise.all([
      Promise.allSettled(logTasks),
      Promise.allSettled(positionTasks),
      Promise.allSettled(pointerTasks),
      Promise.allSettled(catchUpTasks),
    ]);

    const logFailures = logResults
      .filter((r): r is PromiseRejectedResult => r.status === 'rejected')
      .map((r) => errorMessage(r.reason));
    const positionFailures = positionResults
      .filter((r): r is PromiseRejectedResult => r.status === 'rejected')
      .map((r) => errorMessage(r.reason));
    const pointerFailures = pointerResults
      .filter((r): r is PromiseRejectedResult => r.status === 'rejected')
      .map((r) => errorMessage(r.reason));
    const catchUpFailures = catchUpResults
      .filter((r): r is PromiseRejectedResult => r.status === 'rejected')
      .map((r) => errorMessage(r.reason));

    // A failed curriculum upsert must not lose the taught status: the session
    // is already completed and the lesson logs are saved, so surface the
    // error but still close out the flow.
    for (const message of positionFailures) {
      toast.error(`Progress logged, but updating the curriculum position failed: ${message}`);
    }
    for (const message of pointerFailures) {
      toast.error(`Progress logged, but saving the next-class book failed: ${message}`);
    }
    for (const message of catchUpFailures) {
      toast.error(`Progress logged, but updating catch-up reminders failed: ${message}`);
    }

    dismissFromBanner(first.sessionId);
    closeProgressModal();
    void Promise.all([fetchSessions(), fetchAllProgress()]);

    if (logFailures.length > 0) {
      for (const message of logFailures) {
        toast.error(`Failed to save the lesson log: ${message}`);
      }
      // Keep the modal open so the log can be retried; re-marking the
      // session completed on retry is harmless.
      throw new Error(logFailures[0]);
    }

    toast.success(t('home.progressLogged'));
  };

  const openEditModal = (session: Session) => {
    setEditingSession(session);
    setIsModalOpen(true);
  };

  const openCurriculumEditor = (session: Session) => {
    setIsEditingProgress(true);
    setProgressSession(session);
    setIsProgressModalOpen(true);
  };

  const closeModal = () => {
    setIsModalOpen(false);
    setEditingSession(undefined);
  };

  const handleUpdateSession = async (id: string, updates: Partial<Session>) => {
    try {
      await updateSession(id, updates);
      await fetchSessions();
      toast.success(t('home.sessionUpdated'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('home.failedUpdateSession'));
    }
  };

  const handleDeleteSession = async (id: string) => {
    try {
      await deleteSession(id);
      await fetchSessions();
      dismissFromBanner(id);
      toast.success(t('home.sessionDeleted'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('home.failedDeleteSession'));
    }
  };

  const weekRangeLabel = useMemo(() => {
    const start = weekDays[0];
    const end = weekDays[6];
    if (!start || !end) return '';
    const startStr = formatDate(start, { month: 'short', day: 'numeric' });
    const endStr = formatDate(end, { month: 'short', day: 'numeric', year: 'numeric' });
    return `${startStr} - ${endStr}`;
  }, [weekDays, formatDate]);

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Post-class summary banner */}
      {visiblePostClassSessions.length > 0 && (
        <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 dark:bg-amber-900/20 dark:border-amber-700">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
              <h2 className="text-sm font-semibold text-amber-800 dark:text-amber-200">
                {visiblePostClassSessions.length === 1
                  ? t('home.unmarkedPastClassOne')
                  : t('home.unmarkedPastClassMany', { count: visiblePostClassSessions.length })}
              </h2>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <Button
                variant="ghost"
                onClick={() => fetchSessions()}
                className="inline-flex items-center gap-1"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                {t('common.refresh')}
              </Button>
              <Button variant="ghost" onClick={dismissPostClassBanner}>
                Dismiss
              </Button>
            </div>
          </div>
          <p className="text-xs text-amber-700 dark:text-amber-300 mt-1">
            Don't forget to mark your classes!
          </p>
          <ul className="mt-3 space-y-2">
            {visiblePostClassSessions.map((session) => (
              <li
                key={session.id}
                className="flex flex-wrap items-center gap-2 p-2 rounded-lg bg-white border border-amber-200 dark:bg-gray-800 dark:border-amber-800"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                    {getSessionDisplayName(classes, students, session, t)}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-gray-500">
                    {session.plannedDate} · {session.plannedTime.slice(0, 5)}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1 shrink-0">
                  {session.status === 'completed' ? (
                    <button
                      type="button"
                      onClick={() => openCurriculumEditor(session)}
                      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-emerald-200 bg-emerald-50 text-emerald-700 text-[10px] font-medium hover:bg-emerald-100 dark:bg-emerald-900/30 dark:text-emerald-300 dark:border-emerald-800 dark:hover:bg-emerald-900/50"
                    >
                      <ClipboardCheck className="w-3 h-3" />
                      Curriculum
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleQuickStatus(session, 'completed')}
                      disabled={statusUpdating.has(session.id)}
                      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-emerald-200 bg-emerald-50 text-emerald-700 text-[10px] font-medium hover:bg-emerald-100 dark:bg-emerald-900/30 dark:text-emerald-300 dark:border-emerald-800 dark:hover:bg-emerald-900/50"
                    >
                      <Check className="w-3 h-3" />
                      Taught
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleQuickStatus(session, 'cancelled')}
                    disabled={statusUpdating.has(session.id)}
                    className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-red-200 bg-red-50 text-red-700 text-[10px] font-medium hover:bg-red-100 dark:bg-red-900/30 dark:text-red-300 dark:border-red-800 dark:hover:bg-red-900/50"
                  >
                    <X className="w-3 h-3" />
                    Cancelled
                  </button>
                  <button
                    type="button"
                    onClick={() => handleQuickStatus(session, 'moved')}
                    disabled={statusUpdating.has(session.id)}
                    className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-slate-200 bg-white text-slate-600 text-[10px] font-medium hover:bg-slate-100 dark:bg-gray-800 dark:text-gray-300 dark:border-gray-600 dark:hover:bg-gray-700"
                  >
                    <ArrowRightLeft className="w-3 h-3" />
                    Moved
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Reminder notifications */}
      {visibleReminders.length > 0 && (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 p-3 space-y-2">
          {(showAllReminders ? visibleReminders : visibleReminders.slice(0, 2)).map((reminder) => (
            <div
              key={reminder.id}
              className={`flex items-center gap-2.5 pl-3 pr-2 py-2 rounded-lg bg-slate-100 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 border-l-2 ${TYPE_ACCENTS[reminder.type].border}`}
            >
              <span className={`w-2 h-2 rounded-full shrink-0 ${TYPE_ACCENTS[reminder.type].dot}`} />
              <button
                type="button"
                onClick={() => navigate('/reminders')}
                className="flex items-center gap-1.5 min-w-0 flex-1 text-left"
              >
                <span className={TYPE_ACCENTS[reminder.type].icon}>{TYPE_CHIP_ICONS[reminder.type]}</span>
                <span className="truncate text-sm text-slate-700 dark:text-slate-100">{getReminderBannerText(reminder, students, currency)}</span>
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  dismissReminder(reminder.id);
                }}
                className="p-1 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-full transition-colors shrink-0"
                aria-label={t('common.dismiss')}
              >
                <X className="w-3.5 h-3.5 text-slate-400" />
              </button>
            </div>
          ))}
          {!showAllReminders && visibleReminders.length > 2 && (
            <button
              type="button"
              onClick={() => setShowAllReminders(true)}
              className="w-full text-left text-sm text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 px-3 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800/60 transition-colors"
            >
              +{visibleReminders.length - 2} more
            </button>
          )}
        </div>
      )}

      {/* Dashboard summary */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6 dark:bg-gray-800 dark:border-gray-700">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-white">ClassKeep</h1>
            <p className="text-sm text-slate-600 dark:text-gray-400 mt-1">{formatToday(today, formatDate)}</p>
          </div>

          {isLoading ? (
            <div className="text-sm text-slate-500 dark:text-gray-500">{t('home.loadingDashboard')}</div>
          ) : (
            <div className="flex w-full flex-wrap gap-3 lg:w-auto lg:flex-nowrap lg:justify-end">
              <div className="min-w-0 flex-1 basis-0 rounded-xl bg-indigo-50 px-4 py-3 text-left dark:bg-indigo-900/30">
                <div className="text-2xl font-bold leading-tight tabular-nums text-indigo-700 dark:text-indigo-300">
                  {todaysSessionsCount}
                </div>
                <div className="mt-0.5 text-xs text-indigo-600 dark:text-indigo-400">
                  {t('home.sessionsToday')}
                </div>
              </div>

              {preferences.showEarnedToday && (
                <div
                  className="min-w-0 flex-[2_1_0%] rounded-xl bg-emerald-50 px-4 py-3 text-left dark:bg-emerald-900/30"
                  title={t('home.earnedTodayHint')}
                >
                  <div
                    className={`break-all font-bold leading-tight tabular-nums text-emerald-700 dark:text-emerald-300 ${
                      earnedTodayLabel.length > 12
                        ? 'text-base'
                        : earnedTodayLabel.length > 8
                          ? 'text-lg'
                          : 'text-2xl'
                    }`}
                  >
                    {earnedTodayLabel}
                  </div>
                  <div className="mt-0.5 text-xs text-emerald-600 dark:text-emerald-400">
                    {t('home.earnedToday')}
                  </div>
                </div>
              )}

              <div className="min-w-0 flex-1 basis-0 rounded-xl bg-amber-50 px-4 py-3 text-left dark:bg-amber-900/30">
                <div className="text-2xl font-bold leading-tight tabular-nums text-amber-700 dark:text-amber-300">
                  {pendingProposalsCount}
                </div>
                <div className="mt-0.5 text-xs text-amber-600 dark:text-amber-400">
                  {t('home.pendingProposals')}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Focus control */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-4 dark:bg-gray-800 dark:border-gray-700">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-slate-800 dark:text-gray-100">
              Focus a student or class
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-gray-400">
              {focusTarget
                ? `${focusLabel} · ${focusedWeekCount} ${focusedWeekCount === 1 ? 'session' : 'sessions'} this week`
                : t('home.highlightHint')}
            </p>
          </div>
          <div className="relative shrink-0">
            <button
              type="button"
              onClick={() => setFocusPickerOpen((open) => !open)}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-900 px-3 py-2 text-sm font-medium text-slate-700 dark:text-gray-200 hover:border-[var(--accent)] transition-colors"
              aria-expanded={focusPickerOpen}
            >
              <Search className="w-4 h-4 text-slate-400" />
              <span className="max-w-[10rem] truncate">{focusTarget ? focusLabel : 'Choose…'}</span>
              <ChevronDown
                className={`w-4 h-4 text-slate-400 transition-transform ${
                  focusPickerOpen ? 'rotate-180' : ''
                }`}
              />
            </button>
            {focusPickerOpen && (
              <>
                <div
                  className="fixed inset-0 z-10"
                  onClick={() => setFocusPickerOpen(false)}
                  aria-hidden="true"
                />
                <div className="absolute right-0 z-20 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-slate-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-3 shadow-xl">
                  <StudentPicker
                    sections={focusSections}
                    value={focusTarget}
                    onChange={(id) => {
                      setFocusTarget((current) => (current === id ? '' : id));
                      setFocusPickerOpen(false);
                    }}
                    placeholder="t('home.searchPlaceholder')"
                    emptyMessage="t('home.noSearchResults')"
                    footer={t('home.groupOnlyHint')}
                  />
                  <div className="mt-2 flex justify-end">
                    <Button
                      variant="ghost"
                      onClick={() => {
                        setFocusTarget('');
                        setFocusPickerOpen(false);
                      }}
                    >
                      Clear focus
                    </Button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Compact week overview */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-4 dark:bg-gray-800 dark:border-gray-700">
        <div className="flex flex-col gap-3 mb-3">
          <div className="flex items-center gap-2 flex-nowrap">
            <Button variant="secondary" onClick={movePrevious} className="inline-flex items-center gap-1 shrink-0">
              <ChevronLeft className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">{t('home.prev')}</span>
            </Button>
            <Button variant="secondary" onClick={goToToday} className="shrink-0">
              Today
            </Button>
            <Button variant="secondary" onClick={moveNext} className="inline-flex items-center gap-1 shrink-0">
              <span className="hidden sm:inline">{t('home.next')}</span>
              <ChevronRight className="w-4 h-4 shrink-0" />
            </Button>
          </div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">{weekRangeLabel}</h2>
        </div>

        <div className="grid grid-cols-7 gap-1 sm:gap-2 h-[150px]">
          {weekDays.map((day) => {
            const key = dateKey(day);
            const daySessions = weekSessionsByDay.get(key) ?? [];
            const isToday = key === today;
            const isSelected = key === selectedDayKey;
            return (
              <button
                key={key}
                type="button"
                onClick={() => handleDayClick(key)}
                className={`flex flex-col items-center justify-start pt-2 pb-1 px-1 rounded-lg border transition-colors min-h-[44px] ${
                  isToday
                    ? 'bg-indigo-100 border-indigo-300 dark:bg-indigo-900/30 dark:border-indigo-700'
                    : isSelected
                    ? 'bg-indigo-50 border-indigo-200 dark:bg-indigo-900/20 dark:border-indigo-800'
                    : 'bg-white border-slate-100 hover:bg-slate-50 dark:bg-gray-800 dark:border-gray-700 dark:hover:bg-gray-700'
                }`}
              >
                <span className="text-[10px] sm:text-xs font-medium text-slate-500 dark:text-gray-400 uppercase">
                  {formatDate(day, { weekday: 'narrow' })}
                </span>
                <span
                  className={`text-sm sm:text-base font-semibold mt-0.5 mb-1 w-7 h-7 flex items-center justify-center rounded-full ${
                    isToday
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-900 dark:text-gray-100'
                  }`}
                >
                  {day.getDate()}
                </span>
                <div className="flex flex-wrap justify-center gap-1 px-0.5">
                  {daySessions.slice(0, 3).map((entry) => {
                    const isFocused = focusedSessionIds.has(entry.session.id);
                    const isDimmed = Boolean(focusTarget) && !isFocused;
                    return (
                      <span
                        key={entry.session.id}
                        className={`inline-flex w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0 rounded-sm [&_svg]:w-full [&_svg]:h-full ${
                          isFocused ? 'ring-2 ring-[var(--accent)] ring-offset-1' : ''
                        } ${isDimmed ? 'opacity-30' : ''}`}
                        title={getSessionDisplayName(classes, students, entry.session, t)}
                      >
                        <SessionSymbol session={entry.session} />
                      </span>
                    );
                  })}
                  {daySessions.length > 3 && (
                    <span className="text-[9px] font-semibold text-slate-400 dark:text-gray-500">
                      +{daySessions.length - 3}
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Sessions for the selected day */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-5 dark:bg-gray-800 dark:border-gray-700">
        <div className="flex items-center gap-2 mb-4">
          <CalendarIcon className="w-5 h-5 text-indigo-600" />
          <h2 className="text-lg font-semibold text-slate-800 dark:text-gray-100">{sessionsHeading}</h2>
        </div>

        {selectedDaySessions.length === 0 ? (
          <div className="text-center py-8 text-slate-500 dark:text-gray-400">
            <p>{t('home.noClassesDay')}</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {selectedDaySessions.map((session) => {
              const isFocused = focusedSessionIds.has(session.id);
              const isDimmed = Boolean(focusTarget) && !isFocused;
              const progressPreview = session.classId
                ? classProgressPreview.get(session.classId)
                : session.studentId
                ? studentProgressPreview.get(session.studentId)
                : undefined;
              return (
              <div
                key={session.id}
                className={`p-3 rounded-lg border hover:shadow-sm transition-all ${
                  isFocused
                    ? 'ring-2 ring-[var(--accent)] border-transparent'
                    : session.status === 'completed'
                    ? 'bg-emerald-500/10 border-emerald-500/30'
                    : session.status === 'cancelled'
                    ? 'bg-red-500/10 border-red-500/30'
                    : 'bg-slate-50 border-slate-200 dark:bg-gray-700/30 dark:border-gray-700'
                } ${isDimmed ? 'opacity-50' : ''}`}
              >
                <div className="flex items-start gap-3">
                <div className="flex flex-col items-center justify-center min-w-[52px] py-1 px-2 bg-white dark:bg-gray-800 rounded-md border border-slate-200 dark:border-gray-600">
                  <span className="text-xs text-slate-500 dark:text-gray-400">{session.plannedTime.slice(0, 5)}</span>
                  <span className="text-xs font-semibold text-slate-500 dark:text-gray-500">{session.durationMinutes}m</span>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                    {getSessionDisplayName(classes, students, session, t)}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-gray-400 truncate">
                    {getStudentNames(session, enrollments, students, t)}
                  </p>
                  {session.studentId &&
                    (() => {
                      const prepaidStudent = students.find((s) => s.id === session.studentId);
                      if (!prepaidStudent || prepaidStudent.prepaidBalance == null) return null;
                      return (
                        <div className="mt-1">
                          <PrepaidChip
                            student={prepaidStudent}
                            enrollments={enrollments}
                            currency={currency}
                          />
                        </div>
                      );
                    })()}
                  <span className={`inline-block mt-1.5 text-[10px] px-2 py-0.5 rounded-full capitalize ${
                    session.status === 'completed'
                      ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
                      : session.status === 'cancelled'
                      ? 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300'
                      : 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300'
                  }`}>
                    {session.status}
                  </span>
                  {isFocused && (
                    <span className="ml-1 inline-block text-[10px] px-2 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] font-medium">
                      Focused
                    </span>
                  )}
                  <div className="flex flex-wrap items-center gap-1 mt-1.5">
                      {session.status === 'completed' ? (
                        <button
                          type="button"
                          onClick={() => openCurriculumEditor(session)}
                          className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-emerald-200 bg-emerald-50 text-emerald-700 text-[10px] font-medium hover:bg-emerald-100 dark:bg-emerald-900/30 dark:text-emerald-300 dark:border-emerald-800 dark:hover:bg-emerald-900/50"
                        >
                          <ClipboardCheck className="w-3 h-3" />
                          Curriculum
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleQuickStatus(session, 'completed')}
                          disabled={statusUpdating.has(session.id)}
                          className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-emerald-200 bg-emerald-50 text-emerald-700 text-[10px] font-medium hover:bg-emerald-100 dark:bg-emerald-900/30 dark:text-emerald-300 dark:border-emerald-800 dark:hover:bg-emerald-900/50"
                        >
                          <Check className="w-3 h-3" />
                          Taught
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleQuickStatus(session, 'cancelled')}
                        disabled={statusUpdating.has(session.id)}
                        className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-red-200 bg-red-50 text-red-700 text-[10px] font-medium hover:bg-red-100 dark:bg-red-900/30 dark:text-red-300 dark:border-red-800 dark:hover:bg-red-900/50"
                      >
                        <X className="w-3 h-3" />
                        Cancelled
                      </button>
                      {session.status !== 'completed' && (
                        <button
                          type="button"
                          onClick={() => openEditModal(session)}
                          className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-slate-200 bg-white text-slate-600 text-[10px] font-medium hover:bg-slate-100 dark:bg-gray-800 dark:text-gray-300 dark:border-gray-600 dark:hover:bg-gray-700"
                        >
                          <CalendarIcon className="w-3 h-3" />
                          Move
                        </button>
                      )}
                  </div>
                </div>
                </div>
                {progressPreview && <CurriculumProgressRow preview={progressPreview} />}
              </div>
              );
            })}
          </div>
        )}
      </div>

      <SessionModal
        isOpen={isModalOpen}
        onClose={closeModal}
        session={editingSession}
        students={students}
        classes={classes}
        sessions={sessions}
        enrollments={enrollments}
        updateStudent={updateStudent}
        curricula={curricula}
        onSave={() => {}}
        onUpdate={handleUpdateSession}
        onDelete={handleDeleteSession}
        onLogProgress={handleProgressSave}
      />

      {progressSession && (
        <ProgressLogModal
          isOpen={isProgressModalOpen}
          onClose={closeProgressModal}
          session={progressSession}
          students={students}
          classes={classes}
          curricula={curricula}
          enrollments={enrollments}
          existingLogs={progressExistingLogs}
          isEditing={isEditingProgress}
          nextCurriculumId={
            progressSession?.classId
              ? classes.find((c) => c.id === progressSession.classId)?.nextCurriculumId
              : progressSession?.studentId
              ? students.find((s) => s.id === progressSession.studentId)?.nextCurriculumId
              : undefined
          }
          onSave={(payloads) => handleProgressSave(payloads, isEditingProgress)}
        />
      )}
    </div>
  );
}
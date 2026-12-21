import { useI18n } from '../i18n';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { TriangleAlert } from 'lucide-react';
import { sessionsOverlap } from '../utils/calendar';
import { computeSessionCharge } from '../utils/billing';
import { getDisplayTimezone, todayKeyInDisplayTz } from '../utils/timezone';
import {
  planStudentPrepaidAdjustment,
  applyStudentPrepaidAdjustment,
  applyPrepaidSessionDeduction,
  restorePrepaidSessionDeduction,
  correctPrepaidSessionCharge,
} from '../utils/prepaid';
import { findEventForDate, getEventTypeLabel } from '../utils/events';
import { useCatchUpMaterials } from '../hooks/useCatchUpMaterials';
import type { Session, Student, Class, Enrollment, Guest, CalendarEvent, Curriculum } from '../types';
import { Button } from './Button';
import { ProgressLogModal } from './ProgressLogModal';
import type { ProgressLogPayload } from './ProgressLogModal';
import { TimePicker } from './TimePicker';

function isValidDateString(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function isValidTimeString(value: string): boolean {
  return /^\d{2}:\d{2}$/.test(value);
}

function todayKey(): string {
  return todayKeyInDisplayTz();
}

function addDaysToDateKey(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, m - 1, d + days);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
}

interface SessionModalProps {
  isOpen: boolean;
  onClose: () => void;
  session?: Session;
  initialDate?: string;
  initialTime?: string;
  initialTimezone?: string;
  students: Student[];
  classes: Class[];
  sessions?: Session[];
  events?: CalendarEvent[];
  enrollments?: Enrollment[];
  guests?: Guest[];
  updateStudent?: (id: string, updates: Partial<Student>) => Promise<unknown>;
  isDraft?: boolean;
  curricula?: Curriculum[];
  onLogProgress?: (payloads: ProgressLogPayload[]) => Promise<void>;
  onSave: (
    session: SessionPayload | SessionPayload[]
  ) => Promise<Session | Session[] | void> | Session | Session[] | void;
  onUpdate: (id: string, updates: Partial<Session>) => void;
  onDelete: (id: string) => void;
  /** Edit-mode "Move…" action: parent closes the modal and starts pick-a-day. */
  onMoveRequest?: (session: Session) => void;
}

type SessionPayload = Omit<Session, 'id' | 'userId' | 'createdAt'>;

const DURATION_OPTIONS = [30, 60, 90, 120, 150];

function getStatusOptions(
  completedOnly: boolean,
  t: ReturnType<typeof useI18n>['t']
): { value: Session['status']; label: string }[] {
  if (completedOnly) {
    return [
      { value: 'moved', label: t('common.moved') },
      { value: 'cancelled', label: t('common.cancelled') },
      { value: 'holiday', label: t('common.holiday') },
    ];
  }
  return [
    { value: 'scheduled', label: t('common.scheduled') },
    { value: 'completed', label: t('common.completed') },
    { value: 'moved', label: t('common.moved') },
    { value: 'cancelled', label: t('common.cancelled') },
    { value: 'holiday', label: t('common.holiday') },
  ];
}

export function SessionModal({
  isOpen,
  onClose,
  session,
  initialDate,
  initialTime,
  initialTimezone,
  students,
  classes,
  sessions,
  events,
  enrollments = [],
  guests = [],
  updateStudent,
  isDraft = false,
  curricula = [],
  onLogProgress,
  onSave,
  onUpdate,
  onDelete,
  onMoveRequest,
}: SessionModalProps) {
  const { t } = useI18n();
  const isEditing = !!session;
  const isEditingCompleted = isEditing && session?.status === 'completed';
  const statusOptions = getStatusOptions(isEditingCompleted, t);

  const [classId, setClassId] = useState('');
  const [studentId, setStudentId] = useState('');
  const [studentIds, setStudentIds] = useState<string[]>([]);
  const [guestName, setGuestName] = useState('');
  const [guestRate, setGuestRate] = useState<number | null>(null);
  const [date, setDate] = useState(
    isValidDateString(initialDate || '') ? initialDate || todayKey() : todayKey()
  );
  const [time, setTime] = useState(
    isValidTimeString(initialTime || '') ? initialTime || '09:00' : '09:00'
  );
  const [durationMode, setDurationMode] = useState<'preset' | 'custom'>('preset');
  const [duration, setDuration] = useState(60);
  const [customDuration, setCustomDuration] = useState(60);
  const [rateMode, setRateMode] = useState<'auto' | 'override' | 'flat'>('auto');
  const [rateValue, setRateValue] = useState('');
  const [notes, setNotes] = useState('');
  const [status, setStatus] = useState<Session['status']>('scheduled');
  const [isAdditional, setIsAdditional] = useState(false);
  const [repeatWeekly, setRepeatWeekly] = useState(false);
  const [repeatWeeks, setRepeatWeeks] = useState(4);
  const [weeksText, setWeeksText] = useState('4');
  const [studentSearch, setStudentSearch] = useState('');
  const [isProgressLogOpen, setIsProgressLogOpen] = useState(false);
  const { pendingMaterials, fetchPendingByStudent } = useCatchUpMaterials();
  const catchUpStudent =
    !classId && studentId
      ? students.find((student) => student.id === studentId && student.catchUpTrackingEnabled)
      : undefined;

  // Group-only students are hidden from 1-on-1 selection unless they also
  // have at least one 1-on-1 session on record. Without session data
  // (e.g. draft proposals) the flag filter is skipped.
  const selectableStudents = useMemo(() => {
    const list = students.filter((student) => {
      if (student.isGroupOnly !== true) return true;
      if (!sessions) return true;
      return sessions.some((s) => s.studentId === student.id && !s.classId);
    });
    return [...list].sort((a, b) => a.name.localeCompare(b.name));
  }, [students, sessions]);

  const studentQuery = studentSearch.trim().toLowerCase();
  const filteredStudents = studentQuery
    ? selectableStudents.filter((s) => s.name.toLowerCase().includes(studentQuery))
    : selectableStudents;

  const dayEvent = useMemo(
    () => (events && isValidDateString(date) ? findEventForDate(events, date) : undefined),
    [events, date]
  );

  const defaultTimezone = initialTimezone || getDisplayTimezone();
  // Student-first model: classes are GROUPS only. 1-on-1 sessions use studentId directly.
  const groupClasses = classes.filter((c) => c.type === 'group');
  const selectedClass = groupClasses.find((c) => c.id === classId);

  // Show student names for selected group class
  const classStudentNames = selectedClass
    ? enrollments
        .filter((e) => e.classId === selectedClass.id)
        .map((e) => students.find((s) => s.id === e.studentId)?.name)
        .filter(Boolean)
        .join(', ')
    : '';

  useEffect(() => {
    if (!isOpen) return;

    if (session) {
      setClassId(session.classId ?? '');
      setStudentId(session.studentId ?? '');
      setStudentIds(session.studentId ? [session.studentId] : []);
      setGuestName(session.guestName ?? '');
      setGuestRate(session.guestRate ?? null);
      setDate(session.plannedDate);
      setTime(session.plannedTime);
      const preset = DURATION_OPTIONS.includes(session.durationMinutes);
      setDurationMode(preset ? 'preset' : 'custom');
      setDuration(preset ? session.durationMinutes : 60);
      setCustomDuration(session.durationMinutes);
      setRateMode(session.rateMode);
      setRateValue(session.rateValue?.toString() || '');
      setNotes(session.notes);
      setStatus(session.status);
      setIsAdditional(session.isAdditional ?? false);
      setRepeatWeekly(false);
      setRepeatWeeks(4);
      setWeeksText('4');
      setStudentSearch('');
    } else {
      setClassId('');
      setStudentId('');
      setStudentIds([]);
      setGuestName('');
      setGuestRate(null);
      setDate(isValidDateString(initialDate || '') ? initialDate || todayKey() : todayKey());
      setTime(isValidTimeString(initialTime || '') ? initialTime || '09:00' : '09:00');
      setDurationMode('preset');
      setDuration(60);
      setCustomDuration(60);
      setRateMode('auto');
      setRateValue('');
      setNotes('');
      setStatus('scheduled');
      setIsAdditional(false);
      setRepeatWeekly(false);
      setRepeatWeeks(4);
      setWeeksText('4');
      setStudentSearch('');
    }
  }, [isOpen, session, initialDate, initialTime, classes, students]);

  useEffect(() => {
    if (!isOpen) return;
    if (isAdditional && catchUpStudent) {
      fetchPendingByStudent(catchUpStudent.id);
    } else {
      fetchPendingByStudent('');
    }
  }, [isOpen, isAdditional, catchUpStudent, fetchPendingByStudent]);

  // Weeks is edited as free text and only parsed/clamped into repeatWeeks on
  // blur or Enter, so intermediate keystrokes are never mangled mid-edit.
  const commitWeeks = () => {
    const parsed = parseInt(weeksText, 10);
    const clamped = Math.min(52, Math.max(1, Number.isNaN(parsed) ? 2 : parsed));
    setRepeatWeeks(clamped);
    setWeeksText(String(clamped));
  };

  // Multi-student selection is only available for new draft sessions with
  // rateMode 'auto' (each student is billed at their own default rate).
  const multiStudentMode = isDraft && !isEditing && rateMode === 'auto';

  const handleStudentToggle = (id: string) => {
    const next = studentIds.includes(id)
      ? studentIds.filter((s) => s !== id)
      : [...studentIds, id];
    setStudentIds(next);
    if (next.length > 0) {
      // Student, group class, and guest selections are mutually exclusive.
      setClassId('');
      setGuestName('');
      setGuestRate(null);
    }
  };

  const handleRateModeChange = (value: Session['rateMode']) => {
    setRateMode(value);
    if (value !== 'auto') {
      // Multi-select only applies to auto rates; collapse to one student.
      if (studentIds.length > 0) setStudentId(studentIds[0]);
    } else if (studentIds.length === 0 && studentId) {
      setStudentIds([studentId]);
    }
  };

  const handleStudentChange = (value: string) => {
    if (!value) {
      setStudentId('');
      setStudentIds([]);
      return;
    }
    // Student, group class, and guest selections are mutually exclusive.
    setGuestName('');
    setGuestRate(null);
    setClassId('');
    setStudentId(value);
    setStudentIds([value]);
  };

  const handleGuestChange = (value: string) => {
    if (!value) {
      setGuestName('');
      setGuestRate(null);
      return;
    }

    const guest = guests.find((g) => g.name === value);
    if (!guest) return;

    setGuestName(guest.name);
    setGuestRate(guest.hourlyRate);
    setClassId('');
    setStudentId('');
    setStudentIds([]);
    setRateMode('override');
    setRateValue(guest.hourlyRate.toString());
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const studentCount = multiStudentMode ? studentIds.length : studentId ? 1 : 0;
    const selectionCount = (classId ? 1 : 0) + studentCount + (guestName ? 1 : 0);

    if (selectionCount === 0) {
      toast.error(t('session.selectTarget'));
      return;
    }

    if (selectionCount > 1) {
      toast.error(t('session.selectOneOnly'));
      return;
    }

    const finalDuration = durationMode === 'preset' ? duration : customDuration;
    const finalRateValue = rateMode === 'auto' ? null : parseFloat(rateValue) || 0;

        const movedFromDate =
      session && date !== session.plannedDate
        ? session.movedFromDate ?? session.plannedDate
        : session?.movedFromDate || null;
    const movedFromTime =
      session && time !== session.plannedTime
        ? session.movedFromTime ?? session.plannedTime
        : session?.movedFromTime || null;

    // Original slot is captured on the FIRST date/time change and never
    // overwritten by later moves; cleared once the session is completed.
    const dateOrTimeChanged =
      !!session && (date !== session.plannedDate || time !== session.plannedTime);
    const originalPlannedDate = dateOrTimeChanged
      ? (session?.originalPlannedDate ?? session?.plannedDate ?? null)
      : (session?.originalPlannedDate ?? null);
    const originalPlannedTime = dateOrTimeChanged
      ? (session?.originalPlannedTime ?? session?.plannedTime ?? null)
      : (session?.originalPlannedTime ?? null);

    const wasCompleted = session?.status === 'completed';
    const nowCompleted = status === 'completed';

    // A completed lesson is a receipt. Editing notes must never re-price it;
    // only an explicit change to rate/duration/target recalculates the charge.
    const rateFieldsChanged =
      !!session &&
      (rateMode !== session.rateMode ||
        (finalRateValue ?? null) !== (session.rateValue ?? null) ||
        finalDuration !== session.durationMinutes ||
        (classId || undefined) !== session.classId ||
        (studentId || undefined) !== session.studentId ||
        (guestName || undefined) !== session.guestName ||
        (guestRate ?? null) !== (session.guestRate ?? null));

    const computedCharge = computeSessionCharge(
      {
        rateMode,
        rateValue: finalRateValue,
        classId: classId || undefined,
        studentId: studentId || undefined,
        guestName: guestName || undefined,
        guestRate: guestRate ?? undefined,
        durationMinutes: finalDuration,
      },
      students,
      enrollments,
      classes
    );
    const charge = nowCompleted
      ? !wasCompleted || rateFieldsChanged || session?.totalCharge == null
        ? computedCharge
        : session.totalCharge ?? 0
      : computedCharge;

    const chargeChanged =
      wasCompleted &&
      nowCompleted &&
      rateFieldsChanged &&
      Math.abs((session?.totalCharge ?? 0) - charge) > 0.005;
    const prepaidAction = isDraft
      ? null
      : chargeChanged
      ? 'correct'
      : nowCompleted && !wasCompleted
      ? 'deduct'
      : wasCompleted && !nowCompleted
      ? 'restore'
      : null;

    if (isEditingCompleted && prepaidAction === 'correct' && session?.prepaidDeducted) {
      const delta = (session.totalCharge ?? 0) - charge;
      const confirmed = confirm(
        t('session.confirmChargeCorrection', {
          old: session.totalCharge ?? 0,
          new: charge,
          delta,
        })
      );
      if (!confirmed) return;
    }

    // New sessions do not yet have an id for the atomic RPC, so keep the
    // client-side path only for that case. Existing sessions always use the
    // idempotent database function after the save.
    const newSessionPrepaidAdjustment =
      !session && prepaidAction === 'deduct'
        ? planStudentPrepaidAdjustment(
            {
              classId: classId || undefined,
              studentId: studentId || undefined,
              status: 'scheduled',
              prepaidDeducted: false,
              totalCharge: null,
            },
            students,
            status,
            charge
          )
        : null;

    const payload: SessionPayload = {
      classId: classId || undefined,
      studentId: studentId || undefined,
      guestName: guestName || undefined,
      guestRate: guestRate ?? undefined,
      plannedDate: date,
      plannedTime: time,
      actualDate: nowCompleted ? (session?.actualDate ?? date) : (session?.actualDate ?? null),
      actualTime: nowCompleted ? (session?.actualTime ?? time) : (session?.actualTime ?? null),
      durationMinutes: finalDuration,
      rateMode,
      rateValue: finalRateValue,
      totalCharge: nowCompleted ? charge : (session?.totalCharge ?? null),
      prepaidDeducted: session?.prepaidDeducted ?? false,
      status,
      isAdditional,
      movedFromDate,
      movedFromTime,
      originalPlannedDate: nowCompleted ? null : originalPlannedDate,
      originalPlannedTime: nowCompleted ? null : originalPlannedTime,
      notes: notes.trim(),
    };

    // Fan out: one draft per selected student, each billed at their own
    // default rate (auto mode only).
    const payloads: SessionPayload[] =
      multiStudentMode && studentIds.length > 0
        ? studentIds.map((id) => ({
            ...payload,
            classId: undefined,
            studentId: id,
            guestName: undefined,
            guestRate: undefined,
            rateMode: 'auto',
            rateValue: null,
            totalCharge: null,
          }))
        : [payload];

    // Weekly repeat copies are plain scheduled sessions: same time, duration,
    // student/class and rate settings, 7 days apart per week.
    const weeklyPayloadGroups: SessionPayload[][] = [];
    if (!session && repeatWeekly && repeatWeeks > 1) {
      for (let i = 1; i < repeatWeeks; i += 1) {
        weeklyPayloadGroups.push(
          payloads.map((p) => ({
            ...p,
            plannedDate: addDaysToDateKey(date, i * 7),
            status: 'scheduled' as const,
            notes: '',
            actualDate: null,
            actualTime: null,
            totalCharge: null,
            movedFromDate: null,
            movedFromTime: null,
          }))
        );
      }
    }

    // Conflict check: prompt before saving if any session being created or
    // moved overlaps an existing session's time range.
    if (sessions) {
      const candidates = [...payloads, ...weeklyPayloadGroups.flat()];
      const conflicts = candidates.flatMap((candidate) => {
        const temp = { ...candidate, id: session?.id ?? '__new__' } as Session;
        return sessions.filter((s) => s.id !== session?.id && sessionsOverlap(s, temp));
      });
      if (conflicts.length > 0) {
        const describe = (s: Session) => {
          const name = s.studentId
            ? students.find((st) => st.id === s.studentId)?.name
            : s.classId
              ? classes.find((c) => c.id === s.classId)?.name
              : s.guestName;
          return t('session.conflict', { name: name ?? t('common.unknown'), time: s.plannedTime });
        };
        const lines = [...new Map(conflicts.map((c) => [describe(c), c])).keys()].slice(0, 3);
        if (!confirm(lines.join('\n'))) return;
      }
    }

    try {
      if (session) {
        await onUpdate(session.id, payload);
      } else {
        // Single batched call: some onSave implementations (draft proposals)
        // rewrite the full draft list from their captured state, so calling
        // once per week group would make each call overwrite the previous.
        const saved = await onSave([...payloads, ...weeklyPayloadGroups.flat()]);
        const savedList = Array.isArray(saved) ? saved : saved ? [saved] : [];
        const newSessionId = savedList[0]?.id;

        // New completed prepaid sessions must be stamped by the atomic RPC,
        // otherwise later edits cannot restore or correct the deduction.
        if (!isDraft && prepaidAction === 'deduct' && newSessionId) {
          const deducted = await applyPrepaidSessionDeduction(newSessionId);
          if (!deducted && newSessionPrepaidAdjustment) {
            await applyStudentPrepaidAdjustment(newSessionPrepaidAdjustment, updateStudent);
          }
        } else if (!isDraft && newSessionPrepaidAdjustment) {
          await applyStudentPrepaidAdjustment(newSessionPrepaidAdjustment, updateStudent);
        }
      }

      if (!isDraft && session) {
        if (prepaidAction === 'deduct') {
          await applyPrepaidSessionDeduction(session.id);
        } else if (prepaidAction === 'restore') {
          await restorePrepaidSessionDeduction(session.id);
        } else if (prepaidAction === 'correct') {
          await correctPrepaidSessionCharge(session.id, charge);
        }
      }

      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('session.failedSave'));
    }
  };

  const handleDelete = () => {
    if (!session) return;
    if (confirm(t('session.deleteConfirm'))) {
      onDelete(session.id);
      onClose();
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
      <div className="bg-white dark:bg-gray-800 rounded-xl shadow-xl w-full max-w-md max-h-[90vh] overflow-y-auto">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-gray-700 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-slate-800 dark:text-gray-100">
            {isDraft ? (isEditing ? t('session.editDraft') : t('session.newDraft')) : isEditing ? t('session.edit') : t('session.new')}
          </h2>
          <button onClick={onClose} className="text-slate-400 dark:text-gray-500 hover:text-slate-600 dark:hover:text-gray-300 text-xl leading-none" aria-label={t('common.close')}>×</button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="text-xs text-slate-500 dark:text-gray-400">
            Timezone: {defaultTimezone}
          </div>

          {isEditingCompleted && (
            <p className="-mt-2 text-xs text-emerald-700 dark:text-emerald-300">
              {t('session.completedEditHint')}
            </p>
          )}

          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-gray-300 mb-1">{t('common.student')}</label>
            {selectableStudents.length > 0 && (
              <input
                type="text"
                value={studentSearch}
                onChange={(e) => setStudentSearch(e.target.value)}
                placeholder={t('session.searchStudents')}
                className="w-full rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-700 px-3 py-2 mb-2 text-sm dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            )}
            {multiStudentMode ? (
              <>
                <div className="max-h-40 overflow-y-auto rounded-lg border border-slate-300 dark:border-gray-600 divide-y divide-slate-100 dark:divide-gray-700">
                  {filteredStudents.map((s) => (
                    <label
                      key={s.id}
                      className="flex items-center gap-2 px-3 py-2 text-sm hover:bg-slate-50 dark:hover:bg-gray-800 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={studentIds.includes(s.id)}
                        onChange={() => handleStudentToggle(s.id)}
                        className="rounded border-slate-300 dark:border-gray-600 dark:bg-gray-800 text-indigo-600 focus:ring-indigo-500"
                      />
                      <span className="flex-1 text-slate-700 dark:text-gray-300">{s.name}</span>
                      <span className="text-xs text-slate-400 dark:text-gray-500">
                        {s.defaultRate > 0 ? `${s.defaultRate}/hr` : t('session.noRate')}
                      </span>
                    </label>
                  ))}
                  {filteredStudents.length === 0 && (
                    <p className="px-3 py-2 text-sm text-slate-400 dark:text-gray-500">No students match "{studentSearch}"</p>
                  )}
                </div>
                <p className="text-xs text-slate-500 dark:text-gray-400 mt-1">
                  Select one or more students — one draft per student is created, each billed at their own default rate.
                </p>
              </>
            ) : (
              <>
                <select
                  value={studentId}
                  onChange={(e) => handleStudentChange(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-700 px-3 py-2 text-sm dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="">{selectableStudents.length > 0 ? 'Select a student (1-on-1)' : t('session.noStudents')}</option>
                  {filteredStudents.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
                <p className="text-xs text-slate-500 dark:text-gray-400 mt-1">
                  Pick a student for 1-on-1 lessons — their default rate applies.
                </p>
              </>
            )}
          </div>

          {isDraft && guests.length > 0 && (
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-gray-300 mb-1">{t('session.guestDraft')}</label>
              <select
                value={guestName}
                onChange={(e) => handleGuestChange(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-700 px-3 py-2 text-sm dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="">Select a guest</option>
                {guests.map((g) => (
                  <option key={g.name} value={g.name}>Guest: {g.name} (${g.hourlyRate}/hr)</option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-gray-300 mb-1">{t('common.groupClass')}</label>
            <select
              value={classId}
              onChange={(e) => {
                setClassId(e.target.value);
                if (e.target.value) {
                  setStudentId('');
                  setStudentIds([]);
                  setGuestName('');
                  setGuestRate(null);
                }
              }}
              className="w-full rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-700 px-3 py-2 text-sm dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="">{groupClasses.length > 0 ? t('session.selectGroupClass') : t('session.noGroupClasses')}</option>
              {groupClasses.map((cls) => (
                <option key={cls.id} value={cls.id}>{cls.name}</option>
              ))}
            </select>
          </div>

          {selectedClass && classStudentNames && (
            <div className="text-xs text-slate-500 dark:text-gray-400">
              Students in class: {classStudentNames}
            </div>
          )}

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-gray-300 mb-1">{t('common.date')}</label>
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-700 px-3 py-2 text-sm dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-indigo-500" required />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-gray-300 mb-1">{t('common.time')}</label>
              <TimePicker value={time} onChange={setTime} className="w-full" aria-label={t('common.time')} />
            </div>
          </div>

          {dayEvent && (
            <div className="flex items-start gap-2 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 rounded-lg px-3 py-2 text-xs">
              <TriangleAlert className="w-3.5 h-3.5 mt-0.5 shrink-0" />
              <span>
                {t('session.dayEventWarning', { type: getEventTypeLabel(dayEvent), title: dayEvent.title })}
              </span>
            </div>
          )}

          {!isEditing && (
            <div className="rounded-lg border border-slate-200 dark:border-gray-700 p-3 space-y-2">
              <label className="flex items-center gap-2 text-sm font-medium text-slate-700 dark:text-gray-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={repeatWeekly}
                  onChange={(e) => setRepeatWeekly(e.target.checked)}
                  className="rounded border-slate-300 dark:border-gray-600 dark:bg-gray-800 text-indigo-600 focus:ring-indigo-500"
                />
                Repeat weekly
              </label>
              {repeatWeekly && (
                <div className="flex items-center gap-2 pl-6">
                  <label className="text-sm text-slate-600 dark:text-gray-400">{t('session.weeks')}</label>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={52}
                    value={weeksText}
                    onChange={(e) => setWeeksText(e.target.value)}
                    onBlur={commitWeeks}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        commitWeeks();
                      }
                    }}
                    className="w-20 rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-700 px-3 py-1.5 text-sm dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <span className="text-xs text-slate-500 dark:text-gray-400">
                    creates {repeatWeeks} sessions, 7 days apart
                  </span>
                </div>
              )}
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-gray-300 mb-1">{t('common.duration')}</label>
            <div className="flex flex-wrap gap-2 mb-2">
              {DURATION_OPTIONS.map((mins) => (
                <button key={mins} type="button" onClick={() => { setDurationMode('preset'); setDuration(mins); }} className={`px-3 py-1.5 rounded-md text-sm font-medium border transition-colors ${durationMode === 'preset' && duration === mins ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white dark:bg-gray-900 text-slate-700 dark:text-gray-300 border-slate-300 dark:border-gray-600 hover:bg-slate-50 dark:hover:bg-gray-700'}`}>{mins}m</button>
              ))}
              <button type="button" onClick={() => setDurationMode('custom')} className={`px-3 py-1.5 rounded-md text-sm font-medium border transition-colors ${durationMode === 'custom' ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white dark:bg-gray-900 text-slate-700 dark:text-gray-300 border-slate-300 dark:border-gray-600 hover:bg-slate-50 dark:hover:bg-gray-700'}`}>{t('session.custom')}</button>
            </div>
            {durationMode === 'custom' && (
              <input type="number" min={15} step={5} value={customDuration} onChange={(e) => setCustomDuration(Math.max(15, parseInt(e.target.value) || 0))} className="w-full rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-700 px-3 py-2 text-sm dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-indigo-500" />
            )}
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-gray-300 mb-1">{t('common.status')}</label>
            <select value={status} onChange={(e) => setStatus(e.target.value as Session['status'])} className="w-full rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-700 px-3 py-2 text-sm dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-indigo-500">
              {isEditingCompleted && (
                <option value="completed" disabled>{t('common.completed')}</option>
              )}
              {statusOptions.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="flex items-center gap-2 text-sm font-medium text-slate-700 dark:text-gray-300 cursor-pointer">
              <input
                type="checkbox"
                checked={isAdditional}
                onChange={(e) => setIsAdditional(e.target.checked)}
                className="rounded border-slate-300 dark:border-gray-600 dark:bg-gray-800 text-indigo-600 focus:ring-indigo-500"
              />
              Additional / catch-up class
            </label>
            <p className="text-xs text-slate-500 dark:text-gray-400 mt-1">
              Mark classes outside the regular schedule (make-ups, extra sessions)
            </p>
            {isAdditional && catchUpStudent && (
              <div className="mt-2 rounded-lg border border-amber-200/70 bg-amber-50/60 p-2.5 dark:border-amber-800/40 dark:bg-amber-900/15">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300">
                  <TriangleAlert className="h-3.5 w-3.5" />
                  {pendingMaterials.length} pending catch-up reminder{pendingMaterials.length === 1 ? '' : 's'} for {catchUpStudent.name}
                </div>
                {pendingMaterials.length > 0 && (
                  <ul className="mt-1.5 space-y-1">
                    {pendingMaterials.slice(0, 4).map((item) => (
                      <li key={item.id} className="truncate text-[11px] text-slate-700 dark:text-gray-200">
                        • {item.material}
                      </li>
                    ))}
                    {pendingMaterials.length > 4 && (
                      <li className="text-[11px] text-amber-700 dark:text-amber-300">
                        +{pendingMaterials.length - 4} more
                      </li>
                    )}
                  </ul>
                )}
              </div>
            )}
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-gray-300 mb-1">{t('session.rateMode')}</label>
            <select value={rateMode} onChange={(e) => handleRateModeChange(e.target.value as Session['rateMode'])} className="w-full rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-700 px-3 py-2 text-sm dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-indigo-500">
              <option value="auto">{t('session.rateAuto')}</option>
              <option value="override">{t('session.rateOverride')}</option>
              <option value="flat">{t('session.rateFlat')}</option>
            </select>
          </div>

          {rateMode !== 'auto' && (
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-gray-300 mb-1">{t('session.rateValue')}</label>
              <input type="number" step="0.01" min="0" value={rateValue} onChange={(e) => setRateValue(e.target.value)} placeholder="0.00" className="w-full rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-700 px-3 py-2 text-sm dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-indigo-500" required />
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-gray-300 mb-1">{t('common.notes')}</label>
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} className="w-full rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-700 px-3 py-2 text-sm dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none" />
          </div>

          <div className="flex flex-col sm:flex-row gap-3 pt-2">
            <Button type="submit" variant="primary" className="flex-1">{isDraft ? t('session.saveDraft') : isEditing ? t('common.saveChanges') : t('session.saveSession')}</Button>
            {isEditing && onLogProgress && (session?.classId || session?.studentId) && (
              <Button type="button" variant="secondary" className="flex-1" onClick={() => setIsProgressLogOpen(true)}>{t('session.logProgress')}</Button>
            )}
            {isEditing && !isDraft && onMoveRequest && session && (
              <Button type="button" variant="secondary" className="flex-1" onClick={() => onMoveRequest(session)}>Move…</Button>
            )}
            {isEditing && <Button type="button" variant="danger" className="flex-1" onClick={handleDelete}>{t('common.delete')}</Button>}
            <Button type="button" variant="secondary" className="flex-1" onClick={onClose}>{t('common.cancel')}</Button>
          </div>
        </form>
      </div>

      {session && (
        <ProgressLogModal
          isOpen={isProgressLogOpen}
          onClose={() => setIsProgressLogOpen(false)}
          session={session}
          students={students}
          classes={classes}
          curricula={curricula}
          enrollments={enrollments}
          isCatchUpOverride={!classId && isAdditional}
          onSave={async (payloads) => {
            try {
              await onLogProgress?.(payloads);
              setIsProgressLogOpen(false);
            } catch {
              // The handler already toasted the error; keep the modal open
              // so the user can retry.
            }
          }}
        />
      )}
    </div>
  );
}
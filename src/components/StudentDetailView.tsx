import { useI18n } from '../i18n';
// src/components/StudentDetailView.tsx
import { useEffect, useMemo, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Edit3, Trash2 } from 'lucide-react';
import { useStudents } from '../hooks/useStudents';
import { useClasses } from '../hooks/useClasses';
import { useEnrollments } from '../hooks/useEnrollments';
import { useSessions } from '../hooks/useSessions';
import { usePayments } from '../hooks/usePayments';
import { usePreferences } from '../hooks/usePreferences';
import { useCurricula } from '../hooks/useCurricula';
import { useProgress } from '../hooks/useProgress';
import { useCatchUpMaterials } from '../hooks/useCatchUpMaterials';
import { SessionModal } from './SessionModal';
import {
  syncStudentLowBalanceReminder,
  clearStudentLowBalanceReminder,
  getPrepaidClassesRemaining,
  getStudentHourlyRate,
  PREPAID_TOP_UP_NOTE,
  PREPAID_ADJUSTMENT_NOTE,
  recordPrepaidBalanceCorrection,
} from '../utils/prepaid';
import { formatMoney } from '../utils/billing';
import type {
  Student,
  Class,
  Enrollment,
  Session,
  Payment,
  StudentCurriculum,
  CurriculumStatus,
} from '../types';

type CurriculumFilter = 'active' | 'paused' | 'completed' | 'all';
type ScheduleView = 'upcoming' | 'history';

type Tab = 'overview' | 'learning' | 'schedule' | 'billing';

function prepaidNoteDetail(notes: string | null | undefined): string {
  if (!notes) return '';
  const separator = ' — ';
  const index = notes.indexOf(separator);
  return index >= 0 ? notes.slice(index + separator.length) : '';
}

function curriculumStatusClass(status: CurriculumStatus): string {
  if (status === 'active') {
    return 'bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300';
  }
  if (status === 'paused') {
    return 'bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300';
  }
  return 'bg-slate-100 dark:bg-gray-700 text-slate-600 dark:text-gray-300';
}

const COLOR_OPTIONS = [
  '#6366f1',
  '#ef4444',
  '#f59e0b',
  '#10b981',
  '#3b82f6',
  '#8b5cf6',
  '#ec4899',
  '#14b8a6',
  '#64748b',
];

function getPaymentMethods(t: ReturnType<typeof useI18n>['t']): string[] {
  return [t('detail.payWechat'), t('detail.payAlipay'), t('detail.payCash'), t('detail.payBankTransfer'), t('detail.payOther')];
}

function formatDate(dateStr: string): string {
  if (!dateStr) return '';
  const [year, month, day] = dateStr.split('-');
  return `${year}-${month}-${day}`;
}

function todayStr(): string {
  return new Date().toISOString().split('T')[0];
}

function addOneMonth(dateStr: string): string {
  const d = new Date(dateStr);
  d.setMonth(d.getMonth() + 1);
  return d.toISOString().split('T')[0];
}

function getSessionCharge(session: Session): number {
  return session.totalCharge ?? 0;
}

function getEnrollmentRate(enrollment: Enrollment, student: Student): number {
  return enrollment.customRate ?? student.defaultRate ?? 0;
}

function statusBadge(status: Session['status'], t: ReturnType<typeof useI18n>['t']) {
  const styles: Record<Session['status'], string> = {
    scheduled: 'bg-slate-100 dark:bg-gray-800 text-slate-700 dark:text-gray-300',
    completed: 'bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300',
    moved: 'bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300',
    cancelled: 'bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-300',
    holiday: 'bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300',
  };
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${styles[status]}`}>
      {status === 'holiday' ? t('common.holiday') : t(`common.${status}` as Parameters<typeof t>[0])}
    </span>
  );
}

function paymentTypeLabel(type: Enrollment['paymentType'], t: ReturnType<typeof useI18n>['t']) {
  const labels: Record<Enrollment['paymentType'], string> = {
    prepaid: t('detail.typePrepaid'),
    monthly_advance: t('detail.typeMonthlyAdvance'),
    on_completion: t('detail.typeOnCompletion'),
  };
  return labels[type];
}

export function StudentDetailView() {
  const { t } = useI18n();
  const tabs = [
    { key: 'overview' as Tab, label: t('detail.tabOverview') },
    { key: 'learning' as Tab, label: t('detail.tabLearning') },
    { key: 'schedule' as Tab, label: t('detail.tabSchedule') },
    { key: 'billing' as Tab, label: t('detail.tabBilling') },
  ];
  const paymentMethods = getPaymentMethods(t);
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const { students, loading: studentsLoading, updateStudent, deleteStudent, fetchStudents } = useStudents();
  const { classes, loading: classesLoading } = useClasses();
  const { enrollments, loading: enrollmentsLoading, fetchEnrollments } = useEnrollments();
  const { sessions, loading: sessionsLoading, updateSession, deleteSession, addSession } = useSessions();
  const {
    payments,
    loading: paymentsLoading,
    fetchPayments,
    insertPayment,
    updatePayment,
    deletePayment,
  } = usePayments();
  const { preferences } = usePreferences();
  const currency = preferences.currency || '¥';
  const formatCurrency = (amount: number) => formatMoney(amount, currency);
  const { curricula, addCurriculum } = useCurricula();
  const { studentCurricula, classCurricula, lessonLogs, fetchStudentCurricula, fetchLessonLogs, addStudentCurriculum, updateStudentCurriculum } =
    useProgress();
  const { pendingMaterials, fetchPendingByStudent } = useCatchUpMaterials();

  // Assign / edit curriculum modal state
  const NEW_CURRICULUM_VALUE = '__new__';
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [editingCurriculum, setEditingCurriculum] = useState<StudentCurriculum | null>(null);
  const [assignCurriculumId, setAssignCurriculumId] = useState('');
  const [newCurriculumTitle, setNewCurriculumTitle] = useState('');
  const [newCurriculumSubject, setNewCurriculumSubject] = useState('');
  const [assignCurrentPosition, setAssignCurrentPosition] = useState('');
  const [assignNextUp, setAssignNextUp] = useState('');
  const [assignStatus, setAssignStatus] = useState<CurriculumStatus>('active');

  const [activeTab, setActiveTab] = useState<Tab>('overview');
  const [showColorPicker, setShowColorPicker] = useState(false);
  const [curriculumFilter, setCurriculumFilter] = useState<CurriculumFilter>('active');
  const [scheduleView, setScheduleView] = useState<ScheduleView>('upcoming');
  const [scheduleStatus, setScheduleStatus] = useState<Session['status'] | 'all'>('all');
  const [studentActionPending, setStudentActionPending] = useState(false);
  const [nameDraft, setNameDraft] = useState('');

  // Session modal state
  const [selectedSession, setSelectedSession] = useState<Session | undefined>();
  const [isSessionModalOpen, setIsSessionModalOpen] = useState(false);

  // Payment modal state
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [paymentEnrollmentId, setPaymentEnrollmentId] = useState('');
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentDate, setPaymentDate] = useState(todayStr());
  const [paymentMethod, setPaymentMethod] = useState(paymentMethods[0]);
  const [paymentNotes, setPaymentNotes] = useState('');

  // Prepaid top-up state
  const [topUpAmount, setTopUpAmount] = useState('');
  const [topUpPending, setTopUpPending] = useState(false);
  const [balanceEditorOpen, setBalanceEditorOpen] = useState(false);
  const [newBalance, setNewBalance] = useState('');
  const [adjustmentReason, setAdjustmentReason] = useState('');
  const [balanceSaving, setBalanceSaving] = useState(false);
  const [editingPayment, setEditingPayment] = useState<Payment | null>(null);
  const [paymentEditAmount, setPaymentEditAmount] = useState('');
  const [paymentEditDate, setPaymentEditDate] = useState('');
  const [paymentEditNote, setPaymentEditNote] = useState('');
  const [paymentSaving, setPaymentSaving] = useState(false);

  const student = useMemo(() => students.find((s) => s.id === id), [students, id]);
  const isPrepaidTracked = student ? student.prepaidBalance != null : false;
  const prepaidThreshold = student?.prepaidThreshold ?? preferences.lowBalanceThreshold;
  const prepaidRate = student ? getStudentHourlyRate(student, enrollments) : 0;
  const sessionsRemaining = student ? getPrepaidClassesRemaining(student, enrollments) : null;
  // The Prepaid tab only exists for tracked students; if tracking was removed
  // elsewhere while the tab was active, fall back to Overview.
  const visibleTab = activeTab;
  const studentEnrollments = useMemo(
    () => enrollments.filter((e) => e.studentId === id),
    [enrollments, id]
  );
  const enrollmentIds = useMemo(
    () => studentEnrollments.map((e) => e.id),
    [studentEnrollments]
  );
  const enrollmentIdsKey = enrollmentIds.join(',');

  useEffect(() => {
    if (student?.name) setNameDraft(student.name);
  }, [student?.id, student?.name]);

  useEffect(() => {
    if (!id) return;
    // The studentId branch pulls student-level payments (prepaid top-ups have
    // no enrollment); the enrollment branch covers class-based payments.
    fetchPayments(enrollmentIds.length > 0 ? enrollmentIds : undefined, id);
  }, [enrollmentIdsKey, enrollmentIds.length, enrollmentIds, id, fetchPayments]);

  const studentSessions = useMemo(() => {
    const classIds = new Set(studentEnrollments.map((e) => e.classId));
    return sessions
      .filter((s) => classIds.has(s.classId ?? '') || s.studentId === student?.id)
      .sort((a, b) => b.plannedDate.localeCompare(a.plannedDate) || a.plannedTime.localeCompare(b.plannedTime));
  }, [sessions, studentEnrollments, student]);

  const upcomingSessions = useMemo(
    () =>
      studentSessions.filter(
        (session) =>
          session.plannedDate >= todayStr() &&
          (session.status === 'scheduled' || session.status === 'moved')
      ),
    [studentSessions]
  );

  const scheduleSessions = useMemo(() => {
    const today = todayStr();
    return studentSessions.filter((session) => {
      const isUpcoming = session.plannedDate >= today && session.status !== 'cancelled' && session.status !== 'holiday';
      if (scheduleView === 'upcoming' && !isUpcoming) return false;
      if (scheduleView === 'history' && isUpcoming) return false;
      if (scheduleStatus !== 'all' && session.status !== scheduleStatus) return false;
      return true;
    });
  }, [studentSessions, scheduleView, scheduleStatus]);

  useEffect(() => {
    if (!id) return;
    fetchStudentCurricula(id);
    fetchLessonLogs({ studentId: id });
    fetchPendingByStudent(id);
  }, [id, fetchStudentCurricula, fetchLessonLogs, fetchPendingByStudent]);

  const getCurriculumTitle = (curriculumId: string): string =>
    curricula.find((c) => c.id === curriculumId)?.title ?? t('detail.unknownCurriculum');

  const studentCurriculaForStudent = useMemo(
    () => studentCurricula.filter((link) => link.studentId === id),
    [studentCurricula, id]
  );

  const classCurriculaForStudent = useMemo(() => {
    const enrolledClassIds = new Set(
      studentEnrollments.filter((enrollment) => enrollment.status === 'active').map((enrollment) => enrollment.classId)
    );
    return classCurricula.filter((link) => enrolledClassIds.has(link.classId));
  }, [classCurricula, studentEnrollments]);

  const matchesCurriculumFilter = (status: CurriculumStatus) =>
    curriculumFilter === 'all' || status === curriculumFilter;

  const filteredStudentCurricula = studentCurriculaForStudent.filter((link) =>
    matchesCurriculumFilter(link.status)
  );
  const filteredClassCurricula = classCurriculaForStudent.filter((link) =>
    matchesCurriculumFilter(link.status)
  );

  const recentLessonLogs = useMemo(
    () =>
      lessonLogs
        .filter((l) => l.studentId === id)
        .slice(0, 8),
    [lessonLogs, id]
  );

  const getClass = (classId: string | undefined): Class | undefined =>
    classId ? classes.find((c) => c.id === classId) : undefined;

  const getSessionLabel = (session: Session): string => {
    if (session.classId) return getClass(session.classId)?.name ?? t('detail.class');
    return t('detail.individual');
  };

  const handleUpdateStudent = async (updates: Partial<Student>) => {
    if (!student) return;
    try {
      await updateStudent(student.id, updates);
      toast.success(t('detail.studentUpdated'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('detail.failedUpdateStudent'));
    }
  };

  const handleArchiveToggle = async () => {
    if (!student) return;
    setStudentActionPending(true);
    try {
      const archived = !student.archivedAt;
      await updateStudent(student.id, { archivedAt: archived ? new Date().toISOString() : null });
      toast.success(archived ? `${student.name} archived` : `${student.name} restored`);
      if (archived) navigate('/students');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('detail.failedUpdateStudent'));
    } finally {
      setStudentActionPending(false);
    }
  };

  const handleDeleteStudent = async () => {
    if (!student) return;
    if (
      !confirm(
        `Permanently delete ${student.name}?\n\nStudents with session history cannot be deleted. Archive them instead to keep billing history intact.`
      )
    ) {
      return;
    }
    setStudentActionPending(true);
    try {
      await deleteStudent(student.id);
      toast.success(`${student.name} deleted`);
      navigate('/students');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('detail.failedDeleteStudent'));
    } finally {
      setStudentActionPending(false);
    }
  };

  const openPaymentModal = (enrollmentId?: string) => {
    setPaymentEnrollmentId(enrollmentId || studentEnrollments[0]?.id || '');
    setPaymentAmount('');
    setPaymentDate(todayStr());
    setPaymentMethod(paymentMethods[0]);
    setPaymentNotes('');
    setPaymentModalOpen(true);
  };

  const handleAddPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentEnrollmentId) return;

    const amount = parseFloat(paymentAmount);
    if (isNaN(amount) || amount <= 0) {
      toast.error(t('detail.invalidAmount'));
      return;
    }

    try {
      await insertPayment({
        enrollmentId: paymentEnrollmentId,
        studentId: student?.id ?? null,
        amount,
        paymentDate,
        paymentMethod,
        notes: paymentNotes.trim(),
      });

      toast.success(t('detail.paymentRecorded'));
      setPaymentModalOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('detail.failedRecordPayment'));
    }
  };

  const handlePrepaidTopUp = async () => {
    if (!student) return;
    const amount = parseFloat(topUpAmount);
    if (isNaN(amount) || amount <= 0) {
      toast.error(t('detail.invalidTopUp'));
      return;
    }

    setTopUpPending(true);
    try {
      const newBalance = (student.prepaidBalance ?? 0) + amount;
      await updateStudent(student.id, { prepaidBalance: newBalance });
      await insertPayment({
        enrollmentId: '',
        studentId: student.id,
        amount,
        paymentDate: todayStr(),
        paymentMethod: t('detail.payOther'),
        notes: PREPAID_TOP_UP_NOTE,
      });
      await syncStudentLowBalanceReminder({ ...student, prepaidBalance: newBalance }, newBalance);
      setTopUpAmount('');
      toast.success(`Prepaid balance topped up by ${formatMoney(amount, currency)}`);
      await fetchPayments(enrollmentIds.length > 0 ? enrollmentIds : undefined, student.id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('detail.failedTopUp'));
    } finally {
      setTopUpPending(false);
    }
  };

  const openBalanceEditor = () => {
    if (!student) return;
    setNewBalance(String(student.prepaidBalance ?? 0));
    setAdjustmentReason('');
    setBalanceEditorOpen(true);
  };

  const handleBalanceSave = async () => {
    if (!student) return;
    const nextBalance = Number(newBalance);
    if (newBalance.trim() === '' || !Number.isFinite(nextBalance) || nextBalance < 0) {
      toast.error(t('detail.invalidBalance'));
      return;
    }

    const delta = Math.round((nextBalance - (student.prepaidBalance ?? 0)) * 100) / 100;
    if (delta === 0) {
      setBalanceEditorOpen(false);
      return;
    }

    setBalanceSaving(true);
    try {
      const applied = await recordPrepaidBalanceCorrection(
        student.id,
        delta,
        adjustmentReason.trim() || undefined
      );
      if (!applied) throw new Error(t('detail.failedBalanceCorrection'));
      await fetchStudents();
      await syncStudentLowBalanceReminder({ ...student, prepaidBalance: nextBalance }, nextBalance);
      await fetchPayments(enrollmentIds.length > 0 ? enrollmentIds : undefined, student.id);
      setBalanceEditorOpen(false);
      toast.success(`Balance set to ${formatCurrency(nextBalance)}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('detail.failedUpdateBalance'));
    } finally {
      setBalanceSaving(false);
    }
  };

  const handleRemovePrepaid = async () => {
    if (!student) return;
    if (
      !confirm(
        `Remove prepaid tracking for ${student.name}?\n\nThe balance and alert threshold will be cleared. This cannot be undone.`
      )
    ) {
      return;
    }

    setBalanceSaving(true);
    try {
      await updateStudent(student.id, { prepaidBalance: null, prepaidThreshold: null });
      await clearStudentLowBalanceReminder(student.id);
      setBalanceEditorOpen(false);
      toast.success(t('detail.trackingRemoved'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('detail.failedRemoveTracking'));
    } finally {
      setBalanceSaving(false);
    }
  };

  const openPaymentEditor = (payment: Payment) => {
    setEditingPayment(payment);
    setPaymentEditAmount(String(payment.amount));
    setPaymentEditDate(payment.paymentDate);
    setPaymentEditNote(prepaidNoteDetail(payment.notes));
  };

  const handlePaymentSave = async () => {
    if (!student || !editingPayment) return;
    const amount = Number(paymentEditAmount);
    if (!Number.isFinite(amount) || amount === 0) {
      toast.error(t('detail.nonZeroAmount'));
      return;
    }
    if (!paymentEditDate) {
      toast.error('Choose a date');
      return;
    }

    const isAdjustment = editingPayment.notes?.startsWith(PREPAID_ADJUSTMENT_NOTE);
    if (!isAdjustment && amount <= 0) {
      toast.error(t('detail.topUpPositive'));
      return;
    }

    const nextBalance =
      Math.round(((student.prepaidBalance ?? 0) + (amount - editingPayment.amount)) * 100) / 100;
    if (
      nextBalance < 0 &&
      !confirm(
        `This would make ${student.name}'s balance ${formatCurrency(nextBalance)} because some of this entry has already been used. Continue?`
      )
    ) {
      return;
    }

    const prefix = isAdjustment ? PREPAID_ADJUSTMENT_NOTE : PREPAID_TOP_UP_NOTE;
    const detail = paymentEditNote.trim();
    setPaymentSaving(true);
    try {
      await updatePayment(editingPayment.id, {
        amount,
        paymentDate: paymentEditDate,
        notes: detail ? `${prefix} — ${detail}` : prefix,
      });
      await updateStudent(student.id, { prepaidBalance: nextBalance });
      await syncStudentLowBalanceReminder({ ...student, prepaidBalance: nextBalance }, nextBalance);
      await fetchPayments(enrollmentIds.length > 0 ? enrollmentIds : undefined, student.id);
      setEditingPayment(null);
      toast.success(t('detail.historyUpdated'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('detail.failedUpdateHistory'));
    } finally {
      setPaymentSaving(false);
    }
  };

  const handlePaymentDelete = async (payment: Payment) => {
    if (!student) return;
    const isAdjustment = payment.notes?.startsWith(PREPAID_ADJUSTMENT_NOTE);
    const label = isAdjustment ? 'adjustment' : 'top-up';
    const nextBalance =
      Math.round(((student.prepaidBalance ?? 0) - payment.amount) * 100) / 100;
    const warning =
      nextBalance < 0
        ? `\n\nThis would make ${student.name}'s balance ${formatCurrency(nextBalance)} because some of this entry has already been used. Continue?`
        : '';

    if (!confirm(`Delete this ${label} of ${formatMoney(Math.abs(payment.amount), currency)}?${warning}`)) {
      return;
    }

    setPaymentSaving(true);
    try {
      await deletePayment(payment.id);
      await updateStudent(student.id, { prepaidBalance: nextBalance });
      await syncStudentLowBalanceReminder({ ...student, prepaidBalance: nextBalance }, nextBalance);
      await fetchPayments(enrollmentIds.length > 0 ? enrollmentIds : undefined, student.id);
      toast.success(t('detail.historyDeleted'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('detail.failedDeleteHistory'));
    } finally {
      setPaymentSaving(false);
    }
  };

  // Compact ledger: top-ups from ck_payments, deductions from completed
  // sessions flagged prepaid_deducted. Newest first.
  const prepaidHistory = useMemo(() => {
    if (!student) return [];
    const paymentEntries = payments
      .filter(
        (payment) =>
          payment.studentId === student.id &&
          !payment.enrollmentId &&
          (payment.notes === PREPAID_TOP_UP_NOTE ||
            payment.notes?.startsWith(`${PREPAID_TOP_UP_NOTE} — `) ||
            payment.notes?.startsWith(PREPAID_ADJUSTMENT_NOTE))
      )
      .map((payment) => ({
        id: payment.id,
        date: payment.paymentDate,
        amount: payment.amount,
        label: payment.notes?.startsWith(PREPAID_ADJUSTMENT_NOTE)
          ? t('detail.adjustment')
          : t('detail.topUpLabel'),
        detail: prepaidNoteDetail(payment.notes),
        payment,
      }));
    const deductionEntries = studentSessions
      .filter(
        (session) =>
          session.studentId === student.id &&
          session.prepaidDeducted &&
          session.status === 'completed' &&
          session.totalCharge != null
      )
      .map((session) => ({
        id: session.id,
        date: session.actualDate ?? session.plannedDate,
        amount: -(session.totalCharge ?? 0),
        label: t('detail.sessionDeduction'),
        detail: '',
        payment: undefined as Payment | undefined,
      }));
    return [...paymentEntries, ...deductionEntries].sort((a, b) => b.date.localeCompare(a.date));
  }, [student, payments, studentSessions, t]);

  // 1-on-1 payments link via student_id with no enrollment. Wallet movements
  // are shown in the prepaid ledger instead of here.
  const soloPayments = useMemo(
    () =>
      payments.filter((payment) => {
        if (payment.studentId !== student?.id || payment.enrollmentId) return false;
        const notes = payment.notes ?? '';
        return !(
          notes === PREPAID_TOP_UP_NOTE ||
          notes.startsWith(`${PREPAID_TOP_UP_NOTE} — `) ||
          notes.startsWith(PREPAID_ADJUSTMENT_NOTE)
        );
      }),
    [payments, student]
  );

  const openSessionModal = (session?: Session) => {
    setSelectedSession(session);
    setIsSessionModalOpen(true);
  };

  const openAssignModal = () => {
    const unassigned = curricula.find(
      (c) => !studentCurricula.some((sc) => sc.curriculumId === c.id)
    );
    setEditingCurriculum(null);
    // Empty library defaults to the "create new curriculum" path.
    setAssignCurriculumId(unassigned?.id ?? (curricula.length === 0 ? NEW_CURRICULUM_VALUE : ''));
    setNewCurriculumTitle('');
    setNewCurriculumSubject('');
    setAssignCurrentPosition('');
    setAssignNextUp('');
    setAssignStatus('active');
    setAssignModalOpen(true);
  };

  const openEditCurriculum = (sc: StudentCurriculum) => {
    setEditingCurriculum(sc);
    setAssignCurriculumId(sc.curriculumId);
    setNewCurriculumTitle('');
    setNewCurriculumSubject('');
    setAssignCurrentPosition(sc.currentPosition ?? '');
    setAssignNextUp(sc.nextUp ?? '');
    setAssignStatus(sc.status);
    setAssignModalOpen(true);
  };

  const handleAssignSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCurriculum && !assignCurriculumId) {
      toast.error(t('detail.pickCurriculum'));
      return;
    }
    try {
      if (editingCurriculum) {
        await updateStudentCurriculum(editingCurriculum.id, {
          currentPosition: assignCurrentPosition.trim() || undefined,
          nextUp: assignNextUp.trim() || undefined,
          status: assignStatus,
        });
        toast.success(t('detail.curriculumUpdated'));
      } else {
        let curriculumId = assignCurriculumId;
        if (assignCurriculumId === NEW_CURRICULUM_VALUE) {
          if (!newCurriculumTitle.trim()) {
            toast.error(t('detail.enterCurriculumTitle'));
            return;
          }
          const existing = curricula.find(
            (c) => c.title.trim().toLowerCase() === newCurriculumTitle.trim().toLowerCase()
          );
          if (existing) {
            // Title already exists — select that curriculum instead of duplicating it.
            curriculumId = existing.id;
          } else {
            const created = await addCurriculum({
              title: newCurriculumTitle.trim(),
              subject: newCurriculumSubject.trim() || undefined,
            });
            curriculumId = created.id;
          }
        }
        await addStudentCurriculum({
          studentId: student!.id,
          curriculumId,
          currentPosition: assignCurrentPosition.trim() || undefined,
          nextUp: assignNextUp.trim() || undefined,
          status: assignStatus,
        });
        toast.success(t('detail.curriculumAssigned'));
      }
      setAssignModalOpen(false);
      await fetchStudentCurricula(student!.id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('detail.failedSaveCurriculum'));
    }
  };

  const handleSessionUpdate = async (sessionId: string, updates: Partial<Session>) => {
    try {
      await updateSession(sessionId, updates);
      await fetchEnrollments();
      toast.success(t('detail.sessionUpdated'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('detail.failedUpdateSession'));
    }
  };

  const handleSessionSave = async (
    session: Omit<Session, 'id' | 'userId' | 'createdAt'> | Array<Omit<Session, 'id' | 'userId' | 'createdAt'>>
  ) => {
    try {
      // Non-draft modal only ever saves one session; array is defensive.
      const items = Array.isArray(session) ? session : [session];
      for (const item of items) {
        await addSession(item);
      }
      await fetchEnrollments();
      toast.success(items.length > 1 ? `${items.length} sessions created` : t('detail.sessionCreated'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('detail.failedCreateSession'));
    }
  };

  const handleSessionDelete = async (sessionId: string) => {
    try {
      await deleteSession(sessionId);
      toast.success(t('detail.sessionDeleted'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('detail.failedDeleteSession'));
    }
  };

  if (studentsLoading || classesLoading || enrollmentsLoading || sessionsLoading || paymentsLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-slate-500 dark:text-gray-400">Loading...</div>
      </div>
    );
  }

  if (!student) {
    return (
      <div className="flex flex-col items-center justify-center h-64 gap-4">
        <div className="text-slate-500 dark:text-gray-400">{t('detail.studentNotFound')}</div>
        <button
          onClick={() => navigate('/students')}
          className="bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium px-4 py-2 rounded-lg transition-colors"
        >
          Back to Students
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-3">
            <button
              onClick={() => navigate('/students')}
              className="text-slate-500 hover:text-slate-700 dark:text-gray-400 dark:hover:text-gray-200 text-sm"
            >
              ← Back
            </button>
            {student.archivedAt && (
              <span className="rounded-full bg-slate-100 dark:bg-gray-700 px-2 py-0.5 text-xs font-medium text-slate-600 dark:text-gray-300">
                Archived
              </span>
            )}
          </div>

          <div className="mt-3 flex items-center gap-3">
            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => setShowColorPicker((value) => !value)}
                className="w-10 h-10 rounded-full border-2 border-white dark:border-gray-800 shadow-sm ring-2 ring-slate-200 dark:ring-gray-600"
                style={{ backgroundColor: student.color || '#6366f1' }}
                aria-label={t('detail.changeColor')}
              />
              {showColorPicker && (
                <div className="absolute top-12 left-0 z-20 bg-white dark:bg-gray-800 rounded-lg shadow-lg border border-slate-200 dark:border-gray-700 p-2 flex flex-wrap gap-2 w-40">
                  {COLOR_OPTIONS.map((color) => (
                    <button
                      key={color}
                      type="button"
                      onClick={() => {
                        handleUpdateStudent({ color });
                        setShowColorPicker(false);
                      }}
                      className="w-6 h-6 rounded-full border border-slate-200 dark:border-gray-600"
                      style={{ backgroundColor: color }}
                      aria-label={`Select color ${color}`}
                    />
                  ))}
                </div>
              )}
            </div>

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={nameDraft}
                  onChange={(event) => setNameDraft(event.target.value)}
                  className="text-2xl font-bold text-slate-900 dark:text-gray-100 bg-transparent border-b border-transparent hover:border-slate-300 dark:hover:border-gray-600 focus:border-[var(--accent)] focus:outline-none px-1 min-w-0"
                  aria-label={t('detail.studentName')}
                />
                {nameDraft.trim() && nameDraft.trim() !== student.name && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleUpdateStudent({ name: nameDraft.trim() })}
                      className="rounded-lg bg-[var(--accent)] text-white px-3 py-1 text-xs font-medium"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setNameDraft(student.name)}
                      className="rounded-lg border border-slate-300 dark:border-gray-600 px-3 py-1 text-xs font-medium text-slate-600 dark:text-gray-300"
                    >
                      Cancel
                    </button>
                  </>
                )}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-gray-400">
                {student.familyGroup && <span>Family: {student.familyGroup}</span>}
                {student.isGroupOnly && <span>{t('detail.groupClassStudent')}</span>}
                {isPrepaidTracked && <span>{t('detail.prepaidWallet')}</span>}
                <span>Rate: {formatCurrency(student.defaultRate)}/hr</span>
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => openSessionModal()}
            className="rounded-lg bg-[var(--accent)] text-white px-3 py-2 text-sm font-medium hover:opacity-90"
          >
            Add session
          </button>
          {isPrepaidTracked && (
            <button
              type="button"
              onClick={() => setActiveTab('billing')}
              className="rounded-lg border border-slate-300 dark:border-gray-600 px-3 py-2 text-sm font-medium text-slate-700 dark:text-gray-200 hover:bg-slate-50 dark:hover:bg-gray-700"
            >
              Top up
            </button>
          )}
          <button
            type="button"
            onClick={handleArchiveToggle}
            disabled={studentActionPending}
            className="rounded-lg border border-slate-300 dark:border-gray-600 px-3 py-2 text-sm font-medium text-slate-700 dark:text-gray-200 hover:bg-slate-50 dark:hover:bg-gray-700 disabled:opacity-50"
          >
            {student.archivedAt ? t('detail.restore') : t('detail.archive')}
          </button>
          <button
            type="button"
            onClick={handleDeleteStudent}
            disabled={studentActionPending}
            className="rounded-lg border border-red-200 dark:border-red-900 px-3 py-2 text-sm font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 disabled:opacity-50"
          >
            Delete
          </button>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-2">
        <div className="flex gap-2 overflow-x-auto whitespace-nowrap pb-1">
          {tabs.map((tab) => (
            <button
              key={tab.key}
              onClick={() => setActiveTab(tab.key)}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors shrink-0 ${
                visibleTab === tab.key
                  ? 'bg-[var(--accent)] text-white'
                  : 'text-slate-600 dark:text-gray-400 hover:bg-slate-50 dark:hover:bg-gray-700'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Overview */}
      {visibleTab === 'overview' && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-slate-200 dark:border-gray-700 p-6">
            <h2 className="text-lg font-semibold text-slate-800 dark:text-gray-100 mb-4">{t('detail.profile')}</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-gray-300 mb-1">{t('detail.contact')}</label>
                <input
                  type="text"
                  defaultValue={student.contact}
                  onBlur={(e) => handleUpdateStudent({ contact: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-slate-900 dark:text-gray-100 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-gray-300 mb-1">{t('detail.defaultRate')}</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  defaultValue={student.defaultRate}
                  onBlur={(e) => {
                    const value = parseFloat(e.target.value);
                    if (!isNaN(value)) handleUpdateStudent({ defaultRate: value });
                  }}
                  className="w-full rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-slate-900 dark:text-gray-100 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-gray-300 mb-1">{t('detail.timezone')}</label>
                <input
                  type="text"
                  defaultValue={student.timezone}
                  onBlur={(e) => handleUpdateStudent({ timezone: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-slate-900 dark:text-gray-100 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-gray-300 mb-1">{t('common.notes')}</label>
                <input
                  type="text"
                  defaultValue={student.notes}
                  onBlur={(e) => handleUpdateStudent({ notes: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-slate-900 dark:text-gray-100 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>
          </div>

          <div className="bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-slate-200 dark:border-gray-700 p-6">
            <h2 className="text-lg font-semibold text-slate-800 dark:text-gray-100 mb-4">{t('detail.enrollments')}</h2>
            {studentEnrollments.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-gray-400">{t('detail.noEnrollments')}</p>
            ) : (
              <div className="space-y-4">
                {studentEnrollments.map((enrollment) => {
                  const cls = getClass(enrollment.classId);
                  const rate = getEnrollmentRate(enrollment, student);
                  return (
                    <div
                      key={enrollment.id}
                      className="border border-slate-200 dark:border-gray-700 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4"
                    >
                      <div>
                        <div className="font-medium text-slate-900 dark:text-gray-100">{cls?.name || t('detail.unknownClass')}</div>
                        <div className="text-sm text-slate-500 dark:text-gray-400 mt-1">
                          {paymentTypeLabel(enrollment.paymentType, t)} • {t('detail.rateLabel')} {formatCurrency(rate)}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                            enrollment.status === 'active'
                              ? 'bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300'
                              : enrollment.status === 'paused'
                              ? 'bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300'
                              : 'bg-slate-100 dark:bg-gray-800 text-slate-700 dark:text-gray-300'
                          }`}
                        >
                          {enrollment.status}
                        </span>
                        <button
                          onClick={() => setActiveTab('billing')}
                          className="text-sm text-indigo-600 hover:text-indigo-700 dark:text-indigo-400 dark:hover:text-indigo-300 px-2 py-1 rounded hover:bg-indigo-50 dark:hover:bg-indigo-900/30 transition-colors"
                        >
                          Payments
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {upcomingSessions.length > 0 && (
            <div className="bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-slate-200 dark:border-gray-700 p-6">
              <h2 className="text-lg font-semibold text-slate-800 dark:text-gray-100 mb-4">{t('detail.upNext')}</h2>
              <div className="space-y-3">
                {upcomingSessions.slice(0, 3).map((session) => (
                  <button
                    key={session.id}
                    onClick={() => openSessionModal(session)}
                    className="w-full text-left border border-slate-200 dark:border-gray-700 rounded-lg p-3 hover:bg-slate-50 dark:hover:bg-gray-700 transition-colors"
                  >
                    <div className="flex items-center justify-between">
                      <div className="font-medium text-slate-900 dark:text-gray-100">
                        {formatDate(session.plannedDate)} {session.plannedTime}
                      </div>
                      {statusBadge(session.status, t)}
                    </div>
                    <div className="text-sm text-slate-500 dark:text-gray-400 mt-1">
                      {getSessionLabel(session)} • {session.durationMinutes}m
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Learning */}
      {visibleTab === 'learning' && (
        <div className="space-y-6">
          <div className="rounded-2xl border border-amber-200/80 dark:border-amber-800/40 bg-gradient-to-br from-amber-50 via-white to-white dark:from-amber-900/20 dark:via-gray-800 dark:to-gray-800 p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">{t('detail.catchUpReminders')}</h2>
                <p className="mt-1 max-w-xl text-xs text-slate-600 dark:text-gray-400">
                  {t('detail.catchUpHint')}
                </p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <span className="sr-only">{t('detail.enableCatchUp')}</span>
                <input
                  type="checkbox"
                  checked={Boolean(student?.catchUpTrackingEnabled)}
                  onChange={(event) => handleUpdateStudent({ catchUpTrackingEnabled: event.target.checked })}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-amber-100 dark:peer-focus:ring-amber-900/40 rounded-full peer dark:bg-gray-600 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all dark:border-gray-600 peer-checked:bg-amber-500"></div>
              </label>
            </div>
            {student?.catchUpTrackingEnabled && (
              <div className="mt-4 border-t border-amber-200/70 dark:border-amber-800/40 pt-3">
                <h3 className="text-[11px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-300">
                  Pending material
                </h3>
                {pendingMaterials.length === 0 ? (
                  <p className="mt-2 text-xs text-slate-500 dark:text-gray-400">
                    Nothing to catch up on. Missed group-class material will appear here.
                  </p>
                ) : (
                  <ul className="mt-2 space-y-2">
                    {pendingMaterials.map((item) => (
                      <li
                        key={item.id}
                        className="rounded-lg border-l-2 border-amber-400 bg-white/80 dark:bg-gray-800/80 px-3 py-2 shadow-sm"
                      >
                        <p className="text-sm text-slate-800 dark:text-gray-100">{item.material}</p>
                        <p className="mt-1 text-[11px] text-slate-500 dark:text-gray-400">
                          {item.classId ? classes.find((c) => c.id === item.classId)?.name ?? t('detail.groupClass') : t('detail.groupClass')}
                          {item.sourceDate && ` · ${formatDate(item.sourceDate)}`}
                          {item.curriculumId && ` · ${getCurriculumTitle(item.curriculumId)}`}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>

          <div className="bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-slate-200 dark:border-gray-700 p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <h2 className="text-lg font-semibold text-slate-800 dark:text-gray-100">{t('detail.tabLearning')}</h2>
              <button
                onClick={openAssignModal}
                className="bg-[var(--accent)] hover:opacity-90 text-white text-sm font-medium px-3 py-1.5 rounded-lg transition-opacity"
              >
                + Assign Curriculum
              </button>
            </div>
            <div className="flex flex-wrap gap-2 mb-4">
              {(['active', 'paused', 'completed', 'all'] as CurriculumFilter[]).map((filter) => (
                <button
                  key={filter}
                  type="button"
                  onClick={() => setCurriculumFilter(filter)}
                  className={`rounded-full px-3 py-1 text-xs font-medium capitalize border transition-colors ${
                    curriculumFilter === filter
                      ? 'bg-[var(--accent)] text-white border-transparent'
                      : 'border-slate-200 dark:border-gray-600 text-slate-600 dark:text-gray-300'
                  }`}
                >
                  {filter}
                </button>
              ))}
            </div>
            {filteredStudentCurricula.length === 0 && filteredClassCurricula.length === 0 ? (
              <div className="text-center py-6">
                <p className="text-sm text-slate-500 dark:text-gray-400 mb-3">
                  No {curriculumFilter === 'all' ? '' : curriculumFilter} curricula yet.
                </p>
                <button
                  onClick={openAssignModal}
                  className="bg-[var(--accent)] hover:opacity-90 text-white text-sm font-medium px-4 py-2 rounded-lg transition-opacity"
                >
                  Assign curriculum
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                {filteredClassCurricula.map((cc) => (
                  <div key={cc.id} className="border border-slate-200 dark:border-gray-700 rounded-lg p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <span className="font-medium text-slate-900 dark:text-gray-100">
                          {getCurriculumTitle(cc.curriculumId)}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-xs font-medium capitalize ${curriculumStatusClass(cc.status)}`}
                        >
                          {cc.status}
                        </span>
                      </div>
                      <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300">
                        Group · {getClass(cc.classId)?.name ?? t('detail.class')}
                      </span>
                    </div>
                    <div className="text-sm text-slate-600 dark:text-gray-300 mt-1">
                      {cc.currentPosition ?? '—'}
                      {cc.nextUp && <span className="text-slate-400 dark:text-gray-500"> → {cc.nextUp}</span>}
                    </div>
                    <p className="mt-1 text-[11px] text-slate-400 dark:text-gray-500">
                      Managed in the class curriculum
                    </p>
                  </div>
                ))}
                {filteredStudentCurricula.map((sc) => (
                  <div key={sc.id} className="border border-slate-200 dark:border-gray-700 rounded-lg p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <span className="font-medium text-slate-900 dark:text-gray-100">
                          {getCurriculumTitle(sc.curriculumId)}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-xs font-medium capitalize ${curriculumStatusClass(sc.status)}`}
                        >
                          {sc.status}
                        </span>
                      </div>
                      <span className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300">
                          Individual
                        </span>
                        <button
                          onClick={() => openEditCurriculum(sc)}
                          className="text-xs text-[var(--accent)] hover:underline px-2 py-1 rounded"
                        >
                          Edit
                        </button>
                      </span>
                    </div>
                    <div className="text-sm text-slate-600 dark:text-gray-300 mt-1">
                      {sc.currentPosition ?? '—'}
                      {sc.nextUp && <span className="text-slate-400 dark:text-gray-500"> → {sc.nextUp}</span>}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-slate-200 dark:border-gray-700 p-6">
            <h2 className="text-lg font-semibold text-slate-800 dark:text-gray-100 mb-4">{t('detail.recentLogs')}</h2>
            {recentLessonLogs.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-gray-400">{t('detail.noProgressLogged')}</p>
            ) : (
              <ul className="space-y-2">
                {recentLessonLogs.map((log) => (
                  <li key={log.id} className="border border-slate-200 dark:border-gray-700 rounded-lg p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-slate-900 dark:text-gray-100">
                        {getCurriculumTitle(log.curriculumId)}
                      </span>
                      <span className="text-xs text-slate-500 dark:text-gray-400">
                        {formatDate(log.createdAt.slice(0, 10))}
                      </span>
                    </div>
                    <div className="text-sm text-slate-600 dark:text-gray-300 mt-1">
                      Covered: {log.covered}
                      {log.nextUp && <span> · Next: {log.nextUp}</span>}
                    </div>
                    <span
                      className={`inline-block mt-1.5 px-2 py-0.5 rounded-full text-xs font-medium ${
                        log.progressType === 'group'
                          ? 'bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300'
                          : 'bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300'
                      }`}
                    >
                      {log.progressType === 'group' ? t('detail.group') : t('detail.individual')}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* Schedule */}
      {visibleTab === 'schedule' && (
        <div className="bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-slate-200 dark:border-gray-700 p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <h2 className="text-lg font-semibold text-slate-800 dark:text-gray-100">{t('detail.tabSchedule')}</h2>
            <button
              onClick={() => openSessionModal()}
              className="bg-[var(--accent)] hover:opacity-90 text-white text-sm font-medium px-3 py-1.5 rounded-lg transition-opacity"
            >
              + Add Session
            </button>
          </div>

          <div className="mb-4 space-y-2">
            <div className="flex gap-2">
              {(['upcoming', 'history'] as ScheduleView[]).map((view) => (
                <button
                  key={view}
                  type="button"
                  onClick={() => setScheduleView(view)}
                  className={`rounded-full px-3 py-1 text-xs font-medium capitalize border transition-colors ${
                    scheduleView === view
                      ? 'bg-[var(--accent)] text-white border-transparent'
                      : 'border-slate-200 dark:border-gray-600 text-slate-600 dark:text-gray-300'
                  }`}
                >
                  {view}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              {(['all', 'scheduled', 'completed', 'moved', 'cancelled', 'holiday'] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => setScheduleStatus(status)}
                  className={`rounded-full px-2.5 py-1 text-xs font-medium capitalize border transition-colors ${
                    scheduleStatus === status
                      ? 'bg-slate-800 text-white border-transparent dark:bg-gray-200 dark:text-gray-900'
                      : 'border-slate-200 dark:border-gray-600 text-slate-500 dark:text-gray-400'
                  }`}
                >
                  {status}
                </button>
              ))}
            </div>
          </div>

          {scheduleSessions.length === 0 ? (
            <p className="text-slate-500 dark:text-gray-400 text-sm">{t('detail.noMatchingSessions')}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead className="bg-slate-50 dark:bg-gray-900/50 text-slate-600 dark:text-gray-400">
                  <tr>
                    <th className="px-4 py-2 text-left font-medium">{t('common.date')}</th>
                    <th className="px-4 py-2 text-left font-medium">{t('common.time')}</th>
                    <th className="px-4 py-2 text-left font-medium">{t('detail.class')}</th>
                    <th className="px-4 py-2 text-left font-medium">{t('common.duration')}</th>
                    <th className="px-4 py-2 text-left font-medium">{t('common.status')}</th>
                    <th className="px-4 py-2 text-right font-medium">{t('detail.charge')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-gray-700 text-slate-900 dark:text-gray-100">
                  {scheduleSessions.map((session) => (
                    <tr
                      key={session.id}
                      onClick={() => openSessionModal(session)}
                      className="hover:bg-slate-50 dark:hover:bg-gray-700 cursor-pointer"
                    >
                      <td className="px-4 py-3 whitespace-nowrap">{formatDate(session.plannedDate)}</td>
                      <td className="px-4 py-3 whitespace-nowrap">{session.plannedTime}</td>
                      <td className="px-4 py-3 whitespace-nowrap">{getSessionLabel(session)}</td>
                      <td className="px-4 py-3 whitespace-nowrap">{session.durationMinutes}m</td>
                      <td className="px-4 py-3 whitespace-nowrap">{statusBadge(session.status, t)}</td>
                      <td className="px-4 py-3 whitespace-nowrap text-right">
                        {session.totalCharge != null ? formatCurrency(session.totalCharge) : '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Payments */}
      {/* Prepaid */}
      {visibleTab === 'billing' && student && isPrepaidTracked && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-slate-200 dark:border-gray-700 p-6">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div>
                <h2 className="text-lg font-semibold text-slate-800 dark:text-gray-100">{t('detail.prepaidBalance')}</h2>
                <p
                  className={`text-3xl font-bold mt-2 ${
                    (student.prepaidBalance ?? 0) <= prepaidThreshold
                      ? 'text-red-600 dark:text-red-400'
                      : 'text-slate-900 dark:text-white'
                  }`}
                >
                  {formatMoney(student.prepaidBalance ?? 0, currency)}
                </p>
                <p className="text-xs text-slate-500 dark:text-gray-400 mt-1">
                  {t('detail.alertThreshold')} {formatMoney(prepaidThreshold, currency)}
                  {student.prepaidThreshold == null && ` ${t('detail.globalDefault')}`}
                </p>
                <p className="text-xs text-slate-500 dark:text-gray-400 mt-1">
                  {sessionsRemaining == null
                    ? t('detail.setRateHint')
                    : t(sessionsRemaining === 1 ? 'detail.sessionsRemainingOne' : 'detail.sessionsRemainingMany', {
                        count: sessionsRemaining,
                        rate: formatCurrency(prepaidRate),
                      })}
                </p>
              </div>
              <div className="flex flex-col gap-2">
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={topUpAmount}
                    onChange={(e) => setTopUpAmount(e.target.value)}
                    placeholder={t('detail.amountCurrency', { currency })}
                    className="w-full sm:w-36 rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-700 px-3 py-2 text-sm dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <button
                    type="button"
                    onClick={handlePrepaidTopUp}
                    disabled={topUpPending}
                    className="bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-medium px-4 py-2 rounded-lg transition-colors"
                  >
                    {topUpPending ? t('common.saving') : t('detail.topUp')}
                  </button>
                </div>
                <div className="flex flex-wrap gap-2 sm:justify-end">
                  <button
                    type="button"
                    onClick={openBalanceEditor}
                    className="rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-xs font-medium text-slate-700 dark:text-gray-200 hover:border-[var(--accent)] transition-colors"
                  >
                    Edit balance
                  </button>
                  <button
                    type="button"
                    onClick={handleRemovePrepaid}
                    className="rounded-lg border border-red-200 dark:border-red-900 bg-white dark:bg-gray-800 px-3 py-2 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
                  >
                    Remove prepaid tracking
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div className="bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-slate-200 dark:border-gray-700 p-6">
            <h2 className="text-lg font-semibold text-slate-800 dark:text-gray-100 mb-3">{t('detail.history')}</h2>
            {prepaidHistory.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-gray-400">{t('detail.noTopUps')}</p>
            ) : (
              <ul className="divide-y divide-slate-200 dark:divide-gray-700">
                {prepaidHistory.map((entry) => (
                  <li key={entry.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                    <span className="min-w-0 text-slate-600 dark:text-gray-400">
                      {entry.date} · {entry.label}
                      {entry.detail && (
                        <span className="block truncate text-xs text-slate-400 dark:text-gray-500">
                          {entry.detail}
                        </span>
                      )}
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      <span
                        className={`font-medium ${
                          entry.amount >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {entry.amount >= 0 ? '+' : '−'}
                        {formatMoney(Math.abs(entry.amount), currency)}
                      </span>
                      {entry.payment && (
                        <>
                          <button
                            type="button"
                            onClick={() => openPaymentEditor(entry.payment!)}
                            className="rounded p-1 text-slate-400 hover:text-[var(--accent)] hover:bg-slate-100 dark:hover:bg-gray-700"
                            aria-label={`Edit ${entry.label}`}
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handlePaymentDelete(entry.payment!)}
                            className="rounded p-1 text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-slate-100 dark:hover:bg-gray-700"
                            aria-label={`Delete ${entry.label}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {visibleTab === 'billing' && student && (
        <div className="space-y-6">
          {studentEnrollments.map((enrollment) => {
            const cls = getClass(enrollment.classId);
            const rate = getEnrollmentRate(enrollment, student);
            const enrollmentPayments = payments.filter((p) => p.enrollmentId === enrollment.id);
            // Prepaid top-ups move balance, they don't settle an invoice:
            // keep them out of the paid offset (they stay in the history list).
            const totalPaid = enrollmentPayments
              .filter((p) => p.notes !== PREPAID_TOP_UP_NOTE)
              .reduce((sum, p) => sum + p.amount, 0);
            // Sessions already deducted from the prepaid wallet are not owed.
            const completedSessions = studentSessions.filter(
              (s) => s.classId === enrollment.classId && s.status === 'completed' && !s.prepaidDeducted
            );
            const totalCompletedCharge = completedSessions.reduce((sum, s) => sum + getSessionCharge(s), 0);
            const owed = totalCompletedCharge - totalPaid;

            return (
              <div key={enrollment.id} className="bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-slate-200 dark:border-gray-700 p-6">
                <div className="flex items-center justify-between mb-4">
                  <div>
                    <h3 className="text-lg font-semibold text-slate-800 dark:text-gray-100">{cls?.name || t('detail.unknownClass')}</h3>
                    <div className="text-sm text-slate-500 dark:text-gray-400">
                      {paymentTypeLabel(enrollment.paymentType, t)} • {t('detail.rateLabel')} {formatCurrency(rate)}
                    </div>
                  </div>
                  <button
                    onClick={() => openPaymentModal(enrollment.id)}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium px-3 py-1.5 rounded-lg transition-colors"
                  >
                    + Add Payment
                  </button>
                </div>

                {enrollment.paymentType === 'monthly_advance' && (
                  <div className="mb-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <div className="text-sm text-slate-500 dark:text-gray-400">{t('detail.monthlyRate')}</div>
                      <div className="text-xl font-semibold text-slate-900 dark:text-gray-100">{formatCurrency(rate)}</div>
                    </div>
                    <div>
                      <div className="text-sm text-slate-500 dark:text-gray-400">{t('detail.nextDue')}</div>
                      <div className="text-xl font-semibold text-slate-900 dark:text-gray-100">
                        {enrollmentPayments.length > 0
                          ? formatDate(addOneMonth(enrollmentPayments[0].paymentDate))
                          : '—'}
                      </div>
                    </div>
                  </div>
                )}

                {enrollment.paymentType === 'on_completion' && (
                  <div className="mb-4">
                    <div className="text-sm text-slate-500 dark:text-gray-400">{t('detail.totalOwed')}</div>
                    <div className={`text-3xl font-bold ${owed > 0 ? 'text-amber-600' : 'text-slate-900 dark:text-gray-100'}`}>
                      {formatCurrency(Math.max(0, owed))}
                    </div>
                  </div>
                )}

                <h4 className="text-sm font-semibold text-slate-700 dark:text-gray-300 mb-2">{t('detail.paymentHistory')}</h4>
                {enrollmentPayments.length === 0 ? (
                  <p className="text-sm text-slate-500 dark:text-gray-400">{t('detail.noPayments')}</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="min-w-full text-sm">
                      <thead className="bg-slate-50 dark:bg-gray-900/50 text-slate-600 dark:text-gray-400">
                        <tr>
                          <th className="px-3 py-2 text-left font-medium">{t('common.date')}</th>
                          <th className="px-3 py-2 text-left font-medium">{t('detail.method')}</th>
                          <th className="px-3 py-2 text-left font-medium">{t('common.notes')}</th>
                          <th className="px-3 py-2 text-right font-medium">{t('detail.amount')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-gray-700 text-slate-900 dark:text-gray-100">
                        {enrollmentPayments.map((payment) => (
                          <tr key={payment.id}>
                            <td className="px-3 py-2 whitespace-nowrap">{formatDate(payment.paymentDate)}</td>
                            <td className="px-3 py-2 whitespace-nowrap">{payment.paymentMethod}</td>
                            <td className="px-3 py-2 whitespace-nowrap text-slate-500 dark:text-gray-400">{payment.notes || '—'}</td>
                            <td className="px-3 py-2 whitespace-nowrap text-right font-medium">
                              {formatCurrency(payment.amount)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })}

          {/* 1-on-1 payments link via student_id and have no enrollment. */}
          {soloPayments.length > 0 && (
            <div className="bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-slate-200 dark:border-gray-700 p-6">
              <div className="mb-4">
                <h3 className="text-lg font-semibold text-slate-800 dark:text-gray-100">1-on-1 Payments</h3>
                <div className="text-sm text-slate-500 dark:text-gray-400">{t('detail.notTiedToGroup')}</div>
              </div>
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead className="bg-slate-50 dark:bg-gray-900/50 text-slate-600 dark:text-gray-400">
                    <tr>
                      <th className="px-3 py-2 text-left font-medium">{t('common.date')}</th>
                      <th className="px-3 py-2 text-left font-medium">{t('detail.method')}</th>
                      <th className="px-3 py-2 text-left font-medium">{t('common.notes')}</th>
                      <th className="px-3 py-2 text-right font-medium">{t('detail.amount')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-gray-700 text-slate-900 dark:text-gray-100">
                    {soloPayments.map((payment) => (
                      <tr key={payment.id}>
                        <td className="px-3 py-2 whitespace-nowrap">{formatDate(payment.paymentDate)}</td>
                        <td className="px-3 py-2 whitespace-nowrap">{payment.paymentMethod}</td>
                        <td className="px-3 py-2 whitespace-nowrap text-slate-500 dark:text-gray-400">{payment.notes || '—'}</td>
                        <td className="px-3 py-2 whitespace-nowrap text-right font-medium">
                          {formatCurrency(payment.amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {studentEnrollments.length === 0 && soloPayments.length === 0 && (
            <div className="bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-slate-200 dark:border-gray-700 p-6">
              <p className="text-sm text-slate-500 dark:text-gray-400">{t('detail.noPaymentsYet')}</p>
            </div>
          )}
        </div>
      )}

      {/* Assign / Edit Curriculum Modal */}
      {assignModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg w-full max-w-md">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-gray-700 flex items-center justify-between">
              <h2 className="text-lg font-semibold text-slate-800 dark:text-gray-100">
                {editingCurriculum ? t('detail.editCurriculum') : t('detail.assignCurriculum')}
              </h2>
              <button
                onClick={() => setAssignModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-gray-200 text-xl leading-none"
                aria-label={t('common.close')}
              >
                ×
              </button>
            </div>
            <form onSubmit={handleAssignSubmit} className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-gray-300 mb-1">{t('detail.curriculum')}</label>
                {editingCurriculum ? (
                  <div className="w-full rounded-lg border border-slate-200 dark:border-gray-600 bg-slate-50 dark:bg-gray-900/50 px-3 py-2 text-sm text-slate-700 dark:text-gray-300">
                    {getCurriculumTitle(editingCurriculum.curriculumId)}
                  </div>
                ) : (
                  <select
                    value={assignCurriculumId}
                    onChange={(e) => setAssignCurriculumId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-slate-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    required
                  >
                    <option value="">Pick a curriculum…</option>
                    {curricula.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title}
                      </option>
                    ))}
                    <option value={NEW_CURRICULUM_VALUE}>+ New curriculum</option>
                  </select>
                )}
              </div>
              {!editingCurriculum && assignCurriculumId === NEW_CURRICULUM_VALUE && (
                <>
                  <div>
                    <label className="block text-sm font-medium text-slate-700 dark:text-gray-300 mb-1">{t('common.title')}</label>
                    <input
                      type="text"
                      value={newCurriculumTitle}
                      onChange={(e) => setNewCurriculumTitle(e.target.value)}
                      placeholder={t('detail.curriculumTitlePlaceholder')}
                      className="w-full rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-slate-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-slate-700 dark:text-gray-300 mb-1">{t('detail.subject')}</label>
                    <input
                      type="text"
                      value={newCurriculumSubject}
                      onChange={(e) => setNewCurriculumSubject(e.target.value)}
                      placeholder="e.g. English"
                      className="w-full rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-slate-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </>
              )}
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-gray-300 mb-1">{t('detail.currentPosition')}</label>
                <input
                  type="text"
                  value={assignCurrentPosition}
                  onChange={(e) => setAssignCurrentPosition(e.target.value)}
                  placeholder="e.g. Unit 3, Lesson 2"
                  className="w-full rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-slate-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-gray-300 mb-1">{t('detail.nextUp')}</label>
                <input
                  type="text"
                  value={assignNextUp}
                  onChange={(e) => setAssignNextUp(e.target.value)}
                  placeholder="e.g. Unit 3, Lesson 3"
                  className="w-full rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-slate-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-gray-300 mb-1">{t('common.status')}</label>
                <select
                  value={assignStatus}
                  onChange={(e) => setAssignStatus(e.target.value as CurriculumStatus)}
                  className="w-full rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-slate-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="active">{t('detail.active')}</option>
                  <option value="paused">{t('detail.paused')}</option>
                  <option value="completed">{t('common.completed')}</option>
                </select>
              </div>
              <div className="flex gap-3 pt-2">
                <button
                  type="submit"
                  className="flex-1 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium px-4 py-2 rounded-lg transition-colors"
                >
                  {editingCurriculum ? t('common.saveChanges') : t('detail.assign')}
                </button>
                <button
                  type="button"
                  onClick={() => setAssignModalOpen(false)}
                  className="flex-1 bg-white hover:bg-slate-50 dark:bg-gray-800 dark:hover:bg-gray-700 text-slate-700 dark:text-gray-300 border border-slate-300 dark:border-gray-600 text-sm font-medium px-4 py-2 rounded-lg transition-colors"
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Payment Modal */}
      {paymentModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg w-full max-w-md">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-gray-700 flex items-center justify-between">
              <h2 className="text-lg font-semibold text-slate-800 dark:text-gray-100">{t('detail.recordPayment')}</h2>
              <button
                onClick={() => setPaymentModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-gray-200 text-xl leading-none"
                aria-label={t('common.close')}
              >
                ×
              </button>
            </div>
            <form onSubmit={handleAddPayment} className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-gray-300 mb-1">{t('detail.enrollment')}</label>
                <select
                  value={paymentEnrollmentId}
                  onChange={(e) => setPaymentEnrollmentId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-slate-900 dark:text-gray-100 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  required
                >
                  {studentEnrollments.map((en) => {
                    const cls = getClass(en.classId);
                    return (
                      <option key={en.id} value={en.id}>
                        {cls?.name || t('detail.unknownClass')} ({paymentTypeLabel(en.paymentType, t)})
                      </option>
                    );
                  })}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-gray-300 mb-1">{t('detail.amount')}</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={paymentAmount}
                  onChange={(e) => setPaymentAmount(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-slate-900 dark:text-gray-100 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  required
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-gray-300 mb-1">{t('detail.paymentDate')}</label>
                <input
                  type="date"
                  value={paymentDate}
                  onChange={(e) => setPaymentDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-slate-900 dark:text-gray-100 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  required
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-gray-300 mb-1">{t('detail.method')}</label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-slate-900 dark:text-gray-100 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  {paymentMethods.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-gray-300 mb-1">{t('common.notes')}</label>
                <textarea
                  value={paymentNotes}
                  onChange={(e) => setPaymentNotes(e.target.value)}
                  rows={2}
                  className="w-full rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-slate-900 dark:text-gray-100 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
                />
              </div>
              <div className="flex gap-3 pt-2">
                <button
                  type="submit"
                  className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium px-4 py-2 rounded-lg transition-colors"
                >
                  Save Payment
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentModalOpen(false)}
                  className="flex-1 bg-white hover:bg-slate-50 dark:bg-gray-800 dark:hover:bg-gray-700 text-slate-700 dark:text-gray-300 border border-slate-300 dark:border-gray-600 text-sm font-medium px-4 py-2 rounded-lg transition-colors"
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Prepaid Balance Modal */}
      {balanceEditorOpen && student && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg w-full max-w-md">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-gray-700 flex items-center justify-between">
              <h2 className="text-lg font-semibold text-slate-800 dark:text-gray-100">
                Edit Prepaid Balance
              </h2>
              <button
                type="button"
                onClick={() => setBalanceEditorOpen(false)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-gray-200 text-xl leading-none"
                aria-label={t('common.close')}
              >
                ×
              </button>
            </div>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void handleBalanceSave();
              }}
              className="p-6 space-y-4"
            >
              <div className="rounded-lg bg-slate-50 dark:bg-gray-900/50 p-3 text-xs text-slate-600 dark:text-gray-300 space-y-1">
                <p>{t('detail.currentBalance')} {formatCurrency(student.prepaidBalance ?? 0)}</p>
                <p>
                  {t('detail.rateLabel')} {formatCurrency(prepaidRate)}/hr ·{' '}
                  {sessionsRemaining == null
                    ? t('detail.setRateHint')
                    : t(
                        sessionsRemaining === 1 ? 'detail.sessionsRemainingOne' : 'detail.sessionsRemainingMany',
                        { count: sessionsRemaining, rate: formatCurrency(prepaidRate) }
                      )}
                </p>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-gray-300 mb-1">
                  {t('detail.newBalance', { currency })}
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={newBalance}
                  onChange={(event) => setNewBalance(event.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-slate-900 dark:text-gray-100 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  required
                />
              </div>
              {prepaidRate > 0 && (
                <div>
                  <p className="text-xs font-medium text-slate-600 dark:text-gray-300 mb-2">
                    Quick deductions from current balance
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {[1, 2, 3].map((count) => (
                      <button
                        key={count}
                        type="button"
                        onClick={() =>
                          setNewBalance(
                            String(
                              Math.max(
                                0,
                                Math.round(
                                  ((student.prepaidBalance ?? 0) - count * prepaidRate) * 100
                                ) / 100
                              )
                            )
                          )
                        }
                        className="rounded-lg border border-slate-300 dark:border-gray-600 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-gray-200 hover:border-[var(--accent)] transition-colors"
                      >
                        {t(count === 1 ? 'detail.deductSessionsOne' : 'detail.deductSessionsMany', { count })}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-gray-300 mb-1">
                  {t('detail.reason')} <span className="text-xs font-normal text-slate-500">{t('detail.optional')}</span>
                </label>
                <input
                  type="text"
                  value={adjustmentReason}
                  onChange={(event) => setAdjustmentReason(event.target.value)}
                  placeholder={t('detail.adjustmentPlaceholder')}
                  className="w-full rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-slate-900 dark:text-gray-100 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div className="flex gap-3 pt-2">
                <button
                  type="submit"
                  disabled={balanceSaving}
                  className="flex-1 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-medium px-4 py-2 rounded-lg transition-colors"
                >
                  {balanceSaving ? t('common.saving') : t('detail.saveBalance')}
                </button>
                <button
                  type="button"
                  onClick={() => setBalanceEditorOpen(false)}
                  className="flex-1 bg-white hover:bg-slate-50 dark:bg-gray-800 dark:hover:bg-gray-700 text-slate-700 dark:text-gray-300 border border-slate-300 dark:border-gray-600 text-sm font-medium px-4 py-2 rounded-lg transition-colors"
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Prepaid History Entry Modal */}
      {editingPayment && student && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg w-full max-w-md">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-gray-700 flex items-center justify-between">
              <h2 className="text-lg font-semibold text-slate-800 dark:text-gray-100">
                Edit {editingPayment.notes?.startsWith(PREPAID_ADJUSTMENT_NOTE) ? t('detail.adjustment') : 'Top-up'}
              </h2>
              <button
                type="button"
                onClick={() => setEditingPayment(null)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-gray-200 text-xl leading-none"
                aria-label={t('common.close')}
              >
                ×
              </button>
            </div>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void handlePaymentSave();
              }}
              className="p-6 space-y-4"
            >
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-gray-300 mb-1">
                  Amount ({currency})
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={paymentEditAmount}
                  onChange={(event) => setPaymentEditAmount(event.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-slate-900 dark:text-gray-100 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  required
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-gray-300 mb-1">
                  Date
                </label>
                <input
                  type="date"
                  value={paymentEditDate}
                  onChange={(event) => setPaymentEditDate(event.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-slate-900 dark:text-gray-100 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  required
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-gray-300 mb-1">
                  Note
                </label>
                <input
                  type="text"
                  value={paymentEditNote}
                  onChange={(event) => setPaymentEditNote(event.target.value)}
                  placeholder={t('detail.optionalDetail')}
                  className="w-full rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-slate-900 dark:text-gray-100 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div className="flex gap-3 pt-2">
                <button
                  type="submit"
                  disabled={paymentSaving}
                  className="flex-1 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-medium px-4 py-2 rounded-lg transition-colors"
                >
                  {paymentSaving ? t('common.saving') : t('detail.saveEntry')}
                </button>
                <button
                  type="button"
                  onClick={() => setEditingPayment(null)}
                  className="flex-1 bg-white hover:bg-slate-50 dark:bg-gray-800 dark:hover:bg-gray-700 text-slate-700 dark:text-gray-300 border border-slate-300 dark:border-gray-600 text-sm font-medium px-4 py-2 rounded-lg transition-colors"
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <SessionModal
        isOpen={isSessionModalOpen}
        onClose={() => setIsSessionModalOpen(false)}
        session={selectedSession}
        students={[student]}
        classes={studentEnrollments.map((e) => getClass(e.classId)).filter(Boolean) as Class[]}
        sessions={sessions}
        enrollments={studentEnrollments}
        updateStudent={updateStudent}
        onSave={handleSessionSave}
        onUpdate={handleSessionUpdate}
        onDelete={handleSessionDelete}
      />
    </div>
  );
}

import { useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { ChevronDown, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { useStudents } from '../hooks/useStudents';
import { useSessions } from '../hooks/useSessions';
import { useClasses } from '../hooks/useClasses';
import { usePreferences } from '../hooks/usePreferences';
import { formatMoney } from '../utils/billing';
import { useEnrollments } from '../hooks/useEnrollments';
import type { Student, Class } from '../types';
import { DEFAULT_TIMEZONE, formatDateKeyInTz, getNowInDisplayTz } from '../utils/timezone';
import { CURATED_PALETTE, normalizeColor } from '../utils/colors';
import {
  getPrepaidClassesRemaining,
  getStudentHourlyRate,
  syncStudentLowBalanceReminder,
  clearStudentLowBalanceReminder,
} from '../utils/prepaid';
import { Button } from './Button';

const COMMON_TIMEZONES = [
  'Asia/Shanghai',
  'Asia/Hong_Kong',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Asia/Seoul',
  'Asia/Dubai',
  'Europe/London',
  'Europe/Paris',
  'Europe/Berlin',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'America/Toronto',
  'Australia/Sydney',
  'Pacific/Auckland',
];

const COLLAPSED_STORAGE_KEY = 'ck_students_collapsed';

interface CollapsedState {
  groupClasses: boolean;
  families: Record<string, boolean>;
}

function readCollapsedState(): CollapsedState {
  try {
    const raw = localStorage.getItem(COLLAPSED_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        groupClasses: Boolean(parsed.groupClasses),
        families:
          parsed.families && typeof parsed.families === 'object' ? parsed.families : {},
      };
    }
  } catch {
    // Malformed or unavailable storage — fall through to defaults.
  }
  return { groupClasses: false, families: {} };
}

function writeCollapsedState(state: CollapsedState) {
  try {
    localStorage.setItem(COLLAPSED_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage unavailable — collapse state just won't persist.
  }
}

const LABELS = {
  en: {
    students: 'Students',
    student: 'student',
    newStudent: 'New student',
    search: 'Search name, contact, family, class, notes…',
    all: 'All',
    oneOnOne: '1-on-1',
    prepaid: 'Prepaid',
    groupOnly: 'Group only',
    needsAttention: 'Needs attention',
    sort: 'Sort',
    sortName: 'Name A–Z',
    sortNewest: 'Newest',
    sortRate: 'Highest rate',
    sortBalance: 'Lowest balance',
    tabStudents: 'Students',
    tabGroups: 'Group classes',
    addStudent: 'Add Student',
    editStudent: 'Edit Student',
    close: 'Close',
    cancel: 'Cancel',
    saveChanges: 'Save Changes',
    name: 'Name',
    notes: 'Notes',
    contact: 'Contact',
    defaultRate: 'Default hourly rate',
    oneOnOneHint: '(1-on-1)',
    timezone: 'Timezone',
    color: 'Color',
    manualOverride: '(manual override)',
    autoAssign: 'Auto',
    leaveAuto: 'Leave blank to auto-assign a color.',
    familyGroup: 'Family Group',
    familyHint: 'Siblings in the same group get shades of the same hue.',
    trackProgress: 'Track curriculum progress',
    prepaidTracking: 'Prepaid balance tracking',
    lowThreshold: 'Low-balance alert threshold',
    blankGlobal: '(blank = use global default)',
    useGlobal: 'Use global default',
    deleteFuture: 'Delete future sessions',
    deleteStudent: 'Delete student',
    confirmDeleteStudent: 'Delete this student?',
    noUpcoming: 'No upcoming sessions',
    confirmDelete: 'Confirm — delete',
    session: 'session',
    sessions: 'sessions',
    groupClasses: 'Group Classes',
    groupHint: '1-on-1 lessons need no class — schedule students directly on the calendar.',
    createClass: 'Create Class',
    className: 'Class name (e.g., Saturday IELTS group)',
    capacity: 'Capacity',
    fee: 'Fee/hr (optional)',
    noClasses: 'No group classes yet. Create one above, or schedule students directly on the calendar for 1-on-1 lessons.',
    group: 'Group',
    studentsCount: 'students',
    classRate: '/hr class rate',
    edit: 'Edit',
    delete: 'Delete',
    enrolledStudents: 'Enrolled students',
    addExisting: 'Add existing student…',
    add: 'Add',
    newStudentName: 'New student name — create & add',
    createAndAdd: 'Create & add',
    noStudents: 'No students yet. Add one above.',
    emptySearch: 'No students match your search.',
    individualRate: '1-on-1 rate',
    hr: '/hr',
    classesLeft: 'classes left',
    next: 'Next',
    view: 'View',
    ungrouped: 'Ungrouped',
    newClass: 'New class',
    noClass: 'No class assigned',
    class: 'Class',
    of: 'of',
  },
  zh: {
    students: '学生',
    student: '学生',
    newStudent: '新增学生',
    search: '搜索姓名、联系方式、家庭、班级、备注…',
    all: '全部',
    oneOnOne: '一对一',
    prepaid: '预付',
    groupOnly: '仅班级',
    needsAttention: '需要关注',
    sort: '排序',
    sortName: '姓名 A–Z',
    sortNewest: '最新添加',
    sortRate: '费率最高',
    sortBalance: '余额最低',
    tabStudents: '学生',
    tabGroups: '班级',
    addStudent: '添加学生',
    editStudent: '编辑学生',
    close: '关闭',
    cancel: '取消',
    saveChanges: '保存更改',
    name: '姓名',
    notes: '备注',
    contact: '联系方式',
    defaultRate: '默认课时费',
    oneOnOneHint: '（一对一）',
    timezone: '时区',
    color: '颜色',
    manualOverride: '（手动设置）',
    autoAssign: '自动',
    leaveAuto: '留空则自动分配颜色。',
    familyGroup: '家庭组',
    familyHint: '同一家庭的兄弟姐妹会使用同色系。',
    trackProgress: '记录课程进度',
    prepaidTracking: '预付余额记录',
    lowThreshold: '低余额提醒阈值',
    blankGlobal: '（留空则使用全局默认值）',
    useGlobal: '使用全局默认值',
    deleteFuture: '删除未来课程',
    deleteStudent: '删除学生',
    confirmDeleteStudent: '确定删除该学生？',
    noUpcoming: '暂无未来课程',
    confirmDelete: '确认删除',
    session: '节课',
    sessions: '节课',
    groupClasses: '班级管理',
    groupHint: '一对一课程无需建立班级，可直接在此日程安排学生。',
    createClass: '创建班级',
    className: '班级名称（例如：周六雅思班）',
    capacity: '人数上限',
    fee: '课时费（可选）',
    noClasses: '暂无班级。可在上方创建，或直接在此日程安排一对一课程。',
    group: '班级',
    studentsCount: '名学生',
    classRate: '/小时 班级费率',
    edit: '编辑',
    delete: '删除',
    enrolledStudents: '已加入学生',
    addExisting: '添加已有学生…',
    add: '添加',
    newStudentName: '输入新学生姓名 — 创建并加入',
    createAndAdd: '创建并加入',
    noStudents: '暂无学生。请在上方添加。',
    emptySearch: '没有匹配的学生。',
    individualRate: '一对一费率',
    hr: '/小时',
    classesLeft: '节课剩余',
    next: '下次',
    view: '查看',
    ungrouped: '未分组',
    newClass: '新增班级',
    noClass: '未分配班级',
    class: '班级',
    of: '/',
  },
};

function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 p-0 sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-white dark:bg-gray-800 shadow-xl border border-slate-200 dark:border-gray-700">
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-gray-700 bg-white dark:bg-gray-800">
          <h2 className="text-lg font-semibold text-slate-800 dark:text-gray-100">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-gray-700"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

type StudentFilter = 'all' | 'oneOnOne' | 'prepaid' | 'groupOnly' | 'needsAttention' | 'archived';
type StudentSort = 'name' | 'newest' | 'rate' | 'balance';

export function StudentsView() {
  const navigate = useNavigate();
  const {
    students,
    loading: studentsLoading,
    error: studentsError,
    addStudent,
    updateStudent,
    deleteStudent,
    fetchStudents,
  } = useStudents();
  const { classes, loading: classesLoading, addClass, updateClass, deleteClass } = useClasses();
  const { preferences } = usePreferences();
  // This screen's dictionary currently covers en/zh; other locales use English
  // until their keys are migrated into the global i18n dictionaries.
  const locale: 'en' | 'zh' = preferences.language === 'zh' ? 'zh' : 'en';
  const t = LABELS[locale];
  const currency = preferences.currency || '¥';
  const { enrollments, addEnrollment, deleteEnrollment } = useEnrollments();
  const { sessions, deleteFutureSessions, fetchSessions } = useSessions();

  const [activeTab, setActiveTab] = useState<'students' | 'groups'>('students');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<StudentFilter>('all');
  const [sort, setSort] = useState<StudentSort>('name');
  const [isStudentModalOpen, setIsStudentModalOpen] = useState(false);
  const [isClassModalOpen, setIsClassModalOpen] = useState(false);

  // Student form state
  const [name, setName] = useState('');
  const [contact, setContact] = useState('');
  const [defaultRate, setDefaultRate] = useState('');
  const [timezone, setTimezone] = useState(DEFAULT_TIMEZONE);
  const [notes, setNotes] = useState('');
  const [color, setColor] = useState('');
  const [familyGroup, setFamilyGroup] = useState('');
  const [trackProgress, setTrackProgress] = useState(true);
  const [prepaidTracked, setPrepaidTracked] = useState(false);
  const [prepaidBalance, setPrepaidBalance] = useState('');
  const [prepaidThreshold, setPrepaidThreshold] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);

  const nameInputRef = useRef<HTMLInputElement>(null);
  const classInputRef = useRef<HTMLInputElement>(null);
  const classModalInputRef = useRef<HTMLInputElement>(null);

  // Group class form state
  const [className, setClassName] = useState('');
  const [classCapacity, setClassCapacity] = useState('6');
  const [classFee, setClassFee] = useState('');
  const [editingClassId, setEditingClassId] = useState<string | null>(null);
  const [editClassName, setEditClassName] = useState('');
  const [editClassCapacity, setEditClassCapacity] = useState('6');
  const [editClassFee, setEditClassFee] = useState('');

  const [enrollPickByClass, setEnrollPickByClass] = useState<Record<string, string>>({});
  const [quickNameByClass, setQuickNameByClass] = useState<Record<string, string>>({});
  const [collapsed, setCollapsed] = useState<CollapsedState>(readCollapsedState);

  const toggleGroupClasses = () => {
    setCollapsed((prev) => {
      const next = { ...prev, groupClasses: !prev.groupClasses };
      writeCollapsedState(next);
      return next;
    });
  };

  const toggleFamily = (familyName: string) => {
    setCollapsed((prev) => {
      const next = {
        ...prev,
        families: { ...prev.families, [familyName]: !prev.families[familyName] },
      };
      writeCollapsedState(next);
      return next;
    });
  };

  const resetStudentForm = () => {
    setName('');
    setContact('');
    setDefaultRate('');
    setTimezone(DEFAULT_TIMEZONE);
    setNotes('');
    setColor('');
    setFamilyGroup('');
    setTrackProgress(true);
    setPrepaidTracked(false);
    setPrepaidBalance('');
    setPrepaidThreshold('');
    setDeleteFutureArmed(false);
    setEditingId(null);
  };

  const closeStudentModal = () => {
    resetStudentForm();
    setIsStudentModalOpen(false);
  };

  const openAddStudent = () => {
    resetStudentForm();
    setIsStudentModalOpen(true);
    setTimeout(() => nameInputRef.current?.focus(), 50);
  };

  const resetClassForm = () => {
    setClassName('');
    setClassCapacity('6');
    setClassFee('');
  };

  const closeClassModal = () => {
    resetClassForm();
    setIsClassModalOpen(false);
  };

  const openAddClass = () => {
    resetClassForm();
    setIsClassModalOpen(true);
    setTimeout(() => classModalInputRef.current?.focus(), 50);
  };

  const handlePrepaidTrackingChange = (checked: boolean) => {
    if (!checked) {
      if (!confirm('Stop tracking the prepaid balance for this student?')) return;
      if (!confirm('The current balance will be cleared. Continue?')) return;
    }
    setPrepaidTracked(checked);
  };

  const handleStudentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    const rate = parseFloat(defaultRate);

    try {
      const normalizedColor = normalizeColor(color.trim());
      const updates: Partial<Student> = {
        name: name.trim(),
        contact: contact.trim(),
        defaultRate: isNaN(rate) ? 0 : rate,
        timezone,
        notes: notes.trim(),
        familyGroup: familyGroup.trim() || undefined,
        trackProgress,
      };
      if (normalizedColor) updates.color = normalizedColor;

      const existing = editingId ? students.find((s) => s.id === editingId) : undefined;
      let prepaidBalanceValue: number | null = null;
      if (prepaidTracked) {
        const balance = parseFloat(prepaidBalance);
        if (prepaidBalance.trim() === '' || isNaN(balance) || balance < 0) {
          toast.error('Enter a valid prepaid balance of zero or more');
          return;
        }
        prepaidBalanceValue = balance;
        updates.prepaidBalance = balance;
        const threshold = parseFloat(prepaidThreshold);
        updates.prepaidThreshold =
          prepaidThreshold.trim() === '' || isNaN(threshold) ? null : threshold;
      } else if (existing && existing.prepaidBalance != null) {
        updates.prepaidBalance = null;
        updates.prepaidThreshold = null;
      }

      if (editingId) {
        await updateStudent(editingId, updates);
        if (prepaidTracked && existing) {
          await syncStudentLowBalanceReminder(
            { ...existing, ...updates },
            prepaidBalanceValue ?? 0
          );
        } else if (!prepaidTracked && existing) {
          await clearStudentLowBalanceReminder(existing.id);
        }
        toast.success('Student updated');
      } else {
        const created = await addStudent({
          ...updates,
          color: normalizedColor,
        } as Omit<Student, 'id' | 'userId' | 'createdAt'>);
        if (prepaidTracked) {
          await syncStudentLowBalanceReminder(created, prepaidBalanceValue ?? 0);
        }
        toast.success('Student added');
      }
      await fetchStudents();
      closeStudentModal();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save student');
    }
  };

  const handleEditStudent = (student: Student) => {
    setEditingId(student.id);
    setName(student.name);
    setContact(student.contact);
    setDefaultRate(student.defaultRate.toString());
    setTimezone(student.timezone);
    setNotes(student.notes);
    setColor(student.color ?? '');
    setFamilyGroup(student.familyGroup ?? '');
    setTrackProgress(student.trackProgress ?? true);
    setPrepaidTracked(student.prepaidBalance != null);
    setPrepaidBalance(student.prepaidBalance != null ? String(student.prepaidBalance) : '');
    setPrepaidThreshold(student.prepaidThreshold != null ? String(student.prepaidThreshold) : '');
    setDeleteFutureArmed(false);
    setIsStudentModalOpen(true);
    setTimeout(() => nameInputRef.current?.focus(), 50);
  };

  const handleDeleteStudent = async (id: string) => {
    if (!confirm(t.confirmDeleteStudent)) return;
    try {
      await deleteStudent(id);
      toast.success('Student deleted');
      closeStudentModal();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete student');
    }
  };

  const parseFee = (raw: string): number | null => {
    const fee = parseFloat(raw);
    return raw.trim() === '' || isNaN(fee) || fee < 0 ? null : fee;
  };

  const handleCreateClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!className.trim()) return;
    try {
      await addClass({
        name: className.trim(),
        type: 'group',
        maxCapacity: Math.max(1, parseInt(classCapacity, 10) || 6),
        defaultRate: parseFee(classFee),
        textbook: '',
        currentUnit: '',
      });
      resetClassForm();
      setIsClassModalOpen(false);
      setActiveTab('groups');
      setCollapsed((prev) => {
        const next = { ...prev, groupClasses: false };
        writeCollapsedState(next);
        return next;
      });
      toast.success('Group class created');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create class');
    }
  };

  const startEditClass = (cls: Class) => {
    setEditingClassId(cls.id);
    setEditClassName(cls.name);
    setEditClassCapacity(cls.maxCapacity.toString());
    setEditClassFee(cls.defaultRate != null ? cls.defaultRate.toString() : '');
    setDeleteClassFutureArmed(false);
  };

  const cancelEditClass = () => {
    setEditingClassId(null);
    setEditClassName('');
    setDeleteClassFutureArmed(false);
  };

  const handleUpdateClass = async (e: React.FormEvent, id: string) => {
    e.preventDefault();
    if (!editClassName.trim()) return;
    try {
      await updateClass(id, {
        name: editClassName.trim(),
        maxCapacity: Math.max(1, parseInt(editClassCapacity, 10) || 6),
        defaultRate: parseFee(editClassFee),
      });
      setEditingClassId(null);
      toast.success('Class updated');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update class');
    }
  };

  const getClassStudents = (classId: string) => {
    const classEnrollments = enrollments.filter((e) => e.classId === classId);
    return classEnrollments
      .map((e) => students.find((s) => s.id === e.studentId))
      .filter(Boolean) as Student[];
  };

  const handleEnrollExisting = async (cls: Class) => {
    const studentId = enrollPickByClass[cls.id] ?? '';
    if (!studentId) {
      toast.error('Select a student to add');
      return;
    }
    const alreadyEnrolled = enrollments.some(
      (e) => e.classId === cls.id && e.studentId === studentId
    );
    if (alreadyEnrolled) {
      toast.error('This student is already in that class');
      return;
    }
    try {
      await addEnrollment({
        studentId,
        classId: cls.id,
        joinedAt: new Date().toISOString().split('T')[0],
        leftAt: null,
        customRate: null,
        paymentType: 'monthly_advance',
        status: 'active',
      });
      setEnrollPickByClass((prev) => ({ ...prev, [cls.id]: '' }));
      toast.success('Student added to class');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to add student');
    }
  };

  const handleQuickAddStudent = async (cls: Class) => {
    const quickName = (quickNameByClass[cls.id] ?? '').trim();
    if (!quickName) {
      toast.error('Enter a name for the new student');
      return;
    }
    try {
      const newStudent = await addStudent({
        name: quickName,
        contact: '',
        defaultRate: 0,
        timezone: DEFAULT_TIMEZONE,
        notes: '',
        isGroupOnly: true,
        trackProgress: true,
      } as Omit<Student, 'id' | 'userId' | 'createdAt'>);

      await addEnrollment({
        studentId: newStudent.id,
        classId: cls.id,
        joinedAt: new Date().toISOString().split('T')[0],
        leftAt: null,
        customRate: null,
        paymentType: 'monthly_advance',
        status: 'active',
      });
      setQuickNameByClass((prev) => ({ ...prev, [cls.id]: '' }));
      toast.success(`${quickName} created and added to ${cls.name}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create student');
    }
  };

  const handleRemoveEnrollment = async (classId: string, studentId: string) => {
    const en = enrollments.find((e) => e.classId === classId && e.studentId === studentId);
    if (!en) return;
    try {
      await deleteEnrollment(en.id);
      toast.success('Student removed from class');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to remove student');
    }
  };

  const getStudentEnrollments = (studentId: string) =>
    enrollments.filter((e) => e.studentId === studentId);

  const handlePromoteToOneOnOne = async (student: Student) => {
    try {
      await updateStudent(student.id, { isGroupOnly: false });
      toast.success('Added to 1-on-1 students');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update student');
    }
  };

  const [deleteFutureArmed, setDeleteFutureArmed] = useState(false);
  const [deleteFuturePending, setDeleteFuturePending] = useState(false);
  const [deleteClassFutureArmed, setDeleteClassFutureArmed] = useState(false);
  const [deleteClassFuturePending, setDeleteClassFuturePending] = useState(false);

  const todayKey = formatDateKeyInTz(getNowInDisplayTz().toISOString(), DEFAULT_TIMEZONE);
  const isUpcoming = (s: { status: string; plannedDate: string }) =>
    s.status === 'scheduled' && s.plannedDate >= todayKey;

  const editingStudent = editingId ? students.find((s) => s.id === editingId) : undefined;
  const upcomingStudentSessions = editingStudent
    ? sessions.filter((s) => s.studentId === editingStudent.id && isUpcoming(s))
    : [];

  const handleDeleteFutureSessions = async () => {
    if (!editingStudent || deleteFuturePending) return;
    if (!deleteFutureArmed) {
      setDeleteFutureArmed(true);
      return;
    }
    setDeleteFuturePending(true);
    try {
      const deleted = await deleteFutureSessions({ studentId: editingStudent.id });
      toast.success(`Deleted ${deleted} upcoming ${deleted === 1 ? t.session : t.sessions}`);
      setDeleteFutureArmed(false);
      await fetchSessions();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete upcoming sessions');
    } finally {
      setDeleteFuturePending(false);
    }
  };

  const handleDeleteClassFutureSessions = async (cls: Class) => {
    if (deleteClassFuturePending) return;
    if (!deleteClassFutureArmed) {
      setDeleteClassFutureArmed(true);
      return;
    }
    setDeleteClassFuturePending(true);
    try {
      const deleted = await deleteFutureSessions({ classId: cls.id });
      toast.success(`Deleted ${deleted} upcoming ${deleted === 1 ? t.session : t.sessions} of ${cls.name}`);
      setDeleteClassFutureArmed(false);
      await fetchSessions();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete upcoming sessions');
    } finally {
      setDeleteClassFuturePending(false);
    }
  };

  const oneOnOneStudents = useMemo(
    () => students.filter((s) => !s.isGroupOnly && !s.archivedAt),
    [students]
  );

  const groupOnlyStudents = useMemo(
    () => students.filter((s) => s.isGroupOnly && !s.archivedAt),
    [students]
  );

  const archivedStudents = useMemo(
    () => students.filter((s) => s.archivedAt),
    [students]
  );

  const needsAttention = (student: Student) => {
    if (student.prepaidBalance == null) return false;
    const threshold = student.prepaidThreshold ?? preferences.lowBalanceThreshold ?? 300;
    const remaining = getPrepaidClassesRemaining(student, enrollments);
    return student.prepaidBalance <= threshold || (remaining != null && remaining <= 2);
  };

  const filteredStudents = useMemo(() => {
    let base =
      filter === 'archived'
        ? archivedStudents
        : filter === 'groupOnly'
        ? groupOnlyStudents
        : oneOnOneStudents;

    if (filter === 'prepaid') base = base.filter((s) => s.prepaidBalance != null);
    if (filter === 'needsAttention') base = base.filter(needsAttention);

    const q = search.trim().toLowerCase();
    if (q) {
      base = base.filter((student) => {
        const classNames = getStudentEnrollments(student.id)
          .map((en) => classes.find((c) => c.id === en.classId)?.name ?? '')
          .join(' ');
        return [student.name, student.contact, student.familyGroup ?? '', student.notes, classNames]
          .join(' ')
          .toLowerCase()
          .includes(q);
      });
    }

    const sorted = [...base];
    if (sort === 'name') sorted.sort((a, b) => a.name.localeCompare(b.name));
    if (sort === 'newest') sorted.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    if (sort === 'rate') sorted.sort((a, b) => b.defaultRate - a.defaultRate);
    if (sort === 'balance') {
      sorted.sort((a, b) => {
        const av = a.prepaidBalance ?? Number.POSITIVE_INFINITY;
        const bv = b.prepaidBalance ?? Number.POSITIVE_INFINITY;
        return av - bv;
      });
    }
    return sorted;
  }, [oneOnOneStudents, groupOnlyStudents, archivedStudents, filter, search, sort, enrollments, classes, preferences.lowBalanceThreshold]);

  const getStudentClassIds = (student: Student) => {
    const ids = new Set<string>();
    for (const enrollment of enrollments) {
      if (enrollment.studentId === student.id && enrollment.classId) {
        ids.add(enrollment.classId);
      }
    }
    for (const session of sessions) {
      if (session.studentId === student.id && session.classId) {
        ids.add(session.classId);
      }
    }
    return Array.from(ids);
  };

  const getStudentClassNames = (student: Student) =>
    getStudentClassIds(student)
      .map((classId) => classes.find((c) => c.id === classId)?.name)
      .filter((name): name is string => Boolean(name));

  const groupedStudents = useMemo(() => {
    const groups = new Map<string, Student[]>();
    for (const student of filteredStudents) {
      let group: string;
      if (filter === 'groupOnly') {
        const names = getStudentClassNames(student);
        group = names.length > 0 ? names.join(' · ') : t.noClass;
      } else {
        group = student.familyGroup?.trim() || t.ungrouped;
      }
      if (!groups.has(group)) groups.set(group, []);
      groups.get(group)!.push(student);
    }
    for (const list of groups.values()) list.sort((a, b) => a.name.localeCompare(b.name));
    return Array.from(groups.entries()).sort(([a], [b]) => {
      if (filter === 'groupOnly') {
        if (a === t.noClass) return 1;
        if (b === t.noClass) return -1;
      } else {
        if (a === t.ungrouped) return 1;
        if (b === t.ungrouped) return -1;
      }
      return a.localeCompare(b);
    });
  }, [filteredStudents, filter, classes, enrollments, sessions, t.ungrouped, t.noClass]);

  const familyGroupOptions = useMemo(() => {
    const groups = new Set<string>();
    for (const student of students) {
      if (student.familyGroup?.trim()) groups.add(student.familyGroup.trim());
    }
    return Array.from(groups).sort();
  }, [students]);

  const groupClasses = useMemo(
    () => classes.filter((c) => c.type === 'group').sort((a, b) => a.name.localeCompare(b.name)),
    [classes]
  );

  const getNextSession = (student: Student) =>
    sessions
      .filter((s) => {
        const classIds = new Set(getStudentEnrollments(student.id).map((e) => e.classId));
        return (
          (s.studentId === student.id || classIds.has(s.classId ?? '')) &&
          s.status === 'scheduled' &&
          s.plannedDate >= todayKey
        );
      })
      .sort((a, b) =>
        a.plannedDate.localeCompare(b.plannedDate) || a.plannedTime.localeCompare(b.plannedTime)
      )[0];

  if (studentsLoading || classesLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-slate-500 dark:text-gray-400">Loading...</div>
      </div>
    );
  }

  if (studentsError) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-red-500">Error: {studentsError}</div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900 dark:text-white">{t.students}</h1>
          <p className="text-sm text-slate-500 dark:text-gray-400 mt-0.5">
            {students.length} {students.length === 1 ? t.student : t.studentsCount}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={openAddClass} className="inline-flex items-center gap-2">
            <Plus className="w-4 h-4" />
            {t.newClass}
          </Button>
          <Button variant="primary" onClick={openAddStudent} className="inline-flex items-center gap-2">
            <Plus className="w-4 h-4" />
            {t.newStudent}
          </Button>
        </div>
      </div>

      {/* Search + filters */}
      <div className="bg-white dark:bg-gray-800 rounded-xl border border-slate-200 dark:border-gray-700 p-4 shadow-sm space-y-3">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t.search}
            className="w-full pl-9 pr-3 rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-sm py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              ['all', t.all],
              ['oneOnOne', t.oneOnOne],
              ['prepaid', t.prepaid],
              ['groupOnly', t.groupOnly],
              ['needsAttention', t.needsAttention],
              ['archived', 'Archived'],
            ] as [StudentFilter, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                filter === key
                  ? 'bg-[var(--accent)] text-white border-transparent'
                  : 'bg-white dark:bg-gray-900 text-slate-600 dark:text-gray-300 border-slate-200 dark:border-gray-600'
              }`}
            >
              {label}
            </button>
          ))}
          <div className="ml-auto flex items-center gap-2">
            <span className="text-xs text-slate-500 dark:text-gray-400">{t.sort}</span>
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as StudentSort)}
              className="rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-xs py-1.5 px-2 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="name">{t.sortName}</option>
              <option value="newest">{t.sortNewest}</option>
              <option value="rate">{t.sortRate}</option>
              <option value="balance">{t.sortBalance}</option>
            </select>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 border-b border-slate-200 dark:border-gray-700">
        <button
          type="button"
          onClick={() => setActiveTab('students')}
          className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
            activeTab === 'students'
              ? 'border-[var(--accent)] text-[var(--accent)]'
              : 'border-transparent text-slate-500 dark:text-gray-400'
          }`}
        >
          {t.tabStudents}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('groups')}
          className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
            activeTab === 'groups'
              ? 'border-[var(--accent)] text-[var(--accent)]'
              : 'border-transparent text-slate-500 dark:text-gray-400'
          }`}
        >
          {t.tabGroups}
        </button>
      </div>

      {activeTab === 'students' ? (
        filteredStudents.length === 0 ? (
          <div className="rounded-xl border border-slate-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-6 py-12 text-center text-sm text-slate-500 dark:text-gray-400">
            {search ? t.emptySearch : t.noStudents}
          </div>
        ) : (
          <div className="space-y-4">
            {groupedStudents.map(([group, groupStudents]) => {
              const familyColor = groupStudents.find((s) => s.color)?.color || '#94a3b8';
              const isUngrouped = group === t.ungrouped || group === t.noClass;
              const groupLabel =
                filter === 'groupOnly' && !isUngrouped ? `${t.class}: ${group}` : group;
              const isCollapsed = !isUngrouped && !!collapsed.families[group];
              return (
                <div
                  key={group}
                  className="rounded-xl border border-slate-200 dark:border-gray-700 bg-white dark:bg-gray-800 overflow-hidden"
                >
                  {isUngrouped ? (
                    <div className="px-5 py-3 min-h-[44px] flex items-center gap-3 bg-slate-50 dark:bg-gray-900/50 border-b border-slate-200 dark:border-gray-700">
                      <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: familyColor }} />
                      <span className="text-sm font-semibold text-slate-700 dark:text-gray-200">{groupLabel}</span>
                      <span className="text-xs text-slate-400">{groupStudents.length}</span>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => toggleFamily(group)}
                      aria-expanded={!isCollapsed}
                      className="w-full px-5 py-3 min-h-[44px] flex items-center gap-3 bg-slate-50 dark:bg-gray-900/50 border-b border-slate-200 dark:border-gray-700 text-left"
                    >
                      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: familyColor }} />
                      <span className="flex-1 text-sm font-semibold text-slate-700 dark:text-gray-200">{groupLabel}</span>
                      <span className="text-xs text-slate-400">{groupStudents.length}</span>
                      <ChevronDown
                        className={`w-4 h-4 text-slate-400 transition-transform ${isCollapsed ? '-rotate-90' : ''}`}
                      />
                    </button>
                  )}

                  {!isCollapsed && (
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 p-4">
                      {groupStudents.map((student) => {
                        const studentClassIds = getStudentClassIds(student);
                        const nextSession = getNextSession(student);
                        const remaining = getPrepaidClassesRemaining(student, enrollments);
                        const rate = getStudentHourlyRate(student, enrollments);
                        return (
                          <div
                            key={student.id}
                            className="rounded-xl border border-slate-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-4 hover:border-indigo-300 dark:hover:border-indigo-700 transition-colors"
                          >
                            <div className="flex items-start gap-3">
                              <span
                                className="mt-1.5 w-3 h-3 rounded-full shrink-0"
                                style={{ backgroundColor: student.color || '#6366f1' }}
                              />
                              <div className="min-w-0 flex-1">
                                <button
                                  type="button"
                                  onClick={() => navigate(`/students/${student.id}`)}
                                  className="text-left font-semibold text-slate-900 dark:text-white hover:text-[var(--accent)] truncate block max-w-full"
                                >
                                  {student.name}
                                </button>
                                <p className="text-xs text-slate-500 dark:text-gray-400 mt-0.5 truncate">
                                  {student.contact || '—'} · {formatMoney(rate, currency)}{t.hr}
                                </p>
                              </div>
                            </div>

                            <div className="mt-3 flex flex-wrap gap-2">
                              {student.prepaidBalance != null && (
                                <span
                                  className={`inline-flex items-center px-2 py-1 rounded-full text-[11px] font-medium ${
                                    remaining != null && remaining <= 2
                                      ? 'bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300'
                                      : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
                                  }`}
                                >
                                  {formatMoney(student.prepaidBalance, currency)}
                                  {remaining != null && ` · ${remaining} ${t.classesLeft}`}
                                </span>
                              )}
                              {studentClassIds.length > 0 ? (
                                studentClassIds.map((classId) => {
                                  const cls = classes.find((c) => c.id === classId);
                                  if (!cls) return null;
                                  const enrollment = enrollments.find(
                                    (en) => en.studentId === student.id && en.classId === classId
                                  );
                                  return (
                                    <span
                                      key={classId}
                                      className="px-2 py-1 rounded-full text-[11px] bg-slate-100 dark:bg-gray-700 text-slate-600 dark:text-gray-300"
                                    >
                                      {t.class}: {cls.name}
                                      {enrollment?.customRate != null &&
                                        ` · ${formatMoney(enrollment.customRate, currency)}${t.hr}`}
                                    </span>
                                  );
                                })
                              ) : filter === 'groupOnly' ? (
                                <span className="px-2 py-1 rounded-full text-[11px] bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300">
                                  {t.noClass}
                                </span>
                              ) : null}
                              {needsAttention(student) && (
                                <span className="px-2 py-1 rounded-full text-[11px] font-medium bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-300">
                                  {t.needsAttention}
                                </span>
                              )}
                            </div>

                            {nextSession && (
                              <p className="mt-3 text-xs text-slate-500 dark:text-gray-400">
                                {t.next}: {nextSession.plannedDate} · {nextSession.plannedTime.slice(0, 5)}
                              </p>
                            )}

                            <div className="mt-4 flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => navigate(`/students/${student.id}`)}
                                className="flex-1 px-3 py-1.5 rounded-lg text-xs font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-900/30 dark:text-emerald-300"
                              >
                                {t.view}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleEditStudent(student)}
                                className="px-3 py-1.5 rounded-lg text-xs font-medium text-indigo-700 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-900/30 dark:text-indigo-300 inline-flex items-center gap-1"
                              >
                                <Pencil className="w-3 h-3" />
                                {t.edit}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )
      ) : (
        <div className="bg-white dark:bg-gray-800 rounded-xl border border-slate-200 dark:border-gray-700 p-5 shadow-sm">
          <button
            type="button"
            onClick={toggleGroupClasses}
            aria-expanded={!collapsed.groupClasses}
            className="w-full min-h-[44px] flex items-center justify-between gap-3 mb-4 text-left"
          >
            <span>
              <span className="block text-lg font-semibold">{t.groupClasses}</span>
              <span className="block text-xs text-slate-500 dark:text-gray-400 mt-0.5">{t.groupHint}</span>
            </span>
            <ChevronDown
              className={`w-5 h-5 text-slate-400 shrink-0 transition-transform ${collapsed.groupClasses ? '-rotate-90' : ''}`}
            />
          </button>

          {!collapsed.groupClasses && (
            <div className="space-y-4">
              <form onSubmit={handleCreateClass} className="flex flex-col sm:flex-row gap-3 p-4 rounded-xl bg-slate-50 dark:bg-gray-900/50 border border-slate-200 dark:border-gray-700">
                <input
                  ref={classInputRef}
                  type="text"
                  value={className}
                  onChange={(e) => setClassName(e.target.value)}
                  placeholder={t.className}
                  className="flex-1 rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  required
                />
                <input
                  type="number"
                  min={2}
                  value={classCapacity}
                  onChange={(e) => setClassCapacity(e.target.value)}
                  placeholder={t.capacity}
                  title="Max students"
                  className="w-full sm:w-24 rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  value={classFee}
                  onChange={(e) => setClassFee(e.target.value)}
                  placeholder={t.fee}
                  className="w-full sm:w-36 rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <Button type="submit" variant="primary">{t.createClass}</Button>
              </form>

              {groupClasses.length === 0 ? (
                <p className="text-sm text-slate-500 dark:text-gray-400 text-center py-8">{t.noClasses}</p>
              ) : (
                <div className="space-y-3">
                  {groupClasses.map((cls) => {
                    const classStudents = getClassStudents(cls.id);
                    const isEditing = editingClassId === cls.id;
                    const upcomingClassSessions = sessions.filter((s) => s.classId === cls.id && isUpcoming(s));
                    const enrolledIds = new Set(enrollments.filter((e) => e.classId === cls.id).map((e) => e.studentId));
                    const availableStudents = students.filter((s) => !enrolledIds.has(s.id));
                    return (
                      <div key={cls.id} className="rounded-xl border border-slate-200 dark:border-gray-700 p-4">
                        {isEditing ? (
                          <>
                            <form onSubmit={(e) => handleUpdateClass(e, cls.id)} className="flex flex-col sm:flex-row flex-wrap gap-3">
                              <input
                                type="text"
                                value={editClassName}
                                onChange={(e) => setEditClassName(e.target.value)}
                                className="flex-1 min-w-[160px] rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm"
                                required
                              />
                              <input
                                type="number"
                                min={2}
                                value={editClassCapacity}
                                onChange={(e) => setEditClassCapacity(e.target.value)}
                                className="w-24 rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm"
                              />
                              <input
                                type="number"
                                step="0.01"
                                min={0}
                                value={editClassFee}
                                onChange={(e) => setEditClassFee(e.target.value)}
                                placeholder={t.fee}
                                className="w-32 rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm"
                              />
                              <div className="flex gap-2">
                                <Button type="submit" variant="primary">{t.saveChanges}</Button>
                                <Button type="button" variant="secondary" onClick={cancelEditClass}>{t.cancel}</Button>
                              </div>
                            </form>
                            <div className="mt-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50/60 dark:bg-red-950/30 p-3">
                              {deleteClassFutureArmed && (
                                <p className="text-xs text-red-700 dark:text-red-300 mb-2">
                                  Delete {upcomingClassSessions.length} upcoming {upcomingClassSessions.length === 1 ? t.session : t.sessions} of {cls.name}?
                                </p>
                              )}
                              <button
                                type="button"
                                onClick={() => handleDeleteClassFutureSessions(cls)}
                                disabled={deleteClassFuturePending || upcomingClassSessions.length === 0}
                                className="text-xs font-medium text-red-600 dark:text-red-400 disabled:opacity-50"
                              >
                                {deleteClassFuturePending
                                  ? '…'
                                  : upcomingClassSessions.length === 0
                                    ? t.noUpcoming
                                    : deleteClassFutureArmed
                                      ? t.confirmDelete
                                      : t.deleteFuture}
                              </button>
                            </div>
                          </>
                        ) : (
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-900 dark:text-white truncate">{cls.name}</div>
                              <div className="text-xs text-slate-500 dark:text-gray-400 mt-0.5">
                                {t.group} · {classStudents.length}{t.of}{cls.maxCapacity} {t.studentsCount}
                                {cls.defaultRate != null && ` · ${formatMoney(cls.defaultRate, currency)}${t.classRate}`}
                              </div>
                            </div>
                            <div className="flex gap-2 shrink-0">
                              <button type="button" onClick={() => startEditClass(cls)} className="text-xs text-indigo-600 dark:text-indigo-400">{t.edit}</button>
                              <button
                                type="button"
                                onClick={async () => {
                                  if (!confirm('Delete this class? This will also remove its enrollments and sessions.')) return;
                                  try {
                                    await deleteClass(cls.id);
                                    toast.success('Class deleted');
                                  } catch (err) {
                                    toast.error(err instanceof Error ? err.message : 'Failed to delete class');
                                  }
                                }}
                                className="text-xs text-red-600 dark:text-red-400"
                              >
                                {t.delete}
                              </button>
                            </div>
                          </div>
                        )}

                        {classStudents.length > 0 && (
                          <div className="mt-3 flex flex-wrap gap-2">
                            {classStudents.map((s) => {
                              const en = enrollments.find((e) => e.classId === cls.id && e.studentId === s.id);
                              return (
                                <span key={s.id} className="inline-flex items-center gap-1.5 px-2 py-1 rounded-full text-xs bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300">
                                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: s.color || '#6366f1' }} />
                                  {s.name}
                                  {en?.customRate != null && ` · ${formatMoney(en.customRate, currency)}${t.hr}`}
                                  {s.isGroupOnly && (
                                    <button type="button" onClick={() => handlePromoteToOneOnOne(s)} className="font-medium" title="Show in 1-on-1 list">
                                      → 1-on-1
                                    </button>
                                  )}
                                  <button type="button" onClick={() => handleRemoveEnrollment(cls.id, s.id)} aria-label={`Remove ${s.name}`}>×</button>
                                </span>
                              );
                            })}
                          </div>
                        )}

                        {availableStudents.length > 0 && (
                          <div className="mt-3 flex flex-col sm:flex-row gap-2">
                            <select
                              value={enrollPickByClass[cls.id] ?? ''}
                              onChange={(e) => setEnrollPickByClass((prev) => ({ ...prev, [cls.id]: e.target.value }))}
                              className="flex-1 rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-1.5 text-sm"
                            >
                              <option value="">{t.addExisting}</option>
                              {availableStudents.map((s) => (
                                <option key={s.id} value={s.id}>{s.name}</option>
                              ))}
                            </select>
                            <Button type="button" variant="secondary" onClick={() => handleEnrollExisting(cls)}>{t.add}</Button>
                          </div>
                        )}

                        <div className="mt-2 flex flex-col sm:flex-row gap-2">
                          <input
                            type="text"
                            value={quickNameByClass[cls.id] ?? ''}
                            onChange={(e) => setQuickNameByClass((prev) => ({ ...prev, [cls.id]: e.target.value }))}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleQuickAddStudent(cls);
                              }
                            }}
                            placeholder={t.newStudentName}
                            className="flex-1 rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-1.5 text-sm"
                          />
                          <Button type="button" variant="primary" onClick={() => handleQuickAddStudent(cls)}>{t.createAndAdd}</Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Add/Edit student modal */}
      {isStudentModalOpen && (
        <Modal title={editingId ? t.editStudent : t.addStudent} onClose={closeStudentModal}>
          <form onSubmit={handleStudentSubmit} className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium mb-1">{t.name}</label>
                <input
                  ref={nameInputRef}
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t.name}
                  className="w-full rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-900 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  required
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">{t.contact}</label>
                <input
                  type="text"
                  value={contact}
                  onChange={(e) => setContact(e.target.value)}
                  placeholder="Phone or email"
                  className="w-full rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-900 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium mb-1">
                  {t.defaultRate} <span className="text-xs font-normal text-slate-500">{t.oneOnOneHint}</span>
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={defaultRate}
                  onChange={(e) => setDefaultRate(e.target.value)}
                  placeholder="0.00"
                  className="w-full rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-900 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">{t.timezone}</label>
                <select
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-900 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  {COMMON_TIMEZONES.map((tz) => (
                    <option key={tz} value={tz}>{tz}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium mb-1">
                  {t.color} <span className="text-xs font-normal text-slate-500">{t.manualOverride}</span>
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setColor('')}
                    className={`w-7 h-7 rounded-full border text-[10px] ${
                      !color ? 'border-slate-900 ring-2 ring-offset-1 ring-slate-400' : 'border-slate-200'
                    }`}
                    title={t.autoAssign}
                  >
                    {t.autoAssign}
                  </button>
                  {CURATED_PALETTE.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setColor(c)}
                      className={`w-7 h-7 rounded-full border ${color === c ? 'border-slate-900 ring-2 ring-offset-1 ring-slate-400' : 'border-slate-200'}`}
                      style={{ backgroundColor: c }}
                      aria-label={`Select color ${c}`}
                    />
                  ))}
                  <input
                    type="color"
                    value={normalizeColor(color) || '#e2e8f0'}
                    onChange={(e) => setColor(e.target.value)}
                    className="w-7 h-7 rounded-full overflow-hidden border border-slate-200 p-0"
                    aria-label="Custom color"
                  />
                  <input
                    type="text"
                    value={color}
                    onChange={(e) => setColor(e.target.value)}
                    placeholder={t.autoAssign}
                    className="flex-1 min-w-[80px] rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-900 px-3 py-2 text-sm font-mono"
                  />
                </div>
                <p className="text-xs text-slate-500 mt-1">{t.leaveAuto}</p>
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">{t.familyGroup}</label>
                <input
                  type="text"
                  value={familyGroup}
                  onChange={(e) => setFamilyGroup(e.target.value)}
                  list="family-group-list-modal"
                  placeholder="e.g. Smith family"
                  className="w-full rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-900 px-3 py-2 text-sm"
                />
                <datalist id="family-group-list-modal">
                  {familyGroupOptions.map((group) => (
                    <option key={group} value={group} />
                  ))}
                </datalist>
                <p className="text-xs text-slate-500 mt-1">{t.familyHint}</p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="flex items-center gap-2 text-sm font-medium">
                <input
                  type="checkbox"
                  checked={trackProgress}
                  onChange={(e) => setTrackProgress(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-indigo-600"
                />
                {t.trackProgress}
              </label>
              <label className="flex items-center gap-2 text-sm font-medium">
                <input
                  type="checkbox"
                  checked={prepaidTracked}
                  onChange={(e) => handlePrepaidTrackingChange(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-indigo-600"
                />
                {t.prepaidTracking}
              </label>
            </div>

            {prepaidTracked && (
              <>
                <div>
                  <label className="block text-sm font-medium mb-1">
                    Prepaid balance ({currency})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={prepaidBalance}
                    onChange={(e) => setPrepaidBalance(e.target.value)}
                    placeholder="0.00"
                    className="w-full rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-900 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium mb-1">
                    {t.lowThreshold} <span className="text-xs font-normal text-slate-500">{t.blankGlobal}</span>
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={prepaidThreshold}
                    onChange={(e) => setPrepaidThreshold(e.target.value)}
                    placeholder={t.useGlobal}
                    className="w-full rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-900 px-3 py-2 text-sm"
                  />
                </div>
              </>
            )}

            <div>
              <label className="block text-sm font-medium mb-1">{t.notes}</label>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={2}
                className="w-full rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-900 px-3 py-2 text-sm"
              />
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Button type="submit" variant="primary">
                {editingId ? t.saveChanges : t.addStudent}
              </Button>
              <Button type="button" variant="secondary" onClick={closeStudentModal}>
                {t.cancel}
              </Button>
              {editingStudent && (
                <Button type="button" variant="danger" onClick={() => handleDeleteStudent(editingStudent.id)} className="ml-auto inline-flex items-center gap-1.5">
                  <Trash2 className="w-4 h-4" />
                  {t.deleteStudent}
                </Button>
              )}
            </div>

            {editingId && editingStudent && (
              <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50/60 dark:bg-red-950/30 p-3 space-y-2">
                {deleteFutureArmed && (
                  <p className="text-xs text-red-700 dark:text-red-300">
                    Delete {upcomingStudentSessions.length} upcoming {upcomingStudentSessions.length === 1 ? t.session : t.sessions} for {editingStudent.name}?
                  </p>
                )}
                <button
                  type="button"
                  onClick={handleDeleteFutureSessions}
                  disabled={deleteFuturePending || upcomingStudentSessions.length === 0}
                  className="text-sm font-medium text-red-600 dark:text-red-400 disabled:opacity-50"
                >
                  {deleteFuturePending
                    ? '…'
                    : upcomingStudentSessions.length === 0
                      ? t.noUpcoming
                      : deleteFutureArmed
                        ? t.confirmDelete
                        : t.deleteFuture}
                </button>
              </div>
            )}
          </form>
        </Modal>
      )}

      {/* Create group class modal */}
      {isClassModalOpen && (
        <Modal title={t.createClass} onClose={closeClassModal}>
          <form onSubmit={handleCreateClass} className="space-y-5">
            <p className="text-xs text-slate-500 dark:text-gray-400">{t.groupHint}</p>

            <div>
              <label className="block text-sm font-medium mb-1">{t.className}</label>
              <input
                ref={classModalInputRef}
                type="text"
                value={className}
                onChange={(e) => setClassName(e.target.value)}
                placeholder={t.className}
                className="w-full rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-900 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                required
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium mb-1">{t.capacity}</label>
                <input
                  type="number"
                  min={2}
                  value={classCapacity}
                  onChange={(e) => setClassCapacity(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-900 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">{t.fee}</label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  value={classFee}
                  onChange={(e) => setClassFee(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-900 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={closeClassModal}>
                {t.cancel}
              </Button>
              <Button type="submit" variant="primary">
                {t.createClass}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}

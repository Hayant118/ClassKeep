// src/types.ts
export interface Student {
  id: string;
  userId: string;
  name: string;
  contact: string;
  defaultRate: number;
  timezone: string;
  color?: string;
  familyGroup?: string;
  /** Hidden from the 1-on-1 Students list; shown in Group Rosters only. */
  isGroupOnly?: boolean;
  /** Student-level prepaid balance (null = not tracked). */
  prepaidBalance?: number | null;
  /** Low-balance alert threshold; meaningful only when prepaidBalance is tracked. */
  prepaidThreshold?: number | null;
  /** When false, no ck_student_curricula rows are maintained for this student. */
  trackProgress: boolean;
  /** Opt-in for group-class absence capture and catch-up reminders. */
  catchUpTrackingEnabled?: boolean;
  /** Archived students are hidden from lists but keep their session history. */
  archivedAt?: string | null;
  /** Book pinned as the next class; null = infer from the most recent lesson log. */
  nextCurriculumId?: string | null;
  notes: string;
  createdAt: string;
}

export interface Class {
  id: string;
  userId: string;
  name: string;
  type: 'one-on-one' | 'group';
  maxCapacity: number;
  /** Default per-student hourly fee for new enrollments (group classes). */
  defaultRate?: number | null;
  color?: string;
  textbook: string;
  currentUnit: string;
  /** Book pinned as the class's next session; null = infer from the most recent lesson log. */
  nextCurriculumId?: string | null;
  createdAt: string;
}

export interface Enrollment {
  id: string;
  studentId: string;
  classId: string;
  joinedAt: string;
  leftAt: string | null;
  customRate: number | null;
  paymentType: 'prepaid' | 'monthly_advance' | 'on_completion';
  status: 'active' | 'paused' | 'dropped';
  createdAt: string;
}

export interface Session {
  id: string;
  userId: string;
  classId?: string;
  studentId?: string;
  guestName?: string;
  guestRate?: number;
  plannedDate: string;      // YYYY-MM-DD
  plannedTime: string;      // HH:MM
  actualDate: string | null;
  actualTime: string | null;
  durationMinutes: number;
  rateMode: 'auto' | 'override' | 'flat';
  rateValue: number | null;
  totalCharge: number | null;
  /** True once the stored totalCharge has been deducted from a tracked student's prepaid balance. */
  prepaidDeducted: boolean;
  status: 'scheduled' | 'completed' | 'moved' | 'cancelled' | 'holiday';
  movedFromDate: string | null;
  movedFromTime: string | null;
  /** First-ever scheduled slot, captured on the first date/time change; cleared when completed. */
  originalPlannedDate: string | null;
  originalPlannedTime: string | null;
  isAdditional?: boolean;
  isCatchUp?: boolean;
  isOnline?: boolean;
  notes: string;
  createdAt: string;
}

// src/types.ts — update CalendarPreferences
export type ThemePreference = 'light' | 'dark' | 'system';
export type AccentTheme = 'indigo' | 'emerald' | 'amber';
export type ColorPaletteName = 'vivid' | 'pastel' | 'earth';
/** Stored locale code. Bundled languages are en/zh; others load from /locales. */
export type LanguagePreference = string;

export interface CalendarPreferences {
  id: string;
  userId: string;
  /** UI theme: explicit light/dark, or 'system' to follow the OS preference. */
  theme: ThemePreference;
  /** Accent color used for primary buttons, active tabs, and links. */
  accentTheme: AccentTheme;
  /** Color ramp used to auto-assign colors to NEW students/classes. */
  colorPalette: ColorPaletteName;
  /** UI language (storage-only until the locale pass lands). */
  language: LanguagePreference;
  /** Currency symbol shown with amounts (e.g. ¥, $, £, €, HK$). */
  currency: string;
  colorConfirmed: string;
  colorMoved: string;
  colorCancelled: string;
  colorDraft: string;
  colorConflict: string;
  calendarStartTime: string;   // was timeScale.startTime
  calendarEndTime: string;     // was timeScale.endTime
  calendarSlotMinutes: number; // was timeScale.slotMinutes
  /** Global low-balance alert threshold for tracked prepaid balances. */
  lowBalanceThreshold: number;
  defaultCalendarView?: 'day' | 'week' | 'month';
  /** Billing view: which income metric shows as the large headline number. */
  billingPrimaryMetric?: 'projected' | 'earned';
  /** Homepage: show the optional "Earned today" summary tile. */
  showEarnedToday?: boolean;
  /** Calendar: overlay China public holidays and 调休 make-up workdays. */
  showCnHolidays?: boolean;
  updatedAt: string;
}

export interface Attendance {
  id: string;
  sessionId: string;
  studentId: string;
  status: 'present' | 'absent' | 'late' | 'excused';
  notes: string;
  createdAt: string;
}

export interface Guest {
  name: string;
  hourlyRate: number;
}

export interface Proposal {
  id: string;
  userId: string;
  title: string;
  status: 'draft' | 'committed' | 'sent' | 'accepted' | 'rejected' | 'archived';
  draftSessions: Record<string, unknown>[];
  guests: Guest[];
  quotedAmount?: number | null;
  currency?: string;
  committedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Payment {
  id: string;
  enrollmentId: string;
  /** Student-level link for payments not tied to an enrollment (e.g. prepaid top-ups). */
  studentId?: string | null;
  amount: number;
  paymentDate: string;
  paymentMethod: string;
  notes: string;
  createdAt: string;
}

export interface Reminder {
  id: string;
  user_id: string;
  type: 'pre_class' | 'low_balance' | 'unreviewed' | 'daily_digest';
  reference_id?: string;
  title: string;
  body?: string;
  scheduled_at?: string;
  dismissed_at?: string;
  created_at: string;
}

export interface ReminderSettings {
  id: string;
  userId: string;
  preClassEnabled: boolean;
  preClassMinutes: number;
  unreviewedEnabled: boolean;
  dailyDigestEnabled: boolean;
  dailyDigestTime: string;
  browserNotificationsEnabled: boolean;
  updatedAt: string;
}

/** Editable reminder for material a student missed in a group class. */
export interface CatchUpMaterial {
  id: string;
  userId: string;
  studentId: string;
  classId?: string | null;
  sourceSessionId?: string | null;
  sourceDate?: string | null;
  curriculumId?: string | null;
  material: string;
  status: 'pending' | 'caught_up';
  caughtUpSessionId?: string | null;
  createdAt: string;
  resolvedAt?: string | null;
}

export interface Review {
  id: string;
  userId: string;
  sessionId: string;
  createdAt: string;
}

// Helper type for sessions with overlap flag
export interface SessionWithOverlap extends Session {
  hasOverlap: boolean;
}

export interface Curriculum {
  id: string;
  userId: string;
  title: string;
  subject?: string;
  series?: string;
  color?: string;
  createdAt: string;
}

export type CurriculumStatus = 'active' | 'paused' | 'completed';

export interface ClassCurriculum {
  id: string;
  userId: string;
  classId: string;
  curriculumId: string;
  currentPosition?: string;
  nextUp?: string;
  status: CurriculumStatus;
  updatedAt: string;
}

export interface StudentCurriculum {
  id: string;
  userId: string;
  studentId: string;
  curriculumId: string;
  currentPosition?: string;
  nextUp?: string;
  status: CurriculumStatus;
  updatedAt: string;
}

export interface LessonLog {
  id: string;
  userId: string;
  sessionId?: string;
  classId?: string;
  studentId?: string;
  curriculumId: string;
  covered: string;
  nextUp?: string;
  /** Book chosen as "next class" when this lesson was logged. */
  nextCurriculumId?: string | null;
  progressType: 'group' | 'individual';
  createdAt: string;
}

export interface CalendarEvent {
  id: string;
  userId: string;
  title: string;
  type: 'holiday' | 'travel' | 'event';
  color: string | null;
  notes: string | null;
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD
  createdAt: string;
  /** 'system' for generated public holidays; absent for user-created events. */
  source?: 'user' | 'system';
  /** Weekend days that become working days under China's 调休 arrangements. */
  kind?: 'makeup-workday';
}
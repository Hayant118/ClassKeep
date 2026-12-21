// src/utils/billing.ts
import { format, parseISO } from 'date-fns';
import type { Class, Enrollment, Session, Student } from '../types';

export interface BillingPeriod {
  startDate: Date;
  endDate: Date;
}

export interface StudentBillingMetrics {
  studentId: string;
  studentName: string;
  color?: string;
  income: number;
  sessionCount: number;
  hours: number;
  averageRate: number;
  trend: { month: string; income: number }[];
}

export interface MonthlyIncome {
  month: string;
  income: number;
  sessionCount: number;
}

export interface QuarterlyIncome {
  quarter: string;
  income: number;
  sessionCount: number;
}

export interface YearlyIncome {
  year: string;
  income: number;
  sessionCount: number;
}

export type BillingRange = 'month' | 'quarter' | 'year';

/** One billable entity in a breakdown. Group classes are a single entity. */
export interface BillingEntity {
  id: string;
  name: string;
  color?: string;
  kind: 'student' | 'class' | 'guest' | 'unassigned';
  income: number;
  sessionCount: number;
  hours: number;
  received?: number;
}

export interface SeriesPoint {
  key: string;
  label: string;
  earned: number;
  projected: number;
  collected: number;
  oneOnOne: number;
  group: number;
  cancelledLoss: number;
  sessionCount: number;
}

export interface HeatmapPoint {
  date: string;
  dayLabel: string;
  weekday: string;
  earned: number;
  sessionCount: number;
}

function getSessionDateStr(session: Session): string | null {
  return session.actualDate || session.plannedDate || null;
}

function getMonthKey(session: Session): string | null {
  const dateStr = getSessionDateStr(session);
  return dateStr ? dateStr.slice(0, 7) : null;
}

function getQuarterKey(session: Session): string | null {
  const dateStr = getSessionDateStr(session);
  if (!dateStr) return null;
  const year = Number(dateStr.slice(0, 4));
  const month = Number(dateStr.slice(5, 7));
  if (Number.isNaN(year) || Number.isNaN(month)) return null;
  const quarter = Math.ceil(month / 3);
  return `${year}-Q${quarter}`;
}

function getYearKey(session: Session): string | null {
  const dateStr = getSessionDateStr(session);
  return dateStr ? dateStr.slice(0, 4) : null;
}

export function getPeriods(): {
  month: BillingPeriod;
  quarter: BillingPeriod;
  year: BillingPeriod;
} {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();

  return {
    month: {
      startDate: new Date(year, month, 1),
      endDate: new Date(year, month + 1, 0, 23, 59, 59, 999),
    },
    quarter: {
      startDate: new Date(year, Math.floor(month / 3) * 3, 1),
      endDate: new Date(year, Math.floor(month / 3) * 3 + 3, 0, 23, 59, 59, 999),
    },
    year: {
      startDate: new Date(year, 0, 1),
      endDate: new Date(year, 11, 31, 23, 59, 59, 999),
    },
  };
}

export function isDateInPeriod(dateStr: string, period: BillingPeriod): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const startStr = format(period.startDate, 'yyyy-MM-dd');
  const endStr = format(period.endDate, 'yyyy-MM-dd');
  return dateStr >= startStr && dateStr <= endStr;
}

export function parseSessionDate(session: Session): Date | null {
  const dateStr = session.actualDate || session.plannedDate;
  if (!dateStr) return null;
  const parsed = parseISO(dateStr);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export interface ChargeInput {
  rateMode: Session['rateMode'];
  rateValue: number | null;
  classId?: string;
  studentId?: string;
  guestName?: string;
  guestRate?: number;
  durationMinutes: number;
}

/**
 * The one place that decides what a lesson is worth.
 *
 * Completed lessons are receipts: we return the charge recorded at the time
 * the lesson happened, so later rate changes never rewrite history. Scheduled
 * lessons (and new edits) are priced from current rates.
 */
export function resolveSessionCharge(
  session: Session,
  students: Student[],
  enrollments: Enrollment[],
  classes: Class[]
): number {
  if (session.status === 'completed' && session.totalCharge != null) {
    return session.totalCharge;
  }

  const hours = session.durationMinutes / 60;
  if (session.rateMode === 'flat' && session.rateValue != null) {
    return session.rateValue;
  }
  if (session.rateMode === 'override' && session.rateValue != null) {
    return session.rateValue * hours;
  }
  if (session.guestName) {
    return (session.guestRate ?? 0) * hours;
  }
  // Group classes bill as a unit at the class rate — never per student and
  // never via enrollment.customRate.
  if (session.classId) {
    const cls = classes.find((c) => c.id === session.classId);
    if (cls && cls.defaultRate != null) {
      return cls.defaultRate * hours;
    }
    return session.totalCharge ?? 0;
  }
  const student = session.studentId
    ? students.find((s) => s.id === session.studentId)
    : undefined;
  if (student) {
    const enrollment = enrollments.find(
      (e) => e.studentId === student.id && e.status === 'active' && e.customRate != null
    );
    const hourly = enrollment?.customRate ?? student.defaultRate ?? 0;
    const computed = hourly * hours;
    if (computed === 0 && session.totalCharge != null) {
      return session.totalCharge;
    }
    return computed;
  }
  return session.totalCharge ?? 0;
}

/** Price a lesson from current settings without treating it as a completed receipt. */
export function computeSessionCharge(
  input: ChargeInput,
  students: Student[],
  enrollments: Enrollment[],
  classes: Class[]
): number {
  const draft: Session = {
    id: '',
    userId: '',
    classId: input.classId,
    studentId: input.studentId,
    guestName: input.guestName,
    guestRate: input.guestRate,
    plannedDate: '',
    plannedTime: '',
    actualDate: null,
    actualTime: null,
    durationMinutes: input.durationMinutes,
    rateMode: input.rateMode,
    rateValue: input.rateValue,
    totalCharge: null,
    prepaidDeducted: false,
    status: 'scheduled',
    movedFromDate: null,
    movedFromTime: null,
    originalPlannedDate: null,
    originalPlannedTime: null,
    notes: '',
    createdAt: '',
  };
  return resolveSessionCharge(draft, students, enrollments, classes);
}

export function calculateMonthlyIncome(sessions: Session[], students: Student[], enrollments: Enrollment[], classes: Class[]): MonthlyIncome[] {
  const map = new Map<string, { income: number; sessionCount: number }>();

  for (const session of sessions) {
    if (session.status !== 'completed') continue;
    const key = getMonthKey(session);
    if (!key) continue;
    const charge = resolveSessionCharge(session, students, enrollments, classes);
    const current = map.get(key) ?? { income: 0, sessionCount: 0 };
    current.income += charge;
    current.sessionCount += 1;
    map.set(key, current);
  }

  return Array.from(map.entries())
    .map(([month, data]) => ({ month, ...data }))
    .sort((a, b) => a.month.localeCompare(b.month));
}

export function calculateQuarterlyIncome(sessions: Session[], students: Student[], enrollments: Enrollment[], classes: Class[]): QuarterlyIncome[] {
  const map = new Map<string, { income: number; sessionCount: number }>();

  for (const session of sessions) {
    if (session.status !== 'completed') continue;
    const key = getQuarterKey(session);
    if (!key) continue;
    const charge = resolveSessionCharge(session, students, enrollments, classes);
    const current = map.get(key) ?? { income: 0, sessionCount: 0 };
    current.income += charge;
    current.sessionCount += 1;
    map.set(key, current);
  }

  return Array.from(map.entries())
    .map(([quarter, data]) => ({ quarter, ...data }))
    .sort((a, b) => a.quarter.localeCompare(b.quarter));
}

export function calculateYearlyIncome(sessions: Session[], students: Student[], enrollments: Enrollment[], classes: Class[]): YearlyIncome[] {
  const map = new Map<string, { income: number; sessionCount: number }>();

  for (const session of sessions) {
    if (session.status !== 'completed') continue;
    const key = getYearKey(session);
    if (!key) continue;
    const charge = resolveSessionCharge(session, students, enrollments, classes);
    const current = map.get(key) ?? { income: 0, sessionCount: 0 };
    current.income += charge;
    current.sessionCount += 1;
    map.set(key, current);
  }

  return Array.from(map.entries())
    .map(([year, data]) => ({ year, ...data }))
    .sort((a, b) => a.year.localeCompare(b.year));
}

/**
 * Format an amount with a currency symbol (no currency conversion — the
 * symbol is display-only). Pass the user's preferred symbol; defaults to ¥.
 */
export function formatMoney(amount: number, symbol: string = '¥'): string {
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
  return `${symbol}${formatted}`;
}

/** Compact variant for chart axes and dense cards: ¥3.5w / ¥1.2k / ¥456.00. */
export function formatMoneyCompact(amount: number, symbol: string = '¥'): string {
  if (amount === 0) return `${symbol}0`;
  if (amount >= 10_000) {
    return `${symbol}${(amount / 10_000).toFixed(1)}w`;
  }
  if (amount >= 1_000) {
    return `${symbol}${(amount / 1_000).toFixed(1)}k`;
  }
  return formatMoney(amount, symbol);
}

export function formatCurrency(amount: number, symbol: string = '¥'): string {
  return formatMoney(amount, symbol);
}

export function formatCurrencyCompact(amount: number, symbol: string = '¥'): string {
  return formatMoneyCompact(amount, symbol);
}

/** Completion date wins over planned date for revenue attribution. */
export function getBillingDate(session: Session): string | null {
  return session.actualDate || session.plannedDate || null;
}

/** Period containing `anchor`, shifted by `offset` whole ranges. */
export function getPeriodFor(range: BillingRange, offset: number, anchor: Date = new Date()): BillingPeriod {
  const step = range === 'month' ? 1 : range === 'quarter' ? 3 : 12;
  const d = new Date(anchor.getFullYear(), anchor.getMonth() + offset * step, 1);
  if (range === 'year') {
    return {
      startDate: new Date(d.getFullYear(), 0, 1),
      endDate: new Date(d.getFullYear(), 11, 31, 23, 59, 59, 999),
    };
  }
  if (range === 'quarter') {
    const quarterStart = Math.floor(d.getMonth() / 3) * 3;
    return {
      startDate: new Date(d.getFullYear(), quarterStart, 1),
      endDate: new Date(d.getFullYear(), quarterStart + 3, 0, 23, 59, 59, 999),
    };
  }
  return {
    startDate: new Date(d.getFullYear(), d.getMonth(), 1),
    endDate: new Date(d.getFullYear(), d.getMonth() + 1, 0, 23, 59, 59, 999),
  };
}

export function getContainingPeriods(date: Date): {
  month: BillingPeriod;
  quarter: BillingPeriod;
  year: BillingPeriod;
} {
  return {
    month: getPeriodFor('month', 0, date),
    quarter: getPeriodFor('quarter', 0, date),
    year: getPeriodFor('year', 0, date),
  };
}

/** Move any month/quarter/year period by a number of calendar months. */
export function shiftPeriod(period: BillingPeriod, months: number): BillingPeriod {
  const span =
    (period.endDate.getFullYear() - period.startDate.getFullYear()) * 12 +
    period.endDate.getMonth() -
    period.startDate.getMonth() +
    1;
  const start = new Date(period.startDate.getFullYear(), period.startDate.getMonth() + months, 1);
  if (span >= 12) {
    return {
      startDate: new Date(start.getFullYear(), 0, 1),
      endDate: new Date(start.getFullYear(), 11, 31, 23, 59, 59, 999),
    };
  }
  const firstMonth = span === 3 ? Math.floor(start.getMonth() / 3) * 3 : start.getMonth();
  return {
    startDate: new Date(start.getFullYear(), firstMonth, 1),
    endDate: new Date(start.getFullYear(), firstMonth + span, 0, 23, 59, 59, 999),
  };
}

export function periodKey(period: BillingPeriod): string {
  const d = period.startDate;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function periodLabel(date: Date, range: BillingRange): string {
  if (range === 'year') return `${date.getFullYear()}`;
  if (range === 'quarter') return `Q${Math.floor(date.getMonth() / 3) + 1} ${date.getFullYear()}`;
  return format(date, 'MMM yyyy');
}

/**
 * A group session belongs to the class entity only — never to each enrolled
 * student. 1-on-1 and guest sessions belong to their student/guest entity.
 */
export function entityForSession(
  session: Session,
  students: Student[],
  classes: Class[]
): Pick<BillingEntity, 'id' | 'name' | 'color' | 'kind'> {
  if (session.classId) {
    const cls = classes.find((c) => c.id === session.classId);
    return {
      id: `class:${session.classId}`,
      name: cls?.name ?? 'Unknown class',
      color: cls?.color,
      kind: 'class',
    };
  }
  if (session.studentId) {
    const student = students.find((s) => s.id === session.studentId);
    return {
      id: `student:${session.studentId}`,
      name: student?.name ?? 'Former student',
      color: student?.color,
      kind: 'student',
    };
  }
  if (session.guestName) {
    return { id: `guest:${session.guestName}`, name: session.guestName, kind: 'guest' };
  }
  return { id: 'unassigned', name: 'Unassigned', kind: 'unassigned' };
}

/** Completed sessions grouped by billable entity for one period. */
export function buildBillingEntities(
  sessions: Session[],
  students: Student[],
  classes: Class[],
  enrollments: Enrollment[],
  period: BillingPeriod
): BillingEntity[] {
  const map = new Map<string, BillingEntity>();
  for (const session of sessions) {
    if (session.status !== 'completed') continue;
    const date = getBillingDate(session);
    if (!date || !isDateInPeriod(date, period)) continue;
    const entity = entityForSession(session, students, classes);
    const row = map.get(entity.id) ?? { ...entity, income: 0, sessionCount: 0, hours: 0 };
    row.income += resolveSessionCharge(session, students, enrollments, classes);
    row.sessionCount += 1;
    row.hours += session.durationMinutes / 60;
    map.set(entity.id, row);
  }
  return Array.from(map.values()).sort((a, b) => b.income - a.income || a.name.localeCompare(b.name));
}

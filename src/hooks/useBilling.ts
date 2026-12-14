import { useMemo } from 'react';
import { format } from 'date-fns';
import type { Class, Enrollment, Payment, Session, Student } from '../types';
import {
  buildBillingEntities,
  getBillingDate,
  getPeriodFor,
  isDateInPeriod,
  periodKey,
  periodLabel,
  resolveSessionCharge,
  shiftPeriod,
} from '../utils/billing';
import type {
  BillingEntity,
  BillingPeriod,
  BillingRange,
  HeatmapPoint,
  SeriesPoint,
} from '../utils/billing';
import {
  DEFAULT_LOW_BALANCE_THRESHOLD,
  PREPAID_ADJUSTMENT_NOTE,
  PREPAID_TOP_UP_NOTE,
} from '../utils/prepaid';

export interface BillingSummary {
  earned: number;
  projected: number;
  collected: number;
  outstanding: number;
  overpaid: number;
  cancelledLoss: number;
  prepaidBalance: number;
  lowBalanceCount: number;
  sessions: number;
  completed: number;
  cancelled: number;
  hours: number;
  averageSessionRate: number;
  revenuePerHour: number;
  activeStudents: number;
  activeClasses: number;
  cancellationRate: number;
  priorEarned: number;
  momChange: number;
  yoyChange: number;
}

export interface StudentMetric {
  studentId: string;
  studentName: string;
  color?: string;
  income: number;
  allTimeIncome: number;
  sessionCount: number;
  hours: number;
  averageRate: number;
  received: number;
  trend: { month: string; income: number }[];
}

export interface ClassMetric {
  classId: string;
  className: string;
  color?: string;
  income: number;
  sessionCount: number;
  hours: number;
  received: number;
  enrolledCount: number;
  averageRate: number;
  trend: { month: string; income: number }[];
}

export interface ConcentrationSlice {
  name: string;
  value: number;
  percent: number;
  color?: string;
  kind: BillingEntity['kind'];
}

export interface UseBillingResult {
  summary: BillingSummary;
  studentMetrics: StudentMetric[];
  classMetrics: ClassMetric[];
  entities: BillingEntity[];
  concentration: ConcentrationSlice[];
  series: SeriesPoint[];
  heatmap: HeatmapPoint[];
}

function isIncomePayment(payment: Payment): boolean {
  const note = payment.notes ?? '';
  return note !== PREPAID_TOP_UP_NOTE && !note.startsWith(PREPAID_ADJUSTMENT_NOTE);
}

/** Payments belong to the class when tied to one of its enrollments. */
function paymentOwnerKey(payment: Payment, enrollments: Enrollment[]): string | null {
  const enrollment = enrollments.find((e) => e.id === payment.enrollmentId);
  if (enrollment?.classId) return `class:${enrollment.classId}`;
  const studentId = enrollment?.studentId ?? payment.studentId;
  return studentId ? `student:${studentId}` : null;
}

function dateInPeriod(date: string | null, period: BillingPeriod): boolean {
  return !!date && isDateInPeriod(date, period);
}

function buildEntityTrend(
  sessions: Session[],
  students: Student[],
  enrollments: Enrollment[],
  classes: Class[],
  period: BillingPeriod
): { month: string; income: number }[] {
  const charge = (s: Session) => resolveSessionCharge(s, students, enrollments, classes);
  const anchor = getPeriodFor('month', 0, period.endDate);
  return Array.from({ length: 6 }, (_, index) => {
    const month = shiftPeriod(anchor, index - 5);
    const key = periodKey(month);
    const income = sessions
      .filter(
        (s) =>
          s.status === 'completed' &&
          getBillingDate(s)?.slice(0, 7) === key
      )
      .reduce((sum, s) => sum + charge(s), 0);
    return { month: key, income };
  });
}

export function useBilling(
  sessions: Session[],
  students: Student[],
  classes: Class[],
  enrollments: Enrollment[],
  payments: Payment[],
  period: BillingPeriod,
  range: BillingRange
): UseBillingResult {
  return useMemo(() => {
    const charge = (s: Session) => resolveSessionCharge(s, students, enrollments, classes);
    const sumCharges = (list: Session[]) => list.reduce((sum, s) => sum + charge(s), 0);

    const completed = sessions.filter(
      (s) => s.status === 'completed' && dateInPeriod(getBillingDate(s), period)
    );
    const projectedSessions = sessions.filter(
      (s) => s.status !== 'cancelled' && dateInPeriod(s.plannedDate, period)
    );
    const cancelledSessions = sessions.filter(
      (s) => s.status === 'cancelled' && dateInPeriod(s.plannedDate, period)
    );

    const earned = sumCharges(completed);
    const projected = sumCharges(projectedSessions);
    const cancelledLoss = sumCharges(cancelledSessions);
    const completedHours = completed.reduce((sum, s) => sum + s.durationMinutes / 60, 0);

    const collectedMap = new Map<string, number>();
    let collected = 0;
    for (const payment of payments) {
      if (!isIncomePayment(payment) || !dateInPeriod(payment.paymentDate, period)) continue;
      collected += payment.amount;
      const owner = paymentOwnerKey(payment, enrollments);
      if (owner) collectedMap.set(owner, (collectedMap.get(owner) ?? 0) + payment.amount);
    }

    const trackedBalances = students.filter((s) => s.prepaidBalance != null);
    const prepaidBalance = trackedBalances.reduce((sum, s) => sum + (s.prepaidBalance ?? 0), 0);
    const lowBalanceCount = trackedBalances.filter(
      (s) => (s.prepaidBalance ?? 0) <= (s.prepaidThreshold ?? DEFAULT_LOW_BALANCE_THRESHOLD)
    ).length;

    const earnedIn = (target: BillingPeriod) =>
      sumCharges(
        sessions.filter(
          (s) => s.status === 'completed' && dateInPeriod(getBillingDate(s), target)
        )
      );
    const step = range === 'quarter' ? -3 : range === 'year' ? -12 : -1;
    const priorEarned = earnedIn(shiftPeriod(period, step));
    const yoyEarned = earnedIn(shiftPeriod(period, -12));

    const summary: BillingSummary = {
      earned,
      projected,
      collected,
      outstanding: Math.max(0, earned - collected),
      overpaid: Math.max(0, collected - earned),
      cancelledLoss,
      prepaidBalance,
      lowBalanceCount,
      sessions: sessions.length,
      completed: completed.length,
      cancelled: cancelledSessions.length,
      hours: completedHours,
      averageSessionRate: completed.length ? earned / completed.length : 0,
      revenuePerHour: completedHours ? earned / completedHours : 0,
      activeStudents: new Set(
        completed.filter((s) => s.studentId && !s.classId).map((s) => s.studentId)
      ).size,
      activeClasses: new Set(completed.filter((s) => s.classId).map((s) => s.classId)).size,
      cancellationRate:
        completed.length + cancelledSessions.length > 0
          ? cancelledSessions.length / (completed.length + cancelledSessions.length)
          : 0,
      priorEarned,
      momChange: priorEarned > 0 ? (earned - priorEarned) / priorEarned : earned > 0 ? 1 : 0,
      yoyChange: yoyEarned > 0 ? (earned - yoyEarned) / yoyEarned : earned > 0 ? 1 : 0,
    };

    const seriesStep = range === 'quarter' ? 3 : range === 'year' ? 12 : 1;
    const series: SeriesPoint[] = [];
    for (let index = 11; index >= 0; index -= 1) {
      const p = shiftPeriod(period, -index * seriesStep);
      const pCompleted = sessions.filter(
        (s) => s.status === 'completed' && dateInPeriod(getBillingDate(s), p)
      );
      const pProjected = sessions.filter(
        (s) => s.status !== 'cancelled' && dateInPeriod(s.plannedDate, p)
      );
      const pCancelled = sessions.filter(
        (s) => s.status === 'cancelled' && dateInPeriod(s.plannedDate, p)
      );
      const pCollected = payments.reduce(
        (sum, payment) =>
          isIncomePayment(payment) && dateInPeriod(payment.paymentDate, p)
            ? sum + payment.amount
            : sum,
        0
      );
      series.push({
        key: `${range}:${periodKey(p)}`,
        label: periodLabel(p.startDate, range),
        earned: sumCharges(pCompleted),
        projected: sumCharges(pProjected),
        collected: pCollected,
        oneOnOne: sumCharges(pCompleted.filter((s) => !s.classId)),
        group: sumCharges(pCompleted.filter((s) => !!s.classId)),
        cancelledLoss: sumCharges(pCancelled),
        sessionCount: pCompleted.length,
      });
    }

    const entities = buildBillingEntities(
      sessions,
      students,
      classes,
      enrollments,
      period
    ).map((entity) => ({ ...entity, received: collectedMap.get(entity.id) ?? 0 }));

    const ranked = entities.filter((entity) => entity.income > 0);
    const top = ranked.slice(0, 5).map((entity) => ({
      name: entity.name,
      value: entity.income,
      color: entity.color,
      kind: entity.kind,
    }));
    const remainder = ranked.slice(5).reduce((sum, entity) => sum + entity.income, 0);
    if (remainder > 0) {
      top.push({ name: 'Other', value: remainder, color: '#94a3b8', kind: 'unassigned' });
    }
    const concentration: ConcentrationSlice[] = top.map((slice) => ({
      ...slice,
      percent: earned > 0 ? slice.value / earned : 0,
    }));

    const monthEnd = new Date(
      period.endDate.getFullYear(),
      period.endDate.getMonth(),
      period.endDate.getDate()
    );
    const heatmap: HeatmapPoint[] = [];
    for (let index = 27; index >= 0; index -= 1) {
      const date = new Date(monthEnd);
      date.setDate(monthEnd.getDate() - index);
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
        date.getDate()
      ).padStart(2, '0')}`;
      const daySessions = sessions.filter(
        (s) => s.status === 'completed' && getBillingDate(s) === key
      );
      heatmap.push({
        date: key,
        dayLabel: format(date, 'd'),
        weekday: format(date, 'EEE'),
        earned: sumCharges(daySessions),
        sessionCount: daySessions.length,
      });
    }

    const studentMetrics: StudentMetric[] = students
      .filter((student) => !student.isGroupOnly)
      .map((student) => {
        const ownSessions = sessions.filter(
          (s) => s.status === 'completed' && !s.classId && s.studentId === student.id
        );
        const periodSessions = completed.filter(
          (s) => !s.classId && s.studentId === student.id
        );
        const income = sumCharges(periodSessions);
        const hours = periodSessions.reduce((sum, s) => sum + s.durationMinutes / 60, 0);
        return {
          studentId: student.id,
          studentName: student.name,
          color: student.color,
          income,
          allTimeIncome: sumCharges(ownSessions),
          sessionCount: periodSessions.length,
          hours,
          averageRate: periodSessions.length ? income / periodSessions.length : 0,
          received: collectedMap.get(`student:${student.id}`) ?? 0,
          trend: buildEntityTrend(ownSessions, students, enrollments, classes, period),
        };
      });

    const classMetrics: ClassMetric[] = classes.map((cls) => {
      const allClassSessions = sessions.filter(
        (s) => s.status === 'completed' && s.classId === cls.id
      );
      const periodSessions = completed.filter((s) => s.classId === cls.id);
      const income = sumCharges(periodSessions);
      const hours = periodSessions.reduce((sum, s) => sum + s.durationMinutes / 60, 0);
      return {
        classId: cls.id,
        className: cls.name,
        color: cls.color,
        income,
        sessionCount: periodSessions.length,
        hours,
        received: collectedMap.get(`class:${cls.id}`) ?? 0,
        enrolledCount: enrollments.filter(
          (e) => e.classId === cls.id && e.status === 'active'
        ).length,
        averageRate: periodSessions.length ? income / periodSessions.length : 0,
        trend: buildEntityTrend(allClassSessions, students, enrollments, classes, period),
      };
    });

    return {
      summary,
      studentMetrics,
      classMetrics,
      entities,
      concentration,
      series,
      heatmap,
    };
  }, [sessions, students, classes, enrollments, payments, period, range]);
}

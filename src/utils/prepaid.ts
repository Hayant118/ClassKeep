// src/utils/prepaid.ts
import { supabase } from '../lib/supabase';
import { formatMoney } from './billing';
import type { Enrollment, Session, Student } from '../types';

export interface StudentPrepaidAdjustment {
  student: Student;
  direction: 'deduct' | 'restore';
  /** Signed amount to add to the student's prepaid balance. */
  delta: number;
}

type StudentBalanceWriter = (
  id: string,
  updates: { prepaidBalance?: number | null }
) => Promise<unknown>;

/** Hourly rate used for a 1-on-1 prepaid student, including active enrolment overrides. */
export function getStudentHourlyRate(student: Student, enrollments: Enrollment[]): number {
  const override = enrollments.find(
    (e) => e.studentId === student.id && e.status === 'active' && e.customRate != null
  )?.customRate;
  return override ?? student.defaultRate ?? 0;
}

/** Estimated classes a tracked student's remaining balance covers. */
export function getPrepaidClassesRemaining(student: Student, enrollments: Enrollment[]): number | null {
  if (student.prepaidBalance == null) return null;
  const rate = getStudentHourlyRate(student, enrollments);
  if (rate <= 0) return null;
  return Math.max(0, Math.floor(student.prepaidBalance / rate));
}

/**
 * Plans the student-level balance correction when a completed session's charge
 * is manually edited. Old minus new: reducing the charge restores the difference.
 */
export function planStudentPrepaidChargeCorrection(
  session: Pick<Session, 'classId' | 'studentId' | 'prepaidDeducted'> | undefined,
  students: Student[],
  previousCharge: number | null | undefined,
  nextCharge: number
): StudentPrepaidAdjustment | null {
  if (!session || session.classId || !session.studentId || !session.prepaidDeducted) return null;
  const student = students.find((s) => s.id === session.studentId);
  if (!student || student.prepaidBalance == null) return null;

  const delta = Math.round(((previousCharge ?? 0) - nextCharge) * 100) / 100;
  if (Math.abs(delta) < 0.005) return null;
  return { student, direction: delta > 0 ? 'restore' : 'deduct', delta };
}

/**
 * Plans the student-level prepaid balance change for a session status change
 * (ck_students.prepaid_balance; null = not tracked for that student).
 *
 * - Completing a 1-on-1 session deducts the session's total_charge and flags
 *   the session prepaid_deducted, so the deduction happens exactly once.
 * - Reverting a completed session restores the same stored charge and clears
 *   the flag.
 * - Group sessions (classId set) and students without tracked balances skip.
 *
 * `storedCharge` is the charge being written together with this transition
 * (flows that compute the charge alongside the status change, e.g. the session
 * modal and auto-complete); when omitted, the session's existing stored
 * totalCharge is used. A stored charge is never recomputed at deduction time.
 */
export function planStudentPrepaidAdjustment(
  session: Pick<Session, 'classId' | 'studentId' | 'status' | 'prepaidDeducted' | 'totalCharge'> | undefined,
  students: Student[],
  nextStatus: Session['status'],
  storedCharge?: number
): StudentPrepaidAdjustment | null {
  if (!session || session.classId || !session.studentId) return null;

  const wasCompleted = session.status === 'completed';
  const nowCompleted = nextStatus === 'completed';
  if (wasCompleted === nowCompleted) return null;

  const student = students.find((s) => s.id === session.studentId);
  if (!student || student.prepaidBalance == null) return null;

  if (nowCompleted) {
    if (session.prepaidDeducted) return null;
    const charge = storedCharge ?? session.totalCharge;
    if (charge == null) return null;
    return { student, direction: 'deduct', delta: -charge };
  }

  if (!session.prepaidDeducted || session.totalCharge == null) return null;
  return { student, direction: 'restore', delta: session.totalCharge };
}

/** Applies a planned adjustment to ck_students and keeps the UI copy in sync. */
export async function applyStudentPrepaidAdjustment(
  adj: StudentPrepaidAdjustment,
  updateStudent?: StudentBalanceWriter
): Promise<void> {
  const nextBalance = Math.round(((adj.student.prepaidBalance ?? 0) + adj.delta) * 100) / 100;

  if (updateStudent) {
    await updateStudent(adj.student.id, { prepaidBalance: nextBalance });
  } else {
    const { error } = await supabase
      .from('ck_students')
      .update({ prepaid_balance: nextBalance })
      .eq('id', adj.student.id);

    if (error) {
      // eslint-disable-next-line no-console
      console.error('Failed to update student prepaid balance', error);
      return;
    }
  }

  await syncStudentLowBalanceReminder(adj.student, nextBalance);
}

async function callPrepaidRpc(
  name:
    | 'apply_prepaid_session_deduction'
    | 'restore_prepaid_session_deduction'
    | 'correct_prepaid_session_charge'
    | 'record_prepaid_balance_correction',
  params: Record<string, unknown>
): Promise<boolean> {
  const { data, error } = await supabase.rpc(name, params);
  if (error) throw new Error(error.message);
  return data === true;
}

/** Atomic, idempotent deduction for a completed 1-on-1 session. */
export function applyPrepaidSessionDeduction(sessionId: string): Promise<boolean> {
  return callPrepaidRpc('apply_prepaid_session_deduction', { p_session_id: sessionId });
}

/** Atomic, idempotent restore when a completed session is reverted. */
export function restorePrepaidSessionDeduction(sessionId: string): Promise<boolean> {
  return callPrepaidRpc('restore_prepaid_session_deduction', { p_session_id: sessionId });
}

/** Atomic charge correction for a completed session that has already been deducted. */
export function correctPrepaidSessionCharge(
  sessionId: string,
  charge: number
): Promise<boolean> {
  return callPrepaidRpc('correct_prepaid_session_charge', {
    p_session_id: sessionId,
    p_charge: charge,
  });
}

/** Records a manual balance correction together with its ledger row. */
export function recordPrepaidBalanceCorrection(
  studentId: string,
  delta: number,
  reason?: string
): Promise<boolean> {
  return callPrepaidRpc('record_prepaid_balance_correction', {
    p_student_id: studentId,
    p_delta: delta,
    p_reason: reason ?? null,
  });
}

export const DEFAULT_LOW_BALANCE_THRESHOLD = 300;

/**
 * Exact ck_payments.notes value written for prepaid top-ups. Billing treats
 * these as balance movements, not income: they are excluded from amount-owed
 * offsets and monthly revenue (they still show in payment history lists).
 */
export const PREPAID_TOP_UP_NOTE = 'Prepaid top-up';

/** Notes prefix for manual balance corrections recorded in ck_payments. */
export const PREPAID_ADJUSTMENT_NOTE = 'Prepaid adjustment';

/** Reads the global low-balance prefs: threshold (default 300) and currency symbol (default ¥). */
async function fetchGlobalLowBalancePrefs(): Promise<{ threshold: number; currency: string }> {
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return { threshold: DEFAULT_LOW_BALANCE_THRESHOLD, currency: '¥' };

  const { data, error } = await supabase
    .from('ck_preferences')
    .select('low_balance_threshold, currency')
    .eq('user_id', userData.user.id)
    .single();

  if (error) {
    // eslint-disable-next-line no-console
    console.error('Failed to fetch low balance threshold preference:', error);
    return { threshold: DEFAULT_LOW_BALANCE_THRESHOLD, currency: '¥' };
  }
  return {
    threshold: (data?.low_balance_threshold as number | undefined) ?? DEFAULT_LOW_BALANCE_THRESHOLD,
    currency: (data?.currency as string | undefined) ?? '¥',
  };
}

/**
 * Keeps the low_balance reminder for a tracked student in sync with their
 * balance. Threshold is the student's own prepaid_threshold when set, else the
 * global preference. At or below threshold: create a reminder keyed by the
 * student id unless an active one exists (same dedupe check as pre_class).
 * Above threshold: auto-dismiss any active low_balance reminders for them.
 */
export async function syncStudentLowBalanceReminder(student: Student, balance: number): Promise<void> {
  const prefs = await fetchGlobalLowBalancePrefs();
  const threshold = student.prepaidThreshold ?? prefs.threshold;

  if (balance > threshold) {
    const { error } = await supabase
      .from('ck_reminders')
      .update({ dismissed_at: new Date().toISOString() })
      .eq('type', 'low_balance')
      .eq('reference_id', student.id)
      .is('dismissed_at', null);
    if (error) {
      // eslint-disable-next-line no-console
      console.error('Failed to auto-dismiss low_balance reminder:', error);
    }
    return;
  }

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return;

  // Dedupe check, mirroring the pre_class createReminder pattern; the partial
  // unique index ck_reminders_low_balance_unique backs this up against races.
  const { count, error: checkError } = await supabase
    .from('ck_reminders')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userData.user.id)
    .eq('type', 'low_balance')
    .eq('reference_id', student.id)
    .is('dismissed_at', null);

  if (checkError) {
    // eslint-disable-next-line no-console
    console.error('Failed to check for existing low_balance reminder:', checkError);
    return;
  }
  if (count && count > 0) return;

  const { error } = await supabase.from('ck_reminders').insert({
    user_id: userData.user.id,
    type: 'low_balance',
    reference_id: student.id,
    title: `${student.name}'s prepaid balance is low — ${formatMoney(balance, prefs.currency)} remaining`,
  });

  if (error) {
    // eslint-disable-next-line no-console
    console.error('Failed to create low_balance reminder:', error);
  }
}

/** Dismisses any active low-balance reminder when prepaid tracking is removed. */
export async function clearStudentLowBalanceReminder(studentId: string): Promise<void> {
  const { error } = await supabase
    .from('ck_reminders')
    .update({ dismissed_at: new Date().toISOString() })
    .eq('type', 'low_balance')
    .eq('reference_id', studentId)
    .is('dismissed_at', null);

  if (error) {
    // eslint-disable-next-line no-console
    console.error('Failed to clear low_balance reminder:', error);
  }
}

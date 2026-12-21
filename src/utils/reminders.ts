// src/utils/reminders.ts
import { supabase } from '../lib/supabase';
import type { Class, Enrollment, Reminder, Session, Student } from '../types';
import {
  formatDateKeyInTz,
  getDisplayTimezone,
  getNowInDisplayTz,
  toUtcIso,
  todayKeyInDisplayTz,
} from './timezone';
import { getAppLocale } from '../storage';
import { en, type TranslationKey } from '../i18n/en';
import { zh } from '../i18n/zh';

function tr(key: TranslationKey, params?: Record<string, string | number>): string {
  const messages = getAppLocale() === 'zh' ? zh : en;
  let value: string = messages[key] ?? en[key] ?? key;
  if (params) {
    value = value.replace(/\{(\w+)\}/g, (match, name: string) =>
      params[name] === undefined ? match : String(params[name])
    );
  }
  return value;
}

export const PRE_CLASS_STALE_MINUTES = 30;
export const AUTO_COMPLETE_GRACE_HOURS = 24;

const AUTO_COMPLETE_GRACE_MS = AUTO_COMPLETE_GRACE_HOURS * 60 * 60 * 1000;

function sessionTimezone(
  session: Session,
  enrollments: Enrollment[],
  students: Student[]
): string {
  if (session.classId) {
    const enrollment = enrollments.find(
      (e) => e.classId === session.classId && e.status === 'active'
    );
    if (enrollment) {
      const student = students.find((s) => s.id === enrollment.studentId);
      if (student?.timezone) return student.timezone;
    }
  } else if (session.studentId) {
    const student = students.find((s) => s.id === session.studentId);
    if (student?.timezone) return student.timezone;
  }
  return getDisplayTimezone();
}

/** Start time of a session in real UTC, using the student's/class's timezone. */
export function sessionStartMs(
  session: Session,
  enrollments: Enrollment[],
  students: Student[]
): number {
  return new Date(
    toUtcIso(session.plannedDate, session.plannedTime, sessionTimezone(session, enrollments, students))
  ).getTime();
}

/** True once a session has started but is still inside the confirmation window. */
export function isAwaitingCompletionConfirmation(
  session: Session,
  enrollments: Enrollment[],
  students: Student[],
  nowMs: number = Date.now()
): boolean {
  if (session.status !== 'scheduled') return false;
  const start = sessionStartMs(session, enrollments, students);
  if (!Number.isFinite(start)) return false;
  const elapsed = nowMs - start;
  return elapsed >= 0 && elapsed < AUTO_COMPLETE_GRACE_MS;
}

/**
 * A pre_class reminder is stale once its session started more than
 * PRE_CLASS_STALE_MINUTES ago. Falls back to scheduled_at when the session
 * row is unavailable.
 */
export function isPreClassReminderStale(
  reminder: Reminder,
  sessions: Session[],
  now: Date
): boolean {
  if (reminder.type !== 'pre_class') return false;
  const session = reminder.reference_id
    ? sessions.find((s) => s.id === reminder.reference_id)
    : undefined;
  let startMs: number;
  if (session) {
    startMs = new Date(`${session.plannedDate}T${session.plannedTime}`).getTime();
  } else if (reminder.scheduled_at) {
    startMs = new Date(reminder.scheduled_at).getTime();
  } else {
    return false;
  }
  if (isNaN(startMs)) return false;
  return (now.getTime() - startMs) / 60_000 > PRE_CLASS_STALE_MINUTES;
}

function reminderExists(existing: Reminder[], type: Reminder['type'], referenceId?: string) {
  return existing.some(
    (r) => r.type === type && r.reference_id === referenceId && !r.dismissed_at
  );
}

async function createReminder(reminder: Omit<Reminder, 'id' | 'created_at'>) {
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return;

  let existingQuery = supabase
    .from('ck_reminders')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userData.user.id)
    .eq('type', reminder.type)
    .is('dismissed_at', null);
  existingQuery = reminder.reference_id
    ? existingQuery.eq('reference_id', reminder.reference_id)
    : existingQuery.is('reference_id', null);

  const { count, error: checkError } = await existingQuery;
  if (checkError) {
    console.error('[ClassKeep] Failed to check for existing reminder:', checkError);
    return;
  }
  if (count && count > 0) return;

  const { error } = await supabase.from('ck_reminders').insert({
    user_id: userData.user.id,
    type: reminder.type,
    reference_id: reminder.reference_id,
    title: reminder.title,
    body: reminder.body,
    scheduled_at: reminder.scheduled_at,
  });

  if (error) {
    console.error('[ClassKeep] Failed to create reminder:', error);
  }
}

function getClassName(classes: Class[], classId: string | undefined): string {
  return classId ? classes.find((c) => c.id === classId)?.name ?? tr('reminderText.class') : tr('reminderText.class');
}

function getStudentNamesForClass(
  classId: string | undefined,
  enrollments: Array<{ classId: string; studentId: string }>,
  students: Student[]
): string {
  if (!classId) return tr('reminders.noStudents');
  return (
    enrollments
      .filter((e) => e.classId === classId)
      .map((e) => students.find((s) => s.id === e.studentId)?.name)
      .filter(Boolean)
      .join(', ') || tr('reminders.noStudents')
  );
}

function getSessionDisplayName(classes: Class[], students: Student[], session: Session): string {
  if (session.classId) return getClassName(classes, session.classId);
  if (session.studentId) return students.find((s) => s.id === session.studentId)?.name ?? tr('reminderText.student');
  return tr('reminderText.session');
}

function getSessionStudentNames(
  session: Session,
  enrollments: Array<{ classId: string; studentId: string }>,
  students: Student[]
): string {
  if (session.studentId) {
    return students.find((s) => s.id === session.studentId)?.name ?? tr('reminderText.student');
  }
  return getStudentNamesForClass(session.classId, enrollments, students);
}

/** Prompt until a recently-started lesson is marked taught/cancelled/moved. */
export async function checkPendingCompletionReminders(
  sessions: Session[],
  classes: Class[],
  students: Student[],
  enrollments: Enrollment[],
  existingReminders: Reminder[]
) {
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return;

  const nowMs = Date.now();
  for (const session of sessions) {
    if (!isAwaitingCompletionConfirmation(session, enrollments, students, nowMs)) continue;
    if (reminderExists(existingReminders, 'unreviewed', session.id)) continue;

    const name = getSessionDisplayName(classes, students, session);
    const names = getSessionStudentNames(session, enrollments, students);
    await createReminder({
      user_id: userData.user.id,
      type: 'unreviewed',
      reference_id: session.id,
      title: tr('reminderText.markTaught', { name }),
      body: tr('reminderText.markTaughtBody', {
        names,
        date: session.plannedDate,
        time: session.plannedTime.slice(0, 5),
      }),
      scheduled_at: new Date(sessionStartMs(session, enrollments, students)).toISOString(),
    });
  }
}

/** Called once a lesson no longer needs confirmation. */
export async function dismissCompletionReminder(sessionId: string) {
  const { error } = await supabase
    .from('ck_reminders')
    .update({ dismissed_at: new Date().toISOString() })
    .eq('type', 'unreviewed')
    .eq('reference_id', sessionId)
    .is('dismissed_at', null);

  if (error) {
    console.error('[ClassKeep] Failed to dismiss completion reminder:', error);
  }
}

export async function checkPreClassReminders(
  sessions: Session[],
  classes: Class[],
  students: Student[],
  existingReminders: Reminder[],
  preClassMinutes: number = 30,
  enrollments: Array<{ classId: string; studentId: string }> = []
) {
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return;

  const now = getNowInDisplayTz();

  // Expire pre_class reminders whose session start is >30 min past: mark them
  // dismissed so they stop counting toward the badge/banners, and so a fresh
  // reminder can be created if the session is rescheduled into the future.
  for (const reminder of existingReminders) {
    if (reminder.dismissed_at || !isPreClassReminderStale(reminder, sessions, now)) continue;
    const dismissedAt = new Date().toISOString();
    const { error: dismissError } = await supabase
      .from('ck_reminders')
      .update({ dismissed_at: dismissedAt })
      .eq('id', reminder.id);
    if (dismissError) {
      console.error('[ClassKeep] Failed to expire stale pre_class reminder:', dismissError);
    } else {
      reminder.dismissed_at = dismissedAt;
    }
  }

  // Deduplicate by session ID up front: duplicate session rows (e.g. the same
  // group class occurrence stored once per enrolled student) must produce a
  // single reminder, and createReminder may only be called once per unique ID.
  const upcomingById = new Map<string, Session>();
  for (const session of sessions) {
    if (session.status !== 'scheduled') continue;
    if (upcomingById.has(session.id)) continue;
    const sessionTime = new Date(`${session.plannedDate}T${session.plannedTime}`);
    const diffMinutes = (sessionTime.getTime() - now.getTime()) / 60_000;
    if (diffMinutes > 0 && diffMinutes <= preClassMinutes) {
      upcomingById.set(session.id, session);
    }
  }

  const upcoming = [...upcomingById.values()];

  for (const session of upcoming) {
    if (reminderExists(existingReminders, 'pre_class', session.id)) continue;

    const className = getSessionDisplayName(classes, students, session);
    const studentNames = getSessionStudentNames(session, enrollments, students);
    const sessionTime = new Date(`${session.plannedDate}T${session.plannedTime}`);
    const minutesUntil = Math.max(1, Math.ceil((sessionTime.getTime() - now.getTime()) / 60_000));

    await createReminder({
      user_id: userData.user.id,
      type: 'pre_class',
      reference_id: session.id,
      title: tr('reminderText.upcoming', { name: className, minutes: minutesUntil }),
      body: tr('reminderText.body', { names: studentNames, time: session.plannedTime, duration: session.durationMinutes }),
      scheduled_at: sessionTime.toISOString(),
    });
  }
}

export async function generateDailyDigest(
  sessions: Session[],
  classes: Class[],
  _students: Student[],
  _existingReminders: Reminder[],
  dailyDigestTime: string = '08:00'
) {
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return;

  const today = todayKeyInDisplayTz();

  // Include dismissed digests: otherwise dismissing one makes the next scan
  // create a fresh copy every minute.
  const { data: digestRows } = await supabase
    .from('ck_reminders')
    .select('created_at')
    .eq('user_id', userData.user.id)
    .eq('type', 'daily_digest');

  const alreadyExists = (digestRows ?? []).some(
    (row) => formatDateKeyInTz(row.created_at as string, getDisplayTimezone()) === today
  );

  if (alreadyExists) return;

  const todaysSessions = sessions.filter(
    (s) => s.plannedDate === today && s.status === 'scheduled'
  );

  if (todaysSessions.length === 0) return;

  const items = todaysSessions
    .map((s) => {
      const name = getSessionDisplayName(classes, _students, s);
      return `${name} @ ${s.plannedTime}`;
    })
    .join(', ');

  await createReminder({
    user_id: userData.user.id,
    type: 'daily_digest',
    title: tr('reminderText.today', { count: todaysSessions.length }),
    body: items,
    scheduled_at: toUtcIso(today, dailyDigestTime, getDisplayTimezone()),
  });
}
import { useI18n } from '../../i18n';
import type { ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';
import { MonthView } from '../MonthView';
import { Button } from '../Button';
import { Card, SectionHeader, StatTile } from './shared';
import { getBillingDate, isDateInPeriod, resolveSessionCharge } from '../../utils/billing';
import type { BillingPeriod, BillingRange } from '../../utils/billing';
import { DEFAULT_TIMEZONE } from '../../utils/timezone';
import type { Class, Enrollment, Session, Student } from '../../types';

type Format = (value: number) => string;

const STATUS_STYLES: Record<Session['status'], string> = {
  completed: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/25 dark:text-emerald-400',
  scheduled: 'bg-indigo-50 text-indigo-700 dark:bg-indigo-900/25 dark:text-indigo-400',
  moved: 'bg-orange-50 text-orange-700 dark:bg-orange-900/25 dark:text-orange-400',
  cancelled: 'bg-red-50 text-red-700 dark:bg-red-900/25 dark:text-red-400',
  holiday: 'bg-slate-100 text-slate-600 dark:bg-gray-700 dark:text-gray-300',
};

interface DetailProps {
  period: BillingPeriod;
  range: BillingRange;
  sessions: Session[];
  students: Student[];
  classes: Class[];
  enrollments: Enrollment[];
  format: Format;
  onBack: () => void;
  onMonthChange: (offset: number) => void;
}

function DetailShell({
  title,
  subtitle,
  color,
  onBack,
  children,
}: {
  title: string;
  subtitle: string;
  color?: string;
  onBack: () => void;
  children: ReactNode;
}) {
  return (
    <div className="space-y-5">
      <Button variant="ghost" onClick={onBack} className="px-0">
        <span className="inline-flex items-center gap-1.5">
          <ArrowLeft className="h-4 w-4" /> Back to billing
        </span>
      </Button>
      <div className="flex items-center gap-3">
        <span
          className="h-4 w-4 shrink-0 rounded-full ring-4 ring-slate-100 dark:ring-gray-800"
          style={{ backgroundColor: color || 'var(--accent)' }}
        />
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">{title}</h2>
          <p className="text-xs text-slate-500 dark:text-gray-400">{subtitle}</p>
        </div>
      </div>
      {children}
    </div>
  );
}

function SessionList({
  sessions,
  students,
  classes,
  enrollments,
  format,
}: {
  sessions: Session[];
  students: Student[];
  classes: Class[];
  enrollments: Enrollment[];
  format: Format;
}) {
  const { t } = useI18n();
  if (sessions.length === 0) {
    return (
      <div className="px-4 py-10 text-center text-sm text-slate-500 dark:text-gray-400">
        {t('billing.noSessionsPeriod')}
      </div>
    );
  }
  return (
    <ul className="divide-y divide-slate-100 dark:divide-gray-700/70">
      {sessions.map((session) => {
        const charge = resolveSessionCharge(session, students, enrollments, classes);
        const dateLabel = new Date(`${session.plannedDate}T00:00:00`).toLocaleDateString('en-US', {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
        });
        return (
          <li key={session.id} className="flex items-center gap-3 px-4 py-2.5">
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium text-slate-800 dark:text-gray-100">
                {dateLabel} · {session.plannedTime.slice(0, 5)}
              </div>
              <div className="mt-0.5 text-xs text-slate-500 dark:text-gray-500">
                {session.durationMinutes} min
                {session.classId && ` · ${classes.find((c) => c.id === session.classId)?.name ?? t('billing.class')}`}
                {!session.classId && session.studentId &&
                  ` · ${students.find((s) => s.id === session.studentId)?.name ?? t('common.student')}`}
                {session.guestName && ` · ${session.guestName}`}
              </div>
            </div>
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${STATUS_STYLES[session.status]}`}>
              {session.status}
            </span>
            <span
              className={`min-w-[76px] text-right text-sm font-semibold tabular-nums ${
                session.status === 'cancelled'
                  ? 'text-red-500 line-through'
                  : session.status === 'completed'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-slate-700 dark:text-gray-200'
              }`}
            >
              {format(charge)}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function DetailStats({
  projected,
  earned,
  received,
  lost,
  hours,
  format,
}: {
  projected: number;
  earned: number;
  received: number;
  lost: number;
  hours: number;
  format: Format;
}) {
  const { t } = useI18n();
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
      <StatTile label={t('billing.projected')} value={format(projected)} />
      <StatTile label={t('billing.earned')} value={format(earned)} tone="emerald" />
      <StatTile label={t('billing.received')} value={format(received)} tone="indigo" />
      <StatTile label={t('billing.lost')} value={format(lost)} tone="red" />
      <StatTile label={t('billing.hours')} value={hours.toFixed(1)} sub="completed" />
    </div>
  );
}

function computeDetail(sessions: Session[], students: Student[], enrollments: Enrollment[], classes: Class[], period: BillingPeriod) {
  const charge = (s: Session) => resolveSessionCharge(s, students, enrollments, classes);
  const inPeriod = (date: string | null) => !!date && isDateInPeriod(date, period);
  const planned = sessions.filter((s) => inPeriod(s.plannedDate));
  const completed = sessions.filter(
    (s) => s.status === 'completed' && inPeriod(getBillingDate(s))
  );
  return {
    planned,
    projected: planned.filter((s) => s.status !== 'cancelled').reduce((sum, s) => sum + charge(s), 0),
    earned: completed.reduce((sum, s) => sum + charge(s), 0),
    lost: planned.filter((s) => s.status === 'cancelled').reduce((sum, s) => sum + charge(s), 0),
    hours: completed.reduce((sum, s) => sum + s.durationMinutes / 60, 0),
  };
}

export function StudentBillingDetail({
  studentId,
  received,
  period,
  range,
  sessions,
  students,
  classes,
  enrollments,
  format,
  onBack,
  onMonthChange,
}: DetailProps & { studentId: string; received: number }) {
  const { t } = useI18n();
  const student = students.find((s) => s.id === studentId);
  const ownSessions = sessions.filter((s) => !s.classId && s.studentId === studentId);
  const detail = computeDetail(ownSessions, students, enrollments, classes, period);

  return (
    <DetailShell
      title={student?.name ?? t('billing.formerStudent')}
      subtitle={t('billing.oneOnOneDetail')}
      color={student?.color}
      onBack={onBack}
    >
      <DetailStats {...detail} received={received} format={format} />
      {range === 'month' && (
        <MonthView
          monthStart={period.startDate}
          timezone={student?.timezone || DEFAULT_TIMEZONE}
          students={students}
          classes={classes}
          enrollments={enrollments}
          sessions={detail.planned}
          onMonthChange={onMonthChange}
          inlineDetail
        />
      )}
      <Card className="overflow-hidden">
        <div className="border-b border-slate-100 dark:border-gray-700/70 px-4 py-3">
          <SectionHeader title={t('billing.sessions')} subtitle={t('billing.eachOneOnOneBilled')} />
        </div>
        <SessionList
          sessions={detail.planned}
          students={students}
          classes={classes}
          enrollments={enrollments}
          format={format}
        />
      </Card>
    </DetailShell>
  );
}

export function ClassBillingDetail({
  classId,
  received,
  period,
  range,
  sessions,
  students,
  classes,
  enrollments,
  format,
  onBack,
  onMonthChange,
}: DetailProps & { classId: string; received: number }) {
  const { t } = useI18n();
  const cls = classes.find((c) => c.id === classId);
  const classSessions = sessions.filter((s) => s.classId === classId);
  const detail = computeDetail(classSessions, students, enrollments, classes, period);
  const roster = enrollments.filter((e) => e.classId === classId && e.status === 'active');
  const timezone = students.find((s) => s.id === roster[0]?.studentId)?.timezone || DEFAULT_TIMEZONE;

  return (
    <DetailShell
      title={cls?.name ?? t('billing.unknownClass')}
      subtitle={t('billing.groupDetail')}
      color={cls?.color}
      onBack={onBack}
    >
      <DetailStats {...detail} received={received} format={format} />
      <Card className="p-4">
        <SectionHeader
          title={t('billing.enrolledStudents')}
          subtitle={t('billing.activeNotMultiplied', { count: roster.length })}
        />
        {roster.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500 dark:text-gray-400">{t('billing.noEnrollments')}</p>
        ) : (
          <div className="mt-3 flex flex-wrap gap-2">
            {roster.map((enrollment) => {
              const student = students.find((s) => s.id === enrollment.studentId);
              return (
                <span
                  key={enrollment.id}
                  className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 dark:bg-gray-700/60 px-2.5 py-1 text-xs text-slate-700 dark:text-gray-200"
                >
                  <span className="h-2 w-2 rounded-full" style={{ background: student?.color || 'var(--accent)' }} />
                  {student?.name ?? t('billing.formerStudent')}
                </span>
              );
            })}
          </div>
        )}
      </Card>
      {range === 'month' && (
        <MonthView
          monthStart={period.startDate}
          timezone={timezone}
          students={students}
          classes={classes}
          enrollments={enrollments}
          sessions={detail.planned}
          onMonthChange={onMonthChange}
          inlineDetail
        />
      )}
      <Card className="overflow-hidden">
        <div className="border-b border-slate-100 dark:border-gray-700/70 px-4 py-3">
          <SectionHeader title={t('billing.sessions')} subtitle={t('billing.oneChargePerSession')} />
        </div>
        <SessionList
          sessions={detail.planned}
          students={students}
          classes={classes}
          enrollments={enrollments}
          format={format}
        />
      </Card>
    </DetailShell>
  );
}


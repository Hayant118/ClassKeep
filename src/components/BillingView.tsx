import { useI18n } from '../i18n';
import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Download,
  Layers3,
  Search,
  UserRound,
  Users,
} from 'lucide-react';
import { useSessions } from '../hooks/useSessions';
import { useEnrollments } from '../hooks/useEnrollments';
import { usePayments } from '../hooks/usePayments';
import { useBilling } from '../hooks/useBilling';
import { usePreferences } from '../hooks/usePreferences';
import type { BillingEntity, BillingRange } from '../utils/billing';
import {
  formatCurrency as formatCurrencyBase,
  formatCurrencyCompact as formatCurrencyCompactBase,
  getPeriodFor,
  periodKey,
  periodLabel,
} from '../utils/billing';
import type { Class, Session, Student } from '../types';
import {
  Card,
  Delta,
  EmptyState,
  ProgressBar,
  SearchInput,
  SectionHeader,
  SegmentedControl,
  StatTile,
} from './billing/shared';
import {
  CancellationChart,
  ConcentrationChart,
  EarningsChart,
  IncomeHeatmap,
  RevenueMixChart,
  StudentTrendChart,
} from './billing/BillingCharts';
import { ClassBillingDetail, StudentBillingDetail } from './billing/BillingDetails';

type TabKey = 'overview' | 'students' | 'classes';
type IncomeView = 'all' | 'individual' | 'group';
type SortKey = 'income' | 'sessions' | 'name';

interface BillingViewProps {
  sessions?: Session[];
  classes: Class[];
  students: Student[];
}

export function BillingView({ sessions: sessionsProp, classes, students }: BillingViewProps) {
  const { t } = useI18n();
  const { sessions: fetchedSessions, loading: sessionsLoading, error: sessionsError } = useSessions();
  const { enrollments, loading: enrollmentsLoading } = useEnrollments();
  const { payments, fetchPayments, loading: paymentsLoading } = usePayments();
  const { preferences, setPreferences } = usePreferences();

  const currency = preferences.currency || '¥';
  const format = (amount: number) => formatCurrencyBase(amount, currency);
  const compact = (amount: number) => formatCurrencyCompactBase(amount, currency);
  const primaryMetric = preferences.billingPrimaryMetric ?? 'earned';

  const [tab, setTab] = useState<TabKey>('overview');
  const [range, setRange] = useState<BillingRange>('month');
  const [offset, setOffset] = useState(0);
  const [incomeView, setIncomeView] = useState<IncomeView>('all');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<SortKey>('income');
  const [detail, setDetail] = useState<{ kind: 'student' | 'class'; id: string } | null>(null);
  const [expandedFamilies, setExpandedFamilies] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    void fetchPayments();
  }, [fetchPayments]);

  const allSessions = sessionsProp ?? fetchedSessions;
  const sessions = useMemo(() => {
    if (incomeView === 'individual') return allSessions.filter((s) => !s.classId);
    if (incomeView === 'group') return allSessions.filter((s) => !!s.classId);
    return allSessions;
  }, [allSessions, incomeView]);

  const period = useMemo(() => getPeriodFor(range, offset), [range, offset]);
  const label = periodLabel(period.startDate, range);
  const billing = useBilling(sessions, students, classes, enrollments, payments, period, range);
  const { summary, entities, series, concentration, heatmap, studentMetrics, classMetrics } = billing;

  const sortedStudents = useMemo(
    () => sortEntities(entities.filter((entity) => entity.kind !== 'class'), sort, search),
    [entities, sort, search]
  );
  const sortedClasses = useMemo(
    () => sortEntities(entities.filter((entity) => entity.kind === 'class'), sort, search),
    [entities, sort, search]
  );

  const familyGroups = useMemo(() => {
    const groups = new Map<string, typeof studentMetrics>();
    const solo: typeof studentMetrics = [];
    for (const metric of studentMetrics) {
      const family = students.find((s) => s.id === metric.studentId)?.familyGroup?.trim();
      if (family) {
        groups.set(family, [...(groups.get(family) ?? []), metric]);
      } else {
        solo.push(metric);
      }
    }
    return {
      families: Array.from(groups.entries())
        .map(([name, members]) => ({ name, members }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      solo: [...solo].sort((a, b) => b.income - a.income),
    };
  }, [studentMetrics, students]);

  const detailSessions = useMemo(() => {
    if (!detail) return [];
    return detail.kind === 'student'
      ? sessions.filter((s) => !s.classId && s.studentId === detail.id)
      : sessions.filter((s) => s.classId === detail.id);
  }, [detail, sessions]);

  const receivedForDetail = detail
    ? entities.find((entity) => entity.id === `${detail.kind}:${detail.id}`)?.received ?? 0
    : 0;

  const exportCsv = () => {
    const rows: string[][] = [
      [t('billing.type'), t('billing.name'), t('billing.income'), t('billing.collected'), t('billing.sessions'), t('billing.hours')],
      ...entities.map((entity) => [
        entity.kind,
        entity.name,
        entity.income.toFixed(2),
        (entity.received ?? 0).toFixed(2),
        String(entity.sessionCount),
        entity.hours.toFixed(2),
      ]),
    ];
    const csv = rows
      .map((row) => row.map((cell) => `"${cell.replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `billing-${range}-${periodKey(period)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const openDetail = (entity: BillingEntity) => {
    if (entity.kind !== 'student' && entity.kind !== 'class') return;
    setDetail({ kind: entity.kind, id: entity.id.slice(entity.kind.length + 1) });
  };

  if (sessionsLoading || enrollmentsLoading || paymentsLoading) {
    return (
      <div className="flex h-64 items-center justify-center text-sm text-slate-500 dark:text-gray-400">
        Loading billing data...
      </div>
    );
  }

  if (detail) {
    const shared = {
      period,
      range,
      sessions: detailSessions,
      students,
      classes,
      enrollments,
      format,
      onBack: () => setDetail(null),
      onMonthChange: (change: number) => setOffset((current) => current + change),
    };
    return detail.kind === 'student' ? (
      <StudentBillingDetail {...shared} studentId={detail.id} received={receivedForDetail} />
    ) : (
      <ClassBillingDetail {...shared} classId={detail.id} received={receivedForDetail} />
    );
  }

  const headline = primaryMetric === 'earned' ? summary.earned : summary.projected;
  const earnedPercent = summary.projected > 0 ? Math.round((summary.earned / summary.projected) * 100) : 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">{t('billing.title')}</h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-gray-400">
            Income, collections, and profitability at a glance
          </p>
        </div>
        <button
          type="button"
          onClick={exportCsv}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm font-medium text-slate-700 dark:text-gray-200 hover:bg-slate-50 dark:hover:bg-gray-700"
        >
          <Download className="h-4 w-4" /> Export CSV
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <SegmentedControl
          value={range}
          onChange={(value) => {
            setRange(value);
            setOffset(0);
          }}
          options={[
            { value: 'month', label: t('billing.month') },
            { value: 'quarter', label: t('billing.quarter') },
            { value: 'year', label: t('billing.year') },
          ]}
        />
        <div className="flex items-center gap-1 rounded-xl border border-slate-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-1">
          <button
            type="button"
            onClick={() => setOffset((value) => value - 1)}
            className="rounded-lg px-2.5 py-1.5 text-sm text-slate-600 dark:text-gray-300 hover:bg-slate-100 dark:hover:bg-gray-700"
            aria-label={t('billing.prevPeriod')}
          >
            <ChevronRight className="h-4 w-4 rotate-180" />
          </button>
          <button
            type="button"
            onClick={() => setOffset(0)}
            title={t('billing.currentPeriod')}
            className="min-w-[112px] text-center text-sm font-semibold text-slate-800 dark:text-gray-100"
          >
            {label}
          </button>
          <button
            type="button"
            onClick={() => setOffset((value) => value + 1)}
            className="rounded-lg px-2.5 py-1.5 text-sm text-slate-600 dark:text-gray-300 hover:bg-slate-100 dark:hover:bg-gray-700"
            aria-label={t('billing.nextPeriod')}
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
        <SegmentedControl
          size="sm"
          value={incomeView}
          onChange={setIncomeView}
          options={[
            { value: 'all', label: t('common.all') },
            { value: 'individual', label: '1-on-1' },
            { value: 'group', label: t('billing.groups') },
          ]}
        />
        <SegmentedControl
          size="sm"
          value={primaryMetric}
          onChange={(value) => setPreferences({ billingPrimaryMetric: value })}
          options={[
            { value: 'earned', label: t('billing.earned') },
            { value: 'projected', label: t('billing.projected') },
          ]}
        />
      </div>

      <Card className="relative overflow-hidden p-5">
        <div className="absolute inset-x-0 top-0 h-1 bg-[var(--accent)]" />
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-gray-500">
              {label} · {primaryMetric === 'earned' ? t('billing.incomeEarned') : t('billing.incomeProjected')}
            </p>
            <p className="mt-1.5 text-4xl font-bold tracking-tight tabular-nums text-slate-900 dark:text-white">
              {format(headline)}
            </p>
            <p className="mt-1 text-sm text-slate-500 dark:text-gray-400">
              {summary.completed} completed · {summary.cancelled} cancelled · {summary.hours.toFixed(1)} hours
            </p>
          </div>
          <div className="flex flex-col items-start gap-1.5 sm:items-end">
            <Delta value={summary.momChange} label={t('billing.vsPrior')} />
            <Delta value={summary.yoyChange} label={t('billing.vsYearAgo')} />
          </div>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <StatTile label={t('billing.projected')} value={format(summary.projected)} />
          <StatTile label={t('billing.collected')} value={format(summary.collected)} tone="emerald" />
          <StatTile
            label={t('billing.outstanding')}
            value={format(summary.outstanding)}
            sub={summary.overpaid > 0 ? `${format(summary.overpaid)} overpaid` : undefined}
            tone="amber"
          />
          <StatTile
            label={t('billing.prepaidBalance')}
            value={format(summary.prepaidBalance)}
            sub={summary.lowBalanceCount ? `${summary.lowBalanceCount} low balance` : undefined}
            tone="indigo"
          />
        </div>

        <div className="mt-4">
          <div className="mb-1.5 flex items-center justify-between text-xs text-slate-500 dark:text-gray-400">
            <span>{t('billing.earnedAgainstProjection')}</span>
            <span className="font-semibold tabular-nums">{earnedPercent}%</span>
          </div>
          <ProgressBar value={summary.earned} max={summary.projected} />
        </div>
        <p className="mt-3 text-[11px] leading-relaxed text-slate-400 dark:text-gray-500">
          Outstanding compares income earned in this period with payments received in the same period.
          Prepaid balances are shown separately and are not counted as new income.
        </p>
      </Card>

      {sessionsError && (
        <div className="flex items-center gap-2 rounded-xl bg-red-50 dark:bg-red-900/20 px-4 py-3 text-sm text-red-700 dark:text-red-400">
          <AlertTriangle className="h-4 w-4" /> Some sessions could not be loaded: {sessionsError}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <SectionHeader
          title={`${label} breakdown`}
          subtitle={t('billing.incomeNote')}
        />
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <div className="w-40 pl-7 sm:w-52">
              <SearchInput value={search} onChange={setSearch} placeholder={t('billing.searchNames')} />
            </div>
          </div>
          <SegmentedControl
            size="sm"
            value={sort}
            onChange={setSort}
            options={[
              { value: 'income', label: t('billing.income') },
              { value: 'sessions', label: t('billing.sessions') },
              { value: 'name', label: t('billing.name') },
            ]}
          />
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {incomeView !== 'group' && (
          <BreakdownPanel
            title="1-on-1 students"
            subtitle={t('billing.eachStudentOnly')}
            rows={sortedStudents}
            format={format}
            onSelect={openDetail}
            emptyLabel={
              search ? t('billing.noStudentMatch') : t('billing.noOneOnOneIncome')
            }
          />
        )}
        {incomeView !== 'individual' && (
          <BreakdownPanel
            title={t('billing.groupClasses')}
            subtitle={t('billing.oneChargePerClass')}
            rows={sortedClasses}
            format={format}
            onSelect={openDetail}
            emptyLabel={search ? t('billing.noClassMatch') : t('billing.noGroupIncome')}
          />
        )}
      </div>

      <SegmentedControl
        value={tab}
        onChange={setTab}
        options={[
          { value: 'overview', label: t('billing.overview') },
          { value: 'students', label: t('billing.students') },
          { value: 'classes', label: t('billing.classes') },
        ]}
      />

      {tab === 'overview' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <StatTile label="Avg / session" value={format(summary.averageSessionRate)} />
            <StatTile label="Revenue / hour" value={format(summary.revenuePerHour)} />
            <StatTile label={t('billing.activeStudents')} value={summary.activeStudents} sub={`${summary.activeClasses} classes`} />
            <StatTile
              label={t('billing.cancellationRate')}
              value={`${(summary.cancellationRate * 100).toFixed(1)}%`}
              sub={format(summary.cancelledLoss)}
              tone={summary.cancellationRate > 0.1 ? 'red' : 'default'}
            />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <EarningsChart data={series} format={format} compact={compact} />
            <RevenueMixChart data={series} format={format} compact={compact} />
            <ConcentrationChart data={concentration} total={summary.earned} format={format} />
            <CancellationChart data={series} format={format} compact={compact} />
          </div>
          <IncomeHeatmap data={heatmap} format={format} />
        </div>
      )}

      {tab === 'students' && (
        <div className="space-y-4">
          {studentMetrics.length === 0 ? (
            <Card>
              <EmptyState
                icon={<UserRound className="h-8 w-8" />}
                title="No 1-on-1 students"
                description={t('billing.groupIncomeNote')}
              />
            </Card>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {familyGroups.families.map((family) => {
                const expanded = expandedFamilies.has(family.name);
                const income = family.members.reduce((sum, member) => sum + member.income, 0);
                return (
                  <Card key={family.name} className="border-[var(--accent-soft-strong)] bg-[var(--accent-soft)] p-4">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedFamilies((previous) => {
                          const next = new Set(previous);
                          if (next.has(family.name)) next.delete(family.name);
                          else next.add(family.name);
                          return next;
                        })
                      }
                      className="flex w-full items-center gap-2 text-left"
                      aria-expanded={expanded}
                    >
                      <Users className="h-4 w-4 text-[var(--accent)]" />
                      <span className="font-semibold text-slate-900 dark:text-white">{family.name}</span>
                      <span className="rounded-full bg-white/70 dark:bg-gray-800/70 px-2 py-0.5 text-[11px] text-slate-600 dark:text-gray-300">
                        {family.members.length} members
                      </span>
                      <span className="ml-auto text-slate-500">
                        {expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                      </span>
                    </button>
                    <div className="mt-3 grid grid-cols-3 gap-2 text-sm">
                      <div>
                        <div className="text-[11px] text-slate-500 dark:text-gray-400">{label}</div>
                        <div className="font-semibold tabular-nums text-slate-900 dark:text-white">{format(income)}</div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500 dark:text-gray-400">{t('billing.sessions')}</div>
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {family.members.reduce((sum, m) => sum + m.sessionCount, 0)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500 dark:text-gray-400">{t('billing.allTime')}</div>
                        <div className="font-semibold tabular-nums text-slate-900 dark:text-white">
                          {compact(family.members.reduce((sum, m) => sum + m.allTimeIncome, 0))}
                        </div>
                      </div>
                    </div>
                    {expanded && (
                      <ul className="mt-3 space-y-1 border-t border-slate-200/70 dark:border-gray-700/70 pt-2">
                        {family.members.map((member) => (
                          <li key={member.studentId} className="flex items-center gap-2 text-sm">
                            <button
                              type="button"
                              onClick={() => setDetail({ kind: 'student', id: member.studentId })}
                              className="flex min-w-0 flex-1 items-center gap-2 text-left font-medium text-slate-700 dark:text-gray-200 hover:text-[var(--accent)]"
                            >
                              <span
                                className="h-2.5 w-2.5 shrink-0 rounded-full"
                                style={{ background: member.color || 'var(--accent)' }}
                              />
                              <span className="truncate">{member.studentName}</span>
                            </button>
                            <span className="tabular-nums text-slate-600 dark:text-gray-300">
                              {format(member.income)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </Card>
                );
              })}
              {familyGroups.solo.map((metric) => (
                <Card key={metric.studentId} className="p-4">
                  <button
                    type="button"
                    onClick={() => setDetail({ kind: 'student', id: metric.studentId })}
                    className="w-full text-left"
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className="h-3 w-3 rounded-full"
                        style={{ background: metric.color || 'var(--accent)' }}
                      />
                      <span className="font-semibold text-slate-900 dark:text-white">{metric.studentName}</span>
                      <ChevronRight className="ml-auto h-4 w-4 text-slate-400" />
                    </div>
                    <div className="mt-3 grid grid-cols-4 gap-2 text-sm">
                      <div>
                        <div className="text-[11px] text-slate-500 dark:text-gray-400">{label}</div>
                        <div className="font-semibold tabular-nums text-slate-900 dark:text-white">
                          {compact(metric.income)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500 dark:text-gray-400">{t('billing.sessions')}</div>
                        <div className="font-semibold text-slate-900 dark:text-white">{metric.sessionCount}</div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500 dark:text-gray-400">{t('billing.avg')}</div>
                        <div className="font-semibold tabular-nums text-slate-900 dark:text-white">
                          {compact(metric.averageRate)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500 dark:text-gray-400">{t('billing.received')}</div>
                        <div className="font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                          {compact(metric.received)}
                        </div>
                      </div>
                    </div>
                    <div className="mt-3">
                      <StudentTrendChart
                        data={metric.trend}
                        color={metric.color || '#6366f1'}
                        format={format}
                        compact={compact}
                      />
                    </div>
                  </button>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'classes' && (
        <div className="space-y-4">
          {classMetrics.length === 0 ? (
            <Card>
              <EmptyState
                icon={<Layers3 className="h-8 w-8" />}
                title={t('billing.noClassesYet')}
                description={t('billing.groupBillingNote')}
              />
            </Card>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {classMetrics.map((metric) => (
                <Card key={metric.classId} className="p-4">
                  <button
                    type="button"
                    onClick={() => setDetail({ kind: 'class', id: metric.classId })}
                    className="w-full text-left"
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className="h-3 w-3 rounded-full"
                        style={{ background: metric.color || 'var(--accent)' }}
                      />
                      <span className="font-semibold text-slate-900 dark:text-white">{metric.className}</span>
                      <ChevronRight className="ml-auto h-4 w-4 text-slate-400" />
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                      <StatTile label={label} value={compact(metric.income)} />
                      <StatTile label={t('billing.sessions')} value={metric.sessionCount} />
                      <StatTile label={t('billing.students')} value={metric.enrolledCount} />
                      <StatTile label={t('billing.received')} value={compact(metric.received)} tone="emerald" />
                    </div>
                    <div className="mt-3 text-[11px] text-slate-500 dark:text-gray-500">
                      {metric.hours.toFixed(1)} hours · {format(metric.averageRate)} per session · billed once per session
                    </div>
                  </button>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function sortEntities<T extends { name: string; income: number; sessionCount: number }>(
  rows: T[],
  sort: SortKey,
  search: string
): T[] {
  const query = search.trim().toLowerCase();
  const filtered = query ? rows.filter((row) => row.name.toLowerCase().includes(query)) : rows;
  return [...filtered].sort((a, b) => {
    if (sort === 'name') return a.name.localeCompare(b.name);
    if (sort === 'sessions') return b.sessionCount - a.sessionCount;
    return b.income - a.income;
  });
}

function BreakdownPanel({
  title,
  subtitle,
  rows,
  format,
  onSelect,
  emptyLabel,
}: {
  title: string;
  subtitle: string;
  rows: BillingEntity[];
  format: (value: number) => string;
  onSelect: (entity: BillingEntity) => void;
  emptyLabel: string;
}) {
  const total = rows.reduce((sum, row) => sum + row.income, 0);
  const collected = rows.reduce((sum, row) => sum + (row.received ?? 0), 0);
  return (
    <Card className="overflow-hidden">
      <div className="border-b border-slate-100 dark:border-gray-700/70 px-4 py-3">
        <SectionHeader title={title} subtitle={subtitle} />
      </div>
      {rows.length === 0 ? (
        <EmptyState title={emptyLabel} />
      ) : (
        <>
          <ul className="divide-y divide-slate-100 dark:divide-gray-700/70">
            {rows.map((row) => (
              <li key={row.id}>
                <button
                  type="button"
                  onClick={() => onSelect(row)}
                  className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-slate-50 dark:hover:bg-gray-700/40"
                >
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ background: row.color || 'var(--accent)' }}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-slate-800 dark:text-gray-100">
                      {row.name}
                    </span>
                    <span className="block text-xs text-slate-500 dark:text-gray-500">
                      {row.sessionCount} session{row.sessionCount === 1 ? '' : 's'} · {row.hours.toFixed(1)} h
                    </span>
                  </span>
                  <span className="text-right">
                    <span className="block text-sm font-semibold tabular-nums text-slate-900 dark:text-white">
                      {format(row.income)}
                    </span>
                    <span className="block text-[10px] text-emerald-600 dark:text-emerald-400">
                      {format(row.received ?? 0)} in
                    </span>
                  </span>
                  {(row.kind === 'student' || row.kind === 'class') && (
                    <ChevronRight className="h-4 w-4 shrink-0 text-slate-300 dark:text-gray-600" />
                  )}
                </button>
              </li>
            ))}
          </ul>
          <div className="flex items-center justify-between border-t border-slate-100 dark:border-gray-700/70 bg-slate-50/60 dark:bg-gray-900/30 px-4 py-2.5 text-xs">
            <span className="text-slate-500 dark:text-gray-400">
              {rows.length} source{rows.length === 1 ? '' : 's'}
            </span>
            <span className="flex items-center gap-3 font-semibold tabular-nums text-slate-800 dark:text-gray-100">
              {format(total)}
              <span className="font-normal text-emerald-600 dark:text-emerald-400">{format(collected)} in</span>
            </span>
          </div>
        </>
      )}
    </Card>
  );
}


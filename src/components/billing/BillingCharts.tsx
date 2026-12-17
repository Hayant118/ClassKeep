import { useI18n } from '../../i18n';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Card, EmptyState, SectionHeader } from './shared';
import type { ConcentrationSlice } from '../../hooks/useBilling';
import type { HeatmapPoint, SeriesPoint } from '../../utils/billing';

type Format = (value: number) => string;

interface TooltipEntry {
  name?: string;
  value?: number | string;
  color?: string;
  dataKey?: string | number;
}

function ChartTooltip({
  active,
  payload,
  label,
  format,
}: {
  active?: boolean;
  payload?: TooltipEntry[];
  label?: string;
  format: Format;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl border border-slate-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-3 py-2 shadow-lg">
      {label && <div className="mb-1 text-xs font-medium text-slate-500 dark:text-gray-400">{label}</div>}
      {payload.map((entry, index) => (
        <div key={`${entry.dataKey ?? index}`} className="flex items-center justify-between gap-4 text-xs">
          <span className="flex items-center gap-1.5 text-slate-600 dark:text-gray-300">
            <span className="h-2 w-2 rounded-full" style={{ background: entry.color }} />
            {entry.name}
          </span>
          <span className="font-semibold tabular-nums text-slate-900 dark:text-white">
            {format(Number(entry.value ?? 0))}
          </span>
        </div>
      ))}
    </div>
  );
}

const axisTick = { fill: 'var(--chart-axis)', fontSize: 11 };
const gridStroke = 'var(--chart-grid)';

export function EarningsChart({
  data,
  format,
  compact,
}: {
  data: SeriesPoint[];
  format: Format;
  compact: Format;
}) {
  const { t } = useI18n();
  return (
    <Card className="p-4">
      <SectionHeader
        title={t('charts.earnedVsCollected')}
        subtitle={t('charts.earnedVsCollectedHint')}
      />
      {data.every((point) => point.earned === 0 && point.collected === 0 && point.projected === 0) ? (
        <EmptyState title={t('charts.noIncomeWindow')} description={t('charts.noIncomeHint')} />
      ) : (
        <div className="mt-4 h-[280px]">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 6" stroke={gridStroke} vertical={false} />
              <XAxis dataKey="label" tick={axisTick} tickLine={false} axisLine={{ stroke: gridStroke }} />
              <YAxis tickFormatter={compact} tick={axisTick} tickLine={false} axisLine={false} width={56} />
              <Tooltip content={<ChartTooltip format={format} />} cursor={{ fill: 'rgba(148,163,184,0.08)' }} />
              <Legend wrapperStyle={{ fontSize: 11, paddingTop: 8 }} />
              <Bar name={t('billing.earned')} dataKey="earned" fill="var(--accent)" radius={[4, 4, 0, 0]} maxBarSize={22} />
              <Bar name={t('billing.collected')} dataKey="collected" fill="#10b981" radius={[4, 4, 0, 0]} maxBarSize={22} />
              <Line
                name={t('billing.projected')}
                type="monotone"
                dataKey="projected"
                stroke="#f59e0b"
                strokeWidth={2}
                strokeDasharray="5 4"
                dot={false}
                activeDot={{ r: 4 }}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}
    </Card>
  );
}

export function RevenueMixChart({
  data,
  format,
  compact,
}: {
  data: SeriesPoint[];
  format: Format;
  compact: Format;
}) {
  const { t } = useI18n();
  return (
    <Card className="p-4">
      <SectionHeader title={t('charts.revenueMix')} subtitle={t('charts.revenueMixHint')} />
      {data.every((point) => point.oneOnOne === 0 && point.group === 0) ? (
        <EmptyState title={t('charts.noCompleted')} />
      ) : (
        <div className="mt-4 h-[280px]">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 6" stroke={gridStroke} vertical={false} />
              <XAxis dataKey="label" tick={axisTick} tickLine={false} axisLine={{ stroke: gridStroke }} />
              <YAxis tickFormatter={compact} tick={axisTick} tickLine={false} axisLine={false} width={56} />
              <Tooltip content={<ChartTooltip format={format} />} cursor={{ fill: 'rgba(148,163,184,0.08)' }} />
              <Legend wrapperStyle={{ fontSize: 11, paddingTop: 8 }} />
              <Bar name={t('calendar.oneOnOne')} dataKey="oneOnOne" stackId="mix" fill="#6366f1" maxBarSize={28} />
              <Bar name={t('charts.group')} dataKey="group" stackId="mix" fill="#06b6d4" radius={[4, 4, 0, 0]} maxBarSize={28} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </Card>
  );
}

export function CancellationChart({
  data,
  format,
  compact,
}: {
  data: SeriesPoint[];
  format: Format;
  compact: Format;
}) {
  const { t } = useI18n();
  return (
    <Card className="p-4">
      <SectionHeader title={t('charts.lostToCancellations')} subtitle={t('charts.lostHint')} />
      {data.every((point) => point.cancelledLoss === 0) ? (
        <EmptyState title={t('charts.noCancelled')} description={t('charts.noCancelledHint')} />
      ) : (
        <div className="mt-4 h-[240px]">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 6" stroke={gridStroke} vertical={false} />
              <XAxis dataKey="label" tick={axisTick} tickLine={false} axisLine={{ stroke: gridStroke }} />
              <YAxis tickFormatter={compact} tick={axisTick} tickLine={false} axisLine={false} width={56} />
              <Tooltip content={<ChartTooltip format={format} />} cursor={{ fill: 'rgba(239,68,68,0.06)' }} />
              <Bar name={t('billing.lost')} dataKey="cancelledLoss" fill="#ef4444" radius={[4, 4, 0, 0]} maxBarSize={24} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </Card>
  );
}

export function ConcentrationChart({
  data,
  total,
  format,
}: {
  data: ConcentrationSlice[];
  total: number;
  format: Format;
}) {
  const { t } = useI18n();
  return (
    <Card className="p-4">
      <SectionHeader title={t('charts.revenueConcentration')} subtitle={t('charts.concentrationHint')} />
      {data.length === 0 ? (
        <EmptyState title={t('charts.noIncomeCompare')} />
      ) : (
        <>
          <div className="relative mt-2 h-[230px]">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={data}
                  dataKey="value"
                  nameKey="name"
                  innerRadius={66}
                  outerRadius={100}
                  paddingAngle={2}
                  stroke="none"
                >
                  {data.map((slice, index) => (
                    <Cell key={`${slice.name}-${index}`} fill={slice.color ?? '#6366f1'} />
                  ))}
                </Pie>
                <Tooltip content={<ChartTooltip format={format} />} />
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-[11px] uppercase tracking-wide text-slate-500 dark:text-gray-500">{t('charts.total')}</span>
              <span className="text-lg font-bold tabular-nums text-slate-900 dark:text-white">{format(total)}</span>
            </div>
          </div>
          <ul className="mt-2 space-y-1.5">
            {data.map((slice) => (
              <li key={slice.name} className="flex items-center gap-2 text-xs">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: slice.color ?? '#6366f1' }} />
                <span className="min-w-0 flex-1 truncate text-slate-600 dark:text-gray-300">{slice.name}</span>
                <span className="tabular-nums text-slate-500 dark:text-gray-500">
                  {(slice.percent * 100).toFixed(0)}%
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}

export function IncomeHeatmap({
  data,
  format,
}: {
  data: HeatmapPoint[];
  format: Format;
}) {
  const { t } = useI18n();
  const max = Math.max(...data.map((point) => point.earned), 0);
  return (
    <Card className="p-4">
      <SectionHeader title={t('charts.dailyActivity')} subtitle={t('charts.dailyHint')} />
      <div className="mt-4 grid grid-cols-7 gap-1.5">
        {data.map((point) => {
          const intensity = max > 0 ? point.earned / max : 0;
          return (
            <div
              key={point.date}
              title={`${point.date} · ${point.sessionCount} session(s) · ${format(point.earned)}`}
              className="flex aspect-square flex-col items-center justify-center rounded-lg bg-slate-100 dark:bg-gray-700/60 text-[10px] text-slate-500 dark:text-gray-400"
            >
              <span className="relative flex h-7 w-7 items-center justify-center rounded-md">
                <span
                  className="absolute inset-0 rounded-md bg-[var(--accent)]"
                  style={{ opacity: 0.08 + intensity * 0.85 }}
                />
                <span
                  className={`relative font-semibold ${intensity > 0.45 ? 'text-white' : 'text-slate-700 dark:text-gray-200'}`}
                >
                  {point.dayLabel}
                </span>
              </span>
              <span className="mt-0.5 text-[9px] uppercase">{point.weekday.slice(0, 1)}</span>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

export function StudentTrendChart({
  data,
  color,
  format,
  compact,
}: {
  data: { month: string; income: number }[];
  color: string;
  format: Format;
  compact: Format;
}) {
  const { t } = useI18n();
  if (data.every((point) => point.income === 0)) {
    return <EmptyState title={t('charts.noRecentIncome')} />;
  }
  return (
    <div className="h-[200px]">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 6" stroke={gridStroke} vertical={false} />
          <XAxis dataKey="month" tickFormatter={(value: string) => value.slice(5)} tick={axisTick} tickLine={false} axisLine={{ stroke: gridStroke }} />
          <YAxis tickFormatter={compact} tick={axisTick} tickLine={false} axisLine={false} width={52} />
          <Tooltip content={<ChartTooltip format={format} />} cursor={{ fill: 'rgba(148,163,184,0.08)' }} />
          <Bar dataKey="income" name={t('billing.income')} fill={color} radius={[4, 4, 0, 0]} maxBarSize={32} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export type { SeriesPoint };

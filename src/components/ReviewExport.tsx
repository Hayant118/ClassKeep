// src/components/ReviewExport.tsx
import type { CSSProperties, ReactNode } from 'react';
import type { Session, Class, Student, Enrollment } from '../types';
import { formatMoney } from '../utils/billing';

interface ReviewExportProps {
  months: Array<{ month: number; year: number }>;
  sessions: Session[];
  classes: Class[];
  students: Student[];
  enrollments?: Enrollment[];
  student?: Student;
  familyGroup?: string;
  familyGroupStudents?: Student[];
  classGroup?: Class;
  locale?: 'en' | 'zh';
  /** Currency symbol for amounts in the export (from the user's preference). */
  currency?: string;
}

type SymbolType = 'completed' | 'rescheduled' | 'additional' | 'cancelled' | 'moved-from';
type ChangeType = 'rescheduled' | 'additional' | 'cancelled';

const LABELS = {
  en: {
    titleSuffix: 'Review',
    scheduled: 'Scheduled',
    attended: 'Attended',
    completed: 'Completed',
    cancelled: 'Cancelled',
    rescheduled: 'Rescheduled',
    additional: 'Additional',
    totalCharge: 'Total charge',
    summary: 'At a glance',
    calendar: 'Attendance calendar',
    changes: 'Changes this month',
    noChanges: 'No changes this month.',
    sourceNote: 'Based on class records for this period',
    hours: 'hrs',
    legend: 'Legend',
    allMonths: 'Total for all months',
    changeTypes: {
      rescheduled: 'Rescheduled',
      additional: 'Additional',
      cancelled: 'Cancelled',
    },
    weekday: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
  },
  zh: {
    titleSuffix: '回顾',
    scheduled: '已安排',
    attended: '实际上课',
    completed: '已完成',
    cancelled: '取消',
    rescheduled: '改期',
    additional: '加课',
    totalCharge: '总费用',
    summary: '本月概览',
    calendar: '出勤日历',
    changes: '本月变更',
    noChanges: '本月无变更。',
    sourceNote: '根据本期间课程记录',
    hours: '小时',
    legend: '图例',
    allMonths: '所有月份合计',
    changeTypes: {
      rescheduled: '改期',
      additional: '加课',
      cancelled: '取消',
    },
    weekday: ['一', '二', '三', '四', '五', '六', '日'],
  },
};

// Theme: matches the dark ClassKeep screens and the proposal card.
const C = {
  page: '#0b1120',
  card: '#1e293b',
  cardDeep: '#111827',
  border: '#334155',
  text: '#f1f5f9',
  muted: '#94a3b8',
  faint: '#64748b',
  accent: '#6366f1',
  success: '#4ade80',
  warning: '#fbbf24',
  danger: '#f87171',
  violet: '#a78bfa',
};

const FONT =
  '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", Roboto, Helvetica, Arial, sans-serif';

const SYMBOLS: Record<
  SymbolType,
  {
    score: number;
    labelEn: string;
    labelZh: string;
    render: (size?: number) => ReactNode;
  }
> = {
  cancelled: {
    score: 5,
    labelEn: 'Cancelled',
    labelZh: '取消',
    render: (size = 16) => (
      <svg width={size} height={size} viewBox="0 0 16 16" stroke={C.danger} strokeWidth="2.2" strokeLinecap="round" fill="none">
        <line x1="4" y1="4" x2="12" y2="12" />
        <line x1="12" y1="4" x2="4" y2="12" />
      </svg>
    ),
  },
  rescheduled: {
    score: 4,
    labelEn: 'Rescheduled',
    labelZh: '改期',
    render: (size = 16) => (
      <svg width={size} height={size} viewBox="0 0 16 16" stroke={C.warning} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" fill="none">
        <circle cx="8" cy="8" r="6" />
        <path d="M5.2 8a2.8 2.8 0 1 1 2.8 2.8" />
        <polyline points="5.2 5.2 5.2 8 8 8" />
      </svg>
    ),
  },
  additional: {
    score: 2,
    labelEn: 'Additional',
    labelZh: '加课',
    render: (size = 16) => (
      <svg width={size} height={size} viewBox="0 0 16 16" stroke={C.violet} strokeWidth="2.2" strokeLinecap="round" fill="none">
        <line x1="8" y1="4" x2="8" y2="12" />
        <line x1="4" y1="8" x2="12" y2="8" />
      </svg>
    ),
  },
  completed: {
    score: 1,
    labelEn: 'Completed as planned',
    labelZh: '按计划完成',
    render: (size = 16) => (
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none">
        <circle cx="8" cy="8" r="6" fill={C.success} />
        <path d="M4.8 8.2l2.2 2.2 4.2-4.8" stroke="#052e16" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
  },
  'moved-from': {
    score: 0,
    labelEn: 'Moved from',
    labelZh: '原定位置',
    render: (size = 16) => (
      <svg width={size} height={size} viewBox="0 0 16 16" stroke={C.faint} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" fill="none">
        <polyline points="6.5 4.5 4 8 6.5 11.5" />
        <line x1="4" y1="8" x2="10" y2="8" />
      </svg>
    ),
  },
};

function classifySession(session: Session): SymbolType | null {
  if (session.status === 'cancelled') return 'cancelled';
  if (
    (session.movedFromDate && session.movedFromDate !== session.plannedDate) ||
    (session.movedFromTime && session.movedFromTime !== session.plannedTime) ||
    session.status === 'moved'
  ) {
    return 'rescheduled';
  }
  if (session.isAdditional) return 'additional';
  if (session.status === 'completed') return 'completed';
  return null;
}

function getDaySymbol(sessions: Session[]): SymbolType | null {
  let best: SymbolType | null = null;
  let bestScore = 0;
  for (const session of sessions) {
    const type = classifySession(session);
    if (type && SYMBOLS[type].score > bestScore) {
      best = type;
      bestScore = SYMBOLS[type].score;
    }
  }
  return best;
}

function getClassName(session: Session, classes: Class[]): string {
  const cls = classes.find((c) => c.id === session.classId);
  return cls?.name ?? '';
}

function getHeaderName(sessions: Session[], classes: Class[], locale: 'en' | 'zh'): string {
  for (const session of sessions) {
    const name = getClassName(session, classes);
    if (name) return name;
  }
  return locale === 'zh' ? '课程' : 'Class';
}

function formatCurrency(amount: number, symbol: string): string {
  return formatMoney(amount, symbol);
}

function formatShortDate(dateStr: string, locale: 'en' | 'zh'): string {
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  const [year, month, day] = parts.map(Number);
  if (!year || !month || !day) return dateStr;
  if (locale === 'zh') return `${month}月${day}日`;
  return new Date(year, month - 1, day).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
}

function formatTime(time: string): string {
  return time.slice(0, 5);
}

function shortestUniqueLabel(name: string, allNames: string[]): string {
  const trimmed = name.trim();
  const others = allNames.map((n) => n.trim()).filter((n) => n && n !== trimmed);
  for (let length = 1; length <= Math.min(4, trimmed.length); length++) {
    const candidate = trimmed.slice(0, length);
    if (!others.some((other) => other.startsWith(candidate))) return candidate;
  }
  return trimmed;
}

interface ChangeItem {
  id: string;
  type: ChangeType;
  text: string;
  sortKey: string;
}

interface MonthSection {
  month: number;
  year: number;
  label: string;
  firstDay: number;
  daysInMonth: number;
  sessionsByDay: Map<number, Session[]>;
  sourceDays: Map<number, Session[]>;
  changes: ChangeItem[];
  completedCount: number;
  cancelledCount: number;
  movedCount: number;
  additionalCount: number;
  plannedCount: number;
  actualCount: number;
  totalCharge: number;
}

export function ReviewExport({
  months,
  sessions,
  classes,
  students,
  enrollments = [],
  student,
  familyGroup,
  familyGroupStudents,
  classGroup,
  locale = 'en',
  currency = '¥',
}: ReviewExportProps) {
  const t = LABELS[locale];
  const dateLocale = locale === 'zh' ? 'zh-CN' : 'en-US';
  const monthName = (m: number, y: number) =>
    new Date(y, m - 1, 1).toLocaleDateString(dateLocale, { month: 'long' });

  const first = months[0];
  const last = months[months.length - 1];
  const title =
    months.length === 1
      ? `${monthName(first.month, first.year)} ${t.titleSuffix}`
      : `${monthName(first.month, first.year)} – ${monthName(last.month, last.year)} ${t.titleSuffix}`;

  const headerName = student?.name ?? familyGroup ?? classGroup?.name ?? getHeaderName(sessions, classes, locale);

  const resolveOwner = (session: Session): Student | undefined => {
    if (!familyGroupStudents?.length) return undefined;
    if (session.studentId) {
      return familyGroupStudents.find((s) => s.id === session.studentId);
    }
    if (session.classId) {
      return familyGroupStudents.find((s) =>
        enrollments.some((e) => e.classId === session.classId && e.studentId === s.id)
      );
    }
    return undefined;
  };

  const ownerName = (session: Session): string => {
    const familyOwner = resolveOwner(session);
    if (familyOwner) return familyOwner.name;

    if (session.studentId) {
      const found = students.find((s) => s.id === session.studentId);
      if (found) return found.name;
    }

    if (session.classId) {
      if (classGroup?.id === session.classId) return classGroup.name;
      const cls = classes.find((c) => c.id === session.classId);
      if (cls) return cls.name;
      const familyMember = familyGroupStudents?.find((s) =>
        enrollments.some((e) => e.classId === session.classId && e.studentId === s.id)
      );
      if (familyMember) return familyMember.name;
    }

    return '';
  };

  const changeText = (session: Session, type: ChangeType): string => {
    const owner = ownerName(session);
    const prefix = owner ? `${owner} · ` : '';

    if (type === 'rescheduled') {
      const fromDate = session.movedFromDate ?? session.plannedDate;
      const fromTime = session.movedFromTime ?? session.plannedTime;
      if (fromDate !== session.plannedDate) {
        return `${prefix}${formatShortDate(fromDate, locale)} ${formatTime(fromTime)} → ${formatShortDate(session.plannedDate, locale)} ${formatTime(session.plannedTime)}`;
      }
      return `${prefix}${formatShortDate(session.plannedDate, locale)} ${formatTime(fromTime)} → ${formatTime(session.plannedTime)}`;
    }

    if (type === 'additional') {
      const hours = Math.round((session.durationMinutes / 60) * 100) / 100;
      return `${prefix}${formatShortDate(session.plannedDate, locale)} ${formatTime(session.plannedTime)} · ${hours} ${t.hours}`;
    }

    return `${prefix}${formatShortDate(session.plannedDate, locale)} ${formatTime(session.plannedTime)}`;
  };

  const legendItems: SymbolType[] = ['completed', 'rescheduled', 'additional', 'cancelled', 'moved-from'];

  const familyNames = familyGroupStudents?.map((s) => s.name) ?? [];
  const memberLabels = new Map<string, string>();
  for (const s of familyGroupStudents ?? []) {
    memberLabels.set(s.id, shortestUniqueLabel(s.name, familyNames));
  }

  const monthSections: MonthSection[] = months.map(({ month, year }) => {
    const prefix = `${year}-${String(month).padStart(2, '0')}`;
    const monthSessions = sessions.filter(
      (s) => s.plannedDate.startsWith(prefix) || (s.actualDate != null && s.actualDate.startsWith(prefix))
    );

    const firstDay = (new Date(year, month - 1, 1).getDay() + 6) % 7;
    const daysInMonth = new Date(year, month, 0).getDate();

    const sessionsByDay = new Map<number, Session[]>();
    const sourceDays = new Map<number, Session[]>();

    for (const session of monthSessions) {
      const dateStr = session.plannedDate.startsWith(prefix) ? session.plannedDate : session.actualDate!;
      const day = parseInt(dateStr.slice(8, 10), 10);
      if (day >= 1 && day <= daysInMonth) {
        const list = sessionsByDay.get(day) ?? [];
        list.push(session);
        sessionsByDay.set(day, list);
      }
      if (session.movedFromDate && session.movedFromDate.startsWith(prefix)) {
        const srcDay = parseInt(session.movedFromDate.slice(8, 10), 10);
        if (srcDay >= 1 && srcDay <= daysInMonth) {
          const list = sourceDays.get(srcDay) ?? [];
          list.push(session);
          sourceDays.set(srcDay, list);
        }
      }
    }

    for (const list of sessionsByDay.values()) {
      list.sort((a, b) => a.plannedTime.localeCompare(b.plannedTime));
    }
    for (const list of sourceDays.values()) {
      list.sort((a, b) => a.plannedTime.localeCompare(b.plannedTime));
    }

    const changes: ChangeItem[] = [];
    for (const session of monthSessions) {
      const type = classifySession(session);
      if (session.status === 'cancelled') {
        changes.push({
          id: `${session.id}-cancelled`,
          type: 'cancelled',
          text: changeText(session, 'cancelled'),
          sortKey: session.plannedDate,
        });
      } else {
        if (type === 'rescheduled') {
          changes.push({
            id: `${session.id}-rescheduled`,
            type: 'rescheduled',
            text: changeText(session, 'rescheduled'),
            sortKey: session.movedFromDate ?? session.plannedDate,
          });
        }
        if (session.isAdditional) {
          changes.push({
            id: `${session.id}-additional`,
            type: 'additional',
            text: changeText(session, 'additional'),
            sortKey: session.plannedDate,
          });
        }
      }
    }
    changes.sort((a, b) => a.sortKey.localeCompare(b.sortKey) || a.type.localeCompare(b.type));

    const completedCount = monthSessions.filter((s) => classifySession(s) === 'completed').length;
    const cancelledCount = monthSessions.filter((s) => s.status === 'cancelled').length;
    const movedCount = monthSessions.filter((s) => classifySession(s) === 'rescheduled').length;
    const additionalCount = monthSessions.filter((s) => s.isAdditional).length;

    const plannedCount = monthSessions.filter((s) => !s.isAdditional).length;
    const actualCount = monthSessions.filter((s) => s.status !== 'cancelled').length;

    const totalCharge =
      Math.round(
        monthSessions.reduce((sum, s) => {
          if (s.status !== 'completed' && !s.isAdditional) return sum;

          if (classGroup) {
            const hours = s.durationMinutes / 60;
            if (s.rateMode === 'flat' && s.rateValue != null) {
              return sum + s.rateValue;
            }
            if (s.rateMode === 'override' && s.rateValue != null) {
              return sum + s.rateValue * hours;
            }
            const rate = classGroup.defaultRate ?? 0;
            return sum + rate * hours;
          }

          if (student) {
            return sum + computeSessionCharge(s, student, enrollments);
          }
          const owner = resolveOwner(s);
          if (owner) {
            return sum + computeSessionCharge(s, owner, enrollments);
          }
          return sum + (s.totalCharge ?? 0);
        }, 0) * 100
      ) / 100;

    return {
      month,
      year,
      label: `${monthName(month, year)} ${year}`,
      firstDay,
      daysInMonth,
      sessionsByDay,
      sourceDays,
      changes,
      completedCount,
      cancelledCount,
      movedCount,
      additionalCount,
      plannedCount,
      actualCount,
      totalCharge,
    };
  });

  const grandTotal = Math.round(monthSections.reduce((sum, m) => sum + m.totalCharge, 0) * 100) / 100;

  const panel: CSSProperties = {
    background: C.card,
    border: `1px solid ${C.border}`,
    borderRadius: 16,
    padding: 16,
  };

  const sectionLabel: CSSProperties = {
    fontSize: 11,
    letterSpacing: '0.08em',
    textTransform: 'uppercase',
    color: C.muted,
    marginBottom: 10,
  };

  const iconWrap = (): CSSProperties => ({
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: 16,
    height: 16,
  });

  const Chip = ({ children, tone }: { children: ReactNode; tone?: string }) => (
    <div
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 4,
        borderRadius: 999,
        padding: '4px 8px',
        background: C.cardDeep,
        border: `1px solid ${tone ?? C.border}`,
        color: tone ?? C.muted,
        fontSize: 11,
        fontWeight: 600,
      }}
    >
      {children}
    </div>
  );

  return (
    <div
      style={{
        width: 375,
        boxSizing: 'border-box',
        background: C.page,
        color: C.text,
        fontFamily: FONT,
        padding: 16,
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
      }}
    >
      {/* Header */}
      <div
        style={{
          ...panel,
          borderLeft: `4px solid ${C.accent}`,
          padding: '16px',
        }}
      >
        <div style={{ fontSize: 11, letterSpacing: '0.14em', textTransform: 'uppercase', color: C.muted }}>
          {title}
        </div>
        <div style={{ fontSize: 22, fontWeight: 700, marginTop: 6, color: C.text }}>{headerName}</div>
        <div style={{ fontSize: 11, color: C.muted, marginTop: 6 }}>{t.sourceNote}</div>
      </div>

      {monthSections.map((section) => (
        <div key={`${section.year}-${section.month}`} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ fontSize: 14, fontWeight: 600, textAlign: 'center', color: C.text }}>
            {section.label}
          </div>

          {/* At a glance */}
          <div style={panel}>
            <div style={sectionLabel}>{t.summary}</div>
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8 }}>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 10, color: C.muted }}>{t.scheduled}</div>
                <div style={{ fontSize: 24, fontWeight: 700, lineHeight: 1.15 }}>{section.plannedCount}</div>
              </div>
              <div style={{ fontSize: 18, color: C.faint, paddingBottom: 5 }}>→</div>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 10, color: C.muted }}>{t.attended}</div>
                <div style={{ fontSize: 24, fontWeight: 700, lineHeight: 1.15 }}>{section.actualCount}</div>
              </div>
              <div style={{ textAlign: 'right', marginLeft: 'auto', maxWidth: 150 }}>
                <div style={{ fontSize: 10, color: C.muted }}>{t.totalCharge}</div>
                <div style={{ fontSize: 17, fontWeight: 700, color: '#ffffff' }}>
                  {formatCurrency(section.totalCharge, currency)}
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
              <Chip tone={C.success}>{t.completed} {section.completedCount}</Chip>
              <Chip tone={C.warning}>{t.rescheduled} {section.movedCount}</Chip>
              <Chip tone={C.violet}>{t.additional} {section.additionalCount}</Chip>
              <Chip tone={C.danger}>{t.cancelled} {section.cancelledCount}</Chip>
            </div>
          </div>

          {/* Changes */}
          <div style={panel}>
            <div style={sectionLabel}>{t.changes}</div>
            {section.changes.length === 0 ? (
              <div style={{ fontSize: 12, color: C.muted }}>{t.noChanges}</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {(['rescheduled', 'additional', 'cancelled'] as ChangeType[]).map((type) => {
                  const items = section.changes.filter((c) => c.type === type);
                  if (items.length === 0) return null;
                  const tone = type === 'rescheduled' ? C.warning : type === 'additional' ? C.violet : C.danger;
                  return (
                    <div key={type}>
                      <div style={{ fontSize: 12, fontWeight: 600, color: tone, marginBottom: 4 }}>
                        {t.changeTypes[type]}
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        {items.map((item) => (
                          <div
                            key={item.id}
                            style={{
                              fontSize: 12,
                              color: C.text,
                              lineHeight: 1.5,
                              paddingLeft: 8,
                              borderLeft: `2px solid ${tone}`,
                            }}
                          >
                            {item.text}
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Calendar */}
          <div style={panel}>
            <div style={sectionLabel}>{t.calendar}</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 4, marginBottom: 4 }}>
              {t.weekday.map((d) => (
                <div key={d} style={{ textAlign: 'center', fontSize: 11, color: C.faint }}>
                  {d}
                </div>
              ))}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 4 }}>
              {Array.from({ length: section.firstDay }).map((_, i) => (
                <div key={`empty-${i}`} style={{ minHeight: 44 }} />
              ))}
              {Array.from({ length: section.daysInMonth }).map((_, i) => {
                const day = i + 1;
                const daySessions = section.sessionsByDay.get(day) ?? [];
                const srcSessions = section.sourceDays.get(day) ?? [];
                const symbol = getDaySymbol(daySessions);
                const hasSource = srcSessions.length > 0;
                const active = daySessions.length > 0 || hasSource;
                const ownerStudents = familyGroup
                  ? Array.from(
                      new Map(
                        daySessions
                          .map((s) => resolveOwner(s))
                          .filter((o): o is Student => Boolean(o))
                          .map((o) => [o.id, o] as const)
                      ).values()
                    )
                  : [];

                return (
                  <div
                    key={day}
                    style={{
                      minHeight: active ? 48 : 44,
                      boxSizing: 'border-box',
                      borderRadius: 8,
                      background: active ? '#273449' : C.cardDeep,
                      border: `1px solid ${active ? '#475569' : C.border}`,
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 2,
                      padding: '3px 0',
                    }}
                  >
                    <span
                      style={{
                        fontSize: 11,
                        lineHeight: 1,
                        color: active ? '#ffffff' : C.faint,
                        fontWeight: active ? 600 : 400,
                      }}
                    >
                      {day}
                    </span>
                    {active && (
                      <div
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          gap: 2,
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: 2,
                            flexWrap: 'nowrap',
                          }}
                        >
                          {symbol && <span style={iconWrap()}>{SYMBOLS[symbol].render(14)}</span>}
                          {daySessions.length > 1 && (
                            <span style={{ fontSize: 9, color: C.muted }}>×{daySessions.length}</span>
                          )}
                          {hasSource && <span style={iconWrap()}>{SYMBOLS['moved-from'].render(10)}</span>}
                        </div>
                        {ownerStudents.length > 0 && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'nowrap' }}>
                            {ownerStudents.slice(0, 2).map((owner) => (
                              <span
                                key={owner.id}
                                style={{
                                  backgroundColor: owner.color || '#818cf8',
                                  color: '#ffffff',
                                  fontSize: 8,
                                  fontWeight: 700,
                                  lineHeight: 1,
                                  padding: '2px 3px',
                                  borderRadius: 4,
                                  maxWidth: 28,
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {memberLabels.get(owner.id) ?? owner.name.slice(0, 1)}
                              </span>
                            ))}
                            {ownerStudents.length > 2 && (
                              <span style={{ fontSize: 8, color: C.muted }}>+{ownerStudents.length - 2}</span>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ))}

      {/* Combined total when several months are selected */}
      {monthSections.length > 1 && (
        <div
          style={{
            ...panel,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'baseline',
          }}
        >
          <span style={{ fontSize: 14, color: C.muted }}>{t.allMonths}</span>
          <span style={{ fontSize: 24, fontWeight: 700, color: '#ffffff' }}>
            {formatCurrency(grandTotal, currency)}
          </span>
        </div>
      )}

      {/* Legend */}
      <div style={panel}>
        <div style={sectionLabel}>{t.legend}</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {legendItems.map((type) => (
            <div
              key={type}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                background: C.cardDeep,
                borderRadius: 999,
                padding: '4px 10px',
              }}
            >
              {SYMBOLS[type].render(14)}
              <span style={{ fontSize: 12, color: C.muted }}>
                {locale === 'zh' ? SYMBOLS[type].labelZh : SYMBOLS[type].labelEn}
              </span>
            </div>
          ))}
        </div>
        {familyGroupStudents && familyGroupStudents.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
            {familyGroupStudents.map((s) => {
              const label = memberLabels.get(s.id);
              return (
                <div
                  key={s.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    background: C.cardDeep,
                    borderRadius: 999,
                    padding: '4px 10px',
                  }}
                >
                  <span
                    style={{
                      width: 10,
                      height: 10,
                      borderRadius: 999,
                      border: `2px solid ${s.color || '#818cf8'}`,
                      display: 'inline-block',
                      boxSizing: 'border-box',
                    }}
                  />
                  <span style={{ fontSize: 12, color: C.text }}>
                    {label && label !== s.name ? `${label} · ${s.name}` : s.name}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function computeSessionCharge(
  session: Session,
  student: Student | undefined,
  enrollments: Enrollment[]
): number {
  const hours = session.durationMinutes / 60;
  if (session.rateMode === 'flat' && session.rateValue != null) {
    return session.rateValue;
  }
  let hourly = 0;
  if (session.rateMode === 'override' && session.rateValue != null) {
    hourly = session.rateValue;
  } else if (student) {
    const enrollment = session.classId
      ? enrollments.find(
          (e) => e.studentId === student.id && e.classId === session.classId && e.status === 'active'
        )
      : undefined;
    hourly = enrollment?.customRate ?? student.defaultRate ?? 0;
  }
  return hourly * hours;
}

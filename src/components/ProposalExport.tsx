// src/components/ProposalExport.tsx
import type { CSSProperties } from 'react';
import { draftSessionsToSessions } from '../utils/draftSessionAdapter';
import type { Proposal, Class, Student, Session } from '../types';

interface EnrollmentLike {
  studentId: string;
  classId?: string | null;
  status: string;
  customRate?: number | null;
}

interface ProposalExportProps {
  proposal: Proposal;
  classes: Class[];
  students: Student[];
  enrollments?: EnrollmentLike[];
  locale?: 'en' | 'zh';
  currency?: string;
  calculatedTotal?: number;
}

type Person = {
  key: string;
  name: string;
  label: string;
  color: string;
};

type Row = {
  draft: Session;
  person: Person;
  cost: number;
};

const LABELS = {
  en: {
    title: 'Schedule Proposal',
    sourceNote: 'Proposed class schedule',
    termSourceNote: 'Proposed term schedule',
    atGlance: 'At a glance',
    termAtGlance: 'Term at a glance',
    sessions: 'Sessions',
    sessionWord: 'session',
    sessionsWord: 'sessions',
    hours: 'Total hours',
    hoursShort: 'hrs',
    total: 'Total',
    termTotal: 'Term total',
    finalTotal: 'Final total',
    participants: 'Who is involved',
    legend: 'Legend',
    calendar: 'Proposed calendar',
    termOverview: 'Term overview',
    details: 'Session details',
    noSessions: 'No sessions',
    standard: 'Standard price',
    quoted: 'Quoted price',
    min: 'min',
    guest: 'Guest',
    unknown: 'Student',
  },
  zh: {
    title: '课程安排方案',
    sourceNote: '拟安排课程',
    termSourceNote: '学期拟安排课程',
    atGlance: '概览',
    termAtGlance: '学期概览',
    sessions: '课程总数',
    sessionWord: '节课',
    sessionsWord: '节课',
    hours: '总课时',
    hoursShort: '小时',
    total: '总费用',
    termTotal: '学期总额',
    finalTotal: '最终总额',
    participants: '参与学生',
    legend: '图例',
    calendar: '拟安排日历',
    termOverview: '学期概览',
    details: '课程明细',
    noSessions: '暂无课程',
    standard: '标准价',
    quoted: '优惠价',
    min: '分钟',
    guest: '访客',
    unknown: '学生',
  },
};

// Monday-first, to match the app's calendar.
const WEEKDAYS = {
  en: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
  zh: ['一', '二', '三', '四', '五', '六', '日'],
};

const FALLBACK_COLORS = ['#818cf8', '#fbbf24', '#2dd4bf', '#f87171', '#a78bfa', '#38bdf8'];

const CURRENCY_LOCALES: Record<string, string> = {
  CNY: 'zh-CN',
  HKD: 'zh-HK',
  GBP: 'en-GB',
  USD: 'en-US',
};

// Theme: matches the dark ClassKeep screens and the Review export.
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
  violet: '#a78bfa',
};

const FONT =
  '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", Roboto, Helvetica, Arial, sans-serif';

function pad(n: number): string {
  return n.toString().padStart(2, '0');
}

function addMinutes(time: string, minutes: number): string {
  const [h, m] = time.slice(0, 5).split(':').map(Number);
  const total = h * 60 + m + minutes;
  return `${pad(Math.floor(total / 60) % 24)}:${pad(total % 60)}`;
}

function formatNumber(value: number): string {
  return String(Math.round(value * 100) / 100);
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

function getSessionCost(draft: Session, students: Student[], enrollments: EnrollmentLike[]): number {
  const hours = draft.durationMinutes / 60;

  if (draft.guestName) {
    return (draft.guestRate ?? 0) * hours;
  }
  if (draft.rateMode === 'flat' && draft.rateValue != null) {
    return draft.rateValue;
  }

  const student = draft.studentId ? students.find((s) => s.id === draft.studentId) : undefined;
  let hourly = 0;
  if (draft.rateMode === 'override' && draft.rateValue != null) {
    hourly = draft.rateValue;
  } else if (student) {
    const enrollment = draft.classId
      ? enrollments.find(
          (e) => e.studentId === student.id && e.classId === draft.classId && e.status === 'active'
        )
      : undefined;
    hourly = enrollment?.customRate ?? student.defaultRate ?? 0;
  }
  return hourly * hours;
}

function groupByMonth(drafts: Session[]) {
  const groups = new Map<string, Session[]>();
  for (const draft of drafts) {
    const key = draft.plannedDate.slice(0, 7); // YYYY-MM
    const list = groups.get(key) ?? [];
    list.push(draft);
    groups.set(key, list);
  }
  return groups;
}

function monthName(yearMonth: string, locale: 'en' | 'zh'): string {
  const [year, month] = yearMonth.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, 1));
  return date.toLocaleDateString(locale === 'zh' ? 'zh-CN' : 'en-US', {
    year: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });
}

export function ProposalExport({
  proposal,
  classes,
  students,
  enrollments = [],
  locale = 'en',
  currency,
  calculatedTotal,
}: ProposalExportProps) {
  const t = LABELS[locale];
  const drafts = draftSessionsToSessions(proposal.draftSessions ?? [], {
    proposalId: proposal.id,
    userId: proposal.userId,
  }).sort((a, b) => {
    const dateCompare = a.plannedDate.localeCompare(b.plannedDate);
    if (dateCompare !== 0) return dateCompare;
    return a.plannedTime.localeCompare(b.plannedTime);
  });

  const guestNames = Array.from(
    new Set(drafts.filter((d) => d.guestName).map((d) => d.guestName as string))
  );

  const basePersonFor = (d: Session): Person => {
    if (d.guestName) {
      const idx = guestNames.indexOf(d.guestName);
      const name = `${d.guestName} (${t.guest})`;
      return {
        key: `guest:${d.guestName}`,
        name,
        label: '',
        color: FALLBACK_COLORS[idx % FALLBACK_COLORS.length],
      };
    }
    const student = d.studentId ? students.find((s) => s.id === d.studentId) : undefined;
    if (student) {
      return {
        key: student.id,
        name: student.name,
        label: '',
        color: student.color ?? FALLBACK_COLORS[0],
      };
    }
    const cls = d.classId ? classes.find((c) => c.id === d.classId) : undefined;
    return {
      key: d.classId ?? 'unknown',
      name: cls?.name ?? t.unknown,
      label: '',
      color: cls?.color ?? FALLBACK_COLORS[0],
    };
  };

  const allNames = Array.from(new Set(drafts.map((d) => basePersonFor(d).name)));
  const nameLabels = new Map(allNames.map((name) => [name, shortestUniqueLabel(name, allNames)]));

  const personFor = (d: Session): Person => {
    const base = basePersonFor(d);
    return { ...base, label: nameLabels.get(base.name) ?? base.name.slice(0, 1) };
  };

  const rows: Row[] = drafts.map((draft) => ({
    draft,
    person: personFor(draft),
    cost: getSessionCost(draft, students, enrollments),
  }));

  const summary = new Map<string, { person: Person; sessions: number; subtotal: number }>();
  for (const r of rows) {
    const entry = summary.get(r.person.key) ?? { person: r.person, sessions: 0, subtotal: 0 };
    entry.sessions += 1;
    entry.subtotal += r.cost;
    summary.set(r.person.key, entry);
  }
  const summaryList = Array.from(summary.values()).sort((a, b) =>
    a.person.name.localeCompare(b.person.name)
  );

  const computedTotal = Math.round(rows.reduce((sum, r) => sum + r.cost, 0) * 100) / 100;
  const standardTotal = calculatedTotal ?? computedTotal;
  const quoted = proposal.quotedAmount ?? null;
  const hasDiscount = quoted != null && Math.abs(quoted - standardTotal) > 0.005;
  const finalTotal = quoted ?? standardTotal;
  const totalHours = drafts.reduce((sum, d) => sum + d.durationMinutes / 60, 0);

  const currencyCode = currency ?? proposal.currency ?? 'CNY';
  const formatter = new Intl.NumberFormat(CURRENCY_LOCALES[currencyCode] ?? 'en-US', {
    style: 'currency',
    currency: currencyCode,
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });

  const heading =
    proposal.title?.trim() || summaryList.map((s) => s.person.name).join(' & ') || t.unknown;

  const months = groupByMonth(drafts);
  const monthEntries = Array.from(months.entries());
  const isTerm = monthEntries.length > 1;
  const periodLabel =
    monthEntries.length > 0
      ? isTerm
        ? `${monthName(monthEntries[0][0], locale)} – ${monthName(monthEntries[monthEntries.length - 1][0], locale)}`
        : monthName(monthEntries[0][0], locale)
      : '';
  const dateLocale = locale === 'zh' ? 'zh-CN' : 'en-US';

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

  const PersonBadge = ({ person }: { person: Person }) => (
    <span
      style={{
        backgroundColor: person.color,
        color: '#ffffff',
        fontSize: 8,
        fontWeight: 700,
        lineHeight: 1,
        padding: '2px 3px',
        borderRadius: 4,
        maxWidth: 30,
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
      }}
    >
      {person.label}
    </span>
  );

  const Metric = ({ label, value, primary }: { label: string; value: string | number; primary?: boolean }) => (
    <div style={{ flex: 1, minWidth: 0 }}>
      <div style={{ fontSize: 10, color: C.muted }}>{label}</div>
      <div
        style={{
          fontSize: primary ? 20 : 18,
          fontWeight: 700,
          lineHeight: 1.2,
          color: primary ? '#ffffff' : C.text,
        }}
      >
        {value}
      </div>
    </div>
  );

  const renderSessionRow = ({ draft, person, cost }: Row) => {
    const date = new Date(`${draft.plannedDate}T00:00:00Z`).toLocaleDateString(dateLocale, {
      month: 'short',
      day: 'numeric',
      weekday: 'short',
      timeZone: 'UTC',
    });
    const start = draft.plannedTime.slice(0, 5);
    const end = addMinutes(start, draft.durationMinutes);
    return (
      <div key={draft.id} style={{ display: 'flex', alignItems: 'stretch', gap: 10 }}>
        <span style={{ width: 4, borderRadius: 999, background: person.color, flexShrink: 0 }} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 14, fontWeight: 600 }}>
            {date} · {start}–{end}
          </div>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              marginTop: 3,
              color: C.muted,
              fontSize: 12,
              minWidth: 0,
            }}
          >
            {person.label !== person.name && <PersonBadge person={person} />}
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {person.name}
            </span>
            <span style={{ color: C.faint }}>· {draft.durationMinutes} {t.min}</span>
          </div>
        </div>
        <div
          style={{
            fontSize: 14,
            fontWeight: 500,
            alignSelf: 'center',
            whiteSpace: 'nowrap',
          }}
        >
          {formatter.format(cost)}
        </div>
      </div>
    );
  };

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
          {t.title}
        </div>
        <div style={{ fontSize: 22, fontWeight: 700, marginTop: 6, color: C.text }}>{heading}</div>
        {periodLabel && (
          <div style={{ fontSize: 11, color: C.muted, marginTop: 6 }}>
            {periodLabel} · {isTerm ? t.termSourceNote : t.sourceNote}
          </div>
        )}
      </div>

      {drafts.length === 0 ? (
        <div style={{ ...panel, textAlign: 'center', color: C.muted, fontSize: 14, padding: 32 }}>
          {t.noSessions}
        </div>
      ) : (
        <>
          {/* At a glance */}
          <div style={panel}>
            <div style={sectionLabel}>{isTerm ? t.termAtGlance : t.atGlance}</div>
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8 }}>
              <Metric label={t.sessions} value={drafts.length} />
              <Metric label={t.hours} value={`${formatNumber(totalHours)} ${t.hoursShort}`} />
            </div>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'baseline',
                borderTop: `1px solid ${C.border}`,
                marginTop: 10,
                paddingTop: 10,
              }}
            >
              <span style={{ fontSize: 14, color: C.muted }}>{isTerm ? t.termTotal : t.total}</span>
              <span style={{ fontSize: 24, fontWeight: 700, color: '#ffffff' }}>
                {formatter.format(finalTotal)}
              </span>
            </div>
            {hasDiscount && (
              <div
                style={{
                  marginTop: 10,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '4px 8px',
                  borderRadius: 999,
                  background: C.cardDeep,
                  border: `1px solid ${C.violet}`,
                  color: C.muted,
                  fontSize: 11,
                }}
              >
                <span style={{ textDecoration: 'line-through' }}>{formatter.format(standardTotal)}</span>
                <span>→</span>
                <span style={{ color: C.violet, fontWeight: 700 }}>{formatter.format(finalTotal)}</span>
              </div>
            )}
          </div>

          {/* Participants */}
          <div style={panel}>
            <div style={sectionLabel}>{t.participants}</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {summaryList.map(({ person, sessions, subtotal }) => (
                <div
                  key={person.key}
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                    {person.label !== person.name ? (
                      <PersonBadge person={person} />
                    ) : (
                      <span
                        style={{
                          width: 10,
                          height: 10,
                          borderRadius: 999,
                          background: person.color,
                          flexShrink: 0,
                        }}
                      />
                    )}
                    <span style={{ fontWeight: 600, fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {person.name}
                    </span>
                    <span style={{ color: C.faint, fontSize: 12, whiteSpace: 'nowrap' }}>
                      · {sessions} {sessions === 1 ? t.sessionWord : t.sessionsWord}
                    </span>
                  </div>
                  <span style={{ fontWeight: 600, fontSize: 14, whiteSpace: 'nowrap' }}>
                    {formatter.format(subtotal)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Legend */}
          {summaryList.length > 1 && (
            <div style={panel}>
              <div style={sectionLabel}>{t.legend}</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {summaryList.map(({ person }) => (
                  <div
                    key={person.key}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      background: C.cardDeep,
                      borderRadius: 999,
                      padding: '4px 10px',
                    }}
                  >
                    {person.label !== person.name ? (
                      <>
                        <PersonBadge person={person} />
                        <span style={{ fontSize: 12, color: C.text }}>{person.name}</span>
                      </>
                    ) : (
                      <>
                        <span
                          style={{
                            width: 10,
                            height: 10,
                            borderRadius: 999,
                            background: person.color,
                            display: 'inline-block',
                          }}
                        />
                        <span style={{ fontSize: 12, color: C.text }}>{person.name}</span>
                      </>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Term overview */}
          {isTerm && (
            <div style={panel}>
              <div style={sectionLabel}>{t.termOverview}</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {monthEntries.map(([yearMonth, monthDrafts]) => {
                  const monthRows = rows.filter((r) => r.draft.plannedDate.startsWith(yearMonth));
                  const monthHours = monthDrafts.reduce((sum, d) => sum + d.durationMinutes / 60, 0);
                  const monthSubtotal = monthRows.reduce((sum, r) => sum + r.cost, 0);
                  return (
                    <div key={yearMonth}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                        <span style={{ fontSize: 13, fontWeight: 600 }}>{monthName(yearMonth, locale)}</span>
                        <span style={{ fontSize: 13, fontWeight: 600, whiteSpace: 'nowrap' }}>
                          {formatter.format(Math.round(monthSubtotal * 100) / 100)}
                        </span>
                      </div>
                      <div style={{ fontSize: 11, color: C.muted, marginTop: 2 }}>
                        {monthDrafts.length} {monthDrafts.length === 1 ? t.sessionWord : t.sessionsWord} ·{' '}
                        {formatNumber(monthHours)} {t.hoursShort}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Month grids */}
          {monthEntries.map(([yearMonth, monthDrafts]) => {
            const [year, month] = yearMonth.split('-').map(Number);
            const firstDay = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7;
            const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
            const byDay = new Map<number, Session[]>();
            for (const d of monthDrafts) {
              const day = parseInt(d.plannedDate.slice(8, 10), 10);
              const list = byDay.get(day) ?? [];
              list.push(d);
              byDay.set(day, list);
            }

            const cells: (number | null)[] = [
              ...Array.from({ length: firstDay }, () => null),
              ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
            ];

            return (
              <div key={yearMonth} style={panel}>
                <div style={{ fontSize: 16, fontWeight: 600, textAlign: 'center', marginBottom: 10 }}>
                  {monthName(yearMonth, locale)}
                </div>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(7, 1fr)',
                    gap: 4,
                    marginBottom: 4,
                  }}
                >
                  {WEEKDAYS[locale].map((d) => (
                    <div key={d} style={{ textAlign: 'center', fontSize: 11, color: C.faint }}>
                      {d}
                    </div>
                  ))}
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 4 }}>
                  {cells.map((day, i) => {
                    if (day === null) return <div key={`e-${i}`} style={{ minHeight: 40 }} />;
                    const dayDrafts = byDay.get(day) ?? [];
                    const has = dayDrafts.length > 0;
                    const people = Array.from(
                      new Map(
                        dayDrafts.map((d) => {
                          const person = personFor(d);
                          return [person.key, person] as const;
                        })
                      ).values()
                    );
                    return (
                      <div
                        key={day}
                        style={{
                          minHeight: has ? 48 : 40,
                          boxSizing: 'border-box',
                          borderRadius: 8,
                          background: has ? C.cardDeep : C.cardDeep,
                          border: `1px solid ${has ? C.accent : C.border}`,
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
                            fontSize: 12,
                            lineHeight: 1,
                            fontWeight: has ? 700 : 400,
                            color: has ? '#ffffff' : C.faint,
                          }}
                        >
                          {day}
                        </span>
                        {has && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'nowrap' }}>
                            {people.slice(0, 2).map((person) => (
                              <PersonBadge key={person.key} person={person} />
                            ))}
                            {people.length > 2 && (
                              <span style={{ fontSize: 8, color: C.muted }}>+{people.length - 2}</span>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}

          {/* Session details */}
          <div style={panel}>
            <div style={sectionLabel}>{t.details}</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {isTerm
                ? monthEntries.map(([yearMonth, monthDrafts]) => {
                    if (monthDrafts.length === 0) return null;
                    const monthRows = rows.filter((r) => r.draft.plannedDate.startsWith(yearMonth));
                    return (
                      <div key={yearMonth}>
                        <div style={{ fontSize: 12, fontWeight: 600, color: C.muted, marginBottom: 6 }}>
                          {monthName(yearMonth, locale)}
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                          {monthRows.map(renderSessionRow)}
                        </div>
                      </div>
                    );
                  })
                : rows.map(renderSessionRow)}
            </div>
          </div>
        </>
      )}

      {/* Final total */}
      <div style={{ ...panel, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14, color: C.muted }}>
          <span>{t.sessions}</span>
          <span style={{ color: C.text, fontWeight: 600 }}>{drafts.length}</span>
        </div>
        {hasDiscount && (
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14, color: C.muted }}>
            <span>{t.standard}</span>
            <span style={{ textDecoration: 'line-through' }}>{formatter.format(standardTotal)}</span>
          </div>
        )}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'baseline',
            borderTop: `1px solid ${C.border}`,
            paddingTop: 10,
          }}
        >
          <span style={{ fontSize: 14, color: C.muted }}>{t.finalTotal}</span>
          <span style={{ fontSize: 24, fontWeight: 700, color: '#ffffff' }}>
            {formatter.format(finalTotal)}
          </span>
        </div>
      </div>
    </div>
  );
}

// Mock data for testing
export const MOCK_PROPOSAL: Proposal = {
  id: 'mock-proposal-1',
  userId: 'mock-user',
  title: 'Summer Schedule',
  status: 'draft',
  guests: [],
  quotedAmount: null,
  currency: 'CNY',
  draftSessions: [
    {
      id: 'ds-1',
      plannedDate: '2026-07-08',
      plannedTime: '09:00',
      durationMinutes: 60,
      classId: 'class-1',
      studentId: 'student-1',
      rateMode: 'auto',
      rateValue: null,
      status: 'scheduled',
      notes: '',
    },
    {
      id: 'ds-2',
      plannedDate: '2026-07-10',
      plannedTime: '14:00',
      durationMinutes: 90,
      classId: 'class-2',
      studentId: 'student-1',
      rateMode: 'override',
      rateValue: 120,
      status: 'scheduled',
      notes: '',
    },
    {
      id: 'ds-3',
      plannedDate: '2026-07-15',
      plannedTime: '10:30',
      durationMinutes: 60,
      classId: 'class-1',
      studentId: 'student-1',
      rateMode: 'auto',
      rateValue: null,
      status: 'scheduled',
      notes: '',
    },
    {
      id: 'ds-4',
      plannedDate: '2026-07-22',
      plannedTime: '16:00',
      durationMinutes: 120,
      classId: 'class-3',
      studentId: 'student-2',
      rateMode: 'flat',
      rateValue: 200,
      status: 'scheduled',
      notes: '',
    },
  ],
  committedAt: null,
  createdAt: '2026-07-01T00:00:00Z',
  updatedAt: '2026-07-01T00:00:00Z',
};

export const MOCK_CLASSES: Class[] = [
  { id: 'class-1', userId: 'mock-user', name: 'Piano', type: 'one-on-one', maxCapacity: 1, color: '#22c55e', textbook: '', currentUnit: '', createdAt: '2026-07-01T00:00:00Z' },
  { id: 'class-2', userId: 'mock-user', name: 'Math', type: 'one-on-one', maxCapacity: 1, color: '#3b82f6', textbook: '', currentUnit: '', createdAt: '2026-07-01T00:00:00Z' },
  { id: 'class-3', userId: 'mock-user', name: 'Art', type: 'group', maxCapacity: 8, color: '#f97316', textbook: '', currentUnit: '', createdAt: '2026-07-01T00:00:00Z' },
];

export const MOCK_STUDENTS: Student[] = [
  { id: 'student-1', userId: 'mock-user', name: 'Alice Chen', contact: '', defaultRate: 100, timezone: 'Asia/Shanghai', color: '#a855f7', trackProgress: true, notes: '', createdAt: '2026-07-01T00:00:00Z' },
  { id: 'student-2', userId: 'mock-user', name: 'Bob Li', contact: '', defaultRate: 80, timezone: 'Asia/Shanghai', color: '#ec4899', trackProgress: true, notes: '', createdAt: '2026-07-01T00:00:00Z' },
];

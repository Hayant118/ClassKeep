import type { ReactElement } from 'react';
import { UserPlus, UserRound, Users } from 'lucide-react';
import type { Session } from '../types';

type SessionKind = 'group' | 'one-on-one' | 'guest';

function getSessionKind(session: Session): SessionKind {
  if (session.classId) return 'group';
  if (session.guestName) return 'guest';
  return 'one-on-one';
}

function getSessionKindLabel(kind: SessionKind): string {
  return kind === 'group' ? 'Group class' : kind === 'guest' ? 'Guest' : '1-on-1';
}

/** Compact badge that makes group classes distinguishable from 1-on-1 sessions. */
export function SessionKindBadge({
  session,
  compact = false,
}: {
  session: Session;
  compact?: boolean;
}): ReactElement {
  const kind = getSessionKind(session);
  const Icon = kind === 'group' ? Users : kind === 'guest' ? UserPlus : UserRound;
  const label = getSessionKindLabel(kind);
  return (
    <span
      title={`${label} session`}
      className={`inline-flex shrink-0 items-center gap-1 rounded-md font-medium ${
        compact ? 'px-1 py-0.5 text-[9px]' : 'px-1.5 py-0.5 text-[10px]'
      } ${
        kind === 'group'
          ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 ring-1 ring-inset ring-cyan-500/40'
          : 'bg-slate-500/10 text-slate-600 dark:text-gray-300'
      }`}
    >
      <Icon className={compact ? 'h-2.5 w-2.5' : 'h-3 w-3'} />
      {!compact && label}
    </span>
  );
}

/** Status symbol with a dashed cyan ring for group sessions in dense grids. */
export function SessionGridSymbol({
  session,
  isSource,
  className = 'h-4 w-4',
  title,
}: {
  session: Session;
  isSource?: boolean;
  className?: string;
  title?: string;
}): ReactElement {
  const kind = getSessionKind(session);
  return (
    <span
      className={`relative inline-flex shrink-0 items-center justify-center ${className}`}
      title={title ?? `${getSessionKindLabel(kind)} session`}
    >
      {kind === 'group' && (
        <span className="absolute inset-0 rounded-full border border-dashed border-cyan-500" aria-hidden="true" />
      )}
      <SessionSymbol session={session} isSource={isSource} />
    </span>
  );
}

// Status symbols mirroring ReviewExport.tsx SYMBOLS.
// The symbol indicates session status; student/class color is shown by the surrounding UI.
// Orange = rescheduled, green = normal, red = cancelled.
// isSource days (where a class was moved FROM) no longer get a marker — render nothing.
export function SessionSymbol({ session, isSource }: { session: Session; isSource?: boolean }): ReactElement {
  if (isSource) {
    return <></>;
  }
  if (session.status === 'cancelled') {
    return (
      <svg width="16" height="16" viewBox="0 0 16 16" stroke="#ef4444" strokeWidth="2" strokeLinecap="round" fill="none">
        <line x1="4" y1="4" x2="12" y2="12" />
        <line x1="12" y1="4" x2="4" y2="12" />
      </svg>
    );
  }
  if (session.isAdditional) {
    return (
      <svg width="16" height="16" viewBox="0 0 16 16" stroke="#22c55e" strokeWidth="2" strokeLinecap="round" fill="none">
        <line x1="8" y1="4" x2="8" y2="12" />
        <line x1="4" y1="8" x2="12" y2="8" />
      </svg>
    );
  }
  if (session.status === 'completed') {
    return (
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
        <circle cx="8" cy="8" r="6" fill="#22c55e" />
      </svg>
    );
  }
  // Scheduled, holiday, etc. — hollow outline
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" stroke="#3b82f6" strokeWidth="2" fill="none">
      <circle cx="8" cy="8" r="6" />
    </svg>
  );
}

/**
 * Orange clock anchored at the session's ORIGINAL slot (not its current one),
 * with a small "moved to" label pointing at where the session now lives.
 */
export function MovedMarker({ session, labelClassName }: { session: Session; labelClassName?: string }): ReactElement {
  return (
    <span
      className="inline-flex items-center gap-1 min-w-0"
      title={`moved to ${session.plannedDate} ${session.plannedTime.slice(0, 5)}`}
    >
      <svg width="16" height="16" viewBox="0 0 16 16" stroke="#f97316" strokeWidth="2" strokeLinecap="round" fill="none" className="shrink-0">
        <circle cx="8" cy="8" r="6" />
        <line x1="8" y1="8" x2="8" y2="5" />
        <line x1="8" y1="8" x2="11" y2="8" />
      </svg>
      <span className={`truncate text-orange-600 dark:text-orange-400 ${labelClassName ?? 'text-[9px] sm:text-[10px]'}`}>
        moved to {session.plannedDate} {session.plannedTime.slice(0, 5)}
      </span>
    </span>
  );
}

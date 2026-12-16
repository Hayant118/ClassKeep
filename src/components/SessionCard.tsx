import { useI18n } from '../i18n';
// SessionCard.tsx
import type { Student } from '../types';
import { isSessionAutoCompleted } from '../hooks/useSessions';
import { Check, ArrowRightLeft, X, Star } from 'lucide-react';
import { getSessionColor, type SessionWithOverlap } from '../utils/calendar';
import { SessionKindBadge } from '../utils/sessionSymbols';
import { addMinutes } from '../utils/date';

function StatusIcon({ status }: { status: SessionWithOverlap['status'] }) {
  const className = 'w-3 h-3 flex-shrink-0';
  switch (status) {
    case 'completed':
      return <Check className={`${className} text-emerald-600`} />;
    case 'moved':
      return <ArrowRightLeft className={`${className} text-amber-600`} />;
    case 'cancelled':
      return <X className={`${className} text-red-600`} />;
    case 'holiday':
      return <Star className={`${className} text-purple-600`} />;
    default:
      return null;
  }
}

interface SessionCardProps {
  session: SessionWithOverlap;
  student: Student | undefined;
  fallbackName?: string;
  timezone: string;
  students: Student[];
  onEdit?: (session: SessionWithOverlap) => void;
  onDelete?: (id: string) => void;
}

export function SessionCard({ session, student, fallbackName, timezone, students, onEdit, onDelete }: SessionCardProps) {
  const { t } = useI18n();
  const color = getSessionColor(session, students);
  const isOverride = session.rateMode === 'override';
  const isAutoCompleted = isSessionAutoCompleted(session.id);
  const startTime = session.plannedTime.slice(0, 5);
  const endTime = addMinutes(startTime, session.durationMinutes);
  const displayName = session.classId
    ? (fallbackName ?? t('common.unknown'))
    : (student?.name ?? t('common.unknown'));

  return (
    <div
      className={`rounded-xl p-4 text-sm shadow-sm bg-white dark:bg-gray-800 border border-slate-200 dark:border-gray-700 ${
        isAutoCompleted ? 'ring-2 ring-amber-300' : ''
      } ${session.hasOverlap ? 'ring-2 ring-red-500' : ''}`}
      style={{ backgroundColor: `${color}15`, borderColor: color }}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0">
          <div className="font-semibold text-slate-900 dark:text-white flex items-center gap-3">
            <span className="inline-block w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: color }} />
            <span className="truncate">{displayName}</span>
            <SessionKindBadge session={session} />
            <StatusIcon status={session.status} />
            {isOverride && <span title={t('common.rateOverride')}>⚡</span>}
          </div>
          <div className="text-slate-600 dark:text-gray-400 mt-0.5">
            {startTime} - {endTime} ({session.durationMinutes}m)
          </div>
          <div className="text-slate-500 dark:text-gray-400 text-xs mt-0.5">
            {session.plannedDate}
            {' • '}
            {timezone}
            {session.status === 'moved' && session.movedFromDate && (
              <span className="ml-1 text-orange-600">
                (moved from {session.movedFromDate} {session.movedFromTime})
              </span>
            )}
          </div>
          {session.notes && <div className="text-slate-600 dark:text-gray-400 mt-1.5 text-xs">{session.notes}</div>}
        </div>

        <div className="flex gap-1 flex-shrink-0">
          {onEdit && (
            <button
              onClick={() => onEdit(session)}
              className="text-xs font-medium text-indigo-600 hover:text-indigo-700 dark:hover:text-indigo-300 px-2 py-1 rounded hover:bg-indigo-50 dark:hover:bg-indigo-950/50"
            >
              Edit
            </button>
          )}
          {onDelete && (
            <button
              onClick={() => onDelete(session.id)}
              className="text-xs font-medium text-red-600 hover:text-red-700 dark:hover:text-red-300 px-2 py-1 rounded hover:bg-red-50 dark:hover:bg-red-950/50"
            >
              Delete
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
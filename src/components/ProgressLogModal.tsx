import { useI18n } from '../i18n';
// src/components/ProgressLogModal.tsx
import { useEffect, useMemo, useState } from 'react';
import type { CatchUpMaterial, Class, Curriculum, Enrollment, LessonLog, Session, Student } from '../types';
import { useProgress } from '../hooks/useProgress';
import { useCatchUpMaterials } from '../hooks/useCatchUpMaterials';
import { Button } from './Button';

export interface ProgressLogPayload {
  sessionId: string;
  classId?: string;
  studentId?: string;
  curriculumId: string;
  covered: string;
  nextUp?: string;
  progressType: 'group' | 'individual';
  /** Book pinned as the next class: the student's or the class's next_curriculum_id. */
  nextCurriculumId?: string;
  absentStudents?: { studentId: string; material: string }[];
  caughtUpMaterialIds?: string[];
}

interface ProgressLogModalProps {
  isOpen: boolean;
  onClose: () => void;
  session: Session;
  students: Student[];
  classes: Class[];
  curricula: Curriculum[];
  enrollments?: Enrollment[];
  isCatchUpOverride?: boolean;
  /** Existing logs for this session; when provided the modal edits them. */
  existingLogs?: LessonLog[];
  isEditing?: boolean;
  /** Currently pinned next book; used when editing so the choice is preserved. */
  nextCurriculumId?: string | null;
  onSave: (payloads: ProgressLogPayload[]) => Promise<void>;
}

export function ProgressLogModal({
  isOpen,
  onClose,
  session,
  students,
  classes,
  curricula,
  enrollments = [],
  isCatchUpOverride,
  existingLogs = [],
  isEditing = false,
  nextCurriculumId,
  onSave,
}: ProgressLogModalProps) {
  const { t } = useI18n();
  const isGroup = Boolean(session.classId);
  const isCatchUp = isCatchUpOverride ?? (!isGroup && Boolean(session.isAdditional));
  const {
    classCurricula,
    studentCurricula,
    fetchClassCurricula,
    fetchStudentCurricula,
  } = useProgress();

  const [curriculumId, setCurriculumId] = useState('');
  const [covered, setCovered] = useState('');
  const [nextUp, setNextUp] = useState('');
  const [saving, setSaving] = useState(false);

  // "Next class" pin (1-on-1): the user's explicit pick; '' = follow the
  // default derived from the book(s) being logged.
  const [nextClassId, setNextClassId] = useState('');

  // Multi-book state for 1-on-1 sessions with several active curricula:
  // one entry (covered / next_up) per selected book.
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [entries, setEntries] = useState<Record<string, { covered: string; nextUp: string }>>({});

  const [absenceOpen, setAbsenceOpen] = useState(false);
  const [absences, setAbsences] = useState<Record<string, { absent: boolean; material: string; edited: boolean }>>({});
  const [caughtUpIds, setCaughtUpIds] = useState<Set<string>>(() => new Set());
  const { pendingMaterials, fetchPendingByStudent } = useCatchUpMaterials();

  const materialText = (coveredValue: string, nextUpValue?: string) =>
    `Covered: ${coveredValue}${nextUpValue ? ` · Next: ${nextUpValue}` : ''}`;

  // Load curriculum links for this class/student so the dropdown can be
  // limited to active curricula and "Next up" can be auto-suggested.
  useEffect(() => {
    if (!isOpen) return;
    if (session.classId) {
      fetchClassCurricula(session.classId);
    } else if (session.studentId) {
      fetchStudentCurricula(session.studentId);
    }
  }, [isOpen, session.classId, session.studentId, fetchClassCurricula, fetchStudentCurricula]);

  // Reset fields each time the modal opens. When editing a taught lesson,
  // prefill from its saved logs instead of starting from last session's notes.
  useEffect(() => {
    if (!isOpen) return;
    setSaving(false);
    setAbsenceOpen(false);
    setAbsences({});
    setCaughtUpIds(new Set());

    const logs = isEditing
      ? existingLogs.filter((log) => log.sessionId === session.id)
      : [];
    if (logs.length === 0) {
      setCurriculumId('');
      setCovered('');
      setNextUp('');
      setNextClassId('');
      setSelectedIds([]);
      setEntries({});
      return;
    }

    const first = logs[0];
    setCurriculumId(first.curriculumId);
    setCovered(first.covered);
    setNextUp(first.nextUp ?? '');
    setNextClassId(nextCurriculumId ?? first.nextCurriculumId ?? '');
    setSelectedIds(logs.map((log) => log.curriculumId));
    setEntries(
      Object.fromEntries(
        logs.map((log) => [
          log.curriculumId,
          { covered: log.covered, nextUp: log.nextUp ?? '' },
        ])
      )
    );
  }, [isOpen, session.id, isEditing, existingLogs, nextCurriculumId]);

  useEffect(() => {
    if (!isOpen) return;
    if (isCatchUp && session.studentId && students.find((s) => s.id === session.studentId)?.catchUpTrackingEnabled) {
      fetchPendingByStudent(session.studentId);
    }
  }, [isOpen, isCatchUp, session.studentId, students, fetchPendingByStudent]);

  const links = isGroup ? classCurricula : studentCurricula;

  const trackedStudents = useMemo(
    () =>
      isGroup && session.classId
        ? enrollments
            .filter((enrollment) => enrollment.classId === session.classId && enrollment.status === 'active')
            .map((enrollment) => students.find((student) => student.id === enrollment.studentId))
            .filter(
              (student): student is Student =>
                Boolean(student?.catchUpTrackingEnabled && student.trackProgress !== false)
            )
        : [],
    [isGroup, session.classId, enrollments, students]
  );

  // Curricula with an active link for this class/student; fall back to all
  // curricula when nothing has been linked yet.
  const availableCurricula = useMemo(() => {
    const activeIds = new Set(
      links.filter((l) => l.status === 'active').map((l) => l.curriculumId)
    );
    const filtered = curricula.filter((c) => activeIds.has(c.id));
    return filtered.length > 0 ? filtered : curricula;
  }, [links, curricula]);

  // 1-on-1 with several active books → checkbox flow (one log row per book).
  const activeLinks = useMemo(() => links.filter((l) => l.status === 'active'), [links]);
  const multiMode = !isGroup && activeLinks.length > 1;

  // "Next class" options: the class's or student's active books. Default is
  // the book being logged — the selected one in single/group mode, the first
  // checked one in multi mode — until the user picks something else.
  const nextClassOptions = useMemo(() => {
    const options = activeLinks
      .map((l) => curricula.find((c) => c.id === l.curriculumId))
      .filter((c): c is Curriculum => Boolean(c));
    if (nextCurriculumId && !options.some((c) => c.id === nextCurriculumId)) {
      const pinned = curricula.find((c) => c.id === nextCurriculumId);
      if (pinned) options.push(pinned);
    }
    return options;
  }, [activeLinks, curricula, nextCurriculumId]);
  const nextClassDefaultId = multiMode ? (selectedIds[0] ?? '') : curriculumId;
  const nextClassValue =
    nextClassOptions.find((c) => c.id === nextClassId)?.id ??
    nextClassOptions.find((c) => c.id === nextClassDefaultId)?.id ??
    nextClassOptions[0]?.id ??
    '';

  const toggleCurriculum = (id: string) => {
    setSelectedIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      const link = activeLinks.find((l) => l.curriculumId === id);
      // Last session's "Next up" becomes this session's "Covered"; "Next up"
      // starts empty so a fresh value is typed each time.
      setEntries((e) => ({
        ...e,
        [id]: { covered: e[id]?.covered ?? link?.nextUp ?? '', nextUp: e[id]?.nextUp ?? '' },
      }));
      return [...prev, id];
    });
  };

  const updateEntry = (id: string, field: 'covered' | 'nextUp', value: string) => {
    setEntries((prev) => ({
      ...prev,
      [id]: { covered: prev[id]?.covered ?? '', nextUp: prev[id]?.nextUp ?? '', [field]: value },
    }));
  };

  const multiCanSubmit =
    selectedIds.length > 0 && selectedIds.every((id) => entries[id]?.covered.trim());

  const handleCurriculumChange = (id: string) => {
    setCurriculumId(id);
    const link = links.find((l) => l.curriculumId === id && l.status === 'active');
    // Last session's "Next up" becomes this session's "Covered" (empty when
    // nothing was stored yet); "Next up" always starts fresh.
    setCovered(link?.nextUp ?? '');
    setNextUp('');
  };

  const toggleAbsence = (studentId: string) => {
    setAbsences((previous) => {
      const current = previous[studentId];
      const absent = !current?.absent;
      return {
        ...previous,
        [studentId]: {
          absent,
          material: absent ? (current?.material ?? materialText(covered, nextUp)) : '',
          edited: absent ? (current?.edited ?? false) : false,
        },
      };
    });
  };

  const updateAbsenceMaterial = (studentId: string, value: string) => {
    setAbsences((previous) => ({
      ...previous,
      [studentId]: { absent: true, material: value, edited: true },
    }));
  };

  const toggleCaughtUp = (id: string) => {
    setCaughtUpIds((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const syncPrefilledMaterials = (previous: typeof absences, coveredValue: string, nextUpValue: string) => {
    const next = { ...previous };
    for (const [studentId, entry] of Object.entries(next)) {
      if (entry.absent && !entry.edited) {
        next[studentId] = { ...entry, material: materialText(coveredValue, nextUpValue) };
      }
    }
    return next;
  };

  const changeCovered = (value: string) => {
    setCovered(value);
    setAbsences((previous) => syncPrefilledMaterials(previous, value, nextUp));
  };

  const changeNextUp = (value: string) => {
    setNextUp(value);
    setAbsences((previous) => syncPrefilledMaterials(previous, covered, value));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;

    const nextClassChoice = nextClassValue ? nextClassValue : undefined;

    let payloads: ProgressLogPayload[];
    if (multiMode) {
      if (!multiCanSubmit) return;
      payloads = selectedIds.map((id) => ({
        sessionId: session.id,
        classId: session.classId,
        studentId: session.studentId,
        curriculumId: id,
        covered: entries[id].covered.trim(),
        nextUp: entries[id].nextUp.trim() || undefined,
        progressType: 'individual',
        nextCurriculumId: nextClassChoice,
      }));
    } else {
      if (!curriculumId || !covered.trim()) return;
      payloads = [
        {
          sessionId: session.id,
          classId: session.classId,
          studentId: session.studentId,
          curriculumId,
          covered: covered.trim(),
          nextUp: nextUp.trim() || undefined,
          progressType: isGroup ? 'group' : 'individual',
          nextCurriculumId: nextClassChoice,
        },
      ];
    }

    const absentRows = Object.entries(absences)
      .filter(([, entry]) => entry.absent)
      .map(([studentId, entry]) => ({
        studentId,
        material: entry.material,
        edited: entry.edited,
      }));
    if (absentRows.length > 0) {
      payloads = payloads.map((payload) => ({
        ...payload,
        absentStudents: absentRows.map((row) => ({
          studentId: row.studentId,
          material: row.edited ? row.material : materialText(payload.covered, payload.nextUp),
        })),
      }));
    }
    if (isCatchUp && caughtUpIds.size > 0) {
      payloads = payloads.map((payload) => ({
        ...payload,
        caughtUpMaterialIds: Array.from(caughtUpIds),
      }));
    }

    // Show the saving state immediately, before any network round trip.
    setSaving(true);
    try {
      await onSave(payloads);
      // On success the parent closes the modal.
    } catch {
      // The handler already toasted the error; keep the modal open so the
      // user can retry without re-entering anything.
      setSaving(false);
    }
  };

  if (!isOpen) return null;

  const className = session.classId
    ? classes.find((c) => c.id === session.classId)?.name
    : undefined;
  const studentName = session.studentId
    ? students.find((s) => s.id === session.studentId)?.name
    : undefined;
  const contextName = className ?? studentName ?? t('progress.session');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
      <div className="bg-white dark:bg-gray-800 rounded-xl shadow-xl w-full max-w-md max-h-[90vh] overflow-y-auto">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-gray-700 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-slate-800 dark:text-gray-100">
            {isEditing
              ? t('progress.editProgress')
              : isGroup
              ? t('progress.groupProgress')
              : t('progress.individualProgress')}
          </h2>
          <button
            onClick={onClose}
            disabled={saving}
            className="text-slate-400 dark:text-gray-500 hover:text-slate-600 dark:hover:text-gray-300 text-xl leading-none disabled:opacity-50"
            aria-label={t('common.close')}
          >
            ×
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="text-xs text-slate-500 dark:text-gray-400">
            {contextName} · {session.plannedDate} · {session.plannedTime.slice(0, 5)}
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-gray-300 mb-1">
              Curriculum
            </label>
            {availableCurricula.length === 0 ? (
              <p className="text-sm text-slate-400 dark:text-gray-500">
                No curricula available. Add one in Curricula settings first.
              </p>
            ) : multiMode ? (
              <div className="space-y-2">
                {availableCurricula.map((c) => {
                  const checked = selectedIds.includes(c.id);
                  return (
                    <div
                      key={c.id}
                      className={`rounded-lg border transition-colors ${
                        checked
                          ? 'border-indigo-300 dark:border-indigo-700 bg-indigo-50/50 dark:bg-indigo-950/30'
                          : 'border-slate-200 dark:border-gray-700'
                      }`}
                    >
                      <label className="flex items-center gap-2 px-3 py-2.5 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleCurriculum(c.id)}
                          className="w-4 h-4 rounded border-slate-300 dark:border-gray-600 text-indigo-600 focus:ring-indigo-500"
                        />
                        <span className="text-sm font-medium text-slate-900 dark:text-gray-100">
                          {c.title}
                          {c.subject ? ` (${c.subject})` : ''}
                        </span>
                      </label>
                      {checked && (
                        <div className="px-3 pb-3 pt-1 space-y-2">
                          <input
                            type="text"
                            value={entries[c.id]?.covered ?? ''}
                            onChange={(e) => updateEntry(c.id, 'covered', e.target.value)}
                            placeholder="Covered — e.g., Unit 3B, p.45-48"
                            className="w-full rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-700 px-3 py-2 text-sm dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                          <input
                            type="text"
                            value={entries[c.id]?.nextUp ?? ''}
                            onChange={(e) => updateEntry(c.id, 'nextUp', e.target.value)}
                            placeholder={t('progress.nextUpPlaceholder')}
                            className="w-full rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-700 px-3 py-2 text-sm dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <select
                value={curriculumId}
                onChange={(e) => handleCurriculumChange(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-700 px-3 py-2 text-sm dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="">Select a curriculum…</option>
                {availableCurricula.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                    {c.subject ? ` (${c.subject})` : ''}
                  </option>
                ))}
              </select>
            )}
          </div>

          {!multiMode && (
            <>
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-gray-300 mb-1">
                  Covered
                </label>
                <input
                  type="text"
                  value={covered}
                  onChange={(e) => changeCovered(e.target.value)}
                  placeholder="e.g., Unit 3B, p.45-48"
                  className="w-full rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-700 px-3 py-2 text-sm dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-gray-300 mb-1">
                  Next up
                </label>
                <input
                  type="text"
                  value={nextUp}
                  onChange={(e) => changeNextUp(e.target.value)}
                  placeholder="e.g., Unit 3C, p.49-52"
                  className="w-full rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-700 px-3 py-2 text-sm dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </>
          )}

          {isGroup && trackedStudents.length > 0 && (
            <div className="overflow-hidden rounded-xl border border-amber-200/70 bg-amber-50/50 dark:border-amber-800/40 dark:bg-amber-900/10">
              <button
                type="button"
                onClick={() => setAbsenceOpen((open) => !open)}
                className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm font-medium text-amber-800 dark:text-amber-300"
                aria-expanded={absenceOpen}
              >
                <span>Absent students ({Object.values(absences).filter((entry) => entry.absent).length})</span>
                <span className="text-xs font-normal">{absenceOpen ? t('progress.hide') : t('progress.review')}</span>
              </button>
              {absenceOpen && (
                <div className="space-y-2 border-t border-amber-200/70 px-3 py-3 dark:border-amber-800/40">
                  {trackedStudents.map((student) => {
                    const entry = absences[student.id];
                    return (
                      <div
                        key={student.id}
                        className={`rounded-lg border p-2.5 ${
                          entry?.absent
                            ? 'border-amber-300 bg-white/80 dark:border-amber-700 dark:bg-gray-800/80'
                            : 'border-transparent'
                        }`}
                      >
                        <label className="flex cursor-pointer items-center gap-2">
                          <input
                            type="checkbox"
                            checked={Boolean(entry?.absent)}
                            onChange={() => toggleAbsence(student.id)}
                            className="w-4 h-4 rounded border-slate-300 dark:border-gray-600 text-amber-600 focus:ring-amber-500"
                          />
                          <span className="text-sm font-medium text-slate-800 dark:text-gray-100">{student.name}</span>
                        </label>
                        {entry?.absent && (
                          <input
                            type="text"
                            value={entry.material}
                            onChange={(event) => updateAbsenceMaterial(student.id, event.target.value)}
                            placeholder={`Covered: ${covered || 'Unit 3B, p.45-48'}${nextUp ? ` · Next: ${nextUp}` : ''}`}
                            className="mt-2 w-full rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-700 px-3 py-2 text-sm dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-amber-500"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {isCatchUp &&
            students.find((student) => student.id === session.studentId)?.catchUpTrackingEnabled && (
              <div className="rounded-xl border border-amber-200/70 bg-amber-50/50 p-3 dark:border-amber-800/40 dark:bg-amber-900/10">
                <h3 className="text-sm font-semibold text-amber-800 dark:text-amber-300">{t('progress.missedMaterial')}</h3>
                {pendingMaterials.length === 0 ? (
                  <p className="mt-1 text-xs text-slate-500 dark:text-gray-400">
                    No catch-up reminders are waiting for this student.
                  </p>
                ) : (
                  <ul className="mt-2 space-y-2">
                    {pendingMaterials.map((item: CatchUpMaterial) => (
                      <li key={item.id} className="rounded-lg border-l-2 border-amber-400 bg-white/80 px-3 py-2 dark:bg-gray-800/80">
                        <label className="flex cursor-pointer items-start gap-2">
                          <input
                            type="checkbox"
                            checked={caughtUpIds.has(item.id)}
                            onChange={() => toggleCaughtUp(item.id)}
                            className="mt-0.5 w-4 h-4 rounded border-slate-300 dark:border-gray-600 text-emerald-600 focus:ring-emerald-500"
                          />
                          <span>
                            <span className="block text-sm text-slate-800 dark:text-gray-100">{item.material}</span>
                            <span className="block text-[11px] text-slate-500 dark:text-gray-400">
                              Caught up in this lesson
                            </span>
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

          {nextClassOptions.length > 0 && (
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-gray-300 mb-1">
                Next class
              </label>
              <select
                value={nextClassValue}
                onChange={(e) => setNextClassId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-gray-600 bg-white dark:bg-gray-700 px-3 py-2 text-sm dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {nextClassOptions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                    {c.subject ? ` (${c.subject})` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="flex gap-3 pt-2">
            <Button
              type="submit"
              className="flex-1 disabled:opacity-60 disabled:cursor-not-allowed"
              disabled={saving || (multiMode ? !multiCanSubmit : !curriculumId || !covered.trim())}
            >
              {saving ? 'Saving…' : isEditing ? t('common.saveChanges') : t('progress.saveProgress')}
            </Button>
            <Button
              type="button"
              variant="secondary"
              className="flex-1 disabled:opacity-60"
              onClick={onClose}
              disabled={saving}
            >
              {isEditing ? t('common.cancel') : 'Skip'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

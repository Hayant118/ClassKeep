// src/hooks/useStudents.ts
import { useState, useEffect, useCallback } from 'react';
import { supabase } from '../lib/supabase';
import type { Student } from '../types';
import { assignColor, assignFamilyShade, getPalette, normalizeColor } from '../utils/colors';
import { usePreferences } from './usePreferences';

function fromDb(row: Record<string, unknown>): Student {
  return {
    id: row.id as string,
    userId: row.user_id as string,
    name: row.name as string,
    contact: (row.contact as string) ?? '',
    defaultRate: (row.default_rate as number) ?? 0,
    timezone: (row.timezone as string) ?? 'Asia/Shanghai',
    color: (row.color as string | undefined) ?? undefined,
    familyGroup: (row.family_group as string | undefined) ?? undefined,
    isGroupOnly: (row.is_group_only as boolean | undefined) ?? undefined,
    prepaidBalance: (row.prepaid_balance as number | null | undefined) ?? null,
    prepaidThreshold: (row.prepaid_threshold as number | null | undefined) ?? null,
    trackProgress: (row.track_progress as boolean | undefined) ?? true,
    catchUpTrackingEnabled: (row.catch_up_tracking_enabled as boolean | undefined) ?? false,
    archivedAt: (row.archived_at as string | null | undefined) ?? null,
    nextCurriculumId: (row.next_curriculum_id as string | null | undefined) ?? null,
    notes: (row.notes as string) ?? '',
    createdAt: row.created_at as string,
  };
}

function toDb(student: Partial<Student>): Record<string, unknown> {
  const map: Record<string, unknown> = {};
  if (student.name !== undefined) map.name = student.name;
  if (student.contact !== undefined) map.contact = student.contact;
  if (student.defaultRate !== undefined) map.default_rate = student.defaultRate;
  if (student.timezone !== undefined) map.timezone = student.timezone;
  if (student.color !== undefined) map.color = student.color;
  if (student.familyGroup !== undefined) map.family_group = student.familyGroup;
  if (student.isGroupOnly !== undefined) map.is_group_only = student.isGroupOnly;
  if (student.prepaidBalance !== undefined) map.prepaid_balance = student.prepaidBalance;
  if (student.prepaidThreshold !== undefined) map.prepaid_threshold = student.prepaidThreshold;
  if (student.trackProgress !== undefined) map.track_progress = student.trackProgress;
  if (student.catchUpTrackingEnabled !== undefined)
    map.catch_up_tracking_enabled = student.catchUpTrackingEnabled;
  if (student.archivedAt !== undefined) map.archived_at = student.archivedAt;
  if (student.nextCurriculumId !== undefined) map.next_curriculum_id = student.nextCurriculumId;
  if (student.notes !== undefined) map.notes = student.notes;
  return map;
}

export function useStudents() {
  const [students, setStudents] = useState<Student[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { preferences } = usePreferences();

  const fetchStudents = useCallback(async () => {
    setLoading(true);
    setError(null);

    const { data, error: sbError } = await supabase
      .from('ck_students')
      .select('*')
      .order('created_at', { ascending: false });

    if (sbError) {
      setError(sbError.message);
      setStudents([]);
    } else {
      setStudents((data || []).map(fromDb));
    }

    setLoading(false);
  }, []);

  useEffect(() => {
    fetchStudents();
  }, [fetchStudents]);

  const addStudent = async (student: Omit<Student, 'id' | 'userId' | 'createdAt'>) => {
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) throw new Error('Not authenticated');

    // Auto-assign a color if one wasn't provided.
    let color = normalizeColor(student.color);
    if (!color) {
      if (student.familyGroup) {
        const sibling = students.find(
          (s) => s.familyGroup === student.familyGroup && s.color
        );
        if (sibling?.color) {
          const existingShades = students
            .filter((s) => s.familyGroup === student.familyGroup)
            .map((s) => s.color);
          color = assignFamilyShade(sibling.color, existingShades);
        }
      }
      if (!color) {
        color = assignColor(
          students.map((s) => s.color),
          getPalette(preferences.colorPalette),
        );
      }
    }

    const payload = {
      ...toDb(student),
      color,
      user_id: userData.user.id,
    };

    const { data, error: sbError } = await supabase
      .from('ck_students')
      .insert(payload)
      .select()
      .single();

    if (sbError) throw new Error(sbError.message);

    const newStudent = fromDb(data);
    setStudents(prev => [newStudent, ...prev]);
    return newStudent;
  };

  const updateStudent = async (id: string, updates: Partial<Student>) => {
    const { data, error: sbError } = await supabase
      .from('ck_students')
      .update(toDb(updates))
      .eq('id', id)
      .select()
      .single();

    if (sbError) throw new Error(sbError.message);

    const updated = fromDb(data);
    setStudents(prev => prev.map(s => (s.id === id ? updated : s)));
    return updated;
  };

  const deleteStudent = async (id: string) => {
    const student = students.find((s) => s.id === id);
    const studentName = student?.name ?? 'This student';

    // Sessions are billing history: never cascade-delete them. Count sessions
    // linked directly to the student or to any class they were enrolled in.
    const { data: enrollmentRows, error: enrollmentsError } = await supabase
      .from('ck_enrollments')
      .select('class_id')
      .eq('student_id', id);
    if (enrollmentsError) throw new Error(enrollmentsError.message);

    const classIds = ((enrollmentRows ?? []) as { class_id: string | null }[])
      .map((r) => r.class_id)
      .filter((v): v is string => Boolean(v));
    const sessionFilter =
      classIds.length > 0
        ? `student_id.eq.${id},class_id.in.(${classIds.join(',')})`
        : `student_id.eq.${id}`;

    const { count: sessionCount, error: countError } = await supabase
      .from('ck_sessions')
      .select('id', { count: 'exact', head: true })
      .or(sessionFilter);
    if (countError) throw new Error(countError.message);

    if (sessionCount && sessionCount > 0) {
      throw new Error(`${studentName} has ${sessionCount} sessions — archive instead of deleting`);
    }

    // No sessions: safe to cascade — remove enrollments first (FK), then the student.
    const { error: deleteEnrollmentsError } = await supabase
      .from('ck_enrollments')
      .delete()
      .eq('student_id', id);
    if (deleteEnrollmentsError) throw new Error(deleteEnrollmentsError.message);

    const { error: sbError } = await supabase.from('ck_students').delete().eq('id', id);

    if (sbError) throw new Error(sbError.message);

    setStudents(prev => prev.filter(s => s.id !== id));
  };

  return {
    students,
    loading,
    error,
    fetchStudents,
    addStudent,
    updateStudent,
    deleteStudent,
  };
}
import { useCallback, useState } from 'react';
import { supabase } from '../lib/supabase';
import type { CatchUpMaterial } from '../types';

interface CatchUpSource {
  sessionId: string;
  classId?: string;
  curriculumId: string;
  covered: string;
  nextUp?: string;
  absentStudents?: { studentId: string; material: string }[];
}

function fromDb(row: Record<string, unknown>): CatchUpMaterial {
  return {
    id: row.id as string,
    userId: row.user_id as string,
    studentId: row.student_id as string,
    classId: (row.class_id as string | null | undefined) ?? null,
    sourceSessionId: (row.source_session_id as string | null | undefined) ?? null,
    sourceDate: (row.source_date as string | null | undefined) ?? null,
    curriculumId: (row.curriculum_id as string | null | undefined) ?? null,
    material: (row.material as string) ?? '',
    status: (row.status as 'pending' | 'caught_up') ?? 'pending',
    caughtUpSessionId: (row.caught_up_session_id as string | null | undefined) ?? null,
    createdAt: row.created_at as string,
    resolvedAt: (row.resolved_at as string | null | undefined) ?? null,
  };
}

export function useCatchUpMaterials() {
  const [pendingMaterials, setPendingMaterials] = useState<CatchUpMaterial[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchPendingByStudent = useCallback(async (studentId: string) => {
    if (!studentId) {
      setPendingMaterials([]);
      return;
    }
    setLoading(true);
    setError(null);
    const { data, error: sbError } = await supabase
      .from('ck_missed_materials')
      .select('*')
      .eq('student_id', studentId)
      .eq('status', 'pending')
      .order('created_at', { ascending: false });
    if (sbError) {
      console.error('Failed to load catch-up materials', sbError.message);
      setError(sbError.message);
      setPendingMaterials([]);
    } else {
      setPendingMaterials((data || []).map(fromDb));
    }
    setLoading(false);
  }, []);

  const createForProgressPayloads = useCallback(
    async (payloads: CatchUpSource[], sourceDate?: string) => {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) return;
      for (const payload of payloads) {
        for (const absent of payload.absentStudents ?? []) {
          let query = supabase
            .from('ck_missed_materials')
            .select('id')
            .eq('source_session_id', payload.sessionId)
            .eq('student_id', absent.studentId);
          query = payload.curriculumId
            ? query.eq('curriculum_id', payload.curriculumId)
            : query.is('curriculum_id', null);
          const { data: existing, error: queryError } = await query;
          if (queryError) {
            console.error('Failed to check existing catch-up material', queryError.message);
            continue;
          }
          if (existing && existing.length > 0) continue;
          const { error: insertError } = await supabase.from('ck_missed_materials').insert({
            user_id: userData.user.id,
            student_id: absent.studentId,
            class_id: payload.classId ?? null,
            source_session_id: payload.sessionId,
            source_date: sourceDate ?? null,
            curriculum_id: payload.curriculumId ?? null,
            material: absent.material,
            status: 'pending',
          });
          if (insertError) {
            console.error('Failed to save catch-up material', insertError.message);
          }
        }
      }
    },
    []
  );

  const markCaughtUp = useCallback(async (ids: string[], caughtUpSessionId: string) => {
    if (ids.length === 0) return;
    const { data, error: sbError } = await supabase
      .from('ck_missed_materials')
      .update({
        status: 'caught_up',
        caught_up_session_id: caughtUpSessionId,
        resolved_at: new Date().toISOString(),
      })
      .in('id', ids)
      .eq('status', 'pending')
      .select('id');
    if (sbError) {
      console.error('Failed to resolve catch-up materials', sbError.message);
      setError(sbError.message);
      return;
    }
    const resolved = new Set((data || []).map((row) => row.id as string));
    setPendingMaterials((previous) => previous.filter((item) => !resolved.has(item.id)));
  }, []);

  return { pendingMaterials, loading, error, fetchPendingByStudent, createForProgressPayloads, markCaughtUp };
}

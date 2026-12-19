import { getSupabase } from '@/lib/supabase/client';
import type { ConfidentialReport } from '@/lib/types';
import { unwrap } from './errors';

export async function getReportBySession(sessionId: string): Promise<ConfidentialReport | null> {
  const res = await getSupabase().from('confidential_reports').select('*').eq('session_id', sessionId).maybeSingle();
  if (res.error) return null;
  return (res.data as ConfidentialReport | null) ?? null;
}

export async function listReportsForClient(clientId: string): Promise<ConfidentialReport[]> {
  const res = await getSupabase()
    .from('confidential_reports')
    .select('*')
    .eq('client_id', clientId)
    .order('updated_at', { ascending: false });
  if (res.error) return [];
  return (res.data ?? []) as ConfidentialReport[];
}

export async function saveReport(input: {
  sessionId: string;
  clientId: string;
  practitionerId: string | null;
  body: string;
  recommendations: string;
}) {
  const existing = await getReportBySession(input.sessionId);
  if (existing) {
    unwrap(
      await getSupabase()
        .from('confidential_reports')
        .update({
          body: input.body,
          recommendations: input.recommendations.trim() || null,
          practitioner_id: input.practitionerId,
        })
        .eq('id', existing.id),
      'activities'
    );
    return existing.id;
  }
  const res = await getSupabase()
    .from('confidential_reports')
    .insert({
      session_id: input.sessionId,
      client_id: input.clientId,
      practitioner_id: input.practitionerId,
      body: input.body,
      recommendations: input.recommendations.trim() || null,
    })
    .select('id')
    .single();
  return (unwrap(res, 'activities') as { id: string }).id;
}

export async function uploadReportFile(reportId: string, file: File) {
  const path = `${reportId}/${crypto.randomUUID()}-${file.name}`;
  const up = await getSupabase().storage.from('confidential-reports').upload(path, file);
  if (up.error) throw up.error;
  unwrap(
    await getSupabase().from('confidential_report_files').insert({
      report_id: reportId,
      file_name: file.name,
      storage_path: path,
      mime_type: file.type,
    }),
    'activities'
  );
}

export async function listReportFiles(reportId: string) {
  const res = await getSupabase().from('confidential_report_files').select('*').eq('report_id', reportId);
  if (res.error) return [];
  return unwrap(res, 'activities') as { id: string; file_name: string; storage_path: string }[];
}

export async function downloadReportFile(path: string) {
  const res = await getSupabase().storage.from('confidential-reports').createSignedUrl(path, 60);
  if (res.error || !res.data) throw res.error ?? new Error('Téléchargement impossible.');
  return res.data.signedUrl;
}
